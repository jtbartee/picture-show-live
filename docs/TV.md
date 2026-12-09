# Picture Show Television — how it works

The TV Guide is a simulated linear television network. Nothing is broadcast: every
visitor's browser computes the same schedule from the same published manifest, works
out what is on each channel at this instant, and streams only the channel being watched
— directly from the Internet Archive, starting at the live position. Two people who tune
to channel 1011 at the same moment see the same picture at (very nearly) the same frame.

Version 2 is **catalogue-first**: every programme in the catalogue is discovered and
classified before anything decides what may air, and series channels are generated from what
discovery finds rather than configured by hand.

**Version 4 is the whole catalogue.** The On Demand catalogue is the source of truth for the TV Guide:
every technically playable programme in it is scheduled, every series with three or more playable episodes has
its own channel, and every genre, decade and media-type mix with three or more playable programmes is on the air.
Authorization is no longer a requirement for channel generation, scheduling or playback; it is still computed
and recorded as information. Programmes stream from the same Internet Archive items, through the same player
mechanics, as On Demand, and nothing is downloaded or rehosted. Because that is far too much to inline in the
page, a version-4 edition is a **catalogue edition** (below): the guide loads each channel's programming as it
needs it.

Version 3 separated the layers completely: **discovery**, **channel generation**, **authorization**,
**playback compatibility** and **scheduling** each answer one question
([AUTHORIZATION.md](AUTHORIZATION.md)). Every series with three or more episodes, and every genre,
decade and media type, is a candidate channel whatever its rights. Authorization has three classes
(established, unresolved, restricted) and several automatic pathways, including authorized source
integrations and rights holders' own embedded players. Candidates that cannot broadcast stay in the
channel directory with their availability. [Home television](HOME.md) runs the same layers over a
personal library.

```
data/cands.jsonl ─► discover.py ─► candidates.py ─► eligible.py ──► data/tv-eligible.json ─┐            ┌─ data/tv-manifest.json ─► index.html (inlined)
   (catalogue)      (series,       (a candidate    (rights.py:      data/tv-candidates.json ├─► build-tv ─┼─ tv-directory.json (channel directory)
sources.json ─►     episodes,      for every       class, pathway;  data/tv-audit.json      │   .mjs      ├─ channel-registry.json (stable numbers)
 sources.mjs ─►     duplicates)    series & mix)   compatibility)   channels.mjs ───────────┘             └─ docs/*-AUDIT.md, SERIES-DISCOVERY.md
 data/tv-sources.jsonl (authorized source integrations, TV only) ─┘
```

