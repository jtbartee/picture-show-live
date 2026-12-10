// Home television (tools/home/): scanning a personal library, probing files,
// and serving only what is inside it.
//
//   node --test tests/tv/home.test.mjs
//
// The library here is SYNTHETIC: links to the 3-hour test fixture under made-up
// names, in a temporary folder that is deleted afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parsePath, scan, seriesKey, adultOf } from '../../tools/home/scan.mjs';
import { probe, compatOf } from '../../tools/home/probe.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const FIX = path.join(ROOT, 'tests/fixtures/broadcast-3h.mp4');

test('file names: series, season, episode and title; films by title and year', () => {
  const e = parsePath('The Show/Season 2/The Show - S02E05 - The Long Day.mkv');
  assert.deepEqual([e.kind, e.series, e.se, e.ep, e.title], ['episode', 'The Show', 2, 5, 'The Long Day']);
  const d = parsePath('Shows/Some.Show.S01E10E11.720p.WEB-DL.mp4');
  assert.deepEqual([d.series, d.se, d.ep, d.ep2], ['Some Show', 1, 10, 11]);
  const x = parsePath('Old Show/1x04 Pilot Again.avi');
  assert.deepEqual([x.series, x.se, x.ep], ['Old Show', 1, 4]);
  const s = parsePath('Cartoon Hour/Season 1/03 - Picnic.mp4');
  assert.deepEqual([s.kind, s.series, s.se, s.ep, s.title], ['episode', 'Cartoon Hour', 1, 3, 'Picnic']);
  const sp = parsePath('Cartoon Hour/Specials/Holiday Special.mp4');
  assert.deepEqual([sp.series, sp.se], ['Cartoon Hour', 0]);
  const f = parsePath('Movies/Night Ride (1999)/Night.Ride.1999.1080p.BluRay.x264.mp4');
  assert.deepEqual([f.kind, f.title, f.year], ['film', 'Night Ride', 1999]);
  assert.equal(seriesKey('The Show & Friends'), seriesKey('show and friends'));
});

