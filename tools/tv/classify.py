# -*- coding: utf-8 -*-
"""Content classification for the TV Guide: what each catalogue item is, and
which items are mature cinema.

    python3 tools/tv/classify.py      (after eligible.py; needs data/all_films.json
                                       and data/all_desc.json -- see tools/README.md)

Writes data/tv-classes.json.gz, which is committed so a fresh clone can rebuild
the channel manifest without the pipeline intermediates. For every item the TV
Guide may schedule it records

  * a score from 0 to 1 for each guide category the item belongs to
    (animation, comedy, science fiction, ...), and
  * for mature cinema only, a tier and the signals that put it there.

The scores combine several kinds of metadata, never one keyword in isolation:

  - the On Demand catalogue's own genre keys (tools/taxonomy.py)       weight 1.0
  - the Archive collection the item was filed in                        weight 0.9
  - the lead sentence of its description ("... is a 1968 animated
    comedy television series")                                          weight 0.9
  - its Archive subject tags (lists of 20+ tags count for less)         weight 0.8
  - series discovery's kind and audience (tools/tv/discover.py)         applied by
    build-tv.mjs to every episode of the series

build-tv.mjs averages the item scores over a channel's programming to decide
which categories the channel appears under (docs/TV.md, "Categories").

Mature cinema is classified separately and conservatively: an item is mature
only with at least two points of evidence (a genre subject such as "erotic
drama" or "sexploitation", a documented X or NC-17 rating, an adults-only
collection, a documented work in tools/tv/mature-works.json ...). Incidental
words ("sex education", "Victor Mature", "adult swim", "nudity" alone) never
suffice. Anything suggesting minors, non-consent or exploitation is excluded
outright, and explicit pornography is its own tier, kept off the public
network's Adult channel (it is classified so a private home library can handle
it separately). Nothing here fetches from the network.
"""
import gzip, json, os, re, sys, collections, html

HERE = os.path.dirname(os.path.abspath(__file__))
D = os.environ.get('DATA_DIR', os.path.join(HERE, '..', '..', 'data')) + os.sep

# ---------------------------------------------------------------- categories
# On Demand genre keys -> guide categories (with a weight below 1 where the key
# is only suggestive: "Saturday Morning Cartoons" is mostly, not only, cartoons)
CAT_MAP = {
    'animation': {'anim': 1}, 'anime': {'anime': 1, 'anim': 1}, 'satmorning': {'anim': .7, 'family': .7},
    'family': {'family': 1}, 'comedy': {'comedy': 1}, 'silentcomedy': {'comedy': 1, 'classic': 1},
    'scifi': {'scifi': 1}, 'horror': {'horror': 1}, 'fantasy': {'fantasy': 1}, 'action': {'action': 1},
    'adventure': {'adventure': 1}, 'drama': {'drama': 1}, 'mystery': {'mystery': 1}, 'thriller': {'mystery': .6},
    'crime': {'crime': 1}, 'noir': {'crime': 1, 'mystery': .6}, 'western': {'western': 1},
    'documentary': {'doc': 1}, 'musical': {'arts': 1}, 'experimental': {'arts': .8},
    'silent': {'classic': 1}, 'precode': {'classic': 1}, 'pioneers': {'classic': 1}, 'povertyrow': {'classic': 1},
    'ephemeral': {'edu': .8}, 'govfilm': {'edu': .6, 'doc': .5},
    'tv80s': {'eras': 1}, 'tv90s': {'eras': 1}, 'classictv': {'eras': .8}, 'homevideo': {'eras': .6},
}
WORLD = ['german', 'french', 'soviet', 'italian', 'nordic', 'japanese', 'spanish', 'dutch', 'eastereuro', 'eastchina',
         'argentine', 'brazil', 'greek', 'mexican', 'hindi', 'turkish', 'british']
for w in WORLD: CAT_MAP[w] = {'world': 1}

