# Mature cinema

Picture Show Live carries adult cinema — erotic dramas and thrillers, European sex comedies, sexploitation,
Japanese pink films, Hong Kong Category III, historically X-rated and NC-17 pictures, mature art-house — beside
the rest of the catalogue, kept apart from it: hidden from On Demand until a viewer turns on adult titles, and on
television only on the Adult channel, 818 ([TV.md](TV.md#adult-programming)). No explicit pornography is
published, nor anything with a question of age, consent or exploitation left open.

## The reviewed list: `tools/mature-cinema.json`

Most of the catalogue's adult films are found by `tools/tv/classify.py` from their tags and descriptions. The
reviewed list adds films the automatic sweep of the Archive never reached, and settles the cases the rules get
wrong. Every entry was checked by hand (December 2026):

| Part | What it does |
|---|---|
| `films` (316) | Films added to the catalogue. Each is a complete theatrical or direct-to-video feature, confirmed by documentary evidence (a genre classification, a documented rating or work, a filmmaker known for such films), checked against the catalogue for duplicates, and with a browser-playable file. Each carries its reviewed tier (*erotic* 246, *sexcomedy* 44, *sexploitation* 19, *mature* 5, *documentary* 2). |
| `replace` (4) | A catalogue copy that is only a fragment (2 to 31 minutes of a feature), swapped for the complete film: *Run and Kill* (1993), *Wild Side* (1995, director's cut), *Erotikon* (1920) by complete uploads; *Midnight Cowboy* (1969) by the complete copy the catalogue already had. |
| `corrections` (87) | Tiers for films already in the catalogue: titles the rules missed (*Montenegro*, *Zandalee*, *Wham Bam Thank You Spaceman*), titles a single word kept off unfairly ("virgin" in *Virgin Witch* and *A Virgin Among the Living Dead*, a plot element), and titles the rules let through that are explicit pornography (8) or have an unresolved question of age or consent (36). |

Left off the list, with the reason recorded in the research files: anything not cinema (idol and gravure videos,
television, compilations, reels and 30-minute cuts), anything explicit, any suggestion of minors or non-consent,
bondage and incest themes, nudist "documentaries", rips of current commercial releases, duplicates, and files that
would not play.

## How it is applied

1. `node tools/mature.mjs` (after `sweep.py`) adds the listed films to `data/all_films.json` and
   `data/all_desc.json` under the shelf `mature_cinema`, fetching their metadata from the Archive's advanced search,
   50 at a time. Films already there are only marked. `node tools/resolve.mjs` then finds their encodes.
2. `tools/build.py` keeps a listed film whatever the sweep's rules say, gives it its reviewed title, year and
   maker, and drops a replaced fragment once its replacement is in. A title with no a-z letters (Japanese,
   Chinese) is told apart by its own characters rather than collapsing with every other such title of its year.
   An item taken off the list since `mature.mjs` added it is dropped.
3. `tools/tv/eligible.py` gives each listed film a work of its own for the same reason.
4. `tools/tv/classify.py` classifies **every On Demand film**, not only those on television, and a listed film's
   tier is the reviewed one (`"reviewed": true`). The network does not re-test a reviewed film's title against
   the exclusion words.
5. `node build.mjs` reads `data/tv-classes.json.gz` and writes into the page:
   - `CINEMA_DATA.mature` — every adult title and its tier. All tiers but *documentary* are hidden until the viewer
     turns adult titles on;
   - the **Adult Cinema** shelf (`adult` category), holding the public tiers (*erotic*, *sexploitation*,
     *sexcomedy*, *rated*, *nudity*, *mature*); an adult title never stays under *Family*;
   - not at all: a film **reviewed** as *explicit* or *excluded* (44). A film only the rules put in those tiers
     stays, behind the 18+ choice, off the shelf and off television, since the words that put it there are often
     innocent (*Cell 2455, Death Row*; *The Dreamers*).

## The viewer's choice

Adult titles are off by default: they are in no genre, search, count, dice roll or recently-watched list. The
*Adult* section at the foot of the lobby offers the **Adult Cinema** chip with an *18+* mark; selecting it, or
opening a link to an adult title or to `#/g/adult`, asks first, in the same dialog as the TV guide's. *Not now*
returns to the lobby.

It is one choice with the TV guide's "Show adult channels (18+)": both are `adult` in
`localStorage["pictureshow.tv.v1"]`, and turning it on or off in either place does both. *Hide adult titles*, under
the shelf, turns it off; a film playing, or a list showing, that it hides is closed. It is a viewing preference
stored in the browser, not age verification.

## Changing the list

The list is written by the research scripts (`~/Projects/picture-show-live-research/scripts/finalize.py`). To add a
film, add it there with its evidence and run steps 1–5 above, then the build in `tools/README.md`: a film added to
`films` must be in the list **and** in `all_films.json`. To take one out, remove it from the list and rebuild: the
next `build.py` drops it.
