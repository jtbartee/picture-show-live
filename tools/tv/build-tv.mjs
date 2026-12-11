#!/usr/bin/env node
// Builds the television network: data/tv-eligible.json (what the rights rule has
// cleared) + tools/tv/channels.mjs (the lineup) -> data/tv-manifest.json (what the
// page broadcasts) and docs/CHANNEL-AUDIT.md (what each channel actually holds,
// measured by running the real scheduling engine over two weeks of broadcast days).
//
//   node tools/tv/build-tv.mjs                 build; a changed lineup activates tomorrow (ET)
//   node tools/tv/build-tv.mjs --activate=2027-01-04   ...or at the start of that broadcast day
//   node tools/tv/build-tv.mjs --check         audit only, write nothing
//   node tools/tv/build-tv.mjs --fresh         ignore the published manifest: one edition from the epoch
//                                              (only before launch -- it rewrites days already broadcast)
//
// Schedules are a pure function of the manifest, so the manifest is the
// broadcast: rebuilding from unchanged inputs reproduces it byte for byte, and a
// changed one never rewrites a day already on the air -- it becomes a new
// *edition* that takes over at a broadcast-day boundary (6:00 AM ET), with the
// previous edition kept alongside until then.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { assignNumbers } from './registry.mjs';
import { writeReports } from './reports.mjs';
import { NETWORK, CATEGORIES, ADULT_TIERS, DAYPARTS, EVENTS, CHANNELS, THRESHOLDS } from './channels.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TVEngine = require(path.join(ROOT, 'src/js/tv/engine.js'));
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const SIM_DAYS = +(args.days || 14);
// --home=DIR: build a personal, locally hosted network from a library scanned by
// tools/home/scan.mjs. The same channel generation, numbering and scheduling;
// its own inputs, registry and outputs, all inside DIR (never in this repository).
const HOME = args.home ? path.resolve(String(args.home)) : null;
const IN = f => HOME ? path.join(HOME, f) : path.join(ROOT, 'data', f);

// The whole catalogue's programmes (tools/tv/eligible.py), committed gzipped.
const ELIG_PATH = fs.existsSync(IN('tv-eligible.json.gz')) ? IN('tv-eligible.json.gz') : IN('tv-eligible.json');
const eligible = JSON.parse(ELIG_PATH.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(ELIG_PATH)).toString('utf8') : fs.readFileSync(ELIG_PATH, 'utf8'));
const review = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/tv/review.json'), 'utf8'));
// Content classification (tools/tv/classify.py): category scores for each item, and
// the mature-cinema tier of the few that are mature. A home library carries its own
// (tools/home/scan.mjs), on each title.
const CLASSES_PATH = IN('tv-classes.json.gz');
const CLASSES = !HOME && fs.existsSync(CLASSES_PATH) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(CLASSES_PATH)).toString('utf8')) : { items: {}, mature: {} };
const EXCLUDE_RX = CLASSES.exclude ? new RegExp(CLASSES.exclude, 'i') : null;
const NO_BROADCAST = HOME ? {} : Object.fromEntries(Object.entries(review.no_broadcast || {}).filter(([k]) => !k.startsWith('_')));
// The discovery audit (tools/tv/eligible.py): every series found in the catalogue, eligible or not.
const AUDIT = JSON.parse(fs.readFileSync(IN('tv-audit.json'), 'utf8'));
const SMETA = new Map(AUDIT.series.map(s => [s.id, s]));
// Channel generation (tools/tv/candidates.py): every series and mixed-media candidate from the whole catalogue.
const CANDS = JSON.parse(fs.readFileSync(IN('tv-candidates.json'), 'utf8'));
const SOURCES = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/tv/sources.json'), 'utf8')).sources;
const HOLD = HOME ? {} : JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/tv/series-aliases.json'), 'utf8')).hold || {};
const REG_PATH = HOME ? path.join(HOME, 'channel-registry.json') : path.join(ROOT, 'tools/tv/channel-registry.json');
// At home the configured line-up is two general channels; series and mixes are generated as for the public network.
const HOME_CHANNELS = [
  { num: 101, id: 'home-everything', name: 'Everything', short: 'Everything', cat: 'cinema', type: 'mixed',
    desc: 'Your whole library on shuffle, programmed to the hour.', color: '#c9a227', logo: { mark: 'ALL', shape: 'circle' },
    rules: { none: [] }, strategy: 'shuffle', dayparts: true, min: { count: 3 } },
  { num: 102, id: 'home-movies', name: 'Movie Night', short: 'Movies', cat: 'cinema', type: 'mixed',
    desc: 'The feature films in your library.', color: '#c0392b', logo: { mark: 'MOV', shape: 'rect' },
    rules: { kinds: ['feature'] }, strategy: 'shuffle', dayparts: true, min: { count: 3 } },
  // a household's own adult media (scan.mjs: an "Adult" folder, or an .nfo genre or rating), kept off every
  // other channel and shown only when adult channels are turned on in that browser
  { num: 818, id: 'home-adult', name: 'Adult', short: 'Adult', cat: 'adult', type: 'specialty', adult: true,
    desc: 'The adult titles in your library. Shown only when adult channels are turned on.', color: '#5c1a2b', logo: { mark: '18+', shape: 'rect' },
    rules: { mature: ['explicit', ...ADULT_TIERS] }, strategy: 'shuffle', dayparts: true, min: { count: 3 } },
];
const LINEUP_CONFIG = HOME ? HOME_CHANNELS : CHANNELS;
const REGISTRY = fs.existsSync(REG_PATH) ? JSON.parse(fs.readFileSync(REG_PATH, 'utf8')) : { version: 1, channels: {}, aliases: {} };
const TODAY = new Date().toISOString().slice(0, 10);
// "les Vampires" -> Les Vampires; "DOCTOR WHO" -> Doctor Who
const seriesDisplay = n => { let t = String(n).replace(/^["“'‘]+|["”'’]+$/g, '').replace(/["“”]/g, '').trim();
  if (t === t.toUpperCase() || t === t.toLowerCase()) t = titleCase(t); return t[0].toUpperCase() + t.slice(1); };

// ------------------------------------------------------------ derived tags
const CARTOON = /\b(cartoons?|animated|animation|felix the cat|oswald|koko|out of the inkwell|inkwell imps|popeye|betty boop|bimbo|looney tunes|merrie melodies|mickey|silly symphon|flip the frog|willie whopper|comicolor|color classics|color rhapsod|aesop|terrytoon|van beuren|krazy kat|mutt and jeff|bobby bumps|colonel heeza|gertie|little nemo|winsor mccay|ub iwerks|fleischer|bugs bunny|daffy|porky|superman|raggedy ann|casper|little lulu|noveltoon|screen song|car-?tune|tom and jerry \(van beuren\)|cubby bear|scrappy|krazy|dinky doodle|julius|alice comedies|alice'?s)\b/i;
const HOLIDAY = /christmas|xmas|santa ?claus|\bsanta\b|night before christmas|scrooge|yuletide|noel\b|nativity|thanksgiving|new year|\bholiday|snowman|jingle|toyland|babes in toyland/i;
const STORYBOOK = /\boz\b|wizard of|alice in wonderland|alice'?s|wonderland|cinderella|peter pan|aladdin|jack and the bean|beanstalk|gulliver|snow white|sleeping beauty|fairy|red riding hood|hansel|puss in boots|pinocchio|ali baba|beauty and the beast|rumpelstiltskin|tom thumb|mother goose|grimm|andersen|little mermaid|ugly duckling|toyland|heidi|little princess|thief of bagdad|arabian nights|sinbad|goldilocks|three little pigs|three bears|pied piper|aesop|fable|rip van winkle|robin hood|treasure island|tom sawyer|huckleberry|black beauty|little lord fauntleroy|rebecca of sunnybrook|pollyanna|princess|magic lamp|enchanted|the blue bird|raggedy ann|frog prince|bluebird|water babies|baron munchausen|wonderful|tin man|scarecrow/i;
const DARK = ['horror', 'exploitation', 'crime', 'noir', 'thriller', 'war', 'propaganda', 'precode'];
const FAMILY_NOT = /murder|kill|blood|dead|death|devil|satan|vampire|monster|ghoul|corpse|gangster|drug|opium|cocaine|reefer|vice|sin\b|sinner|seduc|nude|naked|burlesque|lingerie|strip|hell|frankenstein|dracula|zombie|werewolf|torture|lynch|ku klux|white slave|scarface|faust/i;

const kindOf = s => s >= 2400 ? 'feature' : s >= 900 ? 'mid' : 'short';
const KEY = { feature: 'f', mid: 'm', short: 's' };

function cleanLabel(l) {
  return l.replace(/\.(ia\.)?(mp4|ogv|webm|avi|mpe?g|mkv|m4v|mov)$/i, '')
    .replace(/_/g, ' ')
    .replace(/^\s*\d{1,2}[-.]\d{1,2}(?=[A-Za-z])/, '')
    .replace(/^\s*(?:\d{1,3}|[a-z]\d{1,3})(?:\s*[-.)]\s*|\s+)(?=\D)/i, '')
    .replace(/^(?=\S{9,}$)(?=.*[a-z][A-Z])\S+$/, w => w.replace(/([a-z])(?=[A-Z])|([A-Z])(?=[A-Z][a-z])/g, '$1$2 '))
    .replace(/\s*[\[(]\s*(1[89]\d\d)\s*[\])]\s*$/, '')
    .replace(/\s+/g, ' ').trim();
}
function cleanTitle(t) {
  return t.replace(/\s*\((18|19)\d\d\)\s*$/, '').replace(/\s+/g, ' ').trim();
}
const STOP = new Set(['the', 'a', 'an', 'le', 'la', 'les', 'der', 'die', 'das', 'of', 'and', 'in']);
const workKey = t => cleanTitle(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\b(18|19)\d\d\b/g, '').split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w)).join('');

