// Unit tests for the broadcast engine (src/js/tv/engine.js), run against the
// real manifest. No clock is read anywhere: every query passes its time in.
//   node --test tests/tv/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { attachAll, record } from './store.mjs';

const require = createRequire(import.meta.url);
const E = require('../../src/js/tv/engine.js');
const ROOT = new URL('../../', import.meta.url).pathname;
const manifest = () => JSON.parse(fs.readFileSync(ROOT + 'data/tv-manifest.json', 'utf8'));
const M = manifest();
// a catalogue edition's pools and records come from tv/<edition>/, as the page fetches them
// every configured channel, every tenth generated mix and every hundredth series
// (the whole line-up is over ten thousand channels; scale.test.mjs covers size)
const last = M.editions[M.editions.length - 1];
const nums = last.channels.filter((c, i) => c.type === 'series' ? i % 100 === 0 : c.type === 'mix' ? i % 10 === 0 : true).map(c => c.num);
const numSet = new Set(nums);
const create = m => attachAll(E.create(m), { records: false, only: numSet });
const net = create(M);
const ed = net.editions[net.editions.length - 1];
const P = p => record(net, ed, p);
const HOUR = 36e5, DAY = 864e5, MIN = 6e4;
const iso = s => Date.parse(s);

// ------------------------------------------------------------ network time
test('Eastern offset follows the US rule (EST -5, EDT -4) across the switch instants', () => {
  assert.equal(E.easternOffsetMin(iso('2027-01-15T12:00:00Z')), -300);
  assert.equal(E.easternOffsetMin(iso('2027-07-15T12:00:00Z')), -240);
  // 2027: DST from Sun 14 Mar 02:00 EST (07:00Z) to Sun 7 Nov 02:00 EDT (06:00Z)
  assert.equal(E.easternOffsetMin(iso('2027-03-14T06:59:59Z')), -300);
  assert.equal(E.easternOffsetMin(iso('2027-03-14T07:00:00Z')), -240);
  assert.equal(E.easternOffsetMin(iso('2027-11-07T05:59:59Z')), -240);
  assert.equal(E.easternOffsetMin(iso('2027-11-07T06:00:00Z')), -300);
  // 2028 is a leap year: 12 Mar and 5 Nov
  assert.equal(E.easternOffsetMin(iso('2028-03-12T07:00:00Z')), -240);
  assert.equal(E.easternOffsetMin(iso('2028-11-05T06:00:00Z')), -300);
});

test('agrees with the platform time-zone database for every hour of two years', () => {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  for (let t = iso('2026-12-01T00:30:00Z'); t < iso('2028-12-31T00:00:00Z'); t += HOUR) {
    const p = Object.fromEntries(fmt.formatToParts(t).map(x => [x.type, x.value]));
    const n = E.netParts(t);
    assert.equal(n.h, +p.hour % 24, new Date(t).toISOString());
    assert.equal(n.d, +p.day);
  }
});

test('the broadcast day starts at 6:00 AM ET and is 23 or 25 hours on the DST days', () => {
  const day = d => net.dayIndexAt(iso(d + 'T17:00:00Z'));
  for (const d of ['2026-12-31', '2027-01-01', '2027-03-13', '2027-03-14', '2027-06-30', '2027-11-07', '2028-02-29']) {
    const n = day(d), s = net.dayStart(n), p = E.netParts(s);
    assert.equal(p.h, 6, d); assert.equal(p.mi, 0, d);
    assert.equal(net.dayIndexAt(s), n); assert.equal(net.dayIndexAt(s - 1), n - 1);
  }
  const len = d => net.dayStart(day(d) + 1) - net.dayStart(day(d));
  assert.equal(len('2027-03-13'), 23 * HOUR, 'spring forward happens inside the broadcast day of Sat 13 Mar');
  assert.equal(len('2027-11-06'), 25 * HOUR, 'fall back happens inside the broadcast day of Sat 6 Nov');
  assert.equal(len('2027-06-30'), 24 * HOUR);
  // before 6 AM belongs to the previous broadcast day
  assert.equal(net.dayIndexAt(iso('2027-01-02T10:59:00Z')), day('2027-01-01'));
});