COLLECTIONS = {
    'anime': {'anime': 1, 'anim': 1}, 'anime_miscellaneous': {'anime': 1, 'anim': 1}, 'animepacks': {'anime': 1, 'anim': 1},
    'fansubmarine': {'anime': .9, 'anim': .9}, 'animefansubs': {'anime': 1, 'anim': 1}, 'anime-series': {'anime': 1, 'anim': 1},
    'animecollection_pokemon': {'anime': 1, 'anim': 1, 'family': .8},
    'saturdaymorningcartoons': {'anim': .9, 'family': .8}, 'animationandcartoons': {'anim': 1}, 'animation_unsorted': {'anim': 1},
    'vhskids': {'family': .9}, 'childrenstelevision': {'family': 1},
    'vhsconcerts_music': {'arts': 1}, 'SciFi_Horror': {'scifi': .6, 'horror': .6},
    'classic_tv_1980s': {'eras': 1}, 'classic_tv_1990s': {'eras': 1},
}

# words in subject tags and in a description's lead sentence
WORDS = [
    ('anime', r'\banime\b|\bjapanese animation\b'),
    ('anim', r'\banimat(?:ed|ion)\b|\bcartoons?\b|\banime\b|\bstop[- ]motion\b|\bclaymation\b|\bclay animation\b|\bpuppetoons?\b|'
             r'\banimad[ao]s?\b|\banimaci[oó]n\b|\bdibujos animados\b|\bdessins? animés?\b|\bzeichentrick\b'),
    ('comedy', r'\bcomed(?:y|ies)\b|\bsitcoms?\b|\bslapstick\b|\bcomedia\b|\bcomédie\b|\bkomödie\b'),
    ('scifi', r'\bscience[- ]fiction\b|\bsci-?fi\b|\bspace opera\b|\bciencia ficci[oó]n\b|\bcyberpunk\b'),
    ('horror', r'\bhorror\b|\bterror\b|\bslasher\b|\bzombies?\b|\bvampires?\b'),
    ('fantasy', r'\bfantasy\b|\bsword and sorcery\b|\bfantas[ií]a\b'),
    ('action', r'\baction\b|\bmartial arts\b|\bkung fu\b|\bacci[oó]n\b'),
    ('adventure', r'\badventures?\b|\baventuras?\b|\bswashbuckl'),
    ('drama', r'\bdramas?\b|\bmelodrama\b|\bsoap opera\b|\btelenovela\b'),
    ('mystery', r'\bmyster(?:y|ies)\b|\bwhodunit\b|\bsuspense\b|\bthriller\b|\bmisterio\b'),
    ('crime', r'\bcrime\b|\bdetective\b|\bpolice procedural\b|\bgangsters?\b|\bpolic[ií]aco\b'),
    ('western', r'\bwesterns?\b(?! (?:europe|world|countries|civili[sz]ation|union|front))|\bcowboys?\b|\bspaghetti western\b'),
    ('doc', r'\bdocumentar(?:y|ies)\b|\bdocumental\b|\bnewsreels?\b'),
    ('arts', r'\bmusicals?\b|\bconcerts?\b|\bopera\b|\bballet\b|\bmusic videos?\b|\bjazz\b|\bexperimental film\b|\bavant-garde\b'),
    ('edu', r'\beducational\b|\binstructional\b|\bclassroom film\b|\bsocial guidance\b|\btraining film\b'),
    ('family', r"\bchildren'?s (?:television|tv|programs?|programmes?|series|show|films?)\b|\bfor (?:children|kids)\b|\bpreschool\b|\bkids'? (?:show|series|tv)\b|\binfantil\b"),
    ('adultanim', r'\badult swim\b|\badult animation\b|\badult cartoons?\b|\badult-animation\b|\badult humou?r\b|\bfor adults\b|\bmature audiences\b'),
]
WORDS = [(k, re.compile(rx, re.I)) for k, rx in WORDS]
STUDIOS = re.compile(r'\bhanna[- ]?barbera\b|\bcosgrove hall\b|\bfilmation\b|\brankin[/ -]bass\b|\bwalter lantz\b|\bdepatie[- ]freleng\b|'
                     r'\bterrytoons\b|\bfleischer\b|\bfamous studios\b|\bub iwerks\b|\bvan beuren\b|\bmerrie melodies\b|\blooney tunes\b|'
                     r'\bnelvana\b|\bdic entertainment\b|\btoei animation\b|\bstudio ghibli\b|\baardman\b|\bhalas (?:and|&) batchelor\b|'
                     r'\bupa\b|\bmgm cartoons?\b|\bwarner bros\.? cartoons\b|\bklasky[- ]csupo\b|\bspumco\b|\bgolden age cartoons?\b', re.I)
