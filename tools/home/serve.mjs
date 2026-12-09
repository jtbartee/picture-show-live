#!/usr/bin/env node
// Home television, step 3: play your own network on this computer.
//
//   node tools/home/serve.mjs [--home=~/.picture-show/home] [--port=8740] [--lan]
//
// Serves Picture Show (this repository's index.html) with the TV Guide switched
// to the network built from your library (node tools/tv/build-tv.mjs --home=...),
// and streams the library's files to the page with byte ranges so the live
// offset can be joined.
//
// Private by default: it listens on 127.0.0.1, so only this computer can watch.
// --lan listens on every interface for the other devices in your household.
// Never expose it to the internet: it is for private household viewing, and
// it has no accounts or passwords.
//
// Only files inside the scanned library with a video extension are served;
// any other path, and anything outside the library, is refused.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIDEO_EXT } from './probe.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const HOME = path.resolve(String(args.home || '~/.picture-show/home').replace(/^~(?=$|\/)/, os.homedir()));
const PORT = +(args.port || 8740);
const HOST = args.lan ? '0.0.0.0' : '127.0.0.1';

const need = f => { const p = path.join(HOME, f); if (!fs.existsSync(p)) { console.error(`missing ${p}: run tools/home/scan.mjs, then tools/tv/build-tv.mjs --home=${HOME}`); process.exit(2); } return p; };
let LIB = null, LIB_ROOT = '';
const TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.ogv': 'video/ogg' };

// The page, with the public network's programme replaced by the home one. Read
// per request so a rebuild shows up on the next reload.
function page() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const tv = fs.readFileSync(path.join(HOME, 'tv-manifest.json'), 'utf8').replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const a = html.indexOf('<script id="tvdata">'), b = a < 0 ? -1 : html.indexOf('</script>', a);
  const tag = '<script id="tvdata">window.PICTURE_SHOW_TV_DATA=' + tv + ';</script>';
  if (a < 0) return html.replace('<script>\n(function(){', tag + '\n<script>\n(function(){');
  return html.slice(0, a) + tag + html.slice(b + '</script>'.length);
}

function sendFile(req, res, file, type) {
  const size = fs.statSync(file).size;
  const head = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', date: new Date().toUTCString() };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m) {
    let a = m[1] === '' ? size - +m[2] : +m[1], b = m[1] !== '' && m[2] !== '' ? +m[2] : size - 1;
    if (a > b || a >= size) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
    b = Math.min(b, size - 1);
    res.writeHead(206, { ...head, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file, { start: a, end: b }).pipe(res);
  } else {
    res.writeHead(200, { ...head, 'content-length': size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  }
}

export function resolveMedia(root, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath.replace(/^\/media\//, '')); } catch { return null; }
  if (!rel || rel.includes('\0') || !VIDEO_EXT.test(rel)) return null;
  const abs = path.resolve(root, rel);
  if (!(abs + '').startsWith(root + path.sep)) return null;
  let real;
  try { real = fs.realpathSync(abs); } catch { return null; }
  // a symlink may point anywhere the owner chose to link, but the request may not climb out
  if (!fs.statSync(real).isFile()) return null;
  return real;
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/' || u.pathname === '/index.html') {
      const body = page();
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', date: new Date().toUTCString() });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (u.pathname === '/tv-directory.json') return sendFile(req, res, path.join(HOME, 'tv-directory.json'), 'application/json');
    if (u.pathname.startsWith('/media/')) {
      const f = resolveMedia(LIB_ROOT, u.pathname);
      if (!f) { res.writeHead(404); return res.end('not found'); }
      return sendFile(req, res, f, TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream');
    }
  } catch (e) { res.writeHead(500); return res.end('error'); }
  res.writeHead(404); res.end('not found');
});

if (import.meta.url === `file://${process.argv[1]}`) {
  LIB = JSON.parse(fs.readFileSync(need('library.json'), 'utf8'));
  LIB_ROOT = fs.realpathSync(LIB.root);
  need('tv-manifest.json');
  server.listen(PORT, HOST, () => {
    console.log(`Home television: "${LIB.name}", ${LIB.files} files in ${LIB_ROOT}`);
    console.log(`  http://${HOST === '0.0.0.0' ? os.hostname() : 'localhost'}:${PORT}/#/tv`);
    if (args.lan) console.log('  listening on your home network (--lan). Do not forward this port to the internet.');
  });
}