// ------------------------------------------------------------ display titles
// Archive uploads are titled by whoever uploaded them ("THE SAWMILL ( 1922) Larry
// Semon, Oliver Hardy"). The guide shows the film's own title, taken from that
// text and nothing else; the upload's full title stays one click away, with its
// Archive page, in the programme information.
const STAR = /^(?:charlie chaplin|chaplin|buster keaton|harold lloyd|alfred hitchcock|erich von stroheim|d\.?\s?w\.?\s?griffith|georges m[ée]li[èe]s|laurel (?:and|&) hardy|fritz lang|f\.?\s?w\.?\s?murnau|lon chaney|douglas fairbanks|mary pickford|william s\.? hart|john wayne|ernst lubitsch|mack sennett|mabel normand|roscoe arbuckle|fatty arbuckle)(?:'s|’s)?\s*[-.:|–]?\s+(?=\S)/i;
const SMALL = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'by', 'de', 'la', 'le', 'les', 'du', 'des', 'et', 'from', 'with', 'vs']);
const titleCase = t => t.toLowerCase().replace(/[\p{L}\d'’]+/gu, (w, i) => (i && SMALL.has(w)) ? w : w[0].toUpperCase() + w.slice(1));
function display(raw) {
  let t = raw.normalize('NFC').replace(/_/g, ' ');
  const q = t.match(/[“"]([^"”]{2,})[”"]|''([^']{2,})''/);
  if (q) t = q[1] || q[2];
  else {
    t = t.replace(/^\s*\d{4}(?:\.\d\d\.\d\d)?\s*[-–:☆|.]*\s*(?=\D)/, '');
    const m = t.match(/^(.*?)\s*[\[(]\s*(?:1[89]\d\d)\b[^\])]*[\])]?/);
    if (m && m[1].replace(/[^\p{L}]/gu, '').length > 1) t = m[1];
    t = t.split(/\s+(?:--|—|\||☆)\s*|\s+-\s+(?:de|by|dir\.?|director)\s|\s+(?:directed by|director|starring|featuring)\s/i)[0];
  }
  t = t.replace(STAR, '')
    .replace(/\[[^\]]*\]|\((?:english|eng|subtitled|subtitles|restored|remastered|hd|vhs|silent|full|complete|tinted|colou?r|b&w|\d+\s*min)[^)]*\)/gi, '')
    .replace(/\s+(?:1[89]\d\d)\s*$/, '')
    .replace(/\s{2,}/g, ' ').replace(/^[\s\-–:.,|]+|[\s\-–:.,|]+$/g, '').trim();
  if (/\p{Lu}{3}/u.test(t) && t === t.toUpperCase()) t = titleCase(t);
  return t || raw.trim();
}
const EXTRA_PROG = /additional scenes|alternate (?:scenes|ending|version)|deleted scenes|outtakes?|\btrailers?\b|\bexcerpts?\b|\bclips?\b|behind the scenes|making of|\bteaser\b|\bpromo\b/i;

// ------------------------------------------------------------ programmes
// A *programme* is one thing in a schedule slot: a film (perhaps in several
// files, played back to back), one short from an anthology upload, or one
// chapter of a serial. Serial chapters only go to channels that ask for them,
// which play them in order.
const all = [];
const dropped = [];
for (const t of eligible.titles) {
  if (NO_BROADCAST[t.id]) { dropped.push({ id: t.id, title: t.title, why: NO_BROADCAST[t.id] }); continue; }
  const MC = CLASSES.mature[t.id] || {};
  const base = { id: t.id, creator: t.creator || '', cats: t.cats, item: t.title, year: t.year, dl: t.dl || 0, path: t.path || '',
                 mature: MC.tier || t.mature || '', reviewed: !!MC.reviewed, cls: MC };
  if (t.src) base.src = t.src;
  // an upload titled as a trailer or a clip is not a programme -- unless discovery found a series of
  // episodes in it ("Kaikan Phrase … clips", a film's behind-the-scenes series), which gets its channel
  if (EXTRA_PROG.test(t.title) && t.kind !== 'episodes') { dropped.push({ id: t.id, title: t.title, why: 'a trailer, clip or extra, not a programme' }); continue; }
  if (t.kind === 'single') {
    all.push({ ...base, title: display(t.title), secs: t.s, file: t.f || '', alts: t.f ? t.alts : 0, parts: 0 });
  } else if (t.kind === 'episodes') {
    // Television episodes and other numbered instalments, identified by
    // discovery: each keeps its series, season and episode.
    for (const p of t.progs) {
      const meta = SMETA.get(p.sid) || {};
      const sname = seriesDisplay(meta.name || p.sid);
      const et = p.ept && /\p{L}{2}/u.test(p.ept) ? display(p.ept) : '';
      const num = p.se != null && p.ep != null ? `S${p.se} E${p.ep}${p.ep2 ? '–' + p.ep2 : ''}` : p.ep != null ? `Episode ${p.ep}` : '';
      const year = p.y || t.year || meta.year || 0;
      all.push({ ...base, title: et || num || display(cleanLabel(p.l)) || sname, secs: p.s, file: p.f,
                 alts: p.alts && p.alts.length ? p.alts : 0, parts: 0, year,
                 series: sname, sid: p.sid, se: p.se ?? null, ep: p.ep ?? 0, epNum: num, pk: p.pk,
                 serial: meta.kind === 'serial', path: p.path, episode: p.pk === 'episode' });
    }
  } else if (t.kind === 'parts') {
    all.push({ ...base, title: display(t.title), secs: t.s, file: '', alts: 0, parts: t.progs.map(p => [p.f, p.alts, p.s]) });
  } else {
    const series = display(t.title.replace(/\s*[|:]\s*(short films|complete|collection).*$/i, '').replace(/\s*\(\d{4}\s*-\s*\d{4}\)\s*/, ' '));
    const sk = workKey(series);
    t.progs.forEach((p, i) => {
      if (EXTRA_PROG.test(p.l)) return;
      const y = (p.l.match(/\b(18[89]\d|19[0-7]\d)\b/) || [])[1];
      let title = display(cleanLabel(p.l));
      if (t.kind === 'serial') {
        // "THE PERILS OF PAULINE (1914) - 03" is chapter 3; keep a chapter's own name if it has one
        let rest = title;
        if (sk && workKey(rest).startsWith(sk)) rest = '';
        rest = rest.replace(/^(?:ep(?:isode)?|ch(?:apter)?|part|pt)?\.?\s*\d+\s*[-:.]?\s*/i, '').trim();
        title = `Chapter ${i + 1}` + (rest && /\p{L}{3}/u.test(rest) && !/^(?:episode|chapter|part)\b/i.test(rest) ? `: ${rest}` : '');
      }
      all.push({ ...base, title: title || `${series}, part ${i + 1}`, secs: p.s, file: p.f, alts: p.alts, parts: 0,
                 year: y ? +y : t.year, series, ep: t.kind === 'serial' ? i + 1 : 0, serial: t.kind === 'serial' });
    });
  }
}
// Each programme's classification (tools/mature-audit.json, docs/MATURE-CINEMA.md): channel
// eligibility (818, a series channel, the genre channels, none), maturity rating and genres are
// separate attributes. A multi-film item may decide programme by programme (`parts`, matched on
// the programme's own label). At home the viewer's folders decide, as before.
for (const p of all) {
  let a = p.cls; delete p.cls;
  p.itemOd = a.od || '';
  p.compilation = !!a.parts;   // a multi-film item decided film by film
  if (HOME) { p.channel = p.mature ? (p.mature === 'documentary' ? 'genre' : '818') : 'genre'; p.rating = p.mature ? 'adult' : 'general'; continue; }
  if (a.parts) {
    const label = `${p.title} ${p.file || ''}`;
    const part = a.parts.find(x => new RegExp(x.match, 'i').test(label));
    if (part) a = { ...a, ...part, tier: part.cls === 'adult-cinema' ? 'erotic' : part.cls === 'general' ? 'general' : 'restricted' };
  }
  p.channel = a.channel || 'genre';
  p.rating = a.rating || (p.mature ? 'adult' : 'general');
  p.audited = !!a.audited;
  // a reclassified film takes the genres it was given, so that it joins their channels
  if (a.channel === 'genre' && a.genres) p.cats = [...new Set([...p.cats, ...a.genres])];
  // anything gated (behind 18+ or withheld) is adult programming unless it goes to the genre channels
  p.mature = p.channel === 'genre' ? (a.cls === 'documentary' ? 'documentary' : '') : (p.mature || 'restricted');
}
// The same short can arrive both alone and inside an anthology: keep one.
const byWork = new Map();
// "Episode 3", "Part 2", "S1 E4": a title that names a position, not a work, says
// nothing about which work it is, so it is never matched across uploads.
const GENERIC = /^(?:(?:episode|ep|part|pt|chapter|reel|disc|tape|vol(?:ume)?|program(?:me)?|show|track|video|clip)\.?\s*\d+|s\d+\s*e\d+|\d+[a-z]?|[a-z]?\d+)\b/i;
for (const p of all) {
  const k = workKey(p.title) + '|' + p.year;
  if (!k.split('|')[0] || k.split('|')[0].length < 4 || GENERIC.test(p.title) || p.serial || p.sid) { byWork.set(Symbol(), [p]); continue; }
  if (!byWork.has(k)) byWork.set(k, []);
  byWork.get(k).push(p);
}
const progs = [];
let dupes = 0;
for (const g of byWork.values()) {
  const keep = [];
  for (const p of g.sort((a, b) => (!!a.series - !!b.series))) {
    if (keep.some(q => Math.abs(q.secs - p.secs) <= Math.max(30, q.secs * 0.15))) { dupes++; continue; }
    keep.push(p);
  }
  progs.push(...keep);
}
progs.sort((a, b) => a.year - b.year || (a.series || '').localeCompare(b.series || '') || (a.ep || 0) - (b.ep || 0) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

for (const p of progs) {
  p.tags = new Set(p.cats.filter(c => !/^d\d{4}$/.test(c)));
  const text = `${p.title} ${p.item} ${p.series || ''}`;
  if (p.tags.has('animation') || CARTOON.test(text)) p.tags.add('cartoon');
  if (HOLIDAY.test(text)) p.tags.add('holiday');
  if (STORYBOOK.test(text) && !p.tags.has('horror')) p.tags.add('storybook');
  if (p.serial) p.tags.add('serial');
  // the Adult channel's exclusions, applied to the programme's own title as well as its
  // item's (an episode of a set is often named only in its file), and to anything animated.
  // A film reviewed by hand (tools/mature-cinema.json) had its title read: not re-tested.
  if (p.channel === '818' && !HOME && !p.audited && (EXCLUDE_RX && !p.reviewed && EXCLUDE_RX.test(`${p.title} ${p.series || ''}`) || p.tags.has('cartoon'))) { p.mature = 'excluded'; p.channel = 'none'; }
  if (HOME && p.mature && ADULT_TIERS.includes(p.mature) && (EXCLUDE_RX && EXCLUDE_RX.test(`${p.title} ${p.series || ''}`) || p.tags.has('cartoon'))) { p.mature = 'excluded'; p.channel = 'none'; }
  // a film for everyone with mature content (nudity, sexual scenes): never on Kids & Family,
  // and never started between 6 AM and 9 PM on a shuffle channel (the `mature` watershed)
  if (p.rating !== 'general' && !p.mature) p.tags.add('mature');
  // television: an episode of a series made in the television era
  if (p.sid && p.episode && !p.serial && p.year >= 1946 && (SMETA.get(p.sid) || {}).kind !== 'film-anthology') p.tags.add('tv');
  if (p.path === 'us-government-work' || (p.path === 'public-domain-verified' && /government|army|war department/i.test(p.item + ' ' + p.creator))) p.tags.add('govt');
  if (p.sid && /anime/.test((SMETA.get(p.sid) || {}).kind || '')) p.tags.add('anime');
  p.text = `${p.title} ${p.creator} ${p.item !== p.title ? p.item : ''}`;
  p.kind = kindOf(p.secs);
  p.family = !DARK.some(t => p.tags.has(t)) && !FAMILY_NOT.test(text) && !p.mature && p.rating === 'general';
  // facets, as tools/tv/candidates.py gives them to every catalogue programme
  p.genres = p.cats.filter(c => !/^d\d{4}$/.test(c));
  p.decade = p.year >= 1880 && p.year <= 2030 ? Math.floor(p.year / 10) * 10 : 0;
  p.media = p.sid && (p.episode || p.pk === 'special') ? 'episode' : p.secs >= 2400 ? 'feature' : 'short';
}

// Mature films air only on the Adult channel (818), which a viewer has to turn on: never on
// a general channel, a series channel or a mix, so that nothing adult plays on a channel
// shown by default. Explicit and excluded films air on no public channel at all (at home,
// the home Adult channel takes the viewer's own explicit media). A documentary *about*
// adult film is not adult programming, and stays on the general channels (never Kids & Family).
function adultOnly(p) { return !!p.mature && (HOME || p.mature !== 'documentary'); }

// ------------------------------------------------------------ channels
const rx = s => new RegExp(s, 'i');
function matches(p, r) {
  // mature cinema: only a channel that asks for its tier; at home, adult media is on no other channel
  if (r.mature) { if (HOME ? !r.mature.includes(p.mature) : p.channel !== '818') return false; }
  else if (adultOnly(p)) return false;
  if (r.onlySerials && !p.serial) return false;
  if (p.serial && !r.serials) return false;
  if (r.family && !p.family) return false;
  if (r.paths && !r.paths.includes(p.path)) return false;
  if (r.sources && !r.sources.includes(p.src)) return false;
  if (r.years && (p.year < r.years[0] || p.year > r.years[1])) return false;
  if (r.kinds && !r.kinds.includes(p.kind)) return false;
  if (r.minSecs && p.secs < r.minSecs) return false;
  if (r.maxSecs && p.secs > r.maxSecs) return false;
  if (r.none && r.none.some(t => p.tags.has(t))) return false;
  if (r.all && !r.all.every(t => p.tags.has(t))) return false;
  if (r.not && rx(r.not).test(p.text)) return false;
  if (r.any || r.or) {   // `or` is a title/creator alternative to the `any` tags
    if (!((r.any && r.any.some(t => p.tags.has(t))) || (r.or && rx(r.or).test(p.text)))) return false;
  }
  if (r.match && !rx(r.match).test(p.text)) return false;
  return true;
}

// The same film often arrives as several uploads with different titles
// ("Nosferatu re-scored", "Nosferatu, eine Symphonie des Grauens"). Within a
// channel, keep the most-watched print of each: same or adjacent year, similar
// running time, and titles that agree once names and print notes are set aside.
const NAMES = new Set(('charlie charles chaplin buster keaton harold lloyd stan laurel oliver hardy d w griffith lon chaney douglas fairbanks mary pickford georges melies william s hart john wayne alfred hitchcock fritz lang f murnau ernst lubitsch erich von stroheim roscoe arbuckle fatty mabel normand mack sennett al st john snub pollard bebe daniels ford sterling chester conklin billy bitzer florence lawrence tod browning patsy ruth miller mildred davis edna purviance larry semon ' +
  'restored remastered rescored re scored score music new newer version vhs hd 4k 1080p 720p english subtitles subtitled intertitles silent film movie full complete extended reconstruction min director directed starring featuring with by cinematographer written aka colorized tinted edition original uncut print copy upscaled soundtrack orchestral organ piano accompaniment').split(' '));
const sig = p => (p._sig ||= p.title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w) && !NAMES.has(w) && !/^\d+$/.test(w)));
function samePrint(a, b) {
  if (a.serial || b.serial || Math.abs(a.year - b.year) > 1) return false;
  // two different episodes of a series are never prints of each other
  if (a.sid && b.sid && (a.sid !== b.sid || a.se !== b.se || a.ep !== b.ep || !a.ep)) return false;
  const tol = Math.max(a.secs, b.secs) >= 2400 ? 0.35 : 0.2;
  if (Math.abs(a.secs - b.secs) > Math.max(30, tol * Math.max(a.secs, b.secs))) return false;
  const x = sig(a), y = sig(b);
  if (!x.length || !y.length) return false;
  const [sm, lg] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  const inter = sm.filter(w => lg.has(w)).length;
  return inter === sm.length || (x[0] === y[0] && inter / sm.length >= 0.6);
}
// Prints are compared only within a bucket of year and first significant word
// of the title, so a channel of the whole catalogue is checked in linear time.
// Two files of one upload are never prints of each other (the upload's own
// shaping has already set its alternate prints aside), and nor are titles that
// only name a position ("Episode 4").
function onePrintEach(pool) {
  const keep = [], byKey = new Map();
  const bucket = (y, w) => y + '|' + w;
  for (const p of [...pool].sort((a, b) => b.dl - a.dl || a.id.localeCompare(b.id))) {
    const w = sig(p)[0];
    if (w && !p.sid && !p.serial && !GENERIC.test(p.title)) {
      let dup = false;
      for (const y of [p.year - 1, p.year, p.year + 1]) {
        for (const q of byKey.get(bucket(y, w)) || []) if (q.id !== p.id && samePrint(p, q)) { dup = true; break; }
        if (dup) break;
      }
      if (dup) continue;
      const k = bucket(p.year, w);
      (byKey.get(k) || byKey.set(k, []).get(k)).push(p);
    }
    keep.push(p);
  }
  const k = new Set(keep);
  return pool.filter(p => k.has(p));
}