MEDIA_NOUN = re.compile(r'\b(?:film|movie|picture|series|serial|sitcom|show|programme|program|cartoon|anime|documentary|miniseries|'
                        r'feature|short|special|pel[ií]cula|serie|filme|telenovela)\b', re.I)

def lead(desc):
    """the first sentence of a description, where an item says what it is"""
    t = html.unescape(re.sub(r'<[^>]+>', ' ', str(desc or ''))).replace('\xa0', ' ')
    t = re.sub(r'\s+', ' ', t).strip()[:400]
    m = re.match(r'(.{20,300}?[.!?])(?:\s|$)', t)
    return m.group(1) if m else t[:300]

def subjects_of(meta):
    s = meta.get('subject')
    s = s if isinstance(s, list) else [s] if s else []
    out = []
    for x in s:
        for y in re.split(r'\s*[;,]\s*', str(x)):
            y = y.strip().lower()
            if y: out.append(y)
    return out

def categories(cats, cols, subs, lead_s, title):
    sc = collections.defaultdict(float)
    def put(k, w):
        if w > sc[k]: sc[k] = w
    for c in cats:
        for k, w in CAT_MAP.get(c, {}).items(): put(k, w)
    for c in cols:
        for k, w in COLLECTIONS.get(c, {}).items(): put(k, w)
    spam = len(subs) >= 20
    for k, rx in WORDS:
        hits = sum(1 for s in subs if rx.search(s))
        if hits: put(k, .8 if not spam or hits >= 2 else .4)
    studios = sum(1 for s in subs if STUDIOS.search(s))
    if studios: put('anim', .8 if not spam or studios >= 2 else .4)
    if lead_s and MEDIA_NOUN.search(lead_s):
        for k, rx in WORDS:
            if rx.search(lead_s): put(k, .9)
        if STUDIOS.search(lead_s): put('anim', .9)
    if 'anime' in sc and sc['anime'] >= .8: put('anim', sc['anime'])
    return {k: round(v, 2) for k, v in sc.items() if v >= .3}

