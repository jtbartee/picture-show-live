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
