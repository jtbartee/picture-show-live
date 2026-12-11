# -*- coding: utf-8 -*-
"""Step 1 of the TV build: which catalogue titles may be broadcast, and as what.

    python3 tools/tv/eligible.py        (needs data/cands.jsonl -- see tools/README.md)

Reads the On Demand catalogue (data/cinema-data.json) together with the pipeline's
per-item encode lists (data/cands.jsonl) and search metadata (data/all_films.json),
and writes data/tv-eligible.json: every title the TV Guide may schedule, with

  * the rights reason that cleared it (tools/tv/rights.py),
  * its broadcast shape -- a single picture, a picture in parts, an anthology of
    independent shorts, or a chapter serial -- with each programme's own file,
    fallback encodes and measured runtime,
  * a work key, so three uploads of Nosferatu under three titles are one work.

tv-eligible.json is committed, like cinema-data.json, so a fresh clone can rebuild
the channel manifest (tools/tv/build-tv.mjs) without the multi-gigabyte pipeline
intermediates. Nothing here fetches from the network.
"""
import json, os, re, sys, collections
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import rights

D = os.environ.get('DATA_DIR', os.path.join(HERE, '..', '..', 'data')) + os.sep

# ---- the encode ranking and programme grouping, as tools/build.py does them
EXT_RE = re.compile(r'\.(mp4|m4v|webm|ogv)$', re.I)
DERIV_RE = re.compile(r'(\.ia|_(?:512|256|64)kb)$', re.I)
FMT_RANK = {'h.264 ia':0,'h.264':1,'512kb mpeg4':2,'mpeg4':3,'webm':4,'ogg video':90}

def vid_rank(c):
    f = str(c.get('f','')).lower()
    base = FMT_RANK.get(f, 50)
    if c.get('o'): base += 20
    if f == 'ogg video' or str(c.get('n','')).lower().endswith('.ogv'): base = 95
    return (base, -(c.get('h') or 0), c.get('s') or 0)

def prog_stem(name):
    s = EXT_RE.sub('', str(name))
    while True:
        s2 = DERIV_RE.sub('', s)
        if s2 == s: return s
        s = s2

def natkey(s):
    return [(0,int(t),'') if t.isdigit() else (1,0,t) for t in re.split(r'(\d+)', s.lower()) if t != '']

def programmes(r):
    cands = [c for c in (r.get('c') or []) if c.get('n')]
    cands.sort(key=vid_rank)
    cands = [c for c in cands if vid_rank(c)[0] < 90]
    groups = {}
    for c in cands: groups.setdefault(prog_stem(c['n']).lower(), []).append(c)
    return [groups[k] for k in sorted(groups, key=natkey)]

def secs_of(c):
    try:
        v = float(c.get('len') or 0)
    except (TypeError, ValueError):
        return 0
    return int(round(v)) if 20 <= v <= 6*3600 else 0

def label_of(name):
    stem = prog_stem(name)
    stem = stem[stem.rfind('/')+1:]
    return re.sub(r'\s+', ' ', stem.replace('_', ' ')).strip()

# ---- shaping a multi-programme item for broadcast
EXTRA = re.compile(r'trailer|\b(?:sample|images|introduction|intro|menu|bonus|extras?|'
                   r'cut footage|sequences cut|deleted|outtakes?|featurette|teaser|promo)\b', re.I)
COLORIZED = re.compile(r'colou?ri[sz]ed', re.I)
PART_WORD = re.compile(r'\b(?:part|parte|teil|reel|cd|disc|disk|episode|épisode|chapter|ep)\b\.?\s*\d+|^\d+\s*[-_.)]|\(\d+\)|\s\d{1,2}$|\b\d{1,2}_\d{1,2}$', re.I)
DISC_SET = re.compile(r'\bISOs?\b|\b\d-disc\b|disc set|dvd set', re.I)
SERIAL_TITLE = re.compile(r'\bserial\b|\bles vampires\b|\bjudex\b|\bperils of pauline\b|\bhouse of mystery\b|\btih?n? minh\b', re.I)

EPISODIC = {'episode', 'episode-unresolved', 'special', 'segment'}