# ---------------------------------------------------------------- mature cinema
# Each signal has a strength in points; an item is mature at 2 points. A genre
# classification ("erotic drama", "sexploitation", "sex comedy", "softcore") is
# worth 2 on its own: it says what kind of film this is. A bare "erotic" tag is
# worth 1.5 and needs something beside it; suggestive words ("nudity", "sexy",
# "adult") add at most 1 between them and never qualify a film alone. A rating
# is worth 1: Britain's X certificate (1951-82) was given to horror as often as
# to sex, and NC-17 also covers violence, so a rating needs a sexual signal too.
MATURE_SUBJECT = [
    # (tier, points, group, pattern) -- matched against whole subject tags; a group counts once
    ('erotic', 2, 'genre', r'^(?:erotic (?:film|movie|drama|thriller|horror|comedy|anthology|series|show|cinema)|softcore|soft-core|soft core|'
                           r'(?:film|cinema|cine|cinéma) (?:erotico|erótico|érotique|erotique))$'),
    ('erotic', 1.5, 'erotic', r'^(?:erotic|erotica|eroticism|erotico|erótico|érotique|erotique)$'),
    ('sexploitation', 2, 'genre', r'^(?:sexploitation|sexploitation films?|nudie cuties?|nudie|roughie|sexploitation cinema)$'),
    # Japan's theatrical adult cinema by its own names (pink film, Nikkatsu's Roman Porno: softcore by law)
    ('erotic', 2, 'genre', r'^(?:pinku eiga|pinku|pink eiga|roman porno|roman poruno|nikkatsu roman porno|ピンク映画|ロマンポルノ|日活ロマンポルノ|成人映画)$'),
    # in English "pink film" is also put on queer cinema and on things that are not films: with something beside it
    ('erotic', 1.5, 'erotic', r'^pink films?$'),
    # the European genre by name is a classification; so is a bare "sex comedy" for a
    # film of the genre's years (to 1994). After them the tag mostly means a mainstream
    # R-rated comedy, so there it needs a second signal (see mature(), `year`).
    ('sexcomedy', 2, 'genre', r'^(?:italian|german|british|spanish|french|european|swedish|danish) sex comed(?:y|ies)$|^commedia sexy(?: all.italiana)?$|^sexkomödie$|^lederhosen(?:film)?$'),
    ('sexcomedy', 1.5, 'genre', r'^sex comed(?:y|ies)$'),
    ('rated', 2, 'genre', r'^(?:x-rated|x rated|rated x)$'),
    # ratings: "adults only" and Hong Kong's Category III are given for violence too
    ('rated', 1, 'rating', r'^(?:nc-17|nc17|adults only|adults-only|category iii|cat iii|cat 3)$'),
    ('nudity', .5, 'words', r'^(?:nudity|nude|nudes|nudité|desnudo|full frontal|nudist|nudists|nudism|naturism|naturist)$'),
    ('mature', .5, 'words', r'^(?:mature|mature content|adult content|18\+|adult|sexuality|sexy|sex|sensual|seduction|adult film)$'),
]
MATURE_SUBJECT = [(t, p, g, re.compile(rx, re.I)) for t, p, g, rx in MATURE_SUBJECT]
# phrases in a description: worth their points in the lead sentence, half elsewhere
MATURE_DESC = [
    ('erotic', 2, r'\b(?:an?|the|this) (?:[\w-]+ ){0,4}erotic (?:film|movie|drama|thriller|comedy|classic|feature|picture|horror)\b|\bsoft-?core (?:film|movie|feature|sex)\b|\berotic cinema\b'),
    ('sexploitation', 2, r'\bsexploitation (?:film|movie|feature|picture|classic)\b|\bnudie[- ]cutie\b|\bnudie film\b'),
    ('sexcomedy', 2, r'\b(?:an?|the) (?:[\w-]+ ){0,3}sex comedy\b|\bcommedia sexy\b'),
    ('rated', 1, r'\brated x\b|\bx[- ]rat(?:ed|ing)\b|\bnc-17\b|\badults only\b'),
    ('nudity', 1, r'\b(?:full[- ]frontal|graphic|extensive|explicit) nudity\b|\bnudist camp\b'),
]
MATURE_DESC = [(t, p, re.compile(rx, re.I)) for t, p, rx in MATURE_DESC]
# pornography: unmistakable subjects only ("hardcore" is also a music genre, "XXX"
# a rapper's name); a film that is mature and has any of these is explicit
EXPLICIT = re.compile(r'^(?:porn|porno|pornography|pornographic|pornographic film|xxx|adult video|stag film|stag films|anal sex|oral sex|'
                      r'blowjob|cumshot|sex tape|hardcore porn|hardcore sex|x-rated porn)$', re.I)
