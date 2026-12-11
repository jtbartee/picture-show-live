// Real-media sampling for the TV Guide: the only TV test that touches the
// Internet Archive. tools/tvtest.mjs proves the player logic against a local
// fixture; this checks that real scheduled prints behave the way that logic
// assumes — that they exist, answer byte-range requests, seek, and run as long
// as the manifest says.
//
// It picks real slots from the coming two days of the schedule, a few of each
// kind (dedicated series-channel episode, feature, short, series episode, multi-part, serial chapter, alternate
// encodings, sparse metadata, catalogue-derived print), then for each:
//   1. probes every encoding with a two-byte Range request (status, size);
//   2. opens the built page in its own browser context with the clock set to a
//      moment well into the programme, tunes the channel, and waits for the
//      picture to be playing within 8 s of the live offset;
//   3. for one programme with alternates, breaks the first encoding on purpose
//      and checks the next one takes over at the live offset.
// Results go to stdout and docs/MEDIA-SAMPLE.md. Network-dependent: a failure
// here is a fact about the Archive today as much as about the code.
//
//   node tools/tv/serve.mjs 8734 &   (serves the built index.html)
//   Chrome --headless=new --remote-debugging-port=9333 --autoplay-policy=no-user-gesture-required --mute-audio &
//   node tools/tvmedia.mjs [--per=2]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { sleep } from './cdp.mjs';
import { attachChannel } from '../tests/tv/store.mjs';

const require = createRequire(import.meta.url);
const TVEngine = require('../src/js/tv/engine.js');
const manifest = JSON.parse(fs.readFileSync(new URL('../data/tv-manifest.json', import.meta.url)));
const net = TVEngine.create(manifest);
const PER = +(process.argv.find(a => a.startsWith('--per=')) || '--per=2').slice(6);
const BASE = 'http://localhost:8734/index.html';
const AID = 'https://archive.org/download/';
const enc = s => s.split('/').map(encodeURIComponent).join('/');

// ------------------------------------------------------------ choose a sample
// sample the newest edition: from its start if that is still to come
const newest = net.editions[net.editions.length - 1].from;
const now = Date.now(), start = Math.max(now, newest) + 30 * 60e3, end = start + 2 * 864e5;
const want = ['series', 'feature', 'short', 'episode', 'multipart', 'serial', 'alternates', 'sparse', 'catalogue'];
const picked = Object.fromEntries(want.map(k => [k, []]));
const seen = new Set();
// a catalogue edition has thousands of channels, loaded from tv/<edition>/ as the
// page loads them: sample the configured channels and an even spread of the rest
const all = net.channelsAt(start);
for (const ch of all.filter((c, i) => c.num < 1000 || i % 97 === 0)) {
  for (const slot of attachChannel(net, ch.num, start, end)) {
    for (const it of slot.items) {
      if (it.card || it.end - it.start < 6 * 60e3) continue;
      // a programme carried across an edition change belongs to the previous edition's store,
      // which attachChannel does not load: sample only programmes of the edition being tested
      const pr = net.prog(slot.start, it.p);
      if (!pr) continue;
      const id = pr[0];
      if (seen.has(id)) continue;
      const kinds = [];
      if (ch.num >= 1000 && ch.type === 'series') kinds.push('series');
      if (it.part >= 0) kinds.push('multipart');
      if (pr[1] >= 3600 && !(pr[7])) kinds.push('feature');
      if (pr[1] < 15 * 60) kinds.push('short');
      if (pr[8]) kinds.push('episode');
      if (/\bChapter\b/i.test(pr[2])) kinds.push('serial');
      if (pr[6] && pr[6].length) kinds.push('alternates');
      if (!pr[3]) kinds.push('sparse');
      if (!pr[5] && !pr[7]) kinds.push('catalogue');
      const k = kinds.find(k => picked[k].length < PER);
      if (!k) continue;
      seen.add(id);
      let files, secs;
      if (it.part >= 0) { const pt = pr[7][it.part]; files = [pt[0], ...(pt[1] || [])]; secs = pt[2]; }
      else if (pr[5]) { files = [pr[5], ...(pr[6] || [])]; secs = pr[1]; }
      else { files = null; secs = pr[1]; }      // resolved by the page from the catalogue
      picked[k].push({ kind: k, also: kinds.filter(x => x !== k), ch: ch.num, id, title: pr[2] + (pr[9] && pr[9] !== pr[2] ? ' — ' + pr[9] : ''), year: pr[3], part: it.part,
        files, secs, itemStart: it.start, itemEnd: it.end });
    }
  }
}
const sample = want.flatMap(k => picked[k]);