// What a channel needs to go on the air (channels.mjs THRESHOLDS): a count of
// unique programmes by the kind of channel. There is no universal hours rule;
// a short rotation is reported as a warning, not a reason to switch it off.
function threshold(c) {
  // a household library is small: three programmes make any channel
  if (HOME) return { count: 3, why: 'a home channel needs three playable programmes' };
  if (c.min) return { count: c.min.count, why: `this channel asks for ${c.min.count} programmes` };
  if (c.type === 'series') return THRESHOLDS.series;
  // a generated mix is on the air with any three playable programmes: no minimum of hours
  if (c.type === 'mix') return { count: 3, why: 'a generated mix needs three playable programmes' };
  if (['performer', 'director', 'collection'].includes(c.type)) return THRESHOLDS.retro;
  if (c.cat === 'tv') return THRESHOLDS.tv;
  if (c.cat === 'doc') return THRESHOLDS.doc;
  const r = c.rules || {};
  if (r.kinds && r.kinds.length === 1 && r.kinds[0] === 'feature') return THRESHOLDS.feature;
  if ((r.maxSecs && r.maxSecs <= 30 * 60) || (c.mix && c.mix.default && c.mix.default.block >= 0.6) || (r.kinds && !r.kinds.includes('feature'))) return THRESHOLDS.shorts;
  if (c.type === 'specialty') return THRESHOLDS.specialty;
  return THRESHOLDS.mixed;
}
const hrs = list => list.reduce((s, p) => s + p.secs, 0) / 3600;
const warnings = {};
const warn = (num, w) => (warnings[num] ||= []).push(w);

// ------------------------------------------------------------ dedicated series channels
// One channel per series that discovery identified and that has enough eligible
// episodes -- generated, never configured. Episodes play in order (season,
// episode, then the order of the upload) and the run loops.
const natCmp = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
const bySeries = new Map();
const adultSeries = new Map();   // series id -> its episodes that are adult films (for the directory)
const heldSeries = new Map();    // series id -> its episodes in a compilation withheld from On Demand
for (const p of progs) if (p.sid && p.episode) {
  // a compilation withheld from On Demand, or a multi-film item decided film by film that is behind
  // the 18+ choice (it holds explicit or restricted films), lends its other films to the genre
  // channels and 818, but is not a channel of its own
  if (p.itemOd === 'withheld' || (p.compilation && p.itemOd !== 'public')) { heldSeries.set(p.sid, (heldSeries.get(p.sid) || 0) + 1); continue; }
  if (adultOnly(p) && p.channel !== 'series') { adultSeries.set(p.sid, (adultSeries.get(p.sid) || 0) + 1); continue; }
  (bySeries.get(p.sid) || bySeries.set(p.sid, []).get(p.sid)).push(p);
}
const seriesCands = [];
const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
const hue = s => TVEngine.hash32(s) % 360;
const hsl = (h, sat, l) => { const f = n => { const k = (n + h / 30) % 12, a = sat * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); };
const initials = n => { const w = n.replace(/^(the|a|an|les|le|la|die|der)\s+/i, '').split(/[\s:&,-]+/).filter(x => /\p{L}|\d/u.test(x));
  return (w.length >= 2 ? w.slice(0, 3).map(x => x[0]).join('') : (w[0] || n).slice(0, 3)).toUpperCase(); };
