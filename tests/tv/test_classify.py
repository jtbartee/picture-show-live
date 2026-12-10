# -*- coding: utf-8 -*-
"""Content classification (tools/tv/classify.py), on synthetic metadata.

    python3 -m unittest discover -s tests/tv -p 'test_*.py'
"""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tools', 'tv'))
import classify as C

def mature(subs=(), desc='', cats=(), title='A Film', works=(), year=0):
    return C.mature([s.lower() for s in subs], desc, C.lead(desc), list(cats), title, list(works), year)

class Categories(unittest.TestCase):
    def test_catalogue_genres_and_collections(self):
        sc = C.categories(['animation', 'comedy'], [], [], '', 'x')
        self.assertEqual((sc['anim'], sc['comedy']), (1, 1))
        sc = C.categories([], ['anime'], [], '', 'x')
        self.assertEqual((sc['anime'], sc['anim']), (1, 1), 'anime is animation too')
        self.assertIn('family', C.categories([], ['childrenstelevision'], [], '', 'x'))

    def test_lead_sentence_says_what_a_thing_is(self):
        sc = C.categories([], [], [], C.lead('Wacky Races is an American animated comedy television series. It aired on CBS.'), 'x')
        self.assertGreaterEqual(sc['anim'], .9); self.assertGreaterEqual(sc['comedy'], .9)
        sc = C.categories([], [], [], C.lead('The lead actor grew up in western Pennsylvania and loved horror comics. He later moved.'), 'x')
        self.assertNotIn('western', sc, 'no media noun, no genre: an incidental word is not a classification')

    def test_long_tag_lists_count_for_less_unless_they_agree(self):
        spam = ['tag%d' % i for i in range(25)]
        self.assertLess(C.categories([], [], spam + ['comedy'], '', 'x')['comedy'], .5)
        self.assertGreaterEqual(C.categories([], [], spam + ['Hanna Barbera', 'Golden Age Cartoon'], '', 'x')['anim'], .8)

    def test_adult_animation_is_marked(self):
        self.assertIn('adultanim', C.categories([], [], ['adult swim', 'animation'], '', 'x'))

class Mature(unittest.TestCase):
    def test_one_genre_classification_is_enough(self):
        self.assertEqual(mature(['erotic thriller'])['tier'], 'erotic')
        self.assertEqual(mature(['Sexploitation'])['tier'], 'sexploitation')
        self.assertEqual(mature(['italian sex comedy'])['tier'], 'sexcomedy')

    def test_ambiguous_words_never_alone(self):
        self.assertIsNone(mature(['erotic']), 'a bare "erotic" tag needs a second signal')
        self.assertIsNone(mature(['nudity', 'sexy', 'adult', 'sex']), 'suggestive words add at most one point')
        self.assertIsNone(mature(['nc-17']), 'a rating also covers violence')
        self.assertIsNone(mature([], 'Released with an X certificate in Britain, the horror film was a hit.'), 'the X certificate went to horror')
        self.assertEqual(mature(['erotic', 'nudity'])['tier'], 'erotic')
        self.assertIsNone(mature(['adults only']), '"adults only" is given for violence too')
        self.assertIsNone(mature(['cat iii']), "Hong Kong's Category III covers violent films")
        self.assertIsNone(mature(['sex comedy', 'r rated comedy'], year=2007), 'a 2007 "sex comedy" is a mainstream R-rated comedy')
        self.assertEqual(mature(['sex comedy'], year=1975)['tier'], 'sexcomedy', 'a 1975 sex comedy is the genre')

    def test_documentaries_about_adult_film_are_not_adult_programming(self):
        r = mature(['sexploitation', 'eroticism'], title='All the Colors of Giallo (2019, Documentary)')
        self.assertEqual(r['tier'], 'documentary')
        self.assertEqual(mature(['pornography', 'history'], title='Pornography: The Secret History of Civilisation', cats=['documentary'])['tier'], 'documentary',
                         'a documentary about pornography is not pornography')
        self.assertEqual(mature(['stag film', 'erotic'])['tier'], 'explicit')

    def test_not_mature(self):
        for s in (['sex education'], ['sex pistols', 'punk'], ['victor mature', 'western'], ['adult swim'], ['premature burial'], ['young adult']):
            self.assertIsNone(mature(s), s)

    def test_minors_and_non_consent_are_excluded(self):
        self.assertEqual(mature(['italian sex comedy', 'teen'])['tier'], 'excluded')
        self.assertEqual(mature(['erotic drama'], title='High School Crush')['tier'], 'excluded')
        self.assertEqual(mature(['erotic horror', '18+'], title='Zwarte Deuren, Nederlandse Manga')['tier'], 'excluded', 'drawn work: ages cannot be judged')
        self.assertEqual(mature(['erotic drama'], 'A woman takes revenge after she is raped.')['tier'], 'excluded')
        self.assertEqual(mature(['sexploitation'], title='Schoolgirl Report')['tier'], 'excluded')
        self.assertEqual(mature(['sexploitation', 'nazisploitation'])['tier'], 'excluded')

    def test_explicit_is_its_own_tier(self):
        self.assertEqual(mature(['erotic', 'pornography'])['tier'], 'explicit')
        self.assertIsNone(mature(['hardcore', 'punk']), 'hardcore is also a music genre')

    def test_documented_works(self):
        works = C.load_works()
        hit = lambda t, y=1974: [w for w in works if w['rx'].search(t) and not (w['not'] and w['not'].search(t))
                                 and (not w.get('years') or w['years'][0] <= y <= w['years'][1])]
        self.assertEqual(mature(title='Emmanuelle 1974 Sylvia Kristel Film', works=hit('Emmanuelle 1974 Sylvia Kristel Film'))['tier'], 'erotic')
        self.assertIsNone(mature(title='Hiroshima mon amour, Emmanuelle Riva', works=hit('Hiroshima mon amour, Emmanuelle Riva', 1959)),
                          'the name of an actress is not the film series')
        self.assertIsNone(mature(title='Airport 79, Sylvia Kristel', works=hit('Airport 79, Sylvia Kristel', 1979)),
                          'a performer alone is one point: never enough')
        self.assertIsNone(mature(['sex comedy'], title='Goliathon, Mighty Peking Man', works=hit('Goliathon, Mighty Peking Man', 1977), year=1977),
                          'a documented mis-tag is corrected')

if __name__ == '__main__':
    unittest.main()
