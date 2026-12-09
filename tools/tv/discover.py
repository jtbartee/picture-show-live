# -*- coding: utf-8 -*-
"""Catalogue-wide discovery for Picture Show Television (version 2).

Discovery answers "what is in the catalogue?" -- it is deliberately separate
from eligibility ("what may be broadcast?", tools/tv/rights.py). Every one of the
catalogue's programmes passes through here, whether or not it can ever be put
on the air, so the audit can account for all of them.

For every catalogue item it works out
  * the item's programmes, using the On Demand build's own grouping
    (tools/build.py: one programme per file stem, its other encodes being
    alternate encodings of the same programme, never separate programmes);
  * what each programme is: a film, a television episode, a short, a segment,
    a trailer/extra, or a long off-air recording (a "marathon");
  * for episodic material, which television series it belongs to, and its
    season, episode number and episode title, parsed from the file name, the
    item title and the folder it sits in.

Series identity is canonical and conservative:
  * names are normalised ("&" = "and", punctuation, a leading "The",
    "Dr." = "Doctor"), and names that differ only in spacing ("Dangermouse" /
    "Danger Mouse") are one series;
  * tools/tv/series-aliases.json maps known variant names onto one series
    ("Pete and Pete" -> "The Adventures of Pete & Pete"), each with a reason;
  * reboots are told apart by the years their uploads state: The Twilight Zone
    of 1959 and the one of 2002 are two series, not one;
  * the same episode arriving in several uploads (SxxEyy, or the same episode
    title) is one episode; the best-encoded, most-watched copy is kept and the
    rest are counted as duplicate episodes.

Nothing here fetches from the network; it reads the pipeline's local files.
"""
import json, os, re, sys, collections, unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

D = os.environ.get('DATA_DIR', os.path.join(HERE, '..', '..', 'data')) + os.sep

# ---------------------------------------------------------------- encodes
# (as tools/build.py and tools/tv/eligible.py rank and group them)
EXT_RE = re.compile(r'\.(mp4|m4v|webm|ogv)$', re.I)
DERIV_RE = re.compile(r'(\.ia|_(?:512|256|64)kb)$', re.I)
FMT_RANK = {'h.264 ia': 0, 'h.264': 1, '512kb mpeg4': 2, 'mpeg4': 3, 'webm': 4, 'ogg video': 90}

def vid_rank(c):
    f = str(c.get('f', '')).lower()
    base = FMT_RANK.get(f, 50)
    if c.get('o'): base += 20
    if f == 'ogg video' or str(c.get('n', '')).lower().endswith('.ogv'): base = 95
    return (base, -(c.get('h') or 0), c.get('s') or 0)

def prog_stem(name):
    s = EXT_RE.sub('', str(name))
    while True:
        s2 = DERIV_RE.sub('', s)
        if s2 == s: return s
        s = s2

def natkey(s):
    return [(0, int(t), '') if t.isdigit() else (1, 0, t) for t in re.split(r'(\d+)', s.lower()) if t != '']

def programmes(r):
    """[[best encode, ...alternate encodes], ...] in viewing order."""
    cands = [c for c in (r.get('c') or []) if c.get('n')]
    cands.sort(key=vid_rank)
    cands = [c for c in cands if vid_rank(c)[0] < 90]
    groups = {}
    for c in cands: groups.setdefault(prog_stem(c['n']).lower(), []).append(c)
    return [groups[k] for k in sorted(groups, key=natkey)]

def secs_of(c):
    try: v = float(c.get('len') or 0)
    except (TypeError, ValueError): return 0
    return int(round(v)) if 20 <= v <= 6 * 3600 else 0

def prog_secs(enc):
    for c in enc:
        s = secs_of(c)
        if s: return s
    return 0

# ---------------------------------------------------------------- text
def fold(s):
    s = unicodedata.normalize('NFKD', str(s))
    return ''.join(ch for ch in s if not unicodedata.combining(ch))

# release-name and print noise that says nothing about which programme a file is
TECH = re.compile(r'\b(?:\d{3,4}p|\d{3,4}x\d{3,4}|x\.?26[45]|h\.?26[45]|hevc|avc|xvid|divx|aac(?:\d\.\d)?|ac3|dd(?:\+|p)?\s?\d\.\d|'
                  r'dd\d?|\d\.\d|web-?dl|webrip|web|amzn|nf|dsnp|hulu|hmax|atvp|bluray|blu-ray|brrip|bdrip|dvdrip|dvd|hdtv|'
                  r'vhsrip|vhs|ld|laserdisc|remux|10bit|8bit|hdr|sdr|upscaled?|ai|superres|esrgan|denoised|restored|'
                  r'remastered|colou?ri[sz]ed|multi|audio|eng|english|dubbed|dub|subbed|subs?|repack|proper|internal|'
                  r'mp4|mkv|avi|m4v|iso|uncensored|hd|sd|fhd|uhd|4k)\b', re.I)
BRACKET = re.compile(r'\[[^\]]*\]|\{[^}]*\}')

def tidy(s):
    s = fold(s).replace('_', ' ')
    if s.count('.') >= 3 and s.count(' ') <= 2: s = s.replace('.', ' ')
    return re.sub(r'\s+', ' ', s).strip()

# ---------------------------------------------------------------- series names
SERIES_PREFIX = re.compile(r'^\s*(?:all (?:the )?(?:public domain )?|public domain |(?:hi|lo)-?def series|full vhs tape|full vhs|full tape|vhs|\[[^\]]*\]|\([^)]*\))\s*[:\-–]?\s*', re.I)
# where a series name stops in an item title
SERIES_CUT = re.compile(
    r'(?<![a-z])s\s?(?:\d{1,2}|(?:19|20)\d\d)\s?(?:e\s?\d{1,3}|ep\s?\d)|(?<![a-z0-9])s\d{1,2}(?![a-z0-9])|(?<!\d)\d{1,2}x ?\d{2,3}(?!\d)|\s+aka\b'
    r'|\b(?:the\s+)?(?:complete|entire|whole|full)\b|\b(?:tv|television)\s+(?:series|show|shows|episodes?)\b'
    r'|\bseasons?\b|\bseries\s*\d|\bvol(?:ume)?s?\.?\s*\d|\bdis[ck]s?\s*\d|\bepisodes?\b|\bep\.?\s*\d|\bchapters?\s*\d'
    r'|\bpart\s*\d|\b(?:box\s*set|boxset|collection|anthology|compilation|marathon|uncut|dvd|vhs|blu-?ray|iso|1080p|720p|480p|576p)\b'
    r'|[\[{(]', re.I)
