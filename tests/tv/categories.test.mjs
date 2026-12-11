// Guide categories and the opt-in Adult channel (version 5), on the built data.
//
//   node --test tests/tv/categories.test.mjs      (after classify.py and build-tv.mjs)
//
// A channel appears under every category that fits it -- its type, its band and
// what its programming is -- with one number, one id and one schedule. These read
// the real manifest, so they check the real line-up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { attachChannel, record } from './store.mjs';
import { CATEGORIES } from '../../tools/tv/channels.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const read = f => JSON.parse(fs.readFileSync(ROOT + f, 'utf8'));
const TV = createRequire(import.meta.url)(ROOT + 'src/js/tv/engine.js');
const MAN = read('data/tv-manifest.json');
const CLS = JSON.parse(zlib.gunzipSync(fs.readFileSync(ROOT + 'data/tv-classes.json.gz')).toString('utf8'));
const latest = MAN.editions[MAN.editions.length - 1];

// the page's reading of the published classes (src/js/35-tv.js, catsOf)
const K = MAN.classes, nums = TV.dec(K.nums, true), cm = TV.dec(K.cm), dm = TV.dec(K.dm);
const CATS = new Map(nums.map((n, i) => [n, new Set([...K.cats.filter((_, b) => cm[i] & (1 << b)), ...K.decades.filter((_, b) => dm[i] & (1 << b))])]));
const of = c => CATS.get(c.num) || new Set();
const series = name => latest.channels.find(c => c.type === 'series' && c.name === name);
// a programme's classification (tools/mature-audit.json via classify.py): the title's attributes,
// or those of the part of a multi-film item its own title matches
const classOf = r => {
  const m = r && CLS.mature[r[0]];
  if (!m) return null;
  const part = m.parts && m.parts.find(x => new RegExp(x.match, 'i').test(`${r[2]} ${r[5] || ''}`));
  return part ? { ...m, ...part } : m;
};

test('every channel of every edition has its categories, published once by number', () => {
  for (const ed of MAN.editions) for (const c of ed.channels) assert.ok(CATS.has(c.num), c.num + ' ' + c.name);
  assert.equal(new Set(nums).size, nums.length, 'one entry per channel number');
  assert.deepEqual(K.cats, CATEGORIES.filter(k => k.kind !== 'decade').map(k => k.id));
  for (const c of latest.channels) for (const id of of(c)) assert.ok(CATEGORIES.some(k => k.id === id), id);
});

test('animated series are under Animation, whatever their number or band', () => {
  for (const n of ['Dungeons & Dragons', 'Ren & Stimpy', 'Wacky Races (1968)', 'Danger Mouse', 'Count Duckula', 'Garfield and Friends',
                   'The Real Ghostbusters', 'Rugrats (1994)', 'Cowboy Bebop', 'Invader Zim', 'Looney Tunes', 'Popeye']) {
    const c = series(n);
    assert.ok(c, n + ' has a channel');
    assert.ok(of(c).has('anim'), n + ' is under Animation: ' + [...of(c)]);
    assert.ok(of(c).has('series'), n + ' is also under Television Series');
  }
  const anim = latest.channels.filter(c => of(c).has('anim'));
  assert.ok(anim.filter(c => c.type === 'series').length > 2000, 'thousands of animated series channels, not the eight of the 300 band');
  for (const n of [301, 302, 303]) assert.ok(of(latest.channels.find(c => c.num === n)).has('anim'), 'the animation band keeps its channels');
});

test('anime is under Anime and Animation; adult animation is not children’s programming', () => {
  for (const c of latest.channels) if (of(c).has('anime')) assert.ok(of(c).has('anim'), c.name);
  const bebop = of(series('Cowboy Bebop'));
  for (const id of ['series', 'anim', 'anime', 'scifi', 'd1990']) assert.ok(bebop.has(id), 'Cowboy Bebop: ' + id);
  const party = of(series('Ren & Stimpy Adult Party'));
  assert.ok(party.has('anim') && !party.has('family'), 'Ren & Stimpy Adult Party: Animation, not Kids & Family');
  assert.ok(latest.channels.filter(c => of(c).has('anim') && !of(c).has('family')).length > 1000, 'animation is not a synonym for children');
});

