# Version 3: five layers, and what each one decides

> **Version 4 (December 2026): the On Demand catalogue is the source of truth for the TV Guide.**
> Authorization is no longer a requirement for channel generation, scheduling or playback. Every
> technically playable programme in the catalogue is scheduled, every series with three or more playable
> episodes has a channel, and every mixed-media candidate with three or more playable programmes is on the
> air. The classes below are still computed and recorded (the catalogue audit, `series-audit.tsv` and the
> channel directory report them) as information only. Programmes stream from the same Internet Archive
> items, with the same player, as On Demand; nothing is downloaded or rehosted, and an item the Archive
> restricts or withdraws simply fails over to the channel's standby card. The only programmes kept off the
> air on purpose are the ten editorial holds in `tools/tv/review.json`. See [TV.md](TV.md).

Picture Show Television answers five questions about every programme, in five separate layers. No layer answers another's
question: being in the catalogue does not make a programme broadcastable, a file that plays is not therefore authorized, and a
programme without authorization still gets a candidate channel, a place in the directory and its availability.

```
 1 Discovery         every catalogue programme: what it is (film, episode, special, extra…), its series, season and episode
   tools/tv/discover.py                                                        → never asks about rights
 2 Channel generation  a candidate for every series of 3+ episodes and every genre, decade and media type
   tools/tv/candidates.py                                                      → never asks about rights
 3 Authorization     established / unresolved / restricted, for public broadcast (or for the household, at home)
   tools/tv/rights.py, rights-evidence.json, sources.json
 4 Playback compatibility  does a browser play it: a file (MP4, WebM), a limited format, an authorized embed, or nothing
   tools/tv/rights.py compatibility(), tools/home/probe.mjs
 5 Scheduling        a deterministic schedule for each active channel: candidates whose established, playable programmes meet
   tools/tv/build-tv.mjs, src/js/tv/engine.js     their threshold
```

A candidate becomes an active channel when layers 3 and 4 together leave it enough programmes (the thresholds in
`tools/tv/channels.mjs`: three for a series). Every other candidate stays in the channel directory as *discovered, not
broadcasting*, with each layer's counts and the reason.

## Authorization: three classes

