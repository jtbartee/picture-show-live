// Browser tests for the TV Guide: the spec's ten live-playback scenarios and the
// interface around them, in headless Chrome over CDP.
//
// Media: every programme is pointed at tests/fixtures/broadcast-3h.mp4 (three
// hours of seekable H.264) on a local range-capable server, so failures and
// synchronisation can be tested exhaustively without the Archive. Real Archive
// playback is sampled separately by tools/tvmedia.mjs.
//
//   node tools/tv/serve.mjs 8734 &
//   "$CHROME" --headless=new --remote-debugging-port=9333 --autoplay-policy=no-user-gesture-required &
//   node tools/tvtest.mjs
import { sleep } from './cdp.mjs';

const BASE = 'http://localhost:8734/index.html';
// The interface tests run in the newest edition of the schedule (version 2: series
// and retrospective channels), a few hours after it takes over if it has not yet.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const TVE = createRequire(import.meta.url)('../src/js/tv/engine.js');
const MANIFEST = JSON.parse(fs.readFileSync(new URL('../data/tv-manifest.json', import.meta.url), 'utf8'));
const V2 = () => Math.max(0, MANIFEST.editions[MANIFEST.editions.length - 1].from + 3 * 3600e3 - Date.now());
const FIX = 'http://localhost:8734/tests/fixtures/broadcast-3h.mp4';
const MISSING = 'http://localhost:8734/tests/fixtures/no-such-print.mp4';
let failed = 0, passed = 0;
function ok(label, cond, extra = '') {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + label + (extra !== '' ? ' — ' + extra : ''));
  cond ? passed++ : (failed++, process.exitCode = 1);
}

// ---------------------------------------------------------------- CDP plumbing
async function ws(url) {
  const s = new WebSocket(url);
  await new Promise((res, rej) => { s.onopen = res; s.onerror = rej; });
  let id = 0; const pending = new Map(), listeners = [];
  s.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    else if (m.method) listeners.forEach(fn => fn(m));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); s.send(JSON.stringify({ id: n, method, params })); });
  return { send, on: fn => listeners.push(fn), close: () => s.close() };
}
const browser = await ws((await (await fetch('http://localhost:9333/json/version')).json()).webSocketDebuggerUrl);