for (const [sid, eps] of bySeries) {
  const meta = SMETA.get(sid) || { name: sid };
  // Broadcast order: season and episode. A run without seasons whose numbers are
  // sparse (The Big Picture #351, #426 beside unnumbered films) goes by year first.
  const sparse = eps.every(p => p.se == null) && eps.filter(p => !p.ep).length >= 0.3 * eps.length;
  eps.sort(sparse
    ? (a, b) => (a.year || 1e4) - (b.year || 1e4) || (a.ep || 1e6) - (b.ep || 1e6) || natCmp(a.title, b.title) || natCmp(a.item, b.item)
    : (a, b) => (a.se ?? 1e6) - (b.se ?? 1e6) || (a.ep || 1e6) - (b.ep || 1e6) || a.year - b.year || natCmp(a.item, b.item) || natCmp(a.file, b.file));
  const name = seriesDisplay(meta.name || sid);
  const years = eps.map(p => p.year).filter(Boolean);
  const y0 = years.length ? Math.min(...years) : 0, y1 = years.length ? Math.max(...years) : 0;
  const tv = eps.some(p => p.tags.has('tv')), serial = eps[0].serial, cartoon = eps.some(p => p.tags.has('cartoon'));
  const sk = tv ? 'television series' : serial ? 'chapter serial' : cartoon ? 'cartoon series' : 'film series';
  const seasons = [...new Set(eps.map(p => p.se).filter(x => x != null))].sort((a, b) => a - b);
  // Version 4: every series of three or more playable episodes is a channel.
  // What discovery suspects about a name (a collection rather than a series, a
  // run of feature films) is kept as a note for the audit; it never keeps the
  // series off the air.
  const why = [];
  // the catalogue's guards against uploads named for what they collect; a home library's folders are named by its owner
  if (HOME) {}
  else if (meta.kind === 'film-anthology') why.push('an anthology of separate films, not a series');
  // an upload named for what it collects ("Silent Photoplays", "Multi-reel films & anthologies",
  // "Silent Oz Film") is a collection, not the name of a series
  else if (/\b(?:films?|movies|photoplays|antholog(?:y|ies)|multi-reel|features?|pictures|filmography|collection|compilation)\b|☆|^\d{4}\b/i.test(name)) why.push('a collection of separate films, not a series');
  // a subject or a kind of film ("World War II", "War propaganda", "AI speeches") is not a series
  else if (/\b(?:world war|propaganda|speeches|newsreels?|documentaries|shorts|halloween|christmas|holidays?|thanksgiving|easter)\b/i.test(name)) why.push('a collection on a subject, not a series');
  if (HOLD[sid]) why.push(HOLD[sid]);
  if (!HOME && median(eps.map(p => p.secs)) > 75 * 60 && !serial) why.push('feature-length instalments: a film collection, not a series');
  const cfg = {
    num: 0, id: 'series:' + sid, name, short: name.length > 22 ? name.replace(/^the\s+/i, '').slice(0, 21).trim() + '…' : name,
    cat: 'series', type: 'series', strategy: 'sequential', seed: 'series:' + sid,
    desc: `${name}${y0 ? ` (${y0 === y1 ? y0 : y0 + '–' + y1})` : ''}: ${eps.length} episode${eps.length === 1 ? '' : 's'}` +
      `${seasons.length > 1 ? ` across ${seasons.length} seasons` : ''}, in order, around the clock. A ${sk} from the Picture Show catalogue.`,
    color: hsl(hue(sid), 0.42, 0.42), logo: { mark: initials(name), shape: ['oval', 'rect', 'circle', 'shield', 'diamond'][hue(sid) % 5] },
    rules: null, series: { sid, kind: sk, years: [y0 || null, y1 || null], seasons: seasons.length, completeness: meta.completeness || 'unknown',
      catalogueEpisodes: meta.episodes || eps.length, audience: meta.audience || 'general' },
    _pool: eps, _note: why,
  };
  if (meta.audience === 'kids-family') cfg.audience = 'family';
  // a series classified as an adult documentary (Real Sex) keeps its own channel, shown only
  // to viewers who turn on adult channels, like 818
  if (eps.some(p => p.channel === 'series')) {
    cfg.adult = true; cfg.series.kind = 'documentary series';
    cfg.desc = cfg.desc.replace(/A (?:film|television) series from the Picture Show catalogue\.$/, 'A documentary series for adults, shown only to viewers who turn on adult channels (18+).');
  }
  seriesCands.push(cfg);
}
seriesCands.sort((a, b) => natCmp(a.name, b.name) || natCmp(a.id, b.id));

// ------------------------------------------------------------ generated mixed-media channels
// One per mixed-media candidate (a genre, a decade, a media type, or a pairing of
// two), generated from the whole catalogue by tools/tv/candidates.py. Each takes
// the scheduled programmes that share its facets; it goes on the air when those
// meet its kind's threshold and it is not a copy of a configured channel.
const MEDIA_WORD = { feature: 'feature films', short: 'short films', episode: 'television episodes and other numbered instalments' };
const mixCands = [];
// every programme under each of its facet keys (the candidates' keys), in programme order
const FACET = new Map();
for (const p of progs) {
  if (p.serial || adultOnly(p)) continue;
  const keys = ['m:' + p.media];
  if (p.decade) keys.push('d:' + p.decade, `md:${p.media}:${p.decade}`);
  for (const g of new Set(p.genres)) {
    keys.push('g:' + g, `gm:${g}:${p.media}`);
    if (p.decade) keys.push(`gd:${g}:${p.decade}`);
  }
  for (const k of keys) (FACET.get(k) || FACET.set(k, []).get(k)).push(p);
}
for (const m of CANDS.mixes) {
  const r = m.rule;
  const pool = FACET.get(m.id.replace(/^mix:/, '')) || [];
  const what = [r.m ? MEDIA_WORD[r.m] : 'programmes', r.g ? `filed under ${m.name.split(/[,:]/)[0]}` : '', r.d ? `from the ${r.d}s` : ''].filter(Boolean).join(' ');
  const cfg = {
    num: 0, id: m.id, name: m.name, short: m.name.length > 22 ? m.name.slice(0, 21).trim() + '…' : m.name,
    cat: 'mixes', type: 'mix', strategy: 'shuffle', dayparts: true, seed: m.id, generated: true,
    desc: `Generated from the whole catalogue: ${what}, shuffled around the clock. ` +
      `Drawn from the whole Picture Show catalogue (${m.n.toLocaleString('en-US')} programmes).`,
    color: hsl(hue(m.id), 0.38, 0.38), logo: { mark: initials(m.name.replace(/[,:].*$/, '')) + (r.d ? String(r.d).slice(2, 3) : ''), shape: ['oval', 'rect', 'circle', 'shield', 'diamond'][hue(m.id) % 5] },
    rules: null, mix: undefined, cand: m, _pool: pool, _generated: true,
  };
  if (!['horror', 'exploitation'].includes(r.g)) cfg.watershed = ['horror', 'exploitation'];
  if (r.m === 'short') cfg.blockTitle = 'Short Subjects';
  mixCands.push(cfg);
}
mixCands.sort((a, b) => natCmp(a.name, b.name) || natCmp(a.id, b.id));

const lineup = [...LINEUP_CONFIG, ...seriesCands, ...mixCands].map(c => {
  const all = c._pool || progs.filter(p => matches(p, c.rules || {})), pool = c.type === 'series' ? all : onePrintEach(all);
  const ch = { cfg: c, pool, hours: hrs(pool), active: true, prints: all.length - pool.length };
  const lim = threshold(c);
  ch.need = lim.count;
  if (c._why && c._why.length) { ch.active = false; ch.why = c._why.join('; '); }
  else if (!pool.length) { ch.active = false; ch.why = 'no playable programmes'; }
  else if (pool.length < lim.count) {
    ch.active = false;
    ch.why = `only ${pool.length} playable programme${pool.length === 1 ? '' : 's'} (${ch.hours.toFixed(1)} h); ${lim.why}`;
  }
  if (c._note && c._note.length) ch.note = c._note.join('; ');
  return ch;
});

// Two series channels carrying mostly the same works (one upload calls the
// cartoons "Bosko", another "Looney Tunes: Bosko"): both stay on the air, and the
// audit notes the smaller's overlap with the larger. An index from work to the
// larger series that holds it keeps this linear.
{
  const ser = lineup.filter(ch => ch.cfg.type === 'series' && ch.active)
    // a generic title ("Episode 1") says nothing of content: those compare by file
    .map(ch => ({ ch, works: new Set(ch.pool.map(p => /^(?:episode \d+|s\d+ e\d+.*|\d+)$/i.test(p.title) ? p.id + '#' + p.file : workKey(p.title) + '|' + (p.year || ''))) }))
    .sort((a, b) => b.works.size - a.works.size || natCmp(a.ch.cfg.name, b.ch.cfg.name));
  const owner = new Map();
  ser.forEach((a, i) => {
    const n = new Map();
    for (const w of a.works) for (const j of owner.get(w) || []) n.set(j, (n.get(j) || 0) + 1);
    for (const [j, shared] of [...n].sort((x, y) => x[0] - y[0])) if (shared >= 0.5 * a.works.size) {
      a.ch.note = [a.ch.note, `${Math.round(100 * shared / a.works.size)}% of its episodes also air on the channel for ${ser[j].ch.cfg.name}`].filter(Boolean).join('; ');
      break;
    }
    for (const w of a.works) (owner.get(w) || owner.set(w, []).get(w)).push(i);
  });
}

// ------------------------------------------------------------ the channel registry
// (tools/tv/registry.mjs: stable numbers, never reused, old numbers kept as aliases)
let reg = assignNumbers(lineup, REGISTRY, TODAY);
// Two shuffle channels drawing on nearly the same pool: reported in the audit.
// Version 4 keeps every generated channel on the air (a genre's mix beside a
// configured channel of the same genre is a different schedule of it).
const overlaps = [];
// each programme's shuffle channels, so a pair's shared hours cost only what they share
const chOf = new Map();
lineup.forEach((ch, i) => { if (ch.active && ch.cfg.strategy === 'shuffle') for (const p of ch.pool) (chOf.get(p) || chOf.set(p, []).get(p)).push(i); });
const sharedH = new Map();
for (const [p, list] of chOf) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
  const k = list[x] * 1e5 + list[y]; sharedH.set(k, (sharedH.get(k) || 0) + p.secs / 3600);
}
chOf.clear();
for (const k of [...sharedH.keys()].sort((a, b) => a - b)) {
  const i = Math.floor(k / 1e5), j = k % 1e5;
  const a = lineup[i], b = lineup[j];
  const shared = sharedH.get(k);
  const r = shared / Math.min(a.hours, b.hours), both = shared / Math.max(a.hours, b.hours);
  if (r >= 0.8 && both >= 0.85) overlaps.push({ ca: a, cb: b, r, both, shared });
}
sharedH.clear();
for (const o of overlaps) { o.a = o.ca.cfg.num; o.b = o.cb.cfg.num; }
for (const ch of lineup) { const r = reg.channels[ch.cfg.id]; if (r && !ch.active) r.off = ch.why; }

// ------------------------------------------------------------ the manifest
const active = lineup.filter(c => c.active);