// ------------------------------------------------------------ schedules
function checkSpan(num, a, b) {
  const slots = net.slotsBetween(num, a, b);
  assert.ok(slots.length, `${num}: something on the air`);
  assert.ok(slots[0].start <= a && slots[slots.length - 1].end >= b, `${num}: covers the span`);
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (i) assert.equal(s.start, slots[i - 1].end, `${num}: no gap or overlap at ${new Date(s.start).toISOString()}`);
    assert.ok(s.end > s.start);
    assert.equal((s.end - s.start) % (5 * MIN), 0, `${num}: slot on the 5-minute grid`);
    let at = s.start;
    for (const it of s.items) { assert.equal(it.start, at, `${num}: items back to back`); at = it.end; }
    assert.equal(at, s.end, `${num}: items fill the slot`);
    assert.ok(s.title, `${num}: every slot has a title`);
  }
  return slots;
}

test('every channel is continuous across DST, month, year and leap-day boundaries', () => {
  const spans = [
    ['2027-03-13T09:00:00Z', '2027-03-15T12:00:00Z'],   // spring forward
    ['2027-11-06T09:00:00Z', '2027-11-08T12:00:00Z'],   // fall back
    ['2027-12-31T04:00:00Z', '2028-01-01T16:00:00Z'],   // new year (ET midnight is 05:00Z)
    ['2028-02-28T10:00:00Z', '2028-03-01T14:00:00Z'],   // leap day
    ['2027-01-31T20:00:00Z', '2027-02-01T16:00:00Z'],   // month
  ];
  for (const num of nums) for (const [a, b] of spans) checkSpan(num, iso(a), iso(b));
});

test('shuffle channels: no programme crosses a broadcast-day boundary; programmes do run past midnight', () => {
  let pastMidnight = 0;
  for (const c of ed.channels.filter(c => c.strategy === 'shuffle' && numSet.has(c.num))) {
    for (const d of ['2027-03-13', '2027-03-14', '2027-04-02', '2027-11-06']) {
      const n = net.dayIndexAt(iso(d + 'T17:00:00Z')), slots = net.day(c, n);
      assert.equal(slots[0].start, net.dayStart(n));
      assert.equal(slots[slots.length - 1].end, net.dayStart(n + 1), `${c.num} ${d} ends exactly at 6 AM`);
      for (const s of slots) {
        const a = E.netParts(s.start), b = E.netParts(s.end - 1);
        if (a.d !== b.d && a.h >= 18) pastMidnight++;
      }
    }
  }
  assert.ok(pastMidnight > 0, 'midnight is not a boundary');
});

test('deterministic: two independent engines agree, and query order does not matter', () => {
  const other = create(manifest());
  const t0 = iso('2027-05-05T13:07:00Z');
  const sample = [];
  for (let k = 0; k < 60; k++) sample.push(t0 + k * 7919 * MIN);
  for (const num of nums) {
    const a = sample.map(t => JSON.stringify(net.nowAt(num, t)));
    const b = [...sample].reverse().map(t => JSON.stringify(other.nowAt(num, t))).reverse();
    assert.deepEqual(a, b, `channel ${num}`);
  }
});

test('tuning in mid-programme gives the live offset; a later tune-in is further along', () => {
  for (const num of nums) {
    const t = iso('2027-02-10T19:33:17Z');
    const a = net.nowAt(num, t), b = net.nowAt(num, t + 10000);
    assert.ok(a.item.start <= t && t < a.item.end);
    assert.equal(a.offset, (t - a.item.start) / 1000);
    if (b.item.start === a.item.start) assert.equal(b.offset, a.offset + 10);
  }
});

