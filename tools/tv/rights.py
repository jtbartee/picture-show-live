# -*- coding: utf-8 -*-
"""The rights rule for TV programming.

The On Demand catalogue lists everything the pipeline finds (see tools/README.md).
A *broadcast* is different: Picture Show picks the programme and plays it to
whoever tunes in, so the TV Guide only schedules what is reasonably verified as
out of copyright in the United States. The rule is the one written for the
catalogue in ce37ded ("Show only what is out of copyright") and later reverted
there -- restored here for the television schedule only:

  * published 95 years ago or more (the cutoff moves on every 1 January), or
  * on Wikipedia's sourced lists of US public-domain films and cartoons
    (tools/tv/pd_list.json, refreshed by tools/tv/pdlist.mjs), matched on the
    title key and a year within one -- a remake shares the title.

The Archive's licenseurl is NOT evidence: it is the uploader's choice. The year
must be believable, a colorized print is a new work, and a multi-programme item
must state its own year in its title. Anything else is excluded from automatic
TV programming until reviewed (tools/tv/review.json can clear or block an item
by hand, with a stated reason).

base_title() and its regexes are copied verbatim from tools/build.py so the
public-domain list matches the way the catalogue's own dedupe sees titles.
"""
import json, os, re, datetime, collections

HERE = os.path.dirname(os.path.abspath(__file__))
THIS_YEAR = int(os.environ.get('TV_THIS_YEAR') or datetime.date.today().year)
PD_YEAR = THIS_YEAR - 96

# ---- copied from tools/build.py (stage 3) -- keep in step
NOISE=re.compile(r'\b(full\s*movie|full\s*film|complete\s*movie|free\s*movie|hd\s*version|hd|'
                 r'720p|1080p|480p|576p|4k|widescreen|remastered|restored|'
                 r'public\s*domain|classic\s*movie|feature\s*film|english\s*subtitles|'
                 r'subtitled|sub|w/?\s*subs|'
                 r'blu-?ray|brrip|bdrip|dvdrip|dvd-?r|dvd|webrip|web-?dl|hdtv|hdrip|remux|x\.?26[45]|'
                 r'h\.?26[45]|hevc|xvid|divx|aac\d?|ac3|dts|10bit|8bit|yify|yts|rarbg|mkv|mp4|avi|'
                 r'vhs|laserdisc|full\s*tape|full\s*vhs)\b', re.I)
SCENE=re.compile(r'^(.+?)[\s._\[(]+(?:19|20)\d{2}[\s._\])]+.*\b(?:\d{3,4}p|blu-?ray|brrip|bdrip|dvdrip|'
                 r'webrip|web-?dl|hdtv|hdrip|x26[45]|xvid|hevc)\b.*$', re.I)
EPISODE_MARK=re.compile(
  r'\b(?:episode|episodio|épisode|ep|pt|part|parte|season|series|chapter|'
  r'cap[ií]tulo|cap|vol(?:ume)?|disc|disk|folge|serie|серия|сезон|no|number)\b\s*\.?\s*\d'
  r'|#\s*\d'
  r'|\b\d{1,3}\s*(?:of|/)\s*\d{1,3}\b'
  r'|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|'
  r'aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b'
  r'|\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b', re.I)
PRINT_MARK=re.compile(r'\b(?:colou?ri[sz]ed|dub(?:bed)?)\b', re.I)

def strip_asides(t):
    def aside(m):
        inner=m.group(1)
        if EPISODE_MARK.search(inner): return ' '+inner+' '
        return ' '+' '.join(w.lower() for w in PRINT_MARK.findall(inner))+' '
    return re.sub(r'[\(\[\{](.*?)[\)\]\}]', aside, t)

