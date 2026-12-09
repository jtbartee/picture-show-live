// Reading a video file's running time and codec without ffmpeg, for the home
// library scanner (tools/home/scan.mjs). Pure JavaScript, reading only the
// container's headers:
//
//   MP4 / M4V / MOV   the movie header (moov/mvhd) and the sample description's codec
//   Matroska / WebM   Segment Info (TimecodeScale, Duration) and each track's CodecID
//   AVI               the main AVI header (microseconds per frame x total frames)
//
// probe(path) -> { secs, container, codec, compat, why }
//   compat: 'browser'  plays in every current browser (H.264 or AV1 in MP4, WebM)
//           'limited'  plays in Chrome, Edge and Firefox but not every browser
//                      (Matroska with H.264/VP9/AV1, HEVC in MP4)
//           'none'     a browser cannot play it (AVI, WMV, MPEG-2...): convert it
// Compatibility is a technical finding only; it says nothing about what may be shown.
import fs from 'node:fs';
import path from 'node:path';

const MAX = 64 * 1024 * 1024;

function readAt(fd, pos, len) {
  const b = Buffer.alloc(len);
  const n = fs.readSync(fd, b, 0, len, pos);
  return n < len ? b.subarray(0, n) : b;
}

// ---------------------------------------------------------------- MP4 / MOV
function mp4(fd, size) {
  let pos = 0, moov = null;
  while (pos + 8 <= size) {
    const h = readAt(fd, pos, 16);
    if (h.length < 8) break;
    let len = h.readUInt32BE(0), head = 8;
    const type = h.toString('latin1', 4, 8);
    if (len === 1) { len = Number(h.readBigUInt64BE(8)); head = 16; }
    else if (len === 0) len = size - pos;
    if (len < head) break;
    if (type === 'moov') { if (len > MAX) return { why: 'movie header too large' }; moov = readAt(fd, pos, len); break; }
    pos += len;
  }
  if (!moov) return { why: 'no movie header (moov)' };
  const i = moov.indexOf('mvhd', 0, 'latin1');
  if (i < 0) return { why: 'no mvhd' };
  const v = moov[i + 4];
  const ts = v === 1 ? moov.readUInt32BE(i + 24) : moov.readUInt32BE(i + 16);
  const du = v === 1 ? Number(moov.readBigUInt64BE(i + 28)) : moov.readUInt32BE(i + 20);
  const codec = ['avc1', 'avc3', 'hvc1', 'hev1', 'av01', 'mp4v', 'vp09', 'mjpa', 'apcn', 'apch', 'jpeg'].find(c => moov.indexOf(c, 0, 'latin1') >= 0) || '';
  return { secs: ts ? du / ts : 0, codec };
}

// ---------------------------------------------------------------- Matroska / WebM
function vint(b, i, keepMarker) {
  const first = b[i];
  if (first === undefined) return null;
  let len = 1, mask = 0x80;
  while (len <= 8 && !(first & mask)) { len++; mask >>= 1; }
  if (len > 8 || i + len > b.length) return null;
  let v = keepMarker ? first : first & (mask - 1), allOnes = (first & (mask - 1)) === mask - 1;
  for (let k = 1; k < len; k++) { v = v * 256 + b[i + k]; if (b[i + k] !== 0xff) allOnes = false; }
  return { v, len, unknown: !keepMarker && allOnes };
}
function mkv(fd, size) {
  const b = readAt(fd, 0, Math.min(size, 4 * 1024 * 1024));
  let scale = 1e6, dur = 0;
  const codecs = [];
  const CONTAINERS = new Set([0x18538067, 0x1549a966, 0x1654ae6b, 0xae]);
  function walk(from, to) {
    let i = from;
    while (i < to) {
      const id = vint(b, i, true); if (!id) return;
      const sz = vint(b, i + id.len, false); if (!sz) return;
      const start = i + id.len + sz.len, end = sz.unknown ? to : Math.min(to, start + sz.v);
      if (CONTAINERS.has(id.v)) walk(start, end);
      else if (id.v === 0x2ad7b1) { scale = 0; for (let k = start; k < end; k++) scale = scale * 256 + b[k]; }
      else if (id.v === 0x4489) dur = end - start === 8 ? b.readDoubleBE(start) : end - start === 4 ? b.readFloatBE(start) : 0;
      else if (id.v === 0x86) codecs.push(b.toString('latin1', start, end));
      if (sz.unknown && !CONTAINERS.has(id.v)) return;
      i = end;
    }
  }
  walk(0, b.length);
  if (!dur) return { why: 'no duration in the Segment Info' };
  return { secs: dur * scale / 1e9, codec: codecs.find(c => c.startsWith('V_')) || codecs[0] || '' };
}

// ---------------------------------------------------------------- AVI
function avi(fd) {
  const b = readAt(fd, 0, 4096);
  const i = b.indexOf('avih', 0, 'latin1');
  if (i < 0) return { why: 'no AVI header' };
  const usPerFrame = b.readUInt32LE(i + 8), frames = b.readUInt32LE(i + 24);
  return { secs: usPerFrame * frames / 1e6, codec: 'avi' };
}

export const VIDEO_EXT = /\.(mp4|m4v|mov|mkv|webm|avi|wmv|flv|mpe?g|ts|m2ts|vob|3gp|ogv)$/i;

export function probe(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const magic = readAt(fd, 0, 12);
    let r, container;
    if (magic.toString('latin1', 4, 8) === 'ftyp' || ['mp4', 'm4v', 'mov'].includes(ext)) { container = ext === 'mov' ? 'mov' : 'mp4'; r = mp4(fd, size); }
    else if (magic.readUInt32BE(0) === 0x1a45dfa3) { container = ext === 'webm' ? 'webm' : 'mkv'; r = mkv(fd, size); }
    else if (magic.toString('latin1', 0, 4) === 'RIFF' && magic.toString('latin1', 8, 12) === 'AVI ') { container = 'avi'; r = avi(fd); }
    else return { secs: 0, container: ext, codec: '', compat: 'none', why: `a .${ext} file: no browser plays this container; convert it to MP4 (H.264)` };
    const secs = Math.round(r.secs || 0);
    const out = { secs, container, codec: r.codec || '', compat: compatOf(container, r.codec || ''), why: r.why || '' };
    if (!secs && !out.why) out.why = 'running time not found';
    if (out.compat === 'none' && !out.why) out.why = `${container} ${out.codec}: no browser plays this; convert it to MP4 (H.264)`;
    return out;
  } catch (e) {
    return { secs: 0, container: ext, codec: '', compat: 'none', why: 'unreadable: ' + e.message };
  } finally { if (fd !== undefined) fs.closeSync(fd); }
}

export function compatOf(container, codec) {
  const c = codec.toLowerCase();
  if (container === 'webm') return 'browser';
  if (container === 'mp4' || container === 'mov') {
    if (/hvc1|hev1/.test(c)) return 'limited';
    if (/apc|mjpa|jpeg/.test(c)) return 'none';
    return 'browser';
  }
  if (container === 'mkv') return /avc|vp8|vp9|av1|v_av1/.test(c) ? 'limited' : 'none';
  return 'none';
}
