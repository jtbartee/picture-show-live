// The Picture Show television network: every channel, as configuration.
//
// Adding, renaming, renumbering or retiring a channel is an edit to this file
// followed by `node tools/tv/build-tv.mjs` -- the scheduling engine never needs
// to change. See docs/TV.md ("Channel management") for the full field reference.
//
// A channel's `rules` pick programmes out of data/tv-eligible.json.gz (every
// technically playable programme in the On Demand catalogue). Tags are the catalogue's own genre keys plus three the
// TV build derives itself: `cartoon`, `holiday` and `storybook`.
//
//   any:   [tags]    at least one must match
//   all:   [tags]    every one must match
//   none:  [tags]    none may match
//   match: 'regex'   on title + creator (+ the item's title, for a programme inside one)
//   not:   'regex'   ...must not match
//   years: [from,to] inclusive
//   kinds: ['feature','mid','short']   feature >= 40 min, short < 15 min
//   minSecs / maxSecs
//   serials: true    include chapter-serial episodes (sequential channels only)
//   paths:   [pathways]  only programmes whose recorded rights pathway is one of these
//   sources: [source ids] only programmes from these source integrations (tools/tv/sources.json)
//   family:  true    apply the family-safe filter (see build-tv.mjs)
//
// strategy 'sequential' plays the pool in year order (serials chapter by
// chapter) and loops it; 'shuffle' programmes each broadcast day from the pool
// with dayparts, events and repeat control.

export const NETWORK = {
  name: 'Picture Show',
  timeZone: 'America/New_York',       // network time: dayparts, events, broadcast day
  dayStartHour: 6,                    // the broadcast day runs 6:00 AM to 6:00 AM ET
  gridMinutes: 5,                     // every programme slot starts on a 5-minute mark
  blockMinutes: 30,                   // shorts are packaged into half-hour blocks
  epoch: '2026-12-07',                // first broadcast day (ET); the series loops anchor here
  scheduleVersion: 2,                 // bump to reshuffle every channel at the next activation
  algorithm: 2,                       // 2: a small channel may repeat within a day (v2)
};

// Guide categories, in the order the guide shows them. A channel belongs to every
// category that fits it (tools/tv/build-tv.mjs, "categories"): its type ("type"),
// the band of the line-up it was configured in ("band", with the numbers of that
// band), and what its programming is ("content"), measured from the catalogue
// metadata of what it actually schedules. "decade" categories are offered as a
// separate decade choice. One channel keeps one number and one schedule however
// many categories it appears under. `adult` is shown only to a viewer who has
// turned on adult channels (docs/TV.md, "Adult programming").
export const CATEGORIES = [
  { id: 'cinema',  label: 'Movies',             kind: 'band', range: [100, 199] },
  { id: 'series',  label: 'Television Series',  kind: 'type', range: [1000, 8999] },
  { id: 'anim',    label: 'Animation',          kind: 'band', range: [300, 399] },
  { id: 'anime',   label: 'Anime',              kind: 'content' },
  { id: 'family',  label: 'Kids & Family',      kind: 'band', range: [400, 499] },
  { id: 'comedy',  label: 'Comedy',             kind: 'content' },
  { id: 'drama',   label: 'Drama',              kind: 'content' },
  { id: 'scifi',   label: 'Science Fiction',    kind: 'content' },
  { id: 'fantasy', label: 'Fantasy',            kind: 'content' },
  { id: 'horror',  label: 'Horror',             kind: 'content' },
  { id: 'mystery', label: 'Mystery',            kind: 'content' },
  { id: 'crime',   label: 'Crime',              kind: 'content' },
  { id: 'action',  label: 'Action',             kind: 'content' },
  { id: 'adventure', label: 'Adventure',        kind: 'content' },
  { id: 'western', label: 'Westerns',           kind: 'content' },
  { id: 'doc',     label: 'Documentary',        kind: 'band', range: [600, 699] },
  { id: 'arts',    label: 'Music & Arts',       kind: 'band', range: [700, 799] },
  { id: 'eras',    label: 'Nostalgia',          kind: 'band', range: [500, 599] },
  { id: 'classic', label: 'Classic Cinema',     kind: 'content' },
  { id: 'world',   label: 'International',      kind: 'content' },
  { id: 'edu',     label: 'Educational',        kind: 'content' },
  { id: 'tv',      label: 'Mixed Television',   kind: 'band', range: [200, 299] },
  { id: 'retro',   label: 'Retrospectives',     kind: 'band', range: [900, 999] },
  { id: 'special', label: 'Specialty',          kind: 'band', range: [800, 899] },
  { id: 'mixes',   label: 'Catalogue Mixes',    kind: 'type', range: [9000, 9999] },
  { id: 'adult',   label: 'Adult',              kind: 'content', adult: true },
  ...[1890, 1900, 1910, 1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020]
    .map(d => ({ id: 'd' + d, label: d + 's', kind: 'decade' })),
];

// The mature-cinema tiers of tools/tv/classify.py that the Adult channel schedules at home.
// On the public network a programme airs on 818 when its classification says so (its
// `channel` attribute, tools/mature-audit.json); 'explicit' (pornography) and 'excluded'
// (anything suggesting minors, non-consent or exploitation) never do.
export const ADULT_TIERS = ['erotic', 'sexploitation', 'sexcomedy', 'rated', 'nudity', 'mature'];

// Channel types. 'series' is kept for a channel devoted to one recurring
// television series (or comparable episodic programme: a cartoon series, a
// chapter serial). Those are generated automatically from the catalogue by
// tools/tv/build-tv.mjs and never configured here. A performer's or director's
// films are a 'performer' or 'director' retrospective, not a series.
export const TYPES = ['series', 'mix', 'mixed', 'era', 'specialty', 'performer', 'director', 'collection'];

// What a channel needs to go on the air. These replace version 1's universal
// 25 programmes / 72 hours: television repeats, and a small channel that
// repeats is still a channel. A channel may set its own `min`. Total hours and
// repeat rates are reported in the audit as quality measures, never as gates.
export const THRESHOLDS = {
  series:   { count: 3,  why: 'a dedicated series needs three unique playable episodes' },
  feature:  { count: 5,  why: 'a feature-film channel needs five unique playable films' },
  shorts:   { count: 10, why: 'a cartoon or short-film channel needs ten unique playable programmes' },
  doc:      { count: 5,  why: 'a documentary channel needs five unique playable programmes' },
  tv:       { count: 5,  why: 'a mixed television channel needs five unique playable episodes' },
  mixed:    { count: 8,  why: 'a mixed channel needs eight unique playable programmes' },
  retro:    { count: 3,  why: 'a retrospective needs three playable titles' },
  specialty:{ count: 5,  why: 'a specialty channel needs five unique playable programmes' },
};