// ------------------------------------------------------------ categories
// Every channel appears under every guide category that fits it, with its one
// number and one schedule. Three kinds of membership:
//   type     a dedicated series channel is under Television Series, a generated
//            mix under Catalogue Mixes;
//   band     a configured channel keeps the category of its band (301 is Animation);
//   content  measured from what the channel actually schedules: each programme's
//            category scores (tools/tv/classify.py, from the catalogue's genres,
//            collections, subjects and descriptions, and series discovery's kind
//            and audience), averaged over the channel's programmes and, for a
//            series, over its uploads too. A category applies at 0.5.
// Kids & Family is content too, but never for a channel whose programming is
// adult-oriented (adult animation, mature cinema): animation is not children's
// programming by default. Decades apply where a third of the dated programmes
// fall in one. The result is published by channel number, outside the editions,
// so it describes whichever edition is on the air.
const GUIDE_IDS = CATEGORIES.map(k => k.id);
const GENRE_TO_GUIDE = {   // On Demand genre keys, for a mix's facet and a home library's genres
  animation: ['anim'], anime: ['anime', 'anim'], family: ['family'], comedy: ['comedy'], silentcomedy: ['comedy', 'classic'],
  scifi: ['scifi'], horror: ['horror'], fantasy: ['fantasy'], action: ['action'], adventure: ['adventure'], drama: ['drama'],
  mystery: ['mystery'], crime: ['crime'], noir: ['crime'], western: ['western'], documentary: ['doc'], musical: ['arts'],
  experimental: ['arts'], silent: ['classic'], precode: ['classic'], pioneers: ['classic'], povertyrow: ['classic'],
  tv80s: ['eras'], tv90s: ['eras'], german: ['world'], french: ['world'], soviet: ['world'], italian: ['world'], nordic: ['world'],
  japanese: ['world'], spanish: ['world'], dutch: ['world'], eastereuro: ['world'], eastchina: ['world'], argentine: ['world'],
  brazil: ['world'], greek: ['world'], mexican: ['world'], hindi: ['world'], turkish: ['world'], british: ['world'],
  // home libraries name genres in words (Kodi .nfo): the common ones
  'science-fiction': ['scifi'], 'sci-fi': ['scifi'], documentary_: ['doc'], music: ['arts'], kids: ['family'], children: ['family'],
};
const SERIES_KIND = { animated: { anim: 1 }, anime: { anime: 1, anim: 1 }, documentary: { doc: 1 } };
function scoresOf(p) {
  const out = { ...(CLASSES.items[p.id] || {}) };
  const put = (k, w) => { if (!(out[k] >= w)) out[k] = w; };
  if (HOME || !CLASSES.items[p.id]) for (const g of p.genres) for (const k of GENRE_TO_GUIDE[g] || []) put(k, 1);
  if (p.sid) {
    const m = SMETA.get(p.sid) || {};
    for (const [k, w] of Object.entries(SERIES_KIND[m.kind] || {})) put(k, w);
    if (m.audience === 'kids-family') put('family', 0.9);
  }
  if (p.tags.has('cartoon')) put('anim', 0.7);
  if (p.mature) put('adultcontent', 1);
  return out;
}
const MIN_SCORE = 0.5;
const GENRES = ['anim', 'anime', 'comedy', 'drama', 'scifi', 'fantasy', 'horror', 'mystery', 'crime', 'action', 'adventure', 'western', 'doc'];
// Versions of one show ("The Twilight Zone (1959)", "(1985)", "TV recordings") share
// what they are, if not their years or audience. A series inherits a content genre
// that its namesakes' uploads carry firmly (at least two uploads and 30% of them,
// across all versions). Format passes only where nothing contradicts it: a series
// not itself recorded as live-action is animated if a namesake is.
const franchiseOf = sid => sid.replace(/~.*$/, '').replace(/\s+(?:tv recordings?|recordings?|episodes|collection|complete series)$/, '');
const FRANCHISE = new Map();
const fr0 = f => FRANCHISE.get(f) || FRANCHISE.set(f, { items: new Map(), kinds: new Set(), series: new Set() }).get(f);
for (const s of AUDIT.series) { const f = fr0(franchiseOf(s.id)); f.kinds.add(s.kind); f.series.add(s.id); }
for (const ch of active) if (ch.cfg.type === 'series') {
  const f = fr0(franchiseOf(ch.cfg.series.sid));
  for (const p of ch.pool) if (!f.items.has(p.id)) f.items.set(p.id, scoresOf(p));
}
function categoriesOf(ch) {
  const c = ch.cfg, pool = ch.pool, set = new Set();
  if (GUIDE_IDS.includes(c.cat) && c.cat !== 'adult') set.add(c.cat);
  if (c.type === 'series') set.add('series');
  if (c.type === 'mix') set.add('mixes');
  if (c.adult) set.add('adult');
  // a mix is defined by its facets
  const r = c.cand && c.cand.rule;
  if (r) {
    if (r.g) for (const k of GENRE_TO_GUIDE[r.g] || []) set.add(k);
    if (r.m === 'feature') set.add('cinema');
    if (r.m === 'episode') set.add('tv');
  }
  // content: for a series, the mean score over its programmes and (as its uploads vary
  // in how well they are described) over its distinct uploads. Any other channel is what fills its hours: there each
  // programme counts by its running time, so a film channel's short cartoons between
  // features do not make it an animation channel.
  const sum = {}, byItem = new Map(), byTime = c.type !== 'series';
  let weight = 0;
  for (const p of pool) {
    const sc = scoresOf(p), w = byTime ? Math.max(60, p.secs || 0) : 1;
    weight += w;
    for (const k in sc) sum[k] = (sum[k] || 0) + sc[k] * w;
    if (!byItem.has(p.id)) byItem.set(p.id, sc);
  }
  const mean = k => Math.max((sum[k] || 0) / weight,
    c.type === 'series' && byItem.size > 1 ? [...byItem.values()].reduce((a, sc) => a + (sc[k] || 0), 0) / byItem.size : 0);
  // (Classic Cinema is films: a television series is never in it, however old)
  for (const k of [...GENRES, 'arts', 'eras', 'classic', 'world', 'edu']) if (mean(k) >= MIN_SCORE && !(k === 'classic' && c.type === 'series')) set.add(k);
  const fr = c.type === 'series' ? FRANCHISE.get(franchiseOf(c.series.sid)) : null;
  if (fr && fr.series.size > 1) {
    // content genres pass between versions; format does not (a live-action Batman is not a cartoon)
    for (const k of GENRES) if (k !== 'anim' && k !== 'anime') {
      const firm = [...fr.items.values()].filter(sc => (sc[k] || 0) >= 0.8).length;
      if (firm >= 2 && firm / fr.items.size >= 0.3) set.add(k);
    }
    const own = (SMETA.get(c.series.sid) || {}).kind;
    if (own !== 'live-action' && (fr.kinds.has('animated') || fr.kinds.has('anime'))) set.add('anim');
  }
  // animation is a property of the whole series: any upload of Rugrats is a cartoon,
  // whether or not its uploader said so. A fifth of the uploads saying so, firmly, is enough.
  if (c.type === 'series' && byItem.size >= 2) for (const k of ['anim', 'anime']) {
    const firm = [...byItem.values()].filter(sc => (sc[k] || 0) >= 0.8).length;
    if (firm >= 2 && firm / byItem.size >= 0.2) set.add(k);
  }
  if (set.has('anime')) set.add('anim');
  // Kids & Family: children's or family audience, and nothing adult-oriented
  const adultish = mean('adultanim') >= 0.2 || mean('adultcontent') > 0 || c.adult;
  if (adultish) set.delete('family');
  else if (mean('family') >= MIN_SCORE) set.add('family');
  // media: mostly feature films, or mostly television episodes
  if (c.type !== 'series') {
    const films = pool.filter(p => p.kind === 'feature' && !p.sid).length / pool.length;
    const eps = pool.filter(p => p.tags.has('tv')).length / pool.length;
    if (films >= 0.6) set.add('cinema');
    if (eps >= 0.6) set.add('tv');
    // classic cinema: mostly films from before 1960
    const dated = pool.filter(p => p.year && !p.sid);
    if (films >= 0.6 && dated.length >= 3 && median(dated.map(p => p.year)) < 1960) set.add('classic');
  }
  // decades
  const decades = new Map();
  let dated = 0;
  for (const p of pool) if (p.decade) { dated++; decades.set(p.decade, (decades.get(p.decade) || 0) + 1); }
  if (r && r.d) decades.set(r.d, Infinity);
  const ds = [...decades].filter(([d, n]) => n === Infinity || (dated >= 3 && n / dated >= 1 / 3)).map(([d]) => 'd' + d).filter(id => GUIDE_IDS.includes(id));
  return [...set].filter(id => GUIDE_IDS.includes(id)).concat(ds);
}
const chCats = new Map(active.map(ch => [ch.cfg.num, categoriesOf(ch)]));
// A channel that only an earlier edition still in the manifest has (one leaving at the
// change) keeps what a previous build published for it, or else its type and band.
if (fs.existsSync(IN('tv-manifest.json')) && !args.fresh) {
  const pm = JSON.parse(fs.readFileSync(IN('tv-manifest.json'), 'utf8')), K = pm.classes;
  const was = new Map();
  if (K) { const n = TVEngine.dec(K.nums, true), cm = TVEngine.dec(K.cm), dm = TVEngine.dec(K.dm);
    n.forEach((num, i) => was.set(num, [...K.cats.filter((_, b) => cm[i] & (1 << b)), ...K.decades.filter((_, b) => dm[i] & (1 << b))])); }
  for (const ed of pm.editions || []) for (const c of ed.channels) if (!chCats.has(c.num))
    chCats.set(c.num, (was.get(c.num) || [c.type === 'series' ? 'series' : c.type === 'mix' ? 'mixes' : null, c.cat]).filter(id => id && GUIDE_IDS.includes(id) && id !== 'adult'));
}
// published as two bit masks per channel number (categories that are not decades, and decades)
const CAT_BITS = CATEGORIES.filter(k => k.kind !== 'decade').map(k => k.id), DEC_BITS = CATEGORIES.filter(k => k.kind === 'decade').map(k => k.id);
if (CAT_BITS.length > 31 || DEC_BITS.length > 31) throw new Error('too many guide categories for a 32-bit mask');
const classes = (() => {
  const nums = [...chCats.keys()].sort((a, b) => a - b);
  const mask = (ids, bits) => ids.reduce((m, id) => bits.includes(id) ? m | (1 << bits.indexOf(id)) : m, 0) >>> 0;
  return { cats: CAT_BITS, decades: DEC_BITS, nums: TVEngine.enc(nums, true),
    cm: TVEngine.enc(nums.map(n => mask(chCats.get(n), CAT_BITS))), dm: TVEngine.enc(nums.map(n => mask(chCats.get(n), DEC_BITS))) };
})();
// Network interludes: a minute or two from the first decade of film, family-safe,
// for the last few minutes of a broadcast day that no programme fits.
const filler = progs.filter(p => p.secs >= 20 && p.secs <= 240 && p.year <= 1912 && p.family && !p.serial && !p.parts)
  .sort((a, b) => a.year - b.year || a.title.localeCompare(b.title)).slice(0, 160);

// Programme ids. Every programme on at least one channel gets one, fixed for
// the edition. A series' episodes get consecutive ids in broadcast order, so its
// channel needs only its first id and count; the rest are ordered by decade,
// genre and year, so the records a channel needs tend to share chunks.
const used = new Map();
const use = p => used.get(p);
progs.forEach((p, i) => { p.ix = i; });
for (const ch of [...active].filter(c => c.cfg.type === 'series').sort((a, b) => a.cfg.num - b.cfg.num))
  for (const p of ch.pool) if (!used.has(p)) used.set(p, used.size);
{
  const rest = new Set();
  for (const ch of active) if (ch.cfg.type !== 'series') for (const p of ch.pool) if (!used.has(p)) rest.add(p);
  for (const p of filler) if (!used.has(p)) rest.add(p);
  [...rest].sort((a, b) => a.decade - b.decade || (a.genres[0] || '').localeCompare(b.genres[0] || '') || a.year - b.year || a.ix - b.ix)
    .forEach(p => used.set(p, used.size));
}

// Tags added after version 5 go at the end, so that every earlier tag keeps its bit and a
// programme that does not carry the new tag keeps its record (and a series its loop)
const LATE_TAGS = ['mature'];
const TAGS = [...[...new Set([...DAYPARTS.flatMap(d => [...d.prefer, ...d.avoid]), ...EVENTS.flatMap(e => [...(e.prefer || []), ...(e.only || [])]),
  ...CHANNELS.flatMap(c => c.watershed || [])])].filter(t => !LATE_TAGS.includes(t)).sort(), ...LATE_TAGS];
