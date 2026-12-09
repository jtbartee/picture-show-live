// The channel registry: stable channel numbers for Picture Show Television.
// Numbers are stable: a channel keeps its number for good, keyed by its id (a
// series' id is its canonical series key, not its display name). Configured
// channels take the number channels.mjs gives them; a new series channel takes
// the next free number from 1001, then 10001 (a generated mixed-media channel from 9001)
// in alphabetical order of the new ones, so
// adding a series never renumbers another. Numbers are never reused, and a
// channel that changed number keeps its old one as an alias.
//
// lineup: [{ cfg: { id, num, name, type, was }, active, why }], in the order new
// series should be numbered (alphabetical). Sets cfg.num on every series channel
// that has or gets a number, and returns the registry to save.
const AUTO = new Set(['series', 'mix']);   // numbered by the registry, never configured

export function assignNumbers(lineup, REGISTRY, TODAY) {
  const reg = { version: 1, _comment: REGISTRY._comment || 'Stable channel numbers (tools/tv/build-tv.mjs). Do not edit numbers by hand: a number, once given, belongs to that channel for good.',
    channels: structuredClone(REGISTRY.channels || {}), aliases: { ...(REGISTRY.aliases || {}) } };
  const taken = new Set(Object.values(reg.channels).map(r => r.num));
  for (const ch of lineup) {
    const c = ch.cfg, r = reg.channels[c.id];
    if (!AUTO.has(c.type)) {
      if (r && r.num !== c.num) reg.aliases[r.num] = c.num;
      for (const w of c.was || []) reg.aliases[w] = c.num;
      reg.channels[c.id] = { num: c.num, name: c.name, since: r?.since || TODAY };
      taken.add(c.num);
    } else if (r) c.num = r.num;
  }
  // generated channels: series from 1001 to 8999, then (the catalogue holds more
  // series than that range) from 10001 to 99999; generated mixed-media channels
  // from 9001 to 9999
  for (const [type, ranges] of [['series', [[1000, 8999], [10000, 99999]]], ['mix', [[9000, 9999]]]]) {
    let r = 0, [lo, hi] = ranges[0];
    let next = Math.max(lo, ...[...taken].filter(n => n >= lo && n <= hi)) + 1;
    for (const ch of lineup) if (ch.cfg.type === type && !ch.cfg.num && ch.active) {
      while (taken.has(next)) next++;
      while (next > hi && r + 1 < ranges.length) {
        [lo, hi] = ranges[++r];
        next = Math.max(lo, ...[...taken].filter(n => n >= lo && n <= hi)) + 1;
        while (taken.has(next)) next++;
      }
      if (next > hi) throw new Error(`no ${type} channel numbers left`);
      ch.cfg.num = next; taken.add(next);
      reg.channels[ch.cfg.id] = { num: next, name: ch.cfg.name, since: TODAY };
    }
  }
  for (const ch of lineup) if (AUTO.has(ch.cfg.type) && reg.channels[ch.cfg.id]) {
    const r = reg.channels[ch.cfg.id];
    r.name = ch.cfg.name;
    if (ch.active) delete r.off; else r.off = ch.why;
  }
  for (const [id, r] of Object.entries(reg.channels)) if (!lineup.some(ch => ch.cfg.id === id)) r.off = r.off || 'no longer in the lineup';
  for (const k of Object.keys(reg.aliases)) if (lineup.some(ch => ch.cfg.num === +k && ch.active)) delete reg.aliases[k];
  return reg;
}
