# Catalogue audit

How the whole Picture Show catalogue was processed for television, measured by `python3 tools/tv/eligible.py` and
`node tools/tv/build-tv.mjs`. Catalogue of 2026-11-03, public-domain cutoff 1930, rights-evidence manifest
version 2, schedule version 2.2, edition `e14r8gkt`. Every number below is counted from the data.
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
| 1900s | 4,784 | 853 |
| 1910s | 1,937 | 1,446 |
| 1920s | 3,252 | 2,061 |
| 1930s | 7,283 | 874 |
| 1940s | 6,702 | 204 |
| 1950s | 11,655 | 58 |
| 1960s | 17,651 | 34 |
| 1970s | 23,046 | 10 |
| 1980s | 56,053 | 0 |
| 1990s | 72,707 | 0 |
| 2000s | 88,550 | 0 |
| 2010s | 52,232 | 0 |
| 2020s | 28,841 | 0 |
| unknown | 684,798 | 1,028 |

### By language (programmes, first language the item states; top 25)

unk 666,540 · eng 371,303 · spa 5,438 · jpn 5,371 · ger 2,990 · tur 910 · jap 909 · ita 686 · ame 655 · kor 576 · fre 548 · por 544 · hin 349 · rus 345 · vie 315 · en 313 · pt 294 · chi 239 · hmn 139 · swe 117 · pol 107 · ara 79 · bri 79 · tag 79 · ben 74

### By genre heading (programmes)

completeseries 834,230 · animation 405,642 · anime 310,995 · television 70,888 · comedy 63,099 · family 58,280 · classictv 52,321 · gameshows 45,862 · homevideo 43,873 · documentary 41,919 · drama 32,819 · scifi 30,682 · horror 28,662 · vault 25,550 · crime 19,602 · tv90s 17,886 · adventure 16,549 · action 16,162 · musical 15,979 · satmorning 15,789 · mystery 13,900 · tv80s 12,979 · history 12,220 · fantasy 11,735 · british 11,017 · religious 10,790 · western 10,413 · japanese 9,454 · war 8,860 · thriller 7,736 · romance 7,423 · silent 4,322 · serial 4,298 · spanish 4,151 · hindi 4,091 · short 3,460 · argentine 3,431 · experimental 3,354 · noir 2,990 · eastchina 2,816 · french 2,728 · silentcomedy 2,678 · german 2,442 · colorized 2,175 · propaganda 2,010 · povertyrow 1,548 · italian 1,463 · restored 1,423 · sports 1,410 · soviet 1,308 · turkish 1,258 · brazil 932 · precode 862 · exploitation 843 · greek 783 · eastereuro 605 · pioneers 531 · nordic 343 · dutch 228 · mexican 220

## Rights status of every programme

Every programme was evaluated, including those later set aside for technical reasons (see [ELIGIBILITY.md](ELIGIBILITY.md)).

| Status | Programmes | Share |
|---|---:|---:|
| insufficient-evidence | 951,363 | 89.8% |
| requires-review | 98,270 | 9.3% |
| eligible | 7,353 | 0.69% |
| restricted | 2,613 | 0.25% |

Programmes eligible by pathway (before collapsing other uploads of the same work):
**public-domain-age** 6,412 · **public-domain-listed** 571 · **us-government-work** 77 · **public-domain-verified** 41 · **open-licence-verified** 1.

Why programmes *require review*: a licence is declared by the uploader (77,964); credits a government body alongside others; needs review (110); review (18); a 2008 release of older films (8); a 2014 release of older films (2).

Why there is *insufficient evidence* (the public-domain rule's finding, when no other pathway applies):
undated (525,822); published after 1930 (213,715); names a year after 1930 (775); a multi-programme item without its own year (583); implausible year (6). "Undated" means neither the title
nor the files state a year. For most television this hardly matters, because a 1990s series is not public domain whatever its date.

## Where every programme went

Each programme has exactly one primary outcome: eligible, or the first reason it is not, in this order. Technical problems come
first, then structure (duplicates, extras), then rights. Overlapping reasons are not double-counted: a duplicate episode that also
lacks evidence is counted once, as a duplicate. Its rights status still appears in the table above.

| Primary outcome | Programmes | Share |
|---|---:|---:|
| **Eligible for broadcast** | **6,600** | 0.62% |
| insufficient authorization evidence | 740,901 | 69.9% |
| compilation or off-air recording (not one programme) | 104,144 | 9.8% |
| requires review | 78,102 | 7.4% |
| duplicate episode (another copy is kept) | 71,590 | 6.8% |
| disc image (menus and extras, not a programme) | 22,741 | 2.1% |
| missing essential duration | 18,174 | 1.7% |
| extra, trailer, promo or clip | 14,455 | 1.4% |
| restricted | 2,380 | 0.22% |
| duplicate work (another upload is kept) | 347 | 0.03% |
| unreliable shape (alternate prints or parts) | 155 | 0.01% |
| editorial hold | 10 | 0.00% |
| **Total** | **1,059,599** | |

- Technical and structural exclusions: 231,606 (21.9%).
- Rights and editorial exclusions: 821,393 (77.5%).

**The largest limit is authorization, not engineering.** Almost all of the catalogue is film and television that is still in
copyright and was uploaded by members of the public. Picture Show has no evidence that the rights holders permit it, so those
programmes are identified, counted and kept off the air. The technical exclusions are mostly not programmes at all: compilations,
off-air recordings, disc menus, extras and duplicate copies.

## From eligible to scheduled

| | |
|---|---:|
| Eligible programmes | 6,600 |
| Programmes the TV build schedules from (after its own trailer/extra and duplicate-short checks) | 6,227 |
| Unique programmes actually scheduled on at least one channel | 5,608 |
| Channel memberships (a programme on five channels counts five times) | 33,294 |
| Unique scheduled programming hours | 3393 |
| Enabled channels | 102 |
| Dedicated television series channels | 15 |
| Disabled candidate channels | 42 |

Channels by category: cinema 29 · retro 18 · anim 7 · family 3 · eras 12 · doc 6 · arts 3 · special 6 · tv 3 · series 15.
