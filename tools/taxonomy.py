# -*- coding: utf-8 -*-
# Curated taxonomy. Each genre: (key, label, color, section, tag_patterns, title_patterns)
# tag patterns are matched against normalized subject tags. A pattern starting
# with '=' must match the whole tag exactly; anything else matches where a word
# starts inside the tag -- "western" finds "spaghetti western" and "westerns",
# but not "schwestern", and "hindi" no longer finds "shindig".

GENRES = [
 # ---- key, label, color, section, tags, titles
 ("drama","Drama","#c0392b","genre",
  ["=drama","=dramas","=drame","=dramatic","=melodrama","=social drama","=silent drama","=drama film","=drama movie"],[]),
 ("comedy","Comedy","#e67e22","genre",
  ["comedy","comedia","comédie","komedi","komödie","=humor","=slapstick","=farce","comic short"],[]),
 ("horror","Horror","#6b1f3a","genre",
  ["horror","=terror","=chiller","=chillers","=creature feature","=monster","=monsters","=gothic horror","=slasher","=zombie","=zombies","=vampire","=vampires","=ghost story","korku"],[]),
 ("noir","Film Noir","#2c3e50","genre",
  ["film noir","film-noir","=noir","=noirs","=hardboiled","=hard-boiled"],[]),
 ("crime","Crime","#7f8c8d","genre",
  ["=crime","=crime drama","=crime film","=gangster","=gangsters","=mafia","=heist","=murder","=detective","=police","=cops","=prison","=crimen","=krimi","=polar"],[]),
 ("mystery","Mystery","#34495e","genre",
  ["=mystery","=mysteries","=whodunit","=suspense","=misterio","=sherlock holmes","=charlie chan","=mr. moto","=the saint"],[]),
 ("thriller","Thriller","#16a085","genre",
  ["thriller","=spy","=espionage","=spionage","=suspenso"],[]),
 ("western","Western","#b7791f","genre",
  ["western","=westerns","=cowboy","=cowboys","=oater","=singing cowboy","=b-western","=spaghetti western","=sagebrush"],[]),
 ("scifi","Science Fiction","#2980b9","genre",
  ["sci-fi","science fiction","scifi","=science-fiction","=robot","=robots","=alien","=aliens","=atomic age","=ciencia ficción"],[]),
 ("fantasy","Fantasy","#8e44ad","genre",
  ["=fantasy","=fantasia","=fantastique","=fairy tale","=fairy tales","=sword and sorcery","=mythology","=myth"],[]),
 ("romance","Romance","#d6336c","genre",
  ["=romance","=romantic","=romantic drama","=romantic comedy","=love story","=romantik","=romanze","=amor"],[]),
 ("action","Action","#d35400","genre",
  ["=action","=action adventure","=martial arts","=kung fu","=karate","=samurai","=swashbuckler","=stunt","=aksiyon"],[]),
 ("adventure","Adventure","#27ae60","genre",
  ["=adventure","=adventures","=jungle","=pirate","=pirates","=treasure","=expedition","=aventura","=abenteuer"],[]),
 ("musical","Music & Musicals","#f39c12","genre",
  ["musical","=music","=opera","=operetta","=dance","=jazz","=band","=singing","=müzikal","=revue"],[]),
 ("war","War","#4d5a3a","genre",
  ["=war","=war film","=wwii","=world war ii","=world war i","=wwi","=military","=combat","=guerra","=krieg","=anti-war","=propaganda"],[]),
 ("documentary","Documentary","#1abc9c","genre",
  ["documentary","documental","dokumentar","=doc","=newsreel","=newsreels","=actuality","=travelogue","=educational","=instructional"],[]),
 ("animation","Animation","#9b59b6","genre",
  ["animation","=animated","=cartoon","=cartoons","=stop motion","=stop-motion","=anime","=çizgi film"],[]),
 # Anime is animation too; the Archive's anime shelves file into both.
 ("anime","Anime","#e5547a","genre",
  ["=anime","anime series","=japanimation","=ova","=fansub","=fansubs"],[]),
 ("family","Family & Children","#45b39d","genre",
  ["=family","=children","=childrens","=children's","=kids","=juvenile","=family film"],[]),
 ("history","Historical","#8d6e63","genre",
  ["=history","=historical","=historical drama","=biography","=biopic","=period drama","=costume drama","=epic","=historia","=geschichte","=ancient rome","=medieval"],[]),
 ("serial","Serials & Chapters","#5d4037","genre",
  ["serial","=chapter","=cliffhanger","=episode","=matinee serial"],[]),
 ("short","Short Films","#95a5a6","genre",
  ["=short","=shorts","=short film","=short films","=short subject","=one-reeler","=two-reeler","=kurzfilm","=cortometraje"],[]),
 ("experimental","Experimental","#e84393","genre",
  ["experimental","=avant-garde","=avantgarde","=abstract","=surreal","=surrealism","=dada","=underground","=structural film","=video art"],[]),
 ("exploitation","Exploitation","#a93226","genre",
  ["exploitation","mexploitation","=grindhouse","=sexploitation","=roadshow","=nudie","=pre-code exploitation","=mondo","=biker","=women in prison"],[]),
 ("religious","Religious","#c39bd3","genre",
  ["jesus film","=religion","=religious","=bible","=biblical","=christian","=christ","=gospel","=faith","=missionary","=islam","=hindu"],[]),
 ("sports","Sports","#52be80","genre",
  ["=sports","=sport","=boxing","=baseball","=football","=wrestling","=racing","=olympics","=futbol","=fútbol"],[]),

 # ---- eras
 ("silent","Silent Era","#7b7b7b","era",
  ["silent"],[]),
 ("precode","Pre-Code Hollywood","#a1887f","era",
  ["pre-code","precode","pre code"],[]),
 ("colorized","Colorized","#ff7675","era",
  ["=colorized","=colourized","=colorised","=hand-colored","=hand-coloured"],[]),
 ("restored","Restored","#74b9ff","era",
  ["=restored","=restoration","=remastered","=4k restoration","=hd restoration"],[]),
 # Tape and disc transfers: the VHS Vault's shelves, and the laserdisc archive.
 # A form like Colorized, not a genre -- the picture is whatever it is, seen
 # the way it was sold for the living room.
 ("homevideo","VHS & Laserdisc","#8e7cc3","era",
  ["=vhs","=vhs rip","=vhsrip","=vhs tape","=vhs capture","=laserdisc","=laser disc"],[]),

 # ---- world cinema
 ("argentine","Argentine Cinema","#6cace4","world",
  ["cine argentino","clasico argentino","clásico argentino","=argentina","=argentine"],[]),
 ("german","German Cinema","#2d3436","world",
  ["deutscher film","third reich cinema","=germany","=german","=deutschland","=weimar","=ufa","=german expressionism","filmdokument","german experimental cinema"],[]),
 ("turkish","Turkish Cinema","#e17055","world",
  ["turkish movie","=turkish","=türk filmi","=turkey","=yesilcam","=yeşilçam"],[]),
 ("hindi","Indian Cinema","#fdcb6e","world",
  ["hindi","=india","=indian","=bollywood","=bengali","=tamil","=telugu"],[]),
 ("japanese","Japanese Cinema","#d63031","world",
  ["=japanese","=japan","=nippon","=jidaigeki","=japon"],[]),
 ("italian","Italian Cinema","#00b894","world",
  ["=italian","=italy","=italia","=italiano","=neorealism","=giallo","=peplum"],[]),
 ("french","French Cinema","#0984e3","world",
  ["=french","=france","=français","=francais","=nouvelle vague","=new wave"],[]),
 ("british","British Cinema","#636e72","world",
  ["=british","=britain","=england","=english film","=uk","=ealing","=quota quickie"],[]),
 ("soviet","Soviet & Russian","#c0392b","world",
  ["=soviet","=russian","=russia","=ussr","=mosfilm","=sovkino"],[]),
 ("mexican","Mexican Cinema","#00cec9","world",
  ["=mexican","=mexico","=méxico","=cine mexicano","=lucha libre"],[]),
 ("spanish","Spanish Language","#fab1a0","world",
  ["=spanish","=spain","=españa","=espanol","=español","=castellano","legendado"],[]),
 ("nordic","Nordic Cinema","#81ecec","world",
  ["=swedish","=sweden","=norwegian","=norway","=danish","=denmark","=finnish","=finland","=svensk","=nordisk"],[]),
 ("eastchina","Chinese Cinema","#ffeaa7","world",
  ["=chinese","=china","=mandarin","=cantonese","=hong kong","=shaw brothers","=taiwan"],[]),
 ("eastereuro","Eastern European","#dfe6e9","world",
  ["=polish","=poland","=czech","=czechoslovakia","=hungarian","=hungary","=romanian","=yugoslav","=serbian","=bulgarian"],[]),
 # ---- added clusters
 ("silentcomedy","Silent Comedy","#d4a373","genre",
  ["silent comedy","=charlie chaplin","=chaplin","=buster keaton","=keaton","=harold lloyd","=fatty arbuckle","=roscoe arbuckle","=mabel normand","=harry langdon","=the three stooges","=three stooges","=laurel and hardy","=snub pollard","=harry ‘snub’ pollard","=max linder","=charley chase","=our gang","=little rascals","=mack sennett","=keystone"],[]),
 ("povertyrow","Poverty Row","#8c7851","genre",
  ["=republic pictures","=monogram pictures","=monogram","=prc","=producers releasing corporation","=grand national","=mascot pictures","=tiffany pictures","=chesterfield","=b movie","=b-movie","=programmer"],[]),
 ("pioneers","Cinema Pioneers","#9c6644","genre",
  ["=georges méliès","=georges melies","=melies","=méliès","=d.w. griffith","=dw griffith","=griffith","=billy bitzer","=edwin s. porter","=lumière","=lumiere","=edison","=thomas edison","=alice guy","=segundo de chomón","=emile cohl","=émile cohl"],[]),
 ("greek","Greek Cinema","#48dbfb","world",
  ["=greek","=greece","ελληνική ταινία","greek movie","=ελληνικός κινηματογράφος"],[]),
 ("brazil","Portuguese & Brazilian","#10ac84","world",
  ["=brazilian","=brazil","=brasil","=portuguese","=portugal","dublado","=cinema brasileiro"],[]),
 ("dutch","Dutch Cinema","#ff9f43","world",
  ["the netherlands","=dutch","=netherlands","=holland","=nederlands"],[]),
 # ---- The Archive holds a lot of state propaganda, Third Reich material most of
 # all. It is primary historical material and worth being able to find, but it
 # should be labelled for what it is rather than folded quietly into a national
 # cinema -- nobody browsing "German Cinema" for Murnau should land in it unawares.
 ("propaganda","Propaganda & Wartime","#6e6246","genre",
  # "third reich cinema" is decided in build.py (see audit()), not here
  ["=propaganda","=propagandafilm","=nazi","=nsdap","=drittes reich","=third reich",
   "=führer","=fuehrer","=hitler","=wehrmacht","=waffen ss","=deutsche soldaten","=soldatenlied",
   "=soldatenlieder","=marschmusik","=reichsparteitag","=militärparade","=hj","=hitlerjugend",
   "=agitprop","=war effort","=home front","=why we fight","=office of war information",
   "=ministry of information","=newsreel propaganda","=wartime propaganda"],[]),
 # ---- television. These three share a board section of their own rather than
 # sitting among the film genres: an episode of a 1980s cop show is a different
 # kind of thing from a feature, and mixing them would make both harder to browse.
 # "Television" stays tag-derived -- telefilms and anthology plays that live in
 # the feature vault -- so it does not simply restate the two shelves below it.
 ("television","Television","#7f6a9e","tv",
  ["=television","=tv","=tv series","=tv show","=telefilm","=teleplay","=classic tv","=tv episode",
   "=anthology series","=sitcom"],[]),
 ("satmorning","Saturday Morning Cartoons","#b5838d","tv",[],[]),
 ("classictv","Classic TV","#7d9b76","tv",[],[]),
 ("tv80s","80s Television","#6d9dc5","tv",[],[]),
 ("tv90s","90s Television","#5f8fa8","tv",[],[]),
 # Tag-derived as well as shelf-derived, so a quiz show filed on Classic TV is
 # found here too.
 ("gameshows","Game Shows","#c79a3a","tv",
  ["=game show","=game shows","=gameshow","=gameshows","=quiz show","=quiz shows","=quiz","=panel show"],[]),
 # ---- Items that hold a whole series rather than one programme: an account's
 # worth of complete cartoon runs, plus a couple of hand-picked uploads of the
 # same shape. The episode drawer is what makes these browsable at all, so they
 # are worth a heading that says what they are -- one chip here is 65 or 90
 # instalments, not one picture.
 ("completeseries","Complete Series","#c9865b","tv",[],[]),
]