EXPLICIT_DESC = re.compile(r'\bhardcore (?:porn|sex|scenes)\b|\bunsimulated sex\b|\bexplicit sex scenes?\b|\bpornographic (?:film|feature|movie)\b|\bstag film\b', re.I)
# never on any Adult channel, public or private: minors, non-consent, exploitation.
# Deliberately broad: a film with any of these words is left off, even when the
# word turns out to be innocent ("Beastie Boys").
EXCLUDE = re.compile(
    r'\b(?:teen|teens|teenage|teenager|teenagers|schoolgirls?|school ?girls?|schoolboys?|under-?age|minors?|lolita|jailbait|'
    r'child|children|kids?|boys?|girlhood|baby|babies|pre-?teen|puberty|high school|cheerleaders?|virgins?|'
    r'rape|raped|rapist|sexual (?:assault|abuse|violence)|molest\w*|incest|non-?consensual|forced|abduct\w*|kidnap\w*|'
    r'slave|slavery|trafficking|snuff|torture|nazis?|nazisploitation|ss|gestapo|women in prison|wip|revenge|captive|'
    r'sisters?|daughters?|step-?(?:sisters?|brothers?|daughters?|sons?|mother|mom|father|dad)|hentai|ecchi|loli|lolicon|shota|anime|'
    # drawn and animated work is left off too: its characters' ages cannot be judged from the catalogue
    r'manga|cartoons?|animated|animation|'
    # the same in the catalogue's other languages (Latin script: these all end in a-z, so
    # the boundary holds in the browser's regex too, which build-tv.mjs uses)
    r'violaci[oó]n|violadas?|violador\w*|stupro|stuprata|vergewaltig\w*|schulm(?:ä|ae)dchen\w*|colegialas?|incesto|inceste|inzest|'
    r'menor de edad|minderj(?:ä|ae)hrig\w*|adolescentes?|esclavas?|schiave|sklavin\w*)\b|'
    # Japanese and Chinese have no spaces to mark a word: matched anywhere in the text
    r'痴漢|女子高生|女子校生|女学生|女生徒|学園|少女|処女|ロリ|セーラー服|制服|未成年|中学|小学|'
    r'レイプ|強姦|暴行|凌辱|陵辱|輪姦|調教|監禁|拷問|奴隷|近親|義母|義妹|妹|'
    r'強暴|強奸|强奸|乱伦|亂倫|性奴|虐待|學生|学生|幼女', re.I)
# a documentary about adult film is not adult programming (it stays off Kids & Family)
DOCUMENTARY = re.compile(r'\bdocumentar(?:y|ies)\b|\bdocumental\b|\bdokumentar\w*\b', re.I)
# words that look mature and are not
NOT_MATURE = re.compile(r'\bsex education\b|\bsex ed\b|\bsex hygiene\b|\bsex pistols\b|\bvictor mature\b|\bpremature\b|\badult swim\b|'
                        r'\badult animation\b|\badult cartoons?\b|\byoung adult\b|\badult education\b|\btorture[- ]porn\b|\bfood porn\b', re.I)

def mature(subs, desc_text, lead_s, cats, title, works, year=0):
    pts, tiers, why, groups = 0.0, collections.Counter(), [], set()
    words = 0.0
    for s in subs:
        if NOT_MATURE.search(s): continue
        for t, p, g, rx in MATURE_SUBJECT:
            if rx.search(s):
                if t == 'sexcomedy' and p == 1.5 and year and year < 1995: p = 2
                if g == 'words':
                    if words >= 1: break
                    words += p
                elif g in groups: break
                groups.add(g)
                pts += p; tiers[t] += p; why.append('subject: ' + s); break
    # pornography is evidence in its own right (and decides the tier, below)
    if any(EXPLICIT.search(x) for x in subs):
        pts += 2; tiers['explicit'] += 2; why.append('subject: ' + next(x for x in subs if EXPLICIT.search(x)))
    d = NOT_MATURE.sub(' ', desc_text or '')
    ld = NOT_MATURE.sub(' ', lead_s or '')
    for t, p, rx in MATURE_DESC:
        m = rx.search(ld) or rx.search(d)
        if m:
            q = p if rx.search(ld) else p / 2
            pts += q; tiers[t] += q; why.append(('lead sentence: ' if q == p else 'description: ') + m.group(0).strip())
    if 'exploitation' in cats:
        pts += .5; why.append('On Demand genre: Exploitation')
    for w in works:
        # a negative entry is a documented case of a tag that is wrong for this film
        pts += w['points']; tiers[w['tier']] += max(0, w['points']); why.append(('documented work: ' if w['points'] > 0 else 'documented: not adult: ') + w['name'])
    if pts < 2: return None
    hay = ' '.join([title] + subs + [d[:3000]])
    if EXCLUDE.search(hay):
        return {'tier': 'excluded', 'points': pts, 'why': why + ['excluded: ' + EXCLUDE.search(hay).group(0)]}
    # a documentary is about its subject ("pornography" is then a topic), unless it is a
    # documented explicit work itself
    if (DOCUMENTARY.search(' '.join([title] + subs + [ld])) or 'documentary' in cats) and not any(w['tier'] == 'explicit' and w['points'] > 0 for w in works):
        return {'tier': 'documentary', 'points': pts, 'why': why + ['documentary']}
    exp = [s for s in subs if EXPLICIT.search(s)] or ([EXPLICIT_DESC.search(d).group(0)] if EXPLICIT_DESC.search(d) else [])
    if exp or tiers['explicit']:
        return {'tier': 'explicit', 'points': pts, 'why': why + ['explicit: ' + (exp[0] if exp else 'documented work')]}
    main = [t for t in ('erotic', 'sexploitation', 'sexcomedy', 'rated', 'nudity', 'mature') if tiers[t]]
    tier = max(main, key=lambda t: tiers[t]) if main else 'mature'
    return {'tier': tier, 'points': pts, 'why': why}