def shape(item_title, progs, overrides, episodic=False):
    """-> (kind, [programme dicts]) where kind is single|parts|anthology|serial.
    Alternate prints, extras and DVD splits of the main picture are dropped: the
    same picture must never be scheduled twice as if it were two programmes."""
    rows = []
    for enc in progs:
        s = 0
        for c in enc:
            s = secs_of(c)
            if s: break
        rows.append({'f': enc[0]['n'], 'alts': [c['n'] for c in enc[1:3]], 's': s, 'l': label_of(enc[0]['n'])})
    rows = [r for r in rows if r['s'] >= 20]
    if not rows: return None, []
    # an original print is preferred to a colorized one; a colorized print alone is still a programme
    rows = [r for r in rows if not COLORIZED.search(r['l'])] or rows
    if not rows: return None, []
    # extras: a trailer, a sample, a "cut footage" reel, a one-minute stills gallery
    if len(rows) > 1:
        kept = [r for r in rows if not EXTRA.search(r['l']) and r['s'] >= 60]
        # a DVD title-set rip beside a properly named file of the same thing
        if any(not re.match(r'vts \d+ \d+$', r['l'], re.I) for r in kept):
            kept = [r for r in kept if not re.match(r'vts \d+ \d+$', r['l'], re.I)]
        # a two-programme item with a short "prologue" beside the picture
        if len(kept) == 2 and re.search(r'\bprologue\b', ' '.join(r['l'] for r in kept), re.I) and max(r['s'] for r in kept) >= 40*60:
            kept = [max(kept, key=lambda r: r['s'])]
        rows = kept or rows[:1]
    if len(rows) > 1:
        main = max(rows, key=lambda r: r['s'])
        others = [r for r in rows if r is not main]
        # A DVD rip sitting beside the whole picture: VTS_01_1..4 add up to it.
        if main['s'] >= 40*60 and abs(sum(r['s'] for r in others) - main['s']) <= main['s']*0.06:
            rows = [main]
    if len(rows) > 1 and not episodic:
        # (An upload of episodes is not checked for alternate prints: discovery
        # has already set aside duplicate encodings and duplicate episodes, and
        # two episodes of one show often share a name and a running time.)
        # Alternate prints of one picture: labels that say the same thing once
        # version noise is gone, and a running time within 3% (12% when a label
        # admits to being a "V2", "x265", "smaller"...). Distinct cartoons of the
        # same length are not prints of each other, and nor are "Part 1" and
        # "Part 2". Keep the first, which has the best encode.
        # Only prints within 12% of each other's running time can match, so the
        # kept rows are indexed by running time: an upload of a thousand
        # episodes is checked in n log n, not n squared.
        import bisect
        out = []; keys = []; kept = []
        for r in rows:
            r['_tok'] = _tokens(r['l']); r['_num'] = re.sub(r'\d+', '#', r['l'].lower()); r['_v'] = bool(VERSIONY.search(r['l']))
        for r in rows:
            dup = False
            lo = bisect.bisect_left(keys, r['s'] / 1.14 - 16)
            hi = bisect.bisect_right(keys, r['s'] * 1.14 + 16)
            for o in kept[lo:hi]:
                tol = 0.12 if (r['_v'] or o['_v'] or VERSIONY.search(r['l']+' '+o['l'])) else 0.03
                close = abs(r['s'] - o['s']) <= max(15, o['s']*tol)
                # "TheScarletCar1917" / "TheScarletCar19174" differ only in a
                # number and run to the second: two prints, not two parts
                same_num = r['_num'] == o['_num'] and r['l'].lower() != o['l'].lower()
                twin = len(rows) == 2 and same_num and abs(r['s'] - o['s']) <= max(5, o['s']*0.01)
                if twin or (close and not same_num and _similar_tok(r['_tok'], o['_tok'])):
                    dup = True; break
            if not dup:
                out.append(r)
                at = bisect.bisect_right(keys, r['s']); keys.insert(at, r['s']); kept.insert(at, r)
        for r in rows:
            del r['_tok'], r['_num'], r['_v']
        rows = out
    if len(rows) == 1: return 'single', rows
    kind = overrides.get('kind')
    if kind == 'first': return 'single', rows[:1]
    if not kind:
        if SERIAL_TITLE.search(item_title): kind = 'serial'
        elif episodic: kind = 'anthology'          # episodes are programmes of their own, not parts of one
        elif len(rows) <= 4 and all(PART_WORD.search(r['l']) for r in rows) and min(r['s'] for r in rows) >= 10*60:
            kind = 'parts'
        else: kind = 'anthology'
    return kind, rows

VERSIONY = re.compile(r'\bv\.?\s*\d\b|version|x26[45]|\bnew\b|smaller|24fps|\bbw\b|\d{3,4}p|\d+x\d+|ipod|iphone|criterion|kino|\bcg\b', re.I)
LABEL_NOISE = re.compile(r'\b(?:v\.?\s*\d|version|x26[45]|new|smaller|24fps|bw|\d{3,4}p|\d+x\d+|ipod|iphone|'
                         r'hd|sd|dvd|bluray|blu ray|remux|mp4|m4v|webm|flv|mkv|mov|full|movie|criterion|kino|cg)\b|\d+', re.I)

