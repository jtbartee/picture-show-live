// The version-3 architecture: discovery, channel generation, scheduling,
// playback compatibility and public authorization are separate layers.
//
//   node --test tests/tv/layers.test.mjs      (after eligible.py and build-tv.mjs)
//
// These read the built data, so they check the real catalogue, not a fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const ROOT = new URL('../../', import.meta.url).pathname;
const read = f => JSON.parse(fs.readFileSync(ROOT + f, 'utf8'));
const AUDIT = read('data/tv-audit.json'), CANDS = read('data/tv-candidates.json'), DIR = read('tv-directory.json');
const MAN = read('data/tv-manifest.json'), ELIG = read('data/tv-eligible.json');
const latest = MAN.editions[MAN.editions.length - 1];

test('channel generation: a candidate for every series with three or more unique episodes, whatever its rights', () => {
  assert.equal(CANDS.series.length, AUDIT.series_3plus, 'one series candidate per discovered series of 3+ episodes');
  assert.equal(AUDIT.series_3plus, AUDIT.series.filter(s => s.episodes >= 3).length);
  assert.ok(CANDS.series.length > 9000, String(CANDS.series.length));
  // most candidates have nothing authorized: generation did not ask
  assert.ok(CANDS.series.filter(c => c.established === 0).length > 0.9 * CANDS.series.length);
  for (const c of CANDS.series) {
    assert.ok(c.n >= 3, c.id);
    assert.equal(c.established + c.review + c.unresolved + c.restricted, c.n, c.id + ': every episode has exactly one authorization class');
    assert.ok(c.schedulable <= c.established && c.schedulable <= c.compatible, c.id + ': schedulable needs both established authorization and a playable file');
  }
});

test('channel generation: mixed-media candidates for every genre, decade and media type of the catalogue', () => {
  const ids = new Set(CANDS.mixes.map(m => m.id));
  for (const m of ['episode', 'feature', 'short']) assert.ok(ids.has('mix:m:' + m), m);
  for (const d of [1910, 1950, 1990, 2010]) assert.ok(ids.has('mix:d:' + d), String(d));
  const genres = Object.keys(AUDIT.by_genre).filter(g => AUDIT.by_genre[g] >= 8);
  const missing = genres.filter(g => !ids.has('mix:g:' + g));
  assert.deepEqual(missing, [], 'every catalogue genre with programmes has a candidate');
  for (const m of CANDS.mixes) {
    assert.ok(m.n >= 8, m.id);
    assert.equal(m.established + m.review + m.unresolved + m.restricted, m.n, m.id);
  }
});

test('authorization: established, unresolved and restricted are distinct, and in copyright is not restricted', () => {
  const A = AUDIT.authorization;
  assert.ok(A.established > 1000 && A.unresolved > 100000 && A.restricted > 0, JSON.stringify(A));
  assert.equal(A.established + A.unresolved + A.restricted, AUDIT.programmes_read);
  const B = AUDIT.authorization_basis;
  assert.ok(B['in-copyright-no-authorization'] > 100000, 'a work in copyright with no authorization on record is unresolved');
  assert.ok(!('in-copyright-no-authorization' in B) || B['in-copyright-no-authorization'] < A.unresolved);
  const pete = CANDS.series.find(c => c.id === 'adventures of pete and pete');
  assert.ok(pete, 'Pete & Pete is a candidate');
  assert.equal(pete.restricted, 0, 'Pete & Pete is not restricted: its authorization is unresolved');
  assert.equal(pete.unresolved, pete.n);
  assert.equal(pete.basis, 'in-copyright-no-authorization');
  assert.equal(pete.compatible, pete.n, 'and every episode plays in a browser: compatibility is a separate finding');
});

test('the directory lists every candidate with its status, and only active channels are "on"', () => {
  assert.equal(DIR.format, 3);
  assert.equal(DIR.series.length, CANDS.series.length, 'every series candidate is in the directory');
  assert.equal(DIR.mixes.length, CANDS.mixes.length, 'every mix candidate is in the directory');
  const onAir = new Set(latest.channels.map(c => c.num));
  for (const r of [...DIR.series, ...DIR.mixes]) {
    if (r[3] === 'on') assert.ok(onAir.has(r[4]), r[0] + ' says it is on channel ' + r[4]);
    else assert.equal(r[4], 0, r[0]);
    assert.ok(['on', 'held', 'few', 'review', 'restricted', 'evidence', 'none'].includes(r[3]), r[0] + ' ' + r[3]);
    if (r[3] !== 'on') assert.ok(DIR.reasons[r[6]], r[0] + ': a reason');
  }
  const pete = DIR.series.find(r => r[0] === 'The Adventures of Pete & Pete');
  assert.equal(pete[3], 'evidence');
  assert.match(DIR.reasons[pete[6]], /in copyright; no authorization on record/);
  assert.ok(DIR.availability[pete[13]], 'researched availability for Pete & Pete');
  assert.ok(DIR.availability[pete[13]].links.every(l => /^https:\/\//.test(l[1])));
});

test('scheduling and playback: every scheduled programme is established and plays (file or verified embed)', () => {
  const ok = new Map(ELIG.titles.map(t => [t.id, t]));
  for (const p of latest.progs) {
    const t = ok.get(p[0]);
    assert.ok(t, p[0]);
    for (const f of [p[5], ...((p[7] || []).map(pt => pt[0]))].filter(Boolean))
      assert.ok(/\.(mp4|m4v|webm)$/i.test(f) || /^yt:/.test(f), 'browser-playable: ' + f);
  }
  const mixes = latest.channels.filter(c => c.type === 'mix');
  assert.ok(mixes.length > 50, mixes.length + ' generated mixes on the air');
  for (const c of mixes) assert.ok(c.num >= 9001 && c.num <= 9999 && c.cat === 'mixes', c.num + ' ' + c.name);
  const TV = createRequire(import.meta.url)(ROOT + 'src/js/tv/engine.js');
  const net = TV.create(MAN), t = Math.max(Date.now(), latest.from) + 3600e3;
  for (const c of mixes.slice(0, 40)) assert.ok(net.nowAt(c.num, t), c.num + ' has something on');
});

test('source integrations feed only the network, never the On Demand catalogue', () => {
  const cinema = JSON.parse(fs.readFileSync(ROOT + 'data/cinema-data.json', 'utf8'));
  const od = new Set(cinema.films.map(f => f[0]));
  const fromSources = ELIG.titles.filter(t => t.src);
  assert.ok(fromSources.length > 0);
  for (const t of fromSources.filter(t => /^yt:/.test(t.id))) assert.ok(!od.has(t.id), t.id);
  assert.equal(cinema.films.length, AUDIT.catalogue_titles, 'the On Demand catalogue is unchanged in size');
});
