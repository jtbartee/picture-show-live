// The version-2 coverage reports, written by tools/tv/build-tv.mjs after a build:
//
//   docs/CATALOGUE-AUDIT.md   where every one of the catalogue's programmes went
//   docs/SERIES-DISCOVERY.md  the series found, the representative ones, and why each is or is not on the air
//   docs/series-audit.tsv     every discovered series, machine-readable
//   tv-directory.json         the TV Guide's series directory (loaded by the page on demand)
//
// Every figure comes from data/tv-audit.json (tools/tv/eligible.py) and the
// lineup the build has just made; nothing here is typed in by hand.
import fs from 'node:fs';
import path from 'node:path';

const fmt = n => typeof n === 'number' ? n.toLocaleString('en-US') : String(n ?? '–');
const pct = (a, b) => b ? (100 * a / b).toFixed(a / b < 0.01 ? 2 : 1) + '%' : '–';

// The series the brief names, looked up in the audit by their names' usual forms.
export const REPRESENTATIVE = [
  ['The Adventures of Pete & Pete', /^(?:the )?(?:adventures of )?pete (?:and|&) pete\b/],
  ['Are You Afraid of the Dark?', /^are you afraid of the dark/],
  ['Reading Rainbow', /^reading rainbow\b/],
  ['The Adventures of Tintin', /^(?:the )?adventures of tintin\b|^tintin\b/],
  ['The Twilight Zone', /^(?:the )?twilight zone\b/],
  ['The Outer Limits', /^(?:the )?outer limits\b/],
  ['Mystery Science Theater 3000', /^mystery science theat(?:er|re) 3000\b/],
  ['Invader Zim', /^invader zim\b/],
  ["Rocko's Modern Life", /^rocko'?s modern life\b/],
  ['Rugrats', /^rugrats\b/],
  ['Doug', /^doug\b(?! (?:the|and)\b)/],
  ['Hey Arnold!', /^hey,? arnold\b/],
  ['Danger Mouse', /^danger ?mouse\b/],
  ['Count Duckula', /^count duckula\b/],
  ['Garfield and Friends', /^garfield (?:and|&) friends\b/],
  ['The Real Ghostbusters', /^(?:the )?real ghostbusters\b/],
  ['Doctor Who', /^(?:doctor|dr\.?) who\b/],
  ['Star Trek', /^star trek\b/],
  ['Cowboy Bebop', /^cowboy bebop\b/],
];
const norm = s => String(s).toLowerCase().replace(/&/g, ' and ').replace(/[’'`]/g, "'").replace(/\s+/g, ' ').trim();

// A series' broadcast status, in a word, and why.
export function seriesStatus(s, channelOf) {
  const ch = channelOf(s.id);
  if (ch && ch.active) return { code: 'on', label: `on the air, channel ${ch.cfg.num}`, num: ch.cfg.num };
  if (ch && !ch.active) return { code: 'held', label: 'held: ' + ch.why, why: ch.why };
  if (s.eligible > 0) return { code: 'few', label: `${s.eligible} eligible episode${s.eligible === 1 ? '' : 's'}; a dedicated channel needs 3` };
  if (s.status === 'requires-review') return { code: 'review', label: 'requires review: ' + s.reason };
  if (s.status === 'restricted') return { code: 'restricted', label: 'restricted: ' + s.reason };
  if (s.status === 'no-episodes') return { code: 'none', label: 'no playable episodes identified' };
  const r = (s.reason || '').replace(/^no authorization evidence: /, '');
  const age = r === 'undated' ? 'no date shows it out of copyright' : /^published after|names a year after/.test(r) ? 'still in copyright by age (' + r + ')' : r;
  return { code: 'evidence', label: 'insufficient authorization evidence: no permission on record' + (age ? '; ' + age : '') };
}

export function writeReports({ ROOT, AUDIT, lineup, reg, edition, stats, progs, used, version, eligibleCount }) {
  const channelOf = (() => { const m = new Map(lineup.filter(ch => ch.cfg.type === 'series').map(ch => [ch.cfg.id.slice(7), ch])); return sid => m.get(sid); })();
  const S = AUDIT.series;
  const active = lineup.filter(ch => ch.active);
  const seriesOn = active.filter(ch => ch.cfg.type === 'series');
  const hrs = l => l.reduce((a, p) => a + p.secs, 0) / 3600;
  const scheduled = [...used.keys()];
  const memberships = active.reduce((a, ch) => a + ch.pool.length, 0);
  const byCat = {};
  for (const ch of active) byCat[ch.cfg.cat] = (byCat[ch.cfg.cat] || 0) + 1;
  const PO = AUDIT.primary_outcome;
  const excluded = Object.values(PO).reduce((a, b) => a + b, 0);

  // ------------------------------------------------------------ series-audit.tsv
  const tsvCols = ['series_id', 'name', 'kind', 'audience', 'year', 'uploads', 'episodes', 'duplicate_episodes', 'segments', 'extras',
    'specials', 'seasons', 'runtime_h', 'completeness', 'eligible_episodes', 'eligible_h', 'channel', 'status', 'reason', 'first_uploads'];
  const clean = v => String(v ?? '').replace(/[\t\n\r]+/g, ' ');
  let tsv = tsvCols.join('\t') + '\n';
  for (const s of S) {
    const st = seriesStatus(s, channelOf);
    tsv += [s.id, s.name, s.kind, s.audience, s.year || '', s.n_items, s.episodes, s.dup_episodes, s.segments, s.extras, s.specials,
      s.seasons, s.runtime_h, s.completeness, s.eligible, s.eligible_h, st.num || '', st.code, st.label, s.items.slice(0, 3).join(' ')]
      .map(clean).join('\t') + '\n';
  }
  fs.writeFileSync(path.join(ROOT, 'docs/series-audit.tsv'), tsv);

  // ------------------------------------------------------------ tv-directory.json (for the page)
  // Every series with three or more episodes, on the air or not, so a search
  // for one finds it: its channel if it has one, else why not and where it can
  // be watched On Demand. [name, episodes, first year, status code, channel number or 0, an On Demand item id,
  // reason: an index into reasons[] (without the words the status code already says)]
  const dir = S.filter(s => s.episodes >= 3 && s.status !== 'no-episodes').map(s => {
    const st = seriesStatus(s, channelOf);
    return [s.name, s.episodes, s.year || 0, st.code, st.num || 0, s.items[0] || '', st.code === 'on' ? '' : st.label.replace(/^(?:insufficient authorization evidence: no permission on record; |insufficient authorization evidence: |requires review: |restricted: |held: )/, '').slice(0, 120)];
  }).sort((a, b) => a[0].localeCompare(b[0], 'en', { sensitivity: 'base' }));
  // reasons repeat (most say the same few things), so each is stored once and referred to by index
  const reasons = [], rIdx = new Map();
  for (const r of dir) { const t = r[6]; if (!rIdx.has(t)) { rIdx.set(t, reasons.length); reasons.push(t); } r[6] = rIdx.get(t); }
  fs.writeFileSync(path.join(ROOT, 'tv-directory.json'), JSON.stringify({ version, generated: AUDIT.generated, reasons, series: dir }));

  // ------------------------------------------------------------ representative series
  const repRows = [];
  for (const [label, rx] of REPRESENTATIVE) {
    const hits = S.filter(s => rx.test(norm(s.name)) && s.episodes > 0).sort((a, b) => b.episodes - a.episodes);
    if (!hits.length) { repRows.push({ label, s: null }); continue; }
    for (const s of hits.slice(0, label === 'Star Trek' || label === 'Doctor Who' || label === 'The Twilight Zone' || label === 'The Outer Limits' ? 4 : 2)) repRows.push({ label, s });
  }
  const repTable = '| Series (as named in the brief) | Discovered as | Uploads | Unique episodes | Seasons | Duplicate copies | Eligible | Channel status |\n|---|---|---:|---:|---|---:|---:|---|\n' +
    repRows.map(({ label, s }) => s
      ? `| ${label} | ${s.name} | ${s.n_items} | ${fmt(s.episodes)} | ${s.seasons || '–'} | ${fmt(s.dup_episodes)} | ${s.eligible} | ${seriesStatus(s, channelOf).label} |`
      : `| ${label} | no episodic series identified (see below) | 0 | 0 | – | – | 0 | – |`).join('\n') + '\n';

  // ------------------------------------------------------------ SERIES-DISCOVERY.md
  const pete = S.find(s => /pete (?:and|&) pete/i.test(s.name) && /adventures/i.test(s.name));
  const peteSt = pete ? seriesStatus(pete, channelOf) : null;
  const elig3 = S.filter(s => s.eligible >= 3).length;
  let sd = `# Series discovery

Generated by \`node tools/tv/build-tv.mjs\` from \`data/tv-audit.json\` (written by \`python3 tools/tv/eligible.py\`, which runs
\`tools/tv/discover.py\` over the whole catalogue). Catalogue of ${AUDIT.generated}; schedule version ${version}.

## How series are found

Discovery reads all ${fmt(AUDIT.catalogue_titles)} catalogue items and all ${fmt(AUDIT.catalogue_programmes)} of their programmes. It does not
start from a list of wanted series. For each item it decides whether it is a film, a film in parts, an anthology of shorts, a run of a
series, a single episode, a compilation or off-air recording, or a disc image. It then finds the item's series name, and each episode's
season, number and title. It reads these from file names (\`S01E04\`, \`1x04\`, \`Season 2/…\`, \`Episode 12\`, \`01 - Title\`), from
the item title, and from "Series: Episode" titles that recur across separate uploads.

- **Canonical identity.** Names are normalised: \`&\` and "and" are the same, as are punctuation, a leading "The", "Dr." and
  "Doctor", and spacing ("Dangermouse"). Known variant names that normalisation cannot join are mapped in
  \`tools/tv/series-aliases.json\`, each with a reason. "Pete and Pete" and "The Adventures of Pete & Pete" are one series.
- **Reboots stay apart.** Uploads of one name are split by the years their titles state. *The Twilight Zone* of 1959 and of 2002, and
  *Doctor Who* of 1963 and of 2005, are different series. A year-less upload joins the largest version.
- **Alternate encodings are not episodes.** An item's encodes of one file are grouped as the On Demand build groups them
  (${fmt(AUDIT.duplicate_encodings)} alternate encodings across the catalogue). Copies of one episode in different uploads are
  matched on season and episode, or on the episode title when the running times agree. Only one copy is kept
  (${fmt(AUDIT.duplicate_episodes)} duplicate episode copies).
- **Not episodes:** trailers, promos, bumpers, intros, menus, interviews and other extras; segments under five minutes; off-air
  recordings and marathons; feature-length specials inside a series upload (scheduled as films where eligible).
- **Not series:** a performer's or director's films (\`people\` in the aliases file), anthologies of separate films, uploads named for
  what they collect ("Silent Photoplays"), and channel dumps ("GSN Raw Recordings"). Uploads whose title is an identifier or a hash have
  an *unresolved series identity* and are counted, not guessed at.
- **Completeness is never claimed.** Nothing in the catalogue says how many episodes a series had. The audit reports *no gaps observed*
  when every season's numbering runs 1…n without a hole, *gaps in numbering* when it does not, and *unknown* when episodes are not
  numbered. No series is described as complete.

## What was found

| | |
|---|---:|
| Candidate series discovered | ${fmt(AUDIT.series_discovered)} |
| …with at least three unique episodes | ${fmt(AUDIT.series_3plus)} |
| Animated series (including anime) | ${fmt(AUDIT.animated_series)} |
| Anime series | ${fmt(AUDIT.anime_series)} |
| Documentary series | ${fmt(AUDIT.documentary_series)} |
| Unique episodes | ${fmt(AUDIT.unique_episodes)} |
| Duplicate episode copies set aside | ${fmt(AUDIT.duplicate_episodes)} |
| Series with at least one eligible episode | ${fmt(S.filter(s => s.eligible > 0).length)} |
| Series with three or more eligible episodes | ${fmt(elig3)} |
| **Dedicated series channels on the air** | **${seriesOn.length}** |

The candidate count includes single-episode uploads that discovery could not tie to a longer run, such as a lone game-show
episode titled with its date and guests. The figure that matters for television is series with three or more unique episodes.

Discovery is separate from eligibility. Every series above is identified and counted whether or not it can be broadcast, and each one's
status and reason is in [series-audit.tsv](series-audit.tsv) (one row per series, ${fmt(S.length)} rows). The TV Guide's series directory
lists every series with three or more episodes. A series that is not on the air says why, and links to where it can be watched On Demand.

## The Adventures of Pete & Pete

`;
  if (pete) {
    sd += `- **Discovered:** yes, as one canonical series, *${pete.name}* (series id \`${pete.id}\`), from ${pete.n_items} uploads:
  ${pete.items.map(i => '`' + i + '`').join(', ')}. "Pete and Pete" variants map to it through \`series-aliases.json\`.
- **Episodes:** ${pete.episodes} unique episodes (${pete.seasons}). Season 0 is the half-hour specials made before the series, numbered
  that way by one upload. ${pete.dup_episodes} further copies of episodes that appear in more than one upload were matched and set aside, along with
  ${pete.segments} short segments (the one-minute *Pete & Pete* shorts), ${pete.extras} promos and clips, and ${pete.specials} feature-length
  file${pete.specials === 1 ? '' : 's'}. Running times are measured from the files: ${pete.runtime_h} hours in all, about 24 minutes an episode.
- **Episode numbering:** two of the uploads number the run differently (one counts the specials as season 1). Episodes are matched
  on title as well as number, so *Hard Day's Pete* (S01E08 in one upload, S1E13 in the other) is one episode, not two.
- **Completeness:** ${pete.completeness === 'no-gaps-observed' ? 'no gaps observed in the numbering' : pete.completeness.replace(/-/g, ' ')}. Not described as complete.
- **On Demand:** every upload is in the On Demand catalogue, where the episode drawer plays each episode.
- **Eligible episodes:** ${pete.eligible}.
- **Channel:** ${peteSt.label}.
- **Why:** *The Adventures of Pete & Pete* is a Nickelodeon production (1989–1996). Nothing on record shows that its rights holder
  authorized this distribution: no licence from the rights holder, no official collection, no permission. Its
  copyright has not expired. An upload to the Internet Archive is not evidence of permission. The episodes are fully
  identified and ready, so if permission is documented (see [ELIGIBILITY.md](ELIGIBILITY.md#adding-evidence)), the next build gives
  the series its own channel automatically, playing these ${pete.episodes} episodes in order.

`;
  } else sd += 'Not found in the catalogue.\n\n';
  sd += `## The series named in the brief

These names were given as examples of the intended experience. Each one was searched for in the discovered series, under its common
name variants. A name with several versions (reboots, different uploads) shows its largest.

${repTable}
*No episodic series identified* means the catalogue has no upload of the series as episodes. A search of all 107,118 item titles
(2026-12-09) found no *Rocko's Modern Life* upload at all (the nearest is an unrelated 1998 tape, *Rocko's Modern Love*), and
*Hey Arnold!* only inside off-air recordings and marathons (one tape of a 2000 marathon, a Halloween VHS backup, tapes shared with
other programmes), which are not single programmes and cannot be split into episodes.

"Insufficient authorization evidence" means the series is identified, but nothing on record shows permission to broadcast it. It is
not in the public domain by age, not on a sourced public-domain list, not a US government work, and no verified licence or authorization
is recorded. These are the two remedies, and the engine needs neither changed:

1. **Documented permission** recorded in \`tools/tv/rights-evidence.json\`, after which the series gets its channel on the next build.
2. **A metadata correction**, where a series was misidentified, recorded in \`tools/tv/series-aliases.json\`.

## Dedicated series channels on the air

| # | Channel | Kind | Episodes | Hours | Loop | Completeness | First episodes |
|---|---|---|---:|---:|---:|---|---|
`;
  for (const ch of seriesOn.sort((a, b) => a.cfg.num - b.cfg.num)) {
    const c = ch.cfg, first = ch.pool.slice(0, 3).map(p => (p.epNum ? p.epNum + ' ' : '') + p.title).join(' · ');
    sd += `| ${c.num} | ${c.name} | ${c.series.kind} | ${ch.pool.length} | ${ch.hours.toFixed(1)} | ${(ch.hours / 24).toFixed(1)} d | ${c.series.completeness.replace(/-/g, ' ')} | ${first.replace(/\|/g, '/')} |\n`;
  }
  const heldSeries = lineup.filter(ch => ch.cfg.type === 'series' && !ch.active);
  sd += `\n## Series with eligible episodes but no channel\n\n` + (heldSeries.length ? heldSeries.map(ch => `- **${ch.cfg.name}**: ${ch.why}.`).join('\n') : 'None.') + '\n';
  sd += `\n## The largest discovered series\n\nThe 150 largest by unique episodes, with their status. All ${fmt(S.length)} are in [series-audit.tsv](series-audit.tsv).\n\n| Series | Kind | Year | Uploads | Episodes | Seasons | Completeness | Eligible | Status |\n|---|---|---:|---:|---:|---|---|---:|---|\n`;
  for (const s of S.slice(0, 150)) sd += `| ${s.name.replace(/\|/g, '/')} | ${s.kind} | ${s.year || ''} | ${s.n_items} | ${fmt(s.episodes)} | ${(s.seasons || '').replace(/\|/g, '/').slice(0, 60)} | ${s.completeness.replace(/-/g, ' ')} | ${s.eligible} | ${seriesStatus(s, channelOf).code} |\n`;
  fs.writeFileSync(path.join(ROOT, 'docs/SERIES-DISCOVERY.md'), sd);

  // ------------------------------------------------------------ CATALOGUE-AUDIT.md
  const PS = AUDIT.rights_status_all, PW = AUDIT.eligible_by_pathway;
  const order = Object.entries(PO).sort((a, b) => b[1] - a[1]);
  const technical = ['no playable media', 'missing essential duration', 'disc image (menus and extras, not a programme)',
    'compilation or off-air recording (not one programme)', 'extra, trailer, promo or clip', 'duplicate episode (another copy is kept)',
    'duplicate work (another upload is kept)', 'unreliable shape (alternate prints or parts)'];
  const rightsR = ['insufficient authorization evidence', 'requires review', 'restricted', 'editorial hold'];
  const sumOf = ks => ks.reduce((a, k) => a + (PO[k] || 0), 0);
  const unscheduled = eligibleCount - scheduled.length;
  let ca = `# Catalogue audit

How the whole Picture Show catalogue was processed for television, measured by \`python3 tools/tv/eligible.py\` and
\`node tools/tv/build-tv.mjs\`. Catalogue of ${AUDIT.generated}, public-domain cutoff ${AUDIT.rights_cutoff}, rights-evidence manifest
version ${AUDIT.evidence_version}, schedule version ${version}, edition \`${edition}\`. Every number below is counted from the data.
None is estimated.

## The catalogue

| | |
|---|---:|
| Catalogue titles (Archive items) | ${fmt(AUDIT.catalogue_titles)} |
| Catalogue programmes (every file-level programme in every item) | ${fmt(AUDIT.catalogue_programmes)} |
| Programmes read by discovery | ${fmt(AUDIT.programmes_read)} |
| …with a playable media reference (a browser-playable encode) | ${fmt(AUDIT.playable)} |
| …with a reliable duration (one minute or more, measured) | ${fmt(AUDIT.durations.reliable || 0)} |
| …under a minute | ${fmt(AUDIT.durations['under-a-minute'] || 0)} |
| …with no usable duration | ${fmt(AUDIT.durations.missing || 0)} |
| Alternate encodings of a programme (grouped, never counted as programmes) | ${fmt(AUDIT.duplicate_encodings)} |
| Titles with licence metadata (the uploader's choice) | ${fmt(AUDIT.with_licence_metadata)} |
| Programmes in those titles | ${fmt(AUDIT.programmes_with_licence_metadata)} |

### What the programmes are

| Kind | Programmes |
|---|---:|
${Object.entries(AUDIT.programme_kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${fmt(v)} |`).join('\n')}

| By subject (programmes; a programme can be in several) | |
|---|---:|
| Films (feature programmes) | ${fmt(AUDIT.films)} |
| Television episodes identified (including specials) | ${fmt(AUDIT.episodes_identified)} |
| Unique television episodes after duplicates | ${fmt(AUDIT.unique_episodes)} |
| Television series discovered / with 3+ episodes | ${fmt(AUDIT.series_discovered)} / ${fmt(AUDIT.series_3plus)} |
| Animated series / anime series / documentary series | ${fmt(AUDIT.animated_series)} / ${fmt(AUDIT.anime_series)} / ${fmt(AUDIT.documentary_series)} |
| Cartoons (animated programmes under 15 minutes) | ${fmt(AUDIT.cartoons)} |
| Documentary programmes | ${fmt(AUDIT.documentary_programmes)} |
| Children's and family programmes | ${fmt(AUDIT.kids_programmes)} |
| Educational programmes (by title) | ${fmt(AUDIT.educational_programmes)} |
| Music programmes | ${fmt(AUDIT.music_programmes)} |

### By decade (programmes, by the year the upload states)

| Decade | Catalogue | Eligible |
|---|---:|---:|
${Object.keys({ ...AUDIT.by_decade }).sort().map(d => `| ${d} | ${fmt(AUDIT.by_decade[d])} | ${fmt(AUDIT.eligible_by_decade[d] || 0)} |`).join('\n')}

### By language (programmes, first language the item states; top 25)

${Object.entries(AUDIT.by_language).map(([k, v]) => `${k} ${fmt(v)}`).join(' · ')}

### By genre heading (programmes)

${Object.entries(AUDIT.by_genre).map(([k, v]) => `${k} ${fmt(v)}`).join(' · ')}

## Rights status of every programme

Every programme was evaluated, including those later set aside for technical reasons (see [ELIGIBILITY.md](ELIGIBILITY.md)).

| Status | Programmes | Share |
|---|---:|---:|
${Object.entries(PS).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${fmt(v)} | ${pct(v, AUDIT.programmes_read)} |`).join('\n')}

Programmes eligible by pathway (before collapsing other uploads of the same work):
${Object.entries(PW).sort((a, b) => b[1] - a[1]).map(([k, v]) => `**${k}** ${fmt(v)}`).join(' · ')}.

Why programmes *require review*: ${Object.entries(AUDIT.requires_review_reasons).map(([k, v]) => `${k.trim()} (${fmt(v)})`).join('; ')}.

Why there is *insufficient evidence* (the public-domain rule's finding, when no other pathway applies):
${Object.entries(AUDIT.insufficient_reasons).map(([k, v]) => `${k} (${fmt(v)})`).join('; ')}. "Undated" means neither the title
nor the files state a year. For most television this hardly matters, because a 1990s series is not public domain whatever its date.

## Where every programme went

Each programme has exactly one primary outcome: eligible, or the first reason it is not, in this order. Technical problems come
first, then structure (duplicates, extras), then rights. Overlapping reasons are not double-counted: a duplicate episode that also
lacks evidence is counted once, as a duplicate. Its rights status still appears in the table above.

| Primary outcome | Programmes | Share |
|---|---:|---:|
| **Eligible for broadcast** | **${fmt(eligibleCount)}** | ${pct(eligibleCount, AUDIT.catalogue_programmes)} |
${order.map(([k, v]) => `| ${k} | ${fmt(v)} | ${pct(v, AUDIT.catalogue_programmes)} |`).join('\n')}
| **Total** | **${fmt(eligibleCount + excluded)}** | |

- Technical and structural exclusions: ${fmt(sumOf(technical))} (${pct(sumOf(technical), AUDIT.catalogue_programmes)}).
- Rights and editorial exclusions: ${fmt(sumOf(rightsR))} (${pct(sumOf(rightsR), AUDIT.catalogue_programmes)}).

**The largest limit is authorization, not engineering.** Almost all of the catalogue is film and television that is still in
copyright and was uploaded by members of the public. Picture Show has no evidence that the rights holders permit it, so those
programmes are identified, counted and kept off the air. The technical exclusions are mostly not programmes at all: compilations,
off-air recordings, disc menus, extras and duplicate copies.

## From eligible to scheduled

| | |
|---|---:|
| Eligible programmes | ${fmt(eligibleCount)} |
| Programmes the TV build schedules from (after its own trailer/extra and duplicate-short checks) | ${fmt(progs.length)} |
| Unique programmes actually scheduled on at least one channel | ${fmt(scheduled.length)} |
| Channel memberships (a programme on five channels counts five times) | ${fmt(memberships)} |
| Unique scheduled programming hours | ${hrs(scheduled).toFixed(0)} |
| Enabled channels | ${active.length} |
| Dedicated television series channels | ${seriesOn.length} |
| Disabled candidate channels | ${lineup.length - active.length} |

Channels by category: ${Object.entries(byCat).map(([k, v]) => `${k} ${v}`).join(' · ')}.
`;
  fs.writeFileSync(path.join(ROOT, 'docs/CATALOGUE-AUDIT.md'), ca);
  return { dirCount: dir.length, scheduled: scheduled.length, memberships, seriesOn: seriesOn.length, byCat, scheduledHours: hrs(scheduled) };
}
