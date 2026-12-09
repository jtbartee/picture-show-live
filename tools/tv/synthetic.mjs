// SYNTHETIC channel line-ups for scale testing. Nothing here is broadcast or
// committed: tests build these in memory from the real manifest to see how the
// engine and the guide behave with hundreds or thousands of channels.
//
// synthesize(manifest, n) returns a copy of the manifest whose newest edition
// has exactly n channels: the real ones, then copies of them numbered from
// 2000 (and on past 9999 never: n is capped at 7,000), each marked
// `synthetic: true` and named "Synthetic NNNN", so they can never be mistaken
// for production channels. Copies keep a real channel's programme pool and
// strategy, with their own seed, so each one computes its own schedule.
export function synthesize(M, n) {
  if (n > 7000) throw new Error('at most 7,000 synthetic channels (numbers 2000-8999)');
  const last = M.editions[M.editions.length - 1];
  const real = last.channels;
  const channels = real.slice(0, n).map(c => ({ ...c }));
  for (let i = 0; channels.length < n; i++) {
    const src = real[i % real.length], num = 2000 + i;
    channels.push({ ...src, num, id: 'synthetic:' + num, seed: 'synthetic:' + num, synthetic: true,
      name: 'Synthetic ' + num, short: 'Synthetic ' + num, desc: 'A synthetic test channel (a copy of ' + src.name + '). Not a real channel.',
      cat: src.cat, was: undefined, series: undefined });
  }
  // one edition, in force from the start, so the line-up is live whatever the clock says
  const ed = { ...last, id: 'synthetic-' + n, from: M.editions[0].from, channels };
  return { ...M, aliases: {}, editions: [ed] };
}