def base_title(x):
    t=x['title']
    if t.count('.')>=3 and t.count(' ')<=1: t=re.sub(r'[._]',' ',t)
    m=SCENE.match(t)
    if m: t=m.group(1)
    t=re.sub(r'☆[^☆]*☆',' ',t)
    t=strip_asides(t)
    t=re.sub(r'\b(18|19|20)\d{2}\b',' ',t)
    t=NOISE.sub(' ',t)
    t=re.sub(r'[^a-z0-9]','',t.lower())
    return t or re.sub(r'[^a-z0-9]','',x['title'].lower())
# ---- end of the copy

def _sortname(t):
    # {{sortname|A|Farewell to Arms|A Farewell to Arms (1932 film)}} -> A Farewell to Arms
    m=re.match(r'\{\{sortname\|([^|}]*)\|([^|}]*)', t)
    return (m.group(1)+' '+m.group(2)).strip() if m else t

PD_LIST=collections.defaultdict(set)
for t,y in json.load(open(os.path.join(HERE,'pd_list.json'))):
    PD_LIST[base_title({'title':_sortname(t)})].add(y)

COLORIZED=re.compile(r'\bcolou?ri[sz](?:ed|ation)\b', re.I)
SINCE=re.compile(r'\b(?:since|est\.?|established)\s+((?:18|19|20)\d\d)\b', re.I)
YEAR_IN=re.compile(r'(?<!\d)((?:18[89]|19|20)\d\d)(?!\d)')

REVIEW=json.load(open(os.path.join(HERE,'review.json')))
BLOCKED={k:v for k,v in REVIEW.get('block',{}).items()}
BLOCKED_TITLES={base_title({'title':t}):why for t,why in REVIEW.get('block_titles',{}).items()}
CLEARED={k:v for k,v in REVIEW.get('clear',{}).items()}

def named_years(title, files):
    return [int(y) for y in YEAR_IN.findall(' '.join([title]+list(files)))]

def rights(x):
    """-> (ok, reason). x: {id,title,year,eps,named}"""
    if x['id'] in BLOCKED: return False, 'blocked by review: '+BLOCKED[x['id']]
    if x['id'] in CLEARED: return True, 'cleared by review: '+CLEARED[x['id']]
    bt=base_title(x)
    if bt in BLOCKED_TITLES: return False, 'blocked by review: '+BLOCKED_TITLES[bt]
    if COLORIZED.search(x['title']): return False, 'colorized print'
    if not x['year']: return False, 'undated'
    if x['year']<1888: return False, 'implausible year'
    listed=[y for y in PD_LIST.get(bt,()) if abs(x['year']-y)<=1]
    upto=max(listed+[PD_YEAR])
    if listed:
        if all(y<=upto+1 for y in x['named'] if y<=THIS_YEAR): return True, 'on the sourced US public-domain list'
        return False, 'names a later year than its listing'
    if x['year']>PD_YEAR: return False, 'published after %d' % PD_YEAR
    if any(PD_YEAR<y<=THIS_YEAR for y in x['named']): return False, 'names a year after %d' % PD_YEAR
    if x['eps']:
        own=[int(y) for y in YEAR_IN.findall(SINCE.sub(' ',x['title']))]
        if not (own and max(own)<=PD_YEAR): return False, 'a multi-programme item without its own year'
    return True, 'published %d, 95+ years ago' % x['year']


# =====================================================================
# Version 2: evidence-based eligibility with several authorization pathways.
#
# rights() above is the public-domain rule, unchanged. evaluate() wraps it in a
# structured decision that can also clear a programme through other documented
# pathways (a US government work, a verified open licence, rights-holder
# authorization, an official collection, explicit permission), recorded in the
# versioned tools/tv/rights-evidence.json. It never treats an upload, or the
# uploader's own licence field, as permission: a declared licence only flags a
# programme for review. A release date is never the only question asked -- a
# 1995 programme is eligible if evidence says so, and a 1925 one is not if a
# restriction applies.
#
#   status:   eligible | requires-review | insufficient-evidence | restricted
#   pathway:  one of EVIDENCE['pathways'] when eligible
#   reason:   one line a person can read
#   evidence: the source that supports the decision, when there is one
# =====================================================================
EVIDENCE = json.load(open(os.path.join(HERE, 'rights-evidence.json')))
PATHWAYS = set(EVIDENCE['pathways'])