def _tokens(a):
    return frozenset(re.findall(r'[a-z]+', LABEL_NOISE.sub(' ', a.lower())))

def _similar_tok(ta, tb):
    if not ta or not tb: return True
    return len(ta & tb) / min(len(ta), len(tb)) >= 0.8

def similar_labels(a, b):
    ta = set(re.findall(r'[a-z]+', LABEL_NOISE.sub(' ', a.lower())))
    tb = set(re.findall(r'[a-z]+', LABEL_NOISE.sub(' ', b.lower())))
    if not ta or not tb: return True          # "M4V10006" vs "my_dear_secretary": nothing to tell them apart by
    # containment rather than Jaccard: a release name adds words ("BluRay AAC YTS")
    # to a print without making it another picture
    return len(ta & tb) / min(len(ta), len(tb)) >= 0.8

def _same_but_number(a, b):
    """True when two labels differ only in a number (Part 1 / Part 2)."""
    return a.lower() != b.lower() and re.sub(r'\d+', '#', a.lower()) == re.sub(r'\d+', '#', b.lower())

# ---- a work key: one film under several titles
STOP = {'the','a','an','le','la','les','der','die','das','el','il','of','and'}
# Films reviewed one by one (tools/mature-cinema.json) were checked against the catalogue for
# duplicates already. A title in Japanese or Chinese has no a-z key and would join every other
# such title of its year in one "work" (the same gap tools/build.py's base_title() has): these
# keep a work of their own. The rest of the catalogue is left as it was.
REVIEWED = (lambda L: {f['id'] for f in L['films']} | {f['id'] for f in L['replace']})(
    json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'mature-cinema.json'))))

def work_title(t):
    t = re.sub(r'^\s*(?:18|19|20)\d\d\s+', '', t)                          # "1919 Harold Lloyd The Chef"
    t = re.sub(r'[“”"«»]', '', t)
    t = re.split(r'\s[-–—|:/]\s|[,(\[]|\s(?:aka|a\.k\.a\.)\s', t, maxsplit=1, flags=re.I)[0]
    t = rights.NOISE.sub(' ', t)
    t = re.sub(r'\b(?:18|19|20)\d\d\b', ' ', t)
    words = [w for w in re.findall(r'[a-z0-9]+', t.lower()) if w not in STOP]
    return ''.join(words) or re.sub(r'[^a-z0-9]', '', t.lower())

# =====================================================================
# Version 2: discovery first, then eligibility for every programme.
#
#   python3 tools/tv/eligible.py
#
# 1. tools/tv/discover.py reads the WHOLE catalogue -- every item, every
#    programme in it -- and identifies films, series, episodes, extras,
#    duplicate encodings and duplicate episodes.
# 2. Every programme is judged by tools/tv/rights.py evaluate(): the
#    public-domain rule, then the documented pathways in rights-evidence.json.
#    A programme inside a multi-programme item is judged on its own title and
#    year, so one public-domain cartoon in a mixed collection is not lost with
#    the rest of it.
# 3. Every programme ends with exactly one primary outcome -- eligible, or the
#    first reason it is not -- so the audit accounts for all of them.
#
# Writes data/tv-eligible.json (what may be broadcast, with series identity
# and episode order) and data/tv-audit.json (the coverage audit: counts,
# exclusion reasons, and every discovered series). Both are committed.
# =====================================================================
import discover as DS

PYEAR = re.compile(r'[\(\[]\s*(18[89]\d|19\d\d|20[0-2]\d)\s*[\)\]]|^\s*(18[89]\d|19\d\d|20[0-2]\d)\s*[-–.:_ ]|[\s_-](18[89]\d|19\d\d|20[0-2]\d)\s*$')
PYEAR_SET = re.compile(r'[\(\[]\s*(18[89]\d|19\d\d|20[0-2]\d)\s*[\)\]]|^\s*(18[89]\d|19\d\d|20[0-2]\d)\s*[-–.:_ ]')

DERIV = re.compile(r'(?<![a-z])(?:ai|a\.i\.)(?![a-z])|artificial intelligence|deep ?fake|colou?ri[sz]ed|re-?scored|'
                   r'new (?:score|soundtrack|narration|music)|voice ?over|machine[- ]translated', re.I)

