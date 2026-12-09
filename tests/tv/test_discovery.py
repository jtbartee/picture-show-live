"""Series discovery and evidence-based eligibility (tools/tv/discover.py,
tools/tv/rights.py) on synthetic fixtures.

    python3 -m unittest discover -s tests/tv -p 'test_*.py'

Every catalogue in this file is SYNTHETIC: the identifiers, titles and file
names are made up to exercise one rule each. They are not production media and
say nothing about what the real catalogue contains; the real-catalogue checks
are in rights.test.mjs (committed data) and tools/tvmedia.mjs (real streams).
"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'tools', 'tv'))
import discover as D   # noqa: E402
import rights          # noqa: E402

CATS = ['television', 'animation', 'silent', 'documentary', 'completeseries']
CI = {c: i for i, c in enumerate(CATS)}


def run(fixture):
    """fixture: [(id, title, year, cats, [(file name, seconds), ...]), ...]"""
    films, items = [], []
    for fid, title, year, cats, files in fixture:
        films.append((fid, title, '', year, 100, sum(s for _, s in files), [CI[c] for c in cats], '', [], len(files) if len(files) > 1 else 0))
        items.append([(n, [], s, 1, False) for n, s in files])
    return D.analyse({'cats': [[c] for c in CATS]}, CATS, films, {}, items)


def series_named(R, rx):
    import re
    return [s for s in R['series'].values() if re.search(rx, s['name'], re.I)]


def eps(R, s):
    P = R['prog_rows']
    return sorted((P[k][4], P[k][5], P[k][7]) for k in s['episodes'])


HALF = 1460   # a half-hour episode, in seconds


class SeriesNames(unittest.TestCase):
    def test_names_and_versions(self):
        self.assertEqual(D.series_name_of('The Adventures of Pete & Pete (1989) [Complete Series + Extras]'), ('The Adventures of Pete & Pete', 1989))
        self.assertEqual(D.series_name_of('Invader Zim ★ Award Winning Animation in English')[0], 'Invader Zim')
        self.assertEqual(D.series_name_of('Kimagure Orange☆Road')[0], 'Kimagure Orange☆Road', 'a star inside a name stays')
        self.assertEqual(D.series_name_of('The Outer Limits 1x 01 02 The Sandkings')[0], 'The Outer Limits')
        self.assertEqual(D.series_name_of('The Outer Limits TV 1964 colorized s02e05 Demon with a Glass Hand'), ('The Outer Limits', 1964))

    def test_and_ampersand_the_and_aliases_are_one_key(self):
        k = D.series_key
        self.assertEqual(k('The Adventures of Pete & Pete'), k('Adventures of Pete and Pete'))
        self.assertEqual(D.ALIASES.get(k('Pete and Pete')), k('The Adventures of Pete & Pete'))
        self.assertEqual(k("Dr. Katz"), k('Doctor Katz'))

    def test_episode_numbers(self):
        self.assertEqual(D.episode_info('S02E07 - Inspector 34.mp4', '', 'pete')[:3], (2, 7, None))
        self.assertEqual(D.episode_info('Show - 1x05 - Title.mp4', '', 'show')[:2], (1, 5))
        self.assertEqual(D.episode_info('Show - 1x 05 - Title.mp4', '', 'show')[:2], (1, 5))
        self.assertEqual(D.episode_info('Show S01E01-E02 Two Parter.mp4', '', 'show')[:3], (1, 1, 2), 'a multi-episode file')
        self.assertEqual(D.episode_info('S03E01 - 35 Hours.mp4', '', 'pete')[:3], (3, 1, None), '"- 35" is a title, not a range')

    def test_episode_titles_lose_upload_labelling_but_keep_parts(self):
        self.assertEqual(D.clean_ep_title('Plane Crazy B98.TV'), 'Plane Crazy')
        self.assertEqual(D.clean_ep_title('Wild Waves 1929 HD (colorized'), 'Wild Waves')
        self.assertEqual(D.clean_ep_title('Farewell, My Little Viking (Part 1)'), 'Farewell, My Little Viking (Part 1)')
        self.assertEqual(D.clean_ep_title('1963-colorized'), '')
        self.assertEqual(D.episode_title_key('X=Why'), D.episode_title_key('X equals Why'))
        self.assertEqual(D.episode_title_key("O' Christmas Pete"), D.episode_title_key('Oh Christmas Pete'))
        self.assertEqual(D.episode_title_key("A Hard Day's Pete"), D.episode_title_key("Hard Day's Pete"))


class Discovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.R = run([
            # two complete uploads that number the run differently, and a single episode
            ('pp_a', 'The Adventures of Pete & Pete (1989) [Complete Series + Extras]', 1989, ['television'], [
                ('S00E01 - Valentine\'s Day Massacre.mp4', HALF), ('S00E02 - What We Did on Our Summer Vacation.mp4', HALF),
                ('S01E01 - King of The Road.mp4', HALF), ('S01E02 - Day of The Dot.mp4', HALF),
                ('S01E08 - Hard Day\'s Pete.mp4', HALF), ('S02E08 - X equals Why.mp4', HALF),
                ('Extras/Pete & Pete promo.mp4', 30), ('Shorts/Short 01.mp4', 60)]),
            ('pp_b', 'Pete and Pete - The Complete Series', 1993, ['television'], [
                ('S1E01 Valentine\'s Day Massacre.mp4', HALF + 3), ('S1E02 What We Did on Our Summer Vacation.mp4', HALF + 2),
                ('S1E06 The King Of The Road.mp4', HALF - 4), ('S1E13 A Hard Day\'s Pete.mp4', HALF),
                ('S2E10 X=Why.mp4', HALF + 1)]),
            ('pp_c', 'Adventures of Pete and Pete S03E11 O Christmas Pete', 1995, ['television'], [
                ('Adventures of Pete and Pete S03E11 O Christmas Pete.mp4', HALF)]),
            # a silent serial in two transfers: numbered alike, running at different speeds
            ('lv_a', 'Les Vampires 1915', 1915, ['silent', 'completeseries'], [('Les Vampires 1915/Les Vampires %02d.mp4' % n, 1800 + 60 * n) for n in range(1, 5)]),
            ('lv_b', 'Les Vampires (1915) Episode 1-The Severed Head', 1915, ['silent'], [('Les Vampires Episode 1 - The Severed Head.mp4', 2000)]),
            # a reboot under the same name
            ('tz59', 'The Twilight Zone (1959) Season 1', 1959, ['television'], [('S01E%02d - Episode Title %d.mp4' % (n, n), HALF) for n in range(1, 5)]),
            ('tz85', 'The Twilight Zone (1985) Season 1', 1985, ['television'], [('S01E%02d - Another Title %d.mp4' % (n, n), 2600) for n in range(1, 5)]),
            # a small series and a miniseries
            ('small', 'Tiny Show Complete Series', 1990, ['television'], [('S01E01 - One.mp4', HALF), ('S01E02 - Two.mp4', HALF)]),
            ('mini', 'A Fictional Miniseries (1979)', 1979, ['television'], [('S01E%02d - Part %d.mp4' % (n, n), 2900) for n in range(1, 4)]),
            # a performer's films are never a series
            ('chap', 'Charlie Chaplin Collection', 1916, ['silent'], [('S01E%02d The Film %d.mp4' % (n, n), 1500) for n in range(1, 5)]),
            # a channel dump is not a series
            ('dump', 'GSN Raw Recordings Archive', 2003, ['television'], [('Show %s - S01E01.mp4' % c, HALF) for c in 'ABCDEFG']),
        ])

    def test_pete_and_pete_is_one_series_with_specials_first(self):
        found = series_named(self.R, r'pete')
        self.assertEqual(len(found), 1, [s['name'] for s in found])
        s = found[0]
        self.assertEqual(s['name'], 'The Adventures of Pete & Pete')
        self.assertEqual(len(s['items']), 3)
        got = eps(self.R, s)
        titles = [t for _, _, t in got]
        # every episode once, whichever upload numbered it
        self.assertEqual(len(got), 7, got)
        self.assertEqual(sum(1 for t in titles if 'Hard Day' in t), 1)
        self.assertEqual(sum(1 for t in titles if 'King' in t), 1)
        self.assertEqual(sum(1 for t in titles if 'Why' in t), 1)
        self.assertEqual(sum(1 for t in titles if 'Valentine' in t), 1)
        self.assertIn(0, s['seasons'], 'the upload that keeps the specials apart sets the numbering')
        self.assertGreaterEqual(s['dup_episodes'], 5)
        self.assertEqual(s['audience'] in ('kids-family', 'general', 'adult'), True)

    def test_the_same_number_in_another_transfer_is_one_episode(self):
        lv = series_named(self.R, r'^les vampires')
        self.assertEqual(len(lv), 1, [x['name'] for x in lv])
        self.assertEqual([e for _, e, _ in eps(self.R, lv[0])], [1, 2, 3, 4])

    def test_reboots_are_separate_series(self):
        tz = series_named(self.R, r'twilight zone')
        self.assertEqual(sorted(s['name'] for s in tz), ['The Twilight Zone (1959)', 'The Twilight Zone (1985)'])

    def test_small_series_and_miniseries_are_discovered(self):
        self.assertEqual(len(series_named(self.R, r'^tiny')[0]['episodes']), 2, 'found, though below the channel threshold')
        mini = series_named(self.R, r'fictional miniseries')[0]
        self.assertEqual([e for _, e, _ in eps(self.R, mini)], [1, 2, 3])
        self.assertEqual(mini['completeness'], 'no-gaps-observed')

    def test_people_and_dumps_are_not_series(self):
        self.assertEqual(series_named(self.R, r'chaplin'), [])
        self.assertEqual(series_named(self.R, r'gsn|raw recordings'), [])
        forms = {r['id']: r['form'] for r in self.R['item_rows']}
        self.assertEqual(forms['dump'], 'compilation')

    def test_completeness_is_never_claimed(self):
        for s in self.R['series'].values():
            self.assertIn(s['completeness'], ('no-episodes', 'unknown', 'gaps-in-numbering', 'no-gaps-observed'))


class Eligibility(unittest.TestCase):
    def ctx(self, **kw):
        base = {'id': 'x', 'title': 'A Picture', 'year': None, 'eps': 0, 'named': [], 'series': None,
                'collections': (), 'creator': '', 'licence': ''}
        base.update(kw)
        return base

    def test_the_committed_evidence_manifest_validates(self):
        self.assertEqual(rights.validate_evidence(), [])

    def test_a_blanket_or_unsourced_grant_is_rejected(self):
        ev = {'pathways': rights.EVIDENCE['pathways'], 'grants': [
            {'scope': 'title', 'match': '.*', 'pathway': 'explicit-permission', 'evidence': 'everything is fine, trust me', 'source': 'https://x', 'recorded': '2026-12-09'},
            {'scope': 'series', 'match': 'some show', 'pathway': 'rights-holder-authorization', 'evidence': 'a long enough statement here', 'source': 'a friend said so', 'recorded': '2026-12-09'},
            {'scope': 'series', 'match': 'other show', 'pathway': 'public-domain-age', 'evidence': 'a long enough statement here', 'source': 'https://x', 'recorded': '2026-12-09'},
        ]}
        problems = ' '.join(rights.validate_evidence(ev))
        self.assertIn('blanket', problems)
        self.assertIn('source must be', problems)
        self.assertIn('not one a grant can use', problems)

    def test_an_archive_upload_or_uploader_licence_is_not_permission(self):
        r = rights.evaluate(self.ctx(title='The Adventures of Pete & Pete', year=1993))
        self.assertEqual(r['status'], 'insufficient-evidence')
        r = rights.evaluate(self.ctx(title='Some Upload', year=2015, licence='http://creativecommons.org/licenses/by/4.0/'))
        self.assertEqual(r['status'], 'requires-review', 'a declared CC licence is a lead, not approval')

    def test_a_modern_date_is_not_by_itself_disqualifying(self):
        # a 2008 open movie with a documented licence grant is eligible
        r = rights.evaluate(self.ctx(title='Sintel', year=2010))
        self.assertEqual((r['status'], r['pathway']), ('eligible', 'open-licence-verified'))
        # a federal agency's own work, whatever its year
        r = rights.evaluate(self.ctx(title='A Moon Landing Film', year=1972, creator='NASA'))
        self.assertEqual((r['status'], r['pathway']), ('eligible', 'us-government-work'))

    def test_a_shared_government_credit_needs_review(self):
        r = rights.evaluate(self.ctx(title='A Co-Production', year=1975, creator='US Navy; Some Studio Inc.'))
        self.assertEqual(r['status'], 'requires-review')

    def test_a_series_grant_covers_its_series_only(self):
        self.assertEqual(rights.evaluate(self.ctx(title='Spies', year=1943, series='private snafu'))['status'], 'eligible')
        self.assertNotEqual(rights.evaluate(self.ctx(title='Spies', year=1943, series='private snafu 2'))['status'], 'eligible')

    def test_a_grant_does_not_cover_what_it_excludes(self):
        ok = rights.evaluate(self.ctx(title='Private Snafu Collection', series='private snafu', prog_title='Spies'))
        self.assertEqual(ok['status'], 'eligible')
        bonus = rights.evaluate(self.ctx(title='Private Snafu Collection', series='private snafu',
                                         prog_title='A Few Quick Facts about Snafu with Jerry Beck'))
        self.assertNotEqual(bonus['status'], 'eligible', 'modern bonus material is outside the series grant')

    def test_public_domain_age_still_works(self):
        r = rights.evaluate(self.ctx(title='Nosferatu', year=1922))
        self.assertEqual((r['status'], r['pathway']), ('eligible', 'public-domain-age'))


class AuthorizationLayer(unittest.TestCase):
    """Version 3: established, unresolved and restricted are three classes, never interchangeable."""
    def ctx(self, **kw):
        c = {'id': 'x', 'title': 'Untitled', 'year': 0, 'eps': 0, 'named': []}
        c.update(kw)
        if c['year'] and not kw.get('named'): c['named'] = [c['year']]
        return c

    def test_in_copyright_without_authorization_is_unresolved_not_restricted(self):
        r = rights.evaluate(self.ctx(title='The Adventures of Pete & Pete', year=1993))
        self.assertEqual((r['auth'], r['basis']), ('unresolved', 'in-copyright-no-authorization'))

    def test_undated_is_unresolved(self):
        r = rights.evaluate(self.ctx(title='Some Show Episode 4'))
        self.assertEqual((r['auth'], r['basis']), ('unresolved', 'undated-no-authorization'))

    def test_an_uploader_licence_is_unresolved_under_review(self):
        r = rights.evaluate(self.ctx(title='Some Upload', year=2015, licence='http://creativecommons.org/licenses/by/4.0/'))
        self.assertEqual((r['auth'], r['status'], r['basis']), ('unresolved', 'requires-review', 'licence-unverified'))

    def test_a_colorized_print_is_a_confirmed_restriction(self):
        r = rights.evaluate(self.ctx(title='Night of the Living Dead (Colorized)', year=1968))
        self.assertEqual((r['auth'], r['basis']), ('restricted', 'derivative-work'))

    def test_established_names_its_pathway(self):
        r = rights.evaluate(self.ctx(title='Nosferatu', year=1922))
        self.assertEqual((r['auth'], r['basis']), ('established', 'public-domain-age'))


class SourceIntegrations(unittest.TestCase):
    """tools/tv/sources.json: a publisher's own statement, with each source's item rule."""
    def test_the_registry_is_valid(self):
        self.assertEqual(rights.validate_sources(), [])

    def test_prelinger_needs_the_item_licence(self):
        ok = rights.evaluate_source({'id': 'a', 'src': 'prelinger', 'title': 'Duck and Cover', 'year': 1951, 'lic': 'http://creativecommons.org/licenses/publicdomain/'})
        self.assertEqual((ok['auth'], ok['pathway']), ('established', 'official-collection'))
        no = rights.evaluate_source({'id': 'b', 'src': 'prelinger', 'title': 'Duck and Cover', 'year': 1951, 'lic': ''})
        self.assertEqual(no['auth'], 'unresolved')

    def test_fedflix_is_a_government_work_unless_the_item_says_otherwise(self):
        ok = rights.evaluate_source({'id': 'c', 'src': 'fedflix', 'title': 'Fire Safety', 'year': 1970, 'rights': ''})
        self.assertEqual((ok['auth'], ok['pathway']), ('established', 'us-government-work'))
        no = rights.evaluate_source({'id': 'd', 'src': 'fedflix', 'title': 'A Film', 'year': 1990, 'rights': 'Copyright 1990 Some Company. All rights reserved.'})
        self.assertEqual((no['auth'], no['status']), ('unresolved', 'requires-review'))

    def test_guards_still_apply(self):
        r = rights.evaluate_source({'id': 'e', 'src': 'prelinger', 'title': 'A Film (colorized)', 'year': 1950, 'lic': 'http://creativecommons.org/licenses/publicdomain/'})
        self.assertNotEqual(r['auth'], 'established')
        r = rights.evaluate_source({'id': 'f', 'src': 'no-such-source', 'title': 'A Film', 'year': 1950})
        self.assertEqual(r['auth'], 'unresolved')

    def test_an_embed_needs_its_recorded_licence(self):
        ok = rights.evaluate_source({'id': 'yt:x', 'src': 'blender-open-movies', 'title': 'Sintel', 'year': 2010, 'lic': 'CC BY', 'licSource': 'https://en.wikipedia.org/wiki/Sintel'})
        self.assertEqual((ok['auth'], ok['pathway'], ok['evidence']), ('established', 'open-licence-verified', 'https://en.wikipedia.org/wiki/Sintel'))
        self.assertEqual(rights.evaluate_source({'id': 'yt:y', 'src': 'blender-open-movies', 'title': 'Other', 'lic': ''})['auth'], 'unresolved')


class Compatibility(unittest.TestCase):
    """Playback compatibility is technical only."""
    def test_containers(self):
        self.assertEqual(rights.compatibility('a/b.mp4'), 'browser')
        self.assertEqual(rights.compatibility('x.webm'), 'browser')
        self.assertEqual(rights.compatibility('x.ogv'), 'limited')
        self.assertEqual(rights.compatibility('x.mpeg'), 'none')
        self.assertEqual(rights.compatibility('yt:abc'), 'embed')


class ChannelGeneration(unittest.TestCase):
    """tools/tv/candidates.py: candidates from every programme, rights never asked."""
    def test_candidates_ignore_authorization(self):
        import candidates as CG
        fx = [('s1', 'Some Show S01E01', 1995, ['television'], [('Some Show S01E01.mp4', 1400)]),
              ('s2', 'Some Show S01E02', 1995, ['television'], [('Some Show S01E02.mp4', 1400)]),
              ('s3', 'Some Show S01E03', 1995, ['television'], [('Some Show S01E03.mp4', 1400)])]
        R = run(fx)
        P, SER = R['prog_rows'], R['series']
        uniq = set().union(*[set(s['episodes']) for s in SER.values()])
        status = {k: rights.evaluate({'id': R['item_rows'][P[k][0]]['id'], 'title': 'Some Show', 'year': 1995, 'eps': 0, 'named': [1995]}) for k in range(len(P))}
        out = CG.generate(R['item_rows'], P, R['items'], SER, status, uniq, set(), {'television': 'Television'},
                          lambda n: None, rights.compatibility)
        self.assertEqual(len(out['series']), 1)
        c = out['series'][0]
        self.assertEqual((c['n'], c['established'], c['unresolved'], c['compatible'], c['schedulable']), (3, 0, 3, 3, 0))
        self.assertEqual(CG.mix_name({'g': 'comedy', 'd': 1930, 'm': None}, {'comedy': 'Comedy'}), 'Comedy, 1930s')
        self.assertEqual(CG.mix_name({'g': None, 'd': 1950, 'm': 'short'}, {}), 'Shorts of the 1950s')


class ProgrammeYears(unittest.TestCase):
    """A year in a file label dates that programme only where it is set apart as a date."""
    def test_a_documentarys_trailing_year_names_its_subject(self):
        import eligible as EL
        for lab, plain, strict in [('s03e06 - The Crash of 1929', 1929, None),
                                   ('s02e01 - The Great Air Race 1924', 1924, None),
                                   ('03-4 Powder Keg - Europe 1900 to 1914', 1914, None),
                                   ('1922. Nanook of the North', 1922, 1922),
                                   ('The Pottery Maker (1925)', 1925, 1925),
                                   ('Jungle Rhythm 1929 HD', 1929, None)]:
            self.assertEqual(EL.prog_year_of(lab), plain, lab)
            self.assertEqual(EL.prog_year_of(lab, strict=True), strict, lab + ' (documentary)')


if __name__ == '__main__':
    unittest.main()