if (TAGS.length > 31) throw new Error('too many scheduling tags for a 32-bit mask: ' + TAGS.length);
const bitsOf = p => TAGS.reduce((b, t, i) => p.tags.has(t) ? b | (1 << i) : b, 0);

function channelOut(ch, plan) {
  const c = ch.cfg;
  const evs = EVENTS.filter(e => (c.events || []).includes(e.id) || (e.channels || []).includes(c.num)).map(e => e.id);
  const out = { num: c.num, id: c.id, name: c.name, short: c.short, cat: c.cat, type: c.type, desc: c.desc,
    color: c.color, logo: c.logo, strategy: c.strategy, seed: c.seed || c.id,
    hours: Math.round(ch.hours * 10) / 10, count: ch.pool.length };
  if (c.audience) out.audience = c.audience;
  if (c.adult) out.adult = 1;
  if (c.series) out.series = c.series;
  if (c.was) out.was = c.was;
  if (c.blockTitle) out.blockTitle = c.blockTitle;
  else out.blockTitle = c.cat === 'anim' || c.num === 401 ? 'Cartoon Carnival' : c.num === 501 ? 'Nickelodeon Program' : 'Short Subjects';
  if (c.strategy === 'sequential') {
    const order = c._pool ? [...ch.pool] : [...ch.pool].sort((a, b) => c.rules?.onlySerials
      ? (a.serialYear - b.serialYear || a.series.localeCompare(b.series) || a.ep - b.ep)
      : (a.year - b.year || (a.series || '').localeCompare(b.series || '') || (a.ep || 0) - (b.ep || 0) || a.title.localeCompare(b.title)));
    out.seq = order.map(use);
    return out;
  }
  out.dayparts = !!c.dayparts;
  // a pool too small to fill a broadcast day without repeating starts another
  // pass instead of falling back to interludes; a larger one never repeats in a day
  if (ch.hours < 30) out.repeatInDay = true;
  const ws = [...(c.watershed || []), ...(!c.adult && ch.pool.some(p => p.tags.has('mature')) ? ['mature'] : [])];
  if (ws.length) out.watershed = [...new Set(ws)];
  if (evs.length) out.events = evs;
  if (c.timeline) out.timeline = c.timeline;
  // the channel's lanes: its whole pool, each `only` event's share of it, and
  // each timeline hour-range's years (see the engine's Stream)
  const lanes = { '': ch.pool };
  for (const id of evs) {
    const e = EVENTS.find(e => e.id === id);
    if (e.only) lanes['ev:' + id] = ch.pool.filter(p => e.only.some(t => p.tags.has(t)));
  }
  (c.timeline || []).forEach((w, i) => { lanes['tl:' + i] = ch.pool.filter(p => p.year >= w.years[0] && p.year <= w.years[1]); });
  const pad = s => Math.max(5, Math.ceil(s / 300) * 5) * 60000;
  const laneOut = (key, list) => {
    const L = { pool: { f: [], m: [], s: [] } };
    for (const p of list) L.pool[KEY[p.kind]].push(use(p));
    // in id order: what a catalogue edition's pool file decodes to
    for (const k of 'fms') L.pool[k].sort((a, b) => a - b);
    const of = k => list.filter(p => KEY[p.kind] === k);
    const least = k => of(k).reduce((m, p) => Math.min(m, pad(p.secs)), 864e5);   // (no spread: a pool can hold 600,000)
    L.minPad = { f: least('f'), m: least('m') };
    const w = plan?.W?.[c.num]?.[key];
    L.W = {};
    for (const k of 'fms') L.W[k] = Math.max(1, Math.min(L.pool[k].length, w?.[k] || Math.ceil(L.pool[k].length / 7)));
    return L;
  };
  Object.assign(out, laneOut('', ch.pool));
  for (const key of Object.keys(lanes)) if (key) {
    if (!lanes[key].length) { warn(c.num, `${key} has no programmes; that part of the day draws on the whole channel`); continue; }
    (out.lanes ||= {})[key] = laneOut(key, lanes[key]);
  }
  const H = k => ch.pool.filter(p => KEY[p.kind] === k);
  const avg = k => { const l = H(k); return l.length ? l.reduce((s, p) => s + p.secs, 0) / l.length : 1; };
  if (c.mix) out.mix = c.mix;
  else {
    // Pick slot kinds in proportion to what the pool holds, by time.
    const f = hrs(H('f')) / (avg('f') / 3600), m = hrs(H('m')) / (avg('m') / 3600), b = hrs(H('s')) / 0.5;
    const tot = f + m + b || 1;
    out.autoMix = { feature: +(f / tot).toFixed(3), mid: +(m / tot).toFixed(3), block: +(b / tot).toFixed(3) };
  }
  return out;
}
{
  const first = new Map();
  for (const p of progs) if (p.serial) first.set(p.series, Math.min(first.get(p.series) ?? Infinity, p.year));
  for (const p of progs) if (p.serial) p.serialYear = first.get(p.series);
}

const probe = TVEngine.create({ network: NETWORK, editions: [{ id: 'probe', from: 0, channels: [], progs: [] }] });
const dayOf = ymd => probe.dayIndexAt(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10), 17));
const EPOCH_DAY = dayOf(NETWORK.epoch);
const version = `${NETWORK.scheduleVersion}.${NETWORK.algorithm}`;

// the whole programme table, indexed by id (in memory; a catalogue edition
// publishes it as record chunks)
const TABLE = new Array(used.size);
for (const [p, i] of used) TABLE[i] = [p.id, p.secs, p.title, p.year || 0, bitsOf(p), p.file, p.alts && p.alts.length ? p.alts : 0,
  p.parts || 0, p.ep || 0, p.series || 0, p.se ?? -1];
function makeEdition(plan) {
  const chans = active.map(ch => channelOut(ch, plan));
  return { version, catalogue: eligible.catalogue, channels: chans, progs: TABLE, filler: filler.map(p => used.get(p)) };
}
const header = () => ({
  format: HOME ? 2 : 4,
  ...(HOME ? { home: { media: 'media/', directory: 'tv-directory.json', library: eligible.library || 'Home library' } } : {}),
  aliases: reg.aliases,
  network: { ...NETWORK, epochDay: EPOCH_DAY },
  categories: CATEGORIES,
  tags: TAGS,
  dayparts: DAYPARTS.map(d => ({ id: d.id, label: d.label, from: d.from, to: d.to, prefer: d.prefer, avoid: d.avoid, features: !!d.features })),
  events: EVENTS.map(({ channels, ...e }) => e),
});

// ------------------------------------------------------------ simulate
// days: a number, or a function of the channel. Measuring runs only the
// shuffle channels (a sequential channel has no stride to measure).
function simulate(ed, days, from, measuring) {
  const net = TVEngine.create({ ...header(), editions: [{ ...ed, id: 'sim', from: probe.dayStart(from) }] });
  net.measuring = !!measuring;
  const stats = {};
  const daysOf = typeof days === 'function' ? days : () => days;
  for (const c of ed.channels) {
    if (measuring && !c.pool) continue;
    const days = daysOf(c);
    const s = { days, airings: new Map(), picks: { f: 0, m: 0, s: 0 }, breakMs: 0, fillerMs: 0, totalMs: 0, slots: 0, errors: [] };
    const kindOfP = {}; if (c.pool) for (const k of 'fms') for (const p of c.pool[k]) kindOfP[p] = k;
    const t0 = net.dayStart(from), t1 = net.dayStart(from + days);
    const slots = net.slotsBetween(c.num, t0, t1);
    s.reach = {};
    if (c.pool) for (let d = from; d < from + days; d++) {
      const r = net.day(net.editions[0].byNum[c.num], d).reach;
      for (const k in r) s.reach[k] = Math.max(s.reach[k] || 0, r[k]);
    }
    let prev = null;
    for (const sl of slots) {
      if (prev && sl.start !== prev.end) s.errors.push(`gap/overlap at ${new Date(sl.start).toISOString()}`);
      prev = sl;
      let at = sl.start;
      for (const it of sl.items) {
        if (it.start !== at) s.errors.push(`item gap in slot at ${new Date(sl.start).toISOString()}`);
        at = it.end;
        const len = it.end - it.start;
        if (it.card) s.breakMs += len;
        else if (c.pool && !(it.p in kindOfP)) s.fillerMs += len;
        else if (it.part <= 0) {
          (s.airings.get(it.p) || s.airings.set(it.p, []).get(it.p)).push(it.start);
          if (c.pool) s.picks[kindOfP[it.p]]++;
        }
      }
      if (at !== sl.end) s.errors.push(`slot does not fill at ${new Date(sl.start).toISOString()}`);
      if ((sl.end - sl.start) % net.GRID) s.errors.push(`off-grid slot at ${new Date(sl.start).toISOString()}`);
      s.slots++;
    }
    s.totalMs = slots.length ? slots[slots.length - 1].end - slots[0].start : 0;
    // one channel's permutations are no use to the next: keep the memo small
    net.cache = {}; net.cacheKeys = []; net.heavyKeys = []; net.heavy = 0;
    if (slots.length && (slots[0].start > t0 || slots[slots.length - 1].end < t1)) s.errors.push('schedule does not cover the simulated span');
    stats[c.num] = s;
  }
  return stats;
}

// W, each stream's daily stride, is measured: build once with a guess, run four
// weeks of broadcast days, and set W to the furthest any day's choosing read
// into that stream, so consecutive days never read the same stretch. A second
// pass settles it (W barely changes reach). See Stream in the engine.
const from = EPOCH_DAY;
let ed = makeEdition(null);
const W = {}, MIN_PASS_DAYS = 1;
for (let pass = 0, changed = true; pass < 5 && changed; pass++) {
  // W only ever grows, so this settles; a stride a little long costs nothing
  // but a few titles skipped for one pass of the pool
  const st = simulate(ed, 28, from, true);
  changed = false;
  for (const c of ed.channels) if (c.pool) {
    W[c.num] ||= {};
    for (const [lk, r] of Object.entries(st[c.num].reach)) {
      const [key, k] = lk.split('|');
      const cur = (W[c.num][key] ||= {});
      const n = (key ? c.lanes[key] : c).pool[k].length, w = Math.min(r, Math.max(1, Math.ceil(n / MIN_PASS_DAYS)));
      if (!(cur[k] >= w)) { cur[k] = w; changed = true; }
    }
  }
  ed = makeEdition({ W });
}
// Sequential channels play a fixed loop: two days show it fills the schedule
// without a gap (the audit gives their loop length); shuffle channels run SIM_DAYS.
const stats = simulate(ed, c => c.pool ? SIM_DAYS : 2, from);

