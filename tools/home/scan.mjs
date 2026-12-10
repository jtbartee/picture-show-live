#!/usr/bin/env node
// Home television, step 1: scan a personal media library.
//
//   node tools/home/scan.mjs /path/to/library [--out=~/.picture-show/home] [--name="Our videos"] [--strict] [--no-adult]
//
// For private household viewing of media you have lawfully acquired: your own
// recordings, DRM-free purchases, discs you own that you have copied where your
// law allows it. Nothing here is uploaded or published, and nothing is written
// into this repository: the scan, the channel line-up and the schedule live in
// --out (default ~/.picture-show/home), and tools/home/serve.mjs plays the files
// from where they are, on this computer or (with --lan) your home network.
//
// The scan is the discovery layer for a library. It never asks about rights:
// at home, every file is authorized for household viewing by the
// 'personal-library' pathway, which applies to that context only and is never
// part of the public network. Playback compatibility is measured separately
// (tools/home/probe.mjs): files a browser cannot play are listed, not scheduled.
//
// It writes, into --out, the same three files the public pipeline gives
// tools/tv/build-tv.mjs (tv-eligible.json, tv-audit.json, tv-candidates.json),
// plus library.json (where the files are, for the server). Then:
//
//   node tools/tv/build-tv.mjs --home=~/.picture-show/home
//   node tools/home/serve.mjs  [--home=~/.picture-show/home] [--port=8740] [--lan]
//
// Series, seasons and episodes come from file and folder names (Show/Season 1/
// Show - S01E02 - Title.mkv, Show.S01E02.mkv, 1x02, "Episode 2"); films from
// "Title (Year)". Optional Kodi-style .nfo files beside a video (or tvshow.nfo /
// movie.nfo in its folder) add genres and years. No other metadata is needed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { probe, VIDEO_EXT } from './probe.mjs';

const args = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pos = process.argv.slice(2).filter(a => !a.startsWith('--'));
const tilde = p => p.replace(/^~(?=$|\/)/, os.homedir());

export const SXE = /(?:^|[^a-z0-9])s(\d{1,2})[ ._-]?e(\d{1,3})(?:[ ._-]?-?e(\d{1,3}))?(?![0-9])/i;
export const NXN = /(?:^|[^0-9a-z])(\d{1,2})x(\d{2,3})(?![0-9])/i;
export const EPN = /\b(?:episode|ep|e)[ ._-]?(\d{1,3})\b/i;
export const SEASON_DIR = /^(?:season|series|s|staffel|saison|temporada)[ ._-]*(\d{1,3})$/i;
const SPECIALS_DIR = /^(?:specials?|season[ ._-]*0+)$/i;
const JUNK = /\b(?:2160p|1080p|720p|576p|480p|4k|uhd|hdr|x26[45]|h\.?26[45]|hevc|avc|xvid|divx|bluray|blu-ray|bdrip|brrip|dvdrip|webrip|web-?dl|hdtv|remux|aac\d?|ac3|dts|10bit|proper|repack|internal|extended|unrated|dubbed|subbed|multi)\b.*$/i;

