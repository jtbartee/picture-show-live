# -*- coding: utf-8 -*-
"""Channel generation: candidate channels from the WHOLE catalogue.

Called by tools/tv/eligible.py after discovery and authorization have run.
Generation never asks whether a programme may be broadcast. It reads every
discovered programme, gives it facets, and makes a candidate channel for:

  * every series with three or more unique episodes (THRESHOLDS.series), and
  * every genre, decade and media type, and every pairing of two of them
    (genre x decade, genre x media, media x decade), that holds at least eight
    programmes (THRESHOLDS.mixed).

Each candidate then records, as separate counts, what the later layers found
for its programmes: authorization (established / unresolved, split into
under-review and no-authorization / restricted), playback compatibility, and
how many could be scheduled today. build-tv.mjs decides which candidates go on
the air from those layers; nothing here prunes a candidate for rights.

Facet rules (build-tv.mjs applies the same ones to the scheduled pool):
  genres  every catalogue category key of the item except the decade keys
  decade  the programme's own stated year, else its item's, else its series'
  media   'episode' for an episode or special of a series (identified or not),
          'feature' for anything else of 40 minutes or more, 'short' below that
Extras, compilations and off-air recordings, disc images and programmes with
no duration are not programmes, so they belong to no candidate.
"""
import re, collections

MEDIA = {'episode': ('Episodes', 'episodes'), 'feature': ('Features', 'features'), 'short': ('Shorts', 'shorts')}
NOT_PROGRAMME = {'extra', 'compilation', 'recording', 'disc-image', 'unknown-duration'}
MIN_SERIES, MIN_MIXED = 3, 8
DECADE_KEY = re.compile(r'^d\d{4}$')


def media_of(kind, secs):
    if kind in NOT_PROGRAMME or not secs: return None
    if kind in ('episode', 'special', 'episode-unresolved'): return 'episode'
    return 'feature' if secs >= 40 * 60 else 'short'


def decade_of(y):
    return (y // 10) * 10 if y and 1880 <= y <= 2030 else None


class Tally:
    """Per-candidate counts, by layer."""
    __slots__ = ('n', 'est', 'rev', 'unr', 'res', 'cmp', 'sch', 'y0', 'y1', 'why', 'item', 'dl')

    def __init__(self):
        self.n = self.est = self.rev = self.unr = self.res = self.cmp = self.sch = 0
        self.y0 = self.y1 = 0; self.why = collections.Counter(); self.item = ''; self.dl = -1

    def add(self, auth, status, basis, compat, sched, year, item, dl):
        self.n += 1
        if auth == 'established': self.est += 1
        elif auth == 'restricted': self.res += 1
        elif status == 'requires-review': self.rev += 1
        else: self.unr += 1
        if compat in ('browser', 'embed'): self.cmp += 1
        if sched: self.sch += 1
        if auth != 'established': self.why[basis] += 1
        if year:
            self.y0 = min(self.y0, year) if self.y0 else year
            self.y1 = max(self.y1, year)
        if dl > self.dl: self.dl = dl; self.item = item

    def out(self):
        return {'n': self.n, 'established': self.est, 'review': self.rev, 'unresolved': self.unr, 'restricted': self.res,
                'compatible': self.cmp, 'schedulable': self.sch, 'years': [self.y0, self.y1] if self.y0 else None,
                'basis': self.why.most_common(1)[0][0] if self.why else '', 'item': self.item}


def generate(rows, P, items, SER, prog_status, uniq, elig_prog, cat_labels, prog_year, compat_of):
    """-> {'series': [...], 'mixes': [...]} (see module docstring)."""
    T = collections.defaultdict(Tally)
    for k, pr in enumerate(P):
        i, j, kind, sid, se, ep, ep2, ept, secs = pr
        m = media_of(kind, secs)
        if not m: continue
        if kind in ('episode', 'special') and sid and k not in uniq: continue        # another copy of an episode
        row = rows[i]
        ev = prog_status.get(k)
        if not ev: continue
        name = items[i][j][0]
        y = prog_year(name) or row['year'] or (SER[sid]['year'] if sid in SER else 0)
        d = decade_of(y)
        comp = compat_of(name)
        sched = k in elig_prog
        add = (ev['auth'], ev['status'], ev['basis'], comp, sched, y, row['id'], row['dl'])
        gs = [g for g in row['cats'] if not DECADE_KEY.match(g)]
        keys = ['m:' + m]
        if d: keys += ['d:%d' % d, 'md:%s:%d' % (m, d)]
        for g in gs:
            keys += ['g:' + g, 'gm:%s:%s' % (g, m)]
            if d: keys.append('gd:%s:%d' % (g, d))
        for key in keys: T[key].add(*add)

    # every series discovery found with three or more unique episodes, exactly
    # as discovery counts them (its 'episodes' list), whatever their status
    series = []
    for sid, s in SER.items():
        if len(s['episodes']) < MIN_SERIES: continue
        t = Tally()
        for k in s['episodes']:
            i, j, kind, _, _, _, _, _, secs = P[k]
            ev = prog_status.get(k) or {'auth': 'unresolved', 'status': 'insufficient-evidence', 'basis': 'no-authorization-on-record'}
            name = items[i][j][0]
            t.add(ev['auth'], ev['status'], ev['basis'], compat_of(name) if secs else 'none', k in elig_prog,
                  prog_year(name) or rows[i]['year'] or s.get('year') or 0, rows[i]['id'], rows[i]['dl'])
        series.append(dict(id=sid, **t.out()))
    mixes = []
    for key, t in T.items():
        if t.n < MIN_MIXED: continue
        parts = key.split(':')
        rule = {'g': None, 'd': None, 'm': None}
        for tag, val in zip(parts[0], parts[1:]):
            rule[tag] = int(val) if tag == 'd' else val
        mixes.append(dict(id='mix:' + key, rule=rule,
                          name=mix_name(rule, cat_labels), **t.out()))
    mixes.sort(key=lambda c: c['id'])
    series.sort(key=lambda c: c['id'])
    return {'series': series, 'mixes': mixes}


def mix_name(rule, cat_labels):
    g, d, m = rule['g'], rule['d'], rule['m']
    gl = cat_labels.get(g, g) if g else ''
    ds = '%ds' % d if d else ''
    if g and d: return '%s, %s' % (gl, ds)
    if g and m: return '%s: %s' % (gl, MEDIA[m][0])
    if m and d: return '%s of the %s' % (MEDIA[m][0], ds)
    if g: return '%s: All of It' % gl
    if d: return 'The %s, All of It' % ds
    return 'All %s' % MEDIA[m][0]
