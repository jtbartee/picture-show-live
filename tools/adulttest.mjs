// Adult titles in On Demand (docs/MATURE-CINEMA.md): hidden until the viewer turns
// them on, one choice with the TV guide's adult channels, nothing reviewed as
// explicit or excluded published at all. Needs the page on 8733 and Chrome on 9333,
// like tools/smoke.mjs.
import { connect, sleep } from './cdp.mjs';
import fs from 'fs';
import zlib from 'zlib';
const ROOT = new URL('../', import.meta.url).pathname;
const U = 'http://localhost:8733/index.html';
const c = await connect(9333);
const errors = [];
c.on(m => { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
await c.send('Runtime.enable'); await c.send('Page.enable');
await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
function ok(label, cond, extra = '') { console.log((cond ? '  PASS  ' : '  FAIL  ') + label + (extra ? ' — ' + extra : '')); if (!cond) process.exitCode = 1; }
const ev = s => c.eval(s);
async function fresh(hash = '') {
  await c.send('Page.navigate', { url: U + '?cb=' + Date.now() + hash }); await sleep(2500);
}

const M = JSON.parse(zlib.gunzipSync(fs.readFileSync(ROOT + 'data/tv-classes.json.gz'))).mature;
const withheld = Object.keys(M).filter(k => M[k].od === 'withheld');
const reclassified = Object.keys(M).filter(k => M[k].od === 'public' && M[k].cls === 'general');
const TIERRA = 'el-ultimo-amor-en-tierra-del-fuego-isabel-sarli-full-movie-argentina-1979';
// the review of the withheld titles (docs/CLASSIFICATION-AUDIT.md): restored ones are published behind 18+,
// explicit adult films on the Adult Cinema shelf but on no channel; the rest stay unpublished
const RESTORED = ['cafe-flesh101', 'bang-bang-usa-1976-cj-laing-marlene-willoughby', 'alice-in-wonderland-1976', 'love.-camp.-7.1969.1080p.-blu-ray.-h-264.-aac-rarbg',
  'filmography-david-decoteau', 'filmography-herschell-gordon-lewis', 'filmography-bill-zebub', 'labyrinth-1999'];
const STILL = ['debbie-does-dallas-1978-blu-ray-1080p-ddp-2-0-x-265-sm-737', 'taboo.-1980-720p', 'STAGANEW', 'screwballs-1983', 'DiaryofaNudist', 'temptation-of-the-mask'];
const EXPLICIT = Object.keys(M).filter(k => M[k].sexual === 'explicit');

// ---- a first visit: nothing adult in sight
await fresh(); await ev(`localStorage.clear()`); await fresh();
const st = await ev(`(()=>{const P=PICTURE_SHOW, M=P.mature, ids=Object.keys(M);
  const od=new Set(CINEMA_DATA.films.map(f=>f[0]));
  const cat=P.CATS.find(c=>c.key==='adult');
  const sample=ids.find(k=>M[k]==='erotic'&&/^[\\x20-\\x7e]+$/.test(P.byId[k].title)&&P.byId[k].title.length>12);
  return {n:ids.length, all:CINEMA_DATA.films.length, browse:P.FILMS.length, inBrowse:P.FILMS.filter(f=>M[f.id]).length,
    inCats:P.CATS.reduce((a,c)=>a+c.films.filter(f=>M[f.id]).length,0), cat:!!cat, catN:cat?cat.films.length:-1,
    byId:ids.every(k=>P.byId[k]), sample, sampleTitle:sample&&P.byId[sample].title,
    count:document.getElementById('count').textContent,
    chip:!!document.querySelector('#genreBoard .sec[data-sec="adult"] .chip .x18'),
    secHidden:document.querySelector('#genreBoard .sec[data-sec="adult"]').hidden,
    hideBtn:!!document.querySelector('#genreBoard .sec[data-sec="adult"] .btn'),
    on:P.adultTitles(), chips:document.querySelectorAll('#genreBoard .chip').length, cats:CINEMA_DATA.cats.length};})()`);
ok('adult titles are classified', st.n > 400, st.n + ' titles');
ok('hidden from browsing by default', st.inBrowse === 0 && st.inCats === 0 && st.browse === st.all - st.n, `${st.browse} of ${st.all} browsable`);
ok('the lobby counts only what it shows', st.count.startsWith(st.browse.toLocaleString('en-US') + ' titles'), st.count);
ok('the TV guide can still find every adult film', st.byId);
ok('the Adult section offers its chip, marked 18+', st.chip && !st.secHidden && !st.hideBtn);
ok('every category still has a chip', st.chips === st.cats, st.chips + ' chips, ' + st.cats + ' categories');
const word = st.sampleTitle.replace(/\(.*/, '').trim();
ok('search finds no adult title', (await ev(`PICTURE_SHOW.search(${JSON.stringify(word)}).filter(f=>PICTURE_SHOW.mature[f.id]).length`)) === 0, word);
ok('recently watched leaves them out', await ev(`(()=>{localStorage.setItem('pictureshow.v1',JSON.stringify({seen:{${JSON.stringify(st.sample)}:Date.now()},pos:{}}));return true;})()`));
const leak = await ev(`(()=>{const s=JSON.stringify(CINEMA_DATA.films.map(f=>f[0]));return ${JSON.stringify(withheld)}.filter(k=>s.indexOf(JSON.stringify(k))>=0);})()`);
ok('a film reclassified as an ordinary drama is for everyone, under its genres', await ev(`(()=>{const P=PICTURE_SHOW,f=P.FILMS.find(f=>f.id===${JSON.stringify(TIERRA)});
  return !!f && !P.mature[f.id] && P.CATS.find(c=>c.key==='drama').films.includes(f) && P.CATS.find(c=>c.key==='romance').films.includes(f)
    && !P.CATS.find(c=>c.key==='family').films.includes(f);})()`), 'El último amor en Tierra del Fuego (1979)');
ok('every reclassified film is browsable without the 18+ choice', (await ev(`(()=>{const ids=new Set(PICTURE_SHOW.FILMS.map(f=>f.id));return ${JSON.stringify(reclassified)}.filter(k=>!ids.has(k)).length;})()`)) === 0, reclassified.length + ' films');
ok('the Adult Documentary chip is offered, marked 18+, and Real Sex is not browsable', await ev(`!!document.querySelector('#genreBoard .sec[data-sec="adult"] .chip .x18') && document.querySelectorAll('#genreBoard .sec[data-sec="adult"] .chip').length===2 && !PICTURE_SHOW.FILMS.some(f=>f.id==='hborealsex') && PICTURE_SHOW.mature.hborealsex==='adultdoc'`));
ok('restored titles are published, behind the 18+ choice', (await ev(`(()=>{const s=new Set(CINEMA_DATA.films.map(f=>f[0]));return ${JSON.stringify(RESTORED)}.every(k=>s.has(k)&&PICTURE_SHOW.mature[k]&&!PICTURE_SHOW.FILMS.some(f=>f.id===k));})()`)), RESTORED.length + ' checked');
ok('titles that remain withheld are not', withheld.length === 30 && STILL.every(k => withheld.includes(k)), withheld.length + ' withheld');
ok('explicit adult films are on the Adult Cinema shelf and on no channel', EXPLICIT.length >= 12 && EXPLICIT.every(k => M[k].cls === 'adult-cinema' && M[k].channel === 'none' && M[k].od === 'adult') &&
   (await ev(`(()=>{const ci=CINEMA_DATA.cats.findIndex(c=>c[0]==='adult');return ${JSON.stringify(EXPLICIT)}.every(k=>{const f=CINEMA_DATA.films.find(f=>f[0]===k);return f&&f[6].includes(ci);});})()`)), EXPLICIT.length + ' films');
ok('a compilation\'s withheld films are left out of its list of films', await ev(`(()=>{const P=PICTURE_SHOW,h=(id,n)=>P.partHidden({id},{label:n,video:n+'.mp4'});
  return h('filmography-david-decoteau','1994. Test Tube Teens from the Year 2000') && !h('filmography-david-decoteau','1986. Dreamaniac')
    && h('filmography-herschell-gordon-lewis','1963. Scum of the Earth') && h('filmography-herschell-gordon-lewis','1963. Goldilocks and the Three Bares')
    && !h('filmography-herschell-gordon-lewis','1961-1. Living Venus') && !h('filmography-herschell-gordon-lewis','1971. Black Love')
    && !h('filmography-bill-zebub','2001. How Many Times Has This Happened to You') && !h('hborealsex','Real Sex 01');})()`));
ok('nothing withheld (explicit, or a question of age or consent) is published', leak.length === 0 && withheld.length > 0, withheld.length + ' withheld' + (leak.length ? ', leaked: ' + leak.join(' ') : ''));
await fresh();
ok('recently watched leaves them out (after reload)', await ev(`document.getElementById('btnSeen').hidden`));

// ---- the chip asks; "not now" changes nothing
await ev(`document.querySelector('#genreBoard .sec[data-sec="adult"] .chip').click()`); await sleep(300);
ok('the chip asks first', await ev(`document.getElementById('odAdultAsk').open`));
await ev(`document.getElementById('odAdultNo').click()`); await sleep(300);
ok('"not now" closes and changes nothing', !(await ev(`document.getElementById('odAdultAsk').open`)) && !(await ev(`PICTURE_SHOW.adultTitles()`)));

// ---- a link to an adult film asks too; "not now" goes back to the lobby
await fresh('#/f/' + encodeURIComponent(st.sample));
ok('a link to an adult film asks first', await ev(`document.getElementById('odAdultAsk').open && !document.body.classList.contains('playing')`));
await ev(`document.getElementById('odAdultNo').click()`); await sleep(500);
ok('"not now" leaves for the lobby', (await ev(`location.hash`)) === '#/' && !(await ev(`document.body.classList.contains('playing')`)), await ev(`location.hash`));
await fresh('#/g/adult');
ok('so does a link to the shelf', await ev(`document.getElementById('odAdultAsk').open`));
await ev(`document.getElementById('odAdultYes').click()`); await sleep(800);
const on = await ev(`(()=>{const P=PICTURE_SHOW;return {on:P.adultTitles(), hash:location.hash, show:!document.getElementById('showcase').hidden,
  title:document.getElementById('scTitle').textContent, meta:document.getElementById('scMeta').textContent,
  pref:JSON.parse(localStorage.getItem('pictureshow.tv.v1')||'{}').adult, tv:document.getElementById('gAdult').getAttribute('aria-pressed'),
  browse:P.FILMS.length, fam:P.CATS.filter(c=>c.key==='family').reduce((a,c)=>a+c.films.filter(f=>P.mature[f.id]).length,0),
  shelf:P.CATS.find(c=>c.key==='adult').films.filter(f=>!/^(erotic|sexploitation|sexcomedy|cult|rated|nudity|mature)$/.test(P.mature[f.id])).length,
  docs:P.CATS.find(c=>c.key==='adultdoc').films.map(f=>f.id),
  hideBtn:!!document.querySelector('#genreBoard .sec[data-sec="adult"] .btn')};})()`);
ok('"show adult titles" opens the shelf', on.on && on.hash === '#/g/adult' && on.show && /Adult Cinema/.test(on.title), on.meta);
ok('remembered with the TV guide\'s preferences', on.pref === true);
ok('the TV guide follows', on.tv === 'true');
ok('every title is browsable', on.browse === st.all, on.browse + '');
ok('the Adult Cinema shelf holds only adult cinema', on.shelf === 0);
ok('the Adult Documentary shelf holds Real Sex once adult titles are on', on.docs.includes('hborealsex'), on.docs.length + ' documentaries');
ok('no adult title under Family', on.fam === 0);
ok('"hide adult titles" is offered', on.hideBtn);
ok('search finds adult titles now', (await ev(`PICTURE_SHOW.search(${JSON.stringify(word)}).filter(f=>PICTURE_SHOW.mature[f.id]).length`)) > 0);
await fresh('#/f/' + encodeURIComponent(st.sample));
const dec = await c.eval(`PICTURE_SHOW.loadProgrammes(PICTURE_SHOW.byId['filmography-david-decoteau']).then(e=>({n:e.length,ttt:e.filter(x=>/test tube/i.test(x.label+x.video)).length}),e=>({err:String(e)}))`, true);
ok('the DeCoteau compilation, as the Archive lists it, plays without Test Tube Teens', dec.n > 40 && dec.ttt === 0, JSON.stringify(dec));
ok('a link to an adult film plays when they are on', await ev(`document.body.classList.contains('playing') && !document.getElementById('odAdultAsk').open`));

// ---- hiding them while one plays closes it; the TV guide follows
await ev(`document.querySelector('#genreBoard .sec[data-sec="adult"] .btn').click()`); await sleep(800);
const off = await ev(`({on:PICTURE_SHOW.adultTitles(), playing:document.body.classList.contains('playing'), tv:document.getElementById('gAdult').getAttribute('aria-pressed'),
  pref:JSON.parse(localStorage.getItem('pictureshow.tv.v1')||'{}').adult, browse:PICTURE_SHOW.FILMS.length})`);
ok('"hide adult titles" hides them again', !off.on && off.browse === st.browse && off.pref === false);
ok('the film playing is closed', !off.playing);
ok('the TV guide follows', off.tv === 'false');

// ---- and the other way: the TV guide's switch turns On Demand's on
await fresh('#/tv');
await ev(`document.getElementById('gAdult').click()`); await sleep(300);
ok('the guide asks', await ev(`document.getElementById('tvAdultAsk').open`));
await ev(`document.getElementById('tvAdultYes').click()`); await sleep(500);
ok('the guide\'s switch turns On Demand\'s adult titles on', await ev(`PICTURE_SHOW.adultTitles() && PICTURE_SHOW.FILMS.length===CINEMA_DATA.films.length`));
await ev(`document.getElementById('gAdult').click()`); await sleep(500);
ok('and off', await ev(`!PICTURE_SHOW.adultTitles() && PICTURE_SHOW.FILMS.filter(f=>PICTURE_SHOW.mature[f.id]).length===0`));
await ev(`localStorage.clear()`);
ok('no exceptions', errors.length === 0, errors.slice(0, 3).join(' | '));
c.close();