def load_works():
    W = json.load(open(os.path.join(HERE, 'mature-works.json')))
    out = []
    for w in W['works']:
        out.append({**w, 'rx': re.compile(w['match'], re.I), 'not': re.compile(w['not'], re.I) if w.get('not') else None})
    return out

# Films reviewed one by one (tools/mature-cinema.json, see docs/MATURE-CINEMA.md): their
# tier is the review's, whatever the words in their metadata suggest, and the network
# does not re-test their titles against EXCLUDE (a reviewed "Virgin Witch" stays on).
def load_reviewed():
    L = json.load(open(os.path.join(HERE, '..', 'mature-cinema.json')))
    R = {}
    for f in L['films']: R[f['id']] = {'tier': f['tier'], 'why': 'reviewed: ' + f.get('evidence', '')}
    for f in L['replace']:
        if f.get('tier'): R[f['id']] = {'tier': f['tier'], 'why': 'reviewed: ' + f['why']}
    for i, c in L['corrections'].items(): R[i] = {'tier': c['tier'], 'why': 'reviewed: ' + c['why']}
    return R

# The classification audit (tools/mature-audit.json, docs/MATURE-CINEMA.md "Classification"):
# a record per title in which genre, rating, advisories, documentary status, sexual subject,
# erotic-cinema classification, channel and On Demand visibility are each decided on their own.
# It overrides both the keyword rules and the reviewed tiers above.
def load_audit():
    p = os.path.join(HERE, '..', 'mature-audit.json')
    return json.load(open(p))['titles'] if os.path.exists(p) else {}

# The legacy tier of an audited title (kept so that older readers of tv-classes still work)
def audit_tier(a):
    c = a['cls']
    if c == 'adult-cinema':
        e = a.get('erotic') or ''
        return ('sexcomedy' if 'comedy' in e else 'sexploitation' if re.search(r'sexploitation|nudie', e)
                else 'cult' if re.search(r'cult|animation', e) else 'erotic')
    return {'adult-documentary': 'adultdoc', 'mature': 'restricted', 'withheld': 'withheld',
            'general': 'general', 'documentary': 'documentary', 'duplicate': 'duplicate'}[c]

# What the keyword rules' tiers mean, attribute by attribute, for a title nobody has audited
RULE_ATTRS = {
    'documentary': {'cls': 'documentary', 'rating': 'general', 'documentary': True, 'sexual': 'subject', 'channel': 'genre', 'od': 'public'},
    'explicit': {'cls': 'mature', 'rating': 'adult', 'sexual': 'central', 'channel': 'none', 'od': 'adult'},
    'excluded': {'cls': 'mature', 'rating': 'adult', 'sexual': 'central', 'channel': 'none', 'od': 'adult'},
}
def rule_attrs(tier):
    return RULE_ATTRS.get(tier) or {'cls': 'adult-cinema', 'rating': 'adult', 'sexual': 'central', 'erotic': tier, 'channel': '818', 'od': 'adult'}

AUDIT_KEYS = ('cls', 'genre', 'genres', 'rating', 'advisories', 'documentary', 'sexual', 'erotic', 'channel', 'od',
              'confidence', 'duplicateOf', 'withheld', 'parts')