// Network dayparts (ET). A shuffle channel with `dayparts: true` leans each slot
// toward what suits the hour; it never cuts a programme already running.
export const DAYPARTS = [
  { id: 'morning',   label: 'Morning',     from: 6,  to: 10, prefer: ['comedy','family','cartoon','silentcomedy','short','documentary','musical'], avoid: ['horror','exploitation','crime','noir','war'] },
  { id: 'daytime',   label: 'Daytime',     from: 10, to: 16, prefer: ['drama','romance','western','documentary','comedy','musical','history'], avoid: ['horror','exploitation'] },
  { id: 'afternoon', label: 'Afternoon',   from: 16, to: 19, prefer: ['adventure','action','cartoon','family','scifi','fantasy','western','serial'], avoid: ['exploitation'] },
  { id: 'prime',     label: 'Prime Time',  from: 19, to: 23, prefer: ['drama','noir','mystery','comedy','romance','crime','thriller','musical'], avoid: [], features: true },
  { id: 'late',      label: 'Late Night',  from: 23, to: 6,  prefer: ['horror','experimental','scifi','noir','crime','thriller','fantasy','exploitation'], avoid: ['family'] },
];

// Special programming. An event changes what *starts* while it is on; it never
// interrupts a programme. `days`: 0=Sunday..6=Saturday (ET); `months`: 1-12.
export const EVENTS = [
  { id: 'saturday-morning', label: 'Saturday Morning Cartoons', channels: [301, 401], days: [6], from: 6, to: 12,
    only: ['cartoon'], mix: { block: 1 } },
  { id: 'friday-fright',    label: 'Friday Fright Night: Double Feature', channels: [104, 109], days: [5], from: 20, to: 24,
    prefer: ['horror'], mix: { feature: 1 } },
  { id: 'sunday-western',   label: 'Sunday Western Marathon', channels: [114, 809], days: [0], from: 10, to: 22,
    prefer: ['western'], only: ['western'], mix: { feature: 0.8, mid: 0.2 } },
  { id: 'scifi-weekend',    label: 'Science-Fiction Saturday Night', channels: [112], days: [6], from: 19, to: 26,
    prefer: ['scifi'] },
  { id: 'halloween',        label: 'Halloween Fright Season', channels: [104, 109, 112, 809, 110], months: [10],
    prefer: ['horror'] },
  { id: 'holiday',          label: 'Holiday Programming', channels: [401, 402, 809, 501, 502], months: [12],
    prefer: ['holiday'] },
  { id: 'late-experimental', label: 'Late-Night Experiments', channels: [702], from: 0, to: 4,
    prefer: ['experimental'] },
];

const WORLD = ['german','french','soviet','italian','nordic','japanese','spanish','dutch','eastereuro','eastchina',
               'argentine','brazil','greek','mexican','hindi','turkish','british'];
const DARK = ['horror','exploitation','crime','noir','thriller','war','propaganda'];

