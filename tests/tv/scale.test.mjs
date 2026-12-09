// Scale: the engine with 100, 500, 1,000 and 5,000 channels.
//
// The line-ups are SYNTHETIC (tools/tv/synthetic.mjs): copies of the real
// channels with numbers from 2000, built in memory and never written out. They
// measure cost; they say nothing about what the real catalogue can fill. The
// browser side of the same check is tools/tvscale.mjs.
//
//   node --test tests/tv/scale.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { synthesize } from '../../tools/tv/synthetic.mjs';
import { attachAll } from './store.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const E = createRequire(import.meta.url)(ROOT + 'src/js/tv/engine.js');
const M = JSON.parse(fs.readFileSync(ROOT + 'data/tv-manifest.json', 'utf8'));
const HOUR = 3600e3, DAY = 864e5;
const T = Date.UTC(2027, 2, 14, 2, 30);        // a DST-change night, for good measure

test('synthetic channels are never in the committed manifest', () => {
  for (const ed of M.editions) for (const c of ed.channels) {
    assert.ok(!c.synthetic && !/^synthetic:/.test(c.id) && !/^Synthetic /.test(c.name), c.num + ' looks synthetic');
    assert.ok(c.num < 2000 || c.type === 'series' || (c.type === 'mix' && c.num >= 9000), c.num + ': 2000+ is only ever a series or generated-mix number');
    assert.ok(c.num < 100000, c.num + ': 100000 and up is only ever synthetic');
  }
});

for (const n of [100, 500, 1000, 5000]) {
  test(`${n} channels: distinct numbers, a schedule for every one, and a guide window in budget`, () => {
    const S = synthesize(M, n);
    const ed = S.editions[0];
    assert.equal(ed.channels.length, n);
    assert.equal(new Set(ed.channels.map(c => c.num)).size, n, 'numbers are distinct');
    // a catalogue edition's pool files are loaded first, as the page loads them before it schedules a channel
    const net = attachAll(E.create(S), { records: false });
    assert.equal(net.channelsAt(T).length, n);

    // what is on now, on every channel, from cold: what the guide's search and the
    // Now & Next list need. Budget: 3 ms a channel on average.
    let t0 = performance.now();
    for (const c of ed.channels) assert.ok(net.nowAt(c.num, T), c.num + ' has something on');
    const cold = performance.now() - t0;
    assert.ok(cold / n < 3, `${(cold / n).toFixed(2)} ms a channel cold (${cold.toFixed(0)} ms for ${n})`);

    // the grid draws only the rows in view: fifteen rows, three hours, warm
    const rows = ed.channels.slice(Math.floor(n / 2), Math.floor(n / 2) + 15);
    for (const c of rows) net.slotsBetween(c.num, T - HOUR, T + 4 * HOUR);
    t0 = performance.now();
    for (let k = 0; k < 10; k++) for (const c of rows) net.slotsBetween(c.num, T + k * 1800e3, T + k * 1800e3 + 3 * HOUR);
    const win = (performance.now() - t0) / 10;
    assert.ok(win < 15, `${win.toFixed(2)} ms for a visible guide window`);

    // deterministic at scale: a second engine agrees on a sample
    const net2 = attachAll(E.create(S), { records: false });
    for (const c of ed.channels.filter((_, i) => i % Math.ceil(n / 25) === 0)) {
      const a = net.slotsBetween(c.num, T, T + DAY).map(s => s.start + ':' + s.progs.join(','));
      const b = net2.slotsBetween(c.num, T, T + DAY).map(s => s.start + ':' + s.progs.join(','));
      assert.deepEqual(a, b, c.num + ' agrees');
    }
    console.log(`  ${n} channels: ${cold.toFixed(0)} ms cold for every channel's programme on now (${(cold / n).toFixed(2)} ms each); ` +
      `${win.toFixed(2)} ms for a 15-row, 3-hour guide window`);
  });
}
