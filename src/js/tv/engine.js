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
   channels loop their whole run from the edition's start -- or, when a new
   edition leaves a channel exactly as it was, from where its loop began (the
   channel's `epoch`), so it carries on across the change. */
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
      if(ed.store&&!ed.S){ prepStore(ed); ed.channels.forEach(fillDefaults); }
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

  /* The memo is bounded twice: by entries, and by the size of the large
     arrays it holds (a catalogue mix's permutations run to hundreds of
     thousands of ids), so surfing through big channels never grows memory
     without limit. Anything evicted is recomputed identically on demand. */
  var HEAVY=5000, HEAVY_MAX=6000000;
  Network.prototype.memo=function(key,fn){
    if(this.cache.hasOwnProperty(key)) return this.cache[key];
    var v=fn();
    this.cache[key]=v; this.cacheKeys.push(key);
    if(this.cacheKeys.length>this.cacheMax){ var old=this.cacheKeys.splice(0,this.cacheMax/3|0); for(var i=0;i<old.length;i++) delete this.cache[old[i]]; }
    var n=v&&v.length;
    if(n>HEAVY){
      var hk=this.heavyKeys||(this.heavyKeys=[]);
      hk.push([key,n]); this.heavy=(this.heavy||0)+n;
      while(this.heavy>HEAVY_MAX&&hk.length>1){ var h=hk.shift(); this.heavy-=h[1]; if(h[0]!==key) delete this.cache[h[0]]; }
    }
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

  /* ---------- catalogue editions (manifest format 4) ----------
     An edition with a `store` carries the whole catalogue, far too much to
     inline in the page. What scheduling needs is split from what a viewer
     reads:
       - every programme's running time and tag bits live in typed arrays
         (ed.S, ed.T), filled from the channel data as it arrives;
       - a sequential channel carries its own running times inline (`secs`,
         with `range` [first id, count] for a series, whose episodes have
         consecutive ids in broadcast order, or `seqx` for an explicit order);
       - a shuffle channel's pools are a file of their own
         (<store>c/<num>.json), attached with net.attach() before the channel
         is scheduled; until then net.ready() is false and the channel has no
         slots, rather than wrong ones;
       - titles, files and episode numbers are records in chunks
         (<store>r/<k>.json), loaded with net.addRecords(). A slot's title is
         read from them whenever it is asked for, so a guide drawn before they
         arrive fills in when they do.
     Every value is a pure function of the files, so the schedule is the same
     whatever order they load in. */
  var B36=36;
  /* "a,b,c" in base 36 -> [ints]; with delta, each is the gap from the last */
  function dec(str,delta){
    var out=[]; if(!str) return out;
    var parts=String(str).split(','), last=0;
    for(var i=0;i<parts.length;i++){ var v=parseInt(parts[i],B36); if(delta){ v+=last; last=v; } out.push(v); }
    return out;
  }
  function enc(list,delta){
    var out=new Array(list.length), last=0;
    for(var i=0;i<list.length;i++){ var v=list[i]; out[i]=(delta?v-last:v).toString(B36); if(delta) last=v; }
    return out.join(',');
  }
  /* a programme's running time and tags, also into its record if that came first */
  function setST(ed,p,secs,tags){
    ed.S[p]=secs; if(tags!=null) ed.T[p]=tags;
    var pr=ed.progs[p]; if(pr){ pr[1]=secs; pr[4]=ed.T[p]; }
  }
  function setParts(ed,p,ps){
    ed.PT[p]=ps;
    var pr=ed.progs[p]; if(pr&&pr[7]) pr[7]=pr[7].map(function(x,j){ return [x[0],x[1],ps[j]]; });
  }
  /* What a catalogue edition leaves out of a channel because it follows from
     the rest: the seed, the block title, and a series channel's short name,
     colour, logo and description. The build checks that each one it leaves out
     is exactly what this gives back. */
  var SHAPES=['oval','rect','circle','shield','diamond'];
  function hsl(h,sat,l){
    function f(n){ var k=(n+h/30)%12, a=sat*Math.min(l,1-l); return ('0'+Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16)).slice(-2); }
    return '#'+f(0)+f(8)+f(4);
  }
  function initials(n){
    var w=n.replace(/^(the|a|an|les|le|la|die|der)\s+/i,'').split(/[\s:&,-]+/).filter(function(x){ return /\p{L}|\d/u.test(x); });
    return (w.length>=2?w.slice(0,3).map(function(x){ return Array.from(x)[0]; }).join(''):Array.from(w[0]||n).slice(0,3).join('')).toUpperCase();
  }
  function seriesDesc(c){
    var y=c.series.years||[], y0=y[0], y1=y[1], n=c.count, se=c.series.seasons||0;
    return c.name+(y0?' ('+(y0===y1?y0:y0+'–'+y1)+')':'')+': '+n+' episode'+(n===1?'':'s')+(se>1?' across '+se+' seasons':'')+
      ', in order, around the clock. A '+c.series.kind+' from the Picture Show catalogue.';
  }
  function fillDefaults(c){
    if(!c.seed) c.seed=c.id;
    if(!c.blockTitle) c.blockTitle='Short Subjects';
    if(c.type!=='series') return c;
    var sid=c.id.replace(/^series:/,''), h=hash32(sid)%360;
    if(!c.color) c.color=hsl(h,0.42,0.42);
    if(!c.logo) c.logo={mark:initials(c.name),shape:SHAPES[h%5]};
    if(!c.short) c.short=c.name.length>22?c.name.replace(/^the\s+/i,'').slice(0,21).trim()+'…':c.name;
    if(!c.desc&&c.series) c.desc=seriesDesc(c);
    return c;
  }
  function prepStore(ed){
    var N=ed.count||0;
    ed.S=new Uint32Array(N); ed.T=new Uint32Array(N); ed.PT={}; ed.progs=ed.progs||[];
    var f=ed.filler||[], fs=dec(ed.fillerS), ft=dec(ed.fillerT);
    for(var i=0;i<f.length;i++){ ed.S[f[i]]=fs[i]; ed.T[f[i]]=ft[i]; }
  }
  /* a sequential channel's order and running times, decoded on first use */
  function prepSeq(ed,ch){
    if(ch.seq||!ed.S) return;
    var secs=dec(ch.secs), seq;
    if(ch.range){ seq=new Array(ch.range[1]); for(var i=0;i<seq.length;i++) seq[i]=ch.range[0]+i; }
    else seq=dec(ch.seqx);
    for(var j=0;j<seq.length;j++) setST(ed,seq[j],secs[j],null);
    if(ch.parts) for(var k in ch.parts) setParts(ed,+k,ch.parts[k]);
    ch.seq=seq;
  }
  /* a shuffle channel's pools from <store>c/<num>.json */
  function attachLane(ed,L,d){
    var ids=dec(d.ids,true), s=dec(d.s), t=dec(d.t), pool={f:[],m:[],s:[]};
    for(var i=0;i<ids.length;i++){
      var p=ids[i]; setST(ed,p,s[i],t[i]);
      pool[s[i]>=2400?'f':s[i]>=900?'m':'s'].push(p);
    }
    L.pool=pool; L.W=d.W; L.minPad=d.minPad;
    if(d.parts) for(var k in d.parts) setParts(ed,+k,d.parts[k]);
  }
  function secsOf(ed,p){ return ed.S?ed.S[p]:ed.progs[p][1]; }
  function tagsOf(ed,p){ return ed.T?ed.T[p]:ed.progs[p][4]; }
  /* each part's running time, or 0 for a programme in one piece */
  function partSecs(ed,p){
    if(ed.S) return ed.PT[p]||0;
    var parts=ed.progs[p][7];
    return parts&&parts.length?parts.map(function(x){ return x[2]; }):0;
  }
  function progSecs(ed,i){ return secsOf(ed,i); }

  /* ---------- a programme's shape ---------- */
  /* progs[i] = [id, secs, title, year, tagBits, file, alts, parts, ep, series, season] */

  /* items a programme occupies: one per part, back to back from `at` */
  function progItems(ed,p,at){
    var parts=partSecs(ed,p), out=[];
    if(parts&&parts.length){
      for(var k=0;k<parts.length;k++){ out.push({p:p,part:k,start:at,end:at+parts[k]*1000}); at+=parts[k]*1000; }
    } else out.push({p:p,part:-1,start:at,end:at+secsOf(ed,p)*1000});
    return out;
  }

  /* ---------- sequential channels: the whole run, looped ---------- */
  Network.prototype.seqPlan=function(ed,ch){
    var self=this;
    return this.memo('seq|'+ed.id+'|'+ch.num,function(){
      prepSeq(ed,ch);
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
  /* Where a sequential channel's loop is counted from: the start of its edition,
     or -- when the build found its programmes, order and running times unchanged
     from the edition before -- the moment that earlier loop began (`epoch`), so
     the run carries on across the change instead of starting over. */
  function seqEpoch(ed,ch){ return ch.epoch!=null&&ch.epoch<=ed.from?ch.epoch:ed.from; }
  Network.prototype.seqSlotAt=function(ed,ch,t){
    var plan=this.seqPlan(ed,ch);
    if(!plan.total) return null;
    var since=t-seqEpoch(ed,ch), loop=Math.floor(since/plan.total), r=since-loop*plan.total;
    var lo=0, hi=plan.slots.length-1;
    while(lo<hi){ var mid=(lo+hi+1)>>1; if(plan.pre[mid]<=r) lo=mid; else hi=mid-1; }
    return this.seqSlot(ed,ch,plan,loop,lo);
  };
  Network.prototype.seqSlot=function(ed,ch,plan,loop,k){
    var s=plan.slots[k], start=seqEpoch(ed,ch)+loop*plan.total+plan.pre[k];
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
    /* a programme's place in the previous pass: a typed array indexed by id
       where ids are dense (a catalogue edition), so a pool of half a million
       costs milliseconds */
    var pos=net.memo(key,function(){
      var a=net.perm(self.ed,self.ch,self.key,self.kind,c-1), i, m;
      if(self.ed.count){ m=new Int32Array(self.ed.count); for(i=0;i<a.length;i++) m[a[i]]=i; }
      else { m={}; for(i=0;i<a.length;i++) m[a[i]]=i; }
      return m;
    });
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
        if(self.pad(secsOf(ed,p)*1000)>limit) return false;
        if(watershed&&(tagsOf(ed,p)&watershed)&&np.h>=6&&np.h<21) return false;
        return true;
      };
      var scorer=function(p){
        var tags=tagsOf(ed,p), s=1+R()*1.5;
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
          var sp=Sx.s.pick(function(p){ return secsOf(ed,p)*1000<=gap&&accept(p,rem); },scorer,1,10);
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

  /* title and description of a slot, for the guide. They are read from the
     programme records each time they are asked for, so a slot scheduled before
     its records arrived (a catalogue edition) shows them as soon as they do;
     until then the title is the channel's own name and `missing` lists the
     programmes still to load. */
  function label(slot,ed,ch){
    var progs=slot.progs, P=ed.progs, o={title:null,year:null,series:undefined,ep:undefined,lineup:undefined,missing:null};
    var miss=[];
    for(var i=0;i<progs.length;i++) if(!P[progs[i]]) miss.push(progs[i]);
    if(miss.length) o.missing=miss;
    if(!progs.length){ o.title=slot.kind==='break'?'Station Break':'Interlude'; return o; }
    if(slot.kind==='program'||progs.length===1){
      var pr=P[progs[0]];
      if(!pr){ o.title=ch.name; return o; }
      o.title=pr[2]; o.year=pr[3]||null;
      if(pr[9]) o.series=pr[9];
      if(pr[8]) o.ep=pr[8];
      return o;
    }
    var first=P[progs[0]], ser=first?first[9]:0, same=!!ser;
    for(var j=1;j<progs.length&&same;j++) if(!P[progs[j]]||P[progs[j]][9]!==ser) same=false;
    o.title=same?ser:(ch.blockTitle||'Short Subjects');
    o.lineup=progs.map(function(p){ return P[p]?P[p][2]:'…'; });
    return o;
  }
  var LABELS=['title','year','series','ep','lineup','missing'];
  Network.prototype.dress=function(slot,ed,ch){
    var progs=[], seen={};
    slot.items.forEach(function(it){ if(it.p!=null&&!seen[it.p]){ seen[it.p]=1; progs.push(it.p); } });
    slot.progs=progs;
    slot.edition=ed.id;
    if(!ed.store){
      /* an inline edition has every record: label once */
      var o=label(slot,ed,ch);
      slot.title=o.title; if(slot.kind==='program'||progs.length===1) slot.year=o.year;
      if(o.series) slot.series=o.series;
      if(o.ep) slot.ep=o.ep;
      if(o.lineup) slot.lineup=o.lineup;
      return slot;
    }
    /* one prototype per edition carries the label getters, so a slot costs no
       more than an inline edition's */
    var proto=ed.slotProto||(ed.slotProto=slotProto(ed));
    var o=Object.create(proto);
    for(var k in slot) if(Object.prototype.hasOwnProperty.call(slot,k)) o[k]=slot[k];
    return o;
  };
  function slotProto(ed){
    var proto={};
    LABELS.forEach(function(k){
      Object.defineProperty(proto,k,{enumerable:false,configurable:true,get:function(){ return label(this,ed,ed.byNum[this.ch]||{})[k]; }});
    });
    /* serialised (the page's state, a test's comparison) with its labels */
    Object.defineProperty(proto,'toJSON',{enumerable:false,value:function(){
      var o={}, self=this;
      for(var k in self) if(Object.prototype.hasOwnProperty.call(self,k)) o[k]=self[k];
      LABELS.forEach(function(k){ var v=self[k]; if(v!==undefined&&v!==null) o[k]=v; });
      return o;
    }});
    return proto;
  }

  /* ---------- catalogue editions: what is loaded ---------- */
  /* Is channel `num` ready to schedule at time t? (Always, except a catalogue
     edition's shuffle channel whose pools have not been attached.) */
  Network.prototype.ready=function(num,t){
    var ed=this.editionAt(t), ch=ed.byNum[num];
    return !ch||!ch.ext||!!ch.loaded;
  };
  /* what has to be fetched before channel `num` can be scheduled at t:
     null, or {edition, url} */
  Network.prototype.needs=function(num,t){
    var ed=this.editionAt(t), ch=ed.byNum[num];
    if(!ch||!ch.ext||ch.loaded) return null;
    return {edition:ed.id, num:num, url:ed.store+'c/'+(ch.file||num)+'.json'};
  };
  Network.prototype.editionById=function(id){
    for(var i=0;i<this.editions.length;i++) if(this.editions[i].id===id) return this.editions[i];
    return null;
  };
  /* attach a channel's file (the JSON of <store>c/<num>.json): a shuffle
     channel's pools, or a long sequential channel's order and running times */
  Network.prototype.attach=function(edId,num,d){
    var ed=this.editionById(edId), ch=ed&&ed.byNum[num];
    if(!ch||ch.loaded) return;
    if(ch.strategy==='sequential'){ ch.seqx=d.seqx; ch.secs=d.secs; if(d.parts) ch.parts=d.parts; prepSeq(ed,ch); }
    else {
      attachLane(ed,ch,d);
      if(d.lanes){ ch.lanes={}; for(var k in d.lanes){ ch.lanes[k]={}; attachLane(ed,ch.lanes[k],d.lanes[k]); } }
    }
    ch.loaded=true;
  };
  /* the record chunks the programmes `ps` of edition `edId` need: [k...] */
  Network.prototype.chunksFor=function(edId,ps){
    var ed=this.editionById(edId), out=[], seen={};
    if(!ed||!ed.store) return out;
    for(var i=0;i<ps.length;i++){ var p=ps[i]; if(ed.progs[p]) continue; var k=Math.floor(p/ed.chunk); if(!seen[k]){ seen[k]=1; out.push(k); } }
    return out;
  };
  Network.prototype.chunkURL=function(edId,k){ var ed=this.editionById(edId); return ed.store+'r/'+k+'.json'; };
  /* a chunk of records: rec = [item, title, year, file, alts, ep, series, season, partFiles] */
  Network.prototype.addRecords=function(edId,k,recs){
    var ed=this.editionById(edId); if(!ed) return;
    var base=k*ed.chunk;
    for(var i=0;i<recs.length;i++){
      var p=base+i, r=recs[i]; if(!r) continue;
      var ps=ed.PT[p], parts=0;
      if(r[8]&&r[8].length) parts=r[8].map(function(x,j){ return [x[0],x[1]||0,ps?ps[j]:0]; });
      ed.progs[p]=[r[0],ed.S[p],r[1],r[2],ed.T[p],r[3],r[4],parts,r[5],r[6],r[7]==null?-1:r[7]];
    }
  };

  /* ---------- queries ---------- */
  /* the slot on the air on channel `num` at time t */
  Network.prototype.slotAt=function(num,t){
    var ed=this.editionAt(t), ch=ed.byNum[num];
    if(!ch||(ch.ext&&!ch.loaded)) return null;
    if(ch.strategy==='sequential'){
      var s=this.seqSlotAt(ed,ch,t);
      /* A new edition takes over at a broadcast-day boundary. Shuffle days end
         exactly there; a looping sequential run does not, so whatever it has
         on at that moment is cut short there. */
      var nx=s&&this.nextEditionAfter(s.start), nc=nx&&nx.byNum[num];
      /* ...unless the next edition carries the same loop on from the same epoch */
      if(nc&&nc.strategy==='sequential'&&nc.epoch!=null&&nc.epoch===seqEpoch(ed,ch)) return s;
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
    var c=Object.create(Object.getPrototypeOf(s));
    for(var k in s) if(Object.prototype.hasOwnProperty.call(s,k)) c[k]=s[k];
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
    enc:enc, dec:dec, fillDefaults:fillDefaults,
    hash32:hash32, rng:rng, easternOffsetMin:easternOffsetMin, netParts:netParts,
    MIN:MIN, HOUR:HOUR, DAY:DAY
  };
})();
if(typeof module!=='undefined'&&module.exports) module.exports=TVEngine;