export const CHANNELS = [
  // ------------------------------------------------------------ 100 CINEMA
  { num: 101, id: 'silver-screen', name: 'The Silver Screen', short: 'Silver Screen', cat: 'cinema', type: 'mixed',
    desc: 'Talking pictures from the 1930s to the 1960s: screwball, noir, westerns and melodrama, programmed around the clock.',
    color: '#c9a227', logo: { mark: 'SS', shape: 'oval' },
    rules: { years: [1931, 1979], kinds: ['feature'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror'] },

  { num: 102, id: 'time-machine', name: 'The Time Machine', short: 'Time Machine', cat: 'cinema', type: 'era',
    desc: 'The whole archive of features, travelling through time with the clock: the nickelodeon era in the morning, the twenties by day, the talkies at night.',
    color: '#9c6644', logo: { mark: '⧖', shape: 'circle' },
    rules: { kinds: ['feature'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: false,
    timeline: [ { from: 6, to: 12, years: [1888, 1919] }, { from: 12, to: 18, years: [1920, 1926] },
                { from: 18, to: 23, years: [1927, 1979] }, { from: 23, to: 6, years: [1888, 1979] } ] },

  { num: 103, id: 'talkies', name: 'The Talkies', short: 'Talkies', cat: 'cinema', type: 'era',
    desc: 'The coming of sound, 1927–1934: early talkies, part-talkies and the pre-Code pictures that followed them.',
    color: '#a1887f', logo: { mark: 'T', shape: 'rect' },
    rules: { years: [1927, 1934], kinds: ['feature', 'mid'], any: ['precode', 'musical', 'drama', 'comedy', 'romance', 'crime'], none: ['silent'] , not: '\\bsilent\\b' },
    strategy: 'shuffle', dayparts: true },

  { num: 104, id: 'midnight', name: 'The Midnight Picture Show', short: 'Midnight', cat: 'cinema', type: 'mixed',
    desc: 'Horror, mystery and the uncanny: Nosferatu and Caligari, old dark houses, mad doctors and things that go bump — strongest after dark.',
    color: '#6b1f3a', logo: { mark: '☾', shape: 'circle' },
    rules: { any: ['horror', 'thriller'], kinds: ['feature', 'mid'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true, events: ['friday-fright', 'halloween'] },

  { num: 105, id: 'comedy', name: 'Comedy Theater', short: 'Comedy', cat: 'cinema', type: 'mixed',
    desc: 'Laughs from the Keystone lot to the screwball era — feature comedies, with two-reelers in the morning.',
    color: '#e67e22', logo: { mark: 'C', shape: 'shield' },
    rules: { any: ['comedy', 'silentcomedy'], none: ['horror', 'exploitation'] },
    strategy: 'shuffle', dayparts: true, mix: { default: { feature: 0.7, mid: 0.15, block: 0.15 }, morning: { feature: 0.3, mid: 0.3, block: 0.4 } } },

  { num: 106, id: 'noir', name: 'Noir Nights', short: 'Noir', cat: 'cinema', type: 'mixed',
    desc: 'Rain on the windshield and a gun in the glovebox: film noir, gangster pictures and crime dramas of the sound era.',
    color: '#2c3e50', logo: { mark: 'N', shape: 'diamond' },
    rules: { years: [1931, 1979], any: ['noir', 'crime', 'thriller', 'mystery'], kinds: ['feature'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true },

  { num: 107, id: 'adventure', name: 'Adventure Theater', short: 'Adventure', cat: 'cinema', type: 'mixed',
    desc: 'Swashbucklers, jungle expeditions, desert sheiks and daredevils — action pictures from every era of the archive.',
    color: '#27ae60', logo: { mark: 'A', shape: 'shield' },
    rules: { any: ['adventure', 'action'], kinds: ['feature', 'mid'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true },

  { num: 108, id: 'romance', name: 'Hearts & Flowers', short: 'Romance', cat: 'cinema', type: 'mixed',
    desc: 'Love stories and melodramas: the silent screen’s great weepies and the sound era’s romances.',
    color: '#d6336c', logo: { mark: '♥', shape: 'oval' },
    rules: { any: ['romance'], kinds: ['feature'], none: ['horror', 'exploitation'] },
    strategy: 'shuffle', dayparts: true },

  { num: 109, id: 'drive-in', name: 'The Drive-In', short: 'Drive-In', cat: 'cinema', type: 'specialty',
    desc: 'The drive-in double bill, 1950 onward: atomic monsters, teenagers from outer space, low-budget shockers and the occasional classic. Strongest after dark.',
    color: '#a93226', logo: { mark: 'DI', shape: 'rect' },
    rules: { years: [1950, 1979], kinds: ['feature'] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror', 'exploitation'], events: ['friday-fright', 'halloween'] },

  { num: 110, id: 'silent', name: 'Silent Cinema', short: 'Silent', cat: 'cinema', type: 'era',
    desc: 'Feature films from the silent era, 1910–1929: dramas, comedies, epics and thrillers, the way the first audiences saw them.',
    color: '#7b7b7b', logo: { mark: 'S', shape: 'oval' },
    rules: { years: [1905, 1929], kinds: ['feature'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true, events: ['halloween'] },

  { num: 111, id: 'world', name: 'World Cinema', short: 'World', cat: 'cinema', type: 'mixed',
    desc: 'Pictures from Germany, France, the Soviet Union, Scandinavia, Italy, Japan and beyond.',
    color: '#0984e3', logo: { mark: 'W', shape: 'circle' },
    rules: { any: WORLD, kinds: ['feature', 'mid'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true },

  { num: 112, id: 'fantasy', name: 'Fantasy Theater', short: 'Fantasy', cat: 'cinema', type: 'mixed',
    desc: 'Fairy tales, lost worlds, trips to the moon and journeys to other planets — fantasy and science fiction from the trick-film era on.',
    color: '#8e44ad', logo: { mark: '✶', shape: 'diamond' },
    rules: { any: ['fantasy', 'scifi'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true, events: ['scifi-weekend', 'halloween'],
    mix: { default: { feature: 0.6, mid: 0.15, block: 0.25 } } },

  { num: 113, id: 'mystery', name: 'Mystery Theater', short: 'Mystery', cat: 'cinema', type: 'mixed',
    desc: 'Detectives, master criminals, locked rooms and fog-bound manors.',
    color: '#34495e', logo: { mark: '?', shape: 'oval' },
    rules: { any: ['mystery', 'crime', 'thriller'], kinds: ['feature', 'mid'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true },

  { num: 114, id: 'frontier', name: 'Frontier Theater', short: 'Westerns', cat: 'cinema', type: 'mixed',
    desc: 'Westerns from The Great Train Robbery to John Wayne’s Lone Star pictures — and a marathon every Sunday.',
    color: '#b7791f', logo: { mark: '★', shape: 'shield' },
    rules: { any: ['western'] },
    strategy: 'shuffle', dayparts: false, events: ['sunday-western'],
    mix: { default: { feature: 0.75, mid: 0.15, block: 0.1 } } },

  { num: 116, id: 'weimar', name: 'Weimar Screen', short: 'Weimar', cat: 'cinema', type: 'mixed',
    desc: 'German cinema before 1933: Expressionism, the street film and the great studio epics of Ufa.',
    color: '#5b5f63', logo: { mark: 'W', shape: 'rect' },
    rules: { any: ['german'], kinds: ['feature', 'mid'] },
    strategy: 'shuffle', dayparts: false },

  { num: 117, id: 'francais', name: 'Cinéma Français', short: 'Français', cat: 'cinema', type: 'mixed',
    desc: 'French cinema from Lumière and Méliès to Feuillade, Gance and Clair.',
    color: '#0a6ebd', logo: { mark: 'F', shape: 'oval' },
    rules: { any: ['french'] },
    strategy: 'shuffle', dayparts: false, mix: { default: { feature: 0.65, mid: 0.15, block: 0.2 } } },

  { num: 118, id: 'front-line', name: 'The Front Line', short: 'War', cat: 'cinema', type: 'mixed',
    desc: 'War pictures — the Great War as its own generation filmed it, and the sound-era features that followed.',
    color: '#4d5a3a', logo: { mark: 'FL', shape: 'shield' },
    rules: { any: ['war'], kinds: ['feature', 'mid'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: false },

  { num: 119, id: 'epic', name: 'Epic Theater', short: 'Epics', cat: 'cinema', type: 'mixed',
    desc: 'Costume dramas, biblical spectacles and historical epics: Intolerance, Ben-Hur, Napoleon’s generation of filmmaking.',
    color: '#8d6e63', logo: { mark: 'E', shape: 'diamond' },
    rules: { any: ['history', 'religious'], kinds: ['feature'], minSecs: 70 * 60, none: ['exploitation'] },
    strategy: 'shuffle', dayparts: false },

  // ------------------------------------------------------------ 900 RETROSPECTIVES (formerly 200 Series & Stars)
  // Sequential channels: a filmography, a studio's output or the chapter serials, in release order, looping.
  // These were numbered 201-218 in version 1; `was` keeps those numbers working as aliases.
  { num: 901, was: [201], id: 'cliffhanger', name: 'Cliffhanger Theater', short: 'Serials', cat: 'retro', type: 'collection',
    desc: 'The great chapter serials, every episode in order: The Perils of Pauline, Les Vampires, Judex, Tih Minh, The House of Mystery.',
    color: '#5d4037', logo: { mark: '!', shape: 'rect' },
    rules: { serials: true, kinds: ['feature', 'mid', 'short'], onlySerials: true },
    strategy: 'sequential' },

  { num: 902, was: [202], id: 'chaplin', name: 'The Chaplin Channel', short: 'Chaplin', cat: 'retro', type: 'performer',
    desc: 'Charlie Chaplin, film by film from his first Keystone short in 1914 to The Circus — the Tramp’s whole silent career, in order.',
    color: '#c9a227', logo: { mark: 'CC', shape: 'oval' },
    rules: { match: '\\bchaplin\\b|\\bcharlot\\b', years: [1914, 1930] },
    strategy: 'sequential' },

  { num: 903, was: [203], id: 'keaton', name: 'The Great Stone Face', short: 'Keaton', cat: 'retro', type: 'performer',
    desc: 'Buster Keaton’s shorts and features in order, from the Arbuckle two-reelers to The General and Steamboat Bill, Jr.',
    color: '#8a7f6a', logo: { mark: 'BK', shape: 'circle' },
    rules: { match: '\\bkeaton\\b', years: [1917, 1930] },
    strategy: 'sequential' },

  { num: 904, was: [204], id: 'lloyd', name: 'The Harold Lloyd Show', short: 'Lloyd', cat: 'retro', type: 'performer',
    desc: 'The man in the straw boater and horn-rims: Harold Lloyd’s comedies from Lonesome Luke to Speedy.',
    color: '#c79a3a', logo: { mark: 'HL', shape: 'rect' },
    rules: { match: 'harold lloyd|\\blloyd\\b', not: 'frank lloyd', years: [1914, 1930], any: ['comedy', 'silentcomedy', 'short'] },
    strategy: 'sequential' },

  { num: 905, was: [205], id: 'laurel-hardy', name: 'Laurel & Hardy', short: 'Laurel & Hardy', cat: 'retro', type: 'performer',
    desc: 'Stan and Ollie, together and apart, from the silent two-reelers to the talkies.',
    color: '#9aa5b4', logo: { mark: 'L&H', shape: 'oval' },
    rules: { match: 'stan laurel|oliver hardy|laurel (and|&) hardy|\\blaurel\\b|the flying deuces|utopia|brats|battle of the century|wrong again|putting pants on philip', not: 'andy hardy' },
    strategy: 'sequential' },

  { num: 906, was: [206], id: 'keystone', name: 'Keystone Komedy', short: 'Keystone', cat: 'retro', type: 'collection',
    desc: 'Mack Sennett’s fun factory: Mabel Normand, Roscoe “Fatty” Arbuckle and the Keystone company, in release order.',
    color: '#e67e22', logo: { mark: 'K', shape: 'shield' },
    rules: { match: 'mabel normand|\\bmabel\\b|arbuckle|\\bfatty\\b|sennett|keystone', not: 'chaplin|keaton', years: [1910, 1930] },
    strategy: 'sequential' },

  { num: 907, was: [207], id: 'griffith', name: 'Biograph Days', short: 'Griffith', cat: 'retro', type: 'director',
    desc: 'D. W. Griffith from his first Biograph one-reelers to the epics, in the order he made them.',
    color: '#7a7f9a', logo: { mark: 'DWG', shape: 'rect' },
    rules: { match: '\\bgriffith\\b', years: [1908, 1931] },
    strategy: 'sequential' },

  { num: 908, was: [208], id: 'chaney', name: 'Man of a Thousand Faces', short: 'Chaney', cat: 'retro', type: 'performer',
    desc: 'Lon Chaney: the Phantom, the Hunchback, the Unknown — every surviving face in the archive.',
    color: '#6b1f3a', logo: { mark: 'LC', shape: 'diamond' },
    rules: { match: 'lon chaney|\\bchaney\\b', years: [1913, 1930] },
    strategy: 'sequential' },

  { num: 909, was: [209], id: 'fairbanks', name: 'The Swashbuckler', short: 'Fairbanks', cat: 'retro', type: 'performer',
    desc: 'Douglas Fairbanks leaps from the comedies of 1916 to Zorro, Robin Hood and The Thief of Bagdad.',
    color: '#27ae60', logo: { mark: 'DF', shape: 'shield' },
    rules: { match: 'fairbanks', years: [1915, 1930] },
    strategy: 'sequential' },

  { num: 910, was: [210], id: 'pickford', name: 'America’s Sweetheart', short: 'Pickford', cat: 'retro', type: 'performer',
    desc: 'Mary Pickford, from the Biograph shorts to Pollyanna, Sparrows and Little Annie Rooney.',
    color: '#d6336c', logo: { mark: 'MP', shape: 'oval' },
    rules: { match: 'pickford', years: [1909, 1930] },
    strategy: 'sequential' },

  { num: 911, was: [211], id: 'melies', name: 'Star Film: Georges Méliès', short: 'Méliès', cat: 'retro', type: 'director',
    desc: 'The magician of Montreuil: trips to the moon, impossible voyages and conjuring tricks, in order of production.',
    color: '#8e44ad', logo: { mark: '★', shape: 'circle' },
    rules: { match: 'm[ée]li[èe]s|star film', years: [1896, 1914] },
    strategy: 'sequential' },

  { num: 912, was: [212], id: 'hart', name: 'Two-Gun Bill', short: 'W. S. Hart', cat: 'retro', type: 'performer',
    desc: 'William S. Hart, the silent screen’s sternest cowboy, in his westerns from 1914 to Tumbleweeds.',
    color: '#b7791f', logo: { mark: 'WSH', shape: 'shield' },
    rules: { match: 'william s\\.? hart|\\bw\\.? ?s\\.? hart\\b', years: [1914, 1930] },
    strategy: 'sequential' },

  { num: 913, was: [213], id: 'lone-star', name: 'The Lone Star Trail', short: 'Lone Star', cat: 'retro', type: 'performer',
    desc: 'John Wayne’s 1930s Lone Star westerns — Riders of Destiny, Blue Steel, The Lucky Texan — back to back.',
    color: '#c79a3a', logo: { mark: 'LS', shape: 'shield' },
    rules: { match: 'john wayne|riders of destiny|sagebrush trail|lucky texan|west of the divide|blue steel|man from utah|randy rides alone|star packer|trail beyond|lawless frontier|neath the arizona|paradise canyon|rainbow valley|desert trail|dawn rider|texas terror|lawless range|new frontier|westward ho|winds of the wasteland|angel and the badman|mclintock|the big trail',
             any: ['western'] },
    strategy: 'sequential' },

  { num: 914, was: [214], id: 'hitchcock', name: 'Hitchcock: The British Silents', short: 'Hitchcock', cat: 'retro', type: 'director',
    desc: 'Alfred Hitchcock before Hollywood: The Lodger, The Ring, Champagne, The Manxman and Blackmail.',
    color: '#2c3e50', logo: { mark: 'AH', shape: 'circle' },
    rules: { match: 'hitchcock', years: [1922, 1930] },
    strategy: 'sequential' },

  { num: 915, was: [215], id: 'lang', name: 'Fritz Lang', short: 'Lang', cat: 'retro', type: 'director',
    desc: 'Dr. Mabuse, Die Nibelungen, Metropolis, Spione, Woman in the Moon — and the Hollywood noirs.',
    color: '#5b5f63', logo: { mark: 'FL', shape: 'rect' },
    rules: { match: 'fritz lang|\\blang\\b.*(mabuse|nibelungen|metropolis|spione|spies|frau im mond|woman in the moon|destiny|der m[üu]de tod)|scarlet street|^metropolis' },
    strategy: 'sequential' },

  { num: 916, was: [216], id: 'murnau', name: 'F. W. Murnau', short: 'Murnau', cat: 'retro', type: 'director',
    desc: 'Nosferatu, The Last Laugh, Faust, Sunrise, Tabu — the poet of the German silent screen.',
    color: '#3d0710', logo: { mark: 'FWM', shape: 'diamond' },
    rules: { match: 'murnau|nosferatu|der letzte mann|the last laugh|tartuffe|\\bfaust\\b|sunrise|\\btabu\\b|city girl', years: [1919, 1931], kinds: ['feature', 'mid'] },
    strategy: 'sequential' },

  { num: 917, was: [217], id: 'lubitsch', name: 'The Lubitsch Touch', short: 'Lubitsch', cat: 'retro', type: 'director',
    desc: 'Ernst Lubitsch’s German spectacles and comedies and his first Hollywood pictures.',
    color: '#d4a373', logo: { mark: 'EL', shape: 'oval' },
    rules: { match: 'lubitsch', years: [1914, 1930] },
    strategy: 'sequential' },

  { num: 918, was: [218], id: 'stroheim', name: 'Von Stroheim', short: 'Stroheim', cat: 'retro', type: 'director',
    desc: 'Erich von Stroheim, director and “the man you love to hate”: Blind Husbands, Foolish Wives, Greed, The Merry Widow.',
    color: '#4a0a12', logo: { mark: 'EvS', shape: 'rect' },
    rules: { match: 'stroheim', years: [1915, 1931] },
    strategy: 'sequential' },

  // ------------------------------------------------------------ 300 ANIMATION
  { num: 301, id: 'cartoons', name: 'Cartoon Clubhouse', short: 'Cartoons', cat: 'anim', type: 'mixed',
    desc: 'Cartoons all day in half-hour blocks: Felix, Oswald, Koko, early Mickey, Popeye, Superman and the wartime Looney Tunes. Saturday mornings are a marathon.',
    color: '#9b59b6', logo: { mark: '✎', shape: 'circle' },
    rules: { any: ['cartoon'], maxSecs: 30 * 60 },
    strategy: 'shuffle', dayparts: false, events: ['saturday-morning'], mix: { default: { block: 1 } } },

  { num: 302, id: 'inkwell', name: 'The Inkwell', short: 'Inkwell', cat: 'anim', type: 'collection',
    desc: 'A history of animation in release order, from Blackton and Cohl through Winsor McCay, Koko the Clown, Felix and Oswald to Steamboat Willie and beyond.',
    color: '#5c5470', logo: { mark: 'ink', shape: 'oval' },
    rules: { any: ['cartoon'], maxSecs: 70 * 60 },
    strategy: 'sequential' },

  { num: 303, id: 'puppets', name: 'Shadows & Puppets', short: 'Puppets', cat: 'anim', type: 'mixed',
    desc: 'Animation that isn’t drawn: Lotte Reiniger’s silhouettes, Ladislas Starewicz’s insects and puppets, stop-motion dinosaurs and trick films.',
    color: '#3d3d5c', logo: { mark: '◐', shape: 'circle' },
    rules: { match: 'reiniger|achmed|starewicz|starevich|stop.?motion|puppet|silhouette|willis o.?brien|dinosaur and the missing link|ghost of slumber mountain|animated putty|the enchanted drawing|humorous phases|fantasmagorie' },
    strategy: 'shuffle', dayparts: false, mix: { default: { feature: 0.2, mid: 0.2, block: 0.6 } } },

  // ------------------------------------------------------------ 400 KIDS & FAMILY
  { num: 401, id: 'family', name: 'Family Theater', short: 'Family', cat: 'family', type: 'mixed', audience: 'family',
    desc: 'Pictures the whole family can watch: storybook features, slapstick, Our Gang and cartoons.',
    color: '#45b39d', logo: { mark: 'FT', shape: 'oval' },
    rules: { family: true, any: ['family', 'cartoon', 'storybook', 'silentcomedy'] },
    strategy: 'shuffle', dayparts: false, events: ['saturday-morning', 'holiday'],
    mix: { default: { feature: 0.45, mid: 0.2, block: 0.35 } } },

  { num: 402, id: 'storybook', name: 'Storybook Theater', short: 'Storybook', cat: 'family', type: 'mixed', audience: 'family',
    desc: 'Once upon a time: the Oz films, Alice, Cinderella, Peter Pan, Aladdin, Jack and the Beanstalk, Gulliver and the fairy tales of the trick-film era.',
    color: '#81ecec', logo: { mark: '❦', shape: 'diamond' },
    rules: { family: true, any: ['storybook'] },
    strategy: 'shuffle', dayparts: false, events: ['holiday'], mix: { default: { feature: 0.5, mid: 0.2, block: 0.3 } } },

  { num: 403, id: 'slapstick', name: 'Slapstick Alley', short: 'Slapstick', cat: 'family', type: 'mixed', audience: 'family',
    desc: 'Pies, pratfalls and runaway streetcars: the silent comedy shorts, in half-hour blocks.',
    color: '#d4a373', logo: { mark: '!!', shape: 'shield' },
    rules: { family: true, any: ['silentcomedy', 'comedy'], kinds: ['short', 'mid'], years: [1900, 1930] },
    strategy: 'shuffle', dayparts: false, mix: { default: { mid: 0.35, block: 0.65 } } },

  // ------------------------------------------------------------ 500 NOSTALGIA
  { num: 501, id: 'nickelodeon', name: 'The Nickelodeon', short: '1890s–1900s', cat: 'eras', type: 'era',
    desc: 'The first films ever made, 1888–1909: actualities, trick films, chase comedies and one-reel melodramas, in half-hour programmes.',
    color: '#5c5470', logo: { mark: '5¢', shape: 'circle' },
    rules: { years: [1888, 1909] },
    strategy: 'shuffle', dayparts: false, events: ['holiday'], mix: { default: { mid: 0.1, block: 0.9 } } },

  { num: 502, id: 'teens', name: 'The Teens', short: '1910s', cat: 'eras', type: 'era',
    desc: 'The 1910s: the feature film is born, the serial queens ride, and Hollywood moves west.',
    color: '#6b6e8a', logo: { mark: '1910', shape: 'rect' },
    rules: { years: [1910, 1919], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true, events: ['holiday'] },

  { num: 503, id: 'twenties', name: 'The Roaring Twenties', short: '1920s', cat: 'eras', type: 'era',
    desc: 'Flappers, epics, Expressionism and the last great silents, 1920–1929.',
    color: '#7a7f9a', logo: { mark: '1920', shape: 'rect' },
    rules: { years: [1920, 1929], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true },

  { num: 504, id: 'thirties', name: 'The Thirties', short: '1930s', cat: 'eras', type: 'era',
    desc: 'The 1930s: early talkies, pre-Code drama, B-westerns, serial queens and screwball comedy.',
    color: '#8a93a8', logo: { mark: '1930', shape: 'rect' },
    rules: { years: [1930, 1939], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror'] },

  { num: 505, id: 'forties-fifties', name: 'Forties & Fifties', short: '1940s–50s', cat: 'eras', type: 'era',
    desc: 'Wartime cartoons, film noir, postwar comedies and 1950s B-pictures from the sound era.',
    color: '#9aa5b4', logo: { mark: '40·50', shape: 'rect' },
    rules: { years: [1940, 1959], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror'] },

  // ------------------------------------------------------------ 600 DOCUMENTARY
  { num: 601, id: 'living-record', name: 'The Living Record', short: 'Documentary', cat: 'doc', type: 'mixed',
    desc: 'Actualities, newsreels, travelogues, expeditions and documentaries in the order they were filmed: the world as cameras first recorded it.',
    color: '#1abc9c', logo: { mark: 'LR', shape: 'circle' },
    rules: { any: ['documentary'], none: ['propaganda'] },
    strategy: 'sequential' },

  // ------------------------------------------------------------ 700 MUSIC & ARTS
  { num: 701, id: 'song-dance', name: 'Song & Dance', short: 'Musicals', cat: 'arts', type: 'mixed',
    desc: 'Musicals, revues, operettas and musical comedies, from the first talkies onward — and silent pictures about music and dance.',
    color: '#f39c12', logo: { mark: '♪', shape: 'oval' },
    rules: { any: ['musical'], none: ['horror', 'exploitation'] },
    strategy: 'shuffle', dayparts: true },

  { num: 702, id: 'art-house', name: 'Art House', short: 'Art House', cat: 'arts', type: 'mixed',
    desc: 'The avant-garde and the great experimenters: Soviet montage, Dada and Surrealist shorts, city symphonies and abstract film.',
    color: '#e84393', logo: { mark: 'AH', shape: 'diamond' },
    rules: { any: ['experimental', 'soviet'], or: 'man ray|l[ée]ger|duchamp|richter|ruttmann|vertov|eisenstein|dulac|epstein|bu[ñn]uel|cocteau|ren[ée] clair|kirsanoff|pudovkin|dovzhenko|kuleshov|entr.acte|ballet m[ée]canique|andalou|city symphony|symphonie' },
    strategy: 'shuffle', dayparts: false, events: ['late-experimental'],
    mix: { default: { feature: 0.55, mid: 0.2, block: 0.25 } } },

  // ------------------------------------------------------------ 800 SPECIALTY
  { num: 805, id: 'sporting', name: 'Sporting Life', short: 'Sports', cat: 'special', type: 'specialty',
    desc: 'Prizefights, ballgames, races and the athletes who became movie stars, in the order they were filmed.',
    color: '#52be80', logo: { mark: 'SL', shape: 'circle' },
    rules: { any: ['sports'] },
    strategy: 'sequential' },

  { num: 806, id: 'archive', name: 'The Archive', short: 'Archive', cat: 'special', type: 'specialty',
    desc: 'Everything the network may broadcast, in order of release — the history of film from 1888, one title after another, looping every few months.',
    color: '#8a7f6a', logo: { mark: 'A', shape: 'rect' },
    rules: { none: ['exploitation'] },
    strategy: 'sequential' },

  // ---- version 3: channels drawn from authorized source integrations (tools/tv/sources.json)
  { num: 807, id: 'open-movies', name: 'Open Movies', short: 'Open Movies', cat: 'special', type: 'collection',
    desc: 'Films their makers released under open licences: Blender Studio’s animated shorts, played from the studio’s own YouTube channels, with Sintel and Pioneer One.',
    color: '#e87d0d', logo: { mark: 'OM', shape: 'circle' },
    rules: { paths: ['open-licence-verified'] }, min: { count: 5 },
    strategy: 'shuffle', dayparts: false },
  { num: 808, id: 'ephemeral', name: 'Ephemeral Films', short: 'Ephemeral', cat: 'special', type: 'collection',
    desc: 'The Prelinger Archives: industrial, educational, advertising and amateur films of the American century.',
    color: '#6d8a3e', logo: { mark: 'EF', shape: 'rect' },
    rules: { sources: ['prelinger'] },
    strategy: 'shuffle', dayparts: true },

  { num: 809, id: 'shuffle', name: 'Picture Show Shuffle', short: 'Shuffle', cat: 'special', type: 'specialty',
    desc: 'The whole network on shuffle: anything from 1888 onward, programmed to the hour — cartoons in the morning, features at night, the strange stuff after midnight.',
    color: '#c9a227', logo: { mark: 'PS', shape: 'circle' },
    rules: { none: [] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror', 'exploitation'], events: ['sunday-western', 'halloween', 'holiday'],
    mix: { default: { feature: 0.6, mid: 0.15, block: 0.25 }, morning: { feature: 0.3, mid: 0.2, block: 0.5 }, prime: { feature: 0.9, mid: 0.1 } } },
  // ================================================================ version 2 candidates
  // Each goes on the air only if the eligible catalogue fills it (THRESHOLDS);
  // otherwise it is listed in docs/CHANNEL-AUDIT.md as a held candidate.
  // ------------------------------------------------------------ 100 MOVIES
  { num: 115, id: 'scifi-films', name: 'Sci-Fi Films', short: 'Sci-Fi', cat: 'cinema', type: 'mixed',
    desc: 'Science-fiction pictures: rockets, robots, mad science and visitors from other worlds, from every decade the archive can show.',
    color: '#2980b9', logo: { mark: 'SF', shape: 'diamond' },
    rules: { any: ['scifi'], kinds: ['feature', 'mid'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true, events: ['scifi-weekend'] },
  { num: 120, id: 'drama', name: 'Drama Theater', short: 'Drama', cat: 'cinema', type: 'mixed',
    desc: 'Dramas and melodramas: the great emotional pictures of the archive.',
    color: '#c0392b', logo: { mark: 'D', shape: 'oval' },
    rules: { any: ['drama'], kinds: ['feature'], none: ['horror', 'exploitation', 'romance', 'war'] },
    strategy: 'shuffle', dayparts: true },
  { num: 121, id: 'thriller', name: 'Thriller & Suspense', short: 'Thriller', cat: 'cinema', type: 'mixed',
    desc: 'Suspense, menace and narrow escapes.',
    color: '#16a085', logo: { mark: 'TS', shape: 'diamond' },
    rules: { any: ['thriller'], kinds: ['feature', 'mid'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true },
  { num: 122, id: 'crime', name: 'Crime Pictures', short: 'Crime', cat: 'cinema', type: 'mixed',
    desc: 'Gangsters, con artists, cops and the courtroom.',
    color: '#7f8c8d', logo: { mark: 'CP', shape: 'rect' },
    rules: { any: ['crime'], kinds: ['feature'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true },
  { num: 123, id: 'monsters', name: 'Monster Movies', short: 'Monsters', cat: 'cinema', type: 'specialty',
    desc: 'Things with claws, fangs and too many legs: vampires, apes, dinosaurs, creatures and the people who made them.',
    color: '#4e342e', logo: { mark: 'M', shape: 'shield' },
    rules: { match: 'monster|creature|dinosaur|gorilla|\\bape\\b|\\bkong\\b|vampire|nosferatu|werewolf|wolf man|frankenstein|dracula|zombie|mummy|golem|beast|giant|thing from|it came|invasion|invaders|lost world', kinds: ['feature', 'mid'] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror'], events: ['halloween'] },
  { num: 124, id: 'holiday-movies', name: 'Holiday Movies', short: 'Holiday', cat: 'cinema', type: 'specialty',
    desc: 'Christmas, Thanksgiving and New Year pictures, cartoons and shorts, all year round.',
    color: '#b03a2e', logo: { mark: '❄', shape: 'circle' },
    rules: { any: ['holiday'] },
    strategy: 'shuffle', dayparts: false, min: { count: 5 } },
  { num: 125, id: 'b-movies', name: 'B-Movies & Poverty Row', short: 'B-Movies', cat: 'cinema', type: 'specialty',
    desc: 'The programmers and quickies of the small studios: Monogram, PRC, Mascot and the rest of Gower Gulch.',
    color: '#795548', logo: { mark: 'B', shape: 'rect' },
    rules: { any: ['povertyrow'], kinds: ['feature', 'mid'] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror', 'exploitation'] },
  { num: 126, id: 'precode', name: 'Pre-Code', short: 'Pre-Code', cat: 'cinema', type: 'era',
    desc: 'Hollywood between the coming of sound and the Production Code: 1929–1934, frank and fast.',
    color: '#6d4c41', logo: { mark: 'PC', shape: 'oval' },
    rules: { any: ['precode'] },
    strategy: 'shuffle', dayparts: true },
  { num: 127, id: 'action', name: 'Action Pictures', short: 'Action', cat: 'cinema', type: 'mixed',
    desc: 'Chases, stunts, fistfights and rescues.',
    color: '#d35400', logo: { mark: '!', shape: 'shield' },
    rules: { any: ['action'], kinds: ['feature'], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true },
  { num: 130, id: 'british', name: 'British Pictures', short: 'British', cat: 'cinema', type: 'mixed',
    desc: 'Films from British studios: Elstree, Gainsborough, Ealing and the quota quickies.',
    color: '#1f3a93', logo: { mark: 'GB', shape: 'rect' },
    rules: { any: ['british'], kinds: ['feature', 'mid'] },
    strategy: 'shuffle', dayparts: true },
  { num: 131, id: 'soviet', name: 'Soviet Cinema', short: 'Soviet', cat: 'cinema', type: 'mixed',
    desc: 'Eisenstein, Vertov, Pudovkin, Dovzhenko and the montage school.',
    color: '#a93226', logo: { mark: 'SC', shape: 'shield' },
    rules: { any: ['soviet'] },
    strategy: 'shuffle', dayparts: false },
  { num: 132, id: 'japanese', name: 'Japanese Cinema', short: 'Japanese', cat: 'cinema', type: 'mixed',
    desc: 'Japanese films and animation from the silent era on.',
    color: '#c0392b', logo: { mark: '日', shape: 'circle' },
    rules: { any: ['japanese'] },
    strategy: 'shuffle', dayparts: false, min: { count: 5 } },

  // ------------------------------------------------------------ 200 MIXED TELEVISION
  { num: 221, id: 'all-tv', name: 'All Television', short: 'All TV', cat: 'tv', type: 'mixed',
    desc: 'Episodes from every television series the network may broadcast, mixed into one schedule.',
    color: '#3867d6', logo: { mark: 'TV', shape: 'rect' },
    rules: { any: ['tv'] },
    strategy: 'shuffle', dayparts: true },
  { num: 222, id: 'classic-tv', name: 'Classic Television', short: 'Classic TV', cat: 'tv', type: 'era',
    desc: 'Television from its first decades, 1946–1979.',
    color: '#4b6584', logo: { mark: 'CTV', shape: 'rect' },
    rules: { any: ['tv'], years: [1946, 1979] },
    strategy: 'shuffle', dayparts: true },
  { num: 223, id: 'tv-docs', name: 'Documentary Television', short: 'Doc TV', cat: 'tv', type: 'mixed',
    desc: 'Documentary and public-affairs series made for television.',
    color: '#20bf6b', logo: { mark: 'DTV', shape: 'rect' },
    rules: { all: ['tv'], any: ['documentary', 'history', 'war', 'govt'] },
    strategy: 'shuffle', dayparts: false },
  { num: 224, id: 'tv-animation', name: 'Animated Television', short: 'Toon TV', cat: 'tv', type: 'mixed',
    desc: 'Animated series and serialised cartoons.',
    color: '#a55eea', logo: { mark: 'ATV', shape: 'circle' },
    rules: { all: ['tv'], any: ['cartoon'] },
    strategy: 'shuffle', dayparts: false },

  // ------------------------------------------------------------ 300 ANIMATION
  { num: 304, id: 'classic-cartoons', name: 'Classic Cartoons', short: 'Classic Toons', cat: 'anim', type: 'era',
    desc: 'The golden age of the theatrical cartoon, 1928–1959: sound cartoons from Fleischer, Warner, Van Beuren, Terrytoons and Famous.',
    color: '#8854d0', logo: { mark: 'CC', shape: 'circle' },
    rules: { any: ['cartoon'], years: [1928, 1959], maxSecs: 30 * 60 },
    strategy: 'shuffle', dayparts: false, mix: { default: { block: 1 } } },
  { num: 305, id: 'silent-cartoons', name: 'Silent Cartoons', short: 'Silent Toons', cat: 'anim', type: 'era',
    desc: 'Animation before sound: Gertie, Koko, Felix, Krazy Kat, Alice and Oswald.',
    color: '#6c5ce7', logo: { mark: 'SC', shape: 'oval' },
    rules: { any: ['cartoon'], years: [1900, 1929], maxSecs: 30 * 60 },
    strategy: 'shuffle', dayparts: false, mix: { default: { block: 1 } } },
  { num: 306, id: 'wartime-cartoons', name: 'Wartime Cartoons', short: 'War Toons', cat: 'anim', type: 'specialty',
    desc: 'Cartoons of 1939–1946: Private Snafu, home-front shorts and the war as the studios drew it.',
    color: '#556b2f', logo: { mark: 'WC', shape: 'shield' },
    rules: { any: ['cartoon'], years: [1939, 1946], maxSecs: 30 * 60 },
    strategy: 'shuffle', dayparts: false, mix: { default: { block: 1 } } },
  { num: 307, id: 'early-anime', name: 'Classic Anime', short: 'Anime', cat: 'anim', type: 'era',
    desc: 'Japanese animation from its first decades.',
    color: '#e84118', logo: { mark: 'ア', shape: 'circle' },
    rules: { all: ['cartoon'], any: ['japanese', 'anime'] },
    strategy: 'shuffle', dayparts: false, min: { count: 5 }, mix: { default: { block: 1 } } },
  { num: 308, id: 'experimental-animation', name: 'Experimental Animation', short: 'Exp. Anim', cat: 'anim', type: 'specialty',
    desc: 'Abstract, hand-made and avant-garde animation.',
    color: '#be2edd', logo: { mark: 'XA', shape: 'diamond' },
    rules: { all: ['cartoon', 'experimental'] },
    strategy: 'shuffle', dayparts: false, min: { count: 5 } },

  // ------------------------------------------------------------ 400 KIDS & FAMILY
  { num: 404, id: 'kids-cartoons', name: 'Kids Cartoons', short: 'Kids Toons', cat: 'family', type: 'mixed', audience: 'family',
    desc: 'Family-safe cartoons in half-hour blocks.',
    color: '#26de81', logo: { mark: 'K', shape: 'circle' },
    rules: { family: true, any: ['cartoon'], none: ['war', 'propaganda'], maxSecs: 30 * 60 },
    strategy: 'shuffle', dayparts: false, events: ['saturday-morning'], mix: { default: { block: 1 } } },

  // ------------------------------------------------------------ 500 NOSTALGIA
  { num: 506, id: 'forties', name: 'The 1940s', short: '1940s', cat: 'eras', type: 'era',
    desc: 'The 1940s: wartime features, cartoons, newsreels and government films.',
    color: '#8d99ae', logo: { mark: '1940', shape: 'rect' },
    rules: { years: [1940, 1949], none: ['exploitation'] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror'] },
  { num: 507, id: 'fifties', name: 'The 1950s', short: '1950s', cat: 'eras', type: 'era',
    desc: 'The 1950s: drive-in features, early television and Cold War films.',
    color: '#9aa5b4', logo: { mark: '1950', shape: 'rect' },
    rules: { years: [1950, 1959] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror', 'exploitation'] },
  { num: 508, id: 'sixties', name: 'The 1960s', short: '1960s', cat: 'eras', type: 'era',
    desc: 'The 1960s, as far as the archive can broadcast them.',
    color: '#f7b731', logo: { mark: '1960', shape: 'rect' },
    rules: { years: [1960, 1969] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror', 'exploitation'] },
  { num: 509, id: 'seventies', name: 'The 1970s', short: '1970s', cat: 'eras', type: 'era',
    desc: 'The 1970s, as far as the archive can broadcast them.',
    color: '#fa8231', logo: { mark: '1970', shape: 'rect' },
    rules: { years: [1970, 1979] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror', 'exploitation'] },
  { num: 510, id: 'educational', name: 'Vintage Educational Films', short: 'Classroom', cat: 'eras', type: 'specialty',
    desc: 'Classroom, training and instructional films.',
    color: '#4b7bec', logo: { mark: 'ABC', shape: 'rect' },
    rules: { match: 'educational|instructional|training film|classroom|lesson|how to|coronet|encyclopaedia britannica|the story of|safety|hygiene|health|science series' },
    strategy: 'shuffle', dayparts: false },
  { num: 511, id: 'time-capsule', name: 'Television Time Capsule', short: 'Time Capsule', cat: 'eras', type: 'era',
    desc: 'Every television episode the network may broadcast, in broadcast order: the medium’s history, one programme after another.',
    color: '#45aaf2', logo: { mark: 'TC', shape: 'circle' },
    rules: { any: ['tv'] },
    strategy: 'sequential' },
  { num: 512, id: 'newsreels', name: 'Newsreel Theater', short: 'Newsreels', cat: 'eras', type: 'specialty',
    desc: 'The news as cinema audiences saw it: Pathé, Movietone, Hearst and the war fronts.',
    color: '#778ca3', logo: { mark: 'NEWS', shape: 'rect' },
    rules: { match: 'newsreel|\\bnews\\b|path[ée] news|movietone|hearst|screen magazine|army.navy screen' },
    strategy: 'shuffle', dayparts: false },

  // ------------------------------------------------------------ 600 DOCUMENTARY
  { num: 602, id: 'history', name: 'History', short: 'History', cat: 'doc', type: 'mixed',
    desc: 'Documentaries about the past, and the past as it was filmed.',
    color: '#a1887f', logo: { mark: 'H', shape: 'circle' },
    rules: { all: ['documentary'], any: ['history', 'war', 'govt'] },
    strategy: 'shuffle', dayparts: false },
  { num: 603, id: 'government-films', name: 'Government Films', short: 'Gov Films', cat: 'doc', type: 'specialty',
    desc: 'Films made by the United States government — the Army’s The Big Picture, Why We Fight, Private Snafu.',
    color: '#2d3436', logo: { mark: 'USA', shape: 'shield' },
    rules: { any: ['govt'] },
    strategy: 'shuffle', dayparts: false },
  { num: 604, id: 'travel', name: 'Travel & Geography', short: 'Travel', cat: 'doc', type: 'mixed',
    desc: 'Travelogues, expeditions and scenes of faraway places.',
    color: '#0fb9b1', logo: { mark: 'T', shape: 'circle' },
    rules: { match: 'travel|travelogue|voyage|expedition|journey|tour of|scenes (?:in|of|from)|views of|panorama|niagara|grand canyon|yellowstone|alaska|africa|india|china|japan|arctic|antarctic|everest|nanook|grass\\b|chang\\b|south\\b' },
    strategy: 'shuffle', dayparts: false },
  { num: 605, id: 'nature', name: 'Nature & Wildlife', short: 'Nature', cat: 'doc', type: 'mixed',
    desc: 'Animals, oceans, insects and the natural world.',
    color: '#20bf6b', logo: { mark: 'N', shape: 'circle' },
    rules: { match: 'animal|wildlife|nature|birds?\\b|insects?|\\bocean|sea life|\\bbees?\\b|\\bzoo\\b|jungle|elephant|lion|whale|fish' , any: ['documentary', 'short'] },
    strategy: 'shuffle', dayparts: false },
  { num: 606, id: 'science', name: 'Science & Industry', short: 'Science', cat: 'doc', type: 'mixed',
    desc: 'Science, technology, industry and how things are made.',
    color: '#4b6584', logo: { mark: 'S&I', shape: 'rect' },
    rules: { match: 'science|scientific|industr|factory|machine|engineer|electric|atom|rocket|space|manufactur|steel|railroad|railway|aviation|airplane|flight' , any: ['documentary', 'short', 'govt'] },
    strategy: 'shuffle', dayparts: false },

  // ------------------------------------------------------------ 700 MUSIC & ARTS
  { num: 703, id: 'dance', name: 'Dance', short: 'Dance', cat: 'arts', type: 'specialty',
    desc: 'Dancers on film, from the serpentine dance of the 1890s to the musicals.',
    color: '#fd79a8', logo: { mark: '♫', shape: 'oval' },
    rules: { match: 'danc|ballet|serpentine|tango|waltz|cake ?walk|charleston' },
    strategy: 'shuffle', dayparts: false },

  // ------------------------------------------------------------ 800 SPECIALTY
  { num: 801, id: 'short-film-theater', name: 'Short Film Theater', short: 'Shorts', cat: 'special', type: 'specialty',
    desc: 'Nothing longer than forty minutes: one-reelers, two-reelers, cartoons and documentaries in half-hour blocks.',
    color: '#f0932b', logo: { mark: 'SFT', shape: 'rect' },
    rules: { kinds: ['short', 'mid'] },
    strategy: 'shuffle', dayparts: true, mix: { default: { mid: 0.35, block: 0.65 } } },
  { num: 802, id: 'late-night', name: 'Late Night', short: 'Late Night', cat: 'special', type: 'specialty',
    desc: 'After-hours viewing: horror from 9 PM; by day the experimental, the fantastic and the mysterious.',
    color: '#130f40', logo: { mark: 'LN', shape: 'circle' },
    // horror and exploitation keep to the watershed, so the day needs its own material
    rules: { any: ['horror', 'experimental', 'exploitation', 'fantasy', 'mystery', 'scifi'] },
    strategy: 'shuffle', dayparts: false, watershed: ['horror', 'exploitation'] },
  { num: 804, id: 'strange', name: 'Strange Pictures', short: 'Strange', cat: 'special', type: 'specialty',
    desc: 'Trick films, curiosities, oddities and the unexplained.',
    color: '#6ab04c', logo: { mark: '?!', shape: 'diamond' },
    rules: { match: 'strange|weird|bizarre|curious|curiosit|freak|oddit|magic|trick|illusion|mysterious|dream|nightmare|haunted|ghost' },
    strategy: 'shuffle', dayparts: false },
  // ------------------------------------------------------------ 818 ADULT (opt-in: docs/TV.md, "Adult programming")
  { num: 818, id: 'adult', name: 'Adult', short: 'Adult', cat: 'adult', type: 'specialty', adult: true,
    desc: 'Adult cinema from the catalogue, around the clock: erotic dramas and thrillers, European sex comedies, Japanese pink films, Hong Kong Category III, art-house erotica, vintage sexploitation, adult cult films and documentaries about adult cinema. Shown only to viewers who turn on adult channels (18+). No explicit pornography.',
    color: '#5c1a2b', logo: { mark: '18+', shape: 'rect' },
    rules: { mature: ADULT_TIERS, kinds: ['feature', 'mid'] },
    strategy: 'shuffle', dayparts: true, min: { count: 5 } },
];
