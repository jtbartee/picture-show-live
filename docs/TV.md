# Picture Show Television — how it works

The TV Guide is a simulated linear television network. Nothing is broadcast: every
visitor's browser computes the same schedule from the same published manifest, works
out what is on each channel at this instant, and streams only the channel being watched
— directly from the Internet Archive, starting at the live position. Two people who tune
to channel 205 at the same moment see the same picture at (very nearly) the same frame.

```
data/tv-eligible.json ─┐                          ┌─ data/tv-manifest.json ─► index.html (inlined)
tools/tv/channels.mjs ─┼─► tools/tv/build-tv.mjs ─┤
tools/tv/review.json  ─┘     (runs the engine)    └─ docs/CHANNEL-AUDIT.md
```

| Part | File | Role |
|---|---|---|
| Rights rule | `tools/tv/rights.py` | Which titles may be broadcast at all |
| Eligibility | `tools/tv/eligible.py` | Titles → programmes (single, parts, anthology, serial), with files, fallbacks and measured runtimes |
| Lineup | `tools/tv/channels.mjs` | Every channel, event, daypart and filter category, as configuration |
| Manifest build | `tools/tv/build-tv.mjs` | Pools each channel, measures it, writes the manifest and the audit |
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
The guide asks `slotsBetween(channel, a, b)`. Results are memoised in a small LRU cache.

## Editions: changing the schedule without rewriting the past

The manifest is the broadcast. Rebuilding from unchanged inputs reproduces it byte for
byte. A changed lineup or catalogue becomes a new **edition**, which takes over at a
broadcast-day boundary — tomorrow at 6:00 AM ET by default. The previous edition is kept
in the manifest until then.

- A day already on the air never changes, so nobody's evening is reshuffled by a deploy.
- A sequential programme still running when an edition takes over is cut at the boundary.
  This is the only place the network ever cuts a programme, and it is logged in the audit.
- `node tools/tv/build-tv.mjs --activate=YYYY-MM-DD` chooses a later start date.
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

- `#/tv` opens the last channel watched, or 101. `#/tv/channel/N` tunes N directly. A
  channel that is not on the air explains itself and tunes 101. Back and Forward retrace
  channels; a bare visit returns to the mode used last.
- Keys (TV mode only, never while typing in a field): `↑`/`↓` or `PgUp`/`PgDn` change
  channel · digits tune directly · `P` last channel · `R` surprise · `G` guide · `L`
  return to live · `Space` pause or rejoin · `M` mute · `F` fullscreen · `Esc` close.
  Inside the guide grid, arrow keys move between cells and `Enter` tunes a current
  programme or opens a later one's details.
- Preferences live in `localStorage["pictureshow.tv.v1"]`: last and previous channel,
  favourites, mode, guide view, text size, volume, mute and filter. The record is
  versioned and sanitised on read, so malformed data falls back to defaults. No TV
  positions are stored, because a broadcast has no resume point, and nothing is tracked.

## Channel management

Everything is in `tools/tv/channels.mjs`. A channel:

```js
{ num: 205, id: 'laurel-hardy', name: 'Laurel & Hardy', short: 'Laurel & Hardy', cat: 'stars', type: 'series',
  desc: 'One sentence a viewer reads in the guide.',
  color: '#…', logo: { mark: 'L&H', shape: 'oval' },           // oval | circle | rect | shield | diamond
  rules: { match: 'stan laurel|oliver hardy|laurel (and|&) hardy|…', not: 'andy hardy' },
  strategy: 'sequential' }
```

| Field | Meaning |
|---|---|
| `num` | 100–899, unique. The hundreds digit is the guide category (`CATEGORIES`) |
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
most downloads is kept. The build refuses to put a thin channel on the air. A shuffle channel needs 25 programmes
and 72 hours; a sequential one needs 4 programmes and 6 hours. A channel that falls short
is listed under *Held back* in `docs/CHANNEL-AUDIT.md` and stays off the guide until its
pool grows. Shuffle channels whose pools overlap 85% or more both ways are merged, and
other heavy overlaps are reported. The audit also gives each channel's repeat rate within
7 days, the shortest gap before a repeat, loop length, break and interlude share, and its
first titles.

## Catalogue updates

1. Refresh the On Demand catalogue as before (`tools/README.md`). This produces
   `data/cands.jsonl` and `data/cinema-data.json`.
2. `node tools/tv/pdlist.mjs` refreshes Wikipedia's public-domain lists, if wanted.
3. `python3 tools/tv/eligible.py` → `data/tv-eligible.json`.
4. `node tools/tv/build-tv.mjs` → a new edition, active from the next broadcast day.
5. `node build.mjs`, test, commit, push.

The rights cutoff moves by itself every 1 January. Rerunning steps 3–5 in January adds the
newly public-domain year.

## Rights

A broadcast differs from a library shelf: Picture Show chooses the programme and plays it
to whoever tunes in. So the TV Guide schedules only titles that are reasonably verified as
out of copyright in the United States:

- **published 95 or more years ago** (today: 1930 and earlier); or
- **on Wikipedia's sourced lists** of US public-domain films and cartoons, matched on
  title *and* year.

The Archive's licence field is not used as evidence, because the uploader chooses it. The
year must be believable. A colorized print is a new work. A multi-programme item must state
its own year. `tools/tv/review.json` can block an item by id or title, always with a reason.
Its `no_broadcast` list keeps a few cleared titles, mostly racist caricature cartoons, out
of unattended scheduling. They remain in On Demand, where viewers choose them.

Rights differ by country, and each title's Archive page is the authority. Video is never
rehosted or proxied.

## Tests

| Command | Kind | What |
|---|---|---|
| `node --test tests/tv/*.test.mjs` | unit (injected clock) | DST and broadcast-day maths, continuity across DST, month, year and leap day; determinism; live offset; sequential loop; far-future performance; watershed; events; repeat control; edition switch; rights rule; manifest audit |
| `node tools/tvtest.mjs` | browser, **fixture media** | The spec's ten scenarios, each in its own browser context, plus the interface (85 checks). Every programme points at `tests/fixtures/broadcast-3h.mp4` on a local range-capable server, so failures can be forced |
| `node tools/tvmedia.mjs` | browser, **real Archive** | A sample of real scheduled programmes (features, shorts, episodes, parts, serial chapters, alternate encodings, catalogue prints): HTTP range probes, playback at the live offset, real encoding fallback. Writes `docs/MEDIA-SAMPLE.md` |
| `node tools/tvshots.mjs DIR` | screenshots | TV, guide and info at 1920×1080, 1440×900, 1280×800, 768×1024, 390×844 |

The browser tools need `node tools/tv/serve.mjs 8734` and a headless Chrome on port 9333
(see the README).

## Known limitations

- **48 channels, not 60–100.** The rights rule leaves about 5,000 broadcastable titles,
  mostly silent. Five configured channels (Noir Nights, The Drive-In, Cartoon Clubhouse,
  Shadows & Puppets, Storybook Theater) are held back until they have a week's material.
  Quality was preferred over count.
- **Small pools repeat.** Several shuffle channels have under a week of material, and the
  audit states each one's repeat rate. Sequential channels loop by design, every one to
  seven days.
- **Sync is approximate.** Two viewers are within a few seconds of each other, set by
  seeking and buffering on the Archive's servers, not frame-locked.
- The network depends on the Archive. If a print vanishes, the channel shows its standby
  card for that slot and carries on.
