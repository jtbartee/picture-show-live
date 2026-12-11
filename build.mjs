import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
const ROOT = path.dirname(new URL(import.meta.url).pathname);
const SRC  = path.join(ROOT,'src');
const DATA = process.env.CINEMA_DATA || path.join(ROOT,'data','cinema-data.json');

const htmlParts = ['01-head.html','02-style.html','03-style2.html','03b-tv-style.html','04-body.html','05-tv.html'];
const jsParts   = ['10-core.js','20-lobby.js','30-player.js','tv/engine.js','35-tv.js','40-routes.js'];
const TV_DATA = path.join(ROOT,'data','tv-manifest.json');

let out = '';
for (const p of htmlParts) out += fs.readFileSync(path.join(SRC,p),'utf8');

let data = fs.readFileSync(DATA,'utf8');
let cinema = JSON.parse(data); // fail loudly on malformed data

// Mature cinema (docs/MATURE-CINEMA.md). tools/tv/classify.py rates every On Demand
// film, and each attribute is decided on its own (tools/mature-audit.json): On Demand
// visibility (`od`) says whether a film is for everyone, behind the 18+ choice (the same
// choice as the TV guide's adult channels) or not published; the shelves follow its
// classification -- Adult Cinema for adult cinema, Adult Documentary for documentaries
// that need the 18+ choice -- and a film reclassified as an ordinary drama, thriller or
// comedy joins its genres' shelves. Without the classes file (a test catalogue) nothing changes.
const CLASSES = path.join(ROOT,'data','tv-classes.json.gz');
let adultNote = '';
if (!process.env.CINEMA_DATA && fs.existsSync(CLASSES)) {
  const M = JSON.parse(zlib.gunzipSync(fs.readFileSync(CLASSES))).mature || {};
  const ci = cinema.cats.length, di = ci + 1;
  cinema.cats.push(['adult','Adult Cinema','#5c1a2b','adult'], ['adultdoc','Adult Documentary','#4a2a3c','adult']);
  const catIx = new Map(cinema.cats.map((c,i) => [c[0], i]));
  const noAdult = new Set(cinema.cats.map((c,i) => ['family','satmorning'].includes(c[0]) ? i : -1));
  const mature = {}, hideParts = {}; let withheld = 0, shelf = 0, docs = 0, general = 0, hidden = 0;
  cinema.films = cinema.films.filter(f => {
    const m = M[f[0]];
    if (!m) return true;
    if (m.od === 'withheld') { withheld++; return false; }
    // a multi-film item decided film by film: its withheld films are left out of its list of films
    const hide = (m.parts || []).filter(x => x.od === 'withheld').map(x => x.match);
    if (hide.length) { hideParts[f[0]] = hide.join('|'); hidden++; }
    // a film for everyone: never Kids & Family if it has any mature content; its genres' shelves
    if (m.od === 'public') {
      if (m.rating !== 'general') f[6] = f[6].filter(i => !noAdult.has(i));
      if (m.cls === 'general') { for (const g of m.genres || []) { const i = catIx.get(g); if (i != null && !noAdult.has(i) && !f[6].includes(i)) f[6].push(i); } general++; }
      return true;
    }
    mature[f[0]] = m.tier;
    f[6] = f[6].filter(i => !noAdult.has(i));
    if (m.cls === 'adult-cinema') { f[6].push(ci); shelf++; }
    else if (m.cls === 'adult-documentary') { f[6].push(di); docs++; }
    return true;
  });
  cinema.mature = mature;
  cinema.hideParts = hideParts;
  data = JSON.stringify(cinema);
  adultNote = `  ${Object.keys(mature).length} adult titles behind the 18+ choice (${shelf} Adult Cinema, ${docs} Adult Documentary), ${withheld} not published, ${general} reclassified for everyone, ${hidden} multi-film items with films left out`;
}
// A film titled with a "<" would otherwise be able to close this very script
// tag. \u003c is a plain JSON escape -- it parses back to "<" untouched.
data = data.replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
out += '\n<script id="data">window.CINEMA_DATA=' + data + ';</script>\n';

// The television network's programme (tools/tv/build-tv.mjs). Optional: without
// it the page is the On Demand cinema alone and the TV Guide link says so.
let tvKB = 0;
if (fs.existsSync(TV_DATA)) {
  let tv = fs.readFileSync(TV_DATA,'utf8');
  JSON.parse(tv);
  tv = tv.replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  out += '<script id="tvdata">window.PICTURE_SHOW_TV_DATA=' + tv + ';</script>\n';
  tvKB = Buffer.byteLength(tv)/1024;
}

out += '<script>\n(function(){\n';
for (const p of jsParts) out += fs.readFileSync(path.join(SRC,'js',p),'utf8') + '\n';
out += '})();\n</script>\n</body>\n</html>\n';

const dest = path.join(ROOT,'index.html');
fs.writeFileSync(dest,out);
const kb = (Buffer.byteLength(out)/1024);
console.log(`built index.html — ${kb>1024?(kb/1024).toFixed(2)+' MB':kb.toFixed(0)+' KB'}`);
const d = JSON.parse(data);
console.log(`  ${d.films.length} films, ${d.cats.length} categories`);
if (adultNote) console.log(adultNote);
if (tvKB) console.log(`  TV manifest ${tvKB.toFixed(0)} KB`);
