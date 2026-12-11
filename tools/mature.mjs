// Step 2b: the curated mature-cinema shelf (tools/mature-cinema.json).
//
// The scrape and the sweep find films by shelf and by English-language, film-like
// metadata, and most mature cinema has neither: Japanese pink films live in a
// collection of their own, Italian and Hong Kong erotica in Community Video with
// only genre or director tags. The mature cinema discovery project found them
// with the Archive's search and reviewed every one by hand; this step adds the
// ones that passed to the catalogue, as the synthetic shelf `mature_cinema`,
// exactly as scrape.mjs adds its hand-picked shelves.
//
//   node tools/mature.mjs            (after scrape.mjs and sweep.py; before resolve.mjs)
//
// Appends to <DATA_DIR>/all_films.json and all_desc.json. An item already in the
// catalogue gains the shelf instead of being added twice, so running it again is
// harmless. Fetches search metadata only (advancedsearch, 50 identifiers a request).
import fs from 'fs';
const DATA_DIR = process.env.DATA_DIR || new URL('../data', import.meta.url).pathname;
const LIST = JSON.parse(fs.readFileSync(new URL('./mature-cinema.json', import.meta.url)));
const SHELF = 'mature_cinema';
const UA = { 'User-Agent': 'picture-show-dataset-build/1.0' };
const FIELDS = 'identifier,title,subject,year,downloads,creator,runtime,language,mediatype,date,licenseurl,collection,description';

const ids = [...LIST.films.map(f => f.id), ...LIST.replace.map(r => r.id)];
const films = JSON.parse(fs.readFileSync(`${DATA_DIR}/all_films.json`));
const descs = JSON.parse(fs.readFileSync(`${DATA_DIR}/all_desc.json`));
const byId = new Map(films.map(f => [f.identifier, f]));

let shelved = 0;
const todo = [];
for (const id of ids) {
  const f = byId.get(id);
  if (!f) { todo.push(id); continue; }
  const col = Array.isArray(f.collection) ? f.collection : [f.collection].filter(Boolean);
  if (!col.includes(SHELF)) { f.collection = [...col, SHELF]; shelved++; }
}

async function getJSON(url, label) {
  for (let tries = 0; tries < 5; tries++) {
    try {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      console.error(`  retry ${tries + 1} (${label}): ${e.message}`);
      await new Promise(r => setTimeout(r, 3000 * (tries + 1)));
    }
  }
  throw new Error('request failed permanently: ' + label);
}

let added = 0;
const missing = [];
for (let i = 0; i < todo.length; i += 50) {
  const chunk = todo.slice(i, i + 50);
  const q = 'identifier:(' + chunk.map(x => `"${x}"`).join(' OR ') + ')';
  const fl = FIELDS.split(',').map(f => `fl%5B%5D=${f}`).join('&');
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&rows=${chunk.length + 10}&page=1&${fl}&output=json`;
  const docs = (await getJSON(url, `${SHELF} ${i / 50 + 1}`)).response.docs;
  const got = new Set(docs.map(d => d.identifier));
  for (const id of chunk) if (!got.has(id)) missing.push(id);
  for (const it of docs) {
    if (byId.has(it.identifier)) continue;
    if (it.description != null) descs.push({ identifier: it.identifier, description: it.description });
    delete it.description;
    // only the synthetic shelf: an item's own collection list also carries every
    // user favourite it has landed in, which scrape.mjs trims the same way
    it.collection = [SHELF];
    films.push(it); byId.set(it.identifier, it); added++;
  }
  await new Promise(r => setTimeout(r, 500));
}

fs.writeFileSync(`${DATA_DIR}/all_films.json`, JSON.stringify(films));
fs.writeFileSync(`${DATA_DIR}/all_desc.json`, JSON.stringify(descs));
console.error(`${SHELF}: ${ids.length} listed, ${added} added, ${shelved} already in the catalogue and shelved`);
if (missing.length) console.error(`  !! not found (taken down or renamed): ${missing.join(', ')}`);