# ---- Archive collection -> genre keys.
# A curated collection is a far better signal than the subject-tag swamp, so
# membership files an item directly. Applied *after* the tag and prose passes in
# build.py, so an item still collects any genres its own metadata earns it.
# SciFi_Horror is deliberately absent: it is a two-genre shelf, so build.py
# splits it between Horror and Science Fiction instead of tagging it flat.
COLLECTION_KEYS = {
 "saturdaymorningcartoons": {"satmorning"},
 "classic_tv":              {"classictv"},
 "classic_tv_1980s":        {"tv80s"},
 "classic_tv_1990s":        {"tv90s"},
 "gameshows":               {"gameshows"},
 # The two synthetic shelves scrape.mjs invents for an uploader's account and
 # for hand-picked items (see UPLOADERS and PICKS there). They are not Archive
 # collections, but they file their items the same way a real shelf does.
 "@oasisarcade":            {"completeseries"},
 "handpicked":              {"completeseries"},
 # Hand-picked features: no shelf-wide heading at all. ITEM_KEYS below files
 # each one individually.
 "handpicked_films":        set(),
 # ---- The Moving Image Archive sweep (tools/sweep.py). `movies` is the
 # synthetic shelf every swept item carries; it files nothing by itself, since
 # build.py decides from the files whether an item is a feature or a whole run.
 # The real sub-collections it came from are kept alongside, and these say
 # what they reliably mean.
 "movies":                  set(),
 # The curated mature-cinema shelf (tools/mature-cinema.json): no heading of its
 # own here. Its films file under their own genres and national cinemas, and the
 # page adds them to Adult Cinema from their mature classification (build.mjs).
 "mature_cinema":           set(),
 "anime":                   {"anime", "animation"},
 "anime_miscellaneous":     {"anime", "animation"},
 "anime-series":            {"anime", "animation"},
 "animepacks":              {"anime", "animation"},
 "animecollection_pokemon": {"anime", "animation", "family"},
 "animecollection_onepiece":{"anime", "animation"},
 "animefansubs":            {"anime", "animation"},
 "fansubmarine":            {"anime", "animation"},
 "animationandcartoons":    {"animation"},
 "animation_unsorted":      {"animation"},
 "childrenstelevision":     {"family"},
 "vhskids":                 {"family", "homevideo"},
 "televisionmovies":        {"television"},
 "vhsvault":                {"homevideo"},
 "vhsmovies":               {"homevideo"},
 "vhstvshows":              {"homevideo"},
 "louisbbcvhs":             {"homevideo", "british"},
 "georgesretrochannel":     {"homevideo"},
 "laserdiscs":              {"homevideo"},
 "vhsconcerts_music":       {"homevideo", "musical"},
}