// ------------------------------------------------------------ HTTP probes
async function probe(id, file) {
  const url = AID + encodeURIComponent(id) + '/' + enc(file);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers: { Range: 'bytes=0-1' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
    const cr = r.headers.get('content-range') || '';
    await r.arrayBuffer().catch(() => {});
    return { file, status: r.status, ranged: r.status === 206, size: +(cr.split('/')[1] || 0), type: r.headers.get('content-type') || '', ms: Date.now() - t0 };
  } catch (e) { return { file, status: 0, error: String(e.message || e), ms: Date.now() - t0 }; }
}

// ------------------------------------------------------------ CDP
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

async function watch(s, at, breakFirst) {
  const { browserContextId } = await browser.send('Target.createBrowserContext');
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const c = await ws(`ws://localhost:9333/devtools/page/${targetId}`);
  const errors = [];
  c.on(m => { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
  await c.send('Runtime.enable'); await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const media = breakFirst ? `,media:function(id,x,i){return i===0?'${AID}'+encodeURIComponent(id)+'/__no_such_print__.mp4':null}` : '';
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__PS_TV_TEST__={offset:${at - Date.now()}${media}};` });
  const ev = async expr => { const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; };
  await c.send('Page.navigate', { url: BASE + '?t=' + Date.now() + '#/tv/channel/' + s.ch });
  const t0 = Date.now(); let st = null, ok = false, firstPlay = 0;
  while (Date.now() - t0 < 75000) {
    await sleep(500);
    try {
      st = await ev(`(()=>{const T=window.PICTURE_SHOW_TV; if(!T) return null; const s=T.state(), v=T.video;
        return {state:s.state, num:s.num, id:s.slot&&s.item&&s.item.p!=null?T.net.prog(s.slot.start,s.item.p)[0]:'', si:s.si, n:s.srcs.length,
          src:s.src, ct:v.currentTime, exp:s.expected, dur:v.duration, rs:v.readyState, paused:v.paused, err:v.error&&v.error.code}})()`);
    } catch (e) { continue; }
    if (!st) continue;
    if (st.state === 'playing' && !st.paused && st.rs >= 2 && Math.abs(st.ct - st.exp) < 8) {
      if (!firstPlay) firstPlay = Date.now() - t0;
      // still advancing a second later?
      await sleep(1500);
      const ct2 = await ev('PICTURE_SHOW_TV.video.currentTime');
      if (ct2 > st.ct + 0.5) { ok = true; break; }
    }
  }
  c.close(); await browser.send('Target.closeTarget', { targetId }); await browser.send('Target.disposeBrowserContext', { browserContextId });
  return { ok, ms: firstPlay, st, errors };
}

// ------------------------------------------------------------ run
const results = [];
console.log(`Real-media sample: ${sample.length} programmes (${want.map(k => k + ' ' + picked[k].length).join(', ')})\n`);
for (const s of sample) {
  const probes = s.files ? [] : null;
  if (s.files) for (const f of s.files.slice(0, 3)) probes.push(await probe(s.id, f));
  const dur = s.itemEnd - s.itemStart;
  const at = s.itemStart + Math.min(dur * 0.45, dur - 3 * 60e3);
  const w = await watch(s, at, false);
  const r = { ...s, probes, watch: w };
  const durSecs = w.st && isFinite(w.st.dur) ? w.st.dur : null;
  r.runtime = durSecs ? Math.round(durSecs - s.secs) : null;     // + longer than scheduled, − shorter
  results.push(r);
  const pr = probes ? probes.map(p => p.status + (p.ranged ? 'r' : '') + (p.size ? ' ' + (p.size / 1e6).toFixed(0) + 'MB' : '')).join(', ') : 'from catalogue';
  console.log(`  ${w.ok ? 'PASS' : 'FAIL'}  ${s.kind.padEnd(10)} ch ${s.ch}  ${s.title}${s.year ? ' (' + s.year + ')' : ''}${s.part >= 0 ? ' part ' + (s.part + 1) : ''}`);
  console.log(`        encodings: ${pr} · ${w.ok ? 'live within ' + Math.abs(w.st.ct - w.st.exp).toFixed(1) + ' s after ' + (w.ms / 1000).toFixed(1) + ' s, encoding ' + (w.st.si + 1) + '/' + w.st.n : 'state ' + (w.st && w.st.state) + ', readyState ' + (w.st && w.st.rs) + (w.st && w.st.err ? ', media error ' + w.st.err : '')}${r.runtime != null ? ' · print ' + (r.runtime >= 0 ? '+' : '') + r.runtime + ' s vs schedule' : ''}${w.errors.length ? ' · script errors: ' + w.errors.length : ''}`);
}

// fallback on real media: break the first encoding of a programme that has others
let fb = null;
const alt = sample.find(s => s.files && s.files.length > 1 && results.find(r => r.id === s.id && r.watch.ok));
if (alt) {
  const dur = alt.itemEnd - alt.itemStart;
  const w = await watch(alt, alt.itemStart + Math.min(dur * 0.45, dur - 3 * 60e3), true);
  fb = { id: alt.id, title: alt.title, ch: alt.ch, ok: w.ok && w.st.si >= 1, si: w.st && w.st.si, off: w.st ? Math.abs(w.st.ct - w.st.exp) : null, ms: w.ms };
  console.log(`\n  ${fb.ok ? 'PASS' : 'FAIL'}  encoding fallback on real media: ${alt.title} — first encoding refused, ${fb.ok ? 'encoding ' + (fb.si + 1) + ' took over within ' + fb.off.toFixed(1) + ' s of live' : 'no takeover'}`);
} else console.log('\n  SKIP  encoding fallback on real media: no playing sample had alternates');

const pass = results.filter(r => r.watch.ok).length;
console.log(`\n${pass} of ${results.length} real programmes played at the live offset${fb ? '; fallback ' + (fb.ok ? 'passed' : 'failed') : ''}.`);

// ------------------------------------------------------------ report
const when = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const md = [`# Real-media sample`, '',
  `Generated by \`node tools/tvmedia.mjs\` on ${when}. Each row is a real programme from the coming two days of the schedule, played from the Internet Archive in headless Chrome with the clock set to a moment well into the programme. **This depends on the Archive's state on the day**; the fixture-based tests in \`tools/tvtest.mjs\` are the ones that gate a release.`, '',
  `**${pass} of ${results.length}** played at the live offset.` + (fb ? ` Encoding fallback on real media: **${fb.ok ? 'passed' : 'failed'}** (${fb.title}).` : ''), '',
  '| Kind | Ch | Programme | Encodings (HTTP, range, size) | Result | Print vs schedule |', '|---|---|---|---|---|---|',
  ...results.map(r => `| ${r.kind}${r.also.length ? ' (+' + r.also.join(', ') + ')' : ''} | ${r.ch} | ${r.title.replace(/\|/g, '/')}${r.year ? ' (' + r.year + ')' : ''}${r.part >= 0 ? ', part ' + (r.part + 1) : ''} | ${r.probes ? r.probes.map(p => p.status + (p.ranged ? ' ranged' : '') + (p.size ? ' ' + (p.size / 1e6).toFixed(0) + ' MB' : '')).join('; ') : 'catalogue print'} | ${r.watch.ok ? 'live ±' + Math.abs(r.watch.st.ct - r.watch.st.exp).toFixed(1) + ' s in ' + (r.watch.ms / 1000).toFixed(1) + ' s (encoding ' + (r.watch.st.si + 1) + ')' : '**did not play** (' + (r.watch.st && r.watch.st.state) + ')'} | ${r.runtime == null ? '—' : (r.runtime >= 0 ? '+' : '') + r.runtime + ' s'} |`), ''];
fs.writeFileSync(new URL('../docs/MEDIA-SAMPLE.md', import.meta.url), md.join('\n'));
browser.close();
