# The Adventures of Pete & Pete: authorization and sources

> **Version 4 (December 2026): on the air.** The TV Guide now schedules the whole On Demand catalogue,
> and authorization metadata no longer gates channels. *The Adventures of Pete & Pete* has its own channel,
> playing its 39 episodes in order around the clock from the same Archive uploads On Demand plays. The
> investigation below is kept as the record of version 3's authorization findings; it no longer decides
> anything. The channel number is in [SERIES-DISCOVERY.md](SERIES-DISCOVERY.md).

An investigation of every way *The Adventures of Pete & Pete* could reach a Picture Show channel, carried out on 9 December 2026.
Availability changes, so recheck the sources below before relying on them.

## Summary

- **In the catalogue:** yes. Discovery finds one canonical series, 39 unique episodes from three uploads, every one playable in a
  browser. The candidate channel exists and is in the channel directory.
- **Public broadcast:** not possible today. The authorization class is **unresolved**, not restricted: the series is in copyright,
  and no authorization pathway applies.
- **Legitimate ways to watch it now:** out-of-print DVDs of seasons 1 and 2; the 14-minute shorts compilation sold digitally;
  clips on Nickelodeon's own YouTube channel. Full episodes are not streaming legally anywhere that could be found.
- **What would put it on the air:** a licence from Paramount, or Paramount publishing full episodes through a channel whose
  embedded player Picture Show can use. Either is recorded in one file and needs no code change.
- **At home:** a household can make it a channel from copies it owns with Home television ([HOME.md](HOME.md)).

## Who holds the rights

The series was made for Nickelodeon (shorts from 1989, half-hour episodes 1993–1996). Nickelodeon belongs to Paramount, which
released the DVDs through Paramount Home Entertainment. The series' music (Polaris, and songs licensed from other artists) is
a separate layer of rights that a broadcast licence would also need to cover; the creators have said on the DVD commentaries that
some songs were too expensive to license at all.

## Every authorization pathway, checked

| Pathway | Applies? | Finding |
|---|---|---|
| Public domain by age | No | Published 1989–1996. US copyright runs 95 years from publication for works made for hire. |
| Sourced public-domain lists | No | Not on Wikipedia's lists of US public-domain films or animated films. |
| US government work | No | A commercial production. |
| Open licence from the rights holder | No | No Creative Commons or other open licence has been published by Paramount or Nickelodeon. |
| Official collection or authorized source | No | No rights-holder collection carries the episodes. The three Internet Archive uploads were made by members of the public; an upload is not authorization, and the uploads carry no rights statement from Paramount. |
| Rights holder's own embedded player | Not for episodes | NickRewind, Nickelodeon's YouTube channel, has carried *Pete & Pete* clips and a "takeover" of highlights, not full episodes. A clip channel could be built from them only if each video were verified as the rights holder's own upload (as `tools/tv/sources.json` does for Blender Studio), and clips are not the series. |
| Explicit permission or licence | Not on record | Would require a licence from Paramount (and coverage of the music). |

Nothing found **restricts** the series: no takedown, no claim against this site, no derivative print. That is why its class is
*unresolved* and its basis is *in copyright; no authorization on record*.

## Legitimate sources found

| Source | What it offers | Checked |
|---|---|---|
| DVD, Paramount Home Entertainment (2005) | Seasons 1 and 2. Season 3 was announced for 2006 and indefinitely postponed. Out of print; sold second-hand. | Wikipedia, 2026-12-09 |
| *The (Short) Adventures of Pete & Pete* | The original 1989–1990 shorts as a 14-minute compilation, sold digitally (Apple TV, Prime Video, Vudu). Not the half-hour series. | Apple TV listing; ComicBook.com, April 2025 |
| JustWatch (US) | Lists one paid offer, "buy on Amazon Video, 1 season, from $1.99", which matches the shorts compilation. No subscription or free streaming. | 2026-12-06 crawl, read 2026-12-09 |
| Reelgood | Lists Prime Video rent or buy, and Google Play buy, without saying which title. | 2026-12-09 |
| Paramount+ | Not available. ComicBook.com (April 2025) and ScreenRant report it absent; nothing newer says otherwise. | 2026-12-09 |
| NickRewind (YouTube) | Clips and highlights. No full episodes were found. | 2026-12-09 |

These links are in the series' row of the channel directory (`tools/tv/availability.json`).

## What would change the outcome

1. **A licence from Paramount** covering online streaming of the episodes and their music. Record it as a grant in
   `tools/tv/rights-evidence.json`:

   ```json
   { "scope": "series", "match": "adventures of pete and pete", "pathway": "rights-holder-authorization",
     "evidence": "What the licence permits, in enough words to check it.",
     "source": "permission:<reference to the licence on file>", "recorded": "YYYY-MM-DD" }
   ```

   Then `python3 tools/tv/eligible.py && node tools/tv/build-tv.mjs && node build.mjs`. The channel is generated, numbered and
   scheduled from the 39 episodes already identified.
2. **Paramount publishing full episodes** on a channel of its own with embedding enabled. Add the channel and each verified
   video to `tools/tv/sources.json` as an `embed` source (the Blender entry is the pattern), fetch with
   `node tools/tv/sources.mjs`, and rebuild. Each video is checked through YouTube's oEmbed endpoint: its author must be the
   rights holder's channel.
3. **At home, today:** Home television schedules a household's own copies as a private channel. DVDs are encrypted with CSS,
   and in the United States the DMCA's anti-circumvention rule (17 U.S.C. 1201) applies to copying them even for personal use, so
   use files you can lawfully hold unencrypted, and follow the law where you live.

## Sources

- [The Adventures of Pete & Pete, Wikipedia](https://en.wikipedia.org/wiki/The_Adventures_of_Pete_%26_Pete) (home media, broadcast history)
- [JustWatch: The Adventures of Pete & Pete](https://www.justwatch.com/us/tv-show/the-adventures-of-pete-and-pete)
- [Reelgood: The Adventures of Pete & Pete](https://reelgood.com/us/show/the-adventures-of-pete-pete-1993)
- [ComicBook.com, "This Classic Nickelodeon Show Is Almost Impossible to Watch" (April 2025)](https://comicbook.com/tv-shows/news/adventures-of-pete-and-pete-nickelodeon-streaming-where/)
- [ScreenRant, on the unreleased third season](https://screenrant.com/nickelodeon-missing-90s-show-adventures-of-pete-and-pete-final-season/)
- [The (Short) Adventures of Pete & Pete, Apple TV](https://tv.apple.com/us/show/the-short-adventures-of-pete--pete/umc.cmc.1n0ux5q8uyxsb8o4gekwimvx2)

This is a reasonable-evidence review, not legal advice.
