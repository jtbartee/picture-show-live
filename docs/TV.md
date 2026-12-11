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

**Version 5 classifies the line-up** (edition `e1hcjaky`, on the air from **Thursday 10 December 2026,
6:00 AM ET**). A channel's type is no longer its content: each channel appears under every guide category that
fits it (*Cowboy Bebop* is under Television Series, Animation, Anime, Science Fiction, Action and the 1990s) with
one number, one id and one schedule, and the counts on the chips are counted from the line-up on the air.
Version 5 also adds an opt-in **Adult** channel (818), hidden unless a viewer turns on adult channels: mature films
now air only there, and explicit or excluded films on no public channel. See [Guide categories](#guide-categories) and
[Adult programming](#adult-programming).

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
| Classification | `tools/tv/classify.py`, `tools/tv/mature-works.json` | Each catalogue item's guide categories (genre, animation, audience, era) and mature-content tier, from its On Demand genres, collections, subject tags and description (`data/tv-classes.json.gz`) |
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
- A sequential channel that the new edition leaves exactly as it was — the same programmes in the
  same order, with the same running times and records, under the same scheduling rules — **carries
  on** across the change: the build gives it an `epoch`, the moment its loop began, and the engine
  counts the loop from there and cuts nothing (`seqEpoch`). Runs are compared by what they play
  (records, running times, part lengths, in order), not by programme ids, which shift between
  editions. Version 5 carries on 9,127 of its 9,131 sequential channels this way; the other four
  (302, 511, 806 and 3301) lose mature films and start their runs again at the change.
- A sequential programme still running when an edition that *does* change its channel takes over is
  cut at the boundary. This is the only place the network ever cuts a programme, and it is logged in
  the audit.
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

## Guide categories

A channel's **type** (a series channel, a mix, a configured channel) is not its **content**. The guide lists
each channel under every category that fits it, and the chips filter by any one of them. A channel has one
number, one id and one schedule whatever it is listed under; categories never create copies.

| Kind | Categories | How a channel gets it |
|---|---|---|
| type | Television Series, Catalogue Mixes | what the channel is |
| band | Movies, Animation, Kids & Family, Nostalgia, Documentary, Music & Arts, Mixed Television, Retrospectives, Specialty | a configured channel keeps the category of its number band (301 is Animation) |
| content | Animation, Anime, Kids & Family, Comedy, Drama, Science Fiction, Fantasy, Horror, Mystery, Crime, Action, Adventure, Westerns, Documentary, Music & Arts, Nostalgia, Classic Cinema, International, Educational, Movies, Mixed Television, Adult | what the channel's programmes are (below) |
| decade | 1890s … 2020s | at least a third of its dated programmes (a decade mix: its decade); chosen in the decade menu beside the chips |

**What a programme is.** `tools/tv/classify.py` scores every catalogue item for each content category from
0 to 1, from evidence in order of strength: its On Demand genres (*Animation*, *Saturday Morning*, *Anime*), its
Archive collections (anime packs, *Saturday Morning Cartoons*, children's television), the lead sentence of its
description when that sentence says what the work is ("an American animated comedy television series"), its
subject tags, and animation studios (Hanna-Barbera, Filmation, Cosgrove Hall). An uploader's list of twenty or
more tags counts for less unless several agree. The build adds what discovery knows about a series (its kind:
animated, anime, documentary; a children's audience).

**What a channel is.** A content category applies when the channel's programmes score at least 0.5 on average:
for a series, over its programmes and over its distinct uploads (whichever is higher, since uploads vary in how
well they are described); for any other channel, weighted by running time, so that a film channel's short
cartoons between features do not make it an animation channel. Three rules complete it:

- *Animation is a property of a whole series:* a series is animated (or anime) when at least two of its uploads,
  and a fifth of them, say so firmly. Rugrats is animated whether or not each uploader said so.
- *Versions of one show share their genre, not their format:* "The Twilight Zone (1959)" and "(1985)" pass
  content genres to each other when two or more uploads and 30% of the franchise carry them. Animation passes
  only to a version not itself recorded as live-action, from a namesake recorded as animated.
- *Animation is not a synonym for children's programming:* Kids & Family needs a children's or family audience and
  nothing adult-oriented (adult animation, a mature film). *Ren & Stimpy Adult Party* is Animation, not Kids &
  Family. Classic Cinema is films (mostly before 1960), never a television series.

**Published outside the edition.** The categories are a top-level `classes` record in the manifest, two bit masks
per channel number (`cats`, `decades`), so re-classifying never forces a new edition or touches a schedule.
The page reads them in `catsOf()`. Every count — on a chip, in the decade menu — is counted from the channels on
the air in the active edition, each once, within the chosen decade (or the chosen category, for the decade menu),
and equals the rows the chip shows. Categories with no channels are not shown. Search works inside the chosen
category and decade, and matches category names too ("anime comedy").

## Adult programming

**Classification.** `classify.py` gives a catalogue item a mature tier only from several signals together, each
with a strength in points, mature at 2:

| Signal | Points |
|---|---|
| a genre classification as a subject tag: *erotic thriller/drama/film*, *softcore*, *sexploitation*, *nudie cutie*, *Italian sex comedy*, *commedia sexy*, *X-rated*, *pinku eiga*, *roman porno*, ピンク映画, ロマンポルノ; a bare *sex comedy* for a film before 1995 | 2 |
| the same phrase in the description's lead sentence ("a 1974 French erotic film") | 2 (1 elsewhere in the description) |
| a bare *erotic* tag; a bare *sex comedy* for a later film (mostly mainstream R-rated comedies); a bare *pink film* (also put on queer cinema) | 1.5 |
| a rating: NC-17, *adults only*, Hong Kong's Category III, an X certificate in the description (each also given for violence) | 1, at most one |
| suggestive words: *nudity*, *sexy*, *adult*, *18+* | 0.5 each, at most 1 together |
| On Demand genre *Exploitation* | 0.5 |
| a documented work in `tools/tv/mature-works.json` (*Emmanuelle* and its sequels, *Story of O*, *Bilitis*, *Caligula*) | 2; a filmmaker or performer known for such films (Sylvia Kristel, Just Jaeckin, Russ Meyer, Tinto Brass) 1; a documented mis-tag −2 |

So no single ambiguous word, no R rating, no incidental nudity and no unrated film is adult by itself. Tiers:
*erotic*, *sexploitation*, *sexcomedy*, *rated* (a documented X or NC-17 film with a sexual signal), and three
that never air on the Adult channel: *explicit* (pornography: unmistakable subject tags such as *pornography*,
*stag film*; or a documented pornographic work), *documentary* (a film *about* adult film), and *excluded*.
*Excluded* is deliberately broad: anything whose title, tags or description mention minors (teen, schoolgirl,
high school, child), non-consent, coercion or trafficking, Nazi exploitation, family relations, or that is drawn
or animated (hentai, manga, cartoons: ages cannot be judged), is left off — even when the word turns out to be
innocent. The same words count in Spanish, Italian, German and French (*violación*, *stupro*, *Schulmädchen*,
*colegiala*, *inceste* …) and in Japanese and Chinese (痴漢, 女子高生, 少女, 学園, レイプ, 調教 …), which are
matched anywhere in the text since those scripts have no spaces between words. The build applies the same exclusions to each programme's own title, since an episode of a set is often
named only in its file.

*Emmanuelle* (1974) is the reference case: On Demand files it under *Vault* with no genre and its upload has no
mature tags, so it is found by the documented work (2) and its star (1): tier *erotic*, on the Adult channel.

**The Adult channel (818).** A specialty channel on the ordinary engine — a deterministic shuffle with dayparts,
like any other, so every viewer who has it on sees the same programme at the same moment. Its pool is every
feature and mid-length programme in the public tiers (*erotic*, *sexploitation*, *sexcomedy*, *rated*, *mature*).
In edition `e1hcjaky` that was 237 programmes, 279 hours, 25.8% of a fortnight's programmes again within seven days.
With the reviewed mature cinema ([MATURE-CINEMA.md](MATURE-CINEMA.md)), edition `el4760x` had 585 programmes
(498 films), 738 hours: 241 different programmes air in a fortnight, 2.1% of them again within seven days, never
twice within 1.7 days (`docs/CHANNEL-AUDIT.md`). The classification audit
([MATURE-CINEMA.md](MATURE-CINEMA.md#classification)) moved the mainstream dramas, thrillers and art films that had
been put there by their rating, cast or keywords to their genre channels and withheld the remaining hard-core and
unresolved titles: edition `e1b8sfzc` has 560 programmes, 674 hours, 250 different programmes in a fortnight, 1.6% of
them again within seven days, never twice within 2.7 days. Its logo is a dark burgundy *18+* card.
It schedules no explicit pornography.

**Classification decides the channel.** Since edition `e1b8sfzc` every audited mature title
(`tools/mature-audit.json`, 640 titles) carries separate attributes — genres, rating, advisories, documentary
status, sexual subject matter, erotic classification, channel and On Demand visibility — and the build follows its
`channel` attribute: `818` (adult cinema and documentary features about adult film), `series` (an adult documentary
series keeps its own channel), `genre` (a film with mature themes that is not adult cinema airs on the channels of
its genres) or `none`. A programme rated *mature* but not adult airs on its genre channels only in the evening:
the `mature` tag is in those channels' watershed (not between 6:00 AM and 9:00 PM ET), and never on Kids & Family.
*Real Sex* (7229) and *Pornography: The Secret History of Civilisation* (7004) are adult documentary series:
channels of their own, shown only to viewers who show adult channels, like 818. Withheld titles air nowhere.
Programmes not in the audit keep the rule tiers below.

**Mature films air only on the Adult channel** (until edition `e1b8sfzc`; see above). Version 4 scheduled them wherever their genre and decade put
them — X-rated fairy-tale parodies and sex comedies on the Kids & Family channels 401 and 402, stag films and
pornographic features on The Silver Screen (101), the channel a first visit opens. Version 5 takes every programme
with a public adult tier off every other channel, series channel and mix, so that nothing adult plays on a
channel shown by default; programmes in the *explicit* (17 items) and *excluded* (64) tiers air on no public channel
at all. A *documentary* about adult film stays on the general channels, never on Kids & Family. Six series made of
adult films (*Hot Springs Hotel*, *The Erotic Traveler*, *Playboy Erotic Fantasies*, *Thrills*, the Herschell Gordon
Lewis filmography and one erotic-horror upload) are no longer channels of their own: the channel directory lists
them as *adult films* (only to viewers who show adult channels), and their films air on 818. Version 5 left the On
Demand catalogue unchanged; since the mature cinema expansion, On Demand hides its adult titles until the viewer
turns them on ([MATURE-CINEMA.md](MATURE-CINEMA.md)), and every On Demand film is classified, not only those on
television. A film reviewed by hand (`tools/mature-cinema.json`) keeps its reviewed tier, and its title is not
re-tested against the exclusions.

**The viewer's choice.** "Show adult channels (18+)" beside the decade menu is off by default. Turning it on asks
first, in a dialog that says it is a viewing preference stored in this browser and not age verification. Off:

- channel 818 is in no list, chip, count or search, and channel up/down skips it;
- Surprise never picks it (on or off);
- `#/tv/channel/818`, typing 818 or a favourite tunes nothing, says adult channels are off and how to turn them on,
  and stays on (or goes to) 101;
- a bare visit never resumes on 818, even if it was the last channel;
- nothing of the channel is drawn, so no thumbnail or title appears, and the channel directory leaves out the
  series whose films air on it.

On, the Adult chip appears with 818 and the adult documentary series channels. Turning it off while watching 818 leaves it at once. The choice
is stored as `adult` in `localStorage["pictureshow.tv.v1"]`, and it is the same choice as On Demand's adult titles
([MATURE-CINEMA.md](MATURE-CINEMA.md#the-viewers-choice)): turning either on or off does both.

**At home** ([HOME.md](HOME.md)) the same preference governs the home Adult channel (818), built from the
viewer's own library: files in a folder named *Adult*, *18+*, *XXX* or *Erotica*, beside a `.adult` marker, or whose
`.nfo` gives an adult genre or an X/NC-17/XXX rating. Mature files air only there, never on the library's other
channels; `scan.mjs --no-adult` leaves them out of the library altogether.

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
  Enter tunes a single match, Escape clears. It searches within the chosen category chip and
  decade; surfing follows the chips, never the search.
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
  favourites, mode, guide view, text size, volume, mute, category filter, decade and whether adult
  channels are shown (`adult`, off by default). The record is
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
   Then `python3 tools/tv/classify.py` (about 20 s) writes each item's guide categories and mature
   tier to `data/tv-classes.json.gz`.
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
| `node --test tests/tv/categories.test.mjs` | built data | every channel has its categories; the animated series of the spec (Dungeons & Dragons … Popeye, Rugrats) are under Animation; anime ⊂ Animation; Cowboy Bebop's and Dungeons & Dragons' memberships; adult animation is not Kids & Family; Classic Cinema is films; numbers and schedules carry across the edition change; counts are channels, once each; the Adult category (818, shuffle, Emmanuelle in its pool, plus the adult documentary series channels, Real Sex on 7229); every programme airs only where its classification puts it (818, its own adult series channel or its genre channels; nothing withheld); Kids & Family pools hold no mature film |
| `node --test tests/tv/home.test.mjs` | unit, **synthetic library** | Home television: file-name parsing, container probes, scanning, the home build, and a server that refuses paths outside the library |
| `node --test tests/tv/*.test.mjs` | unit (injected clock) | DST and broadcast-day maths, continuity across DST, month, year and leap day; determinism; live offset; sequential loop; far-future performance; watershed; events; repeat control; edition switch; rights and evidence on every scheduled programme; registry ranges; per-edition day coverage |
| `node --test tests/tv/scale.test.mjs` | unit, **synthetic** | 100, 500, 1,000 and 5,000 channels: distinct numbers, a programme on every channel, per-channel cost, guide-window cost, determinism; and that no synthetic channel is in the committed manifest |
| `python3 -m unittest discover -s tests/tv -p 'test_*.py'` | unit, **synthetic fixtures** | Classification (genres, collections, lead sentences, tag spam, adult animation; mature tiers: one genre classification is enough, ambiguous words never alone, ratings need a sexual signal, minors/non-consent/drawn work excluded, documentaries, documented works and mis-tags). Discovery and eligibility: series names and aliases, episode numbering, title cleaning, duplicates across uploads (a Pete & Pete-shaped fixture), serials, reboots, people and dumps, completeness wording, evidence validation, grant scope and `exclude`, licence fields never counting as permission |
| `node tools/tvtest.mjs` | browser, **fixture media** | The ten playback scenarios, an authorized embed through the adapter (a stand-in for the YouTube API), plus the interface: filters, search, the channel directory (series and mixes, Pete & Pete's availability), four-digit numbers, aliases and v1 preference migration, lazy lists; category chips whose counts equal their rows, Animation's series, Cowboy Bebop in several categories, search within a category, decades, quick category switching; adult channels hidden by default, tuning 818 refused with a note, Surprise never adult, the opt-in dialog, the Adult chip, leaving 818 when turned off (133 checks). Every programme points at `tests/fixtures/broadcast-3h.mp4` on a local server |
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

- **Categories are only as good as the catalogue's description of a programme.** A series whose uploads say
  nothing about what they are is in Television Series and its decade only (*Get Smart*'s uploads are dated by
  their upload year). Where an uploader's own series record is wrong — *The Addams Family* uploads mix the 1964
  show with the cartoons and are recorded as animated — the channel inherits it.
- **Adult classification is conservative at the edges.** The 640 mature titles are reviewed by hand
  (`docs/CLASSIFICATION-AUDIT.md` lists the decisions and the classifications left unresolved); a catalogue item
  outside the audit is still classified by the rules, and an uploader's tag can mislead them. The exclusions are
  broad on purpose, so some legitimate adult films are withheld until their age or rights questions are settled.
- **Adult visibility is a preference, not a gate.** It is stored in the browser and anyone using that browser can
  change it; the site does no age verification.
- **Interludes are shared.** The network's filler shorts (pre-1912 family films) can appear on any shuffle channel,
  the Adult channel included; a few undated programmes (parts of an anime series) have slipped into that filler
  since version 4.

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