test('probe: running time and codec from the container, and what a browser can play', () => {
  const p = probe(FIX);
  assert.equal(p.secs, 10801);
  assert.equal(p.compat, 'browser');
  assert.equal(compatOf('mkv', 'V_MPEG4/ISO/AVC'), 'limited');
  assert.equal(compatOf('mp4', 'hvc1'), 'limited');
  assert.equal(compatOf('avi', 'avi'), 'none');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-probe-'));
  try {
    fs.writeFileSync(path.join(dir, 'x.wmv'), 'not a video');
    assert.equal(probe(path.join(dir, 'x.wmv')).compat, 'none');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

function library() {
  const L = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-lib-'));
  const put = rel => { fs.mkdirSync(path.dirname(path.join(L, rel)), { recursive: true }); fs.symlinkSync(FIX, path.join(L, rel)); };
  for (const e of ['01', '02', '03']) put(`Our Show/Season 1/Our Show - S01E${e} - Part ${e}.mp4`);
  put('Our Show/Season 1/Our.Show.S01E02.copy.mp4');          // a second copy of an episode
  put('Films/Night Ride (1999)/Night Ride (1999).mp4');
  put('Films/Summer Trip (2004).mp4');
  fs.writeFileSync(path.join(L, 'Films/broken.avi'), 'RIFF....AVI ');
  fs.writeFileSync(path.join(L, 'Films/Night Ride (1999)/movie.nfo'), '<movie><genre>Thriller</genre><year>1999</year></movie>');
  return L;
}

test('scan: series and films, duplicate episodes, unplayable files listed but not scheduled, every file authorized for the household', () => {
  const L = library();
  try {
    const r = scan(L, { name: 'Test' });
    const ser = r.audit.series.find(s => s.id === 'our show');
    assert.equal(ser.episodes, 3);
    assert.equal(ser.dup_episodes, 1);
    const titles = r.eligible.titles;
    assert.ok(titles.every(t => t.path === 'personal-library'));
    assert.equal(titles.find(t => t.kind === 'episodes').progs.length, 3);
    assert.ok(titles.some(t => t.kind === 'single' && t.title === 'Night Ride' && t.year === 1999 && t.cats.includes('thriller')));
    assert.ok(!titles.some(t => /broken/.test(t.f || '')), 'an unplayable file is not scheduled');
    assert.ok(r.audit.files.find(f => /broken/.test(f.path)).why, 'and says why');
    assert.equal(r.candidates.series.length, 1);
    assert.ok(r.candidates.series[0].established === 3, 'household context: the personal-library pathway');
  } finally { fs.rmSync(L, { recursive: true, force: true }); }
});

test('home build: the same generation and scheduling, written outside the repository', () => {
  const L = library(), H = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-home-'));
  try {
    execFileSync('node', [path.join(ROOT, 'tools/home/scan.mjs'), L, '--out=' + H, '--name=Test']);
    execFileSync('node', [path.join(ROOT, 'tools/tv/build-tv.mjs'), '--home=' + H, '--days=3'], { stdio: 'pipe' });
    const M = JSON.parse(fs.readFileSync(path.join(H, 'tv-manifest.json'), 'utf8'));
    assert.equal(M.home.library, 'Test');
    const ed = M.editions[M.editions.length - 1];
    assert.ok(ed.channels.some(c => c.type === 'series' && c.name === 'Our Show' && c.num >= 1001));
    assert.ok(ed.progs.every(p => !/^https?:/.test(p[5]) && fs.existsSync(path.join(L, p[5]))), 'every file is in the library');
    const dir = JSON.parse(fs.readFileSync(path.join(H, 'tv-directory.json'), 'utf8'));
    assert.equal(dir.series.length, 1);
    // refuses to write a personal library into the repository
    assert.throws(() => execFileSync('node', [path.join(ROOT, 'tools/home/scan.mjs'), L, '--out=' + path.join(ROOT, 'data/home')], { stdio: 'pipe' }));
  } finally { fs.rmSync(L, { recursive: true, force: true }); fs.rmSync(H, { recursive: true, force: true }); }
});

test('home adult media: the owner marks it, it goes only to the Adult channel, and --no-adult leaves it out', () => {
  assert.equal(adultOf('/x', 'Adult/Some Film (1990).mp4', {}), 'explicit');
  assert.equal(adultOf('/x', 'Movies/Erotica/Film.mp4', {}), 'erotic');
  assert.equal(adultOf('/x', 'Movies/Film.mp4', { genres: ['Drama', 'Erotic Thriller'] }), 'erotic');
  assert.equal(adultOf('/x', 'Movies/Film.mp4', { rating: 'NC-17' }), 'rated');
  assert.equal(adultOf('/x', 'Movies/Film.mp4', { rating: 'Rated R', genres: ['Drama'] }), '', 'an R rating is not adult');
  assert.equal(adultOf('/x', 'Adulthood (2008)/Adulthood.mp4', {}), '', 'only a folder named exactly for it');
  const L = library(), H = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-home-'));
  const put = rel => { fs.mkdirSync(path.dirname(path.join(L, rel)), { recursive: true }); fs.symlinkSync(FIX, path.join(L, rel)); };
  for (const f of ['One (1981)', 'Two (1982)', 'Three (1983)']) put(`Adult/${f}.mp4`);
  try {
    const r = scan(L, { name: 'Test' });
    assert.equal(r.eligible.titles.filter(t => t.mature === 'explicit').length, 3);
    const off = scan(L, { name: 'Test', noAdult: true });
    assert.equal(off.eligible.titles.filter(t => t.mature).length, 0, '--no-adult schedules none of it');
    execFileSync('node', [path.join(ROOT, 'tools/home/scan.mjs'), L, '--out=' + H, '--name=Test']);
    execFileSync('node', [path.join(ROOT, 'tools/tv/build-tv.mjs'), '--home=' + H, '--days=3'], { stdio: 'pipe' });
    const M = JSON.parse(fs.readFileSync(path.join(H, 'tv-manifest.json'), 'utf8'));
    const ed = M.editions[M.editions.length - 1];
    const adult = ed.channels.find(c => c.num === 818);
    assert.ok(adult && adult.adult === 1 && adult.name === 'Adult', 'the home Adult channel');
    const adultFiles = new Set(ed.progs.filter(p => /^Adult\//.test(p[5])).map((p, i) => p[0]));
    assert.equal(adultFiles.size, 3);
    const idx = new Map(ed.progs.map((p, i) => [i, p]));
    for (const c of ed.channels) if (c.num !== 818) {
      const ids = c.pool ? [...c.pool.f, ...c.pool.m, ...c.pool.s] : c.seq || [];
      assert.ok(ids.every(i => !/^Adult\//.test(idx.get(i)[5])), c.name + ' carries no adult media');
    }
  } finally { fs.rmSync(L, { recursive: true, force: true }); fs.rmSync(H, { recursive: true, force: true }); }
});

test('the home server serves only video files inside the library', async () => {
  const { resolveMedia } = await import('../../tools/home/serve.mjs');
  const L = fs.realpathSync(library());
  try {
    assert.ok(resolveMedia(L, '/media/' + encodeURIComponent('Films/Summer Trip (2004).mp4')));
    assert.equal(resolveMedia(L, '/media/..%2F..%2Fetc%2Fpasswd'), null);
    assert.equal(resolveMedia(L, '/media/' + encodeURIComponent('../outside.mp4')), null);
    assert.equal(resolveMedia(L, '/media/' + encodeURIComponent('Films/Night Ride (1999)/movie.nfo')), null, 'not a video');
    assert.equal(resolveMedia(L, '/media/%E0%A4%A'), null, 'malformed');
  } finally { fs.rmSync(L, { recursive: true, force: true }); }
});