test('genres: science fiction, comedy, and channels in several categories at once', () => {
  assert.ok(of(series('The Twilight Zone (1959)')).has('scifi'), 'The Twilight Zone');
  assert.ok(of(series('Star Trek')).has('scifi'), 'Star Trek');
  for (const n of ['The Simpsons', 'Seinfeld', 'The Beverly Hillbillies', 'The Dick Van Dyke Show', 'Fawlty Towers']) assert.ok(of(series(n)).has('comedy'), n + ' is a comedy');
  for (const c of latest.channels) if (c.type === 'series') assert.ok(!of(c).has('classic'), c.name + ': Classic Cinema is films, not television');
  const dnd = of(series('Dungeons & Dragons'));
  for (const id of ['series', 'anim', 'd1980']) assert.ok(dnd.has(id), 'Dungeons & Dragons: ' + id);
  assert.ok(latest.channels.filter(c => of(c).size >= 4).length > 1000, 'many channels belong to four or more categories');
});

test('a channel keeps its one number, id and schedule; categories only add where it is listed', () => {
  const prev = MAN.editions.length > 1 ? MAN.editions[MAN.editions.length - 2] : null;
  if (!prev) return;
  const now = new Map(latest.channels.map(c => [c.id, c]));
  const net = TV.create(MAN), old = TV.create({ ...MAN, editions: [{ ...prev, from: prev.from }] });
  const ped = net.editions[0];
  for (const c of prev.channels) {
    if (now.has(c.id)) { assert.equal(now.get(c.id).num, c.num, c.id + ' keeps its number'); continue; }
    // the only channels that may leave: series made (all but two programmes) of films classified for no general channel
    assert.equal(c.type, 'series', c.name + ' left the line-up');
    const items = Array.from({ length: c.range[1] }, (_, i) => classOf(record(net, ped, c.range[0] + i)));
    assert.ok(items.filter(a => !a || a.channel === 'genre').length < 3, c.name + ' left with programmes for a general channel');
  }
  assert.equal(new Set(latest.channels.map(c => c.num)).size, latest.channels.length, 'no channel twice');
  // the schedules carry on: the same programmes, at the same times, on either side of the change, on every
  // channel whose programming is unchanged (a series that carries on, a shuffle channel with the same pools)
  const t = latest.from + 864e5;
  const carried = latest.channels.filter(c => c.strategy === 'sequential' && c.epoch != null);
  assert.ok(carried.length > 9000, carried.length + ' sequential channels carry on');
  const shuffles = latest.channels.filter(c => c.strategy === 'shuffle' && c.num !== 818 && fs.existsSync(ROOT + prev.store + 'c/' + c.num + '.json')
    && fs.readFileSync(ROOT + prev.store + 'c/' + c.num + '.json', 'utf8') === fs.readFileSync(ROOT + latest.store + 'c/' + c.num + '.json', 'utf8'));
  const sample = [...carried.filter((_, i) => i % 1500 === 0), ...shuffles.slice(0, 4)].map(c => c.num);
  assert.ok(sample.length >= 8);
  const sig = (n, slots) => slots.map(s => [s.start, s.end, s.progs.map(p => record(n, n.editionAt(s.start), p)[0]).join()]);
  for (const num of sample) {
    const a = attachChannel(net, num, t, t + 864e5), b = attachChannel(old, num, t, t + 864e5);
    assert.deepEqual(sig(net, a), sig(old, b), 'channel ' + num + ' is unchanged');
  }
});

test('every programme airs only where its classification puts it: 818, an adult series channel, or the general channels', () => {
  const net = TV.create(MAN), ed = net.editions[net.editions.length - 1];
  let checked = 0, classified = 0;
  for (const c of latest.channels) {
    let ids;
    if (c.range) ids = Array.from({ length: c.range[1] }, (_, i) => c.range[0] + i);
    else if (c.seqx) ids = TV.dec(c.seqx);
    else {
      const d = JSON.parse(fs.readFileSync(ROOT + latest.store + 'c/' + c.num + '.json', 'utf8'));
      ids = d.ids ? TV.dec(d.ids, true) : TV.dec(d.seqx);
      if (d.lanes) for (const L of Object.values(d.lanes)) for (const p of TV.dec(L.ids, true)) ids.push(p);
    }
    for (const p of ids) {
      const r = record(net, ed, p), a = classOf(r); checked++;
      if (!a) continue;
      classified++;
      const what = `${c.num} ${c.name}: ${r[0]} (${a.cls}, channel ${a.channel})`;
      assert.notEqual(a.cls, 'withheld', what);
      if (c.num === 818) assert.equal(a.channel, '818', what);
      else if (c.adult) assert.ok(a.channel === 'series' && a.cls === 'adult-documentary', what);
      else assert.equal(a.channel, 'genre', what);
    }
  }
  assert.ok(checked > 700000, checked + ' programme memberships checked');
  assert.ok(classified > 500, classified + ' of them classified');
});

