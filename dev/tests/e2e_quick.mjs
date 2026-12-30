// Browser tests for the front page's deck (a picture beside each line) and for playing the charts in
// one tap: a chart on the charts page plays as soon as it opens, and a chart's page opens a live room
// in one tap that starts playing by itself. The real Worker code answers; live_rig.mjs fakes the rest.
//   NODE_PATH=$(npm root -g) node e2e_quick.mjs /path/to/repo [shots-folder] [archivo.woff2]
import path from 'node:path';
import { rig, tid, TUNES } from './live_rig.mjs';
import { PAGES } from './worker/fakes.mjs';

const ROOT = process.argv[2], SHOTS = process.argv[3], FONT = process.argv[4];
let pass = 0, fail = 0;
const check = (ok, line) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + line); };

// Spotify's Top 50 worldwide (its ID from charts/spotify.json), as its embed page shows it
const TOP50 = '37i9dQZEVXbMDoHDwVN2tF';
const entity = e => `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: e } } } } })}</script></body></html>`;
PAGES[TOP50] = entity({ type: 'playlist', name: 'Top 50 - Global', title: 'Top 50 - Global', subtitle: 'Spotify',
  trackList: TUNES.map((t, i) => ({ uri: `spotify:track:${tid(i)}`, title: t[0], subtitle: t[1], duration: t[2] * 1000 })) });
// one of Spotiky's own charts (/charts/<slug>), with no Spotify playlist behind it
const OWN = { title: 'Test chart', blurb: 'For the tests.', method: 'Picked by hand.', ranked: true, items: TUNES.slice(0, 6).map((t, i) => ({ rank: i + 1, id: tid(5 - i), title: t[0], artist: t[1] })) };

