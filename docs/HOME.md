# Home television

A private Picture Show network built from your own media library and played from your own computer, for household viewing.
It uses the same discovery, channel generation, numbering and scheduling as the public network: a dedicated channel for every
series with three or more episodes, mixes by genre, decade and media type, a live guide, surfing, favourites and the channel
directory. Nothing is uploaded or published, and you do not need to document broadcast permission: the household context's
authorization is the `personal-library` pathway ([AUTHORIZATION.md](AUTHORIZATION.md)).

Use it with media you have lawfully acquired: your own recordings, DRM-free purchases, and copies of discs you own where the law
where you live allows you to make them. (In the United States, the DMCA's anti-circumvention rule applies to copying encrypted
DVDs and Blu-rays even for personal use.) The tools never remove copy protection.

## Three commands

```sh
node tools/home/scan.mjs ~/Movies/Library --name="Our videos"     # discover the library
node tools/tv/build-tv.mjs --home=~/.picture-show/home              # generate channels and the schedule
node tools/home/serve.mjs                                           # watch at http://localhost:8740/#/tv
```

Run `node build.mjs` once first if `index.html` is missing. Rescan and rebuild whenever the library changes; a rebuild takes over
at the next five-minute mark, as a new edition, without rewriting what is already on.

| Option | |
|---|---|
| `scan.mjs --out=DIR` | where the scan, line-up and schedule go (default `~/.picture-show/home`). It must be outside this repository, and the scanner refuses otherwise, so a personal library can never be committed. |
| `scan.mjs --strict` | schedule only files every browser plays (no MKV or HEVC) |
| `scan.mjs --no-adult` | leave adult media (below) out of the library altogether |
| `serve.mjs --port=N` | default 8740 |
| `serve.mjs --lan` | also serve the other devices on your home network. Do not forward the port to the internet: the server has no accounts. |

## How the library is read

No metadata service, no account and no particular folder layout is needed. From file and folder names:

| Example | Read as |
|---|---|
| `Show/Season 1/Show - S01E02 - Title.mkv`, `Show.S01E02.720p.mp4`, `Show/1x02 Title.avi` | series, season, episode, title |
| `Show/Season 2/03 - Title.mp4`, `Show/Specials/…` | season from the folder (Specials are season 0), episode from the number |
| `Show S01E10E11.mp4` | a double episode |
| `Movies/Title (1999)/Title.1999.1080p.mp4`, `Title (2004).mp4` | a film and its year |

Optional Kodi-style `.nfo` files (beside the video, or `movie.nfo` / `tvshow.nfo` in its folder) add genres and years, which make
genre mixes. Two copies of one episode count once, and the playable one is kept.

## Adult media

Adult films in your own library go to one channel, **Adult (818)**, and to no other channel, series channel or mix. Like the
public network's Adult channel it is hidden until a viewer turns on "Show adult channels (18+)" in the guide; the choice is stored
in that browser and is a viewing preference, not age verification. A file is adult media when:

| Signal | Example |
|---|---|
| a folder on its path named *Adult*, *18+*, *XXX* or *Porn* (explicit), or *Erotic* / *Erotica* (erotic) | `Library/Adult/Title (1999).mp4` |
| a `.adult` file in its folder or a folder above it | `Library/Late Night/.adult` |
| its `.nfo` gives an adult genre or tag (*Adult*, *XXX*, *Porn*; *Erotic*, *Softcore*) | `<genre>Erotic</genre>` |
| its `.nfo` rating is XXX or R18 (explicit), or X, NC-17 or 18 (rated) | `<mpaa>NC-17</mpaa>` |

Nothing else marks a file adult: a word in a file name, an R rating or a genre such as *Drama* never does. Use
`scan.mjs --no-adult` to leave such files out of the library entirely.

## What plays

`tools/home/probe.mjs` reads each file's container headers (no ffmpeg needed) for its running time and codec:

| | |
|---|---|
| **browser**: MP4/M4V/MOV with H.264 or AV1, WebM | scheduled |
| **limited**: MKV with H.264/VP9/AV1, HEVC in MP4 | scheduled (Chrome, Edge and Firefox play them; Safari may not), unless `--strict` |
| **none**: AVI, WMV, MPEG-2 and similar | listed in the scan's report with the reason, not scheduled. Convert to MP4 (H.264) to include them. |

Compatibility is a technical finding: a file that will not play is still discovered and counted, and its series still has a
candidate channel.

## Privacy

- The page is this repository's `index.html`; `serve.mjs` swaps in your network's programme as it sends the page, and the files
  come from your disk through `/media/`.
- Only video files inside the scanned folder are served. Anything else, and any path that climbs out of it, is refused.
- It listens on `127.0.0.1` unless you pass `--lan`.
- The public site never sees your library: nothing is fetched from or sent to Picture Show. (The On Demand catalogue in the page
  still streams from the Internet Archive when you use it.)