def _scope_hit(entry, ctx):
    sc, m = entry['scope'], entry['match']
    if sc == 'item': return ctx.get('id') == m
    if sc == 'series': return bool(ctx.get('series')) and (ctx['series'] == m or ctx['series'].split('~')[0] == m)
    if sc == 'collection': return m in (ctx.get('collections') or ())
    if sc == 'creator': return bool(re.search(m, ctx.get('creator') or '', re.I))
    if sc == 'title':
        for t in (ctx.get('title') or '', ctx.get('prog_title') or ''):
            if t and re.search(m, t.strip(), re.I): return True
        return False
    raise ValueError('unknown evidence scope: ' + sc)

GOV_PART = re.compile(r"^(?:the\s+)?(?:u\.?\s?s\.?a?\.?|united states(?: of america)?)?[\s.,]*(?:government|army|navy|air force|marine corps|coast guard|"
                      r"war department|department of (?:defense|agriculture|the interior|energy|health[\w ,]*|commerce|state|labor|the navy|the army|the air force|transportation)|"
                      r"(?:army|navy) (?:signal corps|pictorial (?:service|center)s?|special service division)|signal corps|office of war information|"
                      r"information agency|national aeronautics and space administration|nasa|national archives(?: and records administration)?|"
                      r"national park service|forest service|bureau of [a-z ]+|federal civil defense administration|office of civil (?:and )?defense[\w ]*|"
                      r"tennessee valley authority|works progress administration|first motion picture unit|army air forces?|"
                      r"department of the army|department of the navy|department of the air force|air photographic and charting service)[\s.]*$", re.I)

def us_government(creator):
    """True when every credited creator is a US federal body ('U.S. Army
    Special Service Division'; 'United States. Department of the Army').
    A co-producer that is not (a television station, a restorer) makes it
    something to review rather than a government work."""
    if not creator: return False
    parts = [p.strip() for p in re.split(r'[;,/]|\band\b', creator) if p.strip()]
    if not parts: return False
    norm = [re.sub(r'^united states\.\s*', 'united states ', p, flags=re.I) for p in parts]
    return all(GOV_PART.match(p) for p in norm)

OPEN_LICENCE = re.compile(r'creativecommons\.org/(?:licenses|publicdomain)/', re.I)