// ------------------------------------------------------------ editions
const OUT = IN('tv-manifest.json');
const hashOf = o => TVEngine.hash32(JSON.stringify(o)).toString(36);
// A catalogue edition (format 4) publishes what the page does not need at once
// as files of its own under tv/<edition>/ (see "catalogue editions" in the
// engine): each shuffle channel's pools (c/<num>.json) and the programme records
// in chunks of CHUNK ids (r/<k>.json). The inline edition keeps the channel list
// and each sequential channel's order and running times.
const CHUNK = 256;
const STORE = HOME ? null : (() => {
  const { enc } = TVEngine;
  const files = new Map();       // path within the store -> JSON text
  // trailing fields equal to their defaults are left off: [item, title, year, file '', alts 0, ep 0, series 0, season -1, parts 0]
  const DEF = [undefined, undefined, 0, '', 0, 0, 0, -1, 0];
  const trim = r => { while (r.length > 2 && r[r.length - 1] === DEF[r.length - 1]) r.pop(); return r; };
  for (let k = 0; k * CHUNK < TABLE.length; k++) {
    const recs = TABLE.slice(k * CHUNK, (k + 1) * CHUNK).map(t => trim([t[0], t[2], t[3], t[5] || '', t[6] || 0, t[8] || 0, t[9] || 0, t[10],
      t[7] && t[7].length ? t[7].map(x => (x[1] && x[1].length ? [x[0], x[1]] : [x[0]])) : 0]));
    files.set(`r/${k}.json`, JSON.stringify(recs));
  }
  const partsOf = ids => { const o = {}; for (const i of ids) { const pt = TABLE[i][7]; if (pt && pt.length) o[i] = pt.map(x => x[2]); } return Object.keys(o).length ? o : undefined; };
  const lane = L => {
    const ids = [...L.pool.f, ...L.pool.m, ...L.pool.s].sort((a, b) => a - b);
    const o = { ids: enc(ids, true), s: enc(ids.map(i => TABLE[i][1])), t: enc(ids.map(i => TABLE[i][4])), W: L.W, minPad: L.minPad };
    const pt = partsOf(ids); if (pt) o.parts = pt;
    return o;
  };
  const channels = ed.channels.map(c => {
    const { pool, W, minPad, lanes, seq, ...meta } = c;
    // a series channel's page needs its kind, years and seasons (the audits keep the rest)
    if (meta.series) meta.series = { kind: meta.series.kind, years: meta.series.years, seasons: meta.series.seasons };
    // leave out what the engine derives (TVEngine.fillDefaults), when it derives exactly this
    for (const k of ['seed', 'blockTitle', 'short', 'color', 'logo', 'desc']) {
      if (!(k in meta)) continue;
      const probe = TVEngine.fillDefaults({ ...meta, [k]: undefined });
      if (JSON.stringify(probe[k]) === JSON.stringify(meta[k])) delete meta[k];
    }
    if (seq) {
      const contiguous = seq.every((p, i) => p === seq[0] + i);
      const pt = partsOf(seq), secs = enc(seq.map(i => TABLE[i][1]));
      if (contiguous) { meta.range = [seq[0], seq.length]; meta.secs = secs; if (pt) meta.parts = pt; return meta; }
      // a long configured run (a whole collection in year order) is a file of its own, like a pool
      if (seq.length > 400) {
        const d = { seqx: enc(seq), secs }; if (pt) d.parts = pt;
        files.set(`c/${c.num}.json`, JSON.stringify(d));
        meta.ext = 1;
        return meta;
      }
      meta.seqx = enc(seq); meta.secs = secs; if (pt) meta.parts = pt;
      return meta;
    }
    const d = lane({ pool, W, minPad });
    if (lanes) { d.lanes = {}; for (const k of Object.keys(lanes)) d.lanes[k] = lane(lanes[k]); }
    files.set(`c/${c.num}.json`, JSON.stringify(d));
    meta.ext = 1;
    return meta;
  });
  let h = 0;
  for (const [f, txt] of [...files].sort((a, b) => a[0] < b[0] ? -1 : 1)) h = TVEngine.hash32(h + '|' + f + '|' + TVEngine.hash32(txt));
  return { files, channels, hash: h.toString(36) };
})();
ed.id = 'e' + (STORE ? hashOf({ v: version, h: header(), c: STORE.channels, s: STORE.hash, f: ed.filler, n: TABLE.length })
  : hashOf({ v: version, h: header(), c: ed.channels, p: ed.progs, f: ed.filler }));
// the edition as published
const published = () => STORE ? {
  id: ed.id, version, catalogue: ed.catalogue, store: `tv/${ed.id}/`, count: TABLE.length, chunk: CHUNK,
  channels: STORE.channels, filler: ed.filler, fillerS: TVEngine.enc(ed.filler.map(i => TABLE[i][1])), fillerT: TVEngine.enc(ed.filler.map(i => TABLE[i][4])),
} : ed;
let editions = [{ ...published(), from: probe.dayStart(EPOCH_DAY) }];
let note = 'first edition, from the network epoch';
if (fs.existsSync(OUT) && !args.fresh) {
  const prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const last = prev.editions[prev.editions.length - 1];
  if (last.id === ed.id) { editions = prev.editions; note = `unchanged (edition ${ed.id})`; }
  else {
    // Activate at a broadcast-day boundary that has not yet started, so no
    // viewer sees today's schedule rewritten under them.
    const tomorrow = probe.dayIndexAt(Date.now()) + 1;
    // --activate=YYYY-MM-DD takes over at that broadcast day's 6:00 AM ET (the
    // default is tomorrow's). --activate=YYYY-MM-DDTHH:MM takes over at that
    // Eastern time today or later, on the 5-minute grid: programmes running at
    // that moment are cut there, once, and the guide says so.
    let fromMs;
    if (HOME && !args.activate) {
      // at home a rebuild takes over at the next 5-minute mark (at least a minute away)
      const t = Date.now() + 60000, g = 5 * 60000;
      args.activate = true; args._homeFrom = Math.ceil(t / g) * g;
    }
    const am = args._homeFrom ? null : String(args.activate || '').match(/^(\d{4}-\d\d-\d\d)(?:T(\d\d):(\d\d))?$/);
    if (args._homeFrom) fromMs = args._homeFrom;
    else if (args.activate && !am) throw new Error('--activate=YYYY-MM-DD or YYYY-MM-DDTHH:MM (Eastern)');
    if (am && am[2]) {
      fromMs = probe.dayStart(dayOf(am[1])) + ((+am[2] - 6) * 60 + +am[3]) * 60000;
      if ((+am[3]) % 5) throw new Error('--activate time must be on the 5-minute grid');
      if (fromMs < Date.now() + 5 * 60000 && !args.force) throw new Error('--activate must be at least five minutes in the future');
    } else if (!args._homeFrom) {
      const day = am ? dayOf(am[1]) : tomorrow;
      if (day < tomorrow && !args.force) throw new Error('--activate must be a future broadcast day (or pass --force)');
      fromMs = probe.dayStart(day);
    }
    const keep = prev.editions.filter(e => e.from < fromMs).slice(-1);    // the one on the air now
    editions = [...keep, { ...published(), from: keep.length ? fromMs : probe.dayStart(EPOCH_DAY) }];
    note = keep.length ? `new edition ${ed.id} activates ${new Date(fromMs).toISOString()} after ${keep[0].id}` : `edition ${ed.id}`;
  }
}
// Continuity across an edition change: a sequential channel that the new
// edition leaves exactly as it was -- the same number and id, the same
// programmes in the same order with the same running times, the same records
// for them, under the same network rules -- carries on its loop from where it
// began (`epoch`) instead of starting over at the change. The engine then cuts
// nothing on it at the change (TVEngine seqEpoch). This sits outside the
// edition's id: it says when the loop began, not what the channel is.
if (STORE && editions.length > 1) {
  const [K, N] = editions.slice(-2);
  const prevMan = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  // the scheduling rules (everything in the header but the guide's categories)
  const rules = Object.entries(header()).filter(([k]) => k !== 'categories');
  // a tag appended to the list changes no record that does not carry it
  const tagsGrew = t => Array.isArray(prevMan.tags) && t.length >= prevMan.tags.length && prevMan.tags.every((x, i) => t[i] === x);
  const sameRules = rules.every(([k, v]) => k === 'tags' ? tagsGrew(v) : JSON.stringify(v) === JSON.stringify(prevMan[k]));
  const kdir = path.join(ROOT, K.store || '');
  if (sameRules && K.store && fs.existsSync(kdir)) {
    // Programme ids are positions in each edition's table, so they shift when anything
    // before them changes: a run is compared by what it plays -- each programme's record,
    // running time and part lengths, in order -- not by its ids.
    const kText = f => { try { return fs.readFileSync(path.join(kdir, f), 'utf8'); } catch { return null; } };
    const kChunks = new Map(), nChunks = new Map();
    const recK = i => { const k = Math.floor(i / K.chunk); if (!kChunks.has(k)) kChunks.set(k, JSON.parse(kText(`r/${k}.json`) || '[]')); return kChunks.get(k)[i % K.chunk]; };
    const recN = i => { const k = Math.floor(i / CHUNK); if (!nChunks.has(k)) nChunks.set(k, JSON.parse(STORE.files.get(`r/${k}.json`) || '[]')); return nChunks.get(k)[i % CHUNK]; };
    const runOf = (c, dataOf, rec) => {
      const d = c.ext ? dataOf(c.num) : c;
      if (!d) return null;
      const ids = c.range ? Array.from({ length: c.range[1] }, (_, i) => c.range[0] + i) : TVEngine.dec(d.seqx, false);
      const secs = TVEngine.dec(c.ext ? d.secs : c.secs), parts = (c.ext ? d.parts : c.parts) || {};
      return JSON.stringify(ids.map((i, j) => [rec(i), secs[j], parts[i] || 0]));
    };
    const kData = n => { const t = kText(`c/${n}.json`); return t ? JSON.parse(t) : null; };
    const nData = n => JSON.parse(STORE.files.get(`c/${n}.json`));
    const kBy = new Map(K.channels.map(c => [c.num, c]));
    let carried = 0, restarted = 0;
    for (const c of N.channels) {
      if (c.strategy !== 'sequential') continue;
      const o = kBy.get(c.num);
      const same = o && o.strategy === 'sequential' && o.id === c.id && runOf(o, kData, recK) === runOf(c, nData, recN);
      if (same) { c.epoch = o.epoch != null ? o.epoch : K.from; carried++; } else restarted++;
    }
    console.log(`  continuity: ${carried} sequential channels carry on across ${K.id} -> ${N.id}; ${restarted} start their run at the change`);
  }
}
const manifest = { ...header(), classes, editions };

