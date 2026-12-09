# Eligibility: what Picture Show Television may broadcast

> **Version 4 (December 2026): the On Demand catalogue is the source of truth for the TV Guide.**
> Authorization is no longer a requirement for channel generation, scheduling or playback. Every
> technically playable programme in the catalogue is scheduled, every series with three or more playable
> episodes has a channel, and every mixed-media candidate with three or more playable programmes is on the
> air. The classes below are still computed and recorded (the catalogue audit, `series-audit.tsv` and the
> channel directory report them) as information only. Programmes stream from the same Internet Archive
> items, with the same player, as On Demand; nothing is downloaded or rehosted, and an item the Archive
> restricts or withdraws simply fails over to the channel's standby card. The only programmes kept off the
> air on purpose are the ten editorial holds in `tools/tv/review.json`. See [TV.md](TV.md).

> Version 3 makes authorization one of five separate layers and groups these statuses into three
> classes: **established** (`eligible`), **unresolved** (`requires-review`, `insufficient-evidence`)
> and **restricted**. It adds authorized source integrations and rights holders' embedded players as
> pathways, and a household context for personal libraries. See [AUTHORIZATION.md](AUTHORIZATION.md).
> This page remains the reference for the public-domain rule, the safeguards and grants.

On Demand is a library: a visitor picks a film and the page plays it from the Internet
Archive. The TV Guide is different. Picture Show chooses the programme and plays it to
whoever tunes in. So a programme goes on a channel only when there is **evidence** that
streaming it is permitted. The fact that a programme can be found or played is not
evidence.

Discovery and eligibility are separate steps:

- **Discovery** (`tools/tv/discover.py`) reads every programme in the catalogue: films,
  shorts, series episodes, serial chapters, parts and specials. It identifies what each
  one is and records series, seasons, episode numbers, duplicates and extras. It never
  decides whether a programme may air.
- **Eligibility** (`tools/tv/eligible.py`, with the rules in `tools/tv/rights.py`) gives
  every discovered programme one rights status and, if it is eligible, the pathway and
  source that make it so.

When a series has no permission on record, it is still discovered, counted and listed in
the guide's series directory with its reason. If evidence is added later, the next build
gives that series a channel automatically. Nothing else has to change.

## Rights statuses

Every programme gets exactly one status:

| Status | Meaning |
|---|---|
| `eligible` | At least one pathway below applies, with its evidence. The programme may be scheduled. |
| `requires-review` | Something points toward permission but is not enough on its own. Examples: an uploader-declared licence, a government body credited alongside others, or a modern release of old material. A person has to look. |
| `insufficient-evidence` | No pathway applies. This is the status of most of the catalogue: film and television still in copyright, uploaded by members of the public. |
| `restricted` | Known not to be broadcastable, or kept off the air on purpose. Examples: a colorized print (a new, later work), an entry in `review.json`, or a restriction in the evidence manifest. Restrictions always win over grants. (A year that contradicts a public-domain listing is *unresolved*, not restricted, from version 3: it is a question about identity, not a confirmed restriction.) |

## Pathways to eligibility

| Pathway | How it applies |
|---|---|
| `public-domain-age` | Automatic. The title or file states a year 95 or more years ago (today, 1930 or earlier), so the work is out of US copyright. The cutoff moves every 1 January. |
| `public-domain-listed` | Automatic. The work is on Wikipedia's sourced lists of US public-domain films and animated films (`tools/tv/pd_list.json`), matched on **title and year**. This applies to whole items and to single programmes inside multi-programme items. |
| `us-government-work` | Automatic when every credited creator is a US federal agency (17 U.S.C. 105). Otherwise it needs a grant with a source. |
| `public-domain-verified` | A grant: a cited source establishes public-domain status for a specific work or series. |
| `open-licence-verified` | A grant: the **rights holder** is documented as having applied an open licence. |
| `rights-holder-authorization` | A grant: the rights holder has authorized this distribution. |
| `official-collection` | A grant: the item belongs to a collection published by the rights holder or by an institution with the right to distribute it. |
| `explicit-permission` | A grant: written permission given to Picture Show, cited by reference. |

### What is never evidence

- **An Internet Archive upload.** Anyone can upload anything, and an upload does not
  establish streaming permission.
- **The Archive's licence field.** The uploader chooses it. A Creative Commons or
  public-domain mark set by an uploader makes the programme `requires-review`, never
  `eligible`.
- **Playability.** A file that streams is not therefore permitted.
- **A modern date on its own.** A recent date does not rule a programme out. A 2010 Blender
  film or a NASA video can be eligible through a grant or the government-work pathway.

### Guards against false positives

- **The year must be believable.** A title that names a year after the cutoff, or after
  the year it is listed under, is not judged on its earlier year. Implausible years are
  rejected.
- **Colorized prints, AI "enhancements", deepfakes, re-scores, new narration and
  machine translations are new works.** Their item or programme years are not accepted as
  evidence for the derivative (the `DERIV` rule in `eligible.py`).
- **A modern release of old material** (an item dated 1960 or later whose programmes are
  judged only by their own years) becomes `requires-review`. For example, a modern DVD release of
  Harry Houdini's silent films is not cleared just because the films inside are old.
- **A documentary's dates are usually its subject's.** In a documentary or history item
  that is not itself dated early, a programme's year counts only if it is set apart as a
  date: "(1925)" or "1922. Nanook of the North". "The Crash of 1929", "Influenza 1918" and
  "Europe 1900 to 1914" are subjects, so they do not count.