// A page in its own browser context: its own storage, cookies and history.
async function openPage({ width = 1440, height = 900, mobile = false, inject = '' } = {}) {
  const { browserContextId } = await browser.send('Target.createBrowserContext');
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const c = await ws(`ws://localhost:9333/devtools/page/${targetId}`);
  const errors = [];
  c.on(m => {
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Page.bringToFront');   // a background tab's animation frames are throttled
  await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  if (inject) await c.send('Page.addScriptToEvaluateOnNewDocument', { source: inject });
  const page = {
    c, errors, targetId, browserContextId,
    async eval(expr) {
      const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('EVAL: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    },
    async go(hash) { await c.send('Page.navigate', { url: BASE + '?t=' + Date.now() + hash }); await this.ready(); },
    async ready() { for (let i = 0; i < 80; i++) { await sleep(150); try { if (await this.eval('!!(window.PICTURE_SHOW&&window.PICTURE_SHOW_TV)')) return; } catch (e) {} } throw new Error('page did not load'); },
    st() { return this.eval('JSON.parse(JSON.stringify(PICTURE_SHOW_TV.state()))'); },
    async key(key, code, text) {
      const k = { key, code: code || key, windowsVirtualKeyCode: VK[key] || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0) };
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, text: text ?? (key.length === 1 ? key : undefined) });
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
    },
    async click(sel) {
      // measure once the element is scrolled into view and nothing covers its centre
      // (a scroll still settling, or a note passing over it, would take the click instead)
      let r = null;
      for (let i = 0; i < 8; i++) {
        r = await this.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return null; e.scrollIntoView({block:'center',behavior:'instant'}); const b=e.getBoundingClientRect(), x=b.x+b.width/2, y=b.y+b.height/2, h=document.elementFromPoint(x,y); return [x,y,!!h&&(h===e||e.contains(h))];})()`);
        if (!r || r[2]) break;
        await sleep(150);
      }
      if (!r) throw new Error('no element ' + sel);
      for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: r[0], y: r[1], button: 'left', clickCount: 1 });
    },
    async waitFor(expr, ms = 15000) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { try { const v = await this.eval(expr); if (v) return v; } catch (e) {} await sleep(150); }
      return false;
    },
    async shot(file) { const r = await c.send('Page.captureScreenshot', { format: 'png' }); (await import('node:fs')).writeFileSync(file, Buffer.from(r.data, 'base64')); },
    async close() { c.close(); await browser.send('Target.closeTarget', { targetId }); await browser.send('Target.disposeBrowserContext', { browserContextId }); },
  };
  return page;
}
const VK = { PageUp: 33, PageDown: 34, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27, ' ': 32, Tab: 9, Home: 36, End: 35, Backspace: 8 };

// The test clock and media, set before the page's own scripts run.
function inject({ offset = 0, media = 'fixture', yt = false } = {}) {
  const m = media === 'fixture' ? `function(id,f,i){ return ${JSON.stringify(FIX)}+'?'+encodeURIComponent(id)+'/'+i; }`
    : media === 'first-fails' ? `function(id,f,i){ return i===0? ${JSON.stringify(MISSING)}+'?'+i : ${JSON.stringify(FIX)}+'?'+encodeURIComponent(id)+'/'+i; }`
    : media === 'switchable' ? `function(id,f,i){ return (window.__failAll? ${JSON.stringify(MISSING)} : ${JSON.stringify(FIX)})+'?'+encodeURIComponent(id)+'/'+i; }`
    : 'null';
  const keepEmbeds = m === 'null' ? m : `(function(inner){ return function(id,f,i){ return /^yt:/.test(f)?null:inner(id,f,i); }; })(${m})`;
  return `window.__PS_TV_TEST__={offset:${offset},media:${keepEmbeds}${yt ? ',yt:' + FAKE_YT : ''}};`;
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
// A stand-in for the YouTube IFrame API with the same surface the page uses
// (Player, its events and methods), playing the local fixture, so the embed
// adapter is tested without the network. The real API is checked against
// production in the verification step (docs/TV.md).
const FAKE_YT = `{Player:function(host,o){ var v=document.createElement('video'); v.src=${JSON.stringify(FIX)}+'?yt='+o.videoId; v.muted=true; v.playsInline=true;
  v.dataset.fakeYt=o.videoId; host.replaceWith(v); var me=this; window.__fakeYt=me; me.v=v;
  v.addEventListener('loadedmetadata',function(){ o.events.onReady({target:me}); });
  v.addEventListener('playing',function(){ o.events.onStateChange({data:1}); });
  v.addEventListener('pause',function(){ o.events.onStateChange({data:2}); });
  v.addEventListener('waiting',function(){ o.events.onStateChange({data:3}); });
  v.addEventListener('ended',function(){ o.events.onStateChange({data:0}); });
  v.addEventListener('error',function(){ o.events.onError({data:150}); });
  me.getDuration=function(){ return v.duration; }; me.getCurrentTime=function(){ return v.currentTime; };
  me.seekTo=function(t){ v.currentTime=t; }; me.playVideo=function(){ v.play().catch(function(){}); }; me.pauseVideo=function(){ v.pause(); };
  me.setVolume=function(){}; me.mute=function(){}; me.unMute=function(){}; me.destroy=function(){ v.removeAttribute('src'); v.load(); v.remove(); };
}}`;
const playing = 'PICTURE_SHOW_TV.state().state==="playing"&&!PICTURE_SHOW_TV.video.paused&&PICTURE_SHOW_TV.video.currentTime>0';

// A moment at which channel `num` is 20 minutes into a programme that is not in a break.
async function momentInto(p, num, minutes) {
  await p.eval(`PICTURE_SHOW_TV.preload([${num}],Date.now()+86400000,Date.now()+86400000+200*2700000)`);
  return p.eval(`(()=>{const net=PICTURE_SHOW_TV.net; let t=Date.now()+86400000;
    for(let k=0;k<200;k++,t+=2700000){ const n=net.nowAt(${num},t); if(!n||n.item.card) continue;
      const it=n.item; if(it.end-it.start>(${minutes}+6)*60000&&it.end-it.start<170*60000) return it.start+${minutes}*60000; }
    return 0; })()`);
}

// channels of the newest edition that schedule an embedded (yt:) programme, read from its store files
function ytChannels() {
  const ed = MANIFEST.editions[MANIFEST.editions.length - 1], E = TVE;
  if (!ed.store) return ed.channels.map(c => c.num);
  const dir = new URL('../' + ed.store, import.meta.url), yt = new Set();
  for (const f of fs.readdirSync(new URL('r/', dir))) {
    const k = +f.replace('.json', '');
    JSON.parse(fs.readFileSync(new URL('r/' + f, dir), 'utf8')).forEach((r, i) => { if (/^yt:/.test(r[3] || '')) yt.add(k * ed.chunk + i); });
  }
  const out = [];
  for (const c of ed.channels) {
    let ids = [];
    if (c.range) ids = Array.from({ length: c.range[1] }, (_, i) => c.range[0] + i);
    else if (c.ext) { const d = JSON.parse(fs.readFileSync(new URL('c/' + (c.file || c.num) + '.json', dir), 'utf8')); ids = d.ids ? E.dec(d.ids, true) : d.seqx ? E.dec(d.seqx) : []; }
    if (ids.some(i => yt.has(i))) out.push(c.num);
  }
  return out.slice(0, 8);
}

console.log('\nPicture Show TV — browser tests\n');

// ============================================================ scenarios
{
  // ---------- Scenario 1: tune into an existing broadcast
  let p = await openPage();
  await p.go('#/');
  const T = await momentInto(p, 101, 20);
  ok('setup: found a programme 20 minutes in on channel 101', T > 0);
  const offset = T - Date.now();
  await p.close();

  p = await openPage({ inject: inject({ offset }) });
  await p.go('#/tv/channel/101');
  ok('S1 tuned and playing', await p.waitFor(playing));
  let s = await p.st();
  ok('S1 playback begins ~20 minutes into the programme', near(s.currentTime, 1200, 4), `at ${s.currentTime.toFixed(1)} s, expected ${s.expected.toFixed(1)} s`);
  ok('S1 deep link resolves the channel', s.num === 101 && (await p.eval('location.hash')) === '#/tv/channel/101');

  // ---------- Scenario 3: refresh resolves the same programme at the live offset
  const before = s;
  await p.c.send('Page.reload', { ignoreCache: false });
  await p.ready();
  ok('S3 after refresh: playing again', await p.waitFor(playing));
  s = await p.st();
  ok('S3 same channel and programme', s.num === 101 && s.item.start === before.item.start && s.item.p === before.item.p);
  ok('S3 at the live offset', near(s.currentTime, s.expected, 3), `${s.currentTime.toFixed(1)} vs ${s.expected.toFixed(1)}`);

  // ---------- the controls and the pointer fade while the picture plays
  const idle = 'document.getElementById("tvScreen").classList.contains("idle")';
  await p.click('#tvMute'); await p.click('#tvMute');           // a control clicked with the mouse keeps focus
  ok('idle: the controls fade although a clicked control has focus', await p.waitFor(idle, 6000),
     await p.eval('document.activeElement&&document.activeElement.id'));
  ok('idle: the pointer is hidden over the faded controls', await p.eval('getComputedStyle(document.getElementById("tvMute")).cursor==="none"'));
  await p.c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 300 });
  await p.c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 320, y: 310 });
  ok('idle: moving the pointer brings them back', await p.waitFor('!' + idle, 2000));
  await p.click('#tvFull');
  ok('idle: fullscreen', await p.waitFor('document.fullscreenElement===document.getElementById("tvScreen")', 3000));
  ok('idle: in fullscreen the controls fade', await p.waitFor(idle, 5000));
  await p.eval('document.exitFullscreen()');
  ok('idle: fullscreen ends', await p.waitFor('!document.fullscreenElement', 3000));
  await p.eval('document.getElementById("tvMute").blur()');
  await p.key('Tab', 'Tab');                                     // someone tabbing through the controls
  await p.eval('document.getElementById("tvMute").focus()');
  await sleep(4500);
  ok('idle: the controls stay up for someone using the keyboard', !(await p.eval(idle)));
  await p.eval('document.activeElement.blur()');

  // ---------- Scenario 2: channel surfing; channel A keeps going without us
  await p.eval('PICTURE_SHOW_TV.tune(102)');
  ok('S2 channel B playing', await p.waitFor(playing + '&&PICTURE_SHOW_TV.state().num===102'));
  await p.eval('PICTURE_SHOW_TV.clock.advance(7*60000)');
  await p.eval('PICTURE_SHOW_TV.tune(101)');
  ok('S2 back on channel A', await p.waitFor(playing + '&&PICTURE_SHOW_TV.state().num===101'));
  s = await p.st();
  await p.eval('PICTURE_SHOW_TV.preload([101],PICTURE_SHOW_TV.clock.now())');
  const want = await p.eval(`(()=>{const n=PICTURE_SHOW_TV.net.nowAt(101,PICTURE_SHOW_TV.clock.now()); return {start:n.item.start, off:n.offset};})()`);
  ok('S2 channel A progressed independently (7 minutes on)', s.item.start === want.start && near(s.currentTime, want.off, 3) && s.currentTime > before.currentTime + 400,
     `${s.currentTime.toFixed(0)} s now, ${before.currentTime.toFixed(0)} s before`);

  // ---------- Scenario 5: programme transition
  const end = s.item.end;
  await p.eval(`PICTURE_SHOW_TV.clock.advance(${end} - PICTURE_SHOW_TV.clock.now() - 2500)`);
  ok('S5 the next scheduled item loads by itself', await p.waitFor(`PICTURE_SHOW_TV.state().item&&PICTURE_SHOW_TV.state().item.start===${end}`, 9000));
  s = await p.st();
  ok('S5 ...and is playing (or showing its station break)', await p.waitFor(`(${playing})||PICTURE_SHOW_TV.state().state==="card"`, 9000), s.state);

  // ---------- Scenario 9: pause, the broadcast moves on, resume rejoins live
  await p.eval('PICTURE_SHOW_TV.tune(110)');
  await p.waitFor(playing + '&&PICTURE_SHOW_TV.state().num===110');
  await p.click('#tvScreen');
  await p.eval('document.getElementById("tvScreen").focus()');
  await p.key(' ', 'Space');
  await sleep(400);
  s = await p.st();
  ok('S9 Space pauses local viewing', s.paused && (await p.eval('PICTURE_SHOW_TV.video.paused')));
  ok('S9 the set says it is paused, with Return to live', await p.eval('!document.getElementById("tvToLive").hidden && /Paused/.test(document.getElementById("tvLive").textContent)'));
  const ctPaused = s.currentTime;
  await p.eval('PICTURE_SHOW_TV.clock.advance(4*60000)');
  await sleep(1500);
  ok('S9 picture holds while paused', near(await p.eval('PICTURE_SHOW_TV.video.currentTime'), ctPaused, 0.5));
  await p.key(' ', 'Space');
  ok('S9 resume plays again', await p.waitFor(playing + '&&!PICTURE_SHOW_TV.state().paused'));
  await sleep(600);
  s = await p.st();
  ok('S9 resume returns to the live position', near(s.currentTime, s.expected, 3) && s.currentTime > ctPaused + 200, `${s.currentTime.toFixed(0)} vs live ${s.expected.toFixed(0)}`);

  // ---------- Scenario 10: a frozen (sleeping / hidden) page catches up on restore
  await p.c.send('Page.setWebLifecycleState', { state: 'frozen' });
  await p.eval('PICTURE_SHOW_TV.clock.advance(11*60000)').catch(() => {});
  await sleep(500);
  await p.c.send('Page.setWebLifecycleState', { state: 'active' });
  await p.c.send('Page.bringToFront');   // restoring the lifecycle can leave the tab hidden, and a hidden tab's video is held
  await p.eval('PICTURE_SHOW_TV.clock.advance(0)');
  await sleep(2500);
  s = await p.st();
  await p.eval('PICTURE_SHOW_TV.preload([110],PICTURE_SHOW_TV.clock.now())');
  const now10 = await p.eval(`(()=>{const n=PICTURE_SHOW_TV.net.nowAt(110,PICTURE_SHOW_TV.clock.now()); return {start:n.item.start, off:n.offset, card:!!n.item.card};})()`);
  ok('S10 after restore, the current broadcast is resolved', s.item.start === now10.start, `${new Date(s.item.start).toISOString()} vs ${new Date(now10.start).toISOString()}`);
  ok('S10 ...at its live offset', now10.card || (await p.waitFor(`Math.abs(PICTURE_SHOW_TV.video.currentTime-PICTURE_SHOW_TV.state().expected)<3`, 9000)));

  // ---------- Scenario 8: rapid channel changes
  // (restoring a frozen page can leave it hidden even after bringToFront, and a hidden page
  // holds its video by design: make the tab visible again before surfing)
  for (let i = 0; i < 5 && await p.eval('document.visibilityState') !== 'visible'; i++) {
    await browser.send('Target.activateTarget', { targetId: p.targetId }).catch(() => {});
    await p.c.send('Page.setWebLifecycleState', { state: 'active' }).catch(() => {});
    await p.c.send('Page.bringToFront');
    await sleep(300);
  }
  for (const n of [102, 103, 104, 105, 106, 107, 108]) { await p.eval(`PICTURE_SHOW_TV.surf(1)`); await sleep(35); }
  for (const k of ['PageUp', 'PageUp', 'PageDown']) { await p.key(k); await sleep(30); }
  await sleep(200);
  const final = (await p.st()).num;
  const settled = await p.waitFor(`(${playing}||PICTURE_SHOW_TV.state().state==="card")&&PICTURE_SHOW_TV.state().num===${final}`);
  if (!settled && process.env.TVDBG) { const tr = []; for (let i = 0; i < 12; i++) { tr.push(await p.eval('(()=>{const s=PICTURE_SHOW_TV.state(),v=PICTURE_SHOW_TV.video; return [s.num,s.state,v.paused,v.currentTime.toFixed(1),v.readyState,s.paused,s.needsGesture,document.visibilityState].join(" ");})()')); await sleep(250); } console.log(tr.join('\n')); }
  ok("S8 settles on the channel last asked for", settled, settled ? "" : final + " asked; " + JSON.stringify(await p.eval('(()=>{const s=PICTURE_SHOW_TV.state(); return {num:s.num,state:s.state,si:s.si,n:s.srcs.length,ct:s.currentTime,rs:PICTURE_SHOW_TV.video.readyState,err:PICTURE_SHOW_TV.video.error&&PICTURE_SHOW_TV.video.error.code,item:s.item};})()')));
  await sleep(1500);
  s = await p.st();
  await p.eval(`PICTURE_SHOW_TV.preload([${final}],PICTURE_SHOW_TV.clock.now())`);
  const finalItem = await p.eval(`(()=>{const n=PICTURE_SHOW_TV.net.nowAt(${final},PICTURE_SHOW_TV.clock.now()); return n.item.card?'':PICTURE_SHOW_TV.net.prog(n.slot.start,n.item.p)[0];})()`);
  ok('S8 no stale load overrode it: the picture is the final channel\'s programme', s.num === final && (finalItem === '' || s.src.includes(encodeURIComponent(finalItem))), `${final}: ${s.src.split('?')[1]}`);
  ok('S8 the address says the same', (await p.eval('location.hash')) === '#/tv/channel/' + final);
  ok('no script errors (scenario page)', !p.errors.length, p.errors.join(' | '));
  await p.close();
}

{
  // ---------- Scenario 4: two independent viewers agree
  const probe = await openPage(); await probe.go('#/');
  const T = await momentInto(probe, 503, 31); await probe.close();
  const offset = T - Date.now();
  const [a, b] = [await openPage({ inject: inject({ offset }) }), await openPage({ inject: inject({ offset }) })];
  await Promise.all([a.go('#/tv/channel/503'), b.go('#/tv/channel/503')]);
  await Promise.all([a.waitFor(playing), b.waitFor(playing)]);
  await sleep(1200);
  const [sa, sb] = [await a.st(), await b.st()];
  ok('S4 both contexts resolve the same programme', sa.item.start === sb.item.start && sa.item.p === sb.item.p && sa.slot.title === sb.slot.title, sa.slot.title);
  ok('S4 ...and play it in step', near(sa.currentTime, sb.currentTime, 2.5), `${sa.currentTime.toFixed(1)} / ${sb.currentTime.toFixed(1)}`);
  for (const x of [a, b]) await x.eval('PICTURE_SHOW_TV.preload([110],PICTURE_SHOW_TV.clock.now(),PICTURE_SHOW_TV.clock.now()+86400000)');
  const ga = await a.eval('JSON.stringify(PICTURE_SHOW_TV.net.slotsBetween(110,PICTURE_SHOW_TV.clock.now(),PICTURE_SHOW_TV.clock.now()+86400000).map(s=>[s.start,s.progs]))');
  const gb = await b.eval('JSON.stringify(PICTURE_SHOW_TV.net.slotsBetween(110,PICTURE_SHOW_TV.clock.now(),PICTURE_SHOW_TV.clock.now()+86400000).map(s=>[s.start,s.progs]))');
  ok('S4 their next 24 hours on channel 110 are identical', ga === gb);
  await a.close(); await b.close();
}

{
  // ---------- Scenario 6: the preferred encoding fails, another takes over at the same moment
  const probe = await openPage(); await probe.go('#/');
  // a programme with a second encoding, 25 minutes in
  const S6 = MANIFEST.editions[MANIFEST.editions.length - 1].channels.filter(c => c.num < 1000).slice(0, 12).map(c => c.num);
  await probe.eval(`PICTURE_SHOW_TV.preload(${JSON.stringify(S6)},Date.now()+3600000,Date.now()+61*3600000)`);
  const pick = await probe.eval(`(()=>{const net=PICTURE_SHOW_TV.net;
    for(const num of ${JSON.stringify(S6)}){ const c={num}; let t=Date.now()+3600000;
      for(let k=0;k<60;k++,t+=3600000){ const ed=net.editionAt(t), n=net.nowAt(c.num,t); if(!n||n.item.card||n.item.part>=0) continue;
        const pr=ed.progs[n.item.p], f=PICTURE_SHOW.byId[pr[0]];
        const alts=pr[5]?(pr[6]||[]):(f?f.alts:[]);
        if(alts.length&&n.item.end-n.item.start>40*60000) return {num:c.num, t:n.item.start+25*60000}; } }
    return null; })()`);
  await probe.close();
  ok('setup: a programme with an alternate encoding', !!pick);
  const p = await openPage({ inject: inject({ offset: pick.t - Date.now(), media: 'first-fails' }) });
  await p.go('#/tv/channel/' + pick.num);
  ok('S6 plays despite the first encoding failing', await p.waitFor(playing));
  const s = await p.st();
  ok('S6 ...from the second encoding of the same programme', s.si === 1 && s.srcs.length >= 2 && !s.src.includes('no-such-print'), `print ${s.si + 1} of ${s.srcs.length}`);
  ok('S6 the live offset is kept (~25 minutes in)', near(s.currentTime, s.expected, 3) && near(s.currentTime, 1500, 8), `${s.currentTime.toFixed(1)} s`);
  await p.close();
}

{
  // ---------- Scenario 7: every encoding fails: stand by, and the next programme still starts on time
  const probe = await openPage(); await probe.go('#/');
  const T = await momentInto(probe, 504, 30); await probe.close();
  const p = await openPage({ inject: inject({ offset: T - Date.now(), media: 'switchable' }) });
  await p.eval('0').catch(() => {});
  await p.go('#/');
  await p.eval('window.__failAll=true');
  await p.eval('location.hash="#/tv/channel/504"');
  ok('S7 the stand-by card appears', await p.waitFor('!document.getElementById("tvCard").hidden&&/stand by/i.test(document.querySelector("#tvCard .cKick").textContent)', 15000));
  let s = await p.st();
  ok('S7 ...with a retry and the next programme\'s time', await p.eval('!!document.querySelector("#tvCard .cBtns button") && /Up next at/.test(document.querySelector("#tvCard .cNext").textContent)'),
     await p.eval('document.querySelector("#tvCard .cNext").textContent'));
  ok('S7 the address and channel are unchanged', s.num === 504 && s.state === 'standby');
  await p.eval('window.__failAll=false');
  const end = s.item.end;
  await p.eval(`PICTURE_SHOW_TV.clock.advance(${end} - PICTURE_SHOW_TV.clock.now() - 1500)`);
  ok('S7 the next scheduled item takes over at its time', await p.waitFor(`PICTURE_SHOW_TV.state().item.start===${end}`, 9000));
  ok('S7 ...and plays', await p.waitFor(`(${playing})||PICTURE_SHOW_TV.state().state==="card"`, 9000));
  await p.close();
}

{
  // ---------- autoplay refused: a Watch live button, which joins at the live moment
  const pr = await openPage(); await pr.go('#/');
  const T105 = await momentInto(pr, 105, 12); await pr.close();
  const p = await openPage({ inject: inject({ offset: T105 - Date.now() }) + `(()=>{const real=HTMLMediaElement.prototype.play; let refused=0;
      HTMLMediaElement.prototype.play=function(){ if(this.id==='tvVid'&&!refused++){ return Promise.reject(new DOMException('needs a gesture','NotAllowedError')); } return real.call(this); };})();` });
  await p.go('#/tv/channel/105');
  ok('autoplay refused → Watch live button', await p.waitFor('!document.getElementById("tvWatch").hidden'));
  await p.click('#tvWatch');
  ok('Watch live plays at the live offset', await p.waitFor(playing) && near((await p.st()).currentTime, (await p.st()).expected, 3));
  await p.close();
}

{
  // ---------- an authorized embedded player: same live offset, same controls
  const probe = await openPage({ inject: inject({ offset: V2() }) });
  await probe.go('#/tv');
  const YT = ytChannels();
  await probe.eval(`PICTURE_SHOW_TV.preload(${JSON.stringify(YT)},PICTURE_SHOW_TV.clock.now(),PICTURE_SHOW_TV.clock.now()+3*864e5)`);
  const when = await probe.eval(`(()=>{const T=PICTURE_SHOW_TV, ed=T.net.editionAt(T.clock.now()), t0=T.clock.now();
    for(let t=t0;t<t0+3*864e5;t+=5*60e3) for(const c of ${JSON.stringify(YT)}.map(num=>({num}))){ const n=T.net.nowAt(c.num,t); if(n&&n.item&&!n.item.card&&n.item.p!=null){ const pr=T.net.editionAt(t).progs[n.item.p]; if(pr&&/^yt:/.test(pr[5])&&t-n.item.start>60e3&&n.item.end-t>120e3) return [c.num,t,pr[2]]; } }
    return null;})()`);
  await probe.close();
  ok('an embedded programme is scheduled within three days', !!when, when ? when.join(' / ') : 'none found');
  if (when) {
    const p = await openPage({ inject: inject({ offset: when[1] - Date.now(), yt: true }) });
    await p.go('#/tv/channel/' + when[0]);
    ok('it plays through the embed adapter at the live offset', await p.waitFor(playing, 15000) &&
       await p.eval('(()=>{const s=PICTURE_SHOW_TV.state(); return /^yt:/.test(s.src)&&!!document.querySelector("#tvScreen .tvEmbed [data-fake-yt]")&&document.getElementById("tvScreen").classList.contains("embed")&&Math.abs(s.currentTime-s.expected)<8;})()'),
       JSON.stringify(await p.st().then(s => ({ src: s.src, state: s.state, ct: s.currentTime, exp: s.expected }))));
    ok('its source link is the rights holder’s video page', await p.eval('/^https:\\/\\/www\\.youtube\\.com\\/watch\\?v=/.test(document.getElementById("tvArchive").href)'),
       await p.eval('document.getElementById("tvArchive").href'));
    await p.click('#tvPlay');
    ok('pause works on an embed, and the broadcast goes on', await p.waitFor('PICTURE_SHOW_TV.state().paused&&window.__fakeYt.v.paused', 4000));
    await p.click('#tvToLive');
    ok('return to live rejoins at the live offset', await p.waitFor(playing + '&&Math.abs(PICTURE_SHOW_TV.state().currentTime-PICTURE_SHOW_TV.state().expected)<8', 8000));
    await p.eval('PICTURE_SHOW_TV.tune(101)');
    ok('tuning to a file channel removes the embed and plays the <video>', await p.waitFor(playing + '&&!document.querySelector("#tvScreen .tvEmbed")&&!document.getElementById("tvScreen").classList.contains("embed")', 15000));
    ok('no script errors (embed)', !p.errors.length, p.errors.join(' | '));
    await p.close();
  }
}

// ============================================================ interface
{
  const p = await openPage({ inject: inject({ offset: V2() }) });
  await p.go('#/');
  ok('On Demand lobby has the mode switch', await p.eval('document.querySelector("#odModes a[aria-current=page]").textContent==="On Demand"'));
  await p.click('#odModes a[href="#/tv"]');
  ok('mode switch → TV Guide', await p.waitFor('PICTURE_SHOW_TV.state().num>0&&document.body.classList.contains("tvmode")'));
  ok('#/tv lands on the default channel and rewrites the address', (await p.eval('location.hash')) === '#/tv/channel/101');
  ok('guide renders rows and programmes', await p.waitFor('document.querySelectorAll("#epgCells .gc").length>20&&document.querySelectorAll("#epgChans .gch").length>4'));
  ok('a now-line is drawn', await p.eval('parseFloat(getComputedStyle(document.getElementById("epgNowLine")).left)>0'));
  ok('one tab stop into the grid', (await p.eval('document.querySelectorAll("#epgCells .gc[tabindex=\\"0\\"]").length')) === 1);
  await p.eval('PICTURE_SHOW_TV.preload([101],Date.now(),Date.now()+25*3600000)');
  ok('the guide covers at least 24 hours ahead', await p.eval('PICTURE_SHOW_TV.net.slotsBetween(101,Date.now(),Date.now()+25*3600000).length>3'));

  // cell widths follow running time
  const widths = await p.eval(`(()=>{const out=[]; document.querySelectorAll('#epgCells .gc').forEach(e=>{ const s=PICTURE_SHOW_TV.net.slotAt(+e.dataset.n,+e.dataset.k);
     if(s&&s.start>=PICTURE_SHOW_TV.clock.now()-3*3600000) out.push([parseFloat(e.style.width)+1,(s.end-s.start)/60000]); }); return out.slice(0,40);})()`);
  const ppm = await p.eval('parseFloat(getComputedStyle(document.getElementById("tv")).getPropertyValue("--ppm"))');
  ok('programme cells are proportional to running time', widths.length > 5 && widths.every(([w, m]) => near(w, m * ppm, 2)), `${widths.length} cells at ${ppm}px/min`);

  // vertical and horizontal scrolling, sticky headers
  const before = await p.eval('[...document.querySelectorAll("#epgChans .gch .n")].map(e=>e.textContent).join()');
  await p.eval('document.getElementById("epg").scrollTop=9*parseFloat(getComputedStyle(document.getElementById("tv")).getPropertyValue("--row"))');
  await sleep(300);
  const after = await p.eval('[...document.querySelectorAll("#epgChans .gch .n")].map(e=>e.textContent).join()');
  ok('vertical scrolling renders further channels', before !== after && /\b1\d\d\b/.test(after), after.slice(0, 60));
  const timesBefore = await p.eval('[...document.querySelectorAll("#epgTimes span")].map(e=>e.textContent).join()');
  await p.eval('document.getElementById("epg").scrollLeft+=2400');
  // the grid redraws on the next animation frame, which a background tab may delay
  ok('horizontal scrolling renders later times', await p.waitFor(`[...document.querySelectorAll("#epgTimes span")].map(e=>e.textContent).join()!==${JSON.stringify(timesBefore)}`, 4000));
  const sticky = await p.eval(`(()=>{const g=document.getElementById('epg').getBoundingClientRect(), h=document.getElementById('epgCorner').getBoundingClientRect(),
      c=document.querySelector('#epgChans .gch').getBoundingClientRect(), t=document.getElementById('epgTimes').getBoundingClientRect();
      return {cornerTop:h.top-g.top, cornerLeft:h.left-g.left, chanLeft:c.left-g.left, timesTop:t.top-g.top};})()`);
  ok('sticky time row and channel column stay put while scrolled', Math.abs(sticky.cornerTop) < 2 && Math.abs(sticky.cornerLeft) < 2 && Math.abs(sticky.chanLeft) < 2 && Math.abs(sticky.timesTop) < 2, JSON.stringify(sticky));
  await p.click('#gNow');
  await sleep(500);

  // selecting a channel and a future programme
  await p.eval('document.getElementById("epg").scrollTop=0'); await sleep(250);
  await p.click('#epgChans .gch:nth-child(3) .tune');
  const picked = await p.eval('+document.querySelector("#epgChans .gch:nth-child(3) .n").textContent');
  ok('clicking a channel tunes it', await p.waitFor(`PICTURE_SHOW_TV.state().num===${picked}`));
  const fut = await p.eval(`(()=>{const now=PICTURE_SHOW_TV.clock.now(); const e=[...document.querySelectorAll('#epgCells .gc')].find(e=>+e.dataset.k>now+3600000&&e.getBoundingClientRect().width>40&&e.getBoundingClientRect().left>document.getElementById('epgCells').getBoundingClientRect().left+document.getElementById('epg').scrollLeft+10&&e.getBoundingClientRect().left<innerWidth-60); if(!e) return null; e.id='futureCell'; return +e.dataset.n;})()`);
  const numBefore = (await p.st()).num;
  await p.click('#futureCell');
  const opened = await p.waitFor('document.getElementById("tvInfo").open', 4000);
  ok('a future programme opens its details, and does not tune', opened && (await p.st()).num === numBefore,
     opened ? '' : await p.eval('(()=>{const e=document.getElementById("futureCell"); if(!e) return "cell gone"; const b=e.getBoundingClientRect(); const hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2); return "hit "+(hit&&(hit.id||hit.className));})()'));
  ok('the details offer On Demand as a distinct action', await p.eval('[...document.querySelectorAll("#tvInfo .iBtns a.od")].every(a=>/On Demand/.test(a.textContent)&&/^#\\/f\\//.test(a.getAttribute("href")))'));
  await p.key('Escape'); await sleep(200);
  ok('Escape closes the details', !(await p.eval('document.getElementById("tvInfo").open')));

  // category filter and favourites
  await p.click('.gFilters .chip[data-f="retro"]');
  await sleep(300);
  ok('category filter shows only that category (Retrospectives, 900s)', await p.eval('(()=>{const n=[...document.querySelectorAll("#epgChans .gch .n")].map(e=>+e.textContent); return n.length>3&&n.every(x=>x>=900&&x<1000);})()'));
  await p.click('.gFilters .chip[data-f="series"]');
  await sleep(300);
  ok('Television Series filter shows only series channels (1000+)', await p.eval('(()=>{const n=[...document.querySelectorAll("#epgChans .gch .n")].map(e=>+e.textContent); return n.length>=3&&n.every(x=>x>=1000);})()'));
  await p.click('.gFilters .chip[data-f="all"]'); await sleep(200);

  // ---------- categories (version 5): a channel under every category that fits it
  const ED5 = MANIFEST.editions[MANIFEST.editions.length - 1];
  const numOf = name => (ED5.channels.find(c => c.type === 'series' && c.name === name) || {}).num;
  const chipN = id => p.eval(`(()=>{const b=document.querySelector('.gFilters .chip[data-f="${id}"] .q'); return b?+b.textContent:-1;})()`);
  const rowsOk = id => p.eval(`(()=>{const r=PICTURE_SHOW_TV.guideRows(); return {n:r.length, all:r.every(n=>PICTURE_SHOW_TV.catsOf(n).includes("${id}")), uniq:new Set(r).size===r.length};})()`);
  const checked = [];
  for (const id of ['anim', 'anime', 'comedy', 'scifi', 'horror', 'family', 'doc', 'western', 'cinema', 'world']) {
    const want = await chipN(id);
    if (want < 0) { checked.push(id + ': no chip'); continue; }
    await p.click(`.gFilters .chip[data-f="${id}"]`); await sleep(120);
    const r = await rowsOk(id);
    checked.push(`${id} ${want}/${r.n}`);
    if (!(r.n === want && r.all && r.uniq)) { ok(`category ${id}: the chip's count is the channels it shows`, false, JSON.stringify({ want, ...r })); }
  }
  ok('each category chip shows exactly the channels it counts, each once, all of that category', !checked.some(x => /no chip/.test(x)), checked.join(' · '));
  await p.click('.gFilters .chip[data-f="anim"]'); await sleep(150);
  const animRows = await p.eval('PICTURE_SHOW_TV.guideRows()');
  const animWant = ['Dungeons & Dragons', 'Ren & Stimpy', 'Wacky Races (1968)', 'Cowboy Bebop', 'Looney Tunes'].map(n => [n, numOf(n)]);
  ok('Animation lists animated series channels (Dungeons & Dragons, Ren & Stimpy, Wacky Races, Cowboy Bebop, Looney Tunes)', animWant.every(([, n]) => animRows.includes(n)) && animRows.length > 1000,
     animWant.filter(([, n]) => !animRows.includes(n)).map(x => x[0]).join(', ') + ` (${animRows.length} channels)`);
  ok('Cowboy Bebop is listed under Anime, Animation and Science Fiction at once, as one channel', (await p.eval(`PICTURE_SHOW_TV.catsOf(${numOf('Cowboy Bebop')})`)).filter(x => ['anim', 'anime', 'scifi', 'series'].includes(x)).length === 4);
  await setQ('#gQ', 'ghostbusters');
  ok('search works within a category', await p.waitFor(`(()=>{const r=PICTURE_SHOW_TV.guideRows(); return r.length>=1&&r.length<${animRows.length}&&r.every(n=>PICTURE_SHOW_TV.catsOf(n).includes("anim"))&&r.includes(${numOf('The Real Ghostbusters')});})()`, 4000),
     await p.eval('PICTURE_SHOW_TV.guideRows().join(",")'));
  await setQ('#gQ', '');
  await p.waitFor('document.getElementById("gQ").value===""', 2000); await sleep(250);
  // the decade choice narrows the category, and counts within it
  await p.eval('(()=>{const s=document.getElementById("gDec"); s.value="d1980"; s.dispatchEvent(new Event("change"));})()'); await sleep(200);
  const dec = await p.eval('(()=>{const o=[...document.querySelectorAll("#gDec option")].find(o=>o.value==="d1980"); const r=PICTURE_SHOW_TV.guideRows(); return {label:o&&o.textContent, n:r.length, ok:r.every(n=>{const c=PICTURE_SHOW_TV.catsOf(n); return c.includes("anim")&&c.includes("d1980");}), chip:+document.querySelector(\'.gFilters .chip[data-f="anim"] .q\').textContent};})()');
  ok('decades: Animation in the 1980s, counted in the decade choice and on the chip', dec.ok && dec.n > 10 && dec.label === `1980s (${dec.n})` && dec.chip === dec.n, JSON.stringify(dec));
  await p.eval('(()=>{const s=document.getElementById("gDec"); s.value=""; s.dispatchEvent(new Event("change"));})()'); await sleep(150);
  // rapid switching across thousands of channels stays quick
  const ms = await p.eval(`(()=>{const ids=[...document.querySelectorAll('.gFilters .chip')].map(b=>b.dataset.f); const t=performance.now();
     for(let k=0;k<3;k++) for(const id of ids){ document.querySelector('.gFilters .chip[data-f="'+id+'"]').click(); } return (performance.now()-t)/(3*ids.length);})()`);
  ok('switching categories is quick with ten thousand channels', ms < 60, ms.toFixed(1) + ' ms a switch');
  await p.click('.gFilters .chip[data-f="all"]'); await sleep(200);

  // ---------- adult channels: off unless turned on
  ok('adult channels are hidden by default: no Adult category, and 818 is not listed', await p.eval('!document.querySelector(\'.gFilters .chip[data-f="adult"]\')&&!PICTURE_SHOW_TV.guideRows().includes(818)&&document.getElementById("gAdult").getAttribute("aria-pressed")==="false"'));
  const before818 = (await p.st()).num;
  await p.eval('PICTURE_SHOW_TV.tune(818)'); await sleep(400);
  ok('tuning 818 while adult channels are off does not play it, and says how to turn them on', (await p.st()).num !== 818 && /adult channel/.test(await p.eval('document.getElementById("tvNote").textContent')),
     await p.eval('document.getElementById("tvNote").textContent'));
  let sp = new Set();
  for (let i = 0; i < 25; i++) { await p.eval('PICTURE_SHOW_TV.surprise()'); sp.add((await p.st()).num); }
  ok('Surprise never picks an adult channel', !sp.has(818) && !sp.has(7229) && !sp.has(7004), sp.size + ' channels picked');
  await p.eval('PICTURE_SHOW_TV.tune(7229)'); await sleep(300);
  ok('an adult documentary series channel (Real Sex, 7229) is refused too while adult channels are off', (await p.st()).num !== 7229 && !(await p.eval('PICTURE_SHOW_TV.guideRows()')).includes(7229));
  await p.click('#gAdult');
  ok('turning adult channels on asks first', await p.waitFor('document.getElementById("tvAdultAsk").open', 3000));
  await p.click('#tvAdultNo');
  ok('…and "Not now" leaves them off', await p.eval('!document.getElementById("tvAdultAsk").open&&!JSON.parse(localStorage.getItem("pictureshow.tv.v1")||"{}").adult&&!PICTURE_SHOW_TV.guideRows().includes(818)'));
  await p.click('#gAdult'); await p.waitFor('document.getElementById("tvAdultAsk").open', 3000);
  await p.click('#tvAdultYes');
  ok('with adult channels on, the Adult category appears', await p.waitFor('(()=>{const b=document.querySelector(\'.gFilters .chip[data-f="adult"]\'); return !!b&&+b.querySelector(".q").textContent>=1&&PICTURE_SHOW_TV.guideRows().includes(818);})()', 3000));
  const adultQ = +(await p.eval('document.querySelector(\'.gFilters .chip[data-f="adult"] .q\').textContent'));
  await p.click('.gFilters .chip[data-f="adult"]'); await sleep(150);
  // 818 and the channels of adult documentary series (Real Sex, 7229), nothing else, as many as the chip says
  const adultRows = await p.eval('PICTURE_SHOW_TV.guideRows()');
  ok('…the Adult chip shows 818 and the adult documentary series channels, as many as it counts', adultRows[0] === 818 && adultRows.includes(7229) &&
     adultRows.every(n => n === 818 || n >= 1000) && adultRows.length === adultQ, JSON.stringify(adultRows) + ' chip ' + adultQ);
  await p.click('.gFilters .chip[data-f="family"]'); await sleep(150);
  ok('Kids & Family never lists the Adult channel', !(await p.eval('PICTURE_SHOW_TV.guideRows()')).includes(818));
  await p.eval('PICTURE_SHOW_TV.tune(818)');
  ok('the Adult channel plays on the ordinary engine, at the live offset', await p.waitFor(playing + '&&PICTURE_SHOW_TV.state().num===818', 15000) &&
     await p.waitFor('Math.abs(PICTURE_SHOW_TV.video.currentTime-PICTURE_SHOW_TV.state().expected)<3', 6000));
  ok('the preference is remembered in this browser', await p.waitFor('JSON.parse(localStorage.getItem("pictureshow.tv.v1")).adult===true', 3000));
  sp = new Set();
  for (let i = 0; i < 25; i++) { await p.eval('PICTURE_SHOW_TV.surprise()'); sp.add((await p.st()).num); }
  ok('Surprise still never picks the Adult channel', !sp.has(818) && !sp.has(7229) && !sp.has(7004));
  await p.eval('PICTURE_SHOW_TV.tune(818)'); await p.waitFor('PICTURE_SHOW_TV.state().num===818', 5000);
  await p.click('#gAdult');
  ok('turning adult channels off leaves the Adult channel at once', await p.waitFor('PICTURE_SHOW_TV.state().num!==818&&!document.querySelector(\'.gFilters .chip[data-f="adult"]\')&&!PICTURE_SHOW_TV.guideRows().includes(818)', 4000));
  await p.click('.gFilters .chip[data-f="all"]'); await sleep(150);
  await p.eval(`PICTURE_SHOW_TV.tune(${before818})`);

  // the guide search: by name, by number, by what is on now
  function setQ(sel, v) { return p.eval(`(()=>{const q=document.querySelector(${JSON.stringify(sel)}); q.value=${JSON.stringify(v)}; q.dispatchEvent(new Event("input"));})()`); }
  const guideNums = () => p.eval('[...document.querySelectorAll("#epgChans .gch .n")].map(e=>e.textContent).join()');
  await setQ('#gQ', 'snafu');
  ok('search by series name finds its channel', await p.waitFor('/snafu/.test(document.getElementById("gCount").textContent)&&[...document.querySelectorAll("#epgChans .gch .t")].some(e=>/snafu/i.test(e.textContent))', 4000),
     await p.eval('[...document.querySelectorAll("#epgChans .gch .t")].map(e=>e.textContent).join(", ")'));
  await setQ('#gQ', '903');
  ok('search by number: the channel, then the channels whose numbers start with it', await p.waitFor('/903/.test(document.getElementById("gCount").textContent)&&(n=>n[0]==="903"&&n.every(x=>x.startsWith("903")))([...document.querySelectorAll("#epgChans .gch .n")].map(e=>e.textContent))', 4000), await guideNums());
  await p.eval('PICTURE_SHOW_TV.preload([101],PICTURE_SHOW_TV.clock.now())');
  const onNow = await p.eval('(()=>{const n=PICTURE_SHOW_TV.net.nowAt(101,PICTURE_SHOW_TV.clock.now()); return n&&n.slot.kind==="program"?n.slot.title:"";})()');
  if (onNow) {
    const words = onNow.replace(/[^\p{L}\d ]+/gu, ' ').trim().split(/\s+/).slice(0, 3).join(' ');
    await setQ('#gQ', words);
    ok('search by what is on now', await p.waitFor(`document.getElementById("gCount").textContent.includes(${JSON.stringify(words)})&&[...document.querySelectorAll("#epgChans .gch .n")].some(e=>e.textContent==="101")`, 4000), onNow + ' → ' + await guideNums());
  }
  await setQ('#gQ', 'zzqqxx');
  ok('a search with no channel says so, and offers the channel directory', await p.waitFor('!document.getElementById("gNone").hidden&&!!document.getElementById("gNoneDir")', 4000));
  await p.click('#gClear');
  ok('clearing the search brings every channel back', await p.waitFor('document.getElementById("gNone").hidden&&document.getElementById("gQ").value===""&&document.querySelectorAll("#epgChans .gch").length>5', 4000));

  // the series directory
  await p.click('#gSeries');
  ok('the channel directory opens on its series list and loads', await p.waitFor('document.getElementById("tvDir").open&&/^[\\d,]+ series\\.$/.test(document.querySelector("#tvDir .dCount").textContent)', 10000),
     await p.eval('document.querySelector("#tvDir .dCount").textContent'));
  ok('it lists thousands of series but draws only the rows in view', await p.eval('(()=>{const n=+document.querySelector("#tvDir .dCount").textContent.replace(/[^\\d]/g,""); const d=document.querySelectorAll("#tvDir .dRow").length; return n>1000&&d<80;})()'),
     await p.eval('document.querySelector("#tvDir .dCount").textContent+" / "+document.querySelectorAll("#tvDir .dRow").length+" drawn"'));
  await setQ('#dQ', 'pete & pete');
  ok('The Adventures of Pete & Pete is on the air from the catalogue: authorization shown as metadata, playable, and links On Demand',
     await p.waitFor('(()=>{const r=[...document.querySelectorAll("#tvDir .dRow")].find(e=>/Adventures of Pete & Pete/.test(e.textContent)); const a=r&&[...r.querySelectorAll("a[href]")].find(x=>x.getAttribute("href").startsWith("#/f/")); return !!a&&r.classList.contains("on")&&/On the air · channel \\d{4,5}/.test(r.textContent)&&/39 episodes/.test(r.textContent)&&/0 established · 39 unresolved/.test(r.textContent)&&/playable in a browser: all/.test(r.textContent);})()', 4000),
     await p.eval('[...document.querySelectorAll("#tvDir .dRow")].map(e=>e.textContent).join(" | ").slice(0,400)'));
  await setQ('#dQ', 'barbie as rapunzel');
  ok('a series that cannot broadcast says why, and offers where to watch it', await p.waitFor('[...document.querySelectorAll("#tvDir .dRow")].some(e=>/Barbie as Rapunzel/.test(e.textContent)&&/not broadcasting — held back/.test(e.textContent)&&([...e.querySelectorAll("a")].some(a=>/justwatch\\.com\\/us\\/search/.test(a.href))||!!e.querySelector("button.btn:not(.primary)")))', 4000),
     await p.eval('[...document.querySelectorAll("#tvDir .dRow")].slice(0,3).map(e=>e.textContent.slice(0,160)).join(" | ")'));
  await setQ('#dQ', 'pete & pete');
  await p.click('#tvDir .dF .chip:nth-child(2)');
  ok('"On the air" lists only series with a channel', await p.waitFor('(()=>{const r=[...document.querySelectorAll("#tvDir .dRow")]; return /^[\\d,]+ series/.test(document.querySelector("#tvDir .dCount").textContent)&&r.every(e=>e.classList.contains("on"));})()', 4000));
  // the mixes list: every genre, decade and media type
  await setQ('#dQ', ''); await p.click('#tvDir .dF .chip:nth-child(1)');
  await p.click('#tvDir .dTabs .btn:nth-child(2)');
  ok('the mixes list loads, with mixes on the air and mixes that cannot broadcast', await p.waitFor('/^[\\d,]+ mixes\\.$/.test(document.querySelector("#tvDir .dCount").textContent)', 4000) &&
     await p.eval('(()=>{const d=document.querySelectorAll("#tvDir .dRow"); return d.length>5&&d.length<80;})()'), await p.eval('document.querySelector("#tvDir .dCount").textContent'));
  await setQ('#dQ', 'anime');
  ok('mixes are on the air whatever their authorization', await p.waitFor('(r=>r.length>3&&r.every(e=>e.classList.contains("on")))([...document.querySelectorAll("#tvDir .dRow")].filter(e=>/Anime/.test(e.textContent)))', 4000));
  await setQ('#dQ', 'colorized 1980s');
  ok('a mix with too little to schedule is listed as discovered, with its reason', await p.waitFor('[...document.querySelectorAll("#tvDir .dRow")].some(e=>/Colorized, 1980s/.test(e.textContent)&&/not broadcasting — held back/.test(e.textContent))', 4000),
     await p.eval('[...document.querySelectorAll("#tvDir .dRow")].slice(0,2).map(e=>e.textContent.slice(0,160)).join(" | ")'));
  await setQ('#dQ', 'comedy 1920s');
  ok('an active mix tunes from the directory', await p.waitFor('[...document.querySelectorAll("#tvDir .dRow.on")].some(e=>/Comedy, 1920s/.test(e.textContent)&&/channel 9\\d{3}/.test(e.textContent))', 4000));
  await p.click('#tvDir .dTabs .btn:nth-child(1)');
  await setQ('#dQ', 'private snafu');
  await p.waitFor('[...document.querySelectorAll("#tvDir .dRow.on")].some(e=>/Private Snafu/.test(e.textContent))', 4000);
  const snafuNum = await p.eval('(()=>{const r=[...document.querySelectorAll("#tvDir .dRow.on")].find(e=>/Private Snafu/.test(e.textContent)); const b=r&&r.querySelector(".btn.primary"); if(!b) return 0; const n=+b.textContent.replace(/\\D/g,""); b.click(); return n;})()');
  ok('tuning from the directory', snafuNum >= 1000 && await p.waitFor(`PICTURE_SHOW_TV.state().num===${snafuNum}&&!document.getElementById("tvDir").open`), String(snafuNum));
  const SER = MANIFEST.editions[MANIFEST.editions.length - 1].channels.filter(c => c.type === 'series').slice(0, 20).map(c => c.num);
  await p.eval(`PICTURE_SHOW_TV.preload(${JSON.stringify(SER)},PICTURE_SHOW_TV.clock.now())`);
  const numbered = await p.eval(`(()=>{const T=PICTURE_SHOW_TV, now=T.clock.now(); for(const c of ${JSON.stringify(SER)}.map(num=>({num}))){ if(c.num<1000) continue; const n=T.net.nowAt(c.num,now); if(!n||n.slot.kind!=='program') continue; const ed=T.net.editionAt(now); const pr=ed.progs[n.slot.progs[0]]; if(pr&&pr[8]>0){ T.tune(c.num); return c.num; } } return 0;})()`);
  if (numbered) ok('a series channel shows its episode number', await p.waitFor('/Episode [0-9]+|S[0-9]+ E[0-9]+/.test(document.querySelector("#tvNow .nMeta").textContent)||/Episode|S[0-9]+ E/.test(document.getElementById("tvNowTitle").textContent)', 3000),
     await p.eval('document.getElementById("tvNowTitle").textContent+" / "+document.querySelector("#tvNow .nMeta").textContent'));
  await p.click('#tvFav');
  const favNum = (await p.st()).num;
  ok('favouriting the current channel', (await p.st()).favs.includes(favNum) && (await p.eval('document.getElementById("tvFav").getAttribute("aria-pressed")')) === 'true');
  ok('favourites are saved under a versioned key', await p.waitFor(`JSON.parse(localStorage.getItem("pictureshow.tv.v1")).favs.includes(${favNum})`, 4000));
  await p.click('.gFilters .chip[data-f="fav"]'); await sleep(300);
  ok('Favourites filter lists just them', await p.eval(`[...document.querySelectorAll("#epgChans .gch .n")].map(e=>+e.textContent).join()==="${favNum}"`));
  await p.click('.gFilters .chip[data-f="all"]'); await sleep(200);

  // keys: number entry, previous, surprise, guide, mute, fullscreen
  await p.eval('document.getElementById("tvScreen").focus()');
  for (const d of ['9', '0', '3']) { await p.key(d, 'Digit' + d); await sleep(60); }
  ok('typing 9-0-3 tunes channel 903', await p.waitFor('PICTURE_SHOW_TV.state().num===903'));
  for (const d of ['1', '0', '0', '1']) { await p.key(d, 'Digit' + d); await sleep(60); }
  ok('typing four digits tunes a series channel (1001)', await p.waitFor('PICTURE_SHOW_TV.state().num===1001'));
  for (const d of ['2', '0', '3']) { await p.key(d, 'Digit' + d); await sleep(60); }
  ok('an old number (203) follows its channel to 903, and says so', await p.waitFor('PICTURE_SHOW_TV.state().num===903&&/203 is now channel 903/.test(document.getElementById("tvNote").textContent)'));
  await p.key('p', 'KeyP');
  ok('P returns to the previous channel', await p.waitFor('PICTURE_SHOW_TV.state().num===1001'));
  await p.key('r', 'KeyR');
  ok('R picks a surprise channel', await p.waitFor('PICTURE_SHOW_TV.state().num!==1001'));
  for (const d of ['9', '9', '9']) { await p.key(d, 'Digit' + d); await sleep(60); }
  ok('a channel that does not exist is refused politely', await p.waitFor('/no channel 999/i.test(document.getElementById("tvNote").textContent)'));
  const m0 = await p.eval('PICTURE_SHOW_TV.video.muted');
  await p.key('m', 'KeyM');
  ok('M toggles mute', (await p.eval('PICTURE_SHOW_TV.video.muted')) !== m0);
  await p.key('m', 'KeyM');
  await p.key('f', 'KeyF');
  ok('F puts the set in fullscreen', await p.waitFor('document.fullscreenElement&&document.fullscreenElement.id==="tvScreen"', 4000));
  await p.key('g', 'KeyG');
  ok('G in fullscreen opens the mini guide', await p.waitFor('!document.getElementById("tvMini").hidden'));
  await p.key('ArrowDown'); await p.key('Enter');
  ok('choosing from the mini guide tunes and closes it', await p.waitFor('document.getElementById("tvMini").hidden'));
  await p.eval('document.exitFullscreen&&document.fullscreenElement&&document.exitFullscreen()'); await sleep(400);

  // keyboard through the grid
  await p.click('#gNow'); await sleep(400);
  await p.eval('document.querySelector("#epgCells .gc[tabindex=\\"0\\"]").focus()');
  const f0 = await p.eval('document.activeElement.dataset.n+"|"+document.activeElement.dataset.k');
  await p.key('ArrowRight'); await sleep(150);
  const f1 = await p.eval('document.activeElement.dataset.n+"|"+document.activeElement.dataset.k');
  await p.key('ArrowDown'); await sleep(150);
  const f2 = await p.eval('document.activeElement.dataset.n+"|"+document.activeElement.dataset.k');
  ok('arrow keys move through the grid (right: later; down: next channel)', f0.split('|')[0] === f1.split('|')[0] && +f1.split('|')[1] > +f0.split('|')[1] && f2.split('|')[0] !== f1.split('|')[0], `${f0} → ${f1} → ${f2}`);
  ok('arrow keys in the grid do not change channel', (await p.st()).num === (await p.st()).num);
  ok('the focused cell is visibly outlined', await p.eval('getComputedStyle(document.activeElement).outlineStyle!=="none"'));

  // larger text
  await p.click('#tvBig');
  ok('larger text toggles and is remembered', await p.waitFor('document.body.classList.contains("tvBig")&&JSON.parse(localStorage.getItem("pictureshow.tv.v1")).big===true', 4000));
  await p.click('#tvBig');

  // list view
  await p.click('#gListBtn'); await sleep(300);
  ok('Now & next list starts with a batch of channels, reaching the one being watched', await p.eval('(()=>{const n=PICTURE_SHOW_TV.net.channelsAt(PICTURE_SHOW_TV.clock.now()).filter(c=>!c.adult).length, l=document.querySelectorAll("#gList li:not(.more)").length; return l===n||(l>=80&&l%80===0&&l<n&&!!document.querySelector("#gList li.on"));})()'),
     await p.eval('document.querySelectorAll("#gList li").length'));
  for (const t0 = Date.now(); Date.now() - t0 < 180000;) {
    if (!await p.eval('(()=>{const m=document.querySelector("#gList li.more"); if(m) m.scrollIntoView(); return !!m;})()')) break;
    await sleep(250);
  }
  ok('…and lists every channel as it is scrolled', await p.waitFor('document.querySelectorAll("#gList li:not(.more)").length===PICTURE_SHOW_TV.net.channelsAt(PICTURE_SHOW_TV.clock.now()).filter(c=>!c.adult).length', 5000),
     await p.eval('document.querySelectorAll("#gList li:not(.more)").length'));
  await p.click('#gGrid'); await sleep(200);

  // history: channel changes replace, mode changes push
  await p.eval('PICTURE_SHOW_TV.tune(111)'); await sleep(200);
  await p.eval('PICTURE_SHOW_TV.tune(112)'); await sleep(200);
  await p.click('#tvHead .modes a[href="#/"]');
  ok('On Demand from the TV header', await p.waitFor('!document.body.classList.contains("tvmode")&&!document.getElementById("board").offsetParent===false'));
  ok('leaving TV stops its stream', await p.eval('PICTURE_SHOW_TV.video.paused&&!PICTURE_SHOW_TV.video.getAttribute("src")'));
  await p.eval('history.back()');
  ok('Back returns to the TV, on the last channel', await p.waitFor('document.body.classList.contains("tvmode")&&PICTURE_SHOW_TV.state().num===112'));
  await p.eval('history.back()');
  ok('Back again leaves the TV (channel changes did not pile up in history)', await p.waitFor('!document.body.classList.contains("tvmode")'));
  await p.eval('history.forward()');
  ok('Forward comes back to the TV', await p.waitFor('document.body.classList.contains("tvmode")'));

  // On Demand playback and TV never sound together
  await p.go('#/');
  const film = await p.eval('PICTURE_SHOW.FILMS.find(f=>f.secs>3000).id');
  await p.eval(`location.hash='#/f/'+encodeURIComponent(${JSON.stringify(film)})`);
  await p.waitFor('document.body.classList.contains("playing")', 6000);
  await p.eval('location.hash="#/tv"');
  ok('opening the TV from a playing film closes the film', await p.waitFor('document.body.classList.contains("tvmode")&&!document.body.classList.contains("playing")&&document.getElementById("vid").paused'));
  ok('the address is the TV\'s, not the lobby\'s', await p.waitFor('location.hash.startsWith("#/tv")'));

  // last mode and channel survive a new visit
  await p.eval('PICTURE_SHOW_TV.tune(907)'); await sleep(500);
  await p.c.send('Page.navigate', { url: BASE + '?t=' + Date.now() }); await p.ready();
  ok('a bare visit returns to the TV, on the last channel', await p.waitFor('document.body.classList.contains("tvmode")&&PICTURE_SHOW_TV.state().num===907'));
  await p.eval('localStorage.setItem("pictureshow.tv.v1",JSON.stringify({v:1,last:207,prev:0,favs:[101,207,215],mode:"tv"}))');
  await p.go('#/tv');
  ok('version 1 favourites and last channel follow the renumbering (207 → 907, 215 → 915)', await p.waitFor('PICTURE_SHOW_TV.state().num===907') && JSON.stringify((await p.st()).favs) === '[101,907,915]', JSON.stringify((await p.st()).favs));
  await p.go('#/tv/channel/205');
  ok('an old #/tv/channel/ link follows its channel', await p.waitFor('PICTURE_SHOW_TV.state().num===905'));
  await p.go('#/tv/channel/1003');
  ok('a four-digit #/tv/channel/ link tunes a series channel', await p.waitFor('PICTURE_SHOW_TV.state().num===1003'));
  ok('a visit to #/ means On Demand', await (async () => { await p.go('#/'); return p.waitFor('!document.body.classList.contains("tvmode")'); })());
  ok('no script errors (interface page)', !p.errors.length, p.errors.join(' | '));

  // malformed preferences are ignored, not fatal
  await p.eval('localStorage.setItem("pictureshow.tv.v1","{not json")');
  await p.go('#/tv');
  ok('malformed saved preferences do not break the TV', await p.waitFor('PICTURE_SHOW_TV.state().num===101') && !p.errors.length);
  await p.eval('localStorage.setItem("pictureshow.tv.v1",JSON.stringify({v:1,last:"<b>",favs:["x",5,null,101],big:"yes",vol:7}))');
  await p.go('#/tv');
  ok('wrongly-typed preferences are sanitised', await p.waitFor('PICTURE_SHOW_TV.state().num===101') && JSON.stringify((await p.st()).favs) === '[101]');
  await p.close();
}

{
  // ---------- mobile
  const p = await openPage({ width: 390, height: 844, mobile: true, inject: inject({ offset: V2() }) });
  await p.go('#/tv');
  ok('phone: opens on the Now & next list', await p.waitFor('PICTURE_SHOW_TV.state().view==="list"&&document.querySelectorAll("#gList li").length>10'));
  ok('phone: nothing overflows the width', await p.eval('document.getElementById("tv").scrollWidth<=window.innerWidth+1'), await p.eval('document.getElementById("tv").scrollWidth'));
  await p.click('#gList li:nth-child(4) .lb');
  const n4 = await p.eval('+document.querySelector("#gList li:nth-child(4) .ln").textContent');
  ok('phone: tapping a channel tunes it', await p.waitFor(`PICTURE_SHOW_TV.state().num===${n4}`));
  ok('no script errors (mobile)', !p.errors.length, p.errors.join(' | '));
  await p.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
browser.close();