def prog_year_of(label, strict=False):
    """A year a file label states as its own: '(1936)', '1919 - Feline Follies',
    'Little Swee Pea 1936'. A year in the middle of a title ('The Roaring 1920s')
    is not one."""
    t = DS.tidy(label)
    # release labelling after the year does not hide it: 'Jungle Rhythm 1929 HD'
    t = re.sub(r'(?:[\s_-]+(?:hd|hq|sd|4k|uhd|\d{3,4}p|remaster(?:ed)?|restored|ai[\s-]*enhanced|b98\.?tv|video dailymotion|dailymotion))+\s*$', '', t, flags=re.I)
    m = PYEAR.search(t)
    if not m: return None
    # strict (documentaries): only a year set apart as a date, '(1906)' or
    # '1922. Nanook of the North'; a trailing one names the subject ('The Crash
    # of 1929', 'Influenza 1918', 'Europe 1900 to 1914')
    if strict and not (m.group(1) or m.group(2)):
        m = PYEAR_SET.search(t)
        if not m: return None
    return int(next(g for g in m.groups() if g))

PRIMARY_ORDER = ['no playable media', 'missing essential duration', 'no browser-compatible encoding', 'disc image (menus and extras, not a programme)',
                 'compilation or off-air recording (not one programme)', 'extra, trailer, promo or clip',
                 'duplicate episode (another copy is kept)', 'unresolved series identity',
                 'restricted', 'requires review', 'insufficient authorization evidence', 'editorial hold',
                 'duplicate work (another upload is kept)', 'unreliable shape (alternate prints or parts)']