- **A multi-programme item** must state the year of each programme, or carry a series
  grant. Otherwise a 1925 film can lend its date to a 1950s film on the same upload.
- **A grant's `exclude` pattern** keeps a series grant from covering modern material that
  shares its name. The Private Snafu grant covers the wartime shorts and excludes the
  2010s Blu-ray's making-of, commentary, storyboards and alternate soundtracks.
- **Mixed government credits** (an agency together with a private studio) are
  `requires-review`.
- **Duplicates prefer an eligible copy.** When the copy discovery would keep for an episode
  or short is ineligible but another upload of the same work is eligible, eligibility
  swaps them, so the network plays the copy it has evidence for. The run log counts these
  swaps.

## The evidence manifest

`tools/tv/rights-evidence.json` is versioned (`version`, plus a `history` entry for each
change). It holds:

- `pathways`: the vocabulary above.
- `grants`: permissions, each with `scope` (`item`, `series`, `collection`, `creator` or
  `title`), `match` (a pattern on that scope), `pathway`, `evidence` (what the source
  says), `source` (a URL anyone can check, or `permission:<reference>`) and `recorded`
  (the date). Optionally a grant has `exclude` and `exclude_why`.
- `review`: matches that must be `requires-review`, each with a reason and source.
- `restrictions`: matches that must never air, each with a reason. These win over
  everything else.

`eligible.py` validates the manifest before it reads the catalogue, and stops with a list
of problems if anything is wrong. It rejects:

- a grant missing any required field;
- a grant using an automatic-only pathway;
- an unknown scope;
- a blanket match (`.*` and the like);
- evidence too short to check;
- a source that is neither a URL nor a permission reference;
- an `exclude` that is not a valid pattern, or that has no `exclude_why`.

`tools/tv/review.json` is older and still applies. It blocks items or titles with a
reason, and its `no_broadcast` list keeps a few cleared titles, mostly racist caricature
cartoons, out of unattended scheduling. They remain in On Demand, where a viewer chooses
them.

### Current grants (manifest version 2)

| Scope | Covers | Pathway | Source |
|---|---|---|---|
| series | Private Snafu (excluding modern bonus features) | public-domain-verified | Wikipedia, *Private Snafu* |
| series | The Big Picture (US Army) | us-government-work | Wikipedia, *The Big Picture (American TV series)* |
| title | Why We Fight (the seven films) | us-government-work | Wikipedia, *Why We Fight* |
| title | Sintel | open-licence-verified (CC BY) | Wikipedia, *Sintel* |
| series | Pioneer One | open-licence-verified (CC BY-NC-SA) | Wikipedia, *Pioneer One* |

The manifest's one review entry is *Sita Sings the Blues*: the film is CC0, but its 1920s
recordings are licensed separately.

## Adding evidence

To put a series on the air when permission exists:

1. Find a source anyone can check that **documents the rights holder's position**: the
   rights holder's own statement, a licence page, a court or registry record, an
   authoritative reference, or written permission on file. An upload or a licence field
   does not count.
2. Add a grant to `tools/tv/rights-evidence.json`:

   ```json
   { "scope": "series", "match": "adventures of pete (?:and|&) pete",
     "pathway": "rights-holder-authorization",
     "evidence": "What the source says, in enough words to check it.",
     "source": "https://… or permission:<reference to the letter on file>",
     "recorded": "YYYY-MM-DD" }
   ```

   Narrow the grant with `exclude` and `exclude_why` if the series' uploads include modern
   bonus material the permission does not cover.
3. Increase `version` and add a `history` entry describing the change.
4. Run `python3 tools/tv/eligible.py && node tools/tv/build-tv.mjs && node build.mjs`.

The series channel is created, numbered from the registry and scheduled with no engine
change. The new edition takes over at the next broadcast day, or at `--activate`.

Removing permission works the same way in reverse: delete the grant, or add a restriction.
The channel stays registered with its number and comes off the guide with its reason.

## Primary outcomes

The audits give every catalogue programme **exactly one** primary outcome, so the totals
add up to the catalogue. The outcome is either eligible or the first reason it is not, in
this order:

1. Technical: a disc image, or a missing essential duration.
2. Structural: a compilation or off-air recording, an extra, trailer or promo, a duplicate
   episode, a duplicate work, or an unreliable shape.
3. Rights: restricted, requires review, insufficient evidence.
4. Editorial hold.

A duplicate episode that also lacks evidence is counted once, as a duplicate. Its rights
status still appears in the status table. The counts are in
[CATALOGUE-AUDIT.md](CATALOGUE-AUDIT.md), every discovered series is in
[SERIES-DISCOVERY.md](SERIES-DISCOVERY.md) and `docs/series-audit.tsv`, and every channel
is in [CHANNEL-AUDIT.md](CHANNEL-AUDIT.md).

## Holds that are not about rights

Some eligible material is kept off a channel of its own for editorial reasons. Each hold
is listed with its reason in `tools/tv/series-aliases.json` (`hold`) or in the channel
audit:

- A "series" that is really a mixed collection: a joke title over assorted cartoons, a
  filmography, a "World War II" or holiday bundle.
- AI-generated material.
- A channel whose episodes are mostly already on a larger channel for the same series.

The programmes themselves can still air on the mixed channels.

## Limits

This is a reasonable-evidence process, not legal advice. Rights differ by country, and
each title's Archive page is the authority on what was uploaded. Video is never rehosted
or proxied. Picture Show links to and plays the Archive's own files.