const { env, base, calls, errors, visitor, open, close } = await rig(ROOT, FONT);
const shot = async (page, name, full = false) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `quick_${name}.png`), fullPage: full }); };
const until = (page, fn, arg, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const playing = page => page.evaluate(() => { const p = (window.__players || []).find(x => x.playing); return p ? p.id : null; });
const text = (page, sel) => page.locator(sel).first().innerText({ timeout: 3000 }).then(t => t.replace(/\s+/g, ' ').trim(), () => '');

console.log('### The front page: a line and a picture for each thing it does');
const phone = await visitor({ phone: true });
let p = await open(phone, '/');
await p.waitForSelector('.pitch');
const rows = await p.$$eval('.pitch li', ls => ls.map(l => ({ title: l.querySelector('b').textContent, line: l.querySelector('.pitch-words > span').textContent.replace(/\s+/g, ' ').trim(),
  pic: !!l.querySelector('.pitch-pic svg'), href: (l.querySelector('a') || {}).getAttribute ? l.querySelector('a').getAttribute('href') : null })));
check(rows.length === 5 && rows.every(r => r.pic), `five lines, each with a picture: ${rows.map(r => r.title).join(' | ')}`);
check(rows.map(r => r.href).join() === ',,/charts,/live,/party', 'the first two are the box below; the charts, live rooms and Party Mode are a tap away');
const words = rows.reduce((n, r) => n + (r.title + ' ' + r.line).split(/\s+/).length, 0);
check(words <= 66, `${words} words in the five lines, where the paragraphs they replace had 115`);
const box = await p.$eval('.pitch li:nth-child(4)', l => { const a = l.getBoundingClientRect(), pic = l.querySelector('.pitch-pic').getBoundingClientRect(), w = l.querySelector('.pitch-words').getBoundingClientRect();
  return { side: pic.right <= w.left && Math.abs((pic.top + pic.bottom) / 2 - (w.top + w.bottom) / 2) < 12, fits: a.right <= document.documentElement.clientWidth }; });
check(box.side && box.fits && await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'on a phone, the pictures sit beside the words, and nothing runs off the screen');
const input = await p.$eval('.pitch', u => u.getBoundingClientRect().bottom);
const field = await p.$eval('#rows input', i => i.getBoundingClientRect().top);
check(field < 844 && field > input, `the box to type in is still on the first screen (at ${Math.round(field)}px)`);
await shot(p, 'front_phone');
await p.click('#copyTipsBtn');
check(await p.isVisible('#copyTips') && (await p.$$('#copyTips li')).length === 3, 'How to copy a whole playlist opens its three tips');
await p.click('.pitch .link-btn');
check(await p.isVisible('#historyPanel'), 'your listening history opens from its line');
const es = await open(await visitor({ phone: true, locale: 'es-ES' }), '/');
await es.waitForSelector('.pitch');
const esRows = await es.$$eval('.pitch li', ls => ls.map(l => l.querySelector('b').textContent + ' / ' + l.querySelector('.pitch-words > span').textContent.replace(/\s+/g, ' ').trim()));
check(esRows[0] === 'Cualquier canción o pódcast, desde cualquier segundo. / Escribe su nombre o pega su enlace.'
  && esRows[1] === 'Playlists enteras, cada canción desde su mejor parte. / Pega una playlist o un álbum de Spotify, o usa tu historial de escucha.'
  && /^¿2500 canciones\?/.test(esRows[4]) && await text(es, '.top-notes .fine') === 'Inicia sesión en Spotify en este navegador para oír canciones completas. Cómo copiar una playlist entera',
  `in Spanish too: ${esRows[3]}`);
const pc = await visitor({ size: { width: 1280, height: 900 } });
await shot(await open(pc, '/'), 'front_computer');

console.log('### A chart in one tap');
p = await open(phone, '/charts/world');
await p.waitForSelector('.real-charts a[href="/charts/world/spotify#play"] ol', { timeout: 30000 });
const hrefs = await p.$$eval('.chart-list a', as => as.map(a => a.getAttribute('href')));
check(hrefs.length >= 3 && hrefs.every(h => h.endsWith('#play')), `every chart on the charts page plays when it opens (${hrefs.length} of them)`);
check((await p.$$eval('.chart-list .chart-go', s => s.length)) === hrefs.length, 'and each shows a play button');
await shot(p, 'charts_phone');
await Promise.all([p.waitForURL('**/charts/world/spotify**'), p.click('.real-charts a[href="/charts/world/spotify#play"]')]);
check(await until(p, () => (window.__players || []).some(x => x.playing), null, 15000), 'one tap on Top 50: it opens and plays');
check(await playing(p) === tid(0) && !new URL(p.url()).hash, `the first song first (${await playing(p)}), and the address is the chart’s own again`);
check(await p.isVisible('.list-actions .list-play') && await p.isVisible('.list-actions .list-room')
  && await text(p, '.list-room-note') === 'The list plays by itself, and people send songs from their phones.', 'at the top of the chart: Play, and Open a live room, with what a room does');
await shot(p, 'chart_phone');

console.log('### A live room in one tap');
await p.evaluate(() => (window.__players || []).forEach(x => x.playing && x.pause && x.pause()));
const before = calls.filter(c => c.what === 'POST /live/open').length;
await Promise.all([p.waitForURL(/\/live\/[0-9a-z]{4,6}$/), p.click('.list-actions .list-room')]);
const code = new URL(p.url()).pathname.split('/')[2];
check(calls.filter(c => c.what === 'POST /live/open').length === before + 1, `no form: one tap opened room ${code}`);
const opened = JSON.parse(calls.filter(c => c.what === 'POST /live/open').pop().body);
check(opened.list.type === 'songs' && opened.list.name === 'Spotify Top 50, worldwide' && opened.songs.length === TUNES.length && opened.songs[0] === tid(0) && opened.from === 'any',
  'with the chart’s songs in order, and anyone can send a song too');
check(await until(p, () => (window.__players || []).some(x => x.playing), null, 15000) && !/start=1/.test(p.url()), 'the host’s page starts playing by itself');
check(await p.evaluate(() => { const on = (window.__players || []).find(x => x.playing); return on && on.id; }) === tid(0), 'the chart’s first song');
const ears = await p.$$eval('.lv-ear', es => es.map(e => ({ empty: e.classList.contains('is-empty'), h: e.getBoundingClientRect().height, hidden: e.hidden })));
check(ears.every(e => e.hidden || !e.empty || e.h === 0), `no empty player boxes: ${ears.map(e => (e.hidden ? 'hidden' : e.empty ? 'folded' : Math.round(e.h) + 'px')).join(', ')}`);
await shot(p, 'host_phone');
const guest = await open(await visitor({ phone: true }), `/live/${code}`);
check(await until(guest, n => document.querySelectorAll('.lv-songs li').length >= n - 1 && /On now: /.test(document.body.innerText), TUNES.length, 10000),
  'a guest’s phone shows what’s on, and the chart to ask for songs from');
await shot(guest, 'guest_phone');

console.log('### One of Spotiky’s own charts');
const ctx = await visitor({ phone: true });
const own = await ctx.newPage();
own.on('pageerror', e => errors.push(`own chart: ${e.message}`));
await own.route('**/charts/quick-test.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(OWN) }));
await own.goto(base + '/charts/quick-test#play');
check(await until(own, () => (window.__players || []).some(x => x.playing), null, 15000) && await playing(own) === tid(5), 'it plays from its first song when opened with #play');
await own.evaluate(() => (window.__players || []).forEach(x => x.playing && x.pause && x.pause()));
await Promise.all([own.waitForURL(/\/live\/[0-9a-z]{4,6}$/), own.click('.list-actions .list-room')]);
const body2 = JSON.parse(calls.filter(c => c.what === 'POST /live/open').pop().body);
check(body2.list.type === 'songs' && body2.list.id === null && body2.list.name === 'Test chart' && body2.songs.join() === OWN.items.map(i => i.id).join(), 'a room from a list with no Spotify playlist behind it: its songs, in order');
check(await until(own, () => (window.__players || []).some(x => x.playing), null, 15000), 'and it plays by itself too');
const line = await own.$$eval('.lv-queue .lv-t', n => n.map(x => x.textContent));
check(line.length >= 4 && line[0] === TUNES[4][0], `what’s next is the chart’s second song (${line[0]})`);

check(!errors.length, `no script errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
console.log(`\n${pass} passed, ${fail} failed`);
await close();
process.exit(fail ? 1 : 0);