// ------------------------------------------------------------ audit
const fmtH = h => h >= 10 ? h.toFixed(0) : h.toFixed(1);
const DAY = 864e5;
const rows = [];
const errs = [];
const edByNum = new Map(ed.channels.map(x => [x.num, x]));
for (const ch of lineup) {
  const c = ch.cfg;
  if (!ch.active) { rows.push({ c, ch }); continue; }
  const o = edByNum.get(c.num), s = stats[c.num];
  let minGap = Infinity, within7 = 0, aired = 0;
  for (const times of s.airings.values()) {
    aired++;
    for (let i = 1; i < times.length; i++) minGap = Math.min(minGap, times[i] - times[i - 1]);
    if (times.some((t, i) => i && t - times[i - 1] < 7 * DAY)) within7++;
  }
  const loop = c.strategy === 'sequential' ? ch.hours / 24 : null;
  if (c.strategy === 'shuffle' && within7 && ch.hours < 24 * 7) warn(c.num, `pool is ${fmtH(ch.hours)} h, under a week, so some titles repeat within 7 days`);
  if (s.fillerMs / s.totalMs > 0.03) warn(c.num, `${(100 * s.fillerMs / s.totalMs).toFixed(1)}% of air time is network interludes`);
  if (s.errors.length) { errs.push(`${c.num}: ${s.errors.slice(0, 3).join('; ')}`); warn(c.num, 'SCHEDULE ERRORS: ' + s.errors.length); }
  rows.push({ c, ch, o, s, minGap, within7, aired, loop });
}
const act = rows.filter(r => r.ch.active);
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '–';
let md = `# Channel audit

Generated by \`node tools/tv/build-tv.mjs\` from catalogue ${eligible.catalogue} (the whole Picture Show On Demand catalogue,
every technically playable programme), schedule version ${version}, edition \`${ed.id}\`.
Every figure is measured by running the broadcast engine itself over ${SIM_DAYS} broadcast days from ${NETWORK.epoch}.

- **${act.length} channels on the air.** By guide category (a channel counts under every category that fits it, so these add up to more): ${CATEGORIES.filter(k => k.kind !== 'decade').map(k => `${k.label} ${act.filter(r => (chCats.get(r.c.num) || []).includes(k.id)).length}`).join(' · ')}. By decade: ${CATEGORIES.filter(k => k.kind === 'decade').map(k => `${k.label} ${act.filter(r => (chCats.get(r.c.num) || []).includes(k.id)).length}`).join(' · ')}.
- ${rows.length - act.length} candidate channel(s) held back, each with its reason below. Version 2 has no universal 25-programme / 72-hour
  minimum: a channel needs a number of unique programmes that suits its kind (\`THRESHOLDS\` in channels.mjs; a dedicated series
  needs three episodes), and a short rotation is a warning, not a reason to switch a channel off.
- Dedicated television series channels are generated from the catalogue: see [SERIES-DISCOVERY.md](SERIES-DISCOVERY.md). Where
  every programme of the catalogue went: [CATALOGUE-AUDIT.md](CATALOGUE-AUDIT.md). How eligibility works: [ELIGIBILITY.md](ELIGIBILITY.md).
- ${progs.length.toLocaleString()} broadcastable programmes, ${fmtH(hrs(progs))} hours (${dupes} duplicate copies of the same short collapsed;
  ${dropped.length} cleared titles held off the air on editorial grounds, listed below).
- ${used.size.toLocaleString()} programmes are scheduled on at least one channel.

Columns: **Programmes / Hours** — the channel's eligible pool. **Aired** — distinct programmes it broadcast in ${SIM_DAYS} days.
**Repeat ≤7d** — share of those that aired again within seven days. **Shortest gap** — the soonest any programme came back.
**Breaks** — station-break and up-next cards that pad programmes to the 5-minute grid; **Interludes** — network filler shorts that fill the
last minutes of a broadcast day nothing else fits. Sequential channels loop; **Loop** is how long one pass takes.

| # | Channel | Type | Strategy | Programmes | Hours | Aired (${SIM_DAYS}d) | Repeat ≤7d | Shortest gap | Loop | Breaks | Interludes |
|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
`;
for (const r of act) {
  const { c, ch, s } = r;
  md += `| ${c.num} | ${c.name} | ${c.type} | ${c.strategy} | ${ch.pool.length} | ${fmtH(ch.hours)} | ${r.aired} | ${pct(r.within7, r.aired)} | ${isFinite(r.minGap) ? (r.minGap / DAY).toFixed(1) + ' d' : 'none'} | ${r.loop ? r.loop.toFixed(1) + ' d' : '–'} | ${pct(s.breakMs, s.totalMs)} | ${pct(s.fillerMs, s.totalMs)} |\n`;
}
md += `\n## Held back\n\nCandidates that the eligible catalogue does not yet fill, and series with eligible episodes that are not series channels.\n\n`;
const off = rows.filter(r => !r.ch.active);
md += off.length ? off.map(r => `- **${r.c.num || 'series'} ${r.c.name}** — ${r.ch.why}.`).join('\n') + '\n' : 'None.\n';
md += `\n## Warnings\n\n`;
const wl = Object.entries(warnings);
const nameOf = n => (lineup.find(ch => ch.cfg.num == n) || { cfg: { name: '?', short: '?' } }).cfg;
md += wl.length ? wl.map(([n, ws]) => `- **${n}** ${nameOf(n).name}: ${ws.join('; ')}.`).join('\n') + '\n' : 'None.\n';
md += `\n## Shared programming\n\nPairs of channels where at least 80% of the smaller one's hours also air on the other, and the shared hours are at least 40% of the larger one's (a genre channel inside the everything-channel is expected and not listed). Two shuffle channels sharing 85% of both are treated as one channel and the smaller is held back.\n\n`;
md += overlaps.length ? overlaps.map(o => `- ${o.a} ${nameOf(o.a).short} ↔ ${o.b} ${nameOf(o.b).short}: ${Math.round(o.r * 100)}% of the smaller, ${Math.round(o.both * 100)}% of the larger (${fmtH(o.shared)} h)`).join('\n') + '\n' : 'None.\n';
md += `\n## Retrospectives and series: first titles in order\n\nPerformer, director and collection channels (900s) and dedicated series channels (1000 onward) play in order and loop.\n\n`;
for (const r of act.filter(r => r.c.strategy === 'sequential' && r.c.num >= 900)) {
  const o = r.o, list = o.seq.slice(0, 6).map(i => ed.progs[i]).map(p => `${p[2]}${p[3] ? ' (' + p[3] + ')' : ''}`);
  md += `- **${r.c.num} ${r.c.name}** (${o.seq.length}): ${list.join(' · ')}${o.seq.length > 6 ? ' …' : ''}\n`;
}
md += `\n## Held off the air on editorial grounds\n\nThese pass the rights rule and remain On Demand, but are not broadcast unattended (tools/tv/review.json \`no_broadcast\`).\n\n`;
md += dropped.map(d => `- ${d.title} — ${d.why}`).join('\n') + '\n';

console.log(`tv: ${act.length} channels on the air, ${off.length} held back; ${used.size} programmes scheduled; ${note}`);
for (const r of off) console.log(`  held back ${r.c.num || (r.c.type === 'mix' ? 'mix' : 'series')} ${r.c.name}: ${r.ch.why}`);
if (errs.length) { console.error('SCHEDULE ERRORS:\n  ' + errs.join('\n  ')); process.exitCode = 1; }
if (args.debug) for (const c of ed.channels) if (c.pool && String(c.num) === String(args.debug)) {
  const s = stats[c.num];
  for (const k of 'fms') {
    const set = new Set(c.pool[k]); let rep = 0, n = 0;
    for (const [p, t] of s.airings) if (set.has(p)) { n++; if (t.some((x, i) => i && x - t[i - 1] < 7 * DAY)) rep++; }
    let best = null;
    for (const [p, t] of s.airings) if (set.has(p)) for (let i = 1; i < t.length; i++) if (!best || t[i] - t[i - 1] < best[1]) best = [p, t[i] - t[i - 1], t[i - 1], t[i]];
    if (best) console.log('  closest', k, ed.progs[best[0]][2], ed.progs[best[0]][1] + 's', (best[1] / 36e5).toFixed(2) + 'h', new Date(best[2]).toISOString(), new Date(best[3]).toISOString());
    console.log(k, 'N', c.pool[k].length, 'W', c.W[k], 'cycle days', (c.pool[k].length / c.W[k]).toFixed(1), 'aired', n, 'rep7', rep, 'reach', JSON.stringify(Object.fromEntries(Object.entries(s.reach).filter(([x]) => x.endsWith(k)))));
  }
}
if (!args.check && HOME) {
  writeReports({ ROOT, AUDIT, CANDS, lineup, reg, edition: ed.id, stats, progs, used, version, eligibleCount: 0, home: HOME });
  fs.writeFileSync(REG_PATH, JSON.stringify(reg, null, 1) + '\n');
  fs.writeFileSync(OUT, JSON.stringify(manifest));
  console.log(`  wrote ${OUT} and the channel directory`);
} else if (!args.check) {
  const rep = writeReports({ ROOT, AUDIT, CANDS, lineup, reg, edition: ed.id, stats, progs, used, version, eligibleCount: AUDIT.eligible_programmes, adultSeries, heldSeries });
  fs.writeFileSync(REG_PATH, JSON.stringify(reg, null, 1) + '\n');
  console.log(`  reports: ${rep.scheduled} unique programmes scheduled (${rep.memberships} channel memberships), ${rep.seriesOn} series channels, ${rep.dirCount} series and ${rep.mixCount} mixed-media candidates in the guide directory (${rep.mixesOn} mixes on the air)`);
  const json = JSON.stringify(manifest);
  fs.writeFileSync(OUT, json);
  // the catalogue edition's files, and no store an edition in the manifest no longer uses
  const TVDIR = path.join(ROOT, 'tv');
  if (STORE) {
    const dir = path.join(TVDIR, ed.id);
    if (!fs.existsSync(path.join(dir, '.complete'))) {
      fs.rmSync(dir, { recursive: true, force: true });
      for (const sub of ['c', 'r']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
      let bytes = 0;
      for (const [f, txt] of STORE.files) { fs.writeFileSync(path.join(dir, f), txt); bytes += txt.length; }
      fs.writeFileSync(path.join(dir, '.complete'), String(STORE.files.size));
      console.log(`  wrote tv/${ed.id}/: ${STORE.files.size} files, ${(bytes / 1048576).toFixed(1)} MB`);
    }
  }
  const keepDirs = new Set(manifest.editions.filter(e => e.store).map(e => e.store.replace(/^tv\//, '').replace(/\/$/, '')));
  if (fs.existsSync(TVDIR)) for (const d of fs.readdirSync(TVDIR)) if (/^e[0-9a-z]+$/.test(d) && !keepDirs.has(d)) {
    fs.rmSync(path.join(TVDIR, d), { recursive: true, force: true }); console.log(`  removed tv/${d}/ (no edition uses it)`);
  }
  fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs/CHANNEL-AUDIT.md'), md);
  console.log(`  wrote data/tv-manifest.json (${(json.length / 1024).toFixed(0)} KB) and docs/CHANNEL-AUDIT.md`);
} else process.stdout.write(md);