export function tidy(s) {
  return String(s).replace(VIDEO_EXT, '').replace(/[._]+/g, ' ').replace(JUNK, '').replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s\-–:]+|[\s\-–:]+$/g, '').trim();
}
export const seriesKey = s => tidy(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ')
  .replace(/\(\s*(?:19|20)\d\d\s*\)/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const yearIn = s => { const m = String(s).match(/[(\[ ._-]((?:19|20)\d\d)(?:[)\] ._-]|$)/); return m ? +m[1] : 0; };

/** What one file is, from its path inside the library. */
export function parsePath(rel) {
  const parts = rel.split(/[\\/]/), file = parts[parts.length - 1], dirs = parts.slice(0, -1);
  const base = file.replace(/\.[a-z0-9]{2,4}$/i, '');
  let m = base.match(SXE) || base.match(NXN);
  const seasonDir = [...dirs].reverse().find(d => SEASON_DIR.test(d) || SPECIALS_DIR.test(d));
  const showDir = (() => {
    const i = seasonDir ? dirs.lastIndexOf(seasonDir) - 1 : dirs.length - 1;
    return i >= 0 ? dirs[i] : '';
  })();
  if (m || seasonDir) {
    let se = null, ep = null, ep2 = null, prefix = '', rest = base;
    if (m) {
      se = +m[1]; ep = +m[2]; ep2 = m[3] ? +m[3] : null;
      prefix = base.slice(0, m.index + (m[0].match(/^[^a-z0-9]/i) ? 1 : 0)); rest = base.slice(m.index + m[0].length);
    } else {
      se = SPECIALS_DIR.test(seasonDir) ? 0 : +seasonDir.match(SEASON_DIR)[1];
      const e = base.match(EPN) || base.match(/^(\d{1,3})(?:\s*[-.]\s*|\s+)/);
      if (e) { ep = +e[1]; rest = base.slice(e.index + e[0].length); }
    }
    let name = tidy(prefix) || tidy(showDir) || tidy(dirs[0] || base);
    name = name.replace(/\s*[-–:]\s*$/, '').replace(/\s*\((?:19|20)\d\d\)\s*$/, '');
    const title = tidy(rest).replace(/^[\s\-–:.]+/, '');
    return { kind: 'episode', series: name, se, ep, ep2, title: /\p{L}{2}/u.test(title) ? title : '', year: yearIn(base) || yearIn(showDir) };
  }
  const e = base.match(/\b(?:episode|ep)[ ._-]?(\d{1,3})\b/i);
  if (e && showDir) return { kind: 'episode', series: tidy(showDir).replace(/\s*\((?:19|20)\d\d\)\s*$/, ''), se: null, ep: +e[1], ep2: null, title: tidy(base.slice(e.index + e[0].length)), year: yearIn(showDir) };
  // a film: "Title (Year).mkv", or a file alone in "Title (Year)/"
  const own = yearIn(base), folderYear = dirs.length ? yearIn(dirs[dirs.length - 1]) : 0;
  const src = own ? base : folderYear && dirs.length ? dirs[dirs.length - 1] : base;
  const title = tidy(src.replace(/[(\[ ._-]((?:19|20)\d\d)(?:[)\] ._-].*|$)/, ''));
  return { kind: 'film', title: title || tidy(base), year: own || folderYear };
}

function nfoOf(abs) {
  const dir = path.dirname(abs), base = path.basename(abs).replace(/\.[^.]+$/, '');
  const out = { genres: [], year: 0, title: '', rating: '', tags: [] };
  for (const f of [path.join(dir, base + '.nfo'), path.join(dir, 'movie.nfo'), path.join(dir, 'tvshow.nfo'), path.join(dir, '..', 'tvshow.nfo')]) {
    let t;
    try { t = fs.readFileSync(f, 'utf8'); } catch { continue; }
    if (t.length > 2e6) continue;
    for (const g of t.matchAll(/<genre>([^<]{1,40})<\/genre>/gi)) out.genres.push(g[1].trim());
    for (const g of t.matchAll(/<tag>([^<]{1,40})<\/tag>/gi)) out.tags.push(g[1].trim());
    out.rating ||= ((t.match(/<mpaa>([^<]{1,40})<\/mpaa>/i) || [])[1] || '').trim();
    out.year ||= +((t.match(/<year>((?:18|19|20)\d\d)<\/year>/i) || t.match(/<premiered>((?:18|19|20)\d\d)/i) || [])[1] || 0);
  }
  out.genres = [...new Set(out.genres)];
  return out;
}

function* walk(root, rel = '') {
  let ents;
  try { ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
  for (const e of ents.sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || /^(?:@eaDir|\$RECYCLE\.BIN|System Volume Information)$/i.test(e.name)) continue;
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) yield* walk(root, r);
    else if ((e.isFile() || e.isSymbolicLink()) && VIDEO_EXT.test(e.name) && !/(?:^|[ ._-])(?:sample|trailer)(?:[ ._-]|$)/i.test(e.name)) yield r;
  }
}

// Adult media in a household library. The owner says what is adult: a folder named
// Adult, 18+, XXX or Erotica anywhere above the file, a `.adult` file in such a
// folder, or an .nfo genre, tag or rating (Adult, XXX, Erotic, NC-17, X, R18 ...).
// Adult files go only to the home Adult channel (818), which the TV Guide shows
// once adult channels are turned on in that browser; --no-adult leaves them out.
// Nothing about them leaves this computer.
const ADULT_DIR = /^(?:adult|adults|adults only|18\+|18 plus|xxx|x-rated|porn|erotic|erotica)$/i;
export function adultOf(root, rel, nfo) {
  const parts = rel.split('/').slice(0, -1);
  for (let i = parts.length; i >= 0; i--) {
    const dir = parts.slice(0, i);
    if (i && ADULT_DIR.test(dir[i - 1])) return /^(?:erotic|erotica)$/i.test(dir[i - 1]) ? 'erotic' : 'explicit';
    try { if (fs.existsSync(path.join(root, ...dir, '.adult'))) return 'explicit'; } catch {}
  }
  const words = [...(nfo.genres || []), ...(nfo.tags || [])];
  if (words.some(g => /^(?:adult|xxx|porn|pornography|hardcore)$/i.test(g))) return 'explicit';
  if (/^(?:rated )?(?:xxx|r18|x18\+?)$/i.test(nfo.rating || '')) return 'explicit';
  if (words.some(g => /^(?:erotic|erotica|erotic thriller|erotic drama|softcore|sexploitation)$/i.test(g))) return 'erotic';
  if (/^(?:rated )?(?:x|nc-17|18\+?|r-?18)$/i.test(nfo.rating || '')) return 'rated';
  return '';
}

const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'other';
const MEDIA = { episode: 'Episodes', feature: 'Features', short: 'Shorts' };

export function scan(root, { name, strict, noAdult } = {}) {
  const files = [...walk(root)];
  const now = new Date().toISOString().slice(0, 10);
  const rows = [];
  for (const rel of files) {
    const info = parsePath(rel), pr = probe(path.join(root, rel)), nfo = nfoOf(path.join(root, rel));
    const ok = pr.secs >= 20 && (pr.compat === 'browser' || (!strict && pr.compat === 'limited'));
    const mature = adultOf(root, rel, nfo);
    const off = mature && noAdult;
    rows.push({ rel, ...info, year: nfo.year || info.year || 0, genres: nfo.genres, secs: pr.secs, compat: pr.compat, codec: pr.codec,
      container: pr.container, mature, ok: ok && !off, why: off ? 'adult media (left out with --no-adult)' : ok ? '' : pr.why || (pr.compat === 'limited' ? 'plays only in some browsers (--strict)' : 'running time not found') });
  }
  // ---- series: one per canonical name, with at least one file
  const SER = new Map();
  for (const r of rows.filter(r => r.kind === 'episode')) {
    const k = seriesKey(r.series) || seriesKey(r.rel.split('/')[0]);
    if (!SER.has(k)) SER.set(k, { id: k, name: r.series, rows: [] });
    SER.get(k).rows.push(r);
  }
  // a "series" of one or two files is more likely two films in a folder
  for (const [k, s] of SER) if (s.rows.length < 2 && !s.rows.some(r => r.se != null && r.ep != null)) { for (const r of s.rows) { r.kind = 'film'; r.title = tidy(path.basename(r.rel)); } SER.delete(k); }
  const genreKey = g => slug(g);
  const cats = new Map();
  for (const r of rows) for (const g of r.genres) cats.set(genreKey(g), g);
  const idOf = rel => 'home:' + crypto.createHash('sha1').update(rel).digest('hex').slice(0, 12);

  // ---- tv-eligible.json: what can be scheduled (authorized for the household, and playable)
  const titles = [];
  const audit = { generated: now, library: name, catalogue_programmes: rows.length, primary_outcome: {}, eligible_programmes: 0, series: [], files: [] };
  const why = audit.primary_outcome;
  for (const s of SER.values()) {
    s.rows.sort((a, b) => (a.se ?? 1e6) - (b.se ?? 1e6) || (a.ep ?? 1e6) - (b.ep ?? 1e6) || a.rel.localeCompare(b.rel, 'en', { numeric: true }));
    // two files with the same season and episode are copies: keep the playable one
    const seen = new Map(), uniq = [];
    for (const r of s.rows) {
      const k = r.se != null && r.ep != null ? r.se + 'x' + r.ep : r.rel;
      const prev = seen.get(k);
      if (!prev) { seen.set(k, r); uniq.push(r); }
      else if (!prev.ok && r.ok) { uniq[uniq.indexOf(prev)] = r; seen.set(k, r); prev.dup = true; }
      else r.dup = true;
    }
    s.uniq = uniq;
    const good = uniq.filter(r => r.ok);
    const years = s.rows.map(r => r.year).filter(Boolean);
    s.year = years.length ? Math.min(...years) : 0;
    if (good.length) titles.push({ id: idOf(s.id), title: s.name, year: s.year, dl: 0, kind: 'episodes', cats: [...new Set(good.flatMap(r => r.genres.map(genreKey)))],
      mature: (good.find(r => r.mature) || {}).mature || '',
      creator: '', lang: [], rights: 'personal library: household viewing', path: 'personal-library', work: 'ser|' + s.id,
      progs: good.map(r => ({ f: r.rel, alts: [], s: r.secs, l: path.basename(r.rel), sid: s.id, se: r.se, ep: r.ep, ep2: r.ep2, ept: r.title, y: r.year || s.year, pk: 'episode', path: 'personal-library' })),
      s: good.reduce((a, r) => a + r.secs, 0) });
    const seasons = {};
    for (const r of uniq) if (r.se != null) seasons[r.se] = (seasons[r.se] || 0) + 1;
    audit.series.push({ id: s.id, name: s.name, kind: 'series', audience: 'general', year: s.year, items: [], n_items: 1, episodes: uniq.length,
      dup_episodes: s.rows.length - uniq.length, segments: 0, extras: 0, specials: seasons[0] || 0,
      seasons: Object.entries(seasons).map(([a, b]) => `S${a}: ${b}`).join(', '), runtime_h: +(uniq.reduce((a, r) => a + r.secs, 0) / 3600).toFixed(1),
      completeness: 'unknown', eligible: good.length, eligible_h: +(good.reduce((a, r) => a + r.secs, 0) / 3600).toFixed(1),
      status: good.length ? 'eligible' : 'no-episodes', reason: '', tv: true });
  }
  for (const r of rows.filter(r => r.kind === 'film' && r.ok)) {
    titles.push({ id: idOf(r.rel), title: r.title, year: r.year, dl: 0, kind: 'single', cats: r.genres.map(genreKey), creator: '', lang: [], mature: r.mature || '',
      rights: 'personal library: household viewing', path: 'personal-library', f: r.rel, alts: [], s: r.secs, work: 'home|' + r.rel });
  }
  for (const r of rows) {
    if (r.dup) why['duplicate episode (another copy is kept)'] = (why['duplicate episode (another copy is kept)'] || 0) + 1;
    else if (!r.ok) why[r.why] = (why[r.why] || 0) + 1;
  }
  audit.eligible_programmes = titles.reduce((a, t) => a + (t.progs ? t.progs.length : 1), 0);
  audit.files = rows.map(r => ({ path: r.rel, kind: r.kind, series: r.series || '', secs: r.secs, container: r.container, codec: r.codec, compat: r.compat, scheduled: r.ok && !r.dup, why: r.dup ? 'duplicate' : r.why }));

  // ---- tv-candidates.json: channel generation, the same rules as tools/tv/candidates.py
  const T = new Map();
  const tally = () => ({ n: 0, established: 0, review: 0, unresolved: 0, restricted: 0, compatible: 0, schedulable: 0, years: null, basis: '', item: '' });
  const add = (t, r) => {
    t.n++; t.established++;                      // household context: the personal-library pathway
    if (r.compat === 'browser' || r.compat === 'limited') t.compatible++;
    if (r.ok) t.schedulable++;
    if (r.year) t.years = t.years ? [Math.min(t.years[0], r.year), Math.max(t.years[1], r.year)] : [r.year, r.year];
    if (!r.ok && !t.basis) t.basis = 'not playable in a browser';
  };
  const series = [];
  for (const s of SER.values()) {
    if (s.uniq.length < 3) continue;
    const t = tally(); for (const r of s.uniq) add(t, r);
    series.push({ id: s.id, ...t });
  }
  for (const r of rows) {
    if (r.dup || !r.secs) continue;
    const m = r.kind === 'episode' ? 'episode' : r.secs >= 2400 ? 'feature' : 'short';
    const d = r.year ? Math.floor(r.year / 10) * 10 : 0;
    const keys = ['m:' + m];
    if (d) keys.push('d:' + d, `md:${m}:${d}`);
    for (const g of r.genres.map(genreKey)) { keys.push('g:' + g, `gm:${g}:${m}`); if (d) keys.push(`gd:${g}:${d}`); }
    for (const k of keys) { if (!T.has(k)) T.set(k, tally()); add(T.get(k), r); }
  }
  const mixes = [];
  for (const [key, t] of T) {
    if (t.n < 3) continue;     // a household library is small: three programmes make a mix
    const [tags, ...vals] = key.split(':');
    const rule = { g: null, d: null, m: null };
    [...tags].forEach((tag, i) => { rule[tag] = tag === 'd' ? +vals[i] : vals[i]; });
    const gl = rule.g ? cats.get(rule.g) || rule.g : '', ds = rule.d ? rule.d + 's' : '';
    const nm = rule.g && rule.d ? `${gl}, ${ds}` : rule.g && rule.m ? `${gl}: ${MEDIA[rule.m]}` : rule.m && rule.d ? `${MEDIA[rule.m]} of the ${ds}`
      : rule.g ? `${gl}: All of It` : rule.d ? `The ${ds}, All of It` : `All ${MEDIA[rule.m]}`;
    mixes.push({ id: 'mix:' + key, rule, name: nm, ...t });
  }
  mixes.sort((a, b) => a.id.localeCompare(b.id));
  return { eligible: { catalogue: now, rights_cutoff: 0, library: name, titles }, audit, candidates: { series, mixes }, rows };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!pos[0]) { console.error('usage: node tools/home/scan.mjs /path/to/library [--out=DIR] [--name=NAME] [--strict]'); process.exit(2); }
  const root = path.resolve(tilde(pos[0]));
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) { console.error('not a folder: ' + root); process.exit(2); }
  const out = path.resolve(tilde(String(args.out || '~/.picture-show/home')));
  const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  if ((out + path.sep).startsWith(repo + path.sep)) { console.error('--out must be outside this repository, so a personal library is never committed: ' + out); process.exit(2); }
  const name = String(args.name || path.basename(root));
  const t0 = Date.now();
  const r = scan(root, { name, strict: !!args.strict, noAdult: !!args['no-adult'] });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'tv-eligible.json'), JSON.stringify(r.eligible));
  fs.writeFileSync(path.join(out, 'tv-audit.json'), JSON.stringify(r.audit));
  fs.writeFileSync(path.join(out, 'tv-candidates.json'), JSON.stringify(r.candidates));
  fs.writeFileSync(path.join(out, 'library.json'), JSON.stringify({ root, name, scanned: new Date().toISOString(), files: r.rows.length }, null, 1));
  const ok = r.rows.filter(x => x.ok && !x.dup).length;
  console.log(`scanned ${r.rows.length} video files in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${ok} schedulable, ` +
    `${r.audit.series.length} series (${r.candidates.series.length} with three or more episodes), ${r.candidates.mixes.length} mix candidates`);
  for (const [k, v] of Object.entries(r.audit.primary_outcome)) console.log(`  not scheduled: ${v} × ${k}`);
  console.log(`wrote ${out}\nnext: node tools/tv/build-tv.mjs --home=${out} && node tools/home/serve.mjs --home=${out}`);
}