# Sweep shelves that are television. A feature-length item found on one is a
# telefilm or a special, and build.py files it under Television; a whole run
# from anywhere is Complete Series.
SERIES_SHELVES = {"television", "television_inbox", "childrenstelevision", "vhstvshows"}

# ---- Tag matches that must NOT file under a key. A tag containing one of these
# phrases is skipped for that key's word-start patterns (exact '=' patterns are
# unaffected). Each entry is a misfiling the category audit actually found.
EXCLUDE = {
 # "general hospital 90s soap opera daytime drama serial" is not a chapter play
 "serial":       ["soap", "daytime", "killer", "murder", "tv serial", "television serial"],
 # "western front", "western philosophy", country-and-western records
 "western":      ["western front", "western philosophy", "western united states", "western europe",
                  "western influence", "western music", "western songs", "western nude"],
 "experimental": ["experimental rocket", "experimental sound", "experimental aircraft"],
}

# ---- Hand-picked items, filed by hand. These REPLACE whatever the tag
# classifier would say: their tags are either missing (Yellow Submarine has
# none) or misleading (Cowboy Bebop is tagged "cowboy", which made it a Western).
# `year` and `creator` fill in where the item's own metadata has none or the wrong one.
ITEM_KEYS = {
 "ReadingRainbowTVSeries":        {"keys": {"completeseries", "family"}},
 "db-bebop-of-the-cowboys-1080p": {"keys": {"completeseries", "animation", "anime", "scifi", "action", "japanese"}},
 "hnbt_aeonflux":                 {"keys": {"completeseries", "animation", "scifi", "experimental"}},
 "hnbt_invaderzim":               {"keys": {"completeseries", "animation", "scifi", "comedy"}},
 "10kraftwerkpopifokusswedishtvspecial01042002":
                                  {"keys": {"musical"}},
 "the-beatles-yellow-submarine":  {"keys": {"musical", "animation", "fantasy", "family", "british"}, "year": 1968},
 "ROCKY-HORROR":                  {"keys": {"musical", "comedy", "horror", "scifi", "british"}, "year": 1975},
 # Ralph Bakshi's adult animation. The Wizards upload is dated by its upload,
 # 2026, so its year is set here; the other two carry release dates already.
 "fritz-the-cat_202512":          {"keys": {"animation", "comedy"}, "year": 1972},
 "heavy-traffic_202512":          {"keys": {"animation", "comedy", "drama"}, "year": 1973},
 "wizards.-1977.1080p.-blu-ray.x-264-oft":
                                  {"keys": {"animation", "fantasy", "scifi"}, "year": 1977,
                                   "creator": "Ralph Bakshi"},   # the upload credits Mark Wahlberg
 # Already on the programme from feature_films and classic_tv, where their tags
 # are cast lists (Fantastic Planet: no genre at all) or misleading (The
 # Tomorrow People's "slapstick" and "espionage" made it a Comedy and a
 # Thriller). The Laloux is French-Czech, here in its English dub.
 "fantastic-planet__1973":        {"keys": {"animation", "scifi", "experimental", "french"}},
 "the-tomorrow-people-1973-79":   {"keys": {"classictv", "completeseries", "scifi", "family"}},
}

