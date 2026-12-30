// Browser tests for podcasts: an episode's link plays from its second, its chapters are a tap away, a
// podcast's link brings its newest episodes, search finds both, and rooms and mixes stay with songs.
// The real Worker code answers; live_rig.mjs and worker/podcasts.mjs fake Spotify.
//   NODE_PATH=$(npm root -g) node e2e_podcasts.mjs /path/to/repo [shots-folder] [archivo.woff2]
import path from 'node:path';
import { rig, tid, TUNES } from './live_rig.mjs';
import { EP, SHOW, EPISODES } from './worker/podcasts.mjs';
import { post } from './worker/fakes.mjs';

const ROOT = process.argv[2], SHOTS = process.argv[3], FONT = process.argv[4];
let pass = 0, fail = 0;
const check = (ok, line) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + line); };
const { env, calls, errors, visitor, open, close } = await rig(ROOT, FONT);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `pod_${name}.png`), fullPage: true }); };
const until = (page, fn, arg, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const text = (page, sel) => page.locator(sel).first().innerText({ timeout: 3000 }).then(t => t.replace(/\s+/g, ' ').trim(), () => '');
const asked = page => page.evaluate(() => { const p = window.__players[0]; const l = p.asked.filter(a => a.load).pop() || {}; return { uri: p.uri, at: l.at, playing: p.playing, pos: Math.round(p.pos / 1000) }; });
const secs = Object.fromEntries(Object.entries(EPISODES).map(([i, e]) => [i, e.secs]));
const guest = async opts => { const c = await visitor(opts); await c.addInitScript(s => { Object.assign(window.__secs = window.__secs || {}, s); }, secs); return c; };

try {
  console.log('### An episode’s link');
  const pc = await guest({ size: { width: 1280, height: 900 } }), phone = await guest({ phone: true });
  let p = await open(pc, `/episode/${EP.long}$1:01:09`);
  check(await until(p, () => window.__players && window.__players[0] && window.__players[0].playing), 'it starts by itself');
  let a = await asked(p);
  check(a.uri === 'spotify:episode:' + EP.long && a.at === 3669 && a.pos >= 3669, `as an episode, from 1:01:09 (${a.uri.slice(0, 16)}… at ${a.at} s)`);
  check(new URL(p.url()).pathname === `/episode/${EP.long}$3669`, `the address stays an episode’s: ${new URL(p.url()).pathname}`);
  await p.waitForSelector('.row.resolved');
  check(await text(p, '.row .title') === '#507 – A Long Talk' && await text(p, '.row .artist') === 'The Long Talk' && await p.$eval('.row .t-start', i => i.value) === '1:01:09', 'its title, its podcast, and 1:01:09 in the box');
  check(await until(p, () => document.querySelectorAll('.chapters button').length === 5), `its chapters are there without a tap: ${(await p.$$eval('.chapters button', bs => bs.map(b => b.innerText.replace(/\s+/g, ' ')))).join(' | ')}`);
  check(await p.$$eval('.chapters button', bs => bs.map(b => b.getAttribute('aria-current')).join()) === 'false,false,false,true,false', 'the one it started at is marked');
  await shot(p, 'episode');
  await p.click('.chapters button:nth-child(1) >> nth=2');
  check(await until(p, at => { const l = window.__players[0].asked.filter(x => x.load).pop(); return l && l.at === at && window.__players[0].playing; }, 1484), 'a tap on a chapter plays it from there');
  check(new URL(p.url()).pathname === `/episode/${EP.long}$1484` && await p.$eval('.row .t-start', i => i.value) === '24:44', 'and the time box and address follow');
  check(!calls.some(c => c.what === 'GET /hook' ), 'nobody asks where its chorus is');
  await p.fill('.row .t-end', '25:10');
  await p.click('#copyBtn');
  let copied = '';
  for (let i = 0; i < 20 && !copied; i++) { await p.waitForTimeout(150); copied = await p.evaluate(() => navigator.clipboard.readText().catch(() => '')); }
  check(copied.endsWith(`/episode/${EP.long}$1484-1510`), `Copy link: …${copied.slice(-42)}`);

  console.log('### Other ways in');
  p = await open(phone, '/');
  await p.waitForSelector('#rows input.song');
  await p.fill('#rows input.song', `https://open.spotify.com/episode/${EP.none}?si=abc&t=600`);
  await p.keyboard.press('Tab');
  check(await until(p, () => document.querySelector('.row.episode')) && await p.$eval('.row .t-start', i => i.value) === '10:00', 'Spotify’s own link with a time, pasted on a phone: from 10:00');
  await p.waitForSelector('.row.episode .chapters-btn');
  await p.click('.row.episode .chapters-btn');
  check(await until(p, () => /lists no chapters/.test((document.querySelector('.chapters') || {}).innerText || '')), `no chapters: “${await text(p, '.chapters')}”`);
  check(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'nothing runs off a phone’s screen');
  p = await open(pc, `/track/${EP.acq}$32`);
  check(await until(p, id => { const x = window.__players && window.__players[0]; return x && x.uri === 'spotify:episode:' + id && x.playing && x.pos >= 32000; }, EP.acq), 'an episode’s ID in a song’s address still plays, as the episode it is');
  p = await open(pc, `/episode/${EP.hosted}`);
  check(await until(p, () => document.querySelector('.chapters-btn')), 'an episode with no chapters in its notes');
  await p.click('.chapters-btn');
  check(await until(p, () => document.querySelectorAll('.chapters button').length === 1) && /Spotify’s highlight/.test(await text(p, '.chapters')), `has the part Spotify picked: ${await text(p, '.chapters')}`);

  console.log('### A list with both');
  p = await open(pc, `/playlist/${tid(0)}$10-14,${EP.long}$184-187,${tid(1)}$20-24`);
  await until(p, () => document.querySelectorAll('.row.resolved').length === 3);
  await p.click('#playBtn');
  check(await until(p, id => window.__players[0].uri === 'spotify:episode:' + id && window.__players[0].playing, EP.long, 20000), 'after the song, the episode plays its part');
  check(await until(p, id => window.__players[0].uri === 'spotify:track:' + id && window.__players[0].playing, tid(1), 20000), 'then the next song');

  console.log('### Not logged into Spotify');
  p = await open(await guest({ preview: true, size: { width: 1280, height: 900 } }), `/episode/${EP.long}$1:01:09`);
  check(await until(p, () => { const x = window.__players && window.__players[0]; return x && x.asked.filter(y => y.load).length >= 2 && x.playing && x.asked.filter(y => y.load).pop().at === 0; }), 'the minute Spotify gives plays from its start, where the real player would sit silent at its end');
  check(/preview/i.test(await text(p, '#status')) || /Log in/i.test(await text(p, '#status')) || /Playing/.test(await text(p, '#status')), `and it says so: “${await text(p, '#status')}”`);

  console.log('### A podcast’s link');
  p = await open(pc, `/show/${SHOW}`);
  check(await until(p, () => document.querySelectorAll('.row.episode').length === 3), `its newest episodes: ${(await p.$$eval('.row .title', t => t.map(x => x.textContent))).join(' | ')}`);
  const head = await text(p, '#sourceHead');
  check(/The Long Talk/.test(head) && /3 newest of 508 episodes/.test(head) && !/best part/i.test(head), `the source and the count: “${head.slice(0, 120)}”`);
  check(await p.$$eval('.list-actions button', bs => bs.map(b => b.textContent.trim()).join('|')).then(t => !/live room/i.test(t) && t.length > 0), 'Play, and no live room (rooms are for songs)');
  await shot(p, 'show');
  await p.click('.row:nth-child(2) .chapters-btn');
  await until(p, () => document.querySelectorAll('.chapters button').length === 4);
  await p.click('.chapters button >> nth=2');
  check(await until(p, id => { const x = window.__players[0]; const l = x.asked.filter(y => y.load).pop(); return x.uri === 'spotify:episode:' + id && l.at === 244 && x.playing; }, EP.acq), 'a chapter of the second one plays from its time');
  p = await open(phone, `/show/${SHOW}`);
  await until(p, () => document.querySelectorAll('.row.episode').length === 3);
  await p.click('.row:nth-child(1) .chapters-btn');
  await until(p, () => document.querySelectorAll('.chapters button').length === 5);
  check(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'on a phone, nothing runs off the screen');
  check(await text(p, '#rowsLabel') === 'Episodes' && /^3 episodes/.test(await text(p, '#plCount')), `it counts episodes, not songs: ${await text(p, '#plCount')}`);
  check(await p.$$eval('.row .title', t => t.every(x => x.scrollWidth <= x.clientWidth + 1 && x.scrollHeight <= x.clientHeight + 1)), 'and their titles show whole');
  await shot(p, 'show_phone');

  console.log('### Search');
  p = await open(pc, '/');
  await p.waitForSelector('#rows input.song');
  await p.type('#rows input.song', 'the long talk', { delay: 15 });
  check(await until(p, () => document.querySelectorAll('.finds li').length >= 2), `“the long talk”: ${(await p.$$eval('.finds li', l => l.map(x => x.innerText.replace(/\s+/g, ' ')))).join(' | ')}`);
  check(/^The Long Talk Podcast$/.test((await text(p, '.finds li')).trim()), 'called just that, the podcast comes first');
  await shot(p, 'search');
  await p.click('.finds li');
  check(await until(p, () => document.querySelectorAll('.row.episode').length === 3), 'and brings its newest episodes');
  p = await open(pc, '/');
  await p.waitForSelector('#rows input.song');
  await p.type('#rows input.song', TUNES[0][0], { delay: 15 });
  await until(p, () => document.querySelectorAll('.finds li').length);
  check((await text(p, '.finds li')).startsWith(TUNES[0][0]), 'a song’s name still finds the song first');

  console.log('### Rooms and mixes are for songs');
  const [, room] = await post('/live/open', { title: 'Songs only' }, env, { ip: '3.3.3.3' });
  p = await open(phone, '/live/' + room.code);
  await p.waitForSelector('.lv-find input');
  await p.fill('.lv-find input', `https://open.spotify.com/episode/${EP.long}`);
  check(await until(p, () => /Rooms play songs, not podcasts/.test(document.body.innerText)), `an episode’s link in a live room: “${await text(p, '.lv-news')}”`);
  await p.fill('.lv-find input', `https://open.spotify.com/track/${tid(3)}`);
  check(await until(p, t => (document.querySelector('.lv-found .lv-t') || {}).textContent === t, TUNES[3][0]), 'a song’s link there still works');
  p = await open(phone, '/party');
  await p.click('.pm-paste summary');
  await p.fill('.pm-paste textarea', `https://open.spotify.com/episode/${EP.long}`);
  await p.click('.pm-paste .lv-go');
  check(await until(p, () => /No song links in that/.test(document.body.innerText)), 'Party Mode mixes songs only');
  check(errors.length === 0, `no script errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
} catch (e) { check(false, 'stopped: ' + e.message.split('\n').slice(0, 3).join(' ')); console.log(errors.slice(0, 5)); }
console.log(`\n${pass} passed, ${fail} failed`);
await close();
process.exit(fail ? 1 : 0);