TRAIL_NOISE = {'the', 'all', 'shorts', 'short', 'films', 'cartoon', 'cartoons', 'show', 'shows', 'tv', 'series', 'anime', 'hd', 'sd', 'english', 'eng',
               'dubbed', 'subbed', 'dub', 'sub', 'upscaled', 'remastered', 'restored', 'original', 'classic', 'from',
               'animated', 'and', 'with', 'of', 'in', 'on', 'plus', 'more', 'other', 'rare', 'lost', 'full', 'my', 'a',
               'version', 'edition', 'new', 'old', 'kids', 'children', 'childrens', 'program', 'programme'}
YEAR = re.compile(r'(?<!\d)((?:18[89]|19|20)\d\d)(?!\d)')

def series_name_of(title):
    """'The Adventures of Pete & Pete (1989) [Complete Series + Extras]' ->
    ('The Adventures of Pete & Pete', 1989). The year is one the title states
    right after the name, used to tell reboots apart; None when there is none."""
    t = tidy(title)
    t = re.sub(r'\s*\b(?:colori[sz]ed|colouri[sz]ed|uncensored|uncut|restored|remastered|upscaled)\b', '', t, flags=re.I)
    for _ in range(3): t = SERIES_PREFIX.sub('', t)
    m = SERIES_CUT.search(t)
    head = t[:m.start()] if m else t
    rest = t[m.start():] if m else ''
    year = None
    ym = re.match(r'\s*[(\[]?\s*((?:19|20)\d\d)', rest)
    if ym: year = int(ym.group(1))
    # a trailing year is a version mark: "The Twilight Zone 1959", "Doctor Who(2005)"
    tm = re.search(r'[\s(]((?:19|20)\d\d)\s*\)?\s*$', head)
    if tm and len(head[:tm.start()].strip()) >= 2:
        year = year or int(tm.group(1)); head = head[:tm.start()]
    head = re.split(r'\s+[-–—|]\s+', head)[0]
    # a star sets off a description: "Invader Zim ★ Award Winning Animation",
    # "Masters of Horror ☆ Mick Garris"; inside a name it stays ("Orange☆Road")
    parts = re.split(r'\s*★\s*|\s+☆(?:\s+|$)', head)
    if len(parts) > 1 and parts[0].strip() and ('★' in head or len(parts[0].split()) >= 2): head = parts[0]
    words = head.strip(' -–—:;,.|/!&+★☆').split()
    while words and words[-1].lower().strip('.:,-') in TRAIL_NOISE: words.pop()
    while words and words[0].lower() in ('full', 'complete', 'classic', 'rare', 'lost', 'vintage'): words.pop(0)
    name = ' '.join(words).strip(' -–—:;,.|/')
    name = re.sub(r'\s+public domain$', '', name, flags=re.I)
    return name, year

def series_key(name):
    k = fold(name).lower()
    k = k.replace('&', ' and ').replace('+', ' and ')
    k = re.sub(r"[’'`´]", '', k)
    k = re.sub(r'\bdr\b\.?', 'doctor', k)
    k = re.sub(r'\bmr\b\.?', 'mister', k)
    k = re.sub(r'\bvs\b\.?', 'versus', k)
    k = re.sub(r'[^a-z0-9]+', ' ', k).strip()
    k = re.sub(r'^the ', '', k)
    return k

def squash(key): return key.replace(' ', '')

ALIASES = {}
_al = json.load(open(os.path.join(HERE, 'series-aliases.json')))
for a, v in _al.get('aliases', {}).items():
    if not a.startswith('_'): ALIASES[series_key(a)] = series_key(v['to'])
PEOPLE = [re.compile(p, re.I) for p in _al.get('people', [])]
NOT_SERIES = {series_key(x) for x in _al.get('not_series', [])}

# ---------------------------------------------------------------- episodes
SXE = re.compile(r'(?<![a-z0-9])s(?:eason)?[\s._-]*(\d{1,2}|(?:19|20)\d\d)[\s._-]*(?:e|ep|episode)[\s._-]*(\d{1,3})'
                 r'(?:(?:-?e|-|&e?|\+e?)(\d{1,3}))?(?!\d)', re.I)
NXN = re.compile(r'(?<![\d.])(\d{1,2})x ?(\d{2,3})(?![\dp])', re.I)
SEASON_EP = re.compile(r'\bseason\s*(\d{1,2})\W{0,3}(?:episode|ep\.?)\s*(\d{1,3})\b', re.I)
FOLDER_SEASON = re.compile(r'(?:^|[\s_./-])(?:season|series|s)[\s._-]*(\d{1,2})(?![\d])', re.I)
ABS_EP = re.compile(r'(?:(?:\b(?:episode|ep|e|no|number)|#)\.?\s*#?\s*(\d{1,4})\b)|(?:^\s*#?(\d{1,3})\s*(?:[-._)]|\s+-\s+|\s{1,3}(?=[a-z])))', re.I)
EXTRA = re.compile(r'\b(?:trailers?|promos?|bumpers?|commercials?|adverts?|ads?|teasers?|previews?|intros?|opening|openings|'
                   r'closing|credits|title sequence|theme song|menu|featurettes?|behind the scenes|making of|interviews?|bonus|'
                   r'extras?|sample|bloopers?|gag reel|deleted scenes?|outtakes?|test footage|screen ?test|pilot presentation reel|'
                   r'sizzle reel|ident|station id|psa|storyboards?|scripts? and storyboards?)\b', re.I)