test('sequential channels loop their run exactly', () => {
  for (const c of ed.channels.filter(c => c.strategy === 'sequential' && numSet.has(c.num))) {
    const plan = net.seqPlan(ed, c);
    const t = ed.from + 3 * DAY + 12345678;
    const a = net.slotAt(c.num, t), b = net.slotAt(c.num, t + plan.total);
    assert.deepEqual(a.progs, b.progs, `${c.num}`);
    assert.equal(b.start - a.start, plan.total);
    // the first pass airs every programme once, in order
    // (slot by slot: a long run is more slots than slotsBetween walks for the guide)
    // (a run carried on from an earlier edition counts its loops from that edition's start)
    const e0 = c.epoch != null ? c.epoch : ed.from, L = e0 + Math.ceil((ed.from - e0) / plan.total) * plan.total;
    const first = [];
    for (let s = net.slotAt(c.num, L); s && s.start < L + plan.total; s = net.slotAt(c.num, s.end)) first.push(...s.progs);
    assert.deepEqual(first, c.seq, `${c.num} order`);
  }
});

test('years ahead costs no more than today (nothing is generated from the epoch)', () => {
  const fresh = create(manifest());
  const t1 = Date.now();
  for (const num of nums) fresh.nowAt(num, iso('2026-12-20T12:00:00Z'));
  const near = Date.now() - t1;
  const t2 = Date.now();
  for (const num of nums) fresh.nowAt(num, iso('2036-06-20T12:00:00Z'));
  const far = Date.now() - t2;
  assert.ok(far < Math.max(250, near * 4), `near ${near} ms, far ${far} ms`);
});

test('a full guide window (every channel, 3 hours) computes quickly once warm', () => {
  const t = iso('2027-08-08T22:00:00Z');
  for (const num of nums) net.slotsBetween(num, t - DAY, t + 2 * DAY);   // warm the day cache
  const t0 = performance.now();
  for (let k = 0; k < 20; k++) for (const num of nums) net.slotsBetween(num, t + k * 30 * MIN, t + k * 30 * MIN + 3 * HOUR);
  const ms = (performance.now() - t0) / 20;
  // the guide renders only the rows in view, so the budget is per channel
  // (v1: 40 ms for 48 channels); the scale tests cover thousands of channels
  assert.ok(ms / nums.length < 0.8, `${ms.toFixed(1)} ms per guide window for ${nums.length} channels`);
});

test('watershed: no horror on The Silver Screen between 6 AM and 9 PM ET', () => {
  const c = ed.channels.find(c => c.num === 101);
  const bit = 1 << M.tags.indexOf('horror');
  for (let d = 0; d < 21; d++) for (const s of net.day(c, net.dayIndexAt(ed.from) + 30 + d)) {
    const h = E.netParts(s.start).h;
    if (h >= 6 && h < 21) for (const p of s.progs) assert.ok(!(P(p)[4] & bit), `${P(p)[2]} at ${h}h`);
  }
});

test('events: Sunday westerns on Frontier Theater, Saturday cartoons on Family Theater', () => {
  const west = 1 << M.tags.indexOf('western'), toon = 1 << M.tags.indexOf('cartoon');
  const sun = net.dayIndexAt(iso('2027-01-10T17:00:00Z'));          // a Sunday
  const ws = net.day(ed.channels.find(c => c.num === 114), sun).filter(s => { const h = E.netParts(s.start).h; return h >= 10 && h < 21; });
  const wp = ws.flatMap(s => s.progs);
  assert.ok(wp.filter(p => P(p)[4] & west).length / wp.length > 0.9, 'Sunday daytime is westerns');
  assert.ok(ws.every(s => s.event === 'Sunday Western Marathon'));
  const sat = net.dayIndexAt(iso('2027-01-09T17:00:00Z'));          // a Saturday
  const fs_ = net.day(ed.channels.find(c => c.num === 401), sat).filter(s => { const h = E.netParts(s.start).h; return h >= 6 && h < 12; });
  const fp = fs_.flatMap(s => s.progs);
  assert.ok(fp.filter(p => P(p)[4] & toon).length / fp.length > 0.8, 'Saturday morning is cartoons');
});

