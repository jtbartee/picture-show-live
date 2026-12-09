/* ================= the broadcast engine =================
   Picture Show's television network is simulated, not streamed. Nothing is
   broadcasting anywhere: every channel's schedule is a pure function of
   (channel, schedule edition, absolute time), so every visitor's browser
   computes the same programme at the same moment and only the channel being
   watched ever opens a video stream.

   Pure and synchronous: no DOM, no Date.now(), no Math.random(). Time is
   always passed in (UTC milliseconds), which is what lets the tests drive it
   with a fake clock. The same file runs in the page and under Node.

   Network time is US Eastern, computed here from the US rule in force since
   2007 (DST from 02:00 on the second Sunday in March to 02:00 on the first
   Sunday in November) rather than from the device's time-zone database, so a
   device with stale tz data still agrees on where a broadcast day starts.
   Times shown to the viewer are converted to their own zone by the page.

   The broadcast day runs from 06:00 to 06:00 ET (23 or 25 hours on the two
   DST days). Shuffle channels are programmed one broadcast day at a time; each
   day is generated independently from a seeded permutation of the channel's
   pool, and fills exactly to the next day's start, so a programme never
   straddles a day boundary and no day depends on the one before it. Sequential
   channels loop their whole run from the edition's start. */
var TVEngine=(function(){
  'use strict';

  var MIN=60000, HOUR=3600000, DAY=86400000;

  /* ---------- hashing and the PRNG (versioned: changing either reshuffles
     every channel, so they are part of the algorithm version) ---------- */
  function hash32(str){
    var h=0x811c9dc5;
    str=String(str);
    for(var i=0;i<str.length;i++){ h^=str.charCodeAt(i); h=Math.imul(h,0x01000193); }
    h^=h>>>16; h=Math.imul(h,0x85ebca6b); h^=h>>>13; h=Math.imul(h,0xc2b2ae35); h^=h>>>16;
    return h>>>0;
  }
  /* sfc32, seeded from four hashes of the seed string */
  function rng(seed){
    var a=hash32(seed+'#a'), b=hash32(seed+'#b'), c=hash32(seed+'#c'), d=hash32(seed+'#d');
    function next(){
      a>>>=0; b>>>=0; c>>>=0; d>>>=0;
      var t=(a+b)|0; a=b^(b>>>9); b=(c+(c<<3))|0; c=(c<<21)|(c>>>11); d=(d+1)|0; t=(t+d)|0; c=(c+t)|0;
      return (t>>>0)/4294967296;
    }
    for(var i=0;i<12;i++) next();
    return next;
  }

  /* ---------- network time ---------- */
  function nthSundayUTC(y,month,n){           /* day-of-month of the nth Sunday */
    var first=new Date(Date.UTC(y,month,1)).getUTCDay();
    return 1+((7-first)%7)+7*(n-1);
  }
  var dstCache={};
  function easternOffsetMin(t){
    var y=new Date(t).getUTCFullYear(), r=dstCache[y];
    if(!r){
      /* 02:00 EST = 07:00 UTC; 02:00 EDT = 06:00 UTC */
      r=dstCache[y]=[Date.UTC(y,2,nthSundayUTC(y,2,2),7), Date.UTC(y,10,nthSundayUTC(y,10,1),6)];
    }
    return (t>=r[0]&&t<r[1])?-240:-300;
  }
  /* wall-clock fields in network time */
  function netParts(t){
    var off=easternOffsetMin(t), d=new Date(t+off*MIN);
    return {y:d.getUTCFullYear(), mo:d.getUTCMonth()+1, d:d.getUTCDate(), dow:d.getUTCDay(),
            h:d.getUTCHours(), mi:d.getUTCMinutes(), off:off};
  }

  function Network(manifest){
    var net=manifest.network||{};
    this.m=manifest;
    this.H=net.dayStartHour!=null?net.dayStartHour:6;
    this.GRID=(net.gridMinutes||5)*MIN;
    this.BLOCK=(net.blockMinutes||30)*MIN;
    this.tags=manifest.tags||[];
    this.tagBit={}; for(var i=0;i<this.tags.length;i++) this.tagBit[this.tags[i]]=1<<i;
    this.dayparts=(manifest.dayparts||[]).map(function(p){ return p; });
    this.events={}; (manifest.events||[]).forEach(function(e){ this.events[e.id]=e; },this);
    /* editions, oldest first; each is a complete programme with its own start */
    this.editions=(manifest.editions||[]).slice().sort(function(a,b){ return a.from-b.from; });
    this.editions.forEach(function(ed){
      ed.byNum={}; ed.channels.forEach(function(c){ ed.byNum[c.num]=c; });
    });
    this.cache={}; this.cacheKeys=[];
    /* the memo holds a few entries a channel (sequence, order, day): it grows
       with the largest line-up, so a sweep of every channel never evicts its
       own start */
    var most=0; this.editions.forEach(function(ed){ most=Math.max(most,ed.channels.length); });
    this.cacheMax=Math.max(900,most*12);
  }

  Network.prototype.dayIndexAt=function(t){
    return Math.floor((t+easternOffsetMin(t)*MIN-this.H*HOUR)/DAY);
  };
  Network.prototype.dayStart=function(n){
    var local=n*DAY+this.H*HOUR;
    /* 06:00 local is never within an hour of a DST switch (02:00), so the
       offset an hour either side of the guess is the right one */
    return local-easternOffsetMin(local+5*HOUR)*MIN;
  };
  Network.prototype.editionAt=function(t){
    var eds=this.editions, e=eds[0];
    for(var i=1;i<eds.length;i++) if(eds[i].from<=t) e=eds[i];
    return e;
  };
  /* the channel list in force at time t */
  Network.prototype.channelsAt=function(t){ return this.editionAt(t).channels; };
  Network.prototype.channel=function(num,t){ return this.editionAt(t).byNum[num]||null; };

  Network.prototype.memo=function(key,fn){
    if(this.cache.hasOwnProperty(key)) return this.cache[key];
    var v=fn();
    this.cache[key]=v; this.cacheKeys.push(key);
    if(this.cacheKeys.length>this.cacheMax){ var old=this.cacheKeys.splice(0,this.cacheMax/3|0); for(var i=0;i<old.length;i++) delete this.cache[old[i]]; }
    return v;
  };

  Network.prototype.pad=function(ms){ return Math.max(this.GRID,Math.ceil(ms/this.GRID)*this.GRID); };
  Network.prototype.daypart=function(h){
    var ps=this.dayparts;
    for(var i=0;i<ps.length;i++){
      var p=ps[i];
      if(p.from<p.to ? (h>=p.from&&h<p.to) : (h>=p.from||h<p.to)) return p;
    }
    return null;
  };
  function inHours(h,from,to){
    /* "to" may run past midnight: 19..26 is 7 PM to 2 AM */
    if(to>24){ return h>=from || h<to-24; }
    return from<to ? (h>=from&&h<to) : (h>=from||h<to);
  }
  Network.prototype.eventAt=function(ch,np){
    var ids=ch.events||[];
    for(var i=0;i<ids.length;i++){
      var e=this.events[ids[i]]; if(!e) continue;
      if(e.months&&e.months.indexOf(np.mo)<0) continue;
      if(e.days){
        /* an evening event that runs past midnight belongs to the day it started */
        var dow=np.dow;
        if(e.to>24&&np.h<e.to-24) dow=(dow+6)%7;
        if(e.days.indexOf(dow)<0) continue;
      }
      if(e.from!=null&&!inHours(np.h,e.from,e.to)) continue;
      return e;
    }
    return null;
  };
  Network.prototype.bits=function(list){
    var b=0; (list||[]).forEach(function(t){ b|=(this.tagBit[t]||0); },this); return b;
  };

  /* ---------- a programme's shape ---------- */
  /* progs[i] = [id, secs, title, year, tagBits, file, alts, parts, ep, series] */
  function progSecs(ed,i){ return ed.progs[i][1]; }

  /* items a programme occupies: one per part, back to back from `at` */
  function progItems(ed,p,at){
    var pr=ed.progs[p], parts=pr[7], out=[];
    if(parts&&parts.length){
      for(var k=0;k<parts.length;k++){ out.push({p:p,part:k,start:at,end:at+parts[k][2]*1000}); at+=parts[k][2]*1000; }
    } else out.push({p:p,part:-1,start:at,end:at+pr[1]*1000});
    return out;
  }

  /* ---------- sequential channels: the whole run, looped ---------- */
  Network.prototype.seqPlan=function(ed,ch){
    var self=this;
    return this.memo('seq|'+ed.id+'|'+ch.num,function(){
      var slots=[], cur=null, BLOCK=self.BLOCK, SHORT=15*MIN;
      function close(){ if(cur){ slots.push(cur); cur=null; } }
      ch.seq.forEach(function(p){
        var ms=progSecs(ed,p)*1000;
        if(ms>=SHORT){ close(); slots.push({ps:[p],ms:ms}); return; }
        if(cur&&cur.ms+ms>BLOCK) close();
        if(!cur) cur={ps:[],ms:0};
        cur.ps.push(p); cur.ms+=ms;
      });
      close();
      var pre=[0];
      slots.forEach(function(s){ s.len=self.pad(s.ms); pre.push(pre[pre.length-1]+s.len); });
      return {slots:slots,pre:pre,total:pre[pre.length-1]};
    });
  };
  Network.prototype.seqSlotAt=function(ed,ch,t){
    var plan=this.seqPlan(ed,ch);
    if(!plan.total) return null;
    var since=t-ed.from, loop=Math.floor(since/plan.total), r=since-loop*plan.total;
    var lo=0, hi=plan.slots.length-1;
    while(lo<hi){ var mid=(lo+hi+1)>>1; if(plan.pre[mid]<=r) lo=mid; else hi=mid-1; }
    return this.seqSlot(ed,ch,plan,loop,lo);
  };
  Network.prototype.seqSlot=function(ed,ch,plan,loop,k){
    var s=plan.slots[k], start=ed.from+loop*plan.total+plan.pre[k];
    var items=[], at=start;
    for(var i=0;i<s.ps.length;i++){ var its=progItems(ed,s.ps[i],at); items=items.concat(its); at=its[its.length-1].end; }
    var end=start+s.len;
    if(at<end) items.push({card:'break',start:at,end:end});
    return this.dress({ch:ch.num,start:start,end:end,items:items,kind:s.ps.length>1?'block':'program',
                       seq:{loop:loop,k:k,of:plan.slots.length}},ed,ch);
  };

  /* ---------- shuffle channels: one broadcast day at a time ---------- */
  /* A channel's programmes come from *lanes*: the main pool, plus a narrower
     pool for each event that only allows one kind of programme (the Sunday
     western marathon) and for each hour-range of a timeline channel. Each lane
     is split by length -- f features, m mid-length, s shorts -- and each of
     those is an endless sequence of seeded permutations of the pool. */
  function lane(ch,key){ return key?ch.lanes[key]:ch; }
  /* The order of one pass ("cycle") through a pool. A fresh shuffle every
     cycle would let a title that closed one cycle open the next. Instead each
     run of 8 cycles shares a base shuffle, and each cycle reshuffles only
     within blocks of it (a quarter of the pool, or two days' reading if more),
     so a title moves at most one block between passes: it comes back no sooner
     than three-quarters of a cycle later, and its neighbours change each time.
     Computed directly from the cycle number -- nothing is generated from the
     epoch forward. */
  Network.prototype.perm=function(ed,ch,key,kind,cycle){
    var self=this, L=lane(ch,key), seed=ch.seed+'|'+ed.version+'|'+(key?key+'|':'')+kind;
    return this.memo('perm|'+ed.id+'|'+ch.num+'|'+key+'|'+kind+'|'+cycle,function(){
      var era=Math.floor(cycle/8);
      var base=self.memo('base|'+ed.id+'|'+ch.num+'|'+key+'|'+kind+'|'+era,function(){
        return shuffle(L.pool[kind].slice(),rng(seed+'|e'+era));
      });
      var N=base.length, W=(L.W&&L.W[kind])||1, B=Math.min(N,Math.max(Math.ceil(N/4),2*W)), a=base.slice();
      for(var b=0;b<N;b+=B) shuffle(a,rng(seed+'|c'+cycle+'|'+b),b,Math.min(N,b+B));
      return a;
    });
  };
  function shuffle(a,r,lo,hi){
    lo=lo||0; hi=hi==null?a.length:hi;
    for(var i=hi-1;i>lo;i--){ var j=lo+Math.floor(r()*(i-lo+1)); var x=a[i]; a[i]=a[j]; a[j]=x; }
    return a;
  }
  /* A read head on one of those sequences. Day n reads only positions
     [n*W, (n+1)*W): W is set at build time from how far a day's choosing
     reaches, capped so that a small pool lasts at least three days. The days of
     a pass read disjoint stretches of one order, so a title comes round again
     only when its pool has been through once; a day that uses up its stretch of
     one length of programme turns to the others. */
  function Stream(net,ed,ch,key,kind,day,used){
    var L=lane(ch,key);
    this.net=net; this.ed=ed; this.ch=ch; this.key=key; this.kind=kind; this.used=used;
    var W=(L.W&&L.W[kind])||1;
    this.N=L.pool[kind].length; this.idx=this.start=day*W; this.far=-1;
    /* (the build's measuring run lifts the bound, to see how far a day reaches) */
    this.end=net.measuring?Infinity:this.start+W;
    /* a week of reading where the pool allows it, else most of a pass */
    this.minGap=Math.max(1,Math.min(7*W,Math.max(W,Math.floor(this.N*0.6)),this.N));
    /* How many candidates to weigh against the hour. A pool that lasts two
       weeks or more can afford to pass titles over for a better fit; one that
       lasts under a week takes them in order, which spaces every title
       evenly, a pass apart. */
    var pass=this.N/W;
    this.K=pass>=14?6:pass>=7?3:1;
    this.relaxed=false;
  }
  Stream.prototype.at=function(g){
    var c=Math.floor(g/this.N);
    return this.net.perm(this.ed,this.ch,this.key,this.kind,c)[g-c*this.N];
  };
  /* Within a pass nothing repeats. Across the seam between two passes, a
     title is skipped if its place in the previous pass was too recent: the
     distance in reading positions stands in for days (W positions a day), so
     the check needs no history -- only the previous pass's order. */
  Stream.prototype.fresh=function(g,p){
    var N=this.N, c=Math.floor(g/N);
    if(c<1) return true;
    var key='pos|'+this.ed.id+'|'+this.ch.num+'|'+this.key+'|'+this.kind+'|'+(c-1), net=this.net, self=this;
    var pos=net.memo(key,function(){ var a=net.perm(self.ed,self.ch,self.key,self.kind,c-1), m={}; for(var i=0;i<a.length;i++) m[a[i]]=i; return m; });
    return N+(g-c*N)-pos[p]>=this.minGap;
  };
  /* K: how many acceptable candidates to weigh; scan: how far to look for
     them. Both are small on purpose: a day's reach into its stream sets the
     stride W, and the shorter the stride, the longer before anything repeats. */
  Stream.prototype.pick=function(accept,score,K,scan){
    if(!this.N) return null;
    K=Math.min(K||6,this.K);
    var rx=this.relaxed, best=null, bestS=-1e9, seen=0;
    var limit=rx?this.N:Math.min(this.N,Math.min(scan||99,K*6+12),this.end-this.idx);
    for(var g=this.idx, n=0; n<limit&&seen<K; g++,n++){
      var p=this.at(g);
      if(this.used[p]) continue;
      if(!rx&&!this.fresh(g,p)) continue;
      if(!accept(p)) continue;
      seen++;
      if(!rx&&g>this.far) this.far=g;
      var s=score(p);
      if(s>bestS){ bestS=s; best=p; }
    }
    if(best==null) return null;
    this.used[best]=1;
    if(rx) return best;
    for(var adv=0;adv<this.N;adv++){ var h=this.at(this.idx); if(!this.used[h]&&this.fresh(this.idx,h)) break; this.idx++; }
    return best;
  };

  Network.prototype.day=function(ch,n){
    var self=this;
    var start=this.dayStart(n), ed=this.editionAt(start);
    var c=ed.byNum[ch.num]||ch;
    return this.memo('day|'+ed.id+'|'+c.num+'|'+n,function(){ return self.genDay(ed,c,n,start,self.dayStart(n+1)); });
  };

  Network.prototype.genDay=function(ed,ch,n,start,end){
    var self=this, R=rng(ch.seed+'|'+ed.version+'|d'+n), used={}, lanes={};
    function streams(key){
      return lanes[key]||(lanes[key]={f:new Stream(self,ed,ch,key,'f',n,used), m:new Stream(self,ed,ch,key,'m',n,used), s:new Stream(self,ed,ch,key,'s',n,used)});
    }
    var filler=ed.filler||[], fillUsed={}, fillAt=hash32(ch.seed+'|fill|'+n)%Math.max(1,filler.length);
    var watershed=this.bits(ch.watershed), slots=[], t=start, guard=0;

    while(t<end&&guard++<2000){
      var rem=end-t, np=netParts(t), dp=ch.dayparts?this.daypart(np.h):null, ev=this.eventAt(ch,np);
      var prefer=this.bits((dp&&dp.prefer)||[]), avoid=this.bits((dp&&dp.avoid)||[]), evPrefer=ev?this.bits(ev.prefer||ev.only):0;
      var tlKey='';
      if(ch.timeline) for(var q=0;q<ch.timeline.length;q++){ var w=ch.timeline[q]; if(inHours(np.h,w.from,w.to)){ tlKey='tl:'+q; break; } }
      var mix=(ev&&ev.mix)||(dp&&ch.mix&&ch.mix[dp.id])||(ch.mix&&ch.mix['default'])||ch.autoMix;
      /* where to draw from: the event's own pool, the hour's era, or the channel */
      var keys=[];
      if(ev&&ev.only&&ch.lanes&&ch.lanes['ev:'+ev.id]) keys.push('ev:'+ev.id);
      if(tlKey&&ch.lanes&&ch.lanes[tlKey]) keys.push(tlKey);
      keys.push('');

      var accept=function(p,limit){
        var pr=ed.progs[p];
        if(self.pad(pr[1]*1000)>limit) return false;
        if(watershed&&(pr[4]&watershed)&&np.h>=6&&np.h<21) return false;
        return true;
      };
      var scorer=function(p){
        var tags=ed.progs[p][4], s=1+R()*1.5;
        if(tags&prefer) s+=1.6;
        if(tags&avoid) s-=2.5;
        if(evPrefer&&(tags&evPrefer)) s+=4;
        return s;
      };

      var slot=null, self2=this;
      var choose=function(relaxed){
      var slot=null;
      for(var lk in lanes) for(var sk in lanes[lk]) lanes[lk][sk].relaxed=relaxed;
      for(var li=0;li<keys.length&&!slot;li++){
        var key=keys[li], L=lane(ch,key), S=streams(key);
        var minF=L.minPad&&L.minPad.f||Infinity, minM=L.minPad&&L.minPad.m||Infinity;
        var lmix=key&&L.mix?L.mix:mix;
        var wF=(lmix.feature||0)*(S.f.N?1:0)*(rem>=minF?1:0), wM=(lmix.mid||0)*(S.m.N?1:0)*(rem>=minM?1:0), wB=(lmix.block||0)*(S.s.N?1:0);
        if(dp&&dp.features&&!(ev&&ev.mix)&&!(ch.mix&&ch.mix[dp.id])) wF*=2;
        var sum=wF+wM+wB, kinds=[];
        if(sum>0){ var x=R()*sum; kinds.push(x<wF?'f':(x<wF+wM?'m':'b')); }
        /* fallbacks, in an order that keeps the channel's character */
        ['f','m','b'].forEach(function(k){ if(kinds.indexOf(k)<0) kinds.push(k); });
        for(var ki=0;ki<kinds.length&&!slot;ki++){
          var k=kinds[ki];
          if(k==='f'||k==='m'){
            var p=S[k].pick(function(p){ return accept(p,rem); },scorer,6,40);
            if(p==null) continue;
            var items=progItems(ed,p,t), stop=items[items.length-1].end;
            slot={ch:ch.num,start:t,end:t+self2.pad(stop-t),items:items,kind:'program'};
          } else {
            var target=Math.min(self2.BLOCK,rem), at=t, its=[], tries=0;
            while(tries++<16){
              var room=t+target-at;
              if(room<20000) break;
              var ps=S.s.pick(function(p){ return accept(p,room); },scorer,4,room<5*MIN?12:28);
              if(ps==null) break;
              var pi=progItems(ed,ps,at); its=its.concat(pi); at=pi[pi.length-1].end;
            }
            if(its.length) slot={ch:ch.num,start:t,end:t+self2.pad(at-t),items:its,kind:'block'};
          }
        }
      }
      for(var lk2 in lanes) for(var sk2 in lanes[lk2]) lanes[lk2][sk2].relaxed=false;
      return slot;
      };
      /* A day that has used up its stretch of the pool -- a small channel on
         a long day -- may reach past it rather than go to the interludes,
         except in the last half hour, which the interludes are for. */
      slot=choose(false);
      if(!slot&&rem>this.BLOCK) slot=choose(true);
      /* A small channel that has played everything it has today starts another
         pass rather than fill the evening with interludes: a channel with five
         films repeats, as television does (algorithm 2). */
      if(!slot&&rem>this.BLOCK&&ch.repeatInDay){ for(var u in used) delete used[u]; slot=choose(true); }
      if(!slot){
        /* Nothing on the channel fits what is left of the day: fill it with
           the network's interludes -- a minute of the Lumières, a Méliès trick
           -- and hand over to the next day on time. The filler is family-safe
           and part of the shared manifest, so every viewer sees the same. */
        var fat=t, fits=[], tries2=0, stopAt=t+Math.min(rem,this.BLOCK);
        while(filler.length&&tries2++<filler.length&&fits.length<12){
          var fp=filler[(fillAt++)%filler.length];
          if(fillUsed[fp]||used[fp]) continue;
          if(fat+progSecs(ed,fp)*1000>stopAt) continue;
          fillUsed[fp]=1;
          var fi=progItems(ed,fp,fat); fits=fits.concat(fi); fat=fi[fi.length-1].end;
        }
        if(fits.length) slot={ch:ch.num,start:t,end:t+Math.min(this.pad(fat-t),rem),items:fits,kind:'interlude'};
        else slot=choose(true);
      }
      if(slot){
        /* Round the slot up to the 5-minute grid. A gap of a minute and a half
           or more takes a short from the channel's own pool if one fits; the
           rest is a station break with what is coming up next. */
        var last=slot.items[slot.items.length-1].end, Sx=streams(keys[0]);   /* the event's pool, while one is on */
        for(var g2=0;g2<3&&slot.kind!=='interlude'&&slot.end-last>=90000&&Sx.s.N;g2++){
          var gap=slot.end-last;
          var sp=Sx.s.pick(function(p){ return ed.progs[p][1]*1000<=gap&&accept(p,rem); },scorer,1,10);
          if(sp==null) break;
          var spi=progItems(ed,sp,last); slot.items=slot.items.concat(spi); last=spi[spi.length-1].end;
        }
        if(last<slot.end) slot.items.push({card:'break',start:last,end:slot.end});
      } else {
        /* not even an interlude fits (under a minute left): a station break */
        slot={ch:ch.num,start:t,end:t+Math.min(rem,this.BLOCK),kind:'break',items:[{card:'break',start:t,end:t+Math.min(rem,this.BLOCK)}]};
      }
      if(ev) slot.event=ev.label;
      if(dp) slot.daypart=dp.id;
      slots.push(this.dress(slot,ed,ch));
      t=slot.end;
    }
    /* how far each stream read today, for the build's measurement of W */
    var reach={};
    for(var lk in lanes) for(var kk in lanes[lk]){ var st=lanes[lk][kk]; if(st.far>=0) reach[lk+'|'+kk]=st.far-st.start+1; }
    slots.reach=reach;
    return slots;
  };

  /* title and description of a slot, for the guide */
  Network.prototype.dress=function(slot,ed,ch){
    var progs=[], seen={};
    slot.items.forEach(function(it){ if(it.p!=null&&!seen[it.p]){ seen[it.p]=1; progs.push(it.p); } });
    slot.progs=progs;
    slot.edition=ed.id;
    if(slot.kind==='program'||progs.length===1){
      var pr=ed.progs[progs[0]];
      slot.title=pr[2]; slot.year=pr[3]||null;
      if(pr[9]) slot.series=pr[9];
      if(pr[8]) slot.ep=pr[8];
    } else if(progs.length){
      var ser=ed.progs[progs[0]][9], same=!!ser;
      for(var i=1;i<progs.length&&same;i++) if(ed.progs[progs[i]][9]!==ser) same=false;
      slot.title=same?ser:(ch.blockTitle||'Short Subjects');
      slot.lineup=progs.map(function(p){ return ed.progs[p][2]; });
    } else {
      slot.title=slot.kind==='break'?'Station Break':'Interlude';
    }
    return slot;
  };

  /* ---------- queries ---------- */
  /* the slot on the air on channel `num` at time t */
  Network.prototype.slotAt=function(num,t){
    var ed=this.editionAt(t), ch=ed.byNum[num];
    if(!ch) return null;
    if(ch.strategy==='sequential'){
      var s=this.seqSlotAt(ed,ch,t);
      /* A new edition takes over at a broadcast-day boundary. Shuffle days end
         exactly there; a looping sequential run does not, so whatever it has
         on at that moment is cut short there. */
      var nx=s&&this.nextEditionAfter(s.start);
      return (nx&&s.end>nx.from)?shallowCut(s,nx.from):s;
    }
    var n=this.dayIndexAt(t), ds=this.dayStart(n), de=this.dayStart(n+1), self=this, slots;
    if(ed.from>ds){
      /* An edition that took over during this broadcast day programmes the rest
         of the day from the moment it began. */
      slots=this.memo('dayx|'+ed.id+'|'+num+'|'+n,function(){ return self.genDay(ed,ch,n,ed.from,de); });
    } else slots=this.day(ch,n);
    var lo=0, hi=slots.length-1;
    while(lo<hi){ var mid=(lo+hi+1)>>1; if(slots[mid].start<=t) lo=mid; else hi=mid-1; }
    var sl=slots[lo]||null;
    /* ...and whatever this edition has on at that moment is cut there: the only
       place, with a sequential loop at an edition change, that the network ever
       cuts a programme. */
    var nx2=sl&&this.nextEditionAfter(sl.start);
    return (nx2&&nx2.from<de&&sl.end>nx2.from)?shallowCut(sl,nx2.from):sl;
  };
  /* the item on the air, and how far into it a viewer tuning in now should be */
  Network.prototype.nowAt=function(num,t){
    var slot=this.slotAt(num,t);
    if(!slot) return null;
    var item=null;
    for(var i=0;i<slot.items.length;i++){ var it=slot.items[i]; if(it.start<=t&&t<it.end){ item=it; break; } }
    if(!item) item=slot.items[slot.items.length-1];
    return {slot:slot,item:item,offset:Math.max(0,(t-item.start)/1000),remaining:Math.max(0,(slot.end-t)/1000)};
  };
  /* every slot on channel `num` overlapping [a,b), in order */
  Network.prototype.slotsBetween=function(num,a,b){
    var out=[], t=a, guard=0;
    while(t<b&&guard++<5000){
      if(!this.editionAt(t).byNum[num]){
        /* not on the air under this edition: skip ahead to the next one */
        var nx=this.nextEditionAfter(t); if(!nx) break; t=nx.from; continue;
      }
      var s=this.slotAt(num,t);
      if(!s) break;
      out.push(s);
      t=s.end>t?s.end:t+this.GRID;
    }
    return out;
  };
  Network.prototype.nextEditionAfter=function(t){
    for(var i=0;i<this.editions.length;i++) if(this.editions[i].from>t) return this.editions[i];
    return null;
  };
  function shallowCut(s,at){
    var c={}; for(var k in s) c[k]=s[k];
    c.end=at; c.cut=true;
    c.items=s.items.filter(function(it){ return it.start<at; }).map(function(it){
      if(it.end<=at) return it;
      var x={}; for(var k in it) x[k]=it[k]; x.end=at; return x;
    });
    return c;
  }
  /* what follows the slot on the air at t */
  Network.prototype.after=function(num,t,count){
    var out=[], s=this.slotAt(num,t);
    while(s&&out.length<(count||1)){ s=this.slotAt(num,s.end); if(s) out.push(s); }
    return out;
  };
  Network.prototype.prog=function(t,p){ return this.editionAt(t).progs[p]; };

  return {
    create:function(m){ return new Network(m); },
    hash32:hash32, rng:rng, easternOffsetMin:easternOffsetMin, netParts:netParts,
    MIN:MIN, HOUR:HOUR, DAY:DAY
  };
})();
if(typeof module!=='undefined'&&module.exports) module.exports=TVEngine;
