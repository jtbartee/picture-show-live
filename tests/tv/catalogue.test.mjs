// Catalogue editions (manifest format 4): the whole catalogue on the air, with
// each shuffle channel's pools and the programme records published as files
// the page loads when it needs them. These tests build one small network twice
// -- inline (format 2) and as a catalogue edition -- and check that the two
// broadcast exactly the same schedule, whatever order the files arrive in.
//   node --test tests/tv/catalogue.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../../src/js/tv/engine.js');
const DAY = 864e5;

const NETWORK = { name: 'T', dayStartHour: 6, gridMinutes: 5, blockMinutes: 30, epoch: '2026-12-07', scheduleVersion: 4, algorithm: 2 };
const TAGS = ['cartoon', 'comedy', 'horror'];
const R = E.rng('catalogue-test');
// 600 programmes: a 12-episode series (ids 0-11), then films, mids and shorts
const progs = [];
for (let i = 0; i < 600; i++) {
  const secs = i < 12 ? 1320 + Math.floor(R() * 120) : [5400, 1500, 420][i % 3] + Math.floor(R() * 600);
  const tags = Math.floor(R() * 8);
  const parts = i === 40 ? [['a.mp4', 0, 3000], ['b.mp4', 0, secs - 3000]] : 0;
  progs.push([`item${i}`, secs, `Title ${i}`, 1930 + (i % 60), tags, `f${i}.mp4`, 0, parts, i < 12 ? i + 1 : 0, i < 12 ? 'The Series' : 0, i < 12 ? 1 : -1]);
}
const pool = { f: [], m: [], s: [] };
for (let i = 12; i < 600; i++) pool[progs[i][1] >= 2400 ? 'f' : progs[i][1] >= 900 ? 'm' : 's'].push(i);
const W = { f: 6, m: 8, s: 20 }, minPad = { f: 5700000, m: 1500000 };
const mixMeta = { num: 9001, id: 'mix:test', name: 'Test Mix', short: 'Test Mix', cat: 'mixes', type: 'mix', strategy: 'shuffle', seed: 'mix:test',
  dayparts: true, watershed: ['horror'], autoMix: { feature: 0.4, mid: 0.3, block: 0.3 } };
const serMeta = { num: 1001, id: 'series:the series', name: 'The Series', short: 'The Series', cat: 'series', type: 'series', strategy: 'sequential', seed: 'series:the series' };
const filler = [12 + 2, 12 + 5, 12 + 8];
const header = { format: 2, network: NETWORK, tags: TAGS, dayparts: [], events: [] };
const from = Date.UTC(2026, 11, 7, 11);

const inline = E.create({ ...header, editions: [{ id: 'eA', version: '4.2', from, progs,
  channels: [{ ...serMeta, seq: progs.slice(0, 12).map((_, i) => i) }, { ...mixMeta, pool, W, minPad }], filler }] });

function catalogueEdition() {
  const ids = [...pool.f, ...pool.m, ...pool.s].sort((a, b) => a - b);
  const net = E.create({ ...header, format: 4, editions: [{ id: 'eB', version: '4.2', from, store: 'tv/eB/', count: progs.length, chunk: 64,
    channels: [{ ...serMeta, range: [0, 12], secs: E.enc(progs.slice(0, 12).map(p => p[1])) }, { ...mixMeta, ext: 1 }],
    filler, fillerS: E.enc(filler.map(i => progs[i][1])), fillerT: E.enc(filler.map(i => progs[i][4])) }] });
  const poolFile = { ids: E.enc(ids, true), s: E.enc(ids.map(i => progs[i][1])), t: E.enc(ids.map(i => progs[i][4])), W, minPad,
    parts: { 40: progs[40][7].map(x => x[2]) } };
  const chunks = [];
  for (let k = 0; k * 64 < progs.length; k++) chunks.push(progs.slice(k * 64, (k + 1) * 64).map(p => [p[0], p[2], p[3], p[5], p[6], p[8], p[9], p[10],
    p[7] ? p[7].map(x => [x[0]]) : 0]));
  return { net, poolFile: JSON.parse(JSON.stringify(poolFile)), chunks };
}
const shape = slots => slots.map(s => [s.start, s.end, s.kind, s.items.map(it => [it.p ?? it.card, it.part ?? null, it.start, it.end])]);

