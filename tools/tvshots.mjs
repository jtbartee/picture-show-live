// Screenshots of the TV Guide and the On Demand lobby at the sizes the spec
// names, with real Archive media, for visual review.
//   node tools/tvshots.mjs [outdir]
import { connect, sleep } from './cdp.mjs';
import fs from 'node:fs';
const OUT = process.argv[2] || '/tmp/picture-show-tv-shots';
fs.mkdirSync(OUT, { recursive: true });
const c = await connect(9333);
const errors = [];
c.on(m => { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
await c.send('Runtime.enable'); await c.send('Page.enable');
const SIZES = [[1920, 1080], [1440, 900], [1280, 800], [768, 1024], [390, 844]];
for (const [w, h] of SIZES) {
  const mobile = w < 600;
  await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  await c.send('Page.navigate', { url: 'http://localhost:8734/index.html?s=' + Date.now() + '#/tv/channel/101' });
  await sleep(7000);
  await c.shot(`${OUT}/tv-${w}x${h}.png`);
  // the guide, scrolled into view
  await c.eval(`document.getElementById('guide').scrollIntoView()`); await sleep(600);
  await c.shot(`${OUT}/guide-${w}x${h}.png`);
  if (!mobile) {
    await c.eval(`PICTURE_SHOW_TV.setView('list')`); await sleep(400);
    await c.shot(`${OUT}/list-${w}x${h}.png`);
    await c.eval(`PICTURE_SHOW_TV.setView('grid')`);
  } else {
    await c.eval(`PICTURE_SHOW_TV.setView('grid')`); await sleep(600);
    await c.eval(`document.getElementById('guide').scrollIntoView()`); await sleep(300);
    await c.shot(`${OUT}/grid-${w}x${h}.png`);
    await c.eval(`PICTURE_SHOW_TV.setView('list')`);
  }
  await c.eval(`location.hash='#/'`); await sleep(1200);
  await c.shot(`${OUT}/lobby-${w}x${h}.png`);
  await c.eval(`localStorage.removeItem('pictureshow.tv.v1')`);
}
// fullscreen-style overlay states at 1440
await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await c.send('Page.navigate', { url: 'http://localhost:8734/index.html?s=' + Date.now() + '#/tv/channel/301' });
await sleep(6000);
await c.eval(`PICTURE_SHOW_TV.openInfo(PICTURE_SHOW_TV.state().num, PICTURE_SHOW_TV.net.after(PICTURE_SHOW_TV.state().num, Date.now(), 3)[2])`); await sleep(1500);
await c.shot(`${OUT}/info-1440x900.png`);
console.log('shots in', OUT, errors.length ? 'ERRORS: ' + errors.join(' | ') : '(no script errors)');
c.close();
