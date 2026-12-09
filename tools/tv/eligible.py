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

def shape(item_title, progs, overrides):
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
    rows = [r for r in rows if not COLORIZED.search(r['l'])] or rows[:0]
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
    if len(rows) > 1:
        # Alternate prints of one picture: labels that say the same thing once
        # version noise is gone, and a running time within 3% (12% when a label
        # admits to being a "V2", "x265", "smaller"...). Distinct cartoons of the
        # same length are not prints of each other, and nor are "Part 1" and
        # "Part 2". Keep the first, which has the best encode.
        out = []
        for r in rows:
            dup = False
            for o in out:
                tol = 0.12 if VERSIONY.search(r['l']+' '+o['l']) else 0.03
                close = abs(r['s'] - o['s']) <= max(15, o['s']*tol)
                # "TheScarletCar1917" / "TheScarletCar19174" differ only in a
                # number and run to the second: two prints, not two parts
                twin = len(rows) == 2 and _same_but_number(r['l'], o['l']) and abs(r['s'] - o['s']) <= max(5, o['s']*0.01)
                if twin or (similar_labels(r['l'], o['l']) and not _same_but_number(r['l'], o['l']) and close):
                    dup = True; break
            if not dup: out.append(r)
        rows = out
    if len(rows) == 1: return 'single', rows
    kind = overrides.get('kind')
    if kind == 'first': return 'single', rows[:1]
    if not kind:
        if SERIAL_TITLE.search(item_title): kind = 'serial'
        elif len(rows) <= 4 and all(PART_WORD.search(r['l']) for r in rows) and min(r['s'] for r in rows) >= 10*60:
            kind = 'parts'
        else: kind = 'anthology'
    return kind, rows

VERSIONY = re.compile(r'\bv\.?\s*\d\b|version|x26[45]|\bnew\b|smaller|24fps|\bbw\b|\d{3,4}p|\d+x\d+|ipod|iphone|criterion|kino|\bcg\b', re.I)
LABEL_NOISE = re.compile(r'\b(?:v\.?\s*\d|version|x26[45]|new|smaller|24fps|bw|\d{3,4}p|\d+x\d+|ipod|iphone|'
                         r'hd|sd|dvd|bluray|blu ray|remux|mp4|m4v|webm|flv|mkv|mov|full|movie|criterion|kino|cg)\b|\d+', re.I)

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
def work_title(t):
    t = re.sub(r'^\s*(?:18|19|20)\d\d\s+', '', t)                          # "1919 Harold Lloyd The Chef"
    t = re.sub(r'[“”"«»]', '', t)
    t = re.split(r'\s[-–—|:/]\s|[,(\[]|\s(?:aka|a\.k\.a\.)\s', t, maxsplit=1, flags=re.I)[0]
    t = rights.NOISE.sub(' ', t)
    t = re.sub(r'\b(?:18|19|20)\d\d\b', ' ', t)
    words = [w for w in re.findall(r'[a-z0-9]+', t.lower()) if w not in STOP]
    return ''.join(words) or re.sub(r'[^a-z0-9]', '', t.lower())

def main():
    cat = json.load(open(D+'cinema-data.json'))
    cats = [c[0] for c in cat['cats']]
    ids = {f[0] for f in cat['films']}
    meta = {}
    for f in json.load(open(D+'all_films.json')):
        if f['identifier'] in ids: meta[f['identifier']] = f
    cands = {}
    with open(D+'cands.jsonl') as fh:
        for line in fh:
            try: r = json.loads(line)
            except ValueError: continue
            if r.get('id') in ids: cands[r['id']] = r
    review = rights.REVIEW
    shapes = review.get('shape', {})

    out = []; why = collections.Counter(); shaped = collections.Counter()
    for f in cat['films']:
        fid, title, video, year, dl, secs, cs, creator, alts, eps = f
        progs = programmes(cands.get(fid, {}))
        if not progs: why['no playable encode'] += 1; continue
        named = rights.named_years(title, [p[0]['n'] for p in progs])
        ok, reason = rights.rights({'id': fid, 'title': title, 'year': year, 'eps': eps, 'named': named})
        if not ok: why['rights: '+reason.split(':')[0]] += 1; continue
        ov = shapes.get(fid, {})
        # A disc image set is a menu, the picture, and its bonus features; the
        # picture is always on the programme in another upload.
        if DISC_SET.search(title) and not ov: why['a disc-image set'] += 1; continue
        if ov.get('kind') == 'exclude': why['excluded by review shape'] += 1; continue
        kind, rows = shape(title, progs, ov)
        if not kind: why['no reliable runtime'] += 1; continue
        m = meta.get(fid, {})
        lang = m.get('language') or []
        if isinstance(lang, str): lang = [lang]
        rec = {
            'id': fid, 'title': title, 'year': year, 'dl': dl,
            'cats': [cats[i] for i in cs if i < len(cats)],
            'creator': creator, 'lang': [str(l).lower()[:12] for l in lang][:3],
            'rights': reason, 'kind': kind, 'work': work_title(title)+'|'+str(year),
        }
        if kind == 'single':
            r = rows[0]
            rec['s'] = r['s']
            if r['f'] != video:                    # the TV keeps its own pick only when it differs
                rec['f'] = r['f']; rec['alts'] = r['alts']
        else:
            rec['progs'] = rows
            rec['s'] = sum(r['s'] for r in rows)
        shaped[kind] += 1
        out.append(rec)

    # ---- one work, one entry: keep the most-watched upload of it
    bywork = collections.defaultdict(list)
    for r in out: bywork[r['work']].append(r)
    keep = []; collapsed = 0
    for g in bywork.values():
        g.sort(key=lambda r: (-(r['kind'] != 'single'), -r['dl']))
        clusters = []
        for r in g:
            for c in clusters:
                a, b = c[0]['s'], r['s']
                if c[0]['kind'] == r['kind'] and abs(a-b) <= max(30, a*0.15):
                    c.append(r); break
            else: clusters.append([r])
        for c in clusters:
            c.sort(key=lambda r: -r['dl'])
            keep.append(c[0]); collapsed += len(c)-1
    keep.sort(key=lambda r: (r['year'], r['title'].lower()))

    res = {'catalogue': cat['generated'], 'rights_cutoff': rights.PD_YEAR, 'titles': keep}
    with open(D+'tv-eligible.json', 'w') as fh:
        json.dump(res, fh, ensure_ascii=False, separators=(',', ':'))
    hrs = sum(r['s'] for r in keep)/3600
    print('tv-eligible: %d titles (%d other uploads of the same work collapsed), %.0f hours' % (len(keep), collapsed, hrs))
    print('  shapes:', dict(shaped))
    print('  not eligible:', dict(why.most_common(12)))
    print('  wrote %s (%.0f KB)' % (D+'tv-eligible.json', os.path.getsize(D+'tv-eligible.json')/1024))

if __name__ == '__main__':
    main()