# Items dropped outright: adult-only animation that rides in on a broad shelf.
# Kept narrow on purpose -- the feature vault's 60s/70s exploitation pictures
# are tagged "18+" too and they stay.
DROP_TAGS = {"r18", "r-18", "hentai"}

# Language code -> world genre key
LANG_MAP = {
 "spa":"spanish","spanish":"spanish","es":"spanish","castellano":"spanish",
 "ger":"german","deu":"german","german":"german","de":"german",
 "tur":"turkish","turkish":"turkish","tr":"turkish",
 "jpn":"japanese","japanese":"japanese","ja":"japanese",
 "hin":"hindi","hindi":"hindi",
 "fre":"french","fra":"french","french":"french","fr":"french",
 "ita":"italian","italian":"italian","it":"italian",
 "rus":"soviet","russian":"soviet","ru":"soviet",
 "swe":"nordic","swedish":"nordic","nor":"nordic","norwegian":"nordic","dan":"nordic","danish":"nordic","fin":"nordic","finnish":"nordic",
 "chi":"eastchina","zho":"eastchina","mandarin chinese":"eastchina","chinese":"eastchina","cantonese":"eastchina",
 "pol":"eastereuro","polish":"eastereuro","cze":"eastereuro","czech":"eastereuro","hun":"eastereuro","hungarian":"eastereuro","rum":"eastereuro","ron":"eastereuro",
 "gre":"greek","ell":"greek","greek":"greek",
 "por":"brazil","portuguese":"brazil","pt":"brazil",
 "dut":"dutch","nld":"dutch","dutch":"dutch",
}


# Decade browsing axis, derived from `year`. (key, label, color, lo, hi)
DECADES = [
 ("d1890","The 1890s","#5c5470",1890,1899),
 ("d1900","The 1900s","#64617a",1900,1909),
 ("d1910","The 1910s","#6b6e8a",1910,1919),
 ("d1920","The 1920s","#7a7f9a",1920,1929),
 ("d1930","The 1930s","#8a93a8",1930,1939),
 ("d1940","The 1940s","#9aa5b4",1940,1949),
 ("d1950","The 1950s","#a9b5c0",1950,1959),
 ("d1960","The 1960s","#b8c4cc",1960,1969),
 ("d1970","The 1970s","#c6d2d8",1970,1979),
 ("d1980","The 1980s","#d4dfe4",1980,1989),
 ("d1990","The 1990s","#e0e9ed",1990,1999),
 ("d2000","2000s & After","#ecf3f5",2000,2029),
]