# for a whole item's own title, or a file inside a film: only words that cannot be
# a work's title ("Porky's Preview", "A Hollywood Extra" and "Opening of the Drill
# Hall" are films, not extras)
EXTRA_STRICT = re.compile(r'\b(?:trailers?|promos?|bumpers?|commercials?|adverts?|teasers?|tv spots?|featurettes?|behind the scenes|'
                          r'making of|bloopers?|gag reel|deleted scenes?|outtakes?|screen ?tests?|sizzle reel|station id|psa|'
                          r'title sequence|theme song|(?:opening|closing|end) credits)\b', re.I)
RECORDING = re.compile(r'\bmarathon\b|\b(?:off[- ]air|recording|recorded|broadcast|full tape|full vhs|vhs tape|tv tape|'
                       r'with commercials|w/ ?commercials|block|lineup|line-up|airing)\b', re.I)

def episode_info(label, folder, sname_key):
    """(season, episode, last_episode, episode_title) from one programme's file
    label; numbers are None when the label does not state them."""
    lab = tidy(label)
    s = e = e2 = None
    m = SXE.search(lab)
    if m: s, e = int(m.group(1)), int(m.group(2)); e2 = int(m.group(3)) if m.group(3) else None
    else:
        m = SEASON_EP.search(lab) or NXN.search(lab)
        if m: s, e = int(m.group(1)), int(m.group(2))
    if s is None and folder:
        fm = None
        for fm in FOLDER_SEASON.finditer(tidy(folder)): pass
        if fm: s = int(fm.group(1))
    rest = lab; before = ''
    if m: rest = lab[m.end():]; before = lab[:m.start()]
    if e is None:
        clean = TECH.sub(' ', BRACKET.sub(' ', lab))
        am = ABS_EP.search(clean)
        if am:
            v = int(am.group(1) or am.group(2))
            if not (1880 <= v <= 2030): e = v; rest = clean[am.end():]; before = clean[:am.start()]
        else:
            # a chapter number at the end: "THE PERILS OF PAULINE (1914) - 03"
            tm = re.search(r'\s[-–—]\s*(\d{1,3})\s*$', clean)
            if tm and not re.search(r'\bpart\s*$', clean[:tm.start()], re.I):
                e = int(tm.group(1)); rest = ''; before = clean[:tm.start()]
            elif sname_key:
                # a number straight after the series' name: "Les Vampires 01",
                # "les.vampires.1915.internal.part1" (a part, where nothing else names it)
                k = series_key(clean)
                if k.startswith(sname_key + ' '):
                    nm = re.match(r'^(?:(?:18|19|20)\d\d\s+)?(?:(?:internal|proper|repack)\s+)?(?:(?:part|pt|chapter|chap|episode|ep)\s*)?(\d{1,3})(?:\s+(.*))?$',
                                  k[len(sname_key) + 1:])
                    if nm and not (nm.group(2) and re.match(r'(?:part|pt)\b', k[len(sname_key) + 1:])):
                        e = int(nm.group(1)); before = ''
                        # the title is whatever follows the number in the label itself
                        pm = re.search(r'(?<!\d)0*%d(?!\d)' % e, lab)
                        rest = lab[pm.end():] if pm and nm.group(2) else ''
    t = _ep_title(rest, sname_key)
    # nothing after the number: the title may come before it ("Doctor Who: The Daleks Episode 1")
    # (only past a separator: in "Pete and Pete S1E3" what comes before is the series' name)
    if not t and before:
        parts = re.split(r'\s*[:|]\s+|\s+[-–—]\s+', before.strip())
        if len(parts) > 1: t = _ep_title(parts[-1], sname_key)
    return s, e, e2, t[:120]

def _ep_title(rest, sname_key):
    # the episode's own title: what is left once the series name, numbering and release noise are gone
    t = BRACKET.sub(' ', rest)
    # an upload's own labelling: a year in brackets, "-1" copy marks, and " - " segments
    # that repeat the series or describe the print ("Plane Crazy (1928) - Public Domain
    # Mickey Mouse-1", "... - Silent, English subtitles")
    t = re.sub(r'\((?!\s*(?:part|pt|chapter|ch|episode|ep)\b)[^)]*\)', ' ', t, flags=re.I)
    t = re.sub(r'(?<=[a-z])-\d{1,2}\s*$', '', t, flags=re.I)
    segs = re.split(r'\s+[-–—]\s+', t)
    if len(segs) > 1:
        def only_series(g):
            k = series_key(g)
            return bool(sname_key) and sname_key in k and not re.sub(r'\b(?:public domain|classic|cartoons?|the|a)\b', '', k.replace(sname_key, '')).strip()
        keep = [g for g in segs if not only_series(g) and
                not re.search(r'\b(?:public domain|silent|subtitles?|subtitled|english|restored|remastered|hd|colou?ri[sz]ed)\b', g, re.I)]
        if keep: t = ' - '.join(keep)
    t = re.split(r'\b(?:\d{3,4}p|x26[45]|h\.?26[45]|web-?dl|webrip|dvdrip|bdrip|bluray|hdtv|amzn|vhsrip)\b', t, flags=re.I)[0]
    t = re.sub(r'\((?:[^)]*\b(?:\d{3,4}p|dvd|vhs|web|rip|x26[45]|edge\d*|upscale|aired)\b[^)]*)\)', ' ', t, flags=re.I)
    t = re.sub(r'^\W+|[^\w)]+$', '', t)
    if sname_key:
        tk = series_key(t)
        if tk.startswith(sname_key + ' '):
            # drop as many leading words as the series name has ("The" aside)
            w = t.split()
            if w and w[0].lower() == 'the' and not sname_key.startswith('the '): w = w[1:]
            t = ' '.join(w[len(sname_key.split()):])
        elif tk == sname_key: t = ''
    t = re.sub(r'^(?:[-–:.|,\s"“]|\b(?:ep(?:isode)?|e|no|number)\.?\s*\d+\b|#\s*\d+\b)+', '', t, flags=re.I).strip(' -–:.|,"“”')
    t = re.sub(r'^[A-Z]{2,4}\s+-\s+', '', t)
    return t