| Class | Meaning | What happens |
|---|---|---|
| **established** | Positive evidence that public streaming is permitted, through one of the pathways below, with its source. | May be scheduled, if it also plays. |
| **unresolved** | Rights information is missing, incomplete or awaiting review. Nothing shows permission and nothing forbids it. *Under review* marks a lead a person should check (an uploader's licence, a mixed government credit, a modern release of old films). | Not scheduled. Listed with what is missing. Resolves automatically when a pathway is recorded. |
| **restricted** | A confirmed reason not to broadcast: a restriction recorded in the evidence manifest, an editorial review block, a derivative print (colorized) with its own copyright. | Never scheduled; a restriction beats every grant. |

The classes are never merged. A 1993 series still in copyright with no licence on record is **unresolved** (basis
*in copyright; no authorization on record*), not restricted: it has not been forbidden, it has not been authorized. Each
non-established programme carries a basis code (`tools/tv/rights.py` `BASIS_LABEL`), which the directory and the catalogue
audit show.

## Authorization pathways

Manual permission documents are one pathway among several. The rest are evaluated automatically from evidence that can be checked.

| Pathway | How it is established |
|---|---|
| `public-domain-age` | Automatic: published 95+ years ago (the cutoff moves every 1 January). |
| `public-domain-listed` | Automatic: on Wikipedia's sourced US public-domain film lists, on title and year. |
| `us-government-work` | Automatic when every credited creator is a federal body (17 U.S.C. 105), or through a source whose collection is US government film (FedFlix). |
| `public-domain-verified` | A grant citing a source for a work or series. |
| `open-licence-verified` | An open licence the **rights holder** applied: a grant, or an embed source whose videos record their licence and the page that states it. |
| `official-collection` | An **authorized source integration**: a collection whose publisher states the rights position of what it publishes (the Prelinger Archives). |
| `rights-holder-authorization` | A grant: the rights holder authorized this distribution. |
| `explicit-permission` | A grant: written permission, cited by reference. |
| `personal-library` | **Household context only** (Home television): files the household owns, played on its own computer or network. Never part of the public network. |

What is never authorization, in any context: an upload by a member of the public; the licence field an uploader chose (that is
*unresolved, under review*); the fact that a file plays.

## Authorized source integrations

`tools/tv/sources.json` lists publishers whose own published statement establishes the rights of what they publish. Each source
names its pathway, its evidence and source URL, and a `rule` each item must also satisfy. `node tools/tv/sources.mjs` fetches them
into `data/tv-sources.jsonl`; `eligible.py` evaluates every item with `rights.evaluate_source()`, after the same guards as the
catalogue (recorded restrictions, review blocks, derivative prints).

| Source | Kind | Pathway | Item rule | Evidence |
|---|---|---|---|---|
| Prelinger Archives | Internet Archive collection | official-collection | the item's own page shows a Creative Commons licence or public-domain mark | [Archive help: Prelinger Archive](https://help.archive.org/help/prelinger-archive/): every title was checked for copyright status; titles copyrighted or in question were not made available |
| FedFlix (Public.Resource.Org) | Internet Archive collection | us-government-work | no copyright notice of its own on the item | [FedFlix](https://archive.org/details/FedFlix): "This collection is public domain"; US government films from NTIS and the National Archives |
| Blender Studio open movies | YouTube embeds (the studio's own channels) | open-licence-verified | the licence recorded per video, with the page that states it; oEmbed confirms the author is Blender's channel and the title names the film | each film's licence page or Wikipedia article |

These programmes feed the television network only; the On Demand catalogue is not changed by them.

Adding a source is an edit to `sources.json` (validated by `rights.validate_sources()`), then
`node tools/tv/sources.mjs --only=<id> && python3 tools/tv/eligible.py && node tools/tv/build-tv.mjs && node build.mjs`.

## Third-party embedded players

A programme whose file is `yt:<video id>` plays in YouTube's IFrame player instead of the page's `<video>` element. The page wraps
the embed in a shim with the `<video>` element's interface (`src/js/35-tv.js`, `EMBED`), so the same code tunes it at the live
offset, corrects drift, pauses and rejoins, falls back and stands by. An embed is used only where:

- its publisher is the rights holder (verified through oEmbed at fetch time: the author must be one of the source's channels, and the
  title must name the work);
- the licence is recorded with a source, so authorization is established independently of the player;
- embedding is enabled (oEmbed answers only for embeddable videos).

The player is loaded from YouTube only when an embedded programme is tuned. It uses `youtube-nocookie.com`, YouTube's own controls
are off, its branding is left visible, and the programme's source link goes to the rights holder's video page.

## The household context

Home television (`tools/home/`, [HOME.md](HOME.md)) applies the same discovery, generation, compatibility and scheduling to a
library on the household's own computer. Its authorization context is different: every file is authorized for household viewing by
the `personal-library` pathway, with no broadcast-permission paperwork, because nothing is published. The home build is written
outside this repository, is never deployed, and its server listens on the local machine unless told to serve the home network.

## Adding authorization

| You have | Record it in | Effect |
|---|---|---|
| A rights holder's licence, permission or statement about specific works | a grant in `tools/tv/rights-evidence.json` ([ELIGIBILITY.md](ELIGIBILITY.md#adding-evidence)) | those works become established |
| A publisher whose collection or channel is authorized as a whole | a source in `tools/tv/sources.json` | its items become established, item by item |
| A confirmed reason something must not air | a restriction in `rights-evidence.json` | restricted, whatever else applies |

Then rebuild. A series or mix whose established, playable programmes reach its threshold goes on the air with a stable number from
the registry; nothing else changes.

This is a reasonable-evidence process, not legal advice. Rights differ by country, and each title's source page is the authority.
