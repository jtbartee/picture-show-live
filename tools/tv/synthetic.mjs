// SYNTHETIC channel line-ups for scale testing. Nothing here is broadcast or
// committed: tests build these in memory from the real manifest to see how the
// engine and the guide behave with hundreds or thousands of channels.
//
// synthesize(manifest, n) returns a copy of the manifest whose newest edition
// has exactly n channels: an even sample of the real ones, then copies of them numbered from
// 100000 (above any real channel), each marked `synthetic: true` and named
// "Synthetic NNNN", so they can never be mistaken for production channels.
// Copies keep a real channel's programme pool and strategy, with their own
// seed, so each one computes its own schedule; a copy of a channel whose pools
// are a file of a catalogue edition reads the same file (`file`).
export function synthesize(M, n) {
  const last = M.editions[M.editions.length - 1];
  const real = last.channels;
  // an even sample of the real line-up, so a small line-up has the real mix of
  // configured, series and generated channels rather than the first n
  const step = Math.max(1, real.length / n), channels = [];
  for (let i = 0; channels.length < Math.min(n, real.length); i++) channels.push({ ...real[Math.floor(i * step)] });
  for (let i = 0; channels.length < n; i++) {
    const src = real[i % real.length], num = 100000 + i;
    channels.push({ ...src, num, id: 'synthetic:' + num, seed: 'synthetic:' + num, synthetic: true, file: src.ext ? (src.file || src.num) : undefined,
      name: 'Synthetic ' + num, short: 'Synthetic ' + num, desc: 'A synthetic test channel (a copy of ' + src.name + '). Not a real channel.',
      cat: src.cat, was: undefined, series: undefined, pool: undefined, loaded: undefined, seq: undefined, lanes: undefined });
  }
  // one edition, in force from the start, so the line-up is live whatever the clock says
  const ed = { ...last, id: 'synthetic-' + n, from: M.editions[0].from, channels };
  return { ...M, aliases: {}, editions: [ed] };
}