# ---------------------------------------------------------------- the audit's vocabulary
TV_COLLECTIONS = {'saturdaymorningcartoons', 'classic_tv', 'classic_tv_1980s', 'classic_tv_1990s', 'gameshows',
                  '@oasisarcade', 'handpicked', 'television', 'television_inbox', 'vhstvshows', 'childrenstelevision',
                  'anime', 'anime_miscellaneous', 'animepacks', 'anime-series', 'animefansubs', 'fansubmarine',
                  'animecollection_pokemon', 'georgesretrochannel', 'louisbbcvhs'}
TV_CATS = {'television', 'satmorning', 'classictv', 'tv80s', 'tv90s', 'gameshows', 'completeseries'}
KIDS_COLLECTIONS = {'childrenstelevision', 'vhskids', 'saturdaymorningcartoons'}
ANIME_COLLECTIONS = {'anime', 'anime_miscellaneous', 'animepacks', 'anime-series', 'animefansubs', 'fansubmarine',
                     'animecollection_pokemon'}
MUSIC_COLLECTIONS = {'vhsconcerts_music'}
ADULT_TAGS = {'exploitation'}
EDU = re.compile(r'\b(?:educational|education|instructional|classroom|lesson|science series|learning|reading rainbow|'
                 r'sesame street|mister rogers|bill nye|magic school bus|3-2-1 contact|square one|electric company|'
                 r'schoolhouse rock|encyclopaedia britannica|coronet|how to|training film)\b', re.I)
MUSICT = re.compile(r'\b(?:music video|concert|live (?:at|in)|in concert|unplugged|mtv|tour|songs?|band|orchestra|opera|jazz|'
                    r'rock and roll|top of the pops|soul train|american bandstand|kraftwerk)\b', re.I)
COMMERCIAL = re.compile(r'\b(?:commercials?|adverts?|advertisements?|ads)\b', re.I)

EP_NOISE = re.compile(r'(?:[\s_-]*(?:-\s*)?(?:video dailymotion|dailymotion|youtube|b98\.?tv|\d{3,4}p|hd|hq|4k|uhd|sd|'
                      r'ai[\s-]*(?:enhanced|upscaled?|restored)|remaster(?:ed)?|restored|upscaled?|colou?ri[sz]ed|in colou?r|colou?r|'
                      r'b ?& ?w|(?:18|19|20)\d\d|\((?!\s*(?:part|pt|chapter|ch|episode|ep)\b)[^)]*\)?|\[[^\]]*\]?))+\s*$', re.I)

def clean_ep_title(t):
    """An episode title without the upload's labelling: 'Plane Crazy _ B98.TV',
    'Wild Waves 1929 HD (colorized)' and 'The Opry House(1929' are 'Plane Crazy',
    'Wild Waves' and 'The Opry House'. A title that is nothing but labelling
    ('1963-colorized') is no title: the guide shows the episode number."""
    if not t: return t
    c = EP_NOISE.sub('', t.replace('_', ' ')).strip(' -–—:;,.|')
    c = re.sub(r'^(?:(?:18|19|20)\d\d(?:[-.]\d\d){0,2})\s+', '', c)
    return c if len(c) >= 2 else ''


def episode_title_key(t):
    """Episode titles compared across uploads: 'X=Why' is 'X Equals Why',
    "O' Christmas Pete" is 'Oh Christmas Pete', a leading article is ignored."""
    k = series_key(t.replace('=', ' equals '))
    k = re.sub(r'^(?:a|an) ', '', k)
    return re.sub(r'\bo\b', 'oh', k)


def similar_title(a, b):
    a = set(re.sub(r'^(?:a|an) ', '', series_key(a)).split()); b = set(re.sub(r'^(?:a|an) ', '', series_key(b)).split())
    if not a or not b: return True
    return len(a & b) / min(len(a), len(b)) >= 0.75

HASHY = re.compile(r'(?=\w*\d)(?=\w*[a-z])(?=\w*[A-Z])\w{9,}|\b[A-Za-z0-9]{24,}\b')
def meaningful(name, ident=''):
    """False for a name that is an upload id or a hash ('trPezBHZfG8M2mBu7...'), or has no word in it."""
    if not name or HASHY.search(name): return False
    words = name.split()
    if ident and squash(series_key(name)) == re.sub(r'[^a-z0-9]', '', ident.lower()) and len(words) <= 3 and not ALIASES.get(series_key(name)):
        return False                      # the uploader left the identifier as the title
    if len(words) == 1 and not ALIASES.get(series_key(name)):
        w = words[0]
        if re.search(r'\d', w) and re.search(r'[a-z]', w, re.I) and len(w) <= 12: return False   # 'Ss1tk', 'Op1', 'Rmd23.1b'
        if len(w) <= 6 and (w.islower() or w.isupper()) and not w.isdigit(): return False          # 'meta', 'INDEX'
        if not re.search(r'[aeiouy]', w, re.I): return False                                      # 'Kmdr'
    k = series_key(name)
    if len(re.sub(r'[^a-z]', '', k)) < 2: return False
    if re.fullmatch(r'(?:img|mvi|vid|dsc|mov|clip|video|file|track|title|vts)\s*\d+.*', k): return False
    return True

def label_key(label):
    n, _ = series_name_of(label)
    k = series_key(n)
    return k if meaningful(n) and not re.match(r'^\d', k) else ''

DISC_SET = re.compile(r'\bISOs?\b|\b\d-disc\b|\b\d-dvd\b|disc set|dvd set|\bdvd is\b|\b(?:blu-?ray|dvd) (?:and dvd )?set\b', re.I)
DUMP = re.compile(r'\braw recordings\b|\byoutube (?:channel|backup)|\bchannel (?:archive|backup|dump)\b|\bbackup #?\d|'
                  r'\bbox of broadcasts\b|\barchive: \d|\brecordings? \d{4}\b|\ball (?:kids )?videos\b|\bvideo dump\b|\bmixed tapes?\b', re.I)