def main():
    elig = json.load(gzip.open(D + 'tv-eligible.json.gz', 'rt', encoding='utf-8'))
    # On Demand hides adult films until a viewer opts in, so every film in it is classified
    # for maturity too; categories stay a television matter (eligible titles only)
    cd = json.load(open(D + 'cinema-data.json'))
    ckeys = [c[0] for c in cd['cats']]
    seen = {t['id'] for t in elig['titles']}
    extra = [{'id': f[0], 'title': f[1], 'year': f[3] or 0, 'cats': [ckeys[i] for i in f[6]], 'creator': f[7], 'od': True}
             for f in cd['films'] if f[0] not in seen]
    reviewed = load_reviewed()
    audit = load_audit()
    ids = seen | {t['id'] for t in extra}
    meta = {x['identifier']: x for x in json.load(open(D + 'all_films.json')) if x['identifier'] in ids}
    desc = {x['identifier']: x.get('description') or '' for x in json.load(open(D + 'all_desc.json')) if x['identifier'] in ids}
    works = load_works()
    items, mat = {}, {}
    tiers = collections.Counter()
    for t in elig['titles'] + extra:
        m = meta.get(t['id'], {})
        cols = m.get('collection') if isinstance(m.get('collection'), list) else [m.get('collection')] if m.get('collection') else []
        subs = subjects_of(m)
        d = desc.get(t['id'], '')
        dt = html.unescape(re.sub(r'<[^>]+>', ' ', str(d))).replace('\xa0', ' ')
        title = f"{t['title']} {m.get('title') or ''}".strip()
        if not t.get('od'):
            sc = categories(t['cats'], cols, subs, lead(d), title)
            if sc: items[t['id']] = sc
        hay = f"{title} {t.get('creator') or ''}"
        ws = [w for w in works if w['rx'].search(hay) and not (w['not'] and w['not'].search(hay))
              and (not w.get('years') or not t['year'] or w['years'][0] <= t['year'] <= w['years'][1])]
        r = mature(subs, dt, lead(d), t['cats'], title, ws, t['year'] or 0)
        if t['id'] in reviewed:
            v = reviewed[t['id']]
            r = {'tier': v['tier'], 'points': max(2, r['points'] if r else 0), 'why': [v['why']] + (r['why'] if r else []), 'reviewed': True}
        if t['id'] in audit:
            a = audit[t['id']]
            r = {'tier': audit_tier(a), 'points': r['points'] if r else 0, 'why': ['audited: ' + a['why']] + (r['why'] if r else []),
                 'reviewed': True, 'audited': True, **{k: a[k] for k in AUDIT_KEYS if k in a}}
        elif r:
            r = {**r, **rule_attrs(r['tier']), 'confidence': 'low'}
        if r:
            mat[t['id']] = r
            tiers[r['tier']] += 1
    out = {'version': 1, 'note': 'written by tools/tv/classify.py; see docs/TV.md, "Categories" and "Adult programming"',
           'categories': sorted({k for v in items.values() for k in v}), 'items': items, 'mature': mat,
           # the build applies the same exclusions to each programme's own title (an episode or a part of a set)
           'exclude': EXCLUDE.pattern}
    with gzip.open(D + 'tv-classes.json.gz', 'wt', encoding='utf-8', compresslevel=9) as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    by = collections.Counter(k for v in items.values() for k, s in v.items() if s >= .5)
    print('classified', len(items), 'of', len(ids), 'items;', ', '.join(f'{k} {n}' for k, n in by.most_common()))
    print('audited', sum(1 for v in mat.values() if v.get('audited')), 'of', len(audit), '| On Demand',
          dict(collections.Counter(v['od'] for v in mat.values())), '| channel', dict(collections.Counter(v['channel'] for v in mat.values())))
    print('mature:', dict(tiers), '| reviewed', sum(1 for v in mat.values() if v.get('reviewed')), 'of', len(reviewed),
          '| On Demand only', sum(1 for t in extra if t['id'] in mat))

if __name__ == '__main__':
    main()
