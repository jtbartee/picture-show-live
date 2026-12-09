// The Picture Show television network: every channel, as configuration.
//
// Adding, renaming, renumbering or retiring a channel is an edit to this file
// followed by `node tools/tv/build-tv.mjs` -- the scheduling engine never needs
// to change. See docs/TV.md ("Channel management") for the full field reference.
//
// A channel's `rules` pick programmes out of data/tv-eligible.json (everything the
// rights rule has cleared). Tags are the catalogue's own genre keys plus three the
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
  scheduleVersion: 1,                 // bump to reshuffle every channel at the next activation
  algorithm: 1,
};

// Guide filters, in the order the guide shows them.
export const CATEGORIES = [
  { id: 'cinema',  label: 'Cinema',           range: [100, 199] },
  { id: 'stars',   label: 'Series & Stars',   range: [200, 299] },
  { id: 'anim',    label: 'Animation',        range: [300, 399] },
  { id: 'family',  label: 'Kids & Family',    range: [400, 499] },
  { id: 'eras',    label: 'Nostalgia',        range: [500, 599] },
  { id: 'doc',     label: 'Documentary',      range: [600, 699] },
  { id: 'arts',    label: 'Music & Arts',     range: [700, 799] },
  { id: 'special', label: 'Specialty',        range: [800, 899] },
];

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
    desc: 'Talking pictures from the 1930s to the 1960s whose American copyright has lapsed: screwball, noir, westerns and melodrama, programmed around the clock.',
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

  // ------------------------------------------------------------ 200 SERIES & STARS
  // Sequential channels: a serial's chapters, or a filmography, in release order, looping.
  { num: 201, id: 'cliffhanger', name: 'Cliffhanger Theater', short: 'Serials', cat: 'stars', type: 'series',
    desc: 'The great chapter serials, every episode in order: The Perils of Pauline, Les Vampires, Judex, Tih Minh, The House of Mystery.',
    color: '#5d4037', logo: { mark: '!', shape: 'rect' },
    rules: { serials: true, kinds: ['feature', 'mid', 'short'], onlySerials: true },
    strategy: 'sequential' },

  { num: 202, id: 'chaplin', name: 'The Chaplin Channel', short: 'Chaplin', cat: 'stars', type: 'series',
    desc: 'Charlie Chaplin, film by film from his first Keystone short in 1914 to The Circus — the Tramp’s whole silent career, in order.',
    color: '#c9a227', logo: { mark: 'CC', shape: 'oval' },
    rules: { match: '\\bchaplin\\b|\\bcharlot\\b', years: [1914, 1930] },
    strategy: 'sequential' },

  { num: 203, id: 'keaton', name: 'The Great Stone Face', short: 'Keaton', cat: 'stars', type: 'series',
    desc: 'Buster Keaton’s shorts and features in order, from the Arbuckle two-reelers to The General and Steamboat Bill, Jr.',
    color: '#8a7f6a', logo: { mark: 'BK', shape: 'circle' },
    rules: { match: '\\bkeaton\\b', years: [1917, 1930] },
    strategy: 'sequential' },

  { num: 204, id: 'lloyd', name: 'The Harold Lloyd Show', short: 'Lloyd', cat: 'stars', type: 'series',
    desc: 'The man in the straw boater and horn-rims: Harold Lloyd’s comedies from Lonesome Luke to Speedy.',
    color: '#c79a3a', logo: { mark: 'HL', shape: 'rect' },
    rules: { match: 'harold lloyd|\\blloyd\\b', not: 'frank lloyd', years: [1914, 1930], any: ['comedy', 'silentcomedy', 'short'] },
    strategy: 'sequential' },

  { num: 205, id: 'laurel-hardy', name: 'Laurel & Hardy', short: 'Laurel & Hardy', cat: 'stars', type: 'series',
    desc: 'Stan and Ollie, together and apart, from the silent two-reelers to the talkies that have come out of copyright.',
    color: '#9aa5b4', logo: { mark: 'L&H', shape: 'oval' },
    rules: { match: 'stan laurel|oliver hardy|laurel (and|&) hardy|\\blaurel\\b|the flying deuces|utopia|brats|battle of the century|wrong again|putting pants on philip', not: 'andy hardy' },
    strategy: 'sequential' },

  { num: 206, id: 'keystone', name: 'Keystone Komedy', short: 'Keystone', cat: 'stars', type: 'series',
    desc: 'Mack Sennett’s fun factory: Mabel Normand, Roscoe “Fatty” Arbuckle and the Keystone company, in release order.',
    color: '#e67e22', logo: { mark: 'K', shape: 'shield' },
    rules: { match: 'mabel normand|\\bmabel\\b|arbuckle|\\bfatty\\b|sennett|keystone', not: 'chaplin|keaton', years: [1910, 1930] },
    strategy: 'sequential' },

  { num: 207, id: 'griffith', name: 'Biograph Days', short: 'Griffith', cat: 'stars', type: 'series',
    desc: 'D. W. Griffith from his first Biograph one-reelers to the epics, in the order he made them.',
    color: '#7a7f9a', logo: { mark: 'DWG', shape: 'rect' },
    rules: { match: '\\bgriffith\\b', years: [1908, 1931] },
    strategy: 'sequential' },

  { num: 208, id: 'chaney', name: 'Man of a Thousand Faces', short: 'Chaney', cat: 'stars', type: 'series',
    desc: 'Lon Chaney: the Phantom, the Hunchback, the Unknown — every surviving face in the archive.',
    color: '#6b1f3a', logo: { mark: 'LC', shape: 'diamond' },
    rules: { match: 'lon chaney|\\bchaney\\b', years: [1913, 1930] },
    strategy: 'sequential' },

  { num: 209, id: 'fairbanks', name: 'The Swashbuckler', short: 'Fairbanks', cat: 'stars', type: 'series',
    desc: 'Douglas Fairbanks leaps from the comedies of 1916 to Zorro, Robin Hood and The Thief of Bagdad.',
    color: '#27ae60', logo: { mark: 'DF', shape: 'shield' },
    rules: { match: 'fairbanks', years: [1915, 1930] },
    strategy: 'sequential' },

  { num: 210, id: 'pickford', name: 'America’s Sweetheart', short: 'Pickford', cat: 'stars', type: 'series',
    desc: 'Mary Pickford, from the Biograph shorts to Pollyanna, Sparrows and Little Annie Rooney.',
    color: '#d6336c', logo: { mark: 'MP', shape: 'oval' },
    rules: { match: 'pickford', years: [1909, 1930] },
    strategy: 'sequential' },

  { num: 211, id: 'melies', name: 'Star Film: Georges Méliès', short: 'Méliès', cat: 'stars', type: 'series',
    desc: 'The magician of Montreuil: trips to the moon, impossible voyages and conjuring tricks, in order of production.',
    color: '#8e44ad', logo: { mark: '★', shape: 'circle' },
    rules: { match: 'm[ée]li[èe]s|star film', years: [1896, 1914] },
    strategy: 'sequential' },

  { num: 212, id: 'hart', name: 'Two-Gun Bill', short: 'W. S. Hart', cat: 'stars', type: 'series',
    desc: 'William S. Hart, the silent screen’s sternest cowboy, in his westerns from 1914 to Tumbleweeds.',
    color: '#b7791f', logo: { mark: 'WSH', shape: 'shield' },
    rules: { match: 'william s\\.? hart|\\bw\\.? ?s\\.? hart\\b', years: [1914, 1930] },
    strategy: 'sequential' },

  { num: 213, id: 'lone-star', name: 'The Lone Star Trail', short: 'Lone Star', cat: 'stars', type: 'series',
    desc: 'John Wayne’s 1930s Lone Star westerns — Riders of Destiny, Blue Steel, The Lucky Texan — whose copyrights lapsed, back to back.',
    color: '#c79a3a', logo: { mark: 'LS', shape: 'shield' },
    rules: { match: 'john wayne|riders of destiny|sagebrush trail|lucky texan|west of the divide|blue steel|man from utah|randy rides alone|star packer|trail beyond|lawless frontier|neath the arizona|paradise canyon|rainbow valley|desert trail|dawn rider|texas terror|lawless range|new frontier|westward ho|winds of the wasteland|angel and the badman|mclintock|the big trail',
             any: ['western'] },
    strategy: 'sequential' },

  { num: 214, id: 'hitchcock', name: 'Hitchcock: The British Silents', short: 'Hitchcock', cat: 'stars', type: 'series',
    desc: 'Alfred Hitchcock before Hollywood: The Lodger, The Ring, Champagne, The Manxman and Blackmail.',
    color: '#2c3e50', logo: { mark: 'AH', shape: 'circle' },
    rules: { match: 'hitchcock', years: [1922, 1930] },
    strategy: 'sequential' },

  { num: 215, id: 'lang', name: 'Fritz Lang', short: 'Lang', cat: 'stars', type: 'series',
    desc: 'Dr. Mabuse, Die Nibelungen, Metropolis, Spione, Woman in the Moon — and the Hollywood noirs whose copyrights lapsed.',
    color: '#5b5f63', logo: { mark: 'FL', shape: 'rect' },
    rules: { match: 'fritz lang|\\blang\\b.*(mabuse|nibelungen|metropolis|spione|spies|frau im mond|woman in the moon|destiny|der m[üu]de tod)|scarlet street|^metropolis' },
    strategy: 'sequential' },

  { num: 216, id: 'murnau', name: 'F. W. Murnau', short: 'Murnau', cat: 'stars', type: 'series',
    desc: 'Nosferatu, The Last Laugh, Faust, Sunrise, Tabu — the poet of the German silent screen.',
    color: '#3d0710', logo: { mark: 'FWM', shape: 'diamond' },
    rules: { match: 'murnau|nosferatu|der letzte mann|the last laugh|tartuffe|\\bfaust\\b|sunrise|\\btabu\\b|city girl', years: [1919, 1931], kinds: ['feature', 'mid'] },
    strategy: 'sequential' },

  { num: 217, id: 'lubitsch', name: 'The Lubitsch Touch', short: 'Lubitsch', cat: 'stars', type: 'series',
    desc: 'Ernst Lubitsch’s German spectacles and comedies and his first Hollywood pictures.',
    color: '#d4a373', logo: { mark: 'EL', shape: 'oval' },
    rules: { match: 'lubitsch', years: [1914, 1930] },
    strategy: 'sequential' },

  { num: 218, id: 'stroheim', name: 'Von Stroheim', short: 'Stroheim', cat: 'stars', type: 'series',
    desc: 'Erich von Stroheim, director and “the man you love to hate”: Blind Husbands, Foolish Wives, Greed, The Merry Widow.',
    color: '#4a0a12', logo: { mark: 'EvS', shape: 'rect' },
    rules: { match: 'stroheim', years: [1915, 1931] },
    strategy: 'sequential' },

  // ------------------------------------------------------------ 300 ANIMATION
  { num: 301, id: 'cartoons', name: 'Cartoon Clubhouse', short: 'Cartoons', cat: 'anim', type: 'mixed',
    desc: 'Cartoons all day in half-hour blocks: Felix, Oswald, Koko, early Mickey, Popeye, Superman and the wartime Looney Tunes whose copyrights lapsed. Saturday mornings are a marathon.',
    color: '#9b59b6', logo: { mark: '✎', shape: 'circle' },
    rules: { any: ['cartoon'], maxSecs: 30 * 60 },
    strategy: 'shuffle', dayparts: false, events: ['saturday-morning'], mix: { default: { block: 1 } } },

  { num: 302, id: 'inkwell', name: 'The Inkwell', short: 'Inkwell', cat: 'anim', type: 'series',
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
    desc: 'Wartime cartoons, film noir, postwar comedies and 1950s B-pictures — the sound-era titles whose copyrights lapsed.',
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

  { num: 809, id: 'shuffle', name: 'Picture Show Shuffle', short: 'Shuffle', cat: 'special', type: 'specialty',
    desc: 'The whole network on shuffle: anything from 1888 onward, programmed to the hour — cartoons in the morning, features at night, the strange stuff after midnight.',
    color: '#c9a227', logo: { mark: 'PS', shape: 'circle' },
    rules: { none: [] },
    strategy: 'shuffle', dayparts: true, watershed: ['horror', 'exploitation'], events: ['sunday-western', 'halloween', 'holiday'],
    mix: { default: { feature: 0.6, mid: 0.15, block: 0.25 }, morning: { feature: 0.3, mid: 0.2, block: 0.5 }, prime: { feature: 0.9, mid: 0.1 } } },
];
