# Mature cinema

Picture Show Live carries adult cinema — erotic dramas and thrillers, European sex comedies, sexploitation,
Japanese pink films, Hong Kong Category III, art-house erotica, adult cult films — and documentaries about
sexuality and adult film beside the rest of the catalogue, kept apart from it: hidden from On Demand until a
viewer turns on adult titles, and on television only on channels shown to viewers who turn adult channels on
(the Adult channel, 818, and the channels of documentary series for adults such as *Real Sex*, 7229;
[TV.md](TV.md#adult-programming)). Explicit films with adult performers are published behind the 18+ choice but
scheduled on no channel; nothing is published that involves a child, a character presented as a minor or
performers whose ages cannot be established.

A mature rating, nudity or sexual scenes do not make a film adult cinema. An ordinary drama, thriller or
comedy with such content is a film for everyone, kept off Kids & Family and out of daytime; a documentary
about sexuality is a documentary, behind the 18+ choice when its images call for it.

## Classification

Each title's classification is a set of attributes decided **independently** — one never decides another:

| Attribute | Values |
|---|---|
| `genre`, `genres` | primary genre ("romantic drama", "erotic thriller", "pink film") and secondary genres (catalogue ids: `drama`, `romance`, `argentine` …) |
| `rating` | maturity: `general`, `mature` (nudity or sexual scenes), `adult` (sexual content central, X/NC-17, unsimulated sex) |
| `advisories` | content advisories: sexual content, nudity, sexual violence, unsimulated sex, frank sexual discussion |
| `documentary` | documentary status |
| `sexual` | sexual subject matter: none, incidental, subject (a documentary's subject), central |
| `erotic` | the erotic-cinema subgenre, only for films that are erotic cinema |
| `cls` | the classification: **adult-cinema**, **adult-documentary**, **mature** (18+ On Demand, unscheduled), **general**, **documentary** (general), **duplicate**, **withheld** |
| `channel` | channel eligibility: `818`, `series` (the title's own series channel, behind 18+), `genre` (the general channels its genres reach), `none` |
| `od` | On Demand visibility: `public`, `adult` (behind the 18+ choice), `withheld` (not published) |
| `confidence` | high, medium, low, with the reason (`why`) and any conflict between sources |

The attributes come from `tools/mature-audit.json`, one record per title, written by
`~/Projects/picture-show-live-research/scripts/audit.py`. A multi-film upload (a director's filmography, a box
of Category III films) may be decided **programme by programme** (`parts`, matched on each programme's own
title). The audit overrides both the keyword rules and the tiers of the reviewed list below; a title nobody has
audited keeps what the rules say, attribute by attribute (an erotic tier is `cls` adult-cinema, channel 818,
On Demand 18+). The decisions and the reason for each are in [CLASSIFICATION-AUDIT.md](CLASSIFICATION-AUDIT.md).

What decides: the film's established genre (national archives, distributors, streaming platforms, reference
works, festival documentation, criticism), its synopsis and its central subject. What does **not**: a rating, a
director's or performer's reputation, an Archive collection, an uploader's tags, isolated nudity, a suggestive
title, sexual references or mature romance. Internet Archive metadata alone is not taken as settled where it is
doubtful; where sources conflict the record says so.

**Adult Documentary** is a classification of its own: documentaries and documentary series on human sexuality,
sexual health, relationships, education, subcultures, nudism and naturism, the history of adult entertainment
and attitudes to sex. They are behind the 18+ choice, on their own On Demand shelf; a series keeps its own
channel (*Real Sex*, 7229; *Pornography: The Secret History of Civilisation*, 7004), shown only with adult
channels on; a documentary feature about adult cinema may air on 818. A documentary with nothing graphic in it
(*All the Colors of Giallo*) is an ordinary documentary. No channel is created for a classification as such.

**Explicit adult cinema** (`sexual` explicit; *Cafe Flesh*, *Score*, *The Image*, *Alice in Wonderland* 1976):
films with adult performers that are, or may be, hard-core. They are on the Adult Cinema shelf behind the 18+
choice and on no channel: Channel 818 schedules no explicit films.

**Withheld** (since the review of 11 December 2026, 30 titles): sexual content involving a real child or a
character presented as a minor (*Debbie Does Dallas*, whose heroine is a high-school cheerleader; *Taboo*, whose
son is a teenager; teen sex comedies set among high-school pupils; *Sweet Movie*; *Malizia*); hard-core stag
compilations whose performers cannot be identified or their ages established; and — until a viewing or a source
settles them — nudist-camp films in which it is not established that no minor appears unclothed, and a pink film
whose "students" are of unstated age. Films whose subject is sexual violence among adults (Nazisploitation,
"vomit gore", rape as the central erotic content) are in On Demand behind 18+ but not scheduled. In a multi-film
item decided film by film (a director's filmography), a withheld film is left out of the item's list of films
(`CINEMA_DATA.hideParts`, a pattern on each programme's label and file) and off every channel, and the item
is not a channel of its own.


## The reviewed list: `tools/mature-cinema.json`

*The tiers in this list were the first review (10 December 2026). The classification audit of 11 December
([CLASSIFICATION-AUDIT.md](CLASSIFICATION-AUDIT.md)) re-decided every one of them attribute by attribute, and
its record wins: 25 of the 44 titles this review withheld are published again (among them* Real Sex*,* Pink
Flamingos*,* Fritz the Cat *and* The Story of O*), and 90 titles it or the rules had put on the Adult channel are
ordinary dramas, thrillers, comedies and documentaries again.*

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
5. `node build.mjs` reads `data/tv-classes.json.gz` and, by each title's On Demand visibility (`od`), writes into the page:
   - `CINEMA_DATA.mature` — every title behind the 18+ choice (`od` adult), hidden until the viewer turns adult
     titles on;
   - the **Adult Cinema** shelf (`adult`) for adult cinema and the **Adult Documentary** shelf (`adultdoc`) for
     adult documentaries, both in the *Adult* section; an adult title never stays under *Family*;
   - `CINEMA_DATA.hideParts` — for a multi-film item with withheld films in it, the pattern that leaves them out
     of the list of films the player gets from the Archive;
   - a title for everyone (`od` public) with its classification's genres added to its shelves (a reclassified
     drama joins *Drama*), and off *Family* if its rating is not general;
   - not at all: a title `od` withheld.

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

To change a classification, change its decision in `~/Projects/picture-show-live-research/scripts/audit.py`
(with its reason and confidence), run `python3 scripts/audit.py ~/Projects/picture-show-live` there — it writes
`tools/mature-audit.json` and `docs/CLASSIFICATION-AUDIT.md` — then `python3 tools/tv/classify.py`, the TV build
and `node build.mjs`. `tools/adulttest.mjs` and `tests/tv/categories.test.mjs` check that every programme airs only
where its classification puts it and that nothing withheld is published.
