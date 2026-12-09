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
const elig = read('data/tv-eligible.json');
const man = read('data/tv-manifest.json');
const review = read('tools/tv/review.json');

test('every eligible title records a reason consistent with the cutoff it was judged under', () => {
  assert.ok(elig.titles.length > 1000);
  const year = Number(elig.catalogue.slice(0, 4));
  const ev = read('tools/tv/rights-evidence.json');
  assert.equal(elig.evidence_version, ev.version, 'built from the committed evidence manifest');
  const grants = ev.grants.map(g => g.evidence);
  const sources = new Map(read('tools/tv/sources.json').sources.map(s => [s.id, s]));
  for (const t of elig.titles) {
    assert.ok(Object.hasOwn(ev.pathways, t.path), t.id + ': a known pathway, not ' + t.path);
    if (t.src) {
      // an authorized source integration: its pathway and its published evidence
      const src = sources.get(t.src);
      assert.ok(src, t.id + ': a source in sources.json');
      assert.equal(t.path, src.pathway, t.id);
      assert.ok(t.evidence === src.source || (src.videos || []).some(v => v.licence_source === t.evidence), t.id + ': cites its source');
    } else if (t.path === 'public-domain-age') {
      assert.match(t.rights, /^published \d{4}, 95\+ years ago$/, t.id);
      assert.ok(t.year <= elig.rights_cutoff, t.id + ' ' + t.year);
    } else if (t.path === 'public-domain-listed') assert.equal(t.rights, 'on the sourced US public-domain list', t.id);
    else if (t.path === 'us-government-work' && /^a work of the US government/.test(t.rights))
      assert.match(t.evidence, /17 U\.S\.C\. 105/, t.id);           // every credited creator is a federal body
    else assert.ok(grants.some(g => t.rights.includes(g.slice(0, 60))), t.id + ': a grant in rights-evidence.json, quoted');
  }
  assert.equal(elig.rights_cutoff, year - 96);
});

test('the manifest broadcasts only eligible titles, never a held-back one, and plays only Archive files or verified embeds', () => {
  const embeds = new Set(read('tools/tv/sources.json').sources.flatMap(s => (s.videos || []).map(v => 'yt:' + v.id)));
  const ok = new Map(elig.titles.map(t => [t.id, t]));
  const works = new Set(elig.titles.map(t => t.work));
  // the same work key as eligible.py: the title without a leading article, and the year
  const workOf = p => p[2].toLowerCase().replace(/^(the|a|an)\s+/, '').replace(/[^a-z0-9]/g, '') + '|' + p[3];
  // an episode whose series this build broadcasts from another upload's copy
  const seriesItems = new Set(read('data/tv-audit.json').series.filter(s => s.eligible > 0).flatMap(s => s.items));
  const held = new Set([...Object.keys(review.no_broadcast || {}), ...Object.keys(review.block || {})]);
  let n = 0;
  const latest = man.editions[man.editions.length - 1];
  for (const ed of man.editions) {
    assert.equal(ed.rightsCutoff, elig.rights_cutoff);
    for (const p of ed.progs) {
      n++;
      // The newest edition is built from this eligible list. An earlier edition is
      // history and is never rebuilt (so its days replay exactly); where this build
      // keeps another upload of the same work instead, that work must still be eligible.
      if (ed === latest) assert.ok(ok.has(p[0]), p[0] + ' is not on the eligible list');
      else assert.ok(ok.has(p[0]) || works.has(workOf(p)) || seriesItems.has(p[0]), p[0] + ' (' + workOf(p) + ') is not on the eligible list');
      assert.ok(!held.has(p[0]), p[0] + ' is held back from broadcast');
      for (const f of [p[5], ...(p[6] || []), ...((p[7] || []).flatMap(pt => [pt[0], ...(pt[1] || [])]))]) {
        if (!f) continue;
        // a file is a path inside its Archive item, or the rights holder's own video in sources.json
        if (/^yt:/.test(f)) assert.ok(embeds.has(f) && f === p[0], 'an embed must be a recorded, verified video: ' + f);
        else assert.ok(!/^[a-z]+:|^\/\//i.test(f), 'a programme file is a path inside its Archive item: ' + f);
      }
    }
  }
  assert.ok(n > 1000);
});

test('every on-air channel has a distinct number in range, and a full day of real programmes', () => {
  const TVEngine = createRequire(import.meta.url)('../../src/js/tv/engine.js');
  const net = TVEngine.create(man);
  // each edition's channels, over a day of that edition (or what is left of it before the next)
  man.editions.forEach((ed, k) => {
    const t0 = Math.max(Date.now(), ed.from), next = man.editions[k + 1]?.from ?? Infinity;
    const t1 = Math.min(t0 + 864e5, next);
    if (t1 - t0 < 3600e3) return;
    for (const c of net.channelsAt(t0)) {
      const slots = net.slotsBetween(c.num, t0, t1);
      const on = slots.filter(s => s.kind !== 'break').reduce((a, s) => a + Math.min(s.end, t1) - Math.max(s.start, t0), 0);
      assert.ok(on > 0.85 * (t1 - t0), c.num + ' is programmed for most of the day: ' + Math.round(on / (t1 - t0) * 100) + '%');
    }
  });
  for (const ed of man.editions) {
    const nums = ed.channels.map(c => c.num);
    assert.equal(new Set(nums).size, nums.length);
    for (const c of ed.channels) {
      assert.ok(Number.isInteger(c.num) && c.num >= 100 && c.num <= 9999, String(c.num));
      if (c.series) assert.ok(c.num >= 1000 && c.num <= 8999, c.num + ': series channels are numbered 1000-8999');
      if (c.type === 'mix') assert.ok(c.num >= 9000, c.num + ': generated mixes are numbered from 9000');
      else assert.ok(c.num < 9000, c.num + ': 9000 and up is only ever a generated mix');
      assert.ok(c.name && c.desc, c.num + ' has a name and description');
    }
  }
});