def main():
    bad = rights.validate_evidence() + rights.validate_sources()
    if bad:
        sys.exit('tools/tv/rights-evidence.json is not valid:\n  ' + '\n  '.join(bad))
    R = DS.discover()
    films, items, rows, P, SER = R['films'], R['items'], R['item_rows'], R['prog_rows'], R['series']
    cats = R['cats']
    review = rights.REVIEW
    shapes = review.get('shape', {})
    NO_BROADCAST = {k for k in review.get('no_broadcast', {}) if not k.startswith('_')}
    uniq = set()
    for s in SER.values(): uniq.update(s['episodes'])
    by_item = collections.defaultdict(list)
    for k, pr in enumerate(P): by_item[pr[0]].append(k)

    C = collections.Counter
    primary = C(); status_all = C(); pathway = C(); review_why = C(); insuff_why = C()
    elig_prog = set(); prog_status = {}
    def judge(row):
        """Each programme of one item: {programme index: evaluation}."""
        i = row['i']; f = films[i]
        fid, title, video, year, dl, secs, cs, creator, alts, eps = f
        ks = by_item.get(i, [])
        res = {}
        if not ks: return res
        ps = items[i]
        named = rights.named_years(title, [p[0] for p in ps])
        ctx = {'id': fid, 'title': title, 'year': year, 'eps': len(ps) if len(ps) > 1 else 0, 'named': named,
               'series': row.get('sid'), 'collections': row['col'], 'creator': row['creator'], 'licence': row['lic']}
        item_ev = rights.evaluate(ctx)
        seriesy = DS.series_key(row['sname'])
        sers = SER.get(row.get('sid')) if row.get('sid') else None
        modern_series = sers and sers.get('year') and sers['year'] > rights.PD_YEAR + 5
        # A year in a file label is taken as that programme's publication year
        # only where that is what such labels mean: cartoon, silent and serial
        # collections, or an item whose own title dates it before 1980. In a
        # documentary series "The Great San Francisco Earthquake (1906)" names
        # its subject, not when it was made.
        ty = [y for y in named if y <= rights.THIS_YEAR]
        early_item = bool(row['cats'] & {'animation', 'silent', 'silentcomedy', 'serial', 'pioneers'}) or (bool(ty) and max(ty) < 1980)
        if row['cats'] & {'documentary', 'history'} and not (bool(ty) and max(ty) < 1980): early_item = False
        own = [y for y in rights.named_years(title, []) if y <= rights.THIS_YEAR]
        strict = bool(row['cats'] & {'documentary', 'history'}) and not (own and max(own) <= rights.PD_YEAR)
        # a modern derivative dates from when it was made, whatever year its source names:
        # AI voices or "enhancement", colorizing, a new score or narration
        if DERIV.search(title): early_item = False
        for k in ks:
            pr = P[k]
            name, palts, psecs, ndup, orig = ps[pr[1]]
            ev = item_ev
            if ev['status'] != 'eligible' and len(ps) > 1 and not modern_series and early_item:
                lab = DS.EXT_RE.sub('', prog_stem(name.rpartition('/')[2]))
                py = prog_year_of(lab, strict) if not DERIV.search(lab) else None
                if py or rights.PD_LIST.get(rights.base_title({'title': lab})):
                    # judged on its own label and the item's title, not on the years its
                    # neighbours name (one 2013 file does not date a 1929 cartoon)
                    ev = rights.evaluate({**ctx, 'prog_title': lab, 'prog_year': py, 'prog_named': rights.named_years(title, [lab])})
                    if ev['status'] != 'eligible': ev = item_ev if item_ev['status'] == 'restricted' else ev
                    elif year and year >= 1960 and ev['pathway'] == 'public-domain-age':
                        # a modern release of old films ("Houdini: The Movie Star", a 2008 DVD):
                        # the films are old, but a new score, narration or restoration need not be
                        ev = {'status': 'requires-review', 'pathway': None, 'evidence': None,
                              'reason': 'a %d release of older films: its scores or restorations may be newer than the films' % year}
            # a grant names what it does not cover: a series' modern bonus material
            # ("Making a Snafu Cartoon") is not the wartime series the source is about
            if ev.get('exclude'):
                lab = DS.EXT_RE.sub('', prog_stem(name.rpartition('/')[2]))
                if re.search(ev['exclude'], lab, re.I):
                    ev = rights.evaluate({**ctx, 'prog_title': lab, 'prog_year': prog_year_of(lab)})
                    if ev['status'] == 'eligible' and ev.get('exclude'): ev = {'status': 'insufficient-evidence', 'pathway': None, 'evidence': None,
                        'reason': 'no authorization evidence: outside the scope of the grant for its series'}
            res[k] = ev
        return res

    for row in rows: prog_status.update(judge(row))
    for v in prog_status.values():
        if 'auth' not in v: rights.classify(v)
    # A duplicate episode kept for its numbering or documentation may lack the
    # evidence another copy has: the eligible copy is the one broadcast.
    dup_of = R.get('dup_of', {})
    swaps = 0
    for k, h in dup_of.items():
        if h in uniq and prog_status.get(h, {}).get('status') != 'eligible' and prog_status.get(k, {}).get('status') == 'eligible':
            uniq.discard(h); uniq.add(k); swaps += 1
            sid = P[h][3]
            if sid in SER: SER[sid]['episodes'] = [k if x == h else x for x in SER[sid]['episodes']]
            for k2, h2 in dup_of.items():
                if h2 == h: dup_of[k2] = k
    print('  %d duplicate episodes swapped for an eligible copy' % swaps, file=sys.stderr)
    out = []
    n_catalogue = 0
    for row in rows:
        i = row['i']; f = films[i]
        fid, title, video, year, dl, secs, cs, creator, alts, eps = f
        n_catalogue += eps if eps else 1
        ks = by_item.get(i, [])
        if not ks:
            primary['no playable media'] += eps if eps else 1
            continue
        ps = items[i]
        for k in ks:
            pr = P[k]
            name, palts, psecs, ndup, orig = ps[pr[1]]
            ev = prog_status[k]
            status_all[ev['status']] += 1
            kind = pr[2]
            if psecs <= 0: why = 'missing essential duration'
            elif rights.compatibility(name) not in ('browser', 'embed'): why = 'no browser-compatible encoding'
            elif kind == 'disc-image': why = 'disc image (menus and extras, not a programme)'
            elif kind in ('compilation', 'recording'): why = 'compilation or off-air recording (not one programme)'
            elif kind == 'extra': why = 'extra, trailer, promo or clip'
            elif kind == 'episode' and k not in uniq: why = 'duplicate episode (another copy is kept)'
            # Version 4: the On Demand catalogue is the source of truth for the TV
            # Guide. Authorization status is recorded (the audit and the directory
            # report it) but never gates scheduling: every technically playable
            # programme is scheduled. Only editorial holds stay off the air.
            elif fid in NO_BROADCAST: why = 'editorial hold'
            else: why = None
            if ev['status'] == 'requires-review': review_why[ev['reason'].split('(')[0].split(':')[0][:70]] += 1
            elif ev['status'] == 'insufficient-evidence': insuff_why[ev['reason'].replace('no authorization evidence: ', '')[:50]] += 1
            if why: primary[why] += 1
            else: elig_prog.add(k); pathway[ev['pathway']] += 1

        # ---- what this item contributes to the broadcast
        mine = [k for k in ks if k in elig_prog]
        if not mine: continue
        base = {'id': fid, 'title': title, 'year': year, 'dl': dl, 'cats': [cats[c] for c in cs if c < len(cats)],
                'creator': (creator or row['creator'])[:120], 'lang': list(row['lang']),
                'path': prog_status[mine[0]]['pathway'], 'auth': prog_status[mine[0]]['auth']}
        if shapes.get(fid, {}).get('kind') == 'exclude':
            for k in mine: elig_prog.discard(k); primary['unreliable shape (alternate prints or parts)'] += 1
            continue
        if row.get('sid') and row['form'] in ('series-run', 'episode'):
            progs = []
            for k in mine:
                pr = P[k]; name, palts, psecs, ndup, orig = ps[pr[1]]
                lab = label_of(name)
                progs.append({'f': name, 'alts': palts, 's': psecs, 'l': lab, 'sid': pr[3], 'se': pr[4], 'ep': pr[5],
                              'ep2': pr[6], 'ept': pr[7], 'y': prog_year_of(lab), 'pk': pr[2],
                              'path': prog_status[k]['pathway']})
            rec = dict(base, kind='episodes', progs=progs, s=sum(p['s'] for p in progs), work='ser|' + fid)
            out.append(rec); continue
        # films, shorts, anthologies, serials: the version-1 shaping, on the eligible programmes only
        ov = shapes.get(fid, {})
        if ov.get('kind') == 'exclude':
            for k in mine: elig_prog.discard(k); primary['unreliable shape (alternate prints or parts)'] += 1
            continue
        enc = []
        for k in mine:
            name, palts, psecs, ndup, orig = ps[P[k][1]]
            enc.append([{'n': name, 'len': psecs}] + [{'n': a} for a in palts])
        episodic = sum(1 for k in mine if P[k][2] in EPISODIC) * 2 > len(mine)
        kind, srows = shape(title, enc, ov, episodic)
        if not kind:
            for k in mine: elig_prog.discard(k); primary['unreliable shape (alternate prints or parts)'] += 1
            continue
        dropped = len(mine) - (len(srows) if kind != 'single' else 1)
        if dropped > 0: primary['unreliable shape (alternate prints or parts)'] += dropped
        rec = dict(base, kind=kind, work=(work_title(title) or ('#' + fid if fid in REVIEWED else '')) + '|' + str(year))
        if kind == 'single':
            r = srows[0]; rec['s'] = r['s']
            if r['f'] != video: rec['f'] = r['f']; rec['alts'] = r['alts']
        else:
            rec['progs'] = srows; rec['s'] = sum(r['s'] for r in srows)
        if len(mine) < len(ks) and kind != 'single':
            rec['partial'] = '%d of %d programmes eligible' % (len(mine), len(ks))
        out.append(rec)

    # ---- channel generation: candidates from the whole catalogue (tools/tv/candidates.py)
    import candidates as CG
    cat_labels = {c[0]: c[1] for c in R['cat']['cats']}
    cand = CG.generate(rows, P, items, SER, prog_status, uniq, elig_prog, cat_labels,
                       lambda name: prog_year_of(DS.EXT_RE.sub('', prog_stem(name.rpartition('/')[2]))), rights.compatibility)

    # ---- authorized source integrations (tools/tv/sources.json -> data/tv-sources.jsonl)
    # TV-only: these never enter the On Demand catalogue or its counts.
    src_audit = collections.defaultdict(lambda: C())
    src_path = D + 'tv-sources.jsonl'
    if os.path.exists(src_path):
        for line in open(src_path):
            it = json.loads(line)
            sa = src_audit[it['src']]
            sa['items'] += 1
            ev = rights.evaluate_source(it)
            sa[ev['auth']] += 1
            files = [c for c in it.get('c') or [] if rights.compatibility(c.get('n')) in ('browser', 'embed')]
            if not files: sa['no browser-compatible encoding'] += 1; continue
            enc = programmes({'c': files})
            if it.get('provider') == 'youtube': enc = [[files[0]]]
            ov = rights.REVIEW.get('shape', {}).get(it['id'], {})
            kind, srows = shape(it['title'], enc, ov)
            if not kind: sa['no measured running time'] += 1; continue
            sa['scheduled programmes'] += 1 if kind == 'single' else len(srows)
            meta = rights.SOURCES[it['src']]
            rec = {'id': it['id'], 'title': it['title'], 'year': it.get('year') or 0, 'dl': it.get('dl') or 0, 'cats': list(meta.get('cats') or []),
                   'creator': (it.get('creator') or '')[:120], 'lang': [], 'path': ev['pathway'], 'auth': ev['auth'], 'src': it['src'], 'kind': kind, 'work': work_title(it['title']) + '|' + str(it.get('year') or 0)}
            if it.get('provider'): rec['provider'] = it['provider']
            if kind == 'single': rec['s'] = srows[0]['s']; rec['f'] = srows[0]['f']; rec['alts'] = srows[0]['alts']
            else: rec['progs'] = srows; rec['s'] = sum(r['s'] for r in srows)
            out.append(rec)
        for k, sa in src_audit.items(): print('  source %s: %s' % (k, dict(sa)), file=sys.stderr)

    # ---- one work, one entry (films and shorts uploaded several times)
    bywork = collections.defaultdict(list)
    for r in out: bywork[r['work']].append(r)
    keep = []; collapsed = 0
    for g in bywork.values():
        if g[0]['kind'] == 'episodes': keep.extend(g); continue
        g.sort(key=lambda r: (-(r['kind'] != 'single'), -r['dl']))
        clusters = []
        for r in g:
            for c in clusters:
                a, b = c[0]['s'], r['s']
                if c[0]['kind'] == r['kind'] and abs(a - b) <= max(30, a * 0.15): c.append(r); break
            else: clusters.append([r])
        for c in clusters:
            c.sort(key=lambda r: -r['dl'])
            keep.append(c[0]); collapsed += sum(max(1, len(x.get('progs') or [])) for x in c[1:])
    primary['duplicate work (another upload is kept)'] += collapsed
    keep.sort(key=lambda r: (r['year'], r['title'].lower()))

    eligible_n = sum(len(r['progs']) if r.get('progs') else 1 for r in keep)
    res = {'catalogue': R['cat']['generated'], 'rights_cutoff': rights.PD_YEAR, 'evidence_version': rights.EVIDENCE['version'],
           'titles': keep}
    # The whole catalogue is far larger than GitHub's file limit as plain JSON,
    # so it is committed gzipped (build-tv.mjs reads either form).
    import gzip
    with gzip.open(D + 'tv-eligible.json.gz', 'wt', encoding='utf-8', compresslevel=9) as fh:
        json.dump(res, fh, ensure_ascii=False, separators=(',', ':'))
    if os.path.exists(D + 'tv-eligible.json'): os.remove(D + 'tv-eligible.json')

    # ---------------------------------------------------------------- the audit
    kept_ids = {r['id'] for r in keep}
    cnt = R['counts']
    prog_kinds = C(pr[2] for pr in P)
    by_decade = C(); by_lang = C(); by_genre = C(); elig_decade = C()
    for row in rows:
        n = len(by_item.get(row['i'], [])) or 0
        f = films[row['i']]
        d = DS.decade(row['syear'] or f[3])
        by_decade[str(d) + 's' if d else 'unknown'] += n
        by_lang[(row['lang'][0] if row['lang'] else 'unknown')[:3]] += n
        for c in row['cats']:
            if not re.match(r'd\d{4}$', c): by_genre[c] += n
    for r in keep:
        d = DS.decade(r['year'])
        elig_decade[str(d) + 's' if d else 'unknown'] += len(r['progs']) if r.get('progs') else 1
    def sum_kind(pred): return sum(1 for pr in P if pred(pr))
    animated_series = sum(1 for s in SER.values() if s['kind'] in ('animated', 'anime') and len(s['episodes']) >= 1)
    anime_series = sum(1 for s in SER.values() if s['kind'] == 'anime' and len(s['episodes']) >= 1)
    doc_series = sum(1 for s in SER.values() if s['kind'] == 'documentary' and len(s['episodes']) >= 1)
    cat_of = lambda pr: rows[pr[0]]['cats']
    audit = {
        'generated': R['cat']['generated'], 'rights_cutoff': rights.PD_YEAR, 'evidence_version': rights.EVIDENCE['version'],
        'catalogue_titles': len(films), 'catalogue_programmes': n_catalogue, 'programmes_read': len(P),
        'duplicate_encodings': cnt['dup_encodings'],
        'item_forms': dict(cnt['by_form']), 'programme_kinds': dict(prog_kinds),
        'films': prog_kinds['film'], 'episodes_identified': prog_kinds['episode'] + prog_kinds['special'],
        'unique_episodes': len(uniq), 'duplicate_episodes': sum(s['dup_episodes'] for s in SER.values()),
        'series_discovered': len(SER), 'series_3plus': sum(1 for s in SER.values() if len(s['episodes']) >= 3),
        'animated_series': animated_series, 'anime_series': anime_series, 'documentary_series': doc_series,
        'cartoons': sum_kind(lambda pr: pr[2] in ('short', 'segment', 'episode') and 'animation' in cat_of(pr) and 0 < pr[8] < 15 * 60),
        'documentary_programmes': sum_kind(lambda pr: 'documentary' in cat_of(pr)),
        'kids_programmes': sum_kind(lambda pr: 'family' in cat_of(pr) or bool(set(rows[pr[0]]['col']) & DS.KIDS_COLLECTIONS)),
        'educational_programmes': sum_kind(lambda pr: bool(DS.EDU.search(rows[pr[0]]['title']))),
        'music_programmes': sum_kind(lambda pr: 'musical' in cat_of(pr) or bool(set(rows[pr[0]]['col']) & DS.MUSIC_COLLECTIONS)),
        'by_decade': dict(by_decade), 'by_language': dict(by_lang.most_common(25)), 'by_genre': dict(by_genre.most_common()),
        'durations': dict(cnt['duration']), 'playable': len(P),
        'with_licence_metadata': sum(1 for r in rows if r['lic']) ,
        'programmes_with_licence_metadata': sum(len(by_item.get(r['i'], [])) for r in rows if r['lic']),
        'rights_status_all': dict(status_all), 'primary_outcome': dict(primary), 'eligible_programmes_before_dedupe': len(elig_prog),
        'eligible_programmes': eligible_n, 'eligible_titles': len(keep), 'eligible_hours': round(sum(r['s'] for r in keep) / 3600, 1),
        'eligible_by_pathway': dict(pathway), 'eligible_by_decade': dict(elig_decade),
        'requires_review_reasons': dict(review_why.most_common(12)), 'insufficient_reasons': dict(insuff_why.most_common(12)),
    }
    # every discovered series, with what can and cannot go on the air and why
    ser_rows = []
    for sid, s in SER.items():
        eps = s['episodes']
        el = [k for k in eps if k in elig_prog]
        st = C(prog_status[k]['status'] for k in eps if k in prog_status)
        rs = C(prog_status[k]['reason'][:120] for k in eps if k in prog_status and prog_status[k]['status'] != 'eligible')
        seasons = ', '.join('S%d: %d' % (a, len(b)) for a, b in s['seasons'].items())
        ser_rows.append({'id': sid, 'name': s['name'], 'kind': s['kind'], 'audience': s['audience'], 'year': s['year'],
                         'items': [rows[i]['id'] for i in s['items']][:6], 'n_items': len(s['items']),
                         'episodes': len(eps), 'dup_episodes': s['dup_episodes'], 'segments': s['segments'], 'extras': s['extras'],
                         'specials': len(s['specials']), 'seasons': seasons, 'runtime_h': round(s['runtime'] / 3600, 1),
                         'completeness': s['completeness'], 'eligible': len(el), 'eligible_h': round(sum(P[k][8] for k in el) / 3600, 1),
                         'status': st.most_common(1)[0][0] if st else 'no-episodes', 'reason': rs.most_common(1)[0][0] if rs else '',
                         'tv': s['tv']})
    ser_rows.sort(key=lambda r: (-r['episodes'], r['name'].lower()))
    audit['series'] = ser_rows
    audit['authorization'] = dict(C(rights.AUTH_OF_STATUS[k] for k in status_all.elements()))
    audit['authorization_basis'] = dict(C(v['basis'] for v in prog_status.values() if v['auth'] != 'established').most_common())
    audit['sources'] = {k: dict(v) for k, v in src_audit.items()}
    audit['candidates'] = {'series': len(cand['series']), 'mixes': len(cand['mixes'])}
    with open(D + 'tv-candidates.json', 'w') as fh:
        json.dump(cand, fh, ensure_ascii=False, separators=(',', ':'))
    with open(D + 'tv-audit.json', 'w') as fh:
        json.dump(audit, fh, ensure_ascii=False, separators=(',', ':'))
    print('tv-eligible: %d titles, %d programmes (%d before collapsing other uploads of the same work), %.0f hours' % (
        len(keep), eligible_n, len(elig_prog), audit['eligible_hours']))
    print('  rights (every programme):', dict(status_all))
    print('  eligible by pathway:', dict(pathway))
    print('  primary outcome of the rest:', dict(primary.most_common()))
    print('  candidates: %d series channels, %d mixed-media channels' % (len(cand['series']), len(cand['mixes'])))
    print('  series: %d discovered, %d with 3+ episodes, %d with eligible episodes' % (
        len(SER), audit['series_3plus'], sum(1 for r in ser_rows if r['eligible'])))
    print('  wrote data/tv-eligible.json.gz (%.0f KB) and data/tv-audit.json (%.0f KB)' % (
        os.path.getsize(D + 'tv-eligible.json.gz') / 1024, os.path.getsize(D + 'tv-audit.json') / 1024))

if __name__ == '__main__':
    main()
