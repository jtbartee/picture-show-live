/* ================= Picture Show Television =================
   The TV Guide mode: a continuously programmed network that nobody broadcasts.
   The schedule is a pure function of the manifest and the clock (src/js/tv/
   engine.js); this file is the set around it -- the player that joins a
   programme at the right moment, the guide, channel surfing, favourites.

   It shares nothing with the On Demand player but the page: its own <video>,
   its own preferences, and it never resumes anything -- a live channel is
   always wherever the broadcast is now. */
var TV=(function(){
  var M=window.PICTURE_SHOW_TV_DATA;
  var off={available:false,show:function(){},hide:function(){},isOn:function(){ return false; },lastMode:function(){ return 'od'; }};
  if(!M||!M.editions||!M.editions.length||typeof TVEngine==='undefined') return off;

  var net=TVEngine.create(M);
  /* Home television (tools/home/): the same network, built from a personal
     media library and served from this computer. Its files come from the local
     server, never the Archive. */
  var HOME=M.home||null;
  /* Guide categories (tools/tv/build-tv.mjs, "categories"): a channel appears under
     every category that fits it -- its type, its band, and what its programming is --
     with its one number and schedule. Published as bit masks by channel number. */
  var CATS=(M.categories||[]).filter(function(k){ return k.kind!=='decade'; }), DECS=(M.categories||[]).filter(function(k){ return k.kind==='decade'; });
  var CLS=(function(){
    var k=M.classes, out={}; if(!k) return out;
    var n=TVEngine.dec(k.nums,true), cm=TVEngine.dec(k.cm), dm=TVEngine.dec(k.dm);
    for(var i=0;i<n.length;i++) out[n[i]]=[cm[i],dm[i]];
    out.cats=k.cats; out.decades=k.decades;
    return out;
  })();
  /* the ids of a channel's categories (memoised on the channel object) */
  function catsOf(c){
    if(c._cats) return c._cats;
    var r=CLS[c.num], ids=[];
    if(r){
      CLS.cats.forEach(function(id,i){ if(r[0]&(1<<i)) ids.push(id); });
      CLS.decades.forEach(function(id,i){ if(r[1]&(1<<i)) ids.push(id); });
    } else if(c.cat) ids.push(c.cat);
    if(c.adult&&ids.indexOf('adult')<0) ids.push('adult');
    c._set={}; ids.forEach(function(id){ c._set[id]=1; });
    return (c._cats=ids);
  }
  function inCat(c,id){ catsOf(c); return !!c._set[id]; }
  /* where a programme comes from, for "see the source" links */
  function sourcePage(pr){
    var id=pr[0];
    if(/^yt:/.test(id)) return 'https://www.youtube.com/watch?v='+encodeURIComponent(id.slice(3));
    if(HOME) return '';
    return 'https://archive.org/details/'+encodeURIComponent(id);
  }
  function setSource(pr){
    var a=$('#tvArchive'), u=pr&&sourcePage(pr);
    a.hidden=!u; if(u){ a.href=u; a.textContent=sourceName(pr)+' page ↗'; }
  }
  function sourceName(pr){ return /^yt:/.test(pr[0])?'YouTube':HOME?'your library':'Archive'; }
  if(HOME){
    /* at home the set says whose network it is, and what it is for */
    var hf=$('#tvFoot');
    if(hf){
      hf.textContent='';
      var hp=el('p'); hp.appendChild(el('strong',null,'Home television: '+HOME.library+'.'));
      hp.appendChild(document.createTextNode(' A private network built from your own media library and played from this computer, '+
        'for household viewing. Its channels, numbers and schedule are generated the same way as Picture Show Television’s; '+
        'its files never leave your network.'));
      hf.appendChild(hp);
    }
    document.documentElement.classList.add('ps-home');
  }
  var MIN=60000, HOUR=3600000, DAY=86400000;
  var tvRoot=$('#tv');

  /* ---------- preferences (versioned; anything malformed is ignored) ---------- */
  /* A channel that changed number keeps its old one as an alias (the
     performer and director channels moved from the 200s to the 900s when
     series channels arrived); favourites, links and typed numbers follow it. */
  var ALIAS=M.aliases||{};
  /* An alias is followed only while the old number is not itself on the air:
     before a new edition takes over, the old line-up (and its numbers) is
     still the broadcast. Stored preferences, read before the clock exists,
     always move to the new numbers. */
  function canon(n){ n=+n; for(var i=0;i<5&&ALIAS[n]&&!(clock&&net.channel(n,clock.now()));i++) n=+ALIAS[n]; return n; }
  var PK='pictureshow.tv.v1';
  var prefs={v:1,last:0,prev:0,favs:[],mode:'od',view:'',big:false,vol:1,muted:false,filter:'all',decade:'',adult:false,chw:0};
  (function(){
    try{
      var j=JSON.parse(localStorage.getItem(PK)||'null');
      if(!j||typeof j!=='object'||j.v!==1) return;
      var chNum=function(n){ return typeof n==='number'&&n%1===0&&n>=100&&n<=99999; };
      if(chNum(j.last)) prefs.last=canon(j.last);
      if(chNum(j.prev)) prefs.prev=canon(j.prev);
      if(Array.isArray(j.favs)) prefs.favs=j.favs.filter(chNum).map(canon).filter(function(n,i,a){ return a.indexOf(n)===i; }).slice(0,500);
      if(j.mode==='tv'||j.mode==='od') prefs.mode=j.mode;
      if(j.view==='grid'||j.view==='list') prefs.view=j.view;
      prefs.big=j.big===true;
      if(typeof j.vol==='number'&&j.vol>=0&&j.vol<=1) prefs.vol=j.vol;
      prefs.muted=j.muted===true;
      if(typeof j.filter==='string'&&j.filter.length<40) prefs.filter=j.filter;
      if(typeof j.decade==='string'&&/^d\d{4}$/.test(j.decade)) prefs.decade=j.decade;
      prefs.adult=j.adult===true;
      if(typeof j.chw==='number'&&j.chw>=110&&j.chw<=640) prefs.chw=Math.round(j.chw);
    }catch(e){}
  })();
  var saveT=null;
  function savePrefs(){
    clearTimeout(saveT);
    saveT=setTimeout(function(){ try{ localStorage.setItem(PK,JSON.stringify(prefs)); }catch(e){} },200);
  }

  /* ---------- the clock: the device's, corrected if it is clearly wrong ---------- */
  var clock={skew:0,test:0,now:function(){ return Date.now()+this.skew+this.test; }};
  /* The browser tests inject window.__PS_TV_TEST__ before the page runs, to fix
     the clock and point the player at local fixtures. Nothing else sets it. */
  var TEST=window.__PS_TV_TEST__||null;
  if(TEST&&typeof TEST.offset==='number') clock.test=TEST.offset;
  var skewChecked=false;
  function checkSkew(){
    if(skewChecked||TEST||!/^https?:/.test(location.protocol)) return;
    skewChecked=true;
    var t0=Date.now();
    fetch(location.href.split('#')[0],{method:'HEAD',cache:'no-store'}).then(function(r){
      var d=Date.parse(r.headers.get('date')||''), t1=Date.now();
      if(!isFinite(d)) return;
      var skew=d+500-(t0+t1)/2;          /* Date has whole seconds */
      if(Math.abs(skew)>120000){
        clock.skew=skew;
        note('Your device’s clock is '+Math.round(Math.abs(skew)/60000)+' minutes '+(skew>0?'slow':'fast')+
             '; the guide is keeping the network’s time instead.');
        tune(S.num,{noHash:true,immediate:true,quiet:true});
      }
    }).catch(function(){});
  }

  /* ---------- formatting, in the viewer's own time zone ---------- */
  var fT=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
  var fDay=new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric'});
  var fWk=new Intl.DateTimeFormat(undefined,{weekday:'long'});
  function tf(t){ return fT.format(t); }
  function span(a,b){ return tf(a)+' – '+tf(b); }
  function tzName(){
    try{
      var p=new Intl.DateTimeFormat(undefined,{timeZoneName:'short'}).formatToParts(clock.now());
      for(var i=0;i<p.length;i++) if(p[i].type==='timeZoneName') return p[i].value;
    }catch(e){}
    return '';
  }
  function dayWord(t){
    var a=new Date(clock.now()), b=new Date(t);
    var d0=new Date(a.getFullYear(),a.getMonth(),a.getDate()), d1=new Date(b.getFullYear(),b.getMonth(),b.getDate());
    var n=Math.round((d1-d0)/DAY);
    return n===0?'Today':n===1?'Tomorrow':n===-1?'Yesterday':fDay.format(t);
  }
  function mins(ms){ return spoken(Math.round(ms/1000)); }

  /* ---------- channels and programmes ---------- */
  /* the line-up in number order, sorted once per edition */
  var chSorted=null, chFor=null;
  /* Adult channels (docs/TV.md, "Adult programming") are left out of everything a
     viewer browses -- the guide, surfing, search, favourites, counts -- unless adult
     channels are turned on in this browser. A visibility setting, not age verification. */
  var chAdult=null;
  function chans(){
    var l=net.channelsAt(clock.now());
    if(l!==chFor||chAdult!==prefs.adult){
      chFor=l; chAdult=prefs.adult;
      chSorted=l.filter(function(c){ return prefs.adult||!c.adult; }).sort(function(a,b){ return a.num-b.num; });
      hayCache={}; catCount=null;
    }
    return chSorted.slice();
  }
  var hayCache={}, catCount=null;
  function chanAny(num){ return num?net.channel(canon(num),clock.now()):null; }
  function chan(num){ var c=chanAny(num); return c&&c.adult&&!prefs.adult?null:c; }
  function isFav(num){ return prefs.favs.indexOf(canon(num))>=0; }
  function logo(c){
    var s=el('span','tvl '+((c.logo&&c.logo.shape)||'rect'),(c.logo&&c.logo.mark)||String(c.num));
    s.style.setProperty('--c',c.color||'#c9a227');
    s.setAttribute('aria-hidden','true');
    return s;
  }
  function edOf(slot){
    for(var i=0;i<net.editions.length;i++) if(net.editions[i].id===slot.edition) return net.editions[i];
    return net.editionAt(slot.start);
  }
  /* A catalogue edition's records load in chunks (see below); until a
     programme's arrives it reads as a placeholder with its running time. */
  function prog(slot,p){
    var ed=edOf(slot), pr=ed.progs[p];
    if(pr) return pr;
    ensureRecords(ed.id,[p]);
    var pt=ed.PT&&ed.PT[p];
    return ['',ed.S?ed.S[p]:0,'…',0,0,'',0,pt?pt.map(function(x){ return ['',0,x]; }):0,0,0,-1];
  }

  /* ---------- catalogue editions: loading what a channel needs ----------
     The whole catalogue is on the air, far too much to put in the page. A
     shuffle channel's pools (tv/<edition>/c/<num>.json) load when the channel
     is tuned or comes into view in the guide, and programme records -- titles,
     files, episode numbers -- in chunks (tv/<edition>/r/<k>.json) when a slot
     that needs them is shown. The schedule does not depend on load order: the
     engine computes nothing for a channel until its pools are attached. */
  var LD={ch:{},rec:{},timer:0,failed:{}};
  function getJSON(url){
    return fetch(url).then(function(r){ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); });
  }
  function ensureChannel(num,t){
    var n=net.needs(num,t); if(!n) return null;
    var k=n.edition+'|'+num;
    if(!LD.ch[k]) LD.ch[k]=getJSON(n.url).then(function(d){ net.attach(n.edition,num,d); loaded(); },
      function(e){ delete LD.ch[k]; throw e; });
    return LD.ch[k];
  }
  function ensureRecords(edId,ps){
    var ks=net.chunksFor(edId,ps), ws=[];
    ks.forEach(function(k){
      var key=edId+'|'+k;
      if(!LD.rec[key]) LD.rec[key]=getJSON(net.chunkURL(edId,k)).then(function(r){ net.addRecords(edId,k,r); loaded(); },
        function(e){ delete LD.rec[key]; throw e; });
      ws.push(LD.rec[key]);
    });
    if(!ws.length) return null;
    var all=Promise.all(ws); all.catch(function(){});
    return all;
  }
  function ensureSlot(s){ var m=s&&s.missing; return m&&m.length?ensureRecords(s.edition,m):null; }
  /* channel pools and records for every channel in view, in one pass */
  function ensureView(nums,ta,tb){
    nums.forEach(function(num){ var w=ensureChannel(num,ta)||ensureChannel(num,tb); if(w) w.catch(function(){}); });
  }
  function loaded(){
    if(LD.timer) return;
    LD.timer=setTimeout(function(){
      LD.timer=0; if(!visible) return;
      shown.key=''; renderNow(); scheduleRender();
      if(view==='list') renderList();
      if(!miniEl.hidden) Array.prototype.forEach.call(miniList.querySelectorAll('.mp[data-wait]'),function(mp){ delete mp.dataset.done; delete mp.dataset.wait; miniFill(mp.parentNode); });
    },80);
  }
  /* [id, secs, title, year, tags, file, alts, parts, chapter or episode, series, season (-1: none)] */
  function slotLabel(s){
    if(s.series&&s.ep) return s.series+' — '+s.title;
    return s.title;
  }
  function slotMeta(s){
    var bits=[];
    if(s.kind==='program'&&s.progs.length){
      var pr=prog(s,s.progs[0]);
      if(pr[10]!=null&&pr[10]>=0&&pr[8]&&!/^S\d+ E\d+/.test(pr[2])) bits.push('S'+pr[10]+' E'+pr[8]);
      else if(pr[9]&&pr[8]&&!/^(?:Episode|Chapter) \d+/.test(pr[2])) bits.push((s.ep&&pr[10]==null?'Chapter ':'Episode ')+pr[8]);
      if(pr[3]) bits.push(String(pr[3]));
      bits.push(spoken(pr[1]));
      if(pr[7]&&pr[7].length>1) bits.push('in '+pr[7].length+' parts');
    } else if(s.kind==='block'||s.kind==='interlude'){
      bits.push(s.progs.length+(s.progs.length===1?' short':' shorts'));
      var ys=s.progs.map(function(p){ return prog(s,p)[3]; }).filter(Boolean).sort();
      if(ys.length) bits.push(ys[0]===ys[ys.length-1]?String(ys[0]):ys[0]+'–'+ys[ys.length-1]);
    }
    if(s.cut) bits.push('cut short by a schedule change');
    return bits.join(' · ');
  }
  /* the On Demand address of one programme, for "watch from the beginning" */
  function odHash(pr){
    var f=FILM_BY_ID[pr[0]];
    if(!f) return '';
    var file=pr[5]||(pr[7]&&pr[7][0]&&pr[7][0][0])||'';
    if(file&&file!==f.video&&f.eps>1) return '#/f/'+encodeURIComponent(f.id)+'/e/'+encodeURIComponent(progStem(file).toLowerCase());
    return '#/f/'+encodeURIComponent(f.id);
  }
  function sourcesFor(slot,item){
    var pr=prog(slot,item.p), id=pr[0], files=[];
    if(item.part>=0&&pr[7]&&pr[7][item.part]){ var pt=pr[7][item.part]; files=[pt[0]].concat(pt[1]||[]); }
    else if(pr[5]) files=[pr[5]].concat(pr[6]||[]);
    else { var f=FILM_BY_ID[id]; if(f) files=[f.video].concat(f.alts||[]); }
    var seen={};
    return files.filter(function(x){ if(!x||seen[x]) return false; seen[x]=1; return true; })
      .map(function(x,i){
        if(mediaMap){ var u=mediaMap(id,x,i); if(u) return u; }
        if(/^yt:/.test(x)) return x;
        if(HOME) return HOME.media+encPath(x);
        return 'https://archive.org/download/'+encodeURIComponent(id)+'/'+encPath(x);
      });
  }
  /* tests only: send a print's request somewhere else (a local fixture, a 404) */
  var mediaMap=(TEST&&typeof TEST.media==='function')?TEST.media:null;

  /* ================= the set ================= */
  var vEl=$('#tvVid'), vid=vEl, scr=$('#tvScreen'), card=$('#tvCard'), watchBtn=$('#tvWatch'), spinEl=$('#tvSpin');
  var osd=$('#tvOSD'), entryEl=$('#tvEntry'), bug=$('#tvBug'), liveEl=$('#tvLive'), toLive=$('#tvToLive');
  var playBtn=$('#tvPlay'), muteBtn=$('#tvMute'), volIn=$('#tvVol'), chNum=$('#tvChNum');
  var visible=false;

  /* ---------- playback providers ----------
     Playback compatibility is its own layer: a programme's file says how it
     plays, never whether it may be broadcast (that was settled before it was
     scheduled). "yt:<id>" is an authorized third-party embed (a rights
     holder's own YouTube upload, tools/tv/sources.json); anything else is a
     file the <video> element streams. The embed is wrapped in a shim with the
     <video> element's interface -- currentTime, duration, paused, play(),
     volume, the same events -- so tuning, the live offset, drift correction,
     encoding fallback and standby are one code path for both. */
  var EMBED=(function(){
    var L={}, box=null, pl=null, st={src:'',paused:true,ready:false,vol:1,muted:false,dur:NaN,ct:0,gen:0,want:null};
    var api=null;
    function fire(t){ (L[t]||[]).slice().forEach(function(f){ try{ f({type:t,target:shim}); }catch(e){} }); }
    function YTlib(){
      if(TEST&&TEST.yt) return Promise.resolve(TEST.yt);
      if(window.YT&&window.YT.Player) return Promise.resolve(window.YT);
      if(api) return api;
      api=new Promise(function(res,rej){
        var prev=window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady=function(){ if(prev) try{ prev(); }catch(e){} res(window.YT); };
        var sc=document.createElement('script'); sc.src='https://www.youtube.com/iframe_api'; sc.async=true;
        sc.onerror=function(){ api=null; rej(new Error('the embedded player could not be loaded')); };
        document.head.appendChild(sc);
      });
      return api;
    }
    function destroy(){
      st.gen++; st.ready=false; st.paused=true; st.dur=NaN; st.want=null;
      if(pl){ try{ pl.destroy(); }catch(e){} pl=null; }
      if(box){ box.remove(); box=null; }
    }
    function load(src){
      destroy(); st.src=src;
      var gen=st.gen, id=src.replace(/^yt:/,'');
      box=document.createElement('div'); box.className='tvEmbed'; box.setAttribute('aria-label','Live channel (embedded player)');
      var host=document.createElement('div'); box.appendChild(host);
      vEl.insertAdjacentElement('afterend',box);
      YTlib().then(function(YT){
        if(gen!==st.gen) return;
        pl=new YT.Player(host,{videoId:id,host:'https://www.youtube-nocookie.com',width:'100%',height:'100%',
          playerVars:{autoplay:0,controls:0,disablekb:1,fs:0,rel:0,playsinline:1,iv_load_policy:3,modestbranding:1,origin:location.origin},
          events:{
            onReady:function(){ if(gen!==st.gen) return; st.ready=true; st.dur=+pl.getDuration()||NaN;
              try{ pl.setVolume(Math.round(st.vol*100)); if(st.muted) pl.mute(); else pl.unMute(); }catch(e){}
              fire('loadedmetadata'); fire('canplay'); },
            onStateChange:function(e){ if(gen!==st.gen) return;
              var d=e.data;
              if(d===1){ st.paused=false; if(st.want){ st.want.res(); st.want=null; } fire('play'); fire('playing'); }
              else if(d===2){ st.paused=true; fire('pause'); }
              else if(d===3){ fire('waiting'); }
              else if(d===0){ st.paused=true; fire('ended'); } },
            onError:function(){ if(gen!==st.gen) return; if(st.want){ st.want.rej({name:'NotSupportedError'}); st.want=null; } fire('error'); }
          }});
      },function(){ if(gen===st.gen) fire('error'); });
    }
    var shim={
      addEventListener:function(t,f){ (L[t]=L[t]||[]).push(f); },
      getAttribute:function(a){ return a==='src'?(st.src||null):null; },
      removeAttribute:function(a){ if(a==='src'){ st.src=''; destroy(); } },
      load:function(){},
      pause:function(){ if(pl&&st.ready) try{ pl.pauseVideo(); }catch(e){} },
      play:function(){
        if(!pl||!st.ready) return Promise.reject({name:'AbortError'});
        if(st.want){ st.want.rej({name:'AbortError'}); st.want=null; }
        return new Promise(function(res,rej){
          st.want={res:res,rej:rej};
          try{ pl.playVideo(); }catch(e){}
          var gen=st.gen;
          /* a browser that wants a click first leaves the embed unstarted */
          setTimeout(function(){ if(st.want&&gen===st.gen&&st.paused){ var w=st.want; st.want=null; w.rej({name:'NotAllowedError'}); } },4000);
        });
      },
      set src(v){ if(v) load(v); else this.removeAttribute('src'); }, get src(){ return st.src; },
      get currentSrc(){ return st.src; },
      get paused(){ return st.paused; },
      get seeking(){ return false; },
      get readyState(){ return st.ready?4:0; },
      get duration(){ return st.dur; },
      get currentTime(){ try{ return pl&&st.ready?+pl.getCurrentTime():0; }catch(e){ return 0; } },
      set currentTime(v){ if(pl&&st.ready) try{ pl.seekTo(v,true); }catch(e){} },
      get volume(){ return st.vol; }, set volume(v){ st.vol=v; if(pl&&st.ready) try{ pl.setVolume(Math.round(v*100)); }catch(e){} },
      get muted(){ return st.muted; }, set muted(v){ st.muted=!!v; if(pl&&st.ready) try{ if(v) pl.mute(); else pl.unMute(); }catch(e){} }
    };
    return shim;
  })();
  /* listeners go on both players; only the current one ever fires them for the current token */
  function onMedia(type,fn){ vEl.addEventListener(type,function(e){ if(vid===vEl) fn(e); }); EMBED.addEventListener(type,function(e){ if(vid===EMBED) fn(e); }); }
  function useMedia(src){
    var next=/^yt:/.test(src)?EMBED:vEl;
    if(next!==vid){
      var other=vid; vid=next;
      try{ other.pause(); }catch(e){}
      if(other.getAttribute('src')){ other.removeAttribute('src'); try{ other.load(); }catch(e){} }
      vid.volume=prefs.vol; vid.muted=prefs.muted;
    }
    scr.classList.toggle('embed',vid===EMBED);
  }
  /* token: every tune, and every programme change, takes a new one; anything
     asynchronous that finishes for an old token does nothing. That is what
     makes rapid surfing safe. */
  var S={num:0,prev:prefs.prev||0,token:0,vtok:-1,slot:null,item:null,srcs:[],si:0,state:'idle',
         paused:false,behind:false,needsGesture:false,lastSeek:0,timers:{}};

  function later(name,fn,ms){ clearTimeout(S.timers[name]); S.timers[name]=setTimeout(fn,ms); }
  function clearTimers(){ for(var k in S.timers) clearTimeout(S.timers[k]); S.timers={}; }
  function spin(on){ spinEl.hidden=!on; }
  function stopVideo(){
    try{ vid.pause(); }catch(e){}
    if(vid.getAttribute('src')){ vid.removeAttribute('src'); try{ vid.load(); }catch(e){} }
  }
  function note(msg){
    var n=$('#tvNote');
    n.textContent=msg; n.hidden=!msg;
    if(msg) later('note',function(){ n.hidden=true; },12000);
  }
  function replaceHash(h){ if(location.hash!==h){ try{ history.replaceState(history.state,'',h); }catch(e){ location.replace(h); } } }

  function tune(num,opt){
    opt=opt||{};
    var c=chan(num);
    if(!c){
      var hid=chanAny(num), back=chan(prefs.last)||chans()[0];
      if(hid&&hid.adult) note('Channel '+hid.num+' is an adult channel, and adult channels are turned off. Turn on “Show adult channels (18+)” in the guide to watch it. Here is channel '+back.num+'.');
      else if(num&&!opt.quiet) note('Channel '+num+' is not on the air. Here is channel '+back.num+'.');
      c=back;
    }
    else if(+num!==c.num&&canon(num)===c.num&&!opt.quiet) note('Channel '+num+' is now channel '+c.num+'.');
    if(S.num&&S.num!==c.num){ S.prev=S.num; prefs.prev=S.num; }
    S.num=c.num; prefs.last=c.num; savePrefs();
    if(!opt.noHash) replaceHash('#/tv/channel/'+c.num);
    S.paused=false; S.behind=false;
    var tok=++S.token;
    clearTimers();
    stopVideo(); hideCard(); watchBtn.hidden=true;
    scr.classList.add('tuning'); spin(true);
    S.slot=null; S.item=null;
    var now=net.nowAt(c.num,clock.now());
    if(now){ S.slot=now.slot; S.item=now.item; }
    renderNow(); markTuned(); syncLive();
    if(!opt.quiet) showOSD(c);
    /* while surfing, only the channel you stop on loads */
    later('load',function(){ load(tok); },opt.immediate?0:260);
  }

  function load(tok){
    if(tok!==S.token||!visible) return;
    /* a catalogue channel's pools, then the records of what is on */
    var wc=ensureChannel(S.num,clock.now());
    if(wc){ spin(true); wc.then(function(){ load(tok); },function(){ if(tok===S.token) standby('unavailable'); }); return; }
    var now=net.nowAt(S.num,clock.now());
    if(!now){ offAir(); return; }
    var wr=ensureSlot(now.slot);
    if(wr){ S.slot=now.slot; S.item=now.item; renderNow(); spin(true); wr.then(function(){ load(tok); },function(){ if(tok===S.token) standby('unavailable'); }); return; }
    var changed=!S.slot||S.slot.start!==now.slot.start;
    S.slot=now.slot; S.item=now.item;
    renderNow(); if(changed) markTuned();
    if(now.item.card){ stationBreak(); return; }
    S.srcs=sourcesFor(now.slot,now.item); S.si=0;
    if(!S.srcs.length){ standby('missing'); return; }
    startSource(tok);
  }
  function liveOffset(){ return S.item?Math.max(0,(clock.now()-S.item.start)/1000):0; }
  function startSource(tok){
    if(tok!==S.token) return;
    hideCard(); spin(!S.needsGesture);
    S.vtok=tok; S.state='loading';
    useMedia(S.srcs[S.si]);
    vid.src=S.srcs[S.si];
    /* a print that never starts is as bad as one that errors */
    later('watchdog',function(){
      if(tok===S.token&&S.state==='loading'&&!S.needsGesture) nextSource(tok,'stalled');
    },20000);
  }
  function nextSource(tok,why){
    if(tok!==S.token) return;
    S.si++;
    if(S.si<S.srcs.length) startSource(tok);       /* the same programme, another encode, same moment */
    else standby(why==='stalled'?'stalled':'unavailable');
  }
  function attemptPlay(tok){
    var p=vid.play();
    if(p&&p.catch) p.catch(function(err){
      if(tok!==S.token) return;
      if(err&&err.name==='NotAllowedError'){
        /* the browser wants a click before it will play sound */
        S.needsGesture=true; S.state='blocked';
        spin(false); scr.classList.remove('tuning');
        watchBtn.hidden=false;
      } else if(err&&err.name==='AbortError'){
        if(vid.readyState>=3&&vid.paused&&!S.paused) later('replay',function(){ if(tok===S.token&&vid.paused&&!S.paused) attemptPlay(tok); },300);
      } else if(err) nextSource(tok,'error');
    });
  }

  onMedia('loadedmetadata',function(){
    if(S.vtok!==S.token) return;
    var off=liveOffset(), d=vid.duration;
    if(isFinite(d)&&d>0&&off>=d-1){ ranShort(); return; }
    try{ vid.currentTime=off; }catch(e){}
    S.lastSeek=clock.now();
    if(S.needsGesture){ spin(false); scr.classList.remove('tuning'); watchBtn.hidden=false; S.state='blocked'; return; }
    attemptPlay(S.token);
  });
  onMedia('playing',function(){
    if(S.vtok!==S.token) return;
    S.state='playing'; S.needsGesture=false;
    clearTimeout(S.timers.watchdog);
    spin(false); watchBtn.hidden=true; scr.classList.remove('tuning');
    syncPlay(); syncLive();
  });
  onMedia('waiting',function(){ if(S.vtok===S.token&&!vid.paused) spin(true); });
  /* a play() that was interrupted (an AbortError from a load it raced with)
     leaves a ready picture sitting paused: start it */
  onMedia('canplay',function(){
    if(S.vtok===S.token&&S.state==='loading'&&vid.paused&&!S.needsGesture&&!S.paused) attemptPlay(S.token);
  });
  onMedia('error',function(){
    if(S.vtok!==S.token||!vid.getAttribute('src')) return;
    nextSource(S.token,'error');
  });
  onMedia('ended',function(){
    if(S.vtok!==S.token) return;
    if(S.behind){ returnToLive(); return; }
    ranShort();
  });
  onMedia('pause',function(){ syncPlay(); syncLive(); });
  onMedia('play',function(){ syncPlay(); });

  /* ---------- cards: station breaks, stand-by, off the air ---------- */
  function hideCard(){ card.hidden=true; }
  function nextOf(slot){
    var n=slot?net.after(S.num,slot.start,1)[0]:null;
    return n;
  }
  function showCard(o){
    var c=chan(S.num);
    stopVideo(); spin(false); scr.classList.remove('tuning'); watchBtn.hidden=true;
    card.style.setProperty('--cc',(c&&c.color)?shade(c.color):'#3d0710');
    var lg=card.querySelector('.cLogo'); lg.textContent=''; if(c) lg.appendChild(logo(c));
    card.querySelector('.cKick').textContent=o.kick||'';
    card.querySelector('.cTitle').textContent=o.title||'';
    card.querySelector('.cSub').textContent=o.sub||'';
    var nx=o.next, ne=card.querySelector('.cNext');
    ne.textContent=nx?('Up next at '+tf(nx.start)+': '+slotLabel(nx)):'';
    var bt=card.querySelector('.cBtns'); bt.textContent='';
    (o.buttons||[]).forEach(function(b){ bt.appendChild(b); });
    card.hidden=false;
    syncLive();
  }
  function shade(hex){
    var m=/^#?([0-9a-f]{6})$/i.exec(hex||''); if(!m) return '#3d0710';
    var n=parseInt(m[1],16), r=(n>>16)&255, g=(n>>8)&255, b=n&255, k=0.42;
    return 'rgb('+Math.round(r*k)+','+Math.round(g*k)+','+Math.round(b*k)+')';
  }
  function button(label,fn,primary){ var b=el('button','btn'+(primary?' primary':''),label); b.type='button'; b.addEventListener('click',fn); return b; }
  function stationBreak(){
    S.state='card';
    var c=chan(S.num);
    showCard({kick:'Station break',title:c?c.num+' · '+c.name:'',sub:'Picture Show Television',next:nextOf(S.slot)});
  }
  function ranShort(){
    S.state='card';
    var pr=S.item&&S.item.p!=null?prog(S.slot,S.item.p):null;
    showCard({kick:'Intermission',title:'Back at '+tf(S.slot.end),
      sub:pr?'The Archive’s print of “'+pr[2]+'” is shorter than the time the schedule gives it.':'',
      next:nextOf(S.slot)});
  }
  function standby(why){
    S.state='standby';
    var tok=S.token, pr=S.item&&S.item.p!=null?prog(S.slot,S.item.p):null;
    var arch=el('a','btn',(pr?sourceName(pr):'Archive')+' page ↗');
    if(pr&&sourcePage(pr)){ arch.href=sourcePage(pr); arch.target='_blank'; arch.rel='noopener noreferrer'; } else pr=pr&&sourcePage(pr)?pr:null;
    var whoSent=S.srcs.length&&/^yt:/.test(S.srcs[0])?'The embedded player':HOME?'Your library':'The Internet Archive';
    showCard({kick:'Please stand by',title:'This reel isn’t coming through',
      sub:(S.item&&S.item.p!=null?whoSent+' didn’t send the picture for “'+prog(S.slot,S.item.p)[2]+'”'+(why==='stalled'?' in time':'')+'. ':'')+
          'Trying again in a moment — or try another channel.',
      next:nextOf(S.slot),
      buttons:[button('Try again',function(){ if(tok===S.token){ S.si=0; startSource(tok); } },true),
               button('🎲 Surprise channel',surprise)].concat(pr?[arch]:[])});
    later('retry',function(){
      if(tok===S.token&&S.state==='standby'&&S.item&&clock.now()<S.item.end-20000){ S.si=0; startSource(tok); }
    },30000);
  }
  function offAir(){
    S.state='offair';
    var first=chans()[0];
    showCard({kick:'Off the air',title:'Channel '+S.num+' has signed off',sub:'It is not part of the current programme.',
      buttons:[button('Go to channel '+first.num,function(){ tune(first.num); },true)]});
  }

  /* ---------- live, paused, behind ---------- */
  var PLAY_D='M8 5v14l11-7z', PAUSE_D='M6 5h4v14H6zm8 0h4v14h-4z';
  function syncPlay(){
    var paused=vid.paused||S.state!=='playing';
    playBtn.firstElementChild.firstElementChild.setAttribute('d',paused?PLAY_D:PAUSE_D);
    playBtn.setAttribute('aria-label',paused?'Play':'Pause');
  }
  function syncLive(){
    var behind=S.paused||S.behind;
    liveEl.classList.toggle('behind',behind);
    liveEl.textContent=behind?'Paused':'LIVE';
    toLive.hidden=!behind;
  }
  /* The broadcast does not wait. Pausing holds your picture while the channel
     goes on without you; playing again rejoins it wherever it has got to. */
  function togglePause(){
    if(S.needsGesture){ watchLive(); return; }
    if(S.paused){ returnToLive(); return; }
    if(S.state!=='playing') return;
    S.paused=true; vid.pause();
    syncLive();
  }
  function returnToLive(){
    S.paused=false; S.behind=false; syncLive();
    if(S.state==='playing'&&S.item&&clock.now()<S.item.end&&vid.readyState>0){
      try{ vid.currentTime=liveOffset(); }catch(e){}
      var p=vid.play(); if(p&&p.catch) p.catch(function(){});
    } else load(++S.token);
  }
  function watchLive(){
    S.needsGesture=false; watchBtn.hidden=true;
    if(vid.readyState>0&&S.item){
      try{ vid.currentTime=liveOffset(); }catch(e){}
      spin(true);
      var p=vid.play(); if(p&&p.catch) p.catch(function(){ load(++S.token); });
    } else load(++S.token);
  }
  watchBtn.addEventListener('click',watchLive);
  playBtn.addEventListener('click',togglePause);
  toLive.addEventListener('click',returnToLive);

  /* volume, kept apart from On Demand's */
  vid.volume=prefs.vol; vid.muted=prefs.muted; volIn.value=prefs.vol;
  var VOL_ON='M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z';
  var VOL_OFF='M3 9v6h4l5 5V4L7 9H3zm18.5-1.1L20.4 6.8 18 9.2l-2.4-2.4-1.1 1.1L16.9 10.3l-2.4 2.4 1.1 1.1 2.4-2.4 2.4 2.4 1.1-1.1-2.4-2.4z';
  function syncVol(){
    var m=vid.muted||vid.volume===0;
    muteBtn.firstElementChild.firstElementChild.setAttribute('d',m?VOL_OFF:VOL_ON);
    muteBtn.setAttribute('aria-label',m?'Unmute':'Mute');
    prefs.vol=vid.volume; prefs.muted=vid.muted; savePrefs();
  }
  function setVol(v){ vid.volume=clamp(v,0,1); vid.muted=vid.volume===0; volIn.value=vid.volume; syncVol(); }
  function toggleMute(){ vid.muted=!vid.muted; if(!vid.muted&&vid.volume===0) setVol(0.5); syncVol(); }
  volIn.addEventListener('input',function(){ setVol(+volIn.value); });
  muteBtn.addEventListener('click',toggleMute);
  syncVol(); syncPlay();

  /* ---------- the monitor: once a second ---------- */
  function tick(){
    if(!visible) return;
    var now=clock.now();
    $('#tvClock').textContent=tf(now);
    if(S.num){
      if(S.item&&now>=S.item.end&&!S.paused){
        /* the next item: the same programme's next part, a break, or the next
           programme. A print that runs long is cut here, at its slot's end. */
        var prevSlot=S.slot;
        load(++S.token);
        if(S.slot&&prevSlot&&S.slot.start!==prevSlot.start) showOSD(chan(S.num));
      } else if(S.state==='playing'&&!S.paused&&!S.behind&&!vid.seeking&&vid.readyState>1){
        var exp=liveOffset(), drift=vid.currentTime-exp;
        if(Math.abs(drift)>6&&now-S.lastSeek>8000&&isFinite(vid.duration)&&exp<vid.duration-1){
          try{ vid.currentTime=exp; }catch(e){}
          S.lastSeek=now;
        }
      } else if(!S.item&&S.state!=='offair'){ load(++S.token); }
    }
    nowProgress(now);
    guideTick(now);
  }
  var tickT=null;
  function startTick(){ if(!tickT) tickT=setInterval(tick,1000); }
  function stopTick(){ clearInterval(tickT); tickT=null; }
  /* back from another tab, or from a sleeping laptop or a frozen page: the
     broadcast went on, so catch up with it now rather than at the next tick */
  function wakeUp(){
    if(!visible||document.hidden) return;
    if(S.state==='playing'&&!S.paused) S.lastSeek=0;
    tick();
  }
  document.addEventListener('visibilitychange',wakeUp);
  document.addEventListener('resume',wakeUp);
  window.addEventListener('pageshow',wakeUp);
  window.addEventListener('focus',wakeUp);

  /* ---------- on-screen display ---------- */
  function showOSD(c){
    if(!c) return;
    osd.querySelector('.oNum').textContent=c.num;
    osd.querySelector('.oName').textContent=c.name;
    var n=net.nowAt(c.num,clock.now());
    osd.querySelector('.oNow').textContent=n?slotLabel(n.slot)+'  ·  until '+tf(n.slot.end):'';
    osd.classList.add('show');
    later('osd',function(){ osd.classList.remove('show'); },3800);
    bug.textContent=''; bug.appendChild(logo(c));
    chNum.textContent=c.num;
  }

  /* ---------- typing a channel number ---------- */
  var entry='';
  /* Up to five digits. Three or four tune at once unless a longer channel
     number starts with them (series channels are numbered from 1001, and past
     8999 from 10001). */
  function longer(e){ var n=+e*10; return chans().some(function(c){ return c.num>=n&&c.num<n+10; }); }
  function digit(d){
    entry=(entry+d).slice(-5);
    entryEl.textContent=entry.length>3?entry.split('').join(' '):(entry+'___').slice(0,3).split('').join(' ');
    entryEl.classList.add('show');
    if(entry.length===5||(entry.length>=3&&!longer(entry))) commitEntry(); else later('entry',commitEntry,1700);
  }
  function commitEntry(){
    clearTimeout(S.timers.entry);
    var n=+entry; entry=''; entryEl.classList.remove('show');
    if(!n) return;
    if(chan(n)) tune(n); else note('There is no channel '+n+'.');
  }

  /* ---------- surfing ---------- */
  function surfList(){
    var l=byFilter();
    return l.length?l:chans();
  }
  function surf(dir){
    var l=surfList(), i=-1;
    for(var k=0;k<l.length;k++) if(l[k].num===S.num){ i=k; break; }
    if(i<0){
      /* not in the filtered list: the nearest one in the direction asked */
      for(k=0;k<l.length;k++) if(l[k].num>S.num){ i=dir>0?k-1:k; break; }
      if(i<0&&k===l.length) i=dir>0?l.length-1:l.length;
    }
    var n=l[(i+dir+l.length)%l.length];
    tune(n.num);
  }
  function prevChannel(){ if(S.prev&&chan(S.prev)) tune(S.prev); else note('No previous channel yet.'); }
  function surprise(){
    var l=surfList().filter(function(c){ return c.num!==S.num&&!c.adult; });
    if(!l.length) return;
    tune(l[Math.floor(Math.random()*l.length)].num);       /* a viewer's whim, not the schedule */
  }
  $('#tvUp').addEventListener('click',function(){ surf(1); });
  $('#tvDown').addEventListener('click',function(){ surf(-1); });
  $('#tvPrev').addEventListener('click',prevChannel);
  $('#tvSurprise').addEventListener('click',surprise);

  /* ---------- fullscreen and the idle chrome ---------- */
  function isFull(){ return (document.fullscreenElement||document.webkitFullscreenElement)===scr; }
  function toggleFull(){
    var d=document;
    if(d.fullscreenElement||d.webkitFullscreenElement){ (d.exitFullscreen||d.webkitExitFullscreen).call(d); return; }
    var req=scr.requestFullscreen||scr.webkitRequestFullscreen;
    if(req){ var r=req.call(scr); if(r&&r.catch) r.catch(function(){}); }
  }
  $('#tvFull').addEventListener('click',toggleFull);
  function onFullChange(){
    if(!isFull()) closeMini();
    $('#tvFull').setAttribute('aria-label',isFull()?'Exit fullscreen':'Fullscreen');
    wake();
  }
  document.addEventListener('fullscreenchange',onFullChange);
  document.addEventListener('webkitfullscreenchange',onFullChange);
  /* The controls and the pointer fade after a few seconds without movement,
     and come back with the next movement, click or key. */
  var idleT=null, byKeys=false;
  function idleOk(){
    if(!miniEl.hidden||S.paused||S.state==='blocked'||S.state==='idle') return false;
    if(S.state==='playing'&&vid.paused) return false;
    /* never hide the controls from someone tabbing through them; a control
       that was clicked with the mouse keeps focus too, but must not keep them up */
    var a=document.activeElement, inCtl=a&&a!==scr&&scr.contains(a);
    return !(inCtl&&byKeys);
  }
  function wake(){
    scr.classList.remove('idle');
    clearTimeout(idleT);
    idleT=setTimeout(function(){ if(idleOk()) scr.classList.add('idle'); else if(isFull()) wake(); },isFull()?2500:3500);
  }
  ['pointermove','pointerdown','wheel'].forEach(function(e){ scr.addEventListener(e,function(ev){
    if(e==='pointerdown') byKeys=false;
    /* some browsers send a pointermove that did not move when the chrome fades */
    if(e==='pointermove'&&ev.movementX===0&&ev.movementY===0&&scr.classList.contains('idle')) return;
    wake();
  },{passive:true}); });
  document.addEventListener('keydown',function(ev){
    if(ev.key==='Tab') byKeys=true;
    if(visible&&(isFull()||scr.contains(document.activeElement))) wake();
  },true);
  document.addEventListener('pointerdown',function(){ byKeys=false; },true);
  vid.addEventListener('playing',wake);
  scr.addEventListener('focusin',wake);
  scr.addEventListener('dblclick',function(ev){ if(ev.target===vid) toggleFull(); });
  vid.addEventListener('click',function(){ if(S.needsGesture) watchLive(); });

  /* ---------- the mini guide, over the picture ---------- */
  var miniEl=$('#tvMini'), miniList=$('#tvMiniList'), miniSel=0;
  function openMini(){
    miniList.textContent='';
    var l=surfList(), now=clock.now();
    /* what each channel is showing is worked out as its row comes into view */
    if(miniIO) miniIO.disconnect();
    l.forEach(function(c,i){
      var li=el('li'); li.id='tvm'+c.num; li.setAttribute('role','option');
      li.style.setProperty('--c',c.color);
      if(c.num===S.num){ li.classList.add('on'); miniSel=i; }
      li.appendChild(el('span','mn',String(c.num)));
      li.appendChild(el('span','mc',c.name));
      li.appendChild(el('span','mp',''));
      li.addEventListener('click',function(){ closeMini(); tune(c.num); });
      miniList.appendChild(li);
      if(miniIO) miniIO.observe(li); else miniFill(li,now);
    });
    miniEl.hidden=false;
    miniMove(0);
    miniList.setAttribute('tabindex','0'); miniList.focus();
  }
  function miniFill(li,now){
    var mp=li.querySelector('.mp'); if(!mp||mp.dataset.done) return;
    var num=+li.id.slice(3), t=now||clock.now();
    var w=ensureChannel(num,t);
    var n=w?null:net.nowAt(num,t);
    if(n&&ensureSlot(n.slot)) w=true;
    mp.textContent=n?slotLabel(n.slot)+' · until '+tf(n.slot.end):w?'…':''; mp.dataset.done='1';
    if(w){ mp.dataset.wait='1'; if(w.catch) w.catch(function(){}); }
  }
  var miniIO=('IntersectionObserver' in window)?new IntersectionObserver(function(es){
    es.forEach(function(e){ if(e.isIntersecting){ miniFill(e.target); miniIO.unobserve(e.target); } });
  },{root:null,rootMargin:'200px 0px'}):null;
  function miniMove(d){
    var items=miniList.children; if(!items.length) return;
    miniSel=(miniSel+d+items.length)%items.length;
    for(var i=0;i<items.length;i++) items[i].setAttribute('aria-selected',i===miniSel?'true':'false');
    miniList.setAttribute('aria-activedescendant',items[miniSel].id);
    items[miniSel].scrollIntoView({block:'nearest'});
  }
  function closeMini(){ if(miniEl.hidden) return; miniEl.hidden=true; scr.focus(); }
  function miniKey(ev){
    switch(ev.key){
      case 'ArrowDown': ev.preventDefault(); miniMove(1); return true;
      case 'ArrowUp': ev.preventDefault(); miniMove(-1); return true;
      case 'PageDown': ev.preventDefault(); miniMove(8); return true;
      case 'PageUp': ev.preventDefault(); miniMove(-8); return true;
      case 'Enter': case ' ': ev.preventDefault(); var li=miniList.children[miniSel]; if(li){ closeMini(); tune(+li.id.slice(3)); } return true;
      case 'Escape': case 'g': case 'G': ev.preventDefault(); closeMini(); return true;
    }
    return false;
  }
  $('#tvMiniClose').addEventListener('click',closeMini);
  function guideKey(){
    if(isFull()){ miniEl.hidden?openMini():closeMini(); return; }
    var g=$('#guide'); g.scrollIntoView({behavior:reduced()?'auto':'smooth',block:'start'});
    if(view==='grid'){ gotoNow(); setTimeout(function(){ focusCell(rowOf(S.num),clock.now()); },reduced()?0:350); }
    else { var b=gList.querySelector('li.on .lb'); if(b) b.focus(); }
  }
  $('#tvGuideBtn').addEventListener('click',guideKey);
  function reduced(){ return window.matchMedia('(prefers-reduced-motion:reduce)').matches; }

  /* ================= now playing ================= */
  var nowEl=$('#tvNow'), favBtn=$('#tvFav');
  var shown={key:'',item:-1};
  function renderNow(){
    var c=chan(S.num); if(!c) return;
    var s=S.slot;
    nowEl.style.setProperty('--c',c.color);
    var lg=nowEl.querySelector('.logo'); lg.textContent=''; lg.appendChild(logo(c));
    nowEl.querySelector('.num').textContent=c.num;
    nowEl.querySelector('.name').textContent=c.name;
    syncFav();
    nowEl.querySelector('.nDesc').textContent=c.desc;
    var key=c.num+'|'+(s?s.start:'');
    if(key!==shown.key){
      shown.key=key;
      var kick='', title='', meta='', nxt=null;
      if(s){
        kick=(s.event?s.event+' · ':'')+'On now · '+span(s.start,s.end);
        title=slotLabel(s);
        meta=slotMeta(s);
        nxt=nextOf(s);
        if(nxt) ensureSlot(nxt);
      }
      nowEl.querySelector('.nKick').textContent=kick;
      $('#tvNowTitle').textContent=title||'—';
      nowEl.querySelector('.nMeta').textContent=meta;
      var ne=nowEl.querySelector('.nNext'); ne.textContent='';
      if(nxt){ ne.appendChild(el('b',null,'Up next')); ne.appendChild(document.createTextNode(tf(nxt.start)+' — '+slotLabel(nxt))); }
      var lu=nowEl.querySelector('.nLineup'); lu.textContent='';
      if(s&&s.progs.length>1){
        s.progs.forEach(function(p){ var pr=prog(s,p); lu.appendChild(el('li',null,pr[2]+(pr[3]?' ('+pr[3]+')':''))); });
        lu.hidden=false;
      } else lu.hidden=true;
      setSource(s&&s.progs.length?prog(s,s.progs[0]):null);
      document.title=c.num+' '+c.short+(title?' · '+title:'')+' — Picture Show TV';
      shown.item=-1;
    }
    /* which short in a block is playing */
    if(s&&S.item&&s.progs.length>1){
      var idx=s.progs.indexOf(S.item.p);
      if(idx!==shown.item){
        shown.item=idx;
        if(idx>=0) setSource(prog(s,S.item.p));   /* the source page of the short now playing */
        var lis=nowEl.querySelectorAll('.nLineup li');
        for(var i=0;i<lis.length;i++){ lis[i].classList.toggle('on',i===idx); if(i===idx) lis[i].setAttribute('aria-current','true'); else lis[i].removeAttribute('aria-current'); }
      }
    }
  }
  function nowProgress(now){
    var s=S.slot; if(!s) return;
    nowEl.querySelector('.nProg .fill').style.width=clamp((now-s.start)/(s.end-s.start)*100,0,100)+'%';
    renderNow();
  }
  function syncFav(){
    var on=isFav(S.num);
    favBtn.textContent=on?'★':'☆';
    favBtn.setAttribute('aria-pressed',on?'true':'false');
    favBtn.setAttribute('aria-label',on?'Remove channel '+S.num+' from favorites':'Add channel '+S.num+' to favorites');
  }
  function toggleFav(num){
    var i=prefs.favs.indexOf(num);
    if(i>=0) prefs.favs.splice(i,1); else prefs.favs.push(num);
    prefs.favs.sort(function(a,b){ return a-b; });
    savePrefs(); catCount=null; syncFav();
    if(filter==='fav') applyFilter(); else refreshFavMarks();
  }
  favBtn.addEventListener('click',function(){ toggleFav(S.num); });
  $('#tvInfoBtn').addEventListener('click',function(){ if(S.slot) openInfo(S.num,S.slot); });

  /* ================= programme information ================= */
  var info=$('#tvInfo');
  function openInfo(num,slot){
    var c=chan(num); if(!c||!slot) return;
    var wr=ensureSlot(slot);
    if(wr){ wr.then(function(){ openInfo(num,slot); },function(){}); return; }
    var now=clock.now(), onNow=slot.start<=now&&now<slot.end;
    info.style.setProperty('--c',c.color);
    info.querySelector('.iKick').textContent=c.num+' '+c.name+' · '+dayWord(slot.start)+' '+span(slot.start,slot.end)+(slot.event?' · '+slot.event:'');
    $('#tvInfoH').textContent=slotLabel(slot);
    info.querySelector('.iMeta').textContent=slotMeta(slot)+(onNow?' · on now':slot.end<=now?' · already shown':'');
    var lu=info.querySelector('.iLineup'); lu.textContent='';
    var single=slot.progs.length===1?prog(slot,slot.progs[0]):null;
    if(slot.progs.length>1){
      slot.progs.forEach(function(p){
        var pr=prog(slot,p), li=el('li',null,pr[2]+(pr[3]?' ('+pr[3]+')':'')+' · '+hms(pr[1])+' ');
        var h=odHash(pr);
        if(h){ var a=el('a',null,'On Demand'); a.href=h; a.title='Watch “'+pr[2]+'” from the beginning in On Demand'; a.addEventListener('click',function(){ info.close(); }); li.appendChild(a); }
        lu.appendChild(li);
      });
      lu.hidden=false;
    } else lu.hidden=true;
    var desc=info.querySelector('.iDesc'), cred=info.querySelector('.iCredit');
    desc.textContent=''; cred.textContent='';
    if(single){
      var f=FILM_BY_ID[single[0]];
      if(f){
        cred.appendChild(document.createTextNode('From the Archive item “'+f.title+'”'+(f.creator?' · credited to '+f.creator:'')+' · '));
        var al=el('a',null,'archive.org ↗'); al.href=detailsURL(f); al.target='_blank'; al.rel='noopener noreferrer';
        cred.appendChild(al);
        desc.textContent='Asking the Archive…';
        var want=slot.start+'|'+num;
        info.dataset.want=want;
        fetchMeta(f).then(function(j){
          if(info.dataset.want!==want) return;
          var t=plainText(j&&j.metadata&&j.metadata.description);
          desc.textContent=t?(t.length>1400?t.slice(0,1400)+'…':t):'The Archive has no synopsis for this one.';
          descScroll(desc);
        },function(){ if(info.dataset.want===want){ desc.textContent='The Archive did not answer; its page has the details.'; descScroll(desc); } });
      } else if(sourcePage(single)){
        /* a programme from an authorized source integration: not in On Demand */
        cred.appendChild(document.createTextNode('From '+(/^yt:/.test(single[0])?'its rights holder’s own channel':'an authorized source collection')+' · '));
        var sl=el('a',null,sourceName(single)+' ↗'); sl.href=sourcePage(single); sl.target='_blank'; sl.rel='noopener noreferrer';
        cred.appendChild(sl);
      }
    } else if(slot.kind==='break'){
      desc.textContent='A station break: the channel’s card and what comes next.';
    }
    var bt=info.querySelector('.iBtns'); bt.textContent='';
    if(onNow&&!(num===S.num)) bt.appendChild(button('▶ Watch live on '+c.num,function(){ info.close(); tune(num); scrollToSet(); },true));
    else if(onNow) bt.appendChild(button('▶ You are watching this',function(){ info.close(); scrollToSet(); },true));
    else if(slot.start>now) bt.appendChild(el('p','iWhen','Starts '+dayWord(slot.start).toLowerCase().replace(/^(mon|tue|wed|thu|fri|sat|sun)/i,function(x){ return x[0].toUpperCase()+x.slice(1); })+' at '+tf(slot.start)+' on channel '+c.num+'.'));
    if(single){
      var h=odHash(single);
      if(h){
        var od=el('a','btn od','Watch from the beginning in On Demand');
        od.href=h; od.title='Leaves live TV and opens the On Demand player';
        od.addEventListener('click',function(){ info.close(); });
        bt.appendChild(od);
      }
    }
    if(typeof info.showModal==='function'){ if(!info.open) info.showModal(); }
    else info.setAttribute('open','');
    descScroll(desc);
  }
  /* a description long enough to scroll must be reachable by keyboard to scroll it */
  function descScroll(d){
    if(d.scrollHeight>d.clientHeight+2){ d.tabIndex=0; d.setAttribute('role','region'); d.setAttribute('aria-label','Description'); }
    else { d.removeAttribute('tabindex'); d.removeAttribute('role'); d.removeAttribute('aria-label'); }
  }
  function scrollToSet(){ tvRoot.scrollTo({top:0,behavior:reduced()?'auto':'smooth'}); scr.focus({preventScroll:true}); }

  /* ================= the guide ================= */
  var epg=$('#epg'), epgIn=$('#epgIn'), epgTimes=$('#epgTimes'), epgChans=$('#epgChans'), epgCells=$('#epgCells');
  var nowLine=$('#epgNowLine'), gList=$('#gList'), gEmpty=$('#gEmpty');
  var G={start:0,end:0,ppm:4,row:64,chw:212,rows:[],chEls:{},cellEls:{},timeEls:{},raf:0,last:0};
  var filter=prefs.filter, view=prefs.view||(window.innerWidth<720?'list':'grid');

  /* The category chips narrow the list; the search box narrows it further, on
     a channel's number, name, description, category and series, and on what
     it is showing now. Surfing follows the chips, not the search. */
  var query='';
  function catLabel(id){ var k=(M.categories||[]).filter(function(x){ return x.id===id; })[0]; return k?k.label:''; }
  var decade=prefs.decade;
  function byFilter(){
    var l=chans();
    if(decade) l=l.filter(function(c){ return inCat(c,decade); });
    if(filter==='fav') return l.filter(function(c){ return isFav(c.num); });
    if(filter&&filter!=='all') return l.filter(function(c){ return inCat(c,filter); });
    return l;
  }
  /* channels per category, and per decade, for the chips and the decade choice:
     counted from the line-up on the air, so they always match what a chip shows */
  function counts(){
    var key=decade+'|'+filter;
    if(catCount&&catCount.key===key) return catCount;
    var all=chans(), byCat={}, byDec={}, nDec=0;
    for(var i=0;i<all.length;i++){
      var c=all[i], ids=catsOf(c), inD=!decade||c._set[decade], inF=filter==='all'||filter==='fav'?(filter!=='fav'||isFav(c.num)):c._set[filter];
      if(inD) nDec++;
      for(var j=0;j<ids.length;j++){
        var id=ids[j];
        if(id.charAt(0)==='d'&&/^d\d{4}$/.test(id)){ if(inF) byDec[id]=(byDec[id]||0)+1; }
        else if(inD) byCat[id]=(byCat[id]||0)+1;
      }
    }
    return (catCount={key:key,byCat:byCat,byDec:byDec,all:nDec,anyDec:all.filter(function(c){ return filter==='all'||(filter==='fav'?isFav(c.num):c._set[filter]); }).length});
  }
  function fold(t){ return String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/&/g,' and '); }
  function matchesQuery(c,words,now){
    var hay=hayCache[c.num]||(hayCache[c.num]=fold([c.num,c.name,c.short,c.desc,catsOf(c).map(catLabel).join(' '),c.type,c.series&&c.series.kind].join(' ')));
    var rest=words.filter(function(w){ return hay.indexOf(w)<0; });
    if(!rest.length) return true;
    /* what is on now, where it is already known: a search does not fetch every channel's records */
    if(!net.ready(c.num,now)) return false;
    var n=net.nowAt(c.num,now); if(!n||n.slot.missing) return false;
    var on=fold(slotLabel(n.slot)+' '+n.slot.progs.map(function(p){ var pr=prog(n.slot,p); return pr[2]+' '+(pr[9]||''); }).join(' '));
    return rest.every(function(w){ return on.indexOf(w)>=0; });
  }
  function filteredChans(){
    var l=byFilter(), words=fold(query).split(/[^a-z0-9]+/).filter(Boolean), now=clock.now();
    if(!words.length) return l;
    /* a bare number is a channel number (or the start of one) */
    if(words.length===1&&/^\d+$/.test(words[0])) return l.filter(function(c){ return String(c.num).indexOf(words[0])===0||String(canon(+words[0]))===String(c.num); });
    return l.filter(function(c){ return matchesQuery(c,words,now); });
  }
  function buildFilters(){
    var box=$('.gFilters'); box.textContent='';
    var k0=counts(), per=k0.byCat;
    var favN=chans().filter(function(c){ return isFav(c.num)&&(!decade||inCat(c,decade)); }).length;
    var cats=[{id:'all',label:'All channels'},{id:'fav',label:'★ Favorites'}].concat(CATS.filter(function(k){ return per[k.id]||filter===k.id; }));
    cats.forEach(function(k){
      var b=el('button','chip'+(k.adult?' adult':''));
      b.type='button'; b.dataset.f=k.id;
      if(k.adult) b.appendChild(el('span','x18','18+'));
      b.appendChild(el('span','n',k.label));
      var n=k.id==='all'?k0.all:k.id==='fav'?favN:(per[k.id]||0);
      b.appendChild(el('span','q',String(n)));
      b.setAttribute('aria-pressed',filter===k.id?'true':'false');
      b.addEventListener('click',function(){ filter=k.id; prefs.filter=filter; savePrefs(); applyFilter(); });
      box.appendChild(b);
    });
    /* the decade choice, counted within the chosen category */
    var sel=$('#gDec'), want=decade;
    sel.textContent='';
    var o=el('option','','Any decade ('+k0.anyDec+')'); o.value=''; sel.appendChild(o);
    DECS.forEach(function(d){
      var n=k0.byDec[d.id]||0; if(!n&&want!==d.id) return;
      var x=el('option','',d.label+' ('+n+')'); x.value=d.id; sel.appendChild(x);
    });
    sel.value=want;
    sel.hidden=!DECS.length;
  }
  function applyFilter(){
    if(filter!=='all'&&filter!=='fav'&&!CATS.some(function(k){ return k.id===filter; })) filter='all';
    if(filter==='adult'&&!prefs.adult) filter='all';
    if(decade&&!DECS.some(function(k){ return k.id===decade; })) decade='';
    buildFilters();
    G.rows=filteredChans();
    gEmpty.hidden=!(filter==='fav'&&!query&&!G.rows.length);
    $('#gNone').hidden=!(query&&!G.rows.length);
    $('#gCount').textContent=query?G.rows.length+(G.rows.length===1?' channel matches':' channels match')+' “'+query+'”.':'';
    listShown=LIST_STEP;
    clearGrid(); layout(); renderGuide(); renderList();
  }
  var qT=null;
  $('#gQ').addEventListener('input',function(){
    var v=this.value.trim().slice(0,80);
    clearTimeout(qT); qT=setTimeout(function(){ if(v!==query){ query=v; applyFilter(); epg.scrollTop=0; } },140);
  });
  $('#gQ').addEventListener('keydown',function(ev){
    if(ev.key==='Escape'&&this.value){ ev.preventDefault(); ev.stopPropagation(); this.value=''; query=''; applyFilter(); }
    else if(ev.key==='Enter'&&G.rows.length===1){ ev.preventDefault(); tune(G.rows[0].num); scrollToSet(); }
  });
  $('#gClear').addEventListener('click',function(){ $('#gQ').value=''; query=''; applyFilter(); $('#gQ').focus(); });
  $('#gDec').addEventListener('change',function(){ decade=this.value; prefs.decade=decade; savePrefs(); applyFilter(); epg.scrollTop=0; });
  /* Show adult channels (18+): asked once, remembered in this browser only */
  var adultAsk=$('#tvAdultAsk');
  function setAdult(on){
    prefs.adult=!!on; savePrefs();
    $('#gAdult').setAttribute('aria-pressed',on?'true':'false');
    $('#gAdult').title=on?'Adult channels are shown. Select to hide them.':'Show adult channels (18+)';
    chFor=null; catCount=null;
    if(!on){
      if(filter==='adult'){ filter='all'; prefs.filter='all'; }
      var cur=chanAny(S.num);
      if(cur&&cur.adult){ var back=chan(S.prev)||chan(101)||chans()[0]; if(back) tune(back.num,{immediate:true}); note('Adult channels are hidden again.'); }
    }
    applyFilter();
    setAdultTitles(on);      /* one choice: On Demand's adult titles follow */
  }
  adultHooks.push(function(on){ if(prefs.adult!==on) setAdult(on); });
  $('#gAdult').addEventListener('click',function(){
    if(prefs.adult){ setAdult(false); return; }
    if(adultAsk&&adultAsk.showModal){ adultAsk.showModal(); $('#tvAdultYes').focus(); }
    else if(window.confirm('Adult channels show adult cinema and documentaries about sexuality, with sexual content and nudity, for viewers 18 and over. Show them?')) setAdult(true);
  });
  $('#gAdult').setAttribute('aria-pressed',prefs.adult?'true':'false');
  if(adultAsk){
    $('#tvAdultYes').addEventListener('click',function(){ adultAsk.close(); setAdult(true); });
    $('#tvAdultNo').addEventListener('click',function(){ adultAsk.close(); });
  }
  function refreshFavMarks(){
    buildFilters();
    Array.prototype.forEach.call(document.querySelectorAll('#tv .gfav'),function(b){
      var on=isFav(+b.dataset.n); b.textContent=on?'★':'☆'; b.setAttribute('aria-pressed',on?'true':'false');
      b.setAttribute('aria-label',(on?'Remove channel ':'Add channel ')+b.dataset.n+(on?' from favorites':' to favorites'));
    });
  }

  function cssNum(name,dflt){ var v=parseFloat(getComputedStyle(tvRoot).getPropertyValue(name)); return isFinite(v)?v:dflt; }
  function layout(){
    G.ppm=cssNum('--ppm',4); G.row=cssNum('--row',64); G.chw=cssNum('--chw',212);
    var w=G.chw+(G.end-G.start)/MIN*G.ppm, h=40+G.rows.length*G.row;
    epgIn.style.width=w+'px'; epgIn.style.height=h+'px';
    $('#epgBody').style.height=(G.rows.length*G.row)+'px';
  }
  function xOf(t){ return (t-G.start)/MIN*G.ppm; }
  function tOf(x){ return G.start+x/G.ppm*MIN; }
  function setRange(){
    var now=clock.now();
    G.start=Math.floor((now-3*HOUR)/(30*MIN))*30*MIN;
    G.end=G.start+8*DAY;
    var sel=$('#gDay'); sel.textContent='';
    for(var d=0;d<7;d++){
      var day=new Date(now); day.setHours(0,0,0,0); day.setDate(day.getDate()+d);
      var o=el('option',null,d===0?'Today':d===1?'Tomorrow':fWk.format(day)+' '+fDay.format(day).replace(/^\w+,?\s*/,''));
      o.value=String(day.getTime()); sel.appendChild(o);
    }
    $('#gTz').textContent='Times are in your time zone'+(tzName()?' ('+tzName()+')':'')+'. The network’s broadcast day starts at 6 AM Eastern; schedules run '+
      'a week ahead, and change only at a broadcast day’s start.';
  }
  function clearGrid(){
    epgChans.textContent=''; epgCells.textContent=''; epgTimes.textContent='';
    G.chEls={}; G.cellEls={}; G.timeEls={};
  }
  function scheduleRender(){ if(!G.raf) G.raf=requestAnimationFrame(function(){ G.raf=0; renderGuide(); }); }
  epg.addEventListener('scroll',scheduleRender,{passive:true});
  window.addEventListener('resize',function(){ if(visible){ layout(); scheduleRender(); } });

  function chHeader(c,r){
    var d=el('div','gch'); d.style.setProperty('--c',c.color);
    var b=el('button','tune'); b.type='button'; b.tabIndex=-1;
    b.dataset.r=r; b.dataset.k='h';
    b.setAttribute('aria-label','Channel '+c.num+', '+c.name+(c.num===S.num?', now watching':'')+'. Tune in.');
    b.appendChild(el('span','n',String(c.num)));
    b.appendChild(logo(c));
    b.appendChild(el('span','t',c.name));
    b.title=c.name+' — '+c.desc;
    b.addEventListener('click',function(){ tune(c.num); scrollToSet(); });
    var f=el('button','fav gfav',isFav(c.num)?'★':'☆'); f.type='button'; f.tabIndex=-1;
    f.dataset.n=c.num; f.dataset.r=r; f.dataset.k='f';
    f.setAttribute('aria-pressed',isFav(c.num)?'true':'false');
    f.setAttribute('aria-label',(isFav(c.num)?'Remove channel ':'Add channel ')+c.num+(isFav(c.num)?' from favorites':' to favorites'));
    f.addEventListener('click',function(){ toggleFav(c.num); });
    d.appendChild(b); d.appendChild(f);
    return d;
  }
  function cellLabel(c,s,now){
    var state=s.end<=now?'shown earlier':s.start<=now?'on now':'';
    return c.num+' '+c.short+', '+dayWord(s.start)+' '+span(s.start,s.end)+': '+slotLabel(s)+(slotMeta(s)?', '+slotMeta(s):'')+(state?', '+state:'')+'.';
  }
  function renderGuide(){
    if(!visible||view!=='grid') return;
    var now=clock.now();
    var x0=epg.scrollLeft, w=epg.clientWidth-G.chw, y0=epg.scrollTop, h=epg.clientHeight-40;
    var tA=Math.max(G.start,tOf(x0)-45*MIN), tB=Math.min(G.end,tOf(x0+w)+45*MIN);
    var r0=Math.max(0,Math.floor(y0/G.row)-3), r1=Math.min(G.rows.length,Math.ceil((y0+h)/G.row)+3);
    var keepCh={}, keepCell={}, keepT={}, act=document.activeElement, want={}, wantAny=false;
    var inView=[]; for(var rv=r0;rv<r1;rv++) inView.push(G.rows[rv].num);
    ensureView(inView,tA,tB);
    for(var r=r0;r<r1;r++){
      var c=G.rows[r], hk=String(c.num);
      keepCh[hk]=1;
      var he=G.chEls[hk];
      if(!he){ he=G.chEls[hk]=chHeader(c,r); epgChans.appendChild(he); }
      he.style.top=(r*G.row)+'px';
      he.classList.toggle('on',c.num===S.num);
      var slots=net.slotsBetween(c.num,tA,tB);
      if(!net.ready(c.num,tA)||!net.ready(c.num,tB)){
        /* the channel's pools are on their way: hold its row */
        var lk=c.num+'|loading';
        keepCell[lk]=1;
        var le=G.cellEls[lk];
        if(!le){ le=G.cellEls[lk]=el('div','gc card'); le.appendChild(el('span','gt','Tuning…')); le.dataset.r=r; le.dataset.n=c.num; epgCells.appendChild(le); }
        var la=slots.length?slots[slots.length-1].end:tA;
        le.style.left=xOf(Math.max(la,G.start))+'px'; le.style.width=Math.max(2,xOf(tB)-xOf(Math.max(la,G.start))-1)+'px'; le.style.top=(r*G.row)+'px';
      }
      for(var i=0;i<slots.length;i++){
        var s=slots[i], k=c.num+'|'+s.start;
        var miss=s.missing;
        if(miss){ (want[s.edition]||(want[s.edition]=[])).push.apply(want[s.edition],miss); wantAny=true; }
        keepCell[k]=1;
        var ce=G.cellEls[k];
        var a=Math.max(s.start,G.start), b=Math.min(s.end,G.end);
        if(!ce){
          ce=G.cellEls[k]=el('div','gc');
          ce.setAttribute('role','button'); ce.tabIndex=-1;
          ce.dataset.r=r; ce.dataset.k=s.start; ce.dataset.n=c.num;
          ce.appendChild(el('span','gt',slotLabel(s)));
          ce.appendChild(el('span','gm',tf(s.start)+(slotMeta(s)?' · '+slotMeta(s):'')));
          if(s.kind==='break') ce.classList.add('card');
          epgCells.appendChild(ce);
        }
        ce.dataset.r=r;
        var lab=slotLabel(s);
        if(ce.firstChild.textContent!==lab){ ce.firstChild.textContent=lab; ce.lastChild.textContent=tf(s.start)+(slotMeta(s)?' · '+slotMeta(s):''); }
        ce.style.left=xOf(a)+'px'; ce.style.width=Math.max(2,xOf(b)-xOf(a)-1)+'px'; ce.style.top=(r*G.row)+'px';
        /* a programme that began off the left edge keeps its title in view */
        var lead=x0-xOf(a);
        ce.style.paddingLeft=(lead>0&&xOf(b)-x0>90?Math.min(lead,xOf(b)-xOf(a)-90)+9:9)+'px';
        ce.classList.toggle('tiny',xOf(b)-xOf(a)<34);
        var past=s.end<=now, on=!past&&s.start<=now;
        ce.classList.toggle('past',past); ce.classList.toggle('now',on);
        if(on) ce.style.setProperty('--p',clamp((now-s.start)/(s.end-s.start)*100,0,100)+'%');
        ce.classList.toggle('tuned',on&&c.num===S.num);
        ce.setAttribute('aria-label',cellLabel(c,s,now));
      }
    }
    if(wantAny) for(var ek in want) ensureRecords(ek,want[ek]);
    for(var k1 in G.chEls) if(!keepCh[k1]&&!G.chEls[k1].contains(act)){ G.chEls[k1].remove(); delete G.chEls[k1]; }
    for(var k2 in G.cellEls) if(!keepCell[k2]&&G.cellEls[k2]!==act){ G.cellEls[k2].remove(); delete G.cellEls[k2]; }
    /* the time ruler: every half hour, the date at midnight */
    var t=Math.floor(tA/(30*MIN))*30*MIN;
    for(;t<tB;t+=30*MIN){
      var tk=String(t); keepT[tk]=1;
      if(!G.timeEls[tk]){
        var d=new Date(t), midnight=d.getHours()===0&&d.getMinutes()===0;
        var sp=el('span',midnight?'day':null,midnight?fDay.format(t):tf(t));
        sp.style.left=xOf(t)+'px'; sp.style.width=(30*G.ppm)+'px';
        G.timeEls[tk]=sp; epgTimes.appendChild(sp);
      }
    }
    for(var k3 in G.timeEls) if(!keepT[k3]){ G.timeEls[k3].remove(); delete G.timeEls[k3]; }
    nowLine.style.left=(G.chw+xOf(now))+'px';
    epgTimes.style.width=(xOf(G.end))+'px';
    ensureTabStop();
    G.last=now;
  }
  /* one tab stop into the grid: the focused cell, else the tuned channel's programme on now */
  var tabKey='';
  function ensureTabStop(){
    var cur=tabKey&&(G.cellEls[tabKey]||null);
    if(!cur){
      var on=epgCells.querySelector('.gc.tuned')||epgCells.querySelector('.gc.now')||epgCells.querySelector('.gc');
      if(on){ tabKey=on.dataset.n+'|'+on.dataset.k; cur=on; }
    }
    Array.prototype.forEach.call(epgCells.querySelectorAll('.gc[tabindex="0"]'),function(e){ if(e!==cur) e.tabIndex=-1; });
    if(cur) cur.tabIndex=0;
  }
  function markTuned(){
    if(!visible) return;
    scheduleRender(); renderList();
  }
  var lastGuideRefresh=0;
  function guideTick(now){
    if(view==='grid'){
      nowLine.style.left=(G.chw+xOf(now))+'px';
      if(now-lastGuideRefresh>20000){ lastGuideRefresh=now; renderGuide(); }
    } else if(now-lastGuideRefresh>20000){ lastGuideRefresh=now; renderList(); }
    if(now>G.end-2*DAY){ setRange(); layout(); clearGrid(); renderGuide(); }
  }
  function gotoTime(t,smooth){
    var x=Math.max(0,xOf(t)-60);
    epg.scrollTo({left:x,behavior:smooth&&!reduced()?'smooth':'auto'});
    scheduleRender();
  }
  function gotoNow(){ gotoTime(clock.now()-30*MIN,true); var r=rowOf(S.num); if(r>=0) scrollRowIntoView(r); }
  function rowOf(num){ for(var i=0;i<G.rows.length;i++) if(G.rows[i].num===num) return i; return -1; }
  function scrollRowIntoView(r){
    var top=r*G.row, vh=epg.clientHeight-40;
    if(top<epg.scrollTop) epg.scrollTop=top;
    else if(top+G.row>epg.scrollTop+vh) epg.scrollTop=top+G.row-vh;
  }
  $('#gNow').addEventListener('click',function(){ $('#gDay').selectedIndex=0; gotoNow(); });
  $('#gEarlier').addEventListener('click',function(){ gotoTime(tOf(epg.scrollLeft+60)-3*HOUR,true); });
  $('#gLater').addEventListener('click',function(){ gotoTime(tOf(epg.scrollLeft+60)+3*HOUR,true); });
  $('#gDay').addEventListener('change',function(){
    var t=+this.value;
    if(this.selectedIndex===0) gotoNow();
    else gotoTime(t+18*HOUR,true);     /* that evening */
  });

  /* keyboard inside the grid */
  function activate(num,start){
    var c=chan(num); if(!c) return;
    var s=net.slotAt(num,start); if(!s) return;
    var now=clock.now();
    if(s.start<=now&&now<s.end){ tune(num); scrollToSet(); }
    else openInfo(num,s);
  }
  epgCells.addEventListener('click',function(ev){
    var ce=ev.target.closest('.gc'); if(!ce) return;
    tabKey=ce.dataset.n+'|'+ce.dataset.k;
    activate(+ce.dataset.n,+ce.dataset.k);
  });
  var anchorT=0;
  function focusCell(r,t,keepAnchor){
    if(r<0||r>=G.rows.length) return;
    t=clamp(t,G.start,G.end-1);
    var c=G.rows[r], s=net.slotAt(c.num,t);
    if(!s) return;
    if(!keepAnchor) anchorT=Math.max(s.start,tOf(epg.scrollLeft));
    scrollRowIntoView(r);
    var vx0=epg.scrollLeft, vw=epg.clientWidth-G.chw, sx=xOf(Math.max(s.start,G.start)), ex=xOf(Math.min(s.end,G.end));
    if(sx<vx0) epg.scrollLeft=Math.max(0,sx-20);
    else if(Math.min(ex,sx+vw*0.8)>vx0+vw) epg.scrollLeft=Math.min(ex,sx+vw*0.8)-vw+20;
    renderGuide();
    var ce=G.cellEls[c.num+'|'+s.start];
    if(ce){ tabKey=c.num+'|'+s.start; ensureTabStop(); ce.focus({preventScroll:true}); }
  }
  function focusHeader(r,which){
    if(r<0||r>=G.rows.length) return;
    scrollRowIntoView(r); epg.scrollLeft=epg.scrollLeft; renderGuide();
    var he=G.chEls[String(G.rows[r].num)];
    if(he){ var b=he.querySelector(which==='f'?'.gfav':'.tune'); if(b) b.focus({preventScroll:true}); }
  }
  epg.addEventListener('keydown',function(ev){
    var t=ev.target, r=+t.dataset.r, k=t.dataset.k;
    if(!t.dataset||t.dataset.r==null) return;
    if(ev.ctrlKey||ev.metaKey||ev.altKey) return;
    var isCell=t.classList.contains('gc');
    var s=isCell?net.slotAt(+t.dataset.n,+k):null;
    var handled=true;
    switch(ev.key){
      case 'ArrowRight':
        if(isCell) focusCell(r,s.end);
        else if(k==='h') focusHeader(r,'f');
        else focusCell(r,Math.max(tOf(epg.scrollLeft),clock.now()));
        break;
      case 'ArrowLeft':
        if(isCell){ if(s.start-1<G.start||s.start<=tOf(epg.scrollLeft)+1&&epg.scrollLeft<1) focusHeader(r,'f'); else focusCell(r,s.start-1); }
        else if(k==='f') focusHeader(r,'h');
        break;
      case 'ArrowDown': if(isCell) focusCell(r+1,anchorT||s.start,true); else focusHeader(r+1,k); break;
      case 'ArrowUp':   if(isCell) focusCell(r-1,anchorT||s.start,true); else focusHeader(r-1,k); break;
      case 'PageDown':  if(isCell) focusCell(Math.min(G.rows.length-1,r+6),anchorT||s.start,true); else focusHeader(Math.min(G.rows.length-1,r+6),k); break;
      case 'PageUp':    if(isCell) focusCell(Math.max(0,r-6),anchorT||s.start,true); else focusHeader(Math.max(0,r-6),k); break;
      case 'Home': focusCell(r,clock.now()); break;
      case 'End': focusCell(r,tOf(epg.scrollLeft+epg.clientWidth-G.chw-10)); break;
      case 'Enter': case ' ':
        if(isCell){ activate(+t.dataset.n,+k); } else if(t.tagName==='BUTTON') t.click();
        break;
      default: handled=false;
    }
    if(handled){ ev.preventDefault(); ev.stopPropagation(); }
  });

  /* ================= the channel directory =================
     Every candidate channel the catalogue generates, on the air or not:
     tv-directory.json, fetched the first time the directory opens. Two lists:
     series (every series with three or more unique episodes) and mixes (every
     genre, decade and media type, and their pairings). Each row keeps the
     layers apart -- what authorization found (established, unresolved,
     restricted), how much plays in a browser, and whether it can be scheduled
     -- and links to where it can legitimately be found. The list draws only
     the rows in view. */
  var dirEl=$('#tvDir'), dirList=dirEl.querySelector('.dList'), dirIn=dirEl.querySelector('.dIn');
  var D={data:null,mixes:null,avail:{},reasons:[],rows:[],shown:[],f:'all',q:'',tab:'series',loading:null,row:80};
  var DIR_LABEL={held:'held back',few:'too few programmes cleared',review:'unresolved, under review',
    restricted:'restricted',evidence:'unresolved',none:'no browser-playable copy',adult:'adult films'};
  /* a series of adult films (it airs on the Adult channel) is listed only to a viewer who shows adult channels */
  function dirVisible(list){ return prefs.adult?list:list.filter(function(r){ return r[3]!=='adult'; }); }
  function dirKey(n){ return fold(n).replace(/^["'“‘(\[¡¿.\s-]+/,'').replace(/^(?:the|a|an)\s+/,''); }
  function dirStatus(r){
    var why=D.reasons[r[6]]||'';
    if(r[3]==='on') return 'On the air · channel '+r[4];
    return 'Discovered · not broadcasting — '+DIR_LABEL[r[3]]+(why?': '+why:'');
  }
  function dirCounts(r){
    /* [7..12]: established, under review, unresolved, restricted, browser-playable, schedulable */
    if(r.length<13) return '';
    var n=r[1], parts=[r[7].toLocaleString()+' established'];
    if(r[8]+r[9]) parts.push((r[8]+r[9]).toLocaleString()+' unresolved'+(r[8]?' ('+r[8].toLocaleString()+' under review)':''));
    if(r[10]) parts.push(r[10].toLocaleString()+' restricted');
    return 'Authorization: '+parts.join(' · ')+' — playable in a browser: '+(r[11]===n?'all':r[11].toLocaleString()+' of '+n.toLocaleString());
  }
  function loadDir(){
    if(D.loading) return D.loading;
    var url=(TEST&&TEST.directory)||(HOME?HOME.directory:'')||'tv-directory.json';
    D.loading=fetch(url,{cache:'no-cache'}).then(function(r){ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); }).then(function(j){
      if(!j||!Array.isArray(j.series)) throw new Error('not a directory');
      D.reasons=j.reasons||[]; D.avail=j.availability||{};
      var prep=function(list){ return list.map(function(r){ r.k=dirKey(r[0]); r.f=fold(r[0]); return r; })
        .sort(function(a,b){ return a.k<b.k?-1:a.k>b.k?1:0; }); };
      D.data=prep(j.series); D.mixes=prep(j.mixes||[]);
      return D.data;
    });
    D.loading.catch(function(){ D.loading=null; });
    return D.loading;
  }
  function dirTabs(){
    var box=dirEl.querySelector('.dTabs'); box.textContent='';
    [{id:'series',label:'Series',n:D.data.length},{id:'mixes',label:'Genre, decade & media mixes',n:D.mixes.length}].forEach(function(k){
      var b=el('button','btn'+(D.tab===k.id?' primary':''),k.label+' ('+k.n.toLocaleString()+')'); b.type='button';
      b.setAttribute('aria-pressed',D.tab===k.id?'true':'false');
      b.addEventListener('click',function(){ if(D.tab!==k.id){ D.tab=k.id; D.f='all'; dirApply(); } });
      box.appendChild(b);
    });
  }
  function dirFilters(list){
    var box=dirEl.querySelector('.dF'); box.textContent='';
    list=dirVisible(list);
    var on=list.filter(function(r){ return r[3]==='on'; }).length;
    [{id:'all',label:D.tab==='series'?'All series':'All mixes',n:list.length},{id:'on',label:'On the air',n:on},{id:'off',label:'Not broadcasting',n:list.length-on},
     {id:'fav',label:'★ Favorite channels',n:list.filter(function(r){ return r[3]==='on'&&isFav(r[4]); }).length}].forEach(function(k){
      var b=el('button','chip'); b.type='button';
      b.appendChild(el('span','n',k.label)); b.appendChild(el('span','q',k.n.toLocaleString()));
      b.setAttribute('aria-pressed',D.f===k.id?'true':'false');
      b.addEventListener('click',function(){ D.f=k.id; dirApply(); });
      box.appendChild(b);
    });
  }
  function dirApply(){
    var words=fold(D.q).split(/[^a-z0-9]+/).filter(Boolean), list=dirVisible(D.tab==='mixes'?D.mixes:D.data);
    D.rows=list.filter(function(r){
      if(D.f==='on'&&r[3]!=='on') return false;
      if(D.f==='off'&&r[3]==='on') return false;
      if(D.f==='fav'&&!(r[3]==='on'&&isFav(r[4]))) return false;
      return words.every(function(w){ return r.f.indexOf(w)>=0||(r[4]&&String(r[4])===w); });
    });
    dirTabs(); dirFilters(list); dirAvail(null);
    var az=dirEl.querySelector('.dAZ'); az.textContent='';
    var first={};
    D.rows.forEach(function(r,i){ var c=r.k.charAt(0); c=/[a-z]/.test(c)?c:'#'; if(!(c in first)) first[c]=i; });
    '#abcdefghijklmnopqrstuvwxyz'.split('').forEach(function(c){
      var b=el('button','az',c.toUpperCase()); b.type='button';
      if(!(c in first)){ b.disabled=true; } else b.addEventListener('click',function(){ dirList.scrollTop=first[c]*D.row; dirRender(); });
      b.setAttribute('aria-label',c==='#'?'Names that start with a number or symbol':'Names starting with '+c.toUpperCase());
      az.appendChild(b);
    });
    var noun=D.tab==='mixes'?(D.rows.length===1?' mix':' mixes'):' series';
    dirEl.querySelector('.dCount').textContent=D.rows.length.toLocaleString()+noun+(D.q?' match “'+D.q+'”':'')+'.';
    dirIn.style.height=(D.rows.length*D.row)+'px';
    dirList.scrollTop=0; dirIn.textContent=''; D.shown={};
    dirRender();
  }
  function extLink(label,href,aria){ var a=el('a','btn',label); a.href=href; a.target='_blank'; a.rel='noopener noreferrer'; if(aria) a.setAttribute('aria-label',aria); return a; }
  /* researched availability for one series (tools/tv/availability.json) */
  function dirAvail(key,name){
    var box=dirEl.querySelector('.dAvail'); box.textContent='';
    var a=key&&D.avail[key];
    box.hidden=!a; if(!a) return;
    if(box.scrollIntoView) setTimeout(function(){ box.scrollIntoView({block:'nearest'}); },0);
    box.appendChild(el('h3',null,name+': where it can be watched'));
    box.appendChild(el('p',null,a.summary));
    if(a.rights_holder) box.appendChild(el('p','dSmall','Rights holder: '+a.rights_holder+'. Checked '+a.checked+'; availability changes.'));
    var ls=el('p','dLinks');
    (a.links||[]).forEach(function(l){ ls.appendChild(extLink(l[0]+' ↗',l[1])); });
    var x=el('button','btn','Close'); x.type='button'; x.addEventListener('click',function(){ dirAvail(null); });
    ls.appendChild(x); box.appendChild(ls);
  }
  function dirRow(r){
    var mix=D.tab==='mixes';
    var d=el('div','dRow'+(r[3]==='on'?' on':'')); d.setAttribute('role','listitem');
    var t=el('div','dT');
    var dn=el('span','dN',r[0]); dn.title=r[0]; t.appendChild(dn);
    t.appendChild(el('span','dM',r[1].toLocaleString()+(mix?' programme':' episode')+(r[1]===1?'':'s')+(r[2]?' · from '+r[2]:'')+' in the catalogue'));
    t.appendChild(el('span','dS',dirStatus(r)));
    var cn=dirCounts(r); if(cn) t.appendChild(el('span','dC',cn));
    d.appendChild(t);
    var b=el('div','dB');
    if(r[3]==='on'){
      var tb=el('button','btn primary','▶ '+r[4]); tb.type='button';
      tb.setAttribute('aria-label','Tune to channel '+r[4]+', '+r[0]);
      tb.addEventListener('click',function(){ dirEl.close(); tune(r[4]); scrollToSet(); });
      var fv=el('button','fav',isFav(r[4])?'★':'☆'); fv.type='button';
      fv.setAttribute('aria-pressed',isFav(r[4])?'true':'false');
      fv.setAttribute('aria-label',(isFav(r[4])?'Remove ':'Add ')+r[0]+(isFav(r[4])?' from favorites':' to favorites'));
      fv.addEventListener('click',function(){ toggleFav(r[4]); fv.textContent=isFav(r[4])?'★':'☆'; fv.setAttribute('aria-pressed',isFav(r[4])?'true':'false'); });
      b.appendChild(tb); b.appendChild(fv);
    }
    if(!HOME){
      if(!mix&&r[5]&&FILM_BY_ID[r[5]]){
        var a=el('a','btn','On Demand'); a.href='#/f/'+encodeURIComponent(r[5]);
        a.setAttribute('aria-label','Browse '+r[0]+' in the On Demand catalogue');
        a.addEventListener('click',function(){ dirEl.close(); });
        b.appendChild(a);
      }
      if(mix&&r[5]&&CAT_BY_KEY[r[5]]){
        var g=el('a','btn','On Demand'); g.href='#/g/'+encodeURIComponent(r[5]);
        g.setAttribute('aria-label','Browse this genre in the On Demand catalogue');
        g.addEventListener('click',function(){ dirEl.close(); });
        b.appendChild(g);
      }
      if(!mix&&r[3]!=='on'){
        if(r[13]){
          var av=el('button','btn','Availability'); av.type='button';
          av.setAttribute('aria-label','Where '+r[0]+' can be watched');
          av.addEventListener('click',function(){ dirAvail(r[13],r[0]); });
          b.appendChild(av);
        } else b.appendChild(extLink('Where to watch ↗','https://www.justwatch.com/us/search?q='+encodeURIComponent(r[0]),
          'Find licensed services for '+r[0]+' (JustWatch, opens in a new tab)'));
      }
    }
    d.appendChild(b);
    return d;
  }
  function dirRender(){
    if(!dirEl.open||!D.rows) return;
    var y=dirList.scrollTop, h=dirList.clientHeight||400;
    var a=Math.max(0,Math.floor(y/D.row)-6), b=Math.min(D.rows.length,Math.ceil((y+h)/D.row)+6), keep={};
    for(var i=a;i<b;i++){
      keep[i]=1;
      if(!D.shown[i]){ var d=dirRow(D.rows[i]); d.style.top=(i*D.row)+'px'; dirIn.appendChild(d); D.shown[i]=d; }
    }
    for(var k in D.shown) if(!keep[k]&&!D.shown[k].contains(document.activeElement)){ D.shown[k].remove(); delete D.shown[k]; }
  }
  dirList.addEventListener('scroll',function(){ requestAnimationFrame(dirRender); },{passive:true});
  if(typeof ResizeObserver==='function') new ResizeObserver(function(){ requestAnimationFrame(dirRender); }).observe(dirList);
  function openDir(q,tab){
    if(typeof dirEl.showModal==='function'){ if(!dirEl.open) dirEl.showModal(); } else dirEl.setAttribute('open','');
    var dq=$('#dQ'); if(q!=null){ dq.value=q; D.q=q; }
    if(tab) D.tab=tab;
    dirEl.querySelector('.dCount').textContent='Loading the channel directory…';
    loadDir().then(function(){ dirApply(); dq.focus(); },function(){
      dirEl.querySelector('.dCount').textContent='The channel directory could not be loaded. Check the connection and try again.';
    });
  }
  var dqT=null;
  $('#dQ').addEventListener('input',function(){ var v=this.value.trim().slice(0,80); clearTimeout(dqT); dqT=setTimeout(function(){ D.q=v; if(D.data) dirApply(); },120); });
  $('#gSeries').addEventListener('click',function(){ openDir($('#gQ').value.trim()||null); });
  $('#gNoneDir').addEventListener('click',function(){ openDir($('#gQ').value.trim()); });

  /* ---------- now & next list ---------- */
  /* With thousands of channels the list grows as it is scrolled: a batch at a
     time, the next one when its end comes into view. */
  var LIST_STEP=80, listShown=LIST_STEP, listMore=null;
  var listIO=('IntersectionObserver' in window)?new IntersectionObserver(function(es){
    if(es.some(function(e){ return e.isIntersecting; })&&listShown<G.rows.length){ listShown+=LIST_STEP; renderList(); }
  },{rootMargin:'600px 0px'}):null;
  function renderList(){
    if(!visible||view!=='list') return;
    var now=clock.now(), act=document.activeElement, actId=act&&act.dataset&&act.dataset.lid;
    gList.textContent='';
    var si=rowOf(S.num); if(si>=listShown) listShown=Math.ceil((si+1)/LIST_STEP)*LIST_STEP;
    var rows=G.rows.slice(0,listIO?listShown:G.rows.length);
    ensureView(rows.map(function(c){ return c.num; }),now,now);
    rows.forEach(function(c){
      var n=net.nowAt(c.num,now);
      if(!n){
        if(net.ready(c.num,now)) return;
        /* pools on their way: the channel is listed, and filled in when they arrive */
        var wl=el('li'); wl.style.setProperty('--c',c.color);
        var wb=el('button','lb'); wb.type='button'; wb.dataset.lid='t'+c.num;
        wb.setAttribute('aria-label','Channel '+c.num+', '+c.name+'. Tune in.');
        wb.appendChild(el('span','lc',c.name)); wb.appendChild(el('span','lp','…'));
        wb.addEventListener('click',function(){ tune(c.num); scrollToSet(); });
        var wn=el('span','ln',String(c.num)); wn.setAttribute('aria-hidden','true');
        wl.appendChild(wn); wl.appendChild(wb); gList.appendChild(wl);
        return;
      }
      var nx=net.after(c.num,now,1)[0];
      ensureSlot(n.slot); if(nx) ensureSlot(nx);
      var li=el('li'); li.style.setProperty('--c',c.color);
      if(c.num===S.num) li.classList.add('on');
      var b=el('button','lb'); b.type='button'; b.dataset.lid='t'+c.num;
      b.setAttribute('aria-label','Channel '+c.num+', '+c.name+'. On now: '+slotLabel(n.slot)+', until '+tf(n.slot.end)+
        (nx?'. Next at '+tf(nx.start)+': '+slotLabel(nx):'')+(c.num===S.num?'. Now watching.':'. Tune in.'));
      b.appendChild(el('span','lc',c.name));
      b.appendChild(el('span','lp',slotLabel(n.slot)));
      b.appendChild(el('span','lx',span(n.slot.start,n.slot.end)+(nx?' · next '+tf(nx.start)+' '+slotLabel(nx):'')));
      var pg=el('span','nProg'); var fl=el('span','fill'); fl.style.display='block'; fl.style.width=clamp((now-n.slot.start)/(n.slot.end-n.slot.start)*100,0,100)+'%';
      pg.style.display='block'; pg.appendChild(fl); b.appendChild(pg);
      b.addEventListener('click',function(){ tune(c.num); scrollToSet(); });
      var num=el('span','ln',String(c.num)); num.setAttribute('aria-hidden','true');
      var side=el('span'); side.style.display='flex'; side.style.gap='.2rem';
      var ib=el('button','fav','ⓘ'); ib.type='button'; ib.dataset.lid='i'+c.num; ib.setAttribute('aria-label','Programme information, channel '+c.num);
      ib.addEventListener('click',function(){ openInfo(c.num,n.slot); });
      var fv=el('button','fav gfav',isFav(c.num)?'★':'☆'); fv.type='button'; fv.dataset.n=c.num; fv.dataset.lid='f'+c.num;
      fv.setAttribute('aria-pressed',isFav(c.num)?'true':'false');
      fv.setAttribute('aria-label',(isFav(c.num)?'Remove channel ':'Add channel ')+c.num+(isFav(c.num)?' from favorites':' to favorites'));
      fv.addEventListener('click',function(){ toggleFav(c.num); });
      side.appendChild(ib); side.appendChild(fv);
      li.appendChild(num); li.appendChild(b); li.appendChild(side);
      gList.appendChild(li);
    });
    if(listIO){
      if(listMore) listIO.unobserve(listMore);
      if(listShown<G.rows.length){
        listMore=el('li','more',(G.rows.length-listShown)+' more channels…'); listMore.setAttribute('aria-hidden','true');
        gList.appendChild(listMore); listIO.observe(listMore);
      } else listMore=null;
    }
    if(actId){ var again=gList.querySelector('[data-lid="'+actId+'"]'); if(again) again.focus({preventScroll:true}); }
  }
  function setView(v){
    view=v; prefs.view=v; savePrefs();
    $('#gGrid').setAttribute('aria-pressed',v==='grid'?'true':'false');
    $('#gListBtn').setAttribute('aria-pressed',v==='list'?'true':'false');
    epg.hidden=v!=='grid'; gList.hidden=v!=='list';
    ['#gEarlier','#gNow','#gLater','#gDay'].forEach(function(s){ $(s).disabled=v!=='grid'; });
    if(v==='grid'){ layout(); renderGuide(); gotoNow(); } else renderList();
  }
  $('#gGrid').addEventListener('click',function(){ setView('grid'); });
  $('#gListBtn').addEventListener('click',function(){ setView('list'); });

  /* The channel column: drag its edge (or use the arrow keys on it) to make it
     wider and read long channel names in full; a double-click puts it back. */
  var grip=$('#epgGrip');
  function setChw(px,save){
    if(px){ px=Math.round(Math.max(110,Math.min(640,window.innerWidth*0.8,px))); tvRoot.style.setProperty('--chw',px+'px'); }
    else tvRoot.style.removeProperty('--chw');
    prefs.chw=px||0; if(save!==false) savePrefs();
    if(visible&&view==='grid'){ layout(); scheduleRender(); }
    grip.setAttribute('aria-valuenow',String(Math.round(cssNum('--chw',212))));
  }
  (function(){
    var x0=0, w0=0, drag=false;
    grip.addEventListener('pointerdown',function(ev){
      if(ev.button!==0) return;
      drag=true; x0=ev.clientX; w0=cssNum('--chw',212); grip.setPointerCapture(ev.pointerId);
      grip.classList.add('drag'); ev.preventDefault();
    });
    grip.addEventListener('pointermove',function(ev){ if(drag) setChw(w0+ev.clientX-x0,false); });
    function end(){ if(!drag) return; drag=false; grip.classList.remove('drag'); savePrefs(); }
    grip.addEventListener('pointerup',end); grip.addEventListener('pointercancel',end);
    grip.addEventListener('dblclick',function(){ setChw(0); });
    grip.addEventListener('keydown',function(ev){
      var w=cssNum('--chw',212), k=ev.key;
      if(k==='ArrowRight'||k==='ArrowLeft'){ setChw(w+(k==='ArrowRight'?30:-30)); }
      else if(k==='Home'||k==='Escape'){ setChw(0); }
      else return;
      ev.preventDefault(); ev.stopPropagation();
    });
  })();

  /* larger text */
  function setBig(on){
    prefs.big=on; savePrefs();
    body.classList.toggle('tvBig',on);
    $('#tvBig').setAttribute('aria-pressed',on?'true':'false');
    if(visible){ var t=tOf(epg.scrollLeft); clearGrid(); layout(); gotoTime(t+60/G.ppm*MIN); renderGuide(); }
  }
  $('#tvBig').addEventListener('click',function(){ setBig(!prefs.big); });

  /* ================= keyboard (TV mode only) ================= */
  document.addEventListener('keydown',function(ev){
    if(!visible) return;
    if(ev.ctrlKey||ev.metaKey||ev.altKey) return;
    var t=ev.target, tag=t&&t.tagName;
    var typing=(tag==='INPUT'&&t.type!=='range')||tag==='TEXTAREA'||tag==='SELECT'||(t&&t.isContentEditable);
    if(info.open||dirEl.open||typing) return;
    if(!miniEl.hidden&&miniKey(ev)) return;
    var k=ev.key, onCtl=tag==='BUTTON'||tag==='A'||(tag==='INPUT'&&t.type==='range');
    if(/^[0-9]$/.test(k)){ ev.preventDefault(); digit(k); return; }
    switch(k){
      case ' ': if(onCtl) return; ev.preventDefault(); togglePause(); return;
      case 'Enter': if(entry){ ev.preventDefault(); commitEntry(); } return;
      case 'PageUp': ev.preventDefault(); surf(1); return;
      case 'PageDown': ev.preventDefault(); surf(-1); return;
      case 'ArrowUp': if(tag==='INPUT') return; ev.preventDefault(); surf(1); return;
      case 'ArrowDown': if(tag==='INPUT') return; ev.preventDefault(); surf(-1); return;
      case 'ArrowRight': if(tag==='INPUT') return; ev.preventDefault(); setVol(vid.volume+0.05); return;
      case 'ArrowLeft': if(tag==='INPUT') return; ev.preventDefault(); setVol(vid.volume-0.05); return;
      case 'f': case 'F': ev.preventDefault(); toggleFull(); return;
      case 'm': case 'M': ev.preventDefault(); toggleMute(); return;
      case 'g': case 'G': ev.preventDefault(); guideKey(); return;
      case 'l': case 'L': ev.preventDefault(); returnToLive(); return;
      case 'r': case 'R': ev.preventDefault(); surprise(); return;
      case 'p': case 'P': case 'Backspace': ev.preventDefault(); prevChannel(); return;
      case 'i': case 'I': ev.preventDefault(); if(S.slot) openInfo(S.num,S.slot); return;
      case 'Escape': if(entry){ entry=''; entryEl.classList.remove('show'); ev.preventDefault(); } return;
    }
  });

  /* ================= in and out ================= */
  var built=false;
  function build(){
    if(built) return; built=true;
    if(prefs.chw) setChw(prefs.chw,false);
    setRange(); applyFilter(); setBig(prefs.big);
    $('#tvStamp').textContent='Programme edition '+net.editions[net.editions.length-1].id+' · catalogue of '+
      (net.editions[net.editions.length-1].catalogue||'')+' · '+chans().length+' channels.';
  }
  /* What every channel is showing now is worked out a few channels at a time
     while the page is idle, so a search on "what's on" stays quick even with
     thousands of channels. */
  var warmAt=0;
  function warmNow(){
    var l=chans(), i=0, now=clock.now();
    if(now-warmAt<10*MIN) return; warmAt=now;
    var idle=window.requestIdleCallback||function(fn){ return setTimeout(function(){ fn({timeRemaining:function(){ return 8; }}); },30); };
    (function step(dl){
      while(i<l.length&&visible&&dl.timeRemaining()>2) net.nowAt(l[i++].num,now);
      if(i<l.length&&visible) idle(step);
    })({timeRemaining:function(){ return 0; }});
  }
  function show(num){
    var wasVisible=visible;
    prefs.mode='tv'; savePrefs();
    if(current) closeCurtains(true);                 /* On Demand stops before TV starts */
    visible=true;
    body.classList.add('tvmode');
    tvRoot.hidden=false;
    build();
    if(!wasVisible){
      setView(view);
      startTick(); checkSkew();
      $('#tvClock').textContent=tf(clock.now());
    }
    var lastC=chanAny(prefs.last);
    var target=+num||(lastC&&!lastC.adult?prefs.last:0)||(chan(101)?101:0)||(chans()[0]&&chans()[0].num);
    if(!wasVisible||target!==S.num) tune(target,{immediate:true});
    else replaceHash('#/tv/channel/'+S.num);
    if(!wasVisible){ tvRoot.scrollTop=0; scr.focus({preventScroll:true}); setTimeout(warmNow,1500); }
  }
  function hide(){
    if(!visible) return;
    visible=false;
    prefs.mode='od'; savePrefs();
    S.token++; clearTimers(); stopVideo(); stopTick();
    if(isFull()) toggleFull();
    if(info.open) info.close();
    miniEl.hidden=true; hideCard();
    S.state='idle'; S.slot=null; S.item=null; shown.key='';
    tvRoot.hidden=true;
    body.classList.remove('tvmode');
    document.title='Picture Show — a repertory cinema for the Internet Archive';
  }

  /* the browser test harness drives the clock through this; harmless to ship */
  window.PICTURE_SHOW_TV={net:net,manifest:M,clock:{
      setOffset:function(ms){ clock.test=+ms||0; if(visible) tune(S.num,{noHash:true,immediate:true,quiet:true}); },
      /* move the broadcast on without touching the player, as time passing would */
      advance:function(ms){ clock.test+=+ms||0; },
      setNow:function(t){ clock.test=(+t)-Date.now()-clock.skew; if(visible) tune(S.num,{noHash:true,immediate:true,quiet:true}); },
      now:function(){ return clock.now(); }},
    state:function(){ return {num:S.num,prev:S.prev,state:S.state,paused:S.paused,behind:S.behind,needsGesture:S.needsGesture,
      slot:S.slot,item:S.item,src:vid.currentSrc||vid.getAttribute('src')||'',si:S.si,srcs:S.srcs.slice(),token:S.token,
      currentTime:vid.currentTime,expected:liveOffset(),view:view,filter:filter,favs:prefs.favs.slice()}; },
    tune:function(n){ tune(n,{immediate:true}); }, surf:surf, prev:prevChannel, surprise:surprise,
    returnToLive:returnToLive, openInfo:openInfo, setView:setView, get video(){ return vid; }, prefsKey:PK,
    setMedia:function(fn){ mediaMap=typeof fn==='function'?fn:null; },
    guideRows:function(){ return G.rows.map(function(c){ return c.num; }); },
    catsOf:function(num){ var c=chanAny(num); return c?catsOf(c).slice():null; },
    /* load what the engine needs to answer for these channels between ta and tb:
       their pools, then the records of every programme scheduled in that span */
    preload:function(nums,ta,tb){
      tb=tb||ta;
      return Promise.all(nums.map(function(num){ return Promise.all([ensureChannel(num,ta),ensureChannel(num,tb)]); })).then(function(){
        var by={};
        nums.forEach(function(num){ net.slotsBetween(num,ta,tb).forEach(function(s){ (by[s.edition]=by[s.edition]||[]).push.apply(by[s.edition],s.progs); }); });
        return Promise.all(Object.keys(by).map(function(e){ return ensureRecords(e,by[e]); }));
      }).then(function(){ return true; });
    }};

  return {available:true,show:show,hide:hide,isOn:function(){ return visible; },lastMode:function(){ return prefs.mode; }};
})();