| Part | File | Role |
|---|---|---|
| Channel generation | `tools/tv/candidates.py` | A candidate for every series of 3+ episodes and every genre, decade and media type (and pairings), with each layer's counts |
| Source integrations | `tools/tv/sources.json`, `tools/tv/sources.mjs` | Publishers whose own statement authorizes what they publish (Prelinger, FedFlix, Blender Studio's channels) |
| Discovery | `tools/tv/discover.py` | Every programme of every item → films, episodes (series, season, number, title), specials, segments, extras, compilations; duplicate copies across uploads |
| Series identity | `tools/tv/series-aliases.json` | Variant names of one series, people (never a series), non-series words, editorial holds — each with a reason |
| Rights rule | `tools/tv/rights.py`, `tools/tv/rights-evidence.json` | One status and pathway per programme, from versioned evidence ([ELIGIBILITY.md](ELIGIBILITY.md)) |
| Playability | `tools/tv/eligible.py` | Discovery → every technically playable programme, with files, fallbacks and measured runtimes (written gzipped: `data/tv-eligible.json.gz`); rights recorded as metadata; the catalogue and series audits |
| Lineup | `tools/tv/channels.mjs` | Every configured channel, event, daypart, category and threshold |
| Manifest build | `tools/tv/build-tv.mjs` | Generates series channels, pools every channel, applies thresholds, numbers channels (`registry.mjs`), writes the manifest, the catalogue edition's files (`tv/<edition>/`), the directory and audits (`reports.mjs`) |
| Engine | `src/js/tv/engine.js` | Pure, deterministic schedule: `(manifest, channel, time) → programme + offset`. Runs in the page and in Node |
| Page | `src/js/35-tv.js`, `src/05-tv.html`, `src/03b-tv-style.html` | Player, guide, surfing, preferences |
| Routes | `src/js/40-routes.js` | `#/tv`, `#/tv/channel/N`; On Demand routes unchanged |

## Time

- **Every timestamp is UTC milliseconds.** Network time is US Eastern, computed from the
  explicit post-2007 DST rules (second Sunday in March, first Sunday in November), so it
  does not depend on the visitor's time-zone database. A unit test checks it against `Intl`
  for every hour of two years.
- **The broadcast day starts at 6:00 AM Eastern**, so it is 23 or 25 hours long on the DST
  days. Programmes run across midnight without a seam; nothing is ever cut at midnight.
- Slots start on a 5-minute grid. Shorts are packaged into 30-minute blocks.
- The guide shows times in the visitor's own zone and says which one.
- If the device clock is more than two minutes off, the page corrects it from the `Date`
  header of a HEAD request to its own origin, so a wrong clock does not put a viewer on the
  wrong programme.

## Scheduling

All randomness is a seeded PRNG (`hash32` + `sfc32`) keyed on stable inputs — channel id,
edition, schedule version, cycle or day number. There is no `Math.random` anywhere in
scheduling.

**Sequential channels** (series, stars, directors, serials) play their pool in year
order (a serial channel goes serial by serial, chapter by chapter) and loop from the
edition's start. Prefix sums
of the runtimes and a binary search find the programme on the air at any instant in
O(log n); nothing is generated from the epoch forward.

**Shuffle channels** are generated one broadcast day at a time. Each day is independent of
every other, so the far future costs the same as today (unit test: under 40 ms for a
guide window).

- Each channel's pool is split into **lanes**: the main pool, a lane per event that
  restricts what may play (`only`), and a lane per `timeline` range. Within each lane, the
  pool is split by kind: feature ≥ 40 min, mid 15–40 min, short < 15 min.
- A lane is a stream of permutations. Day *n* reads positions *[nW, (n+1)W)*, where *W* is
  the most that lane can use in a day. *W* is measured by the build: it simulates 28 days
  and grows *W* until no day reads past its window.
- **Repeat control.** A programme that aired in the previous cycle within `minGap`
  positions is skipped, so a pass boundary never puts a title on twice in quick
  succession. With enough material, the engine looks ahead to fit what the daypart and the
  remaining time want.
- **Dayparts** (morning, daytime, afternoon, prime, late) lean each slot toward suitable
  tags. **Watershed** tags (e.g. horror on The Silver Screen) never start between 6:00 AM
  and 9:00 PM.
- **Events** change what *starts* while they are on and never interrupt a running
  programme. They include Saturday morning cartoons, the Friday fright night double
  feature, the Sunday western marathon, the October Halloween season and December holiday
  programming.
- **Interstitials occupy real time.** The gap between a programme's end and the next
  5-minute mark is filled with a short from the same lane if it is 90 seconds or more.
  Otherwise it becomes a station-break card ("Up next…"). The last minutes of a day that
  no programme fits are filled with network interludes.

The engine's main query is `nowAt(channel, t)`, which returns `{slot, item, offset, remaining}`.
The guide asks `slotsBetween(channel, a, b)`. Results are memoised in a cache that grows with the
line-up (twelve entries a channel, at least 900), so a sweep of every channel does not evict itself.

**Sequential series channels** play their episodes in broadcast order: season and episode where
the uploads number them, then production year, then title. Specials (season 0) come first. A
channel with under 30 hours of material may repeat within a day (`algorithm: 2`); a larger one
never does.

## Catalogue editions (manifest format 4)

Version 4 schedules some 800,000 programmes on over ten thousand channels. The page cannot inline that, so an
edition with a `store` keeps in the page only what every viewer needs at once, and publishes the rest as static
files beside `index.html`:

| Where | What | Loaded |
|---|---|---|
| `index.html` (inline) | every channel's name, number, category, description and look; a sequential channel's order and running times (a series' episodes have consecutive ids, so its channel carries only `range: [first id, count]` and `secs`) | with the page |
| `tv/<edition>/c/<num>.json` | a shuffle channel's pools: its programme ids (delta-coded), running times and tag bits, its strides (`W`), minimum pads and lanes | when the channel is tuned, comes into view in the guide or the Now & Next list, or appears in the mini-guide |
| `tv/<edition>/r/<k>.json` | programme records, 256 ids a file: Archive item, title, year, file, alternate encodings, episode and season, series, part files | when a slot that shows them is drawn, tuned or opened |

The engine is unchanged in what it computes. Running times and tags live in typed arrays filled as files arrive
(`net.attach`, `net.addRecords`); until a shuffle channel's pools are attached `net.ready()` is false and the channel
has no slots rather than wrong ones; a slot's title, lineup and episode are read from the records whenever they are
asked for, so a guide cell drawn before its records arrive fills in when they do. Files are pure functions of the
build, so the schedule is identical whatever order they load in (`tests/tv/catalogue.test.mjs` builds one network
both ways and compares them). The build removes a store directory once no edition in the manifest uses it.

## Editions: changing the schedule without rewriting the past

The manifest is the broadcast. Rebuilding from unchanged inputs reproduces it byte for
byte. A changed lineup or catalogue becomes a new **edition**, which takes over at a
broadcast-day boundary — tomorrow at 6:00 AM ET by default. The previous edition is kept
in the manifest until then.

- A day already on the air never changes, so nobody's evening is reshuffled by a deploy.
- A sequential programme still running when an edition takes over is cut at the boundary.
  This is the only place the network ever cuts a programme, and it is logged in the audit.
- `node tools/tv/build-tv.mjs --activate=YYYY-MM-DD` chooses a later start date, and
  `--activate=YYYY-MM-DDTHH:MM` (Eastern, on the 5-minute grid) a time of day, which is how
  version 2 took over mid-day without changing anything already broadcast.
- `--fresh` discards the history and writes a single edition from the epoch. Use it only
  before launch.

## Playback

- **Tuning** resolves `nowAt(channel, clock.now())`, loads the programme's preferred
  encoding and seeks to the live offset. Every tune and every programme change takes a new
  token. Asynchronous work that finishes under an old token does nothing, so rapid surfing
  always ends on the last channel chosen. Number entry and channel up/down are debounced
  by 260 ms.
- **Drift correction.** A one-second tick compares the picture with the live position and
  reseeks if it drifts by more than 6 s. At a programme boundary the next programme loads
  on time.
- **Encoding fallback.** A print that errors, or stalls past a 20 s watchdog, hands over to
  the next encoding of the same programme at the live offset of that moment.
- **Runtime mismatch.** A print shorter than its slot ends early, and a station card holds
  until the slot ends. A print longer than its slot is cut at the boundary. A sequential
  channel never drifts.
- **Standby.** If every encoding fails, a standby card names what is on and what is next,
  and offers Try again, a Surprise channel and the Archive page. It retries by itself after
  30 s, and the next programme still starts on time.
- **Autoplay refused.** A *Watch live* button starts playback on the next click.
- **Pause** is local. The broadcast continues, and resuming (Space, ▶ or *Return to live*)
  rejoins it at the live position. There is no scrubbing.
- **Waking up.** `visibilitychange`, `pageshow`, `focus` and `resume` all re-resolve the
  broadcast, so a laptop opened after an hour shows what is on now.
- Only the current channel streams. TV and On Demand have separate video elements; leaving
  a mode stops its audio, and entering TV closes any On Demand film.

## Routes, keys and preferences

- `#/tv` opens the last channel watched, or 101. `#/tv/channel/N` tunes N directly (one to
  five digits). An old number tunes the channel's current number and says so ("Channel 205
  is now channel 905"). A channel that is not on the air explains itself and tunes 101. Back and Forward retrace
  channels; a bare visit returns to the mode used last.
- Keys (TV mode only, never while typing in a field): `↑`/`↓` or `PgUp`/`PgDn` change
  channel · digits tune directly (three or four digits tune at once unless a longer channel number
  starts with them; five always do) · `P` last channel · `R` surprise · `G` guide · `L`
  return to live · `Space` pause or rejoin · `M` mute · `F` fullscreen · `Esc` close.
  Inside the guide grid, arrow keys move between cells and `Enter` tunes a current
  programme or opens a later one's details.
- **Guide search** (the box above the grid) matches channel names, numbers, categories,
  descriptions and what is on now; a bare number matches channel numbers and old numbers.
  Enter tunes a single match, Escape clears. Category chips filter as before; surfing
  follows the chips, never the search.
- **Channel directory**: every candidate channel — the 9,194 series of three or more
  episodes and every genre, decade and media-type mix — on the air or not, with A–Z,
  search, filters (on the air, not broadcasting, favourites). A row on the air tunes and
  links to the catalogue On Demand. Each row shows its authorization classes (established,
  unresolved, restricted) as metadata, and how many of its programmes play in a browser.
  The few rows not on the air are *discovered, not broadcasting*, with their reason
  (almost always fewer than three playable programmes once duplicate copies are set
  aside), and link to legitimate sources: a researched availability panel where one exists
  (`tools/tv/availability.json`), otherwise a JustWatch search of licensed services. It
  loads `tv-directory.json` only when opened, and draws only the rows in view.
- Preferences live in `localStorage["pictureshow.tv.v1"]`: last and previous channel,
  favourites, mode, guide view, text size, volume, mute and filter. The record is
  versioned and sanitised on read, so malformed data falls back to defaults. No TV
  positions are stored, because a broadcast has no resume point, and nothing is tracked.

## Channel management

### Numbers

| Range | Category |
|---|---|
| 100–899 | configured channels; the hundreds digit is the category (Movies, Mixed Television, Animation, Kids & Family, Nostalgia, Documentary, Music & Arts, Specialty) |
| 900–999 | Retrospectives: a performer's or director's films (version 1's 201–218, which keep their old numbers as aliases) |
| 1000–8999 | dedicated television series channels, generated automatically |
| 9000–9999 | generated mixed-media channels (Catalogue Mixes): a genre, a decade, a media type, or a pairing of two |
| 10000 and up | more dedicated series channels: the catalogue has more series than 1000–8999 holds |

`tools/tv/channel-registry.json` is the record of every number ever given. A configured
channel takes its number from `channels.mjs` (with `was: [old numbers]`). A new series
channel takes the next free number from 1001 (then from 10001), in alphabetical order among those added in
the same build, so a new series never renumbers another. A number is never reused. A
channel that goes off the air keeps its number in the registry with the reason, and gets
it back if it returns. Old numbers are kept in the manifest as `aliases`, so saved
favourites, links and muscle memory still work.

### Series channels

`build-tv.mjs` creates a channel for every discovered series that has at least three
unique playable episodes (`THRESHOLDS.series`), specials included (season 0 plays first). There is no cap on the
number of channels, and no series with three playable episodes is left off. What discovery suspects about a
name (an upload named for a collection of films, a run of feature-length instalments, a series whose episodes
mostly also air on a larger series' channel) is kept as a note in `SERIES-DISCOVERY.md`; it never keeps the
series off the air.

Each series channel shows the series' real name. It plays every unique eligible episode
once per loop, in order. Completeness is never claimed. Each series records one of
`no-gaps-observed`, `gaps-in-numbering`, `unknown` (under 80% of episodes numbered) or
`no-episodes`, and the audits report that, never "complete".

### Thresholds

Version 1 required 25 programmes and 72 hours of every shuffle channel. Version 2 sets a
minimum by kind (`THRESHOLDS` in `channels.mjs`):

| Kind | Needs |
|---|---|
| series | 3 unique eligible episodes |
| retrospective | 3 eligible titles |
| feature-film channels | 5 films |
| documentary, mixed television, specialty | 5 programmes |
| mixed | 8 |
| cartoon and short-film channels | 10 |
| generated mixes (9000s) | 3, whatever their kind |

Hours and repeat rates are reported in the audit as quality measures, not gates. A channel
may set its own `min`.

### Configured channels

Everything else is in `tools/tv/channels.mjs`. A channel:

```js
{ num: 205, id: 'laurel-hardy', name: 'Laurel & Hardy', short: 'Laurel & Hardy', cat: 'stars', type: 'series',
  desc: 'One sentence a viewer reads in the guide.',
  color: '#…', logo: { mark: 'L&H', shape: 'oval' },           // oval | circle | rect | shield | diamond
  rules: { match: 'stan laurel|oliver hardy|laurel (and|&) hardy|…', not: 'andy hardy' },
  strategy: 'sequential' }
```

| Field | Meaning |
|---|---|
| `num` | 100–999, unique. The hundreds digit is the guide category (`CATEGORIES`) |
| `type` | `mixed`, `era`, `specialty`, `performer`, `director` or `collection` (`series` is generated, never configured) |
| `was` | Earlier numbers, kept as aliases |
| `rules` | `any`, `all`, `none` (tags) · `match`, `not` (regex on title and creator) · `years` · `kinds` · `minSecs`/`maxSecs` · `serials`, `onlySerials` · `family` |
| `strategy` | `sequential` (year order, looping) or `shuffle` |
| `dayparts` | Shuffle: lean toward each daypart's tags |
| `mix` | Shuffle: share of feature / mid / block (packaged shorts), optionally per daypart |
| `timeline` | Shuffle: hour ranges with their own year range (The Time Machine) |
| `events` | Event ids this channel takes part in (the event lists its channels too) |
| `watershed` | Tags that may not start 6:00 AM–9:00 PM ET |
| `blockTitle`, `seed` | Optional: the name of the channel's packaged shorts blocks; a seed other than `id` |

Then:

```sh
node tools/tv/build-tv.mjs --check   # audit only: what would each channel hold?
node tools/tv/build-tv.mjs           # write the manifest; a change takes over tomorrow, 6 AM ET
node build.mjs                       # inline it into index.html
```

Several uploads of the same short collapse to one print per channel, and the one with the
most downloads is kept. A channel below its threshold is listed under *Held back* in
`docs/CHANNEL-AUDIT.md` with its reason, and stays off the guide until its pool grows. Shuffle channels whose pools overlap 85% or more both ways are merged, and
other heavy overlaps are reported. The audit also gives each channel's repeat rate within
7 days, the shortest gap before a repeat, loop length, break and interlude share, and its
first titles.

## Catalogue updates

1. Refresh the On Demand catalogue as before (`tools/README.md`). This produces
   `data/cands.jsonl` and `data/cinema-data.json`.
2. `node tools/tv/pdlist.mjs` refreshes Wikipedia's public-domain lists, if wanted.
3. `python3 tools/tv/eligible.py` (about 75 s and 1.5 GB) validates the evidence manifest,
   discovers every programme and series, and writes `data/tv-eligible.json`,
   `data/tv-audit.json`, `docs/series-audit.tsv` and the catalogue audit.
4. `node tools/tv/build-tv.mjs` → a new edition, active from the next broadcast day, a
   refreshed registry and directory, and the channel and series audits. New series with
   enough eligible episodes get channels automatically.
5. `node build.mjs`, test, commit, push.

The rights cutoff moves by itself every 1 January. Rerunning steps 3–5 in January adds the
newly public-domain year.

## Rights

Since version 4 authorization is not a requirement for scheduling. Every programme's authorization class
(established, unresolved, restricted) is still computed by `tools/tv/rights.py` and recorded in the audits,
`series-audit.tsv` and the directory, as information ([AUTHORIZATION.md](AUTHORIZATION.md)). The TV Guide plays
the same Archive items On Demand plays, from the Archive, at the viewer's request; it never downloads, proxies or
rehosts media, and where the Archive restricts or withdraws an item the channel's standby card covers that slot.
Ten titles are held off unattended broadcast on editorial grounds (`tools/tv/review.json` `no_broadcast`) and stay
On Demand.

### Generated mixes

`build-tv.mjs` turns every mix candidate into a shuffle channel (category *Catalogue Mixes*,
numbered from 9001) whose pool is every scheduled programme sharing its facets, from every decade, with
no cut-off. It goes on the air with three playable programmes. Heavy overlaps with other channels are
reported in the audit; no generated channel gives way. Horror and exploitation never start
between 6 AM and 9 PM ET on a mix that is not about them.

### Playback providers

A programme's file is either a path in its Archive item (the page's `<video>` element) or
`yt:<id>`, a rights holder's own video played in YouTube's IFrame player behind a shim with the
`<video>` interface (`EMBED` in `src/js/35-tv.js`). Tuning, the live offset, drift correction,
pause and rejoin, fallback and standby are one code path for both. The embedded player's script is
loaded only when an embedded programme is tuned.

Rights differ by country, and each title's Archive page is the authority. Video is never
rehosted or proxied.

## Tests

| Command | Kind | What |
|---|---|---|
| `node --test tests/tv/layers.test.mjs` | built data | a candidate for every series of 3+ episodes and every genre/decade/media type; authorization is metadata and holds nothing back; every series with 3+ playable episodes and every mix with 3+ programmes is on the air; Pete & Pete's 39 episodes play in order; sampled records are playable catalogue programmes |
| `node --test tests/tv/catalogue.test.mjs` | unit, **synthetic** | catalogue editions: the codec; a series schedules from its inline range; a shuffle channel waits for its pools, then matches the inline engine exactly; records fill titles in any order; an inline edition hands over to a catalogue edition seamlessly |
| `node --test tests/tv/home.test.mjs` | unit, **synthetic library** | Home television: file-name parsing, container probes, scanning, the home build, and a server that refuses paths outside the library |
| `node --test tests/tv/*.test.mjs` | unit (injected clock) | DST and broadcast-day maths, continuity across DST, month, year and leap day; determinism; live offset; sequential loop; far-future performance; watershed; events; repeat control; edition switch; rights and evidence on every scheduled programme; registry ranges; per-edition day coverage |
| `node --test tests/tv/scale.test.mjs` | unit, **synthetic** | 100, 500, 1,000 and 5,000 channels: distinct numbers, a programme on every channel, per-channel cost, guide-window cost, determinism; and that no synthetic channel is in the committed manifest |
| `python3 -m unittest discover -s tests/tv -p 'test_*.py'` | unit, **synthetic fixtures** | Discovery and eligibility: series names and aliases, episode numbering, title cleaning, duplicates across uploads (a Pete & Pete-shaped fixture), serials, reboots, people and dumps, completeness wording, evidence validation, grant scope and `exclude`, licence fields never counting as permission |
| `node tools/tvtest.mjs` | browser, **fixture media** | The ten playback scenarios, an authorized embed through the adapter (a stand-in for the YouTube API), plus the interface: filters, search, the channel directory (series and mixes, Pete & Pete's availability), four-digit numbers, aliases and v1 preference migration, lazy lists (115 checks). Every programme points at `tests/fixtures/broadcast-3h.mp4` on a local server |
| `node tools/tvscale.mjs` | browser, **synthetic line-ups** | The guide with 100–5,000 channels: rows drawn, scroll to the last channel, search time, list batch, DOM size, heap |
| `node tools/tvmedia.mjs` | browser, **real Archive** | A sample of real scheduled programmes (features, shorts, series episodes, parts, serial chapters, alternate encodings): range probes, playback at the live offset, real encoding fallback. Writes `docs/MEDIA-SAMPLE.md` |
| `node tools/tvshots.mjs DIR` | screenshots | TV, guide and info at five sizes |

Synthetic line-ups exist only in memory during a test. Their channels are numbered from 2000
and named "Synthetic NNNN", and the unit test fails if one ever reaches the manifest.

The browser tools need `node tools/tv/serve.mjs 8734` and a headless Chrome on port 9333
(see the README).

### Scale (synthetic line-ups, headless Chrome, 1440×900)

| Channels | Grid rows drawn | Scroll to last (ms) | Search (ms) | Now & next items | TV DOM elements | JS heap (MB) |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 12 | 39 | 13 | 81 | 1,388 | 80 |
| 500 | 12 | 24 | 31 | 81 | 1,387 | 108 |
| 1,000 | 12 | 39 | 31 | 81 | 1,387 | 120 |
| 5,000 | 12 | 26 | 180 | 81 | 1,387 | 243 |

The grid and lists draw what is in view, so the page's size does not grow with the
line-up. Search and the Now & Next list need what is on each channel now; the page
computes that during idle time after the guide opens.

## Known limitations

- **The guide loads as it goes.** A shuffle channel's pools load the first time it is tuned or scrolled into
  view (a few kilobytes for most; a few megabytes for the largest mixes, such as *All Episodes*), and titles
  load in small chunks as slots are drawn, so a row can read "Tuning…" or show its channel's name for a moment.
  Searching for what is on *now* matches only channels whose programming has loaded; searching names, numbers,
  categories and series always covers every channel.
- **The Archive is the source.** Every programme streams from its Internet Archive item. An item the Archive
  restricts, darkens or removes fails over to another encoding, then to the channel's standby card, and the
  next programme still starts on time.
- **Embedded players depend on their host.** A rights holder can remove a video or turn
  embedding off. The fetch step (`tools/tv/sources.mjs`) drops such videos, and between
  fetches the channel shows its standby card for that slot.
- **Source collections have their own duplicates.** FedFlix sometimes lists one film
  more than once under different years (*The Negro Soldier* as 1943, 1944 and 1945).
  Copies are merged on title and year, not on title alone, because many different
  government films share generic titles. A few films therefore have more than one copy
  in the pool; the one-airing-a-day rule still applies to each copy.
- **Small pools repeat.** Several channels have under a week of material, and the audit
  states each one's repeat rate. Series channels loop by design.
- **Episode numbering is only as good as the uploads.** Where uploads do not number
  episodes, a series plays in year and title order, and the guide does not claim a
  position in the series.
- **Sync is approximate.** Two viewers are within a few seconds of each other, set by
  seeking and buffering on the Archive's servers, not frame-locked.
- The network depends on the Archive. If a print vanishes, the channel shows its standby
  card for that slot and carries on.
