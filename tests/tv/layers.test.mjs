// The version-4 network: the On Demand catalogue is the source of truth for the
// TV Guide. Discovery, channel generation, playback compatibility and scheduling
// are separate layers; authorization is recorded as metadata and gates nothing.
//
//   node --test tests/tv/layers.test.mjs      (after eligible.py and build-tv.mjs)
//
// These read the built data, so they check the real catalogue, not a fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { attachChannel, readEligible } from './store.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const read = f => JSON.parse(fs.readFileSync(ROOT + f, 'utf8'));
const AUDIT = read('data/tv-audit.json'), CANDS = read('data/tv-candidates.json'), DIR = read('tv-directory.json');
const MAN = read('data/tv-manifest.json'), ELIG = await readEligible();
const latest = MAN.editions[MAN.editions.length - 1];
const TV = createRequire(import.meta.url)(ROOT + 'src/js/tv/engine.js');

test('channel generation: a candidate for every series with three or more unique episodes, whatever its rights', () => {
  assert.equal(CANDS.series.length, AUDIT.series_3plus, 'one series candidate per discovered series of 3+ episodes');
  assert.equal(AUDIT.series_3plus, AUDIT.series.filter(s => s.episodes >= 3).length);
  assert.ok(CANDS.series.length > 9000, String(CANDS.series.length));
  for (const c of CANDS.series) {
    assert.ok(c.n >= 3, c.id);
    assert.equal(c.established + c.review + c.unresolved + c.restricted, c.n, c.id + ': every episode has exactly one authorization class (metadata)');
    assert.ok(c.schedulable <= c.compatible, c.id + ': schedulable needs a playable file, and nothing else');
  }
});

test('channel generation: mixed-media candidates for every genre, decade and media type of the catalogue', () => {
  const ids = new Set(CANDS.mixes.map(m => m.id));
  for (const m of ['episode', 'feature', 'short']) assert.ok(ids.has('mix:m:' + m), m);
  for (const d of [1910, 1950, 1990, 2010]) assert.ok(ids.has('mix:d:' + d), String(d));
  const genres = Object.keys(AUDIT.by_genre).filter(g => AUDIT.by_genre[g] >= 8);
  const missing = genres.filter(g => !ids.has('mix:g:' + g));
  assert.deepEqual(missing, [], 'every catalogue genre with programmes has a candidate');
});

test('authorization is metadata: most of what is scheduled has none established, and nothing is held for it', () => {
  const A = AUDIT.authorization;
  assert.equal(A.established + A.unresolved + A.restricted, AUDIT.programmes_read);
  const PO = AUDIT.primary_outcome;
  for (const k of ['insufficient authorization evidence', 'requires review', 'restricted']) assert.ok(!PO[k], k + ' is not a reason to stay off the air');
  assert.ok(AUDIT.eligible_programmes > 500000, AUDIT.eligible_programmes + ' programmes scheduled from the catalogue');
  assert.ok((PO['editorial hold'] || 0) <= 20);
});

test('every series candidate with three playable episodes is on the air, and so is every mix with three programmes', () => {
  const onAir = new Map(latest.channels.map(c => [c.num, c]));
  // the only way off the air: fewer than three playable programmes once other copies of the same
  // episode or print are set aside (the candidate counts are taken before that)
  const tooFew = r => r[3] === 'held' && /^only [012] playable programmes?\b/.test(DIR.reasons[r[6]]);
  for (const r of DIR.series) {
    const sched = r[12];
    // ...or a series of adult films, which air on the Adult channel (818) instead
    if (sched >= 3) assert.ok(r[3] === 'on' || tooFew(r) || r[3] === 'adult', r[0] + ' has ' + sched + ' playable episodes but is ' + r[3] + ': ' + DIR.reasons[r[6]]);
    if (r[3] === 'on') assert.ok(onAir.has(r[4]), r[0] + ' says it is on channel ' + r[4]);
  }
  for (const r of DIR.mixes) if (r[12] >= 3) assert.ok(r[3] === 'on' || tooFew(r), r[0] + ': ' + DIR.reasons[r[6]]);
  const pete = DIR.series.find(r => r[0] === 'The Adventures of Pete & Pete');
  assert.equal(pete[3], 'on');
  const ch = onAir.get(pete[4]);
  assert.equal(ch.type, 'series');
  assert.equal(ch.count, 39, 'all 39 episodes of Pete & Pete');
  assert.ok(DIR.series.filter(r => r[3] === 'on').length > 9000);
  assert.ok(DIR.mixes.filter(r => r[3] === 'on').length >= 900);
});