def evaluate(ctx):
    """ctx: id, title, year, eps, named (as rights()), plus optional series,
    collections, creator, licence, prog_title and prog_year (for one programme
    inside a multi-programme item)."""
    for r in EVIDENCE.get('restrictions', []):
        if _scope_hit(r, ctx): return dict(status='restricted', pathway=None, reason='restricted: ' + r['reason'], evidence=r.get('source'))
    base = {'id': ctx['id'], 'title': ctx['title'], 'year': ctx.get('year'), 'eps': ctx.get('eps', 0), 'named': ctx.get('named', [])}
    if ctx['id'] in BLOCKED or base_title(base) in BLOCKED_TITLES:
        ok, why = rights(base)
        return dict(status='restricted', pathway=None, reason=why, evidence='tools/tv/review.json')
    # one programme inside a multi-programme item is judged on its own title and year
    if ctx.get('prog_title'):
        py = ctx.get('prog_year')
        if py:
            ok, why = rights({'id': ctx['id'] + '#p', 'title': ctx['prog_title'], 'year': py, 'eps': 0,
                              'named': [y for y in ctx.get('prog_named', ctx.get('named', [])) if y != py]})
            if ok: return dict(status='eligible', pathway='public-domain-listed' if 'list' in why else 'public-domain-age', reason=why, evidence=None)
            if why == 'colorized print': return dict(status='restricted', pathway=None, reason=why, evidence=None)
    ok, why = rights(base)
    if ok and not ctx.get('prog_title') or (ok and ctx.get('prog_title') and base['eps']):
        return dict(status='eligible', pathway='public-domain-listed' if 'list' in why else 'public-domain-age', reason=why, evidence=None)
    if why in ('colorized print', 'names a later year than its listing') or why.startswith('blocked'):
        return dict(status='restricted', pathway=None, reason=why, evidence=None)
    for g in EVIDENCE.get('grants', []):
        if _scope_hit(g, ctx):
            if g.get('exclude') and ctx.get('prog_title') and re.search(g['exclude'], ctx['prog_title'], re.I): continue
            return dict(status='eligible', pathway=g['pathway'], reason=g['pathway'].replace('-', ' ') + ': ' + g['evidence'][:160],
                        evidence=g['source'], exclude=g.get('exclude'))
    if us_government(ctx.get('creator')):
        return dict(status='eligible', pathway='us-government-work',
                    reason='a work of the US government (credited to %s)' % ctx['creator'][:80], evidence='17 U.S.C. 105; creator metadata')
    for r in EVIDENCE.get('review', []):
        if _scope_hit(r, ctx): return dict(status='requires-review', pathway=None, reason='review: ' + r['reason'], evidence=r.get('source'))
    if ctx.get('creator') and re.search(r'\b(?:u\.?s\.?|united states|department of|army|navy|air force|nasa)\b', ctx['creator'], re.I):
        return dict(status='requires-review', pathway=None, reason='credits a government body alongside others; needs review', evidence=None)
    if OPEN_LICENCE.search(ctx.get('licence') or ''):
        return dict(status='requires-review', pathway=None,
                    reason='a licence is declared by the uploader (%s) but not documented by the rights holder' % short_licence(ctx['licence']), evidence=ctx['licence'])
    return dict(status='insufficient-evidence', pathway=None, reason='no authorization evidence: ' + why, evidence=None)

def short_licence(u):
    u = u.lower()
    if 'publicdomain/mark' in u: return 'Public Domain Mark'
    if 'publicdomain/zero' in u: return 'CC0'
    if 'publicdomain' in u: return 'public domain'
    m = re.search(r'licenses/([a-z-]+)', u)
    return 'CC ' + m.group(1).upper() if m else u[:40]

def validate_evidence(ev=None):
    """Problems with the evidence manifest, as a list of strings (empty = fine)."""
    ev = ev or EVIDENCE
    out = []
    for i, g in enumerate(ev.get('grants', [])):
        for k in ('scope', 'match', 'pathway', 'evidence', 'source', 'recorded'):
            if not g.get(k): out.append('grant %d: missing %s' % (i, k))
        if g.get('pathway') not in ev.get('pathways', {}) or g.get('pathway') in ('public-domain-age', 'public-domain-listed'):
            out.append('grant %d: pathway %r is not one a grant can use' % (i, g.get('pathway')))
        if g.get('scope') not in ('item', 'series', 'collection', 'creator', 'title'): out.append('grant %d: bad scope' % i)
        if g.get('match') in ('.*', '.', '', '^', '$'): out.append('grant %d: a blanket match is not allowed' % i)
        if len(g.get('evidence') or '') < 20: out.append('grant %d: evidence too short to check' % i)
        if not re.match(r'^(https?://|permission:)', g.get('source') or ''): out.append('grant %d: source must be a URL or a permission reference' % i)
        if g.get('exclude'):
            try: re.compile(g['exclude'])
            except re.error: out.append('grant %d: exclude is not a valid pattern' % i)
            if not g.get('exclude_why'): out.append('grant %d: exclude needs exclude_why' % i)
    for i, r in enumerate(ev.get('restrictions', []) + ev.get('review', [])):
        if not r.get('reason') or not r.get('match'): out.append('restriction/review %d: missing match or reason' % i)
    return out
