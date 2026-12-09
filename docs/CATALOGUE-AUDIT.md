# Catalogue audit

How the whole Picture Show catalogue was processed for television, measured by `python3 tools/tv/eligible.py` and
`node tools/tv/build-tv.mjs`. Catalogue of 2026-11-03, public-domain cutoff 1930, rights-evidence manifest
version 2, schedule version 2.2, edition `e1adro97`. Every number below is counted from the data.
None is estimated.

## The catalogue

| | |
|---|---:|
| Catalogue titles (Archive items) | 107,118 |
| Catalogue programmes (every file-level programme in every item) | 1,059,599 |
| Programmes read by discovery | 1,059,599 |
| …with a playable media reference (a browser-playable encode) | 1,059,599 |
| …with a reliable duration (one minute or more, measured) | 1,025,322 |
| …under a minute | 16,103 |
| …with no usable duration | 18,174 |
| Alternate encodings of a programme (grouped, never counted as programmes) | 253,843 |
| Titles with licence metadata (the uploader's choice) | 19,018 |
| Programmes in those titles | 100,669 |

### What the programmes are

| Kind | Programmes |
|---|---:|
| episode | 395,957 |
| episode-unresolved | 373,757 |
| compilation | 106,102 |
| film | 72,743 |
| special | 30,021 |
| disc-image | 26,561 |
| short | 23,047 |
| extra | 16,640 |
| segment | 13,906 |
| recording | 504 |
| unknown-duration | 361 |

| By subject (programmes; a programme can be in several) | |
|---|---:|
| Films (feature programmes) | 72,743 |
| Television episodes identified (including specials) | 425,978 |
| Unique television episodes after duplicates | 323,737 |
| Television series discovered / with 3+ episodes | 14,444 / 9,194 |
| Animated series / anime series / documentary series | 3,573 / 1,614 / 583 |
| Cartoons (animated programmes under 15 minutes) | 31,558 |
| Documentary programmes | 41,919 |
| Children's and family programmes | 73,484 |
| Educational programmes (by title) | 2,306 |
| Music programmes | 15,979 |

### By decade (programmes, by the year the upload states)

| Decade | Catalogue | Eligible |
|---|---:|---:|
| 1880s | 5 | 0 |
| 1890s | 103 | 32 |
| 1900s | 4,784 | 876 |
| 1910s | 1,937 | 1,723 |
| 1920s | 3,252 | 2,770 |
| 1930s | 7,283 | 1,731 |
| 1940s | 6,702 | 2,448 |
| 1950s | 11,655 | 1,249 |
| 1960s | 17,651 | 741 |
| 1970s | 23,046 | 393 |
| 1980s | 56,053 | 247 |
| 1990s | 72,707 | 636 |
| 2000s | 88,550 | 1,094 |
| 2010s | 52,232 | 44 |
| 2020s | 28,841 | 2 |
| unknown | 684,798 | 5,166 |

### By language (programmes, first language the item states; top 25)

unk 666,540 · eng 371,303 · spa 5,438 · jpn 5,371 · ger 2,990 · tur 910 · jap 909 · ita 686 · ame 655 · kor 576 · fre 548 · por 544 · hin 349 · rus 345 · vie 315 · en 313 · pt 294 · chi 239 · hmn 139 · swe 117 · pol 107 · ara 79 · bri 79 · tag 79 · ben 74

### By genre heading (programmes)

completeseries 834,230 · animation 405,642 · anime 310,995 · television 70,888 · comedy 63,099 · family 58,280 · classictv 52,321 · gameshows 45,862 · homevideo 43,873 · documentary 41,919 · drama 32,819 · scifi 30,682 · horror 28,662 · vault 25,550 · crime 19,602 · tv90s 17,886 · adventure 16,549 · action 16,162 · musical 15,979 · satmorning 15,789 · mystery 13,900 · tv80s 12,979 · history 12,220 · fantasy 11,735 · british 11,017 · religious 10,790 · western 10,413 · japanese 9,454 · war 8,860 · thriller 7,736 · romance 7,423 · silent 4,322 · serial 4,298 · spanish 4,151 · hindi 4,091 · short 3,460 · argentine 3,431 · experimental 3,354 · noir 2,990 · eastchina 2,816 · french 2,728 · silentcomedy 2,678 · german 2,442 · colorized 2,175 · propaganda 2,010 · povertyrow 1,548 · italian 1,463 · restored 1,423 · sports 1,410 · soviet 1,308 · turkish 1,258 · brazil 932 · precode 862 · exploitation 843 · greek 783 · eastereuro 605 · pioneers 531 · nordic 343 · dutch 228 · mexican 220

## Authorization of every programme

Every programme was evaluated, including those later set aside for technical reasons (see [AUTHORIZATION.md](AUTHORIZATION.md)).
Three classes, never interchangeable:

| Class | Programmes | Share |
|---|---:|---:|
| unresolved | 1,049,663 | 99.1% |
| established | 7,349 | 0.69% |
| restricted | 2,587 | 0.24% |

What the unresolved and restricted programmes lack, or what restricts them:

| Basis | Programmes |
|---|---:|
| no date establishes public-domain status, and no authorization is on record | 664,115 |
| in copyright; no authorization on record | 286,239 |
| a licence declared by the uploader, not documented as the rights holder's | 98,024 |
| a derivative (colorized) print with its own copyright | 2,585 |
| a multi-programme upload that does not date its programmes | 1,007 |
| a government body credited alongside others | 216 |
| its years contradict its public-domain listing | 24 |
| awaiting review | 21 |
| a modern release of older material | 11 |
| no authorization on record | 6 |
| blocked by editorial review | 2 |

The underlying statuses, as `tools/tv/rights.py` records them (requires-review and insufficient-evidence are both *unresolved*):

| Status | Programmes | Share |
|---|---:|---:|
| insufficient-evidence | 951,391 | 89.8% |
| requires-review | 98,272 | 9.3% |
| eligible | 7,349 | 0.69% |
| restricted | 2,587 | 0.24% |

Programmes eligible by pathway (before collapsing other uploads of the same work):
**public-domain-age** 6,408 · **public-domain-listed** 571 · **us-government-work** 77 · **public-domain-verified** 41 · **open-licence-verified** 1.

Why programmes *require review*: a licence is declared by the uploader (77,966); credits a government body alongside others; needs review (110); review (18); a 2008 release of older films (8); a 2014 release of older films (2).

Why there is *insufficient evidence* (the public-domain rule's finding, when no other pathway applies):
undated (525,826); published after 1930 (213,715); names a year after 1930 (775); a multi-programme item without its own year (583); names a later year than its listing (21); implausible year (6). "Undated" means neither the title
nor the files state a year. For most television this hardly matters, because a 1990s series is not public domain whatever its date.

## Where every programme went

Each programme has exactly one primary outcome: eligible, or the first reason it is not, in this order. Technical problems come
first, then structure (duplicates, extras), then rights. Overlapping reasons are not double-counted: a duplicate episode that also
lacks evidence is counted once, as a duplicate. Its rights status still appears in the table above.

| Primary outcome | Programmes | Share |
|---|---:|---:|
| **Eligible for broadcast** | **19,152** | 1.8% |
| insufficient authorization evidence | 740,926 | 69.9% |
| compilation or off-air recording (not one programme) | 104,144 | 9.8% |
| requires review | 78,104 | 7.4% |
| duplicate episode (another copy is kept) | 71,590 | 6.8% |
| disc image (menus and extras, not a programme) | 22,741 | 2.1% |
| missing essential duration | 18,174 | 1.7% |
| extra, trailer, promo or clip | 14,455 | 1.4% |
| duplicate work (another upload is kept) | 3,214 | 0.30% |
| restricted | 2,357 | 0.22% |
| unreliable shape (alternate prints or parts) | 155 | 0.01% |
| editorial hold | 10 | 0.00% |
| **Total** | **1,075,022** | |

- Technical and structural exclusions: 234,473 (22.1%).
- Rights and editorial exclusions: 821,397 (77.5%).

**The largest limit is authorization, not engineering.** Almost all of the catalogue is film and television that is still in
copyright and was uploaded by members of the public. Picture Show has no evidence that the rights holders permit it, so those
programmes are identified, counted and kept off the air. The technical exclusions are mostly not programmes at all: compilations,
off-air recordings, disc menus, extras and duplicate copies.

## Candidate channels (channel generation)

Generated from every catalogue programme, before and apart from authorization (`tools/tv/candidates.py`):

| | Candidates | On the air |
|---|---:|---:|
| Series (three or more unique episodes) | 9,194 | 15 |
| Genre, decade and media-type mixes (eight or more programmes) | 916 | 245 |

Every candidate is in the channel directory (`tv-directory.json`), with its authorization, playability and schedulable counts.

## Authorized source integrations

Programmes from publishers whose own statement establishes their rights (`tools/tv/sources.json`). They feed the television network
only; the On Demand catalogue is unchanged.

| Source | Items fetched | Established | Unresolved | Restricted | Scheduled programmes |
|---|---:|---:|---:|---:|---:|
| blender-open-movies | 9 | 9 | 0 | 0 | 9 |
| fedflix | 13,556 | 13,556 | 0 | 0 | 13,507 |
| prelinger | 10,577 | 1,914 | 8,663 | 0 | 1,907 |

## From eligible to scheduled

| | |
|---|---:|
| Eligible programmes | 19,152 |
| Programmes the TV build schedules from (after its own trailer/extra and duplicate-short checks) | 18,653 |
| Unique programmes actually scheduled on at least one channel | 16,661 |
| Channel memberships (a programme on five channels counts five times) | 145,062 |
| Unique scheduled programming hours | 6476 |
| Enabled channels | 348 |
| Dedicated television series channels | 15 |
| Disabled candidate channels | 712 |

Channels by category: cinema 29 · retro 18 · anim 7 · family 3 · eras 12 · doc 5 · arts 3 · special 8 · tv 3 · series 15 · mixes 245.