test('Pete & Pete plays its 39 episodes in order, around the clock, from the Archive uploads On Demand plays', () => {
  const pete = latest.channels.find(c => c.id === 'series:adventures of pete and pete');
  const net = TV.create(MAN), t0 = Math.max(Date.now(), latest.from);
  const loop = TV.dec(pete.secs).reduce((a, s) => a + Math.ceil(s / 300) * 300, 0) * 1000;
  const slots = attachChannel(net, pete.num, t0, t0 + loop + 864e5);
  const eps = slots.flatMap(s => s.progs);
  assert.equal(new Set(eps).size, 39);
  const ed = net.editionAt(t0 + 3600e3);
  for (const p of eps) {
    const pr = ed.progs[p];
    assert.ok(/pete/i.test(pr[0]), pr[0] + ' is a Pete & Pete upload');
    assert.ok(/\.(mp4|m4v|webm)$/i.test(pr[5]), pr[5]);
  }
  for (let i = 1; i < slots.length; i++) assert.equal(slots[i].start, slots[i - 1].end);
});

test('scheduling and playback: sampled records play (Archive file or verified embed) and come from the catalogue', () => {
  const ok = new Set(ELIG.titles.map(t => t.id));
  const R = TV.rng('layers-sample');
  for (let i = 0; i < 40; i++) {
    const k = Math.floor(R() * Math.ceil(latest.count / latest.chunk));
    for (const r of read(latest.store + 'r/' + k + '.json')) {
      assert.ok(ok.has(r[0]), r[0]);
      const files = [r[3], ...((r[8] || []).map(pt => pt[0]))].filter(Boolean);
      for (const f of files) assert.ok(/\.(mp4|m4v|webm)$/i.test(f) || /^yt:/.test(f), 'browser-playable: ' + f);
    }
  }
  const mixes = latest.channels.filter(c => c.type === 'mix');
  for (const c of mixes) assert.ok(c.num >= 9001 && c.num <= 9999 && c.cat === 'mixes', c.num + ' ' + c.name);
  const net = TV.create(MAN), t = Math.max(Date.now(), latest.from) + 3600e3;
  for (const c of mixes.filter((_, i) => i % 23 === 0)) {
    attachChannel(net, c.num, t, t + 1);
    assert.ok(net.nowAt(c.num, t), c.num + ' has something on');
  }
});

test('source integrations feed only the network, never the On Demand catalogue', () => {
  const cinema = JSON.parse(fs.readFileSync(ROOT + 'data/cinema-data.json', 'utf8'));
  const od = new Set(cinema.films.map(f => f[0]));
  const fromSources = ELIG.titles.filter(t => t.src);
  assert.ok(fromSources.length > 0);
  for (const t of fromSources.filter(t => /^yt:/.test(t.id))) assert.ok(!od.has(t.id), t.id);
  assert.equal(cinema.films.length, AUDIT.catalogue_titles, 'the On Demand catalogue is unchanged in size');
  // 107,118 until the mature cinema expansion (docs/MATURE-CINEMA.md): 316 reviewed films added, one fragment
  // dropped for a complete copy already there. Television work alone never changes it.
  assert.equal(cinema.films.length, 107433);
});