def decade(y): return (y // 10) * 10 if y and 1880 <= y <= 2030 else None


def discover(progress=True):
    """Run discovery over the whole catalogue. Returns a dict with
    items, programmes (compact), series and counters. Memory-conscious:
    cands.jsonl is streamed and each programme kept as a small tuple."""
    cat = json.load(open(D + 'cinema-data.json'))
    cats = [c[0] for c in cat['cats']]
    films = cat['films']
    ids = {f[0]: i for i, f in enumerate(films)}
    meta = {}
    for f in json.load(open(D + 'all_films.json')):
        fid = f['identifier']
        if fid not in ids: continue
        col = f.get('collection') or []
        if isinstance(col, str): col = [col]
        lang = f.get('language') or []
        if isinstance(lang, str): lang = [lang]
        lic = f.get('licenseurl') or ''
        if isinstance(lic, list): lic = lic[0] if lic else ''
        cr = f.get('creator') or ''
        if isinstance(cr, list): cr = '; '.join(str(x) for x in cr)
        meta[fid] = (tuple(col), tuple(str(l).lower()[:12] for l in lang[:3]), str(lic), str(cr)[:200])

    items = [None] * len(films)
    progs_total = 0
    with open(D + 'cands.jsonl') as fh:
        for line in fh:
            try: r = json.loads(line)
            except ValueError: continue
            i = ids.get(r.get('id'))
            if i is None or items[i] is not None: continue
            ps = programmes(r)
            out = []
            for enc in ps:
                n = enc[0]['n']
                out.append((n, [c['n'] for c in enc[1:3]], prog_secs(enc), len(enc) - 1, bool(enc[0].get('o'))))
            items[i] = out
            progs_total += len(out)
    if progress: print('discover: %d items read, %d programmes' % (len(films), progs_total), file=sys.stderr)
    return analyse(cat, cats, films, meta, items)


def analyse(cat, cats, films, meta, items):
    C = collections.Counter
    counts = {'by_form': C(), 'by_kind': C(), 'by_decade': C(), 'by_language': C(), 'by_genre': C(),
              'duration': C(), 'playable': C(), 'dup_encodings': 0, 'catalogue_titles': len(films),
              'catalogue_programmes': 0, 'audience': C()}
    item_rows = []          # per item: dict
    raw_series = collections.defaultdict(list)   # key -> [(item index, name, year)]
    # ---- pass 1: each item's form and its candidate series name
    for i, f in enumerate(films):
        fid, title, video, year, dl, secs, cs, creator, alts, eps = f
        ps = items[i]
        if ps is None: ps = []                                   # resolved upload with no readable record
        col, lang, lic, mcreator = meta.get(fid, ((), (), '', ''))
        ck = {cats[c] for c in cs if c < len(cats)}
        n_catalogue = eps if eps else 1
        counts['catalogue_programmes'] += n_catalogue
        tvish = bool(set(col) & TV_COLLECTIONS) or bool(ck & TV_CATS) or 'anime' in ck
        sname, syear = series_name_of(title)
        skey = series_key(sname)
        skey = ALIASES.get(skey, skey)
        episodic_files = sum(1 for p in ps if SXE.search(tidy(p[0])) or NXN.search(tidy(p[0])))
        title_ep = bool(SXE.search(tidy(title)) or NXN.search(tidy(title)) or re.search(r'\bepisode\s*\d', title, re.I))
        lens = [p[2] for p in ps]
        total = sum(lens)
        if not ps: form = 'no-playable-media'
        elif DISC_SET.search(title): form = 'disc-image'
        elif len(ps) == 1:
            s = lens[0]
            if title_ep and tvish: form = 'episode'
            elif title_ep and s and s < 75 * 60: form = 'episode'
            elif RECORDING.search(title) and s >= 75 * 60 and tvish: form = 'recording'
            elif s >= 40 * 60: form = 'film'
            elif s and s < 15 * 60: form = 'short'
            elif tvish: form = 'episode'
            else: form = 'short' if s else 'unknown-duration'
        else:
            mx = max(lens) if lens else 0
            if not (tvish or episodic_files >= 2 or 'completeseries' in ck) and mx >= 40 * 60 and mx >= total / 2: form = 'film'
            elif not (tvish or episodic_files >= 2) and len(ps) <= 4 and total >= 40 * 60 and all(
                    re.search(r'\b(?:part|reel|cd|disc)\s*\d', p[0], re.I) for p in ps): form = 'film-in-parts'
            elif tvish or episodic_files >= 2 or 'completeseries' in ck: form = 'series-run'
            else: form = 'anthology'
        if form == 'episode' and len(ps) == 1:
            sname = re.split(r'\s*[:|;]\s|\s[-–—]\s|\s\(|,\s|\s#\d', sname)[0].strip()
            skey = ALIASES.get(series_key(sname), series_key(sname))
        if form == 'series-run' and len(ps) >= 6:
            # distinct files only: copies of one cartoon ("Plane Crazy-1", "-2") are not other shows
            labels = {re.sub(r'(?:[-_ ]\d{1,2})?(?:\.ia)?\.\w{2,4}$', '', p[0].rpartition('/')[2]).lower() for p in ps}
            lk = C(label_key(l) for l in labels)
            other = {k: v for k, v in lk.items() if k and v >= 2 and not (k.startswith(skey) or skey.startswith(k))}
            if len(other) >= 3 and sum(other.values()) >= 0.3 * len(ps): form = 'compilation'
        if form in ('series-run', 'episode') and not meaningful(sname, fid): form += '-unresolved'
        if form == 'series-run' and DUMP.search(title): form = 'compilation'
        # "Saturday Morning Commercials", "Movie Trailers 1950s": a reel of extras, not a series
        if form == 'series-run' and EXTRA_STRICT.search(sname): form = 'compilation'
        is_person = any(p.search(sname) for p in PEOPLE) or (mcreator and series_key(mcreator.split(',')[0]) == skey and len(skey) > 3)
        row = {'i': i, 'id': fid, 'title': title, 'year': year, 'dl': dl, 'cats': ck, 'col': col, 'lang': lang, 'lic': lic,
               'creator': creator or mcreator, 'form': form, 'sname': sname, 'skey': skey, 'syear': syear,
               'tvish': tvish, 'person': is_person, 'n': len(ps)}
        item_rows.append(row)
        counts['by_form'][form] += 1
        if form in ('series-run', 'episode') and skey and len(skey) >= 2 and skey not in NOT_SERIES and not is_person:
            raw_series[skey].append(i)

    # ---- pass 1b: "Series: Episode" / "Series - Episode" titles that recur across
    # many single uploads (The Big Picture: The Korean War, Krazy Kat - Bugologist)
    prefix = collections.defaultdict(list)
    for row in item_rows:
        if row['form'] not in ('short', 'episode', 'film') or row['skey'] in raw_series: continue
        m = re.match(r'^\s*(.{3,60}?)\s*(?::|\s[-–—]\s)\s*(\S.{2,})$', tidy(row['title']))
        if not m: continue
        name = re.sub(r'\s*\((?:19|20)\d\d\)\s*$', '', m.group(1)).strip()
        k = ALIASES.get(series_key(name), series_key(name))
        if not k or len(k) < 3 or k in NOT_SERIES or YEAR.fullmatch(k) or k.isdigit(): continue
        if any(p.search(name) for p in PEOPLE): continue
        prefix[k].append((row['i'], name))
    for k, lst in prefix.items():
        distinct = {series_key(tidy(item_rows[i]['title'])) for i, _ in lst}
        if len(lst) >= 3 and len(distinct) >= 3:
            for i, name in lst:
                item_rows[i]['skey'] = k; item_rows[i]['sname'] = name
                if item_rows[i]['form'] in ('short', 'film'): item_rows[i]['form'] = 'episode'
                raw_series[k].append(i)
    # names that differ only in spacing are one series ("Dangermouse")
    sq = collections.defaultdict(list)
    for k in raw_series: sq[squash(k)].append(k)
    for ks in sq.values():
        if len(ks) > 1:
            main = max(ks, key=lambda k: len(raw_series[k]))
            for k in ks:
                if k != main:
                    for i in raw_series.pop(k): item_rows[i]['skey'] = main; raw_series[main].append(i)

    # ---- pass 2: versions (reboots) -- cluster the years the uploads state
    series = {}
    for k, idxs in raw_series.items():
        yrs = sorted({item_rows[i]['syear'] for i in idxs if item_rows[i]['syear']})
        clusters = []
        for y in yrs:
            if clusters and y - clusters[-1][-1] <= 8: clusters[-1].append(y)
            else: clusters.append([y])
        def cl_of(y):
            for ci, c in enumerate(clusters):
                if c[0] <= y <= c[-1]: return ci
            return None
        groups = collections.defaultdict(list)
        if len(clusters) <= 1:
            groups[None] = list(idxs)
        else:
            sizes = C()
            for i in idxs:
                ci = cl_of(item_rows[i]['syear']) if item_rows[i]['syear'] else None
                if ci is not None: sizes[ci] += item_rows[i]['n']
            main = sizes.most_common(1)[0][0]
            def file_year(i):
                # a title without a year: the year most of its file names state
                ys = C(int(m.group(1)) for pr in items[i] for m in [YEAR.search(pr[0].rpartition('/')[2])] if m)
                y, n = ys.most_common(1)[0] if ys else (None, 0)
                return y if n >= max(2, len(items[i]) // 2) else None
            for i in idxs:
                y = item_rows[i]['syear'] or file_year(i)
                ci = cl_of(y) if y else None
                groups[main if ci is None else ci].append(i)
        for ci, members in groups.items():
            sid = k if (ci is None or len(groups) == 1) else '%s~%d' % (k, clusters[ci][0])
            series[sid] = {'id': sid, 'key': k, 'version': None if ci is None or len(groups) == 1 else clusters[ci][0],
                           'items': sorted(set(members))}
    est = sorted((s['key'] for s in series.values() if len(s['items']) >= 3 and len(s['key']) >= 6), key=len, reverse=True)
    for sid in [x for x, s in series.items() if len(s['items']) == 1 and s['version'] is None]:
        s = series[sid]
        for k in est:
            if sid.startswith(k + ' ') and re.match(r'(?:\d|episode\b|ep\b|part\b|no\b)', sid[len(k) + 1:]) and k in series:
                series[k]['items'] = sorted(set(series[k]['items']) | set(s['items']))
                for i in s['items']: item_rows[i]['skey'] = k
                del series[sid]; break
    for s in series.values():
        for i in s['items']: item_rows[i]['sid'] = s['id']

    # an episode file inside one series' upload that names another known series
    # ("89 - Count Duckula - Town Hall Terrors" in a Danger Mouse upload)
    known = {s['key']: s['id'] for s in series.values() if s['version'] is None}

    # ---- pass 3: every programme
    prog_rows = []            # (item index, prog index, kind, sid, season, ep, ep2, eptitle, secs)
    dur = counts['duration']; play = counts['playable']
    for row in item_rows:
        i = row['i']; ps = items[i] or []
        f = films[i]
        sid = row.get('sid'); skey = row['skey'] if sid else ''
        for j, (name, alts, secs, ndup, orig) in enumerate(ps):
            counts['dup_encodings'] += ndup
            folder, _, base = name.rpartition('/')
            lab = EXT_RE.sub('', prog_stem(base))
            kind = None
            if secs <= 0: dur['missing'] += 1
            elif secs < 60: dur['under-a-minute'] += 1
            else: dur['reliable'] += 1
            play['playable'] += 1
            if row['form'] in ('series-run', 'episode') and sid:
                own_sid, own_key = sid, skey
                pm = re.match(r'^\s*\d{1,3}\s*[-.]\s*(.{3,40}?)\s+-\s+', tidy(lab))
                if pm:
                    ok = ALIASES.get(series_key(pm.group(1)), series_key(pm.group(1)))
                    if ok in known and ok != skey: own_sid, own_key = known[ok], ok
                if len(ps) > 1:
                    s, e, e2, et = episode_info(lab, folder, own_key)
                else:
                    # one file: the item's title names the episode better than the file does;
                    # the file name is used for the numbers when the title has none
                    s, e, e2, et = episode_info(row['title'], '', own_key)
                    if e is None:
                        s2, e_2, e22, et2 = episode_info(lab, folder, own_key)
                        if e_2 is not None: s, e, e2, et = s2, e_2, e22, et or et2
                if (EXTRA if len(ps) > 1 else EXTRA_STRICT).search(lab) and not (s and e):
                    kind = 'extra'
                elif secs and secs < 5 * 60 and not (s and e):
                    kind = 'segment'
                elif RECORDING.search(lab + ' ' + (row['title'] if len(ps) == 1 else '')) and secs >= 75 * 60:
                    kind = 'recording'
                elif secs >= 75 * 60 and not (s and e) and len(ps) > 1:
                    kind = 'special'          # a TV movie or feature inside a series upload ("Doug's 1st Movie")
                else:
                    kind = 'episode'
                prog_rows.append((i, j, kind, own_sid, s, e, e2, clean_ep_title(et), secs))
            else:
                form = row['form']
                if form in ('film', 'film-in-parts'):
                    kind = 'film' if j == 0 or form == 'film-in-parts' else ('extra' if (EXTRA_STRICT.search(lab) or secs < 20 * 60) else 'film')
                elif form == 'anthology':
                    kind = 'extra' if EXTRA_STRICT.search(lab) else ('short' if secs < 40 * 60 else 'film')
                elif form == 'short': kind = 'extra' if EXTRA_STRICT.search(row['title']) else 'short'
                elif form == 'disc-image': kind = 'disc-image'
                elif form == 'recording': kind = 'recording'
                elif form.startswith(('series-run', 'episode')):
                    kind = 'extra' if EXTRA.search(lab) else 'episode-unresolved'
                elif form == 'compilation': kind = 'compilation'
                else: kind = form
                prog_rows.append((i, j, kind, None, None, None, None, '', secs))
    counts['catalogue_programmes_read'] = len(prog_rows)

    # ---- pass 4: each series' unique episodes
    by_sid = collections.defaultdict(list)
    for k, pr in enumerate(prog_rows):
        if pr[3]: by_sid[pr[3]].append(k)
    dup_episode = set()
    dup_of = {}            # a duplicate episode -> the copy kept
    for sid, ks in by_sid.items():
        s = series[sid]
        # A series of short cartoons (Private Snafu runs three to five minutes) is all
        # "segments" by length alone: where short files are most of the series, or its
        # episodes are short anyway, they are its episodes.
        segs = [k for k in ks if prog_rows[k][2] == 'segment']
        if segs:
            long_eps = [prog_rows[k][8] for k in ks if prog_rows[k][2] == 'episode']
            if len(segs) >= len(long_eps) or (long_eps and sorted(long_eps)[len(long_eps) // 2] < 8 * 60):
                for k in segs:
                    if prog_rows[k][8] >= 60: prog_rows[k] = prog_rows[k][:2] + ('episode',) + prog_rows[k][3:]
        eps = [k for k in ks if prog_rows[k][2] == 'episode']
        # In a series whose episodes are numbered, an unnumbered file of a
        # different length is a panel, a clip or a special, not an episode.
        nums = [prog_rows[k] for k in eps if prog_rows[k][5] is not None]
        if len(nums) >= 4 and len(nums) >= 0.8 * len(eps):
            med = sorted(p[8] for p in nums)[len(nums) // 2]
            odd = [k for k in eps if prog_rows[k][5] is None and abs(prog_rows[k][8] - med) > med * 0.25]
            for k in odd: prog_rows[k] = prog_rows[k][:2] + ('extra',) + prog_rows[k][3:]
            eps = [k for k in eps if k not in set(odd)]
        # rank copies: numbered first, then the most-downloaded upload, then the encode
        # an upload that numbers more of the run (and keeps the specials apart
        # as season 0) is the better reference for the order
        per_item = collections.Counter(prog_rows[k][0] for k in eps if prog_rows[k][4] is not None and prog_rows[k][5] is not None)
        s0_item = {prog_rows[k][0] for k in eps if prog_rows[k][4] == 0 and prog_rows[k][5] is not None}
        # Among unnumbered copies, one whose file states its year is the better documented.
        def rank(k):
            pr = prog_rows[k]; row = item_rows[pr[0]]
            numbered = pr[4] is not None and pr[5] is not None
            dated = bool(YEAR.search(items[pr[0]][pr[1]][0].rpartition('/')[2]))
            return (0 if numbered else 1, (0 if pr[0] in s0_item else 1) if numbered else 0,
                    -per_item[pr[0]] if numbered else 0, 0 if dated else 1, -row['dl'], pr[0], pr[1])
        eps.sort(key=rank)
        seen = {}; uniq = []
        numbered = [k for k in eps if prog_rows[k][4] is not None and prog_rows[k][5] is not None]
        numbered_titles = {}
        for k in eps:
            pr = prog_rows[k]
            keys = []
            if pr[4] is not None and pr[5] is not None: keys.append(('se', pr[4], pr[5]))
            tk = episode_title_key(pr[7]) if pr[7] else ''
            if tk and len(tk) >= 4 and not re.fullmatch(r'(?:part|episode|chapter)?\s*\d+', tk): keys.append(('t', tk))
            if pr[5] is not None and pr[4] is None: keys.append(('abs', pr[0], pr[5], pr[6])); keys.append(('absx', pr[5], pr[6]))
            if not keys: keys.append(('file', pr[0], pr[1]))
            hit = None
            for x in keys:
                if x not in seen: continue
                h = prog_rows[seen[x]]
                if x[0] == 'se':
                    # the same numbered slot with a different title is not a copy
                    if h[7] and pr[7] and not similar_title(h[7], pr[7]): continue
                elif x[0] == 'absx':
                    # the same absolute number in another upload is the same episode only
                    # when the running times agree ("Les Vampires 01" and "Episode 1 - The Severed Head")
                    # (a silent serial runs at different speeds in different transfers, so where
                    # no title contradicts it a fifth either way still agrees)
                    agree = not h[7] or not pr[7] or similar_title(h[7], pr[7])
                    if h[0] == pr[0] or abs(h[8] - pr[8]) > max(30, h[8] * (0.2 if agree else 0.04)): continue
                elif x[0] == 't' and pr[4] is not None and pr[5] is not None and h[4] is not None and h[5] is not None:
                    # matched on title alone, but both are numbered: a copy only when the
                    # numbering comes from another upload and the running times agree
                    # (titles repeat in a long run: The Bill has two "Suspects")
                    if h[0] == pr[0] or abs(h[8] - pr[8]) > max(30, h[8] * 0.06): continue
                hit = seen[x]; break
            if hit is not None:
                dup_episode.add(k); dup_of[k] = hit; continue
            for x in keys: seen[x] = k
            uniq.append(k)
        s['episodes'] = uniq
        s['dup_episodes'] = len(eps) - len(uniq)
        s['segments'] = sum(1 for k in ks if prog_rows[k][2] == 'segment')
        s['extras'] = sum(1 for k in ks if prog_rows[k][2] in ('extra',))
        s['specials'] = [k for k in ks if prog_rows[k][2] == 'special']
        s['recordings'] = sum(1 for k in ks if prog_rows[k][2] == 'recording')

    # ---- series descriptions
    for sid, s in series.items():
        rows = [item_rows[i] for i in s['items']]
        names = C()
        for r in rows: names[r['sname']] += 1 + r['dl'] / 1e6
        # the display name: the commonest spelling, preferring one with "&" over "and" when both are used
        best = names.most_common()
        name = best[0][0] if best else sid
        amp = [n for n, _ in best if '&' in n and series_key(n) == series_key(name)]
        if amp: name = amp[0]
        al = _al.get('aliases', {})
        for a, v in al.items():
            if not a.startswith('_') and series_key(v['to']) == s['key'] and v.get('display'): name = v['display']
        name = name.strip('"“”«»').strip()
        if name.isupper() or name.islower(): name = smart_case(name)
        if s['version']: name = '%s (%d)' % (name, s['version'])
        s['name'] = name
        ck = set().union(*[r['cats'] for r in rows]) if rows else set()
        cols = set().union(*[set(r['col']) for r in rows]) if rows else set()
        s['cats'] = ck; s['cols'] = cols
        yrs = [r['syear'] or r['year'] for r in rows if (r['syear'] or r['year'])]
        s['year'] = s['version'] or (min(yrs) if yrs else None)
        eps = s['episodes']
        s['runtime'] = sum(prog_rows[k][8] for k in eps)
        seasons = collections.defaultdict(set)
        for k in eps:
            pr = prog_rows[k]
            if pr[4] is not None and pr[5] is not None:
                seasons[pr[4]].add(pr[5])
                if pr[6] and pr[6] > pr[5]: seasons[pr[4]].update(range(pr[5], pr[6] + 1))
        s['seasons'] = {k: sorted(v) for k, v in sorted(seasons.items())}
        numbered = sum(1 for k in eps if prog_rows[k][4] is not None and prog_rows[k][5] is not None)
        s['numbered'] = numbered
        if not eps: comp = 'no-episodes'
        elif numbered < len(eps) * 0.8: comp = 'unknown'
        else:
            gaps = any(v[0] > 1 or len(v) != v[-1] - v[0] + 1 for v in s['seasons'].values())
            comp = 'gaps-in-numbering' if gaps else 'no-gaps-observed'
        s['completeness'] = comp
        # kind and audience, from the shelves and genre keys the catalogue already holds
        if 'anime' in ck or cols & ANIME_COLLECTIONS: kind = 'anime'
        elif 'animation' in ck or 'satmorning' in ck: kind = 'animated'
        elif 'gameshows' in ck: kind = 'game-show'
        elif 'documentary' in ck: kind = 'documentary'
        elif 'serial' in ck: kind = 'serial'
        else: kind = 'live-action'
        feats = [k for k in eps if prog_rows[k][8] >= 40 * 60]
        own_years = {int(m.group(1)) for k in eps for m in [re.search(r'[(\[\s_-]((?:18|19|20)\d\d)[)\]\s_.-]', items[prog_rows[k][0]][prog_rows[k][1]][0])] if m}
        if eps and len(feats) >= 0.6 * len(eps) and len(own_years) >= 3 and kind != 'serial': kind = 'film-anthology'
        s['kind'] = kind
        s['tv'] = any(r['tvish'] for r in rows) or any(r['form'] == 'series-run' for r in rows)
        if cols & KIDS_COLLECTIONS or ('family' in ck and not (ck & {'horror', 'exploitation', 'crime', 'thriller'})):
            aud = 'kids-family'
        elif ck & {'exploitation'}: aud = 'adult'
        else: aud = 'general'
        s['audience'] = aud
        s['educational'] = bool(EDU.search(s['name']))
    return {'cat': cat, 'cats': cats, 'films': films, 'items': items, 'item_rows': item_rows, 'prog_rows': prog_rows,
            'series': series, 'counts': counts, 'dup_episode': dup_episode, 'dup_of': dup_of}


SMALL = {'a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'by', 'from', 'with', 'vs'}
def smart_case(t):
    ws = t.lower().split()
    return ' '.join(w if (i and w in SMALL) else w[:1].upper() + w[1:] for i, w in enumerate(ws))


if __name__ == '__main__':
    R = discover()
    S = R['series']
    print('series discovered:', len(S))
    big = sorted(S.values(), key=lambda s: -len(s['episodes']))[:40]
    for s in big: print('  %-50s eps %4d dup %4d seasons %s %s' % (s['name'][:50], len(s['episodes']), s['dup_episodes'], len(s['seasons']), s['completeness']))
    print(dict(R['counts']['by_form']))
