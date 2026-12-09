// The TV Guide in a browser with 100, 500, 1,000 and 5,000 channels.
//
// The line-ups are SYNTHETIC (tools/tv/synthetic.mjs): the page's real manifest
// is swapped, in memory, for one with that many channels before the page reads
// it. Nothing synthetic is ever built into index.html. Media is never loaded
// (the player is pointed at nothing): this measures the guide, not streaming.
//
//   node tools/tv/serve.mjs 8734 &
//   "$CHROME" --headless=new --remote-debugging-port=9333 &
//   node tools/tvscale.mjs
import fs from 'node:fs';
import { sleep } from './cdp.mjs';

const BASE = 'http://localhost:8734/index.html';
const SYN = fs.readFileSync(new URL('./tv/synthetic.mjs', import.meta.url), 'utf8').replace(/^export /m, '');
let failed = 0, passed = 0;
function ok(label, cond, extra = '') {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + label + (extra !== '' ? ' — ' + extra : ''));
  cond ? passed++ : (failed++, process.exitCode = 1);
}
async function ws(url) {
  const s = new WebSocket(url);
  await new Promise((res, rej) => { s.onopen = res; s.onerror = rej; });
  let id = 0; const pending = new Map(), listeners = [];
  s.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    else if (m.method) listeners.forEach(fn => fn(m));
  };
  return { send: (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); s.send(JSON.stringify({ id: n, method, params })); }),
    on: fn => listeners.push(fn), close: () => s.close() };
}
const browser = await ws((await (await fetch('http://localhost:9333/json/version')).json()).webSocketDebuggerUrl);

console.log('Picture Show TV — guide at scale (synthetic line-ups)\n');
const rows = [];
for (const n of [100, 500, 1000, 5000]) {
  const { browserContextId } = await browser.send('Target.createBrowserContext');
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const c = await ws(`ws://localhost:9333/devtools/page/${targetId}`);
  const errors = [];
  c.on(m => { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
  await c.send('Runtime.enable'); await c.send('Page.enable'); await c.send('Page.bringToFront');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  // swap the manifest as the page assigns it, and play nothing
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `${SYN}
    window.__PS_TV_TEST__={offset:0,media:function(){ return 'about:blank#'; }};
    (function(){ var real; Object.defineProperty(window,'PICTURE_SHOW_TV_DATA',{configurable:true,
      set:function(v){ real=v; }, get:function(){ return real&&(real.__syn||(real.__syn=synthesize(real,${n}))); }}); })();` });
  const ev = async e => { const r = await c.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const waitFor = async (e, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await ev(e)) return true; } catch (x) {} await sleep(100); } return false; };
  await c.send('Page.navigate', { url: BASE + '?t=' + Date.now() + '#/tv' });
  await waitFor('!!(window.PICTURE_SHOW_TV&&document.querySelector("#epgChans .gch"))', 30000);
  const r = { n };
  r.chans = await ev('PICTURE_SHOW_TV.net.channelsAt(PICTURE_SHOW_TV.clock.now()).length');
  ok(`${n}: the page runs the synthetic line-up`, r.chans === n, String(r.chans));
  r.gridRows = await ev('document.querySelectorAll("#epgChans .gch").length');
  r.gridCells = await ev('document.querySelectorAll("#epgCells .gc").length');
  ok(`${n}: the grid draws only rows near the view`, r.gridRows <= 30, `${r.gridRows} rows, ${r.gridCells} cells`);
  // scroll to the far end of the grid and time the redraw
  r.scrollMs = await ev(`(()=>{const e=document.getElementById('epg'); const t=performance.now(); e.scrollTop=e.scrollHeight; e.dispatchEvent(new Event('scroll')); return new Promise(res=>requestAnimationFrame(()=>requestAnimationFrame(()=>res(Math.round(performance.now()-t)))));})()`);
  r.lastShown = await ev('Math.max(...[...document.querySelectorAll("#epgChans .gch .n")].map(e=>+e.textContent))');
  ok(`${n}: scrolling to the last channel draws it`, r.lastShown === await ev('Math.max(...PICTURE_SHOW_TV.net.channelsAt(PICTURE_SHOW_TV.clock.now()).map(c=>c.num))'), `${r.lastShown}, ${r.scrollMs} ms`);
  // search: a name, then what is on (after the idle warm-up)
  await sleep(2500);
  r.searchMs = await ev(`(()=>{const q=document.getElementById('gQ'); const t=performance.now(); q.value='synthetic 2'; q.dispatchEvent(new Event('input'));
    return new Promise(res=>{ const k=setInterval(()=>{ if(/match/.test(document.getElementById('gCount').textContent)){ clearInterval(k); res(Math.round(performance.now()-t-140)); } },10); });})()`);
  ok(`${n}: search answers quickly`, r.searchMs < 600, r.searchMs + ' ms after the keystroke pause');
  await ev(`(()=>{const q=document.getElementById('gQ'); q.value=''; q.dispatchEvent(new Event('input'));})()`); await sleep(400);
  // the Now & next list draws a batch, not every channel
  await ev('document.getElementById("gListBtn").click()'); await sleep(500);
  r.listItems = await ev('document.querySelectorAll("#gList li").length');
  ok(`${n}: Now & next draws a batch`, r.listItems <= 81 || r.listItems === n, String(r.listItems));
  await ev('document.getElementById("gGrid").click()'); await sleep(300);
  r.dom = await ev('document.getElementById("tv").getElementsByTagName("*").length');
  r.heapMB = Math.round((await ev('performance.memory?performance.memory.usedJSHeapSize:0')) / 1e6);
  ok(`${n}: no script errors`, !errors.length, errors.join(' | '));
  rows.push(r);
  await browser.send('Target.closeTarget', { targetId }); await browser.send('Target.disposeBrowserContext', { browserContextId });
}
console.log('\n| Channels | Grid rows drawn | Grid cells drawn | Scroll to last (ms) | Search (ms) | Now & next items | TV DOM elements | JS heap (MB) |');
console.log('|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const r of rows) console.log(`| ${r.n} | ${r.gridRows} | ${r.gridCells} | ${r.scrollMs} | ${r.searchMs} | ${r.listItems} | ${r.dom} | ${r.heapMB} |`);
console.log(`\n${passed} passed, ${failed} failed`);
browser.close();
process.exit();
