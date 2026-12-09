// The broadcast rights rule (tools/tv/rights.py) and an audit of what the
// committed data actually puts on the air. No network: rights.py reads the
// committed tools/tv/pd_list.json and tools/tv/review.json.
//
//   node --test tests/tv/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const ROOT = new URL('../../', import.meta.url).pathname;
const read = f => JSON.parse(fs.readFileSync(ROOT + f, 'utf8'));

// rights.rights() over a list of items, as python sees them in a given year
function judge(items, year = 2026) {
  const r = spawnSync('python3', ['-I', '-c',
    'import sys,json; sys.path.insert(0, sys.argv[1]); import rights; ' +
    'print(json.dumps([rights.rights(x) for x in json.load(sys.stdin)]))', ROOT + 'tools/tv'],
    { input: JSON.stringify(items), encoding: 'utf8', env: { ...process.env, TV_THIS_YEAR: String(year) } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const item = (id, title, year, o = {}) => ({ id, title, year, eps: 0, named: [], ...o });

test('published 95 years ago or more is cleared; the cutoff moves each 1 January', () => {
  const xs = [item('nos', 'Nosferatu', 1922), item('last', 'A Feature', 1930), item('next', 'A Feature', 1931)];
  const [a, b, c] = judge(xs, 2026);
  assert.equal(a[0], true); assert.match(a[1], /95\+ years/);
  assert.equal(b[0], true);
  assert.equal(c[0], false); assert.match(c[1], /after 1930/);
  assert.equal(judge(xs, 2027)[2][0], true, 'a 1931 picture is cleared from 1 January 2027');
});

test('a later film is cleared only by the sourced public-domain list, on title and year', () => {
  const [notld, remake, colour, friday, unlisted] = judge([
    item('notld', 'Night of the Living Dead', 1968),
    item('notld90', 'Night of the Living Dead', 1990),
    item('notldc', 'Night of the Living Dead (1968) Colorized', 1968),
    item('hgf', 'His Girl Friday', 1940),
    item('later', 'Some Studio Picture', 1952),
  ]);
  assert.deepEqual([notld[0], notld[1]], [true, 'on the sourced US public-domain list']);
  assert.equal(remake[0], false, 'a remake shares the title, not the year');
  assert.equal(colour[0], false, 'a colorized print is a new work');
  assert.equal(friday[0], true);
  assert.equal(unlisted[0], false);
});

test("the uploader's licence and implausible or contradicted years are not evidence", () => {
  const [santa, undated, early, bikini] = judge([
    // rights() is never shown a licence: the only inputs are title, year and file names
    item('santa', 'The Santa Clause 3: The Escape Clause', 2006),
    item('undated', 'The General', null),
    item('raiders', 'Jungle Raiders', 1885),
    item('bikini', 'Atomic Test near Bikini Atoll in 1946 [HD]', 1925, { named: [1946] }),
  ]);
  assert.equal(santa[0], false);
  assert.equal(undated[0], false); assert.equal(undated[1], 'undated');
  assert.equal(early[0], false); assert.equal(early[1], 'implausible year');
  assert.equal(bikini[0], false, 'a title that names a later year');
});

test('a run of programmes must give its own year', () => {
  const [vamp, oswald, hitch] = judge([
    item('vamp', 'Les Vampires (1915)', 1915, { eps: 10, named: [1915] }),
    item('osw', 'Oswald the Lucky Rabbit: the Classic Collection', 1927, { eps: 57 }),
    item('hitch', 'Filmography: Alfred Hitchcock', 1899, { eps: 30 }),
  ]);
  assert.equal(vamp[0], true);
  assert.equal(oswald[0], false);
  assert.equal(hitch[0], false);
});

test('review.json blocks by id and by title, with a stated reason', () => {
  const rv = read('tools/tv/review.json');
  const titles = Object.keys(rv.block_titles || {});
  assert.ok(titles.length, 'there are title blocks to test');
  for (const [t, why] of Object.entries(rv.block_titles)) assert.ok(String(why).length > 8, 'reason given for ' + t);
  for (const [id, why] of Object.entries(rv.no_broadcast || {})) assert.ok(String(why).length > 8, 'reason given for ' + id);
  const r = judge(titles.map((t, i) => item('t' + i, t, 1925)));
  for (const [ok] of r) assert.equal(ok, false);
});

// ---------------------------------------------------------------- committed data
// Version 4: the rights rule above still runs and its finding is recorded on
// every title, but it no longer decides what is broadcast.
import { readEligible, attachAll } from './store.mjs';
const elig = await readEligible();
const man = read('data/tv-manifest.json');
const review = read('tools/tv/review.json');

test('every scheduled title records its authorization class, as information', () => {
  assert.ok(elig.titles.length > 50000, String(elig.titles.length));
  const classes = { established: 0, unresolved: 0, restricted: 0 };
  for (const t of elig.titles) { assert.ok(t.auth in classes, t.id + ': ' + t.auth); classes[t.auth]++; }
  assert.ok(classes.unresolved > classes.established, 'most of the catalogue has no established authorization, and is scheduled anyway');
});

test('the manifest broadcasts catalogue programmes, never an editorial hold, and plays only Archive files or verified embeds', () => {
  const embeds = new Set(read('tools/tv/sources.json').sources.flatMap(s => (s.videos || []).map(v => 'yt:' + v.id)));
  const held = new Set([...Object.keys(review.no_broadcast || {}), ...Object.keys(review.block || {})].filter(k => !k.startsWith('_')));
  const ok = new Set(elig.titles.map(t => t.id));
  const latest = man.editions[man.editions.length - 1];
  const check = (id, files) => {
    assert.ok(!held.has(id), id + ' is held back from broadcast');
    for (const f of files) {
      if (!f) continue;
      if (/^yt:/.test(f)) assert.ok(embeds.has(f) && f === id, 'an embed must be a recorded, verified video: ' + f);
      else assert.ok(!/^[a-z][a-z0-9+.-]*:\/\/|^\/\//i.test(f), 'a programme file is a path inside its Archive item, not a URL: ' + f);
    }
  };
  let n = 0;
  for (const ed of man.editions) {
    if (ed.store) {
      for (let k = 0; k * ed.chunk < ed.count; k++) for (const r of read(ed.store + 'r/' + k + '.json')) {
        n++;
        if (ed === latest) assert.ok(ok.has(r[0]), r[0] + ' is not in the catalogue list');
        check(r[0], [r[3], ...(r[4] || []), ...((r[8] || []).flatMap(pt => [pt[0], ...(pt[1] || [])]))]);
      }
    } else for (const p of ed.progs) { n++; check(p[0], [p[5], ...(p[6] || []), ...((p[7] || []).flatMap(pt => [pt[0], ...(pt[1] || [])]))]); }
  }
  assert.ok(n > 500000, n + ' programmes');
});

test('every on-air channel has a distinct number in range, and a full day of real programmes', () => {
  const TVEngine = createRequire(import.meta.url)('../../src/js/tv/engine.js');
  const net = attachAll(TVEngine.create(man), { records: false });
  // each edition's channels, over a day of that edition (or what is left of it before the next);
  // every shuffle channel and a sample of the series channels
  man.editions.forEach((ed, k) => {
    const t0 = Math.max(Date.now(), ed.from), next = man.editions[k + 1]?.from ?? Infinity;
    const t1 = Math.min(t0 + 864e5, next);
    if (t1 - t0 < 3600e3) return;
    net.channelsAt(t0).forEach((c, i) => {
      if (c.type === 'series' && i % 25) return;
      const slots = net.slotsBetween(c.num, t0, t1);
      const on = slots.filter(s => s.kind !== 'break').reduce((a, s) => a + Math.min(s.end, t1) - Math.max(s.start, t0), 0);
      assert.ok(on > 0.85 * (t1 - t0), c.num + ' is programmed for most of the day: ' + Math.round(on / (t1 - t0) * 100) + '%');
    });
  });
  for (const ed of man.editions) {
    const nums = ed.channels.map(c => c.num);
    assert.equal(new Set(nums).size, nums.length);
    for (const c of ed.channels) {
      assert.ok(Number.isInteger(c.num) && c.num >= 100 && c.num <= 99999, String(c.num));
      if (c.series) assert.ok((c.num >= 1000 && c.num <= 8999) || c.num >= 10000, c.num + ': series channels are numbered 1000-8999, then from 10000');
      if (c.type === 'mix') assert.ok(c.num >= 9000 && c.num <= 9999, c.num + ': generated mixes are numbered 9000-9999');
      else assert.ok(c.num < 9000 || c.num >= 10000, c.num + ': 9000-9999 is only ever a generated mix');
      assert.ok(c.name && c.desc, c.num + ' has a name and description');
    }
  }
});