test('category counts are channels, counted once each, from the line-up on the air', () => {
  for (const k of CATEGORIES) {
    const members = latest.channels.filter(c => of(c).has(k.id));
    assert.equal(new Set(members.map(c => c.num)).size, members.length, k.id + ': no channel twice');
  }
  const total = latest.channels.length;
  const sum = CATEGORIES.filter(k => k.kind !== 'decade').reduce((a, k) => a + latest.channels.filter(c => of(c).has(k.id)).length, 0);
  assert.ok(sum > total, 'categories overlap, so their counts add up to more than the channels');
  // candidates that are not on the air are in no category
  const dir = read('tv-directory.json');
  for (const r of dir.series.filter(r => r[3] !== 'on').slice(0, 50)) assert.ok(!latest.channels.some(c => c.name === r[0] && c.type === 'series'), r[0]);
});

test('the Adult channel: one opt-in channel on the ordinary engine, adult cinema only, never explicit', () => {
  const adult = latest.channels.filter(c => c.adult);
  // 818, and the dedicated channels of documentary series for adults (Real Sex), behind the same choice
  for (const c of adult) if (c.num !== 818) assert.ok(c.type === 'series' && /documentary series for adults/.test(c.desc), c.name);
  assert.ok(adult.some(c => c.name === 'Real Sex' && c.num === 7229), 'Real Sex keeps channel 7229, behind 18+');
  const a = adult.find(c => c.num === 818);
  assert.deepEqual([a.num, a.name, a.type, a.strategy], [818, 'Adult', 'specialty', 'shuffle']);
  assert.ok(of(a).has('adult') && !of(a).has('family'));
  for (const c of latest.channels) if (!c.adult) assert.ok(!of(c).has('adult'), c.name + ' is not under Adult');
  // it broadcasts continuously from its pool, like any shuffle channel
  const net = TV.create(MAN), t0 = latest.from + 3600e3;
  const slots = attachChannel(net, 818, t0, t0 + 2 * 864e5);
  assert.ok(slots.length > 20);
  for (let i = 1; i < slots.length; i++) assert.equal(slots[i].start, slots[i - 1].end, 'no gaps');
  const ed = net.editionAt(t0);
  // the channel's own programmes (an interlude is the network's shared filler, the same on every channel)
  const items = new Set(), filler = new Set(ed.filler);
  for (const s of slots) for (const p of s.progs) {
    if (s.kind === 'interlude') { assert.ok(filler.has(p), 'an interlude is network filler'); continue; }
    const r = record(net, ed, p); if (r) items.add(r[0]);
  }
  assert.ok(items.size > 10);
  for (const id of items) {
    const m = CLS.mature[id];
    assert.ok(m && (m.channel === '818' || (m.parts || []).some(x => x.channel === '818')), id + ' is classified for 818 (' + (m && m.cls) + ')');
  }
  // its whole pool: Emmanuelle, nothing explicit or excluded
  const pool = JSON.parse(fs.readFileSync(ROOT + latest.store + 'c/818.json', 'utf8'));
  const ids = TV.dec(pool.ids, true).map(p => record(net, ed, p)[0]);
  assert.ok(ids.includes('emmanuelle-1974-sylvia-kristel-film'), 'Emmanuelle (1974) is on the Adult channel');
  for (const id of ids) assert.ok(!['explicit', 'excluded', 'withheld'].includes(CLS.mature[id]?.tier) || (CLS.mature[id].parts || []).length, id);
  assert.ok(a.count >= 100 && a.hours >= 100, `${a.count} programmes, ${a.hours} h`);
});

test('Kids & Family channels schedule no mature film', () => {
  const net = TV.create(MAN), ed = net.editions[net.editions.length - 1];
  for (const c of latest.channels.filter(c => c.num >= 400 && c.num < 500)) {
    const f = JSON.parse(fs.readFileSync(ROOT + latest.store + 'c/' + c.num + '.json', 'utf8'));
    for (const p of TV.dec(f.ids, true)) { const r = record(net, ed, p), a = classOf(r); assert.ok(!a || a.rating === 'general' && a.cls !== 'adult-cinema', c.num + ': ' + r[0]); }
  }
});
