#!/usr/bin/env node
// Fetches the authorized source integrations listed in tools/tv/sources.json
// into data/tv-sources.jsonl, one item per line, in the same shape as the
// catalogue's data/cands.jsonl (so tools/tv/eligible.py groups their files the
// same way) plus the source's id and the item's own rights metadata.
//
//   node tools/tv/sources.mjs                 every source
//   node tools/tv/sources.mjs --only=prelinger
//   node tools/tv/sources.mjs --limit=50      a quick sample of each collection
//
// This step only fetches. It decides nothing about authorization: eligible.py
// (tools/tv/rights.py) does that, with the source's stated evidence.
//
// archive-collection: Archive advancedsearch for the identifiers, then the
//   metadata API for each item's files, measured lengths and rights fields.
// embed (youtube): oEmbed confirms each video's author is the source's official
//   channel; the watch page gives its length. A video that fails is reported and
//   left out.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const REG = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/tv/sources.json'), 'utf8'));
const OUT = path.join(ROOT, 'data/tv-sources.jsonl');
const UA = { 'user-agent': 'picture-show-tv-sources/1.0 (catalogue indexer)' };
const VIDEO_FORMATS = new Set(['h.264 ia', 'h.264', '512kb mpeg4', 'mpeg4', 'webm', 'ogg video', 'mpeg2', 'mpeg1', 'cinepack', 'quicktime', 'windows media', 'avi', 'matroska']);

async function get(url, json = true, tries = 4) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(45000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return json ? await r.json() : await r.text();
    } catch (e) {
      if (i >= tries) { console.error('  failed', url, e.message); return null; }
      await new Promise(res => setTimeout(res, 1500 * (i + 1)));
    }
  }
}

async function pool(list, n, fn) {
  let i = 0, done = 0;
  const out = new Array(list.length);
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < list.length) {
      const k = i++;
      out[k] = await fn(list[k]);
      if (++done % 500 === 0) console.log(`    ${done}/${list.length}`);
    }
  }));
  return out;
}

const first = v => Array.isArray(v) ? v[0] : v;
const yearOf = m => {
  for (const v of [m.year, m.date]) { const y = String(first(v) || '').match(/\b(18[89]\d|19\d\d|20[0-2]\d)\b/); if (y) return +y[1]; }
  return 0;
};

async function archiveCollection(src) {
  // the scrape API pages with a cursor and has no 10,000-row ceiling
  const ids = [];
  let cursor = '';
  for (;;) {
    const u = `https://archive.org/services/search/v1/scrape?q=${encodeURIComponent(src.query)}&fields=identifier,downloads&count=5000${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`;
    const j = await get(u);
    if (!j) throw new Error(src.id + ': the collection listing failed; nothing written');
    for (const d of j.items || []) ids.push([d.identifier, d.downloads || 0]);
    if (!j.cursor || (args.limit && ids.length >= +args.limit)) break;
    cursor = j.cursor;
  }
  ids.sort((a, b) => a[0] < b[0] ? -1 : 1);
  const list = args.limit ? ids.slice(0, +args.limit) : ids;
  console.log(`  ${src.id}: ${list.length} items`);
  const rows = await pool(list, +(args.concurrency || 10), async ([id, dl]) => {
    const j = await get(`https://archive.org/metadata/${encodeURIComponent(id)}`);
    if (!j || !j.metadata) return { id, src: src.id, missing: true };
    const m = j.metadata;
    const c = (j.files || []).filter(f => VIDEO_FORMATS.has(String(f.format || '').toLowerCase()))
      .map(f => ({ n: f.name, f: f.format, s: +f.size || 0, h: +f.height || 0, o: f.source === 'original' ? 1 : 0, len: f.length || '' }));
    return { id, src: src.id, title: String(first(m.title) || id), year: yearOf(m), creator: [].concat(m.creator || []).join('; ').slice(0, 200),
      lic: String(first(m.licenseurl) || ''), rights: String(first(m.rights) || '').slice(0, 300), dl, c };
  });
  return rows;
}

const ytLength = html => { const m = html && html.match(/"lengthSeconds":"(\d+)"/); return m ? +m[1] : 0; };
async function embedYouTube(src) {
  const rows = [];
  for (const v of src.videos) {
    const watch = 'https://www.youtube.com/watch?v=' + v.id;
    const o = await get('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(watch));
    if (!o) { console.log(`  ${src.id}: ${v.id} ${v.title}: oEmbed found nothing (removed, private or embedding disabled) -- left out`); continue; }
    const channels = [].concat(src.channels || src.channel).map(c => c.toLowerCase());
    const official = o.author_url && channels.includes(o.author_url.replace(/\/$/, '').toLowerCase());
    if (!official) { console.log(`  ${src.id}: ${v.id} ${v.title}: published by ${o.author_name} (${o.author_url}), not ${channels.join(' or ')} -- left out`); continue; }
    // the video must be the work the licence is recorded for, not another upload of that channel
    const words = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 2);
    if (!words(v.title.split(':')[0]).every(w => words(o.title).includes(w))) { console.log(`  ${src.id}: ${v.id} ${v.title}: the video is titled "${o.title}" -- left out`); continue; }
    const secs = ytLength(await get(watch, false));
    if (!secs) { console.log(`  ${src.id}: ${v.id} ${v.title}: no length found -- left out`); continue; }
    rows.push({ id: 'yt:' + v.id, src: src.id, provider: 'youtube', title: v.title, ytTitle: o.title, year: v.year, creator: o.author_name,
      lic: v.licence, licSource: v.licence_source, dl: 0, secs, c: [{ n: 'yt:' + v.id, f: 'youtube embed', len: String(secs), o: 0 }] });
    console.log(`  ${src.id}: ${v.id} ${v.title}: ${o.author_name}, ${secs} s`);
  }
  return rows;
}

const keep = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
const wanted = REG.sources.filter(s => !args.only || s.id === args.only);
let out = keep.filter(r => !wanted.some(s => s.id === r.src) && REG.sources.some(s => s.id === r.src));
for (const src of wanted) {
  const rows = src.kind === 'archive-collection' ? await archiveCollection(src) : src.kind === 'embed' && src.provider === 'youtube' ? await embedYouTube(src) : [];
  console.log(`  ${src.id}: ${rows.filter(r => !r.missing).length} items fetched, ${rows.filter(r => r.missing).length} missing`);
  out.push(...rows.filter(r => !r.missing));
}
out.sort((a, b) => a.src.localeCompare(b.src) || a.id.localeCompare(b.id));
fs.writeFileSync(OUT, out.map(r => JSON.stringify(r)).join('\n') + '\n');
console.log(`wrote ${path.relative(ROOT, OUT)}: ${out.length} items from ${new Set(out.map(r => r.src)).size} sources`);
