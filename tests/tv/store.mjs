// Test helper: load a catalogue edition's files (tv/<edition>/) from disk, as the
// page loads them over the network, so a test can ask the engine anything.
import fs from 'node:fs';
const ROOT = new URL('../../', import.meta.url).pathname;
const json = f => JSON.parse(fs.readFileSync(ROOT + f, 'utf8'));

export function attachAll(net, { records = true, only = null } = {}) {
  for (const ed of net.editions) if (ed.store) {
    for (const c of ed.channels) if (c.ext && !c.loaded && (!only || only.has(c.num))) net.attach(ed.id, c.num, json(ed.store + 'c/' + (c.file || c.num) + '.json'));
    if (records) for (let k = 0; k * ed.chunk < ed.count; k++) net.addRecords(ed.id, k, json(ed.store + 'r/' + k + '.json'));
  }
  return net;
}
// one channel's pools, and the records of what it shows in [a, b)
export function attachChannel(net, num, a, b) {
  for (const ed of net.editions) if (ed.store && ed.byNum[num]?.ext && !ed.byNum[num].loaded) net.attach(ed.id, num, json(ed.store + 'c/' + (ed.byNum[num].file || num) + '.json'));
  const slots = net.slotsBetween(num, a, b);
  for (const s of slots) for (const k of net.chunksFor(s.edition, s.progs)) net.addRecords(s.edition, k, json(net.editionById(s.edition).store + 'r/' + k + '.json'));
  return slots;
}
export const readEligible = () => {
  const zlib = globalThis.process && fs.existsSync(ROOT + 'data/tv-eligible.json.gz');
  if (zlib) return import('node:zlib').then(z => JSON.parse(z.gunzipSync(fs.readFileSync(ROOT + 'data/tv-eligible.json.gz')).toString('utf8')));
  return Promise.resolve(json('data/tv-eligible.json'));
};
// a programme's record, loading its chunk from disk if need be
export function record(net, ed, p) {
  if (!ed.progs[p] && ed.store) { const k = Math.floor(p / ed.chunk); net.addRecords(ed.id, k, json(ed.store + 'r/' + k + '.json')); }
  return ed.progs[p];
}