test('codec: base-36 lists, with and without deltas, round-trip', () => {
  const a = [0, 5, 6, 100, 99999, 100000];
  assert.deepEqual(E.dec(E.enc(a, true), true), a);
  assert.deepEqual(E.dec(E.enc([5400, 7, 0])), [5400, 7, 0]);
  assert.deepEqual(E.dec(''), []);
});

test('a series channel schedules from its inline range and running times, before any file loads', () => {
  const { net } = catalogueEdition();
  assert.equal(net.ready(1001, from), true);
  assert.equal(net.needs(1001, from), null);
  const a = inline.slotsBetween(1001, from, from + 3 * DAY), b = net.slotsBetween(1001, from, from + 3 * DAY);
  assert.deepEqual(shape(b), shape(a));
  // its titles wait for the records, then match
  assert.equal(b[0].title, 'The Series');
  assert.ok(b[0].missing && b[0].missing.length);
});

test('a shuffle channel is not scheduled until its pools are attached, then matches the inline edition exactly', () => {
  const { net, poolFile } = catalogueEdition();
  assert.equal(net.ready(9001, from), false);
  assert.equal(net.slotAt(9001, from + DAY), null);
  assert.deepEqual(net.slotsBetween(9001, from, from + DAY), []);
  assert.deepEqual(net.needs(9001, from), { edition: 'eB', num: 9001, url: 'tv/eB/c/9001.json' });
  net.attach('eB', 9001, poolFile);
  assert.equal(net.ready(9001, from), true);
  assert.equal(net.needs(9001, from), null);
  for (const d of [0, 1, 2, 30, 400]) {
    const t0 = from + d * DAY;
    assert.deepEqual(shape(net.slotsBetween(9001, t0, t0 + DAY)), shape(inline.slotsBetween(9001, t0, t0 + DAY)), 'day ' + d);
  }
});

test('records arrive in any order and fill in titles, lineups and parts', () => {
  const { net, poolFile, chunks } = catalogueEdition();
  net.attach('eB', 9001, poolFile);
  const slots = net.slotsBetween(9001, from, from + 2 * DAY);
  const need = net.chunksFor('eB', slots.flatMap(s => s.progs));
  assert.ok(need.length > 1);
  for (const k of [...need].reverse()) net.addRecords('eB', k, chunks[k]);
  const ref = inline.slotsBetween(9001, from, from + 2 * DAY);
  slots.forEach((s, i) => {
    assert.equal(s.missing, null);
    assert.equal(s.title, ref[i].title);
    assert.deepEqual(s.lineup, ref[i].lineup);
  });
  assert.deepEqual(net.chunksFor('eB', slots.flatMap(s => s.progs)), []);
  // a programme in parts keeps each part's file and running time
  for (let k = 0; k < chunks.length; k++) net.addRecords('eB', k, chunks[k]);
  const ed = net.editionById('eB');
  assert.deepEqual(ed.progs[40][7], progs[40][7].map(x => [x[0], 0, x[2]]));
  // a series episode's running time is known once its channel is scheduled (tags are
  // carried only where a shuffle channel needs them)
  net.slotsBetween(1001, from, from + DAY);
  assert.deepEqual([0, 1, 2, 3, 5].map(i => ed.progs[3][i]), [0, 1, 2, 3, 5].map(i => progs[3][i]));
  assert.equal(ed.progs[3][9], 'The Series');
});

test('an inline edition on the air before a catalogue edition takes over: the boundary is seamless', () => {
  const { poolFile } = catalogueEdition();
  const switchAt = from + 10 * DAY + 4 * 36e5;
  const B = catalogueEdition();
  const both = E.create({ ...header, editions: [
    { id: 'eA', version: '4.2', from, progs, channels: [{ ...serMeta, seq: progs.slice(0, 12).map((_, i) => i) }, { ...mixMeta, pool, W, minPad }], filler },
    { ...B.net.editions[0], from: switchAt, byNum: undefined, S: undefined, T: undefined, PT: undefined, progs: undefined },
  ] });
  // before the pools arrive the old edition still answers; after the switch, nothing until they do
  assert.ok(both.slotAt(9001, switchAt - 36e5));
  assert.equal(both.slotAt(9001, switchAt + 36e5), null);
  both.attach(both.editions[1].id, 9001, poolFile);
  const sl = both.slotsBetween(9001, switchAt - 2 * 36e5, switchAt + 6 * 36e5);
  for (let i = 1; i < sl.length; i++) assert.equal(sl[i].start, sl[i - 1].end);
  assert.ok(sl.some(s => s.edition === 'eB') && sl.some(s => s.edition === 'eA'));
});