test('no programme airs twice in one broadcast day on a shuffle channel', () => {
  for (const c of ed.channels.filter(c => c.strategy === 'shuffle' && numSet.has(c.num))) {
    const pool = new Set([...c.pool.f, ...c.pool.m, ...c.pool.s]);
    for (let d = 0; d < 7; d++) {
      const seen = new Set();
      for (const s of net.day(c, net.dayIndexAt(ed.from) + 100 + d)) for (const it of s.items) {
        if (it.p == null || it.part > 0 || !pool.has(it.p)) continue;
        if (s.kind === 'interlude') continue;
        // a relaxed pick can repeat only on a channel whose pool is under a day
        assert.ok(!seen.has(it.p) || (c.hours < 30 && c.repeatInDay), `${c.num}: ${P(it.p)[2]}`);
        seen.add(it.p);
      }
    }
  }
});

// ------------------------------------------------------------ editions
test('a new edition takes over at its broadcast-day boundary without disturbing the day before', () => {
  const m2 = manifest();
  const e1 = m2.editions[m2.editions.length - 1];
  const switchDay = net.dayIndexAt(iso('2027-04-01T17:00:00Z'));
  const from = net.dayStart(switchDay);
  const e2 = JSON.parse(JSON.stringify(e1));
  e2.id = 'test-next'; e2.version = '2.1'; e2.from = from;
  e2.channels = e2.channels.filter(c => c.num !== 213);                 // one channel retired
  for (const c of e2.channels) delete c.epoch;                           // and every run starts over
  m2.editions = [e1, e2];
  const n2 = create(m2);
  for (const num of nums) {
    // the day before the switch is identical to the single-edition schedule
    // (except the one slot a looping channel has on at the switch, which is cut short)
    const done = s => s.end <= from - 6 * HOUR;
    const before = net.slotsBetween(num, from - DAY, from - HOUR).filter(done).map(s => [s.start, s.end, s.progs.join()]);
    const before2 = n2.slotsBetween(num, from - DAY, from - HOUR).filter(done).map(s => [s.start, s.end, s.progs.join()]);
    assert.deepEqual(before2, before, `${num} unchanged before the switch`);
    if (num === 213) { assert.equal(n2.slotAt(num, from + HOUR), null); continue; }
    const s = n2.slotsBetween(num, from - 6 * HOUR, from + 6 * HOUR);
    for (let i = 1; i < s.length; i++) assert.equal(s[i].start, s[i - 1].end, `${num} continuous across the switch`);
    assert.ok(s.some(x => x.start === from), `${num}: something starts exactly at the switch`);
    assert.equal(n2.slotAt(num, from).edition, 'test-next');
    assert.notEqual(n2.slotAt(num, from - 1).edition, 'test-next');
    const cut = n2.slotAt(num, from - 1);
    assert.ok(cut.end <= from, `${num}: the old edition's last slot ends at the switch`);
  }
});

test('a sequential channel the new edition leaves as it was carries on across the change, uncut', () => {
  const m2 = manifest();
  const e1 = m2.editions[m2.editions.length - 1];
  const from = net.dayStart(net.dayIndexAt(iso('2027-04-01T17:00:00Z')));
  const e2 = JSON.parse(JSON.stringify(e1));
  e2.id = 'test-same'; e2.from = from;
  // what the build does when a run is unchanged: the loop is counted from where it began
  for (const c of e2.channels) if (c.strategy === 'sequential') c.epoch = c.epoch != null ? c.epoch : e1.from;
  m2.editions = [e1, e2];
  const n2 = create(m2);
  let checked = 0;
  for (const c of e2.channels.filter(c => c.strategy === 'sequential' && numSet.has(c.num))) {
    const a = net.slotsBetween(c.num, from - 6 * HOUR, from + 6 * HOUR).map(s => [s.start, s.end, s.progs.join()]);
    const b = n2.slotsBetween(c.num, from - 6 * HOUR, from + 6 * HOUR).map(s => [s.start, s.end, s.progs.join()]);
    assert.deepEqual(b, a, c.num + ': the same programmes at the same times on either side of the change');
    const at = n2.slotAt(c.num, from - 1);
    if (at.start < from && at.end > from) assert.ok(!at.cut, c.num + ': nothing is cut at the change');
    checked++;
  }
  assert.ok(checked > 0);
});
