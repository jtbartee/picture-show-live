# Picture Show

**An archival repertory cinema and a continuously programmed virtual television network.**

**Live at https://jtbartee.github.io/picture-show-live/**

Picture Show has two modes, switched from the top of every page:

- **On Demand** — the original repertory cinema: 107,118 titles from the Internet Archive,
  filed by genre, chosen by you, played from the beginning behind velvet curtains.
- **TV Guide** — Picture Show Television: the On Demand catalogue on the air. 10,115
  channels broadcast around the clock: 9,108 dedicated television-series channels, 913
  genre, decade and media-type mixes and 94 programmed channels, scheduling 756,890
  programmes, with an interactive programme guide (version 5, on the air from
  10 December 2026, 6:00 AM ET). Tune in and you join whatever is on,
  already under way, exactly where everyone else is.

This repository extends [jtbartee/picture-show](https://github.com/jtbartee/picture-show)
(<https://jtbartee.github.io/picture-show/>), which is unchanged. On Demand here is that
site with a mode switch added; everything below the TV section describes it as it was.

![the TV Guide](docs/tv.png)

## Picture Show Television

- **Always on.** Every channel has a schedule computed from a published manifest by a
  deterministic engine, so every browser agrees on what is on without a server. Tuning
  lands at the live position: if a film began twenty minutes ago, you join twenty minutes in.
  Refreshing, surfing away and back, or waking a sleeping laptop never restarts a
  programme.
- **Ten bands of programmed channels.** Movies (100s), Mixed Television (200s), Animation
  (300s), Kids & Family (400s), Nostalgia (500s), Documentary (600s), Music & Arts (700s),
  Specialty (800s), Retrospectives (900s: Chaplin, Keaton, Lloyd, Laurel & Hardy,
  Fairbanks, Pickford, Méliès, Hitchcock's British silents, Lang, Murnau, Lubitsch and
  more), Genre, decade and media mixes (9000s) and Television Series (1000s and 10000s).
- **A channel for every series.** The network reads every programme in the catalogue and
  finds 14,444 series, 9,194 of them with three or more episodes. Every series with three
  or more unique playable episodes gets its own channel, with no cap, playing the episodes
  in order and looping: 9,108 channels, from Looney Tunes, Popeye and Private Snafu to The
  Adventures of Pete & Pete (all 39 episodes). Channel numbers are stable: old numbers
  keep working, and a new series never renumbers another.
- **A channel for every genre, decade and media type.** 913 of the 916 mixes have enough
  to schedule (three or more programmes) and are on the air, with no minimum of hours and
  no historical cutoff.
  [docs/CHANNEL-AUDIT.md](docs/CHANNEL-AUDIT.md) gives every channel's contents and repeat
  rates, and [docs/SERIES-DISCOVERY.md](docs/SERIES-DISCOVERY.md) every series.
- **Every channel under every category that fits it.** A channel is listed under its type
  and band and under what its programmes are: *Cowboy Bebop* is under Television Series,
  Animation, Anime, Science Fiction, Action and the 1990s, with one number and one
  schedule. 3,480 channels are under Animation (3,369 of them series channels, where
  version 4's Animation chip showed the eight channels of the 300 band), 1,457 under Anime,
  1,076 under Kids & Family, 1,322 under Comedy, and so on through 26 categories and 14
  decades. Animation is not children's programming: adult animation is never in Kids &
  Family. Every count is counted from the line-up on the air and equals the channels the
  chip shows. See [docs/TV.md](docs/TV.md#guide-categories).
- **An Adult channel, off unless you turn it on.** Channel 818 shows mature cinema from the
  catalogue around the clock — erotic dramas and thrillers, *Emmanuelle*, European sex
  comedies, sexploitation — and no explicit pornography. Mature films air only there. It is
  hidden, skipped by surfing and Surprise, and refused by direct links until a viewer turns
  on "Show adult channels (18+)" in the guide, a preference stored in the browser (not age
  verification). See [docs/TV.md](docs/TV.md#adult-programming).
- **Programmed like television.** Dayparts (morning, daytime, afternoon, prime time, late
  night) shape the schedule, and horror waits for the 9 PM watershed. Special programming
  includes Saturday morning cartoons, Friday fright night, a Sunday western marathon, an
  October Halloween season and December holiday programming. Programmes start on the
  5-minute grid, shorts come in half-hour blocks, and station breaks take real time.
  Repeats are controlled so a title does not come round again the same day.
- **The guide.** A grid with a sticky channel column and time bar, scrolling both ways,
  with cell widths proportional to runtime and a red now-line. Navigate with Earlier,
  Now, Later or a day picker, up to a week ahead, filter by category, decade or favourites,
  search by name, number, category or what is on (within the chosen category), or switch to a simple Now & Next list. *All series…* opens a
  directory of every series the catalogue holds, on the air or not, with the reason for
  each, A–Z navigation and search. Click what is on to tune to it, or click a later programme
  for its details, its Archive description and a clearly separate *Watch from the
  beginning in On Demand* link.
- **The set.** Pause (the broadcast carries on, and resuming rejoins it live), mute,
  volume, channel up and down, last channel, Surprise channel, typed channel numbers,
  favourites, and fullscreen with an on-screen mini-guide. There is no scrubbing, because
  it is television.
- **Resilient.** If an encoding fails, another encoding of the same programme takes over
  at the live position. If every encoding fails, a standby card carries the channel until
  the next programme, which still starts on time. A print that runs short holds a card
  until its slot ends; one that runs long is cut at the boundary. Drift is corrected,
  stale requests from rapid surfing are ignored, and a *Watch live* button appears when
  the browser refuses autoplay.
- **Links and keys.** `#/tv` and `#/tv/channel/1011` are shareable, and Back and Forward
  retrace your channels. The page remembers your last mode, last channel, favourites,
  volume, guide filter and whether adult channels are shown, and nothing else. The keys, which work only in TV mode and never while you are
  typing, are: `↑/↓` or `PgUp/PgDn` change channel · digits tune · `P` last channel · `R`
  surprise · `G` guide · `L` live · `Space` pause or rejoin · `M` mute · `F` fullscreen ·
  `Esc` close.
- **Accessible.** Built and checked against WCAG 2.2 AA:
  - keyboard operation throughout, including a roving-focus guide grid;
  - labelled controls and live status announcements;
  - a larger-text mode;
  - reduced-motion and forced-colours support;
  - phone layouts that never scroll sideways.

**The On Demand catalogue is the source of truth.** Version 4 schedules everything in it
that plays in a browser, from the same Archive files (and the same embedded players) On
Demand uses; nothing is downloaded or rehosted, and each source's own access controls
apply. Authorization is recorded as metadata (*established*, *unresolved* or
*restricted*, shown in the channel directory) and gates nothing. A programme stays off the
air only for a technical reason (no browser-playable file, a running time that cannot be
read, another copy of the same episode or print already scheduled) or an editorial hold:
a handful of cartoons built on racist caricature are kept out of unattended scheduling
but remain in On Demand.

Discovery, channel generation, playback compatibility and scheduling are separate layers.
The **channel directory** lists every candidate, on the air or not, with the reason for
any that are not. The few left off have fewer than three playable programmes once
duplicate copies are set aside. See [docs/TV.md](docs/TV.md) and
[docs/CATALOGUE-AUDIT.md](docs/CATALOGUE-AUDIT.md). The On Demand catalogue is unchanged.

**Home television** builds the same kind of network from your own media library, played
from your own computer for household viewing: **[docs/HOME.md](docs/HOME.md)**.

How it works, how to add or change channels, and how schedule changes take effect without
rewriting a day already on the air: see **[docs/TV.md](docs/TV.md)**.

## On Demand

The Archive's [Feature Films](https://archive.org/details/feature_films) collection holds
tens of thousands of public-domain features — and browsing it is a chore. Picture Show
is a lobby for it: pick a genre, pick a title, the curtains part, and the film begins.
Nothing opens in a new tab.

Ten shelves are on the programme: **Feature Films**, the curated
[Sci-Fi / Horror](https://archive.org/details/SciFi_Horror) selection, seven of
television — [Classic TV](https://archive.org/details/classic_tv) with its
[1980s](https://archive.org/details/classic_tv_1980s) and
[1990s](https://archive.org/details/classic_tv_1990s) wings, the
[Game Shows Archive](https://archive.org/details/gameshows),
[Saturday Morning Cartoons](https://archive.org/details/saturdaymorningcartoons), the
complete cartoon runs uploaded by [Oasis Arcade](https://archive.org/details/@oasisarcade),
and hand-picked complete series (*Reading Rainbow*, *Cowboy Bebop*, *Æon Flux*,
*Invader Zim*, *Danger Mouse*, *Count Duckula*) — a handful of hand-picked films
(*Yellow Submarine*, *The Rocky Horror Picture Show*, Ralph Bakshi's *Fritz the Cat*,
*Heavy Traffic* and *Wizards*, Kraftwerk's videos 1975–2000) — and a sweep of the whole
[Moving Image Archive](https://archive.org/details/movies) for every English-language
feature and complete series on it: the DVD Tray, the VHS Vault, the laserdisc archive,
unsorted television, the anime shelves and the film-like part of Community Video.
Television gets a board section of its own rather than being mixed in among the features.

**107,118 titles · 1,059,599 programmes · 72 ways in.** One self-contained HTML file.

![the lobby](docs/lobby.png)

![the curtains parting](docs/curtain.png)

![a genre](docs/genre.png)

### What it does

- **A real programme.** Every title is filed under headings — genres, television, world
  cinemas, forms and decades — derived from the Archive's own metadata by hand-written
  rules. Anything that defies filing lands in **The Vault**, so nothing is unreachable.
- **Curtains.** Choose a film and the velvet actually rolls back.
- **Every episode, not just the first.** An Archive item is often a whole series in one
  upload — *The Bill* arrives as 2,401 episodes under a single identifier. Pick one from the
  drawer (`e`), with its own runtime, its own resume point and its own link; `n` or the end of
  an episode rolls on to the next. 23,264 titles here hold more than one programme, 975,745
  between them.
- **Random, everywhere.** A *Surprise me* button for the whole vault, a dice on every genre
  (shift-click a genre chip to jump straight into a random film from it), and *Random here*
  inside a genre.
- **It remembers.** Your place in a film is kept, so a half-watched picture resumes where you
  left it; watched titles show a progress bar in the grid.
- **Shareable.** Every genre, every film and every episode has its own link
  (`#/f/<archive-id>`, `#/f/<archive-id>/e/<episode>`), so you can send a friend straight to
  the picture.
- **The search box waits to be asked.** Type the whole title, then press Enter or hit the
  magnifier — nothing is searched while you are still typing. It used to run on a debounce
  from the second character up, which meant the whole catalogue was swept and the grid
  rebuilt between keystrokes, and the results were always a few letters behind your fingers.
- **Keyboard.** `/` search, `enter` to run it · `space` play/pause · `←/→` 10s (`shift` for a
  minute) · `↑/↓` volume · `f` fullscreen · `m` mute · `e` episodes · `n` next · `r` random ·
  `esc` lights up.

### Where the films come from

Everything streams **directly from archive.org**. This page stores no video, hosts nothing,
and proxies nothing — it is a menu with a projector attached. Each title links back to its
Archive item page, which is the authority on that film's rights and provenance.

The Internet Archive is a non-profit library that pays for all of the bandwidth this page
uses. If you get any pleasure out of this, [donate to them](https://archive.org/donate).

The Feature Films shelf is largely public domain or openly licensed. The hand-picked titles
and the Moving Image Archive sweep are different: they are what users have uploaded to the
Archive, and much of it is still in copyright. Picture Show only links to what the Archive
itself serves; rights vary by country, and the Archive's item page is always the last word.
Posters, stills and metadata are the Archive's.

## Running it

`index.html` is a single self-contained file — the catalogue and the TV manifest are baked
in. Open it by double-clicking, or serve the folder:

```sh
python3 -m http.server 8733        # or: node tools/tv/serve.mjs 8734 (adds byte ranges, for the TV tests)
```

After changing anything in `src/`, rebuild with `node build.mjs` (needs Node 18+; no
dependencies).

## Changing the television schedule

The lineup is configuration in `tools/tv/channels.mjs`. After editing it:

```sh
node tools/tv/build-tv.mjs --check   # what would each channel hold? (writes nothing)
node tools/tv/build-tv.mjs           # new manifest + docs/CHANNEL-AUDIT.md
node build.mjs
```

A changed schedule becomes a new **edition**, which takes over at the next broadcast day
(6:00 AM Eastern), or at `--activate=YYYY-MM-DD`. The day already on the air never changes.
After an On Demand catalogue refresh, `python3 tools/tv/eligible.py` re-runs discovery and
`python3 tools/tv/classify.py` the guide categories and mature-content tiers before `build-tv`. `node tools/tv/pdlist.mjs` refreshes the public-domain lists.
[docs/TV.md](docs/TV.md) has the field reference.

## Rebuilding the catalogue

`data/cinema-data.json` is committed, so `node build.mjs` alone rebuilds `index.html` on a
fresh clone. To regenerate the catalogue itself, the pipeline is five steps in `tools/`
(see `tools/README.md` for the details):

```sh
node tools/scrape.mjs      # page the Archive for every shelf, and the sweep's candidates
python3 tools/sweep.py     # sift the sweep: English, and a film or a series
node tools/resolve.mjs     # per item, record every playable encode  (slow: hours)
python3 tools/build.py     # classify, de-duplicate, emit cinema-data.json
node build.mjs             # inline the data into index.html
```

The shelves on the programme are the lists at the top of `tools/scrape.mjs`: `COLLECTIONS`
for an Archive collection, `UPLOADERS` for everything one account has uploaded, and `PICKS`
for individual items. Adding to any of them is enough to pull a shelf in; give it a heading
in `tools/taxonomy.py` if it deserves one.

Four things that pipeline gets right, and which are easy to get wrong:

- **An item is not a film.** The Archive names every derivative after the file it came from,
  so `S01E03.mp4`, `S01E03.ia.mp4` and `S01E03_512kb.mp4` are three encodes of one episode
  while `S01E04.ia.mp4` is a different programme. Group by that stem and an item's 4,629 files
  resolve into 2,401 episodes; don't, and 78,000 episodes have no way in. Only the Archive's
  own markers (`.ia`, `_512kb`, `_256kb`, `_64kb`) are stripped — a trailing `2`, `a` or
  `_ddcolor` is somebody's own file and gets its own row, because a false split shows a
  duplicate while a false merge hides a picture.

- **Prefer the Archive's own derivatives.** A file marked `source=original` is whatever the
  uploader had, often DivX or Xvid in an `.mp4` wrapper, and browsers refuse it outright.
  The Archive's generated encodes (`h.264 IA`, `512Kb MPEG4`) are always H.264 and always
  play. The player still falls back through the remaining encodes if the first one fails —
  and because the files are grouped first, every print in that chain is the same programme.
  It used to be "the next two files in the item", which on a series meant a decode failure
  quietly moved you to episode 2.
- **A bracket means something different on television.** De-duplication strips bracketed
  asides from a title, because on a feature they are noise — `White Zombie (1932)`,
  `Nosferatu [HD]`. On an episode the bracket *is* the identity: `(Episode 10)`,
  `(серия 2)`, `(April 21, 1984)`. Stripping those collapsed 179 distinct episodes into 8
  survivors, so a bracket is now only dropped when it holds nothing that tells one
  instalment from another.
- **No `crossorigin` on the video element.** `archive.org/download/...` answers with
  `access-control-allow-origin: *`, but the storage node it redirects to sends no CORS
  header at all — so any CORS-mode request dies. A plain media load is fine.

## Testing

Browser tests drive a headless Chrome over CDP (no npm dependencies):

```sh
python3 -m http.server 8733 &
"$CHROME" --headless=new --remote-debugging-port=9333 --user-data-dir=/tmp/picture-show-cdp &
node tools/smoke.mjs      # the whole lobby → genre → play → exit → search flow
node tools/playtest.mjs   # do the films actually decode?
node tools/epstest.mjs    # the episode picker, end to end
node tools/searchtest.mjs # the box stays quiet until it is submitted
```

The catalogue pipeline has its own tests, which need neither a browser nor the network:

```sh
node tools/dedupetest.mjs # classification and de-duplication rules, on a fixture
node tools/sweeptest.mjs  # the Moving Image Archive sweep's rules, on a fixture
node tools/progtest.mjs   # splitting an item's files into programmes
node tools/duptest.mjs    # a duplicates audit of the catalogue that was actually built
```

Television has its own tests:

```sh
node --test tests/tv/*.test.mjs   # engine (injected clock), rights, manifest audit, synthetic scale — no browser, no network
python3 -m unittest discover -s tests/tv -p 'test_*.py'   # discovery and eligibility, on synthetic fixtures
node tools/tv/serve.mjs 8734 &
"$CHROME" --headless=new --remote-debugging-port=9333 --autoplay-policy=no-user-gesture-required --mute-audio &
node tools/tvtest.mjs             # the ten live-playback scenarios + the interface, on fixture media
node tools/tvscale.mjs            # the guide with 100-5,000 SYNTHETIC channels (in memory only)
node tools/tvmedia.mjs            # a sample of real Archive programmes, played at the live offset
node tools/tvshots.mjs /tmp/shots # screenshots at five viewport sizes
```

`tvtest` points every programme at `tests/fixtures/broadcast-3h.mp4`, a 3-hour, 808 KB
H.264 fixture made by `tools/tv/make-fixture.swift`, so failures and timing can be forced.
Only `tvmedia` touches the Archive.

## Limitations

- **The catalogue decides what is on.** The network plays what the catalogue's uploads
  play, with no rights research of its own; if an upload is taken down at its source, its
  slot shows a standby card until the next programme.
  [docs/CATALOGUE-AUDIT.md](docs/CATALOGUE-AUDIT.md) accounts for every programme.
- **Data loads as you watch.** The guide holds 10,000+ channels, so each channel's pools
  and programme titles load when the channel is tuned or comes into view. A row reads
  *Tuning…* for a moment the first time.
- **Some channels repeat often.** Several shuffle channels have less than a week of
  material, and the series channels loop every one to seven days. The audit gives the
  figures.
- **Sync is approximate.** Viewers are within a few seconds of each other, not
  frame-locked.
- **The Archive is the transmitter.** If a print is slow or gone, the channel waits on a
  standby card and moves on at the next programme.
- The schedule is in US Eastern network time. The guide shows your own time zone.

## Credits

Built by [jtbartee](https://github.com/jtbartee). Films, posters and metadata courtesy of
the [Internet Archive](https://archive.org); every film streams from the Archive and none
is stored or proxied here. The public-domain lists are from Wikipedia's *List of films in
the public domain in the United States* and *List of animated films in the public domain in
the United States* (CC BY-SA). Channel names and logos are Picture Show's own. The code here
is MIT; the films are not mine to license, and each title's Archive page is the authority on
its rights.
