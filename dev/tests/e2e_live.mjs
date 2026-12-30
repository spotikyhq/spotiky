// Browser tests for live rooms (live.js): opening one, sending songs from phones, the host's controls
// with two Spotify players, the big screen and the OBS card, a Twitch chat, a second device, a
// connection that drops, and the ten other languages. Hosts, fans and screens are separate browsers,
// and the real Worker code (worker/worker.mjs) answers them; live_rig.mjs has the stand-ins.
//   NODE_PATH=$(npm root -g) node e2e_live.mjs /path/to/repo [shots-folder] [archivo.woff2]
import path from 'node:path';
import { rig, state, tid, TUNES, ARTIST, mmss } from './live_rig.mjs';
import { post, one, all } from './worker/fakes.mjs';

const ROOT = process.argv[2], SHOTS = process.argv[3], FONT = process.argv[4];
let pass = 0, fail = 0;
const check = (ok, line) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + line); };
const { env, base, calls, errors, visitor, open, close } = await rig(ROOT, FONT);
const shot = async (page, name, full = false) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `live_${name}.png`), fullPage: full }); };
const text = (page, sel) => page.locator(sel).first().innerText({ timeout: 3000 }).then(t => t.replace(/\s+/g, ' ').trim(), () => '');
const seen = (page, sel) => page.locator(sel).first().isVisible().catch(() => false);
const until = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const says = (page, sel, words, timeout = 8000) => until(page, ([s, w]) => [...document.querySelectorAll(s)].some(n => n.offsetParent !== null && n.innerText.replace(/\s+/g, ' ').includes(w)), [sel, words], timeout);
const players = page => page.evaluate(() => (window.__players || []).map(p => ({ id: p.id, playing: p.playing, pos: p.pos / 1000, asked: p.asked })));
const onNow = async page => (await players(page)).filter(p => p.playing).map(p => TUNES.findIndex((_, i) => tid(i) === p.id));
const look = page => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));   // coming back to a page makes it ask for news
const queue = page => page.$$eval('.lv-queue .lv-t', n => n.map(x => x.textContent));
const T = i => TUNES[i][0];
const fan = (code, n, song, more = {}) => post('/live/send', { code, me: 'some-other-browser-' + String(n).padStart(4, '0'), track: tid(song), start: 60, end: 82, ...more }, env, { ip: '9.9.9.' + (n % 250) });
const best = i => Math.round(TUNES[i][2] * 0.3);   // where the Worker's guess starts, with no lyrics to go by; it runs 22 seconds

console.log('### Opening a room');
const pc = await visitor();
let p = await open(pc, '/live');
await says(p, '.lv-headline', 'Your crowd sends the songs');
check(await text(p, '.lv-headline') === 'Your crowd sends the songs. You play the best part of each.' && await p.getAttribute('.top-live', 'aria-current') === 'page', 'spotiky.com/live says what it is');
check((await p.title()) === 'Spotiky Live: your crowd sends the songs' && !(await seen(p, '#playlistView')) && !(await seen(p, '#editorHint')), 'without the song list and its notes');
const uses = {};
for (const use of ['A show', 'A stream', 'New music', 'A party']) {
  await p.click(`.uses button:has-text("${use}")`);
  uses[use] = [await p.inputValue('#lvTitle'), await text(p, '.lv-stage .lv-poster-title'), await p.locator('.lv-list').isVisible()];
}
check(Object.values(uses).every(([t, onStage]) => t && t === onStage) && uses['A show'][2] && !uses['A party'][2], `four uses, each with a question to ask, shown the way the screen will have it: ${Object.values(uses).map(u => u[0]).join(' / ')}`);
await p.fill('#lvTitle', 'Pick the encore, Berlin');
await p.click('.uses button:has-text("A show")');
check(await p.inputValue('#lvTitle') === 'Pick the encore, Berlin' && await text(p, '.lv-stage .lv-poster-title') === 'Pick the encore, Berlin', 'a question of your own stays when you change the use');
await p.click('.lv-form .lv-go');
check(await says(p, '.lv-field-says', 'Type your artist name'), 'only these songs, with none given: it says what to do');
await p.fill('.lv-list input', 'neon');
await p.waitForSelector('.lv-list .lv-found li');
check((await p.$$eval('.lv-list .lv-found li', l => l.map(x => x.textContent))).join() === 'Neon Tide,Neon Tide Tribute', 'your artist name finds you on Spotify');
await shot(p, '01_home', true);
await p.keyboard.press('Enter');
check(await says(p, '.lv-list .lv-news', 'Their 10 most played songs on Spotify') && await p.inputValue('.lv-list input') === 'Neon Tide', 'and reads your ten most played songs');
await p.click('.lv-form .lv-go');
await p.waitForURL(/\/live\/[0-9a-z]{4}$/);
const A = p.url().split('/').pop();
await says(p, '.lv-room-title', 'Pick the encore, Berlin');
check(await text(p, '.lv-room-title') === 'Pick the encore, Berlin' && (await queue(p)).length === 10 && (await queue(p))[0] === T(0), `it opens as its host: spotiky.com/live/${A}, with the ten songs`);
check(await text(p, '.lv-link-text') === 'spotiky.com/live/' + A && await p.locator('.lv-share > .lv-qr svg path').count() === 1, 'with its link and QR code to share');
check(!(await seen(p, '.lv-ear')) && !(await seen(p, 'button:text-is("Pause")')), 'a show plays its own sound: no Spotify players');
p = (await p.reload(), p);
check(await says(p, '.lv-room-title', 'Pick the encore, Berlin'), 'it’s still the host after a reload');
let q = await open(pc, '/live');
check(await says(q, '.lv-mine a', 'Pick the encore, Berlin'), 'and /live lists the rooms you host in this browser');
await q.fill('#lvCode', 'nope'); await q.click('.lv-join button');
check(await says(q, '.lv-join .lv-field-says, .lv-gone h2', 'code'), 'something that isn’t a code is said so');
await q.close();

console.log('### Sending songs, from a list');
const ana = await visitor({ phone: true });
let before = calls.length;
let f = await open(ana, '/live/' + A);
await says(f, '.lv-ticket', 'Pick the encore, Berlin');
await f.waitForTimeout(500);
const asked = calls.slice(before).filter(c => c.what !== 'POST /seen').map(c => c.what);
check((await f.$$('.lv-songs li')).length === 10 && !(await seen(f, '.lv-send')), 'a phone gets the question and the ten songs to pick from, and nothing to search');
check(asked.filter(w => w === 'GET /live/room').length === 1 && asked.length <= 2, `for ${asked.length} requests: ${asked.join(', ')}`);
await shot(f, '02_fan_list', true);
await f.click('.lv-songs li:nth-child(5) .lv-ask');
check(await says(f, '.lv-card', 'This is its best part'), 'a song opens with its best part picked');
check(await f.inputValue('#lvFrom') === mmss(best(4)) && await f.inputValue('#lvTo') === mmss(best(4) + 22), `here ${await f.inputValue('#lvFrom')} to ${await f.inputValue('#lvTo')}`);
await f.click('.lv-listen');
check(await until(f, () => window.__players.length === 1 && window.__players[0].playing), 'Listen plays it');
let pl = (await players(f))[0];
check(pl.asked[0].at === best(4) && pl.id === tid(4), 'from where it starts');
await f.waitForFunction(() => window.__players[0].pos > (window.__players[0].asked[0].at + 2.2) * 1000);
await f.click('text=Start it here');
const from = await f.evaluate(() => document.getElementById('lvFrom').value), secs = t => t.split(':').reduce((n, x) => n * 60 + Number(x), 0);
check(secs(from) >= best(4) + 2 && secs(from) <= best(4) + 5 && secs(await f.inputValue('#lvTo')) - secs(from) === 22, `Start it here takes the moment it’s at, and keeps the length: ${from}`);
await f.click('.lv-listen');
check(await until(f, () => !window.__players[0].playing) && await text(f, '.lv-listen') === 'Listen', 'and it stops');
await f.fill('#lvFrom', '2:00'); await f.fill('#lvTo', '1:00'); await f.locator('#lvTo').blur();
check(await f.inputValue('#lvFrom') === '2:00' && await f.inputValue('#lvTo') === '2:22', `an end before the start is put right: ${await f.inputValue('#lvFrom')} to ${await f.inputValue('#lvTo')}`);
await f.fill('#lvFrom', '0:30'); await f.fill('#lvTo', '3:30'); await f.locator('#lvTo').blur();
check(await f.inputValue('#lvTo') === '2:00' && TUNES[4][2] > 120, 'a part is a minute and a half at most');
await f.fill('#lvFrom', '1:10'); await f.fill('#lvTo', '1:30'); await f.locator('#lvTo').blur();
await f.fill('#lvName', 'Ana');
await shot(f, '03_fan_card');
await f.click('.lv-card .lv-go');
check(await says(f, '.lv-done', 'Sent. It’s number 1 in line. When one of yours has played you can send another.'), `sent: "${await text(f, '.lv-done')}"`);
const row = one(env, 'SELECT * FROM room_sends WHERE room = ? AND track = ?', A, tid(4));
check(row.start === 70 && row.end === 90 && row.name === 'Ana' && row.picked === 1, 'with the part she chose and her name');
check(await text(f, '.lv-songs li:has-text("Kerosene") .lv-mine-mark') === 'You asked for this' && (await f.$$('.lv-ask')).length === 9, 'her song says so; the other nine can still be asked for');
await f.reload();
check(await says(f, '.lv-mine-mark', 'You asked for this'), 'also after a reload');
await f.click('.lv-songs li:nth-child(2) .lv-ask'); await says(f, '.lv-card', 'This is its best part'); await f.click('.lv-card .lv-go');
check(await says(f, '.lv-card .lv-field-says', 'You have all your songs in line'), 'one song each: a second is turned down, in words');
await f.click('.lv-card .lv-x');
await f.click('.lv-songs li:has-text("Kerosene") .lv-name');
await says(f, '.lv-card', 'Kerosene');
check(await f.inputValue('#lvFrom') === '1:10' && await text(f, '.lv-card .lv-go') === 'Change it', 'her own song opens with her part, to change it');
await f.click('.lv-card .lv-go');
check(await says(f, '.lv-done', 'Changed.') && all(env, 'SELECT * FROM room_sends WHERE room = ?', A).length === 1, 'and still counts once');

console.log('### The host sees it');
await look(p);
check(await until(p, () => document.querySelector('.lv-queue .lv-t').textContent === 'Kerosene'), 'her song goes to the top of the host’s list');
check(/^1 person Ana 1:10–1:30$/.test(await text(p, '.lv-queue li .lv-by')) && await text(p, '.lv-line h3') === 'In line: 1', `"${await text(p, '.lv-queue li .lv-by')}"`);
check(await p.getAttribute('.lv-queue li .lv-strip button', 'title') === 'Play 1:10–1:30, picked by 1', 'with a strip that shows where in the song she picked');
for (let i = 1; i <= 3; i++) await fan(A, i, 8, { name: ['', 'Ben', 'Chidi', 'Dewi'][i], start: 100, end: 120, picked: true });
await look(p);
check(await until(p, () => document.querySelector('.lv-queue .lv-t').textContent === 'The Long Way Down'), 'a song three people want goes ahead of it');
await p.click('.lv-deck.next .lv-go');
check(await says(p, '.lv-deck.now .lv-state', 'On now') && await text(p, '.lv-deck.now h3') === T(8) && await text(p, '.lv-deck.now .lv-by') === 'Asked for by Ben, Chidi and Dewi', 'Play it: it’s on, with who asked');
check((await players(p)).length === 0 && /^1:4\d$/.test(await text(p, '.lv-clock span')), 'no sound from here; the clock runs from the part’s start');
await look(f); await f.evaluate(() => document.querySelector('.lv-foot button').click());
check(await says(f, '.lv-on', 'On now: The Long Way Down, Neon Tide'), 'and phones say what’s on');
const wall = await visitor({ size: { width: 1600, height: 900 } });
let w = await open(wall, `/live/${A}/screen`);
check(await says(w, '.lv-sheet h1', 'The Long Way Down') && await text(w, '.lv-sheet-artist') === 'Neon Tide' && await text(w, '.lv-sheet-by') === 'Asked for by Ben, Chidi and Dewi', 'the screen has it as big as it goes');
check(await text(w, '.lv-sheet-more') === 'Next: Kerosene, Neon Tide' && await text(w, '.lv-sheet-link') === `Send a song spotiky.com/live/${A}` && await w.locator('.lv-sheet .lv-qr svg').count() === 1, 'what’s next, and how to send a song');
const fits = page => page.evaluate(() => { const t = document.querySelector('.lv-sheet:last-child .lv-poster-title'), box = t.getBoundingClientRect(); const rows = [...t.querySelectorAll('.lv-row')].map(r => { const g = document.createRange(); g.selectNodeContents(r); return g.getBoundingClientRect(); }); const stretch = [...t.querySelectorAll('.lv-row')].map(r => parseFloat(r.style.fontStretch)); return { short: rows.filter((r, i) => r.width / box.width < 0.985 && stretch[i] < 124.9).length, over: Math.max(...rows.map(r => r.right - box.right)), widest: Math.max(...rows.map(r => r.width / box.width)), bottom: Math.max(...rows.map(r => r.bottom)) - innerHeight, foot: document.querySelector('.lv-sheet:last-child .lv-sheet-foot').getBoundingClientRect().bottom - innerHeight, n: rows.length }; });
let fit = await fits(w);
check(fit.over <= 1 && fit.widest > (FONT ? 0.985 : 0.5) && fit.foot <= 0, `its lines reach the edge and never pass it (${(fit.widest * 100).toFixed(1)}% wide, ${fit.n} lines)`);
check((await w.evaluate(() => [...document.body.children].filter(n => n.id !== 'liveView' && getComputedStyle(n).display !== 'none' && !['SCRIPT', 'STYLE'].includes(n.tagName)).length)) === 0, 'and nothing else of the site');
await shot(w, '04_screen');
for (const song of [3, 6, 12, 14]) {   // "Everything After the Rain" and others, on screens of three shapes
  await post('/live/host', { code: A, key: JSON.parse(await p.evaluate(() => localStorage.getItem('spotiky-rooms')))[A].key, do: 'play', track: tid(song), start: 30, end: 50 }, env);
  for (const [width, height] of [[1600, 900], [1024, 768], [720, 1280]]) {
    await w.setViewportSize({ width, height }); await look(w);
    await until(w, t => { const n = document.querySelector('.lv-sheet:last-child .lv-poster-title'); return n && t.startsWith(n.textContent.trim().slice(0, 12)); }, T(song)); await w.waitForTimeout(1100);
    fit = await fits(w);
    if (FONT && (fit.short || fit.over > 1 || fit.foot > 0)) check(false, `${T(song)} at ${width}×${height}: ${JSON.stringify(fit)}`);
  }
}
check(true, 'every line of a title fills the width, or has the widest letters there are');
await w.setViewportSize({ width: 1600, height: 900 });
await post('/live/host', { code: A, key: JSON.parse(await p.evaluate(() => localStorage.getItem('spotiky-rooms')))[A].key, do: 'play', track: tid(8), start: 100, end: 120 }, env);
await look(w); await says(w, '.lv-sheet h1', T(8)); await look(p); await says(p, '.lv-deck.now h3', T(8));
await fan(A, 9, 2, { name: 'Elif' });
await look(w);
check(await says(w, '.lv-sheet-more', 'Elif asks for Slow Signal'), 'someone’s song shows up on the screen as they send it');
await p.click('text=Settings');
await p.click('text=Show who asked for a song');
await p.click('text=Show the next song');
await p.waitForTimeout(400); await look(w);
check(await until(w, () => /^Asked for by 3 people$/.test(document.querySelector('.lv-sheet-by').textContent)), 'names can be left off the screen');
await p.click('[aria-label="Color 5"]');
await p.waitForTimeout(400); await look(w);
check(await until(w, () => getComputedStyle(document.querySelector('.lv-sheet:last-child')).backgroundColor === 'rgb(90, 42, 131)'), 'and one color picked for all of it');
await p.click('.lv-switch');
check(await says(p, '.lv-switch', 'Closed'), 'the host stops taking songs');
await f.evaluate(() => document.querySelector('.lv-foot button').click());
check(await says(f, '.lv-alert', 'This room isn’t taking songs right now.') && (await f.$$('.lv-ask')).length === 0, 'phones say so, and offer no buttons');
await look(w);
check(await until(w, () => document.querySelector('.lv-sheet:last-child .lv-sheet-send').hidden), 'and the screen stops asking for them');

console.log('### A party: sound from here, one after another');
const dj = await visitor(), kofi = await visitor({ phone: true });
let d = await open(dj, '/live?for=party');
await says(d, '.lv-headline', 'Your crowd');
await d.click('.lv-form .lv-go');
await d.waitForURL(/\/live\/[0-9a-z]{4}$/);
const B = d.url().split('/').pop();
await says(d, '.lv-room-title', 'What should we play?');
check(await until(d, () => window.__players && window.__players.length === 2), 'two Spotify players are made');
let k = await open(kofi, '/live/' + B);
check(await says(k, '.lv-small', 'Nobody has sent a song yet. Yours can be the first.'), 'an empty room asks for the first song');
await k.fill('.lv-send input', 'juno vale');
await k.waitForSelector('.lv-found li:nth-child(3)');
check((await k.$$eval('.lv-found .lv-t', n => n.map(x => x.textContent))).join() === [10, 13, 18].map(T).join(), 'a name typed finds songs');
await k.click('.lv-found li:nth-child(2)');
await says(k, '.lv-card', 'This is its best part');
await k.fill('#lvName', 'Kofi'); await k.click('.lv-card .lv-go');
check(await says(k, '.lv-done', 'Sent. It’s number 1 in line. You can send 2 more.'), `"${await text(k, '.lv-done')}"`);
await k.fill('.lv-send input', `https://open.spotify.com/track/${tid(17)}?si=abc`);
await k.waitForSelector('.lv-found li');
check(await text(k, '.lv-found .lv-t') === T(17), 'so does a song’s Spotify link');
await k.keyboard.press('Enter');
await says(k, '.lv-card', 'This is its best part'); await k.click('.lv-card .lv-go'); await says(k, '.lv-done', 'number 2');
await fan(B, 1, 11, { start: 60, end: 64, picked: true }); await fan(B, 2, 11, { start: 60, end: 64, picked: true });
await fan(B, 3, 5, { start: 20, end: 24, picked: true });
await k.evaluate(() => document.querySelector('.lv-foot button').click());
await says(k, '.lv-songs', T(5));
await k.click(`.lv-songs li:has-text("${T(5)}") .lv-ask`);
await says(k, '.lv-done', 'Sent.');
check(/2 people You asked for this$/.test(await text(k, `.lv-songs li:has-text("${T(5)}")`)), `Me too: one tap, and two people want it: "${await text(k, `.lv-songs li:has-text("${T(5)}")`)}"`);
await look(d);
check(await until(d, () => document.querySelectorAll('.lv-queue li').length === 4), 'the host has all four');
check((await queue(d)).join() === [11, 5, 13, 17].map(T).join(), `most wanted first: ${(await queue(d)).join(', ')}`);
check(await until(d, id => window.__players.some(x => x.id === id && !x.playing), tid(11)), 'the first one is loaded before anyone presses play');
await d.keyboard.press('n');
check(await until(d, () => window.__players.some(x => x.playing), null, 3000) && (await onNow(d)).join() === '11', 'N plays it');
pl = (await players(d)).find(x => x.playing);
const loadedAt = pl.asked.find(x => x.load === tid(11)), playedAt = pl.asked.find(x => x.play === tid(11));
check(loadedAt.at === 60 && pl.asked.filter(x => x.load === tid(11)).length === 1 && playedAt.t - loadedAt.t > 850, `at its part, without loading it again (${playedAt.t - loadedAt.t} ms after it was loaded)`);
check(await until(d, id => window.__players.some(x => x.id === id && x.asked.some(a => a.load === id)), tid(5), 9000), 'meanwhile the next one loads in the other player');
check(await until(d, id => window.__players.filter(x => x.playing).map(x => x.id).join() === id, tid(5), 9000), 'when the part is over the next one starts by itself');
const gap = (await players(d)).flatMap(x => x.asked).filter(x => x.play || x.pause).sort((a, b) => a.t - b.t).slice(-2);
check(gap[0].pause === tid(11) && gap[1].play === tid(5) && gap[1].t - gap[0].t < 400, `${gap[1].t - gap[0].t} ms after the first one stops`);
check(await says(d, '.lv-played-box', T(11)) && await text(d, '.lv-played-box h3') === 'Played: 2', 'and played songs are listed');
await d.click('text=Let it play on');
await d.waitForTimeout(5200);
check((await onNow(d)).join() === '5', 'Let it play on: it goes past its part');
await d.keyboard.press(' ');
check(await until(d, () => !window.__players.some(x => x.playing)) && await says(d, '.lv-deck.now .lv-state', 'Paused'), 'Space pauses');
await d.keyboard.press(' ');
check(await until(d, () => window.__players.some(x => x.playing)) && await says(d, '.lv-deck.now .lv-state', 'On now'), 'and goes on');
await d.keyboard.press('s');
check(await says(d, '.lv-star', 'Kept'), 'S keeps it');
await d.click('.lv-deck.now >> text=Stop');
await d.waitForTimeout(1500);
check(await says(d, '.lv-deck.now .lv-state', 'Nothing is on') && (await onNow(d)).length === 0, 'Stop stops, and nothing starts by itself after it');
await shot(d, '05_host', true);

console.log('### Any song, right now');
await d.keyboard.press('/');
check(await d.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'Play a song now', '/ goes to the song box');
await d.keyboard.type('hush');
await d.keyboard.press('Enter');   // before the answer is in
check(await until(d, id => window.__players.filter(x => x.playing).map(x => x.id).join() === id, tid(9), 6000), 'a name typed and Enter: it plays');
pl = (await players(d)).find(x => x.playing);
check(pl.asked.filter(x => x.load === tid(9)).pop().at === best(9) && await d.inputValue('.lv-quick input') === '', 'from its best part, and the box is ready for another');
await d.keyboard.type('echo park');
await d.waitForSelector('.lv-quick .lv-found li');
await d.click('.lv-quick .lv-second');
check(await until(d, t => document.querySelector('.lv-queue .lv-t').textContent === t, T(19)) && /Your pick/.test(await text(d, '.lv-queue li .lv-by')), 'or it’s put next, ahead of the crowd’s');
await d.locator('.lv-quick input').blur();
await d.click('.lv-queue li:nth-child(3) >> text=Next');
check(await until(d, t => [...document.querySelectorAll('.lv-queue .lv-t')].slice(0, 2).map(x => x.textContent).join() === t, [T(19), T(17)].join()), 'a song in line can be moved up, after it');
await d.click('.lv-queue li:nth-child(3) .lv-x');
check(await says(d, '.lv-notes', `Took off ${T(13)}. Undo Turn away who sent it`) && !(await queue(d)).includes(T(13)), 'or taken off');
await d.click('.lv-notes >> text=Undo');
check(await until(d, t => [...document.querySelectorAll('.lv-queue .lv-t')].some(x => x.textContent === t), T(13)), 'and put back');
await d.evaluate(() => window.__players.forEach(x => 0));
await d.keyboard.press('2');
check(await until(d, id => window.__players.filter(x => x.playing).map(x => x.id).join() === id, tid(17), 6000), '2 plays the second in line');

console.log('### Whole songs');
await d.click('text=Settings');
await d.click('text=The whole song');
await d.click('text=Settings');
await d.keyboard.press('n');
check(await until(d, id => window.__players.filter(x => x.playing).map(x => x.id).join() === id, tid(19), 6000) && (await players(d)).find(x => x.playing).asked.filter(x => x.load === tid(19)).pop().at === 0, 'songs start at the beginning');
await d.waitForTimeout(500);
check(await text(d, '.lv-clock span:last-child') === mmss(TUNES[19][2]), 'and run to their end');

console.log('### The connection drops');
state.down = true;
await d.keyboard.press('1');
check(await until(d, id => window.__players.filter(x => x.playing).map(x => x.id).join() === id, tid(13), 6000), 'the show goes on: the next song plays all the same');
check(await says(d, '.lv-net', 'No connection. This page keeps going', 9000), 'and the page says it has no connection');
await d.keyboard.press('s');
await d.waitForTimeout(300);
state.down = false;
check(await until(d, () => document.querySelector('.lv-net').hidden, null, 20000), 'once it’s back');
await d.waitForTimeout(500);
const caught = JSON.parse(one(env, 'SELECT now FROM rooms WHERE code = ?', B).now);
check(caught.id === tid(13) && one(env, 'SELECT kept FROM room_songs WHERE room = ? AND track = ?', B, tid(13)).kept === 1, 'the room catches up with everything done meanwhile');

console.log('### Afterwards');
const made = new URL(await d.getAttribute('.lv-played-box a', 'href'), base);
check(await text(d, '.lv-played-box a') === 'Make a playlist of the 2 you kept' && made.pathname === `/playlist/${tid(5)}$20-24,${tid(13)}$${best(13)}-${best(13) + 22}`, `the songs kept make a playlist, each with its part: ${made.pathname.slice(0, 80)}…`);
await d.click('text=Copy as a table');
const table = (await d.evaluate(() => navigator.clipboard.readText())).split('\n').map(r => r.split('\t'));
check(table[0].join() === 'Song,Artist,People,Starts,Ends,Asked for by,Played,Kept,W,L,Link' && table.length > 6 && table[1][0] === T(11) && table[1][2] === '2' && table[1][3] === '1:00' && table[1][6] === 'yes', `and everything copies as a table for a spreadsheet, ${table.length - 1} songs`);

console.log('### A second device runs it too');
const key = await d.evaluate(code => JSON.parse(localStorage.getItem('spotiky-rooms'))[code].key, B);
await d.click('text=Run it from your phone too');
check(await until(d, () => !!document.querySelector('.lv-share details[open] .lv-qr svg path')), 'the host link comes as a QR code, once it’s asked for');
const mobile = await visitor({ phone: true });
let r = await open(mobile, `/live/${B}#host=${key}`);
await says(r, '.lv-room-title', 'What should we play?');
check(!r.url().includes('#') && await r.evaluate(code => JSON.parse(localStorage.getItem('spotiky-rooms'))[code].key, B) === key, 'opened on a phone, it’s kept there and leaves the address');
check(await text(r, '.lv-deck.now .lv-state') === 'On now' && !(await seen(r, '.lv-ear')), 'the phone shows what’s on, and makes no sound of its own');
await fan(B, 40, 14, { start: 30, end: 50 });
await look(r); await says(r, '.lv-queue', T(14));
await r.click(`.lv-queue li:has-text("${T(14)}") .lv-play`);
check(await until(d, id => window.__players.filter(x => x.playing).map(x => x.id).join() === id, tid(14), 9000), 'a song started on the phone plays on the computer');
await r.click('.lv-deck.now >> text=Stop');
check(await until(d, () => !window.__players.some(x => x.playing), null, 9000), 'and stops there too');
await shot(r, '06_host_phone', true);

console.log('### Twitch');
const live = await visitor(), viewer = await visitor({ size: { width: 800, height: 260 } });
const [, tw] = await post('/live/open', { title: 'Rate these' }, env, { ip: '3.3.3.3' });
let s = await open(live, `/live/${tw.code}#host=${tw.key}`);
await says(s, '.lv-room-title', 'Rate these');
await s.click('text=Settings');
await s.fill('[aria-label="Your Twitch channel’s name"]', 'nobody_here'); await s.click('text=Connect');
check(await says(s, '.lv-panel', 'No channel called nobody_here answered. Check its name.', 12000), 'a channel that isn’t there is said so');
await s.click('text=Disconnect'); await says(s, '.lv-panel', 'Viewers can then type !song');
await s.fill('[aria-label="Your Twitch channel’s name"]', 'https://www.twitch.tv/Some_Streamer?x=1'); await s.click('text=Connect');
check(await says(s, '.lv-panel', 'Reading some_streamer’s chat.'), 'a channel’s link connects it');
const say = (page, who, name, line) => page.evaluate(a => window.__say(...a), [who, name, line]);
await say(s, 'ana', 'Ana', '!song kerosene'); await say(s, 'kai_', 'Kai_', '!sr neon prayer 1:15'); await say(s, 'zed', 'Zed', '!song asdfgh'); await say(s, 'lu', 'ルー', 'hello !song hush');
check(await until(s, () => document.querySelectorAll('.lv-queue li').length === 2), '!song and a name puts it in line');
check((await queue(s)).join() === 'Kerosene,Neon Prayer' && /^1 person Kai_ 1:15–1:37$/.test(await text(s, '.lv-queue li:nth-child(2) .lv-by')), `with the time they typed: "${await text(s, '.lv-queue li:nth-child(2) .lv-by')}"`);
check(/Zed: no song found for “asdfgh”/.test(await text(s, '.lv-chat-log')), 'and the host sees what wasn’t found');
await s.click('text=Count W and L in the chat');
await s.waitForTimeout(400);
let o = await open(viewer, `/live/${tw.code}/screen?obs`);
await says(o, '.lv-obs h1', 'Rate these');
check(await text(o, '.lv-obs .lv-sheet') === `Rate these Send a song spotiky.com/live/${tw.code} 2 songs in line` && await o.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgba(0, 0, 0, 0)', 'the OBS card is on a clear background');
await s.click('text=Settings');
await s.keyboard.press('n');
await says(s, '.lv-deck.now .lv-state', 'On now'); await s.waitForTimeout(300);
await look(o); await says(o, '.lv-obs h1', 'Kerosene');
for (const page of [s, o]) {
  for (let i = 0; i < 9; i++) await say(page, 'v' + i, 'V' + i, i < 6 ? ['W', 'WWW', 'w', 'W song', 'W!', 'w'][i] : ['L', 'LLL', 'l'][i - 6]);
  await say(page, 'v8', 'V8', 'W'); await say(page, 'x1', 'X1', 'lol'); await say(page, 'x2', 'X2', 'well well'); await say(page, 'x3', 'X3', 'WHAT');
}
check(await says(s, '.lv-votes', '78% W from 9 votes in the chat'), `W and L count, once each, by their last word: "${await text(s, '.lv-votes')}"`);
check(await until(o, () => document.querySelector('.lv-sheet-votes').innerText.trim() === '78% W'), 'and on the card');
await shot(o, '07_obs');
await s.keyboard.press('n');
await says(s, '.lv-deck.now h3', 'Neon Prayer'); await s.waitForTimeout(500);
const voted = one(env, 'SELECT yes, no FROM room_songs WHERE room = ? AND track = ?', tw.code, tid(4));
check(voted.yes === 7 && voted.no === 2 && await says(s, '.lv-played-box', '78% W 9 votes'), 'the next song keeps the score of the one before');
await look(o); await says(o, '.lv-obs h1', 'Neon Prayer');
check(await o.evaluate(() => document.querySelector('.lv-sheet-votes').hidden), 'and starts at nothing');

console.log('### Who can do what');
const other = await visitor();
let x = await open(other, `/live/${B}#host=${'z'.repeat(43)}`);
check(await says(x, '.lv-ticket', 'What should we play?') && !(await seen(x, '.lv-decks')) && !(await x.evaluate(() => localStorage.getItem('spotiky-rooms') || '{}')).includes(B), 'a key that isn’t the room’s opens the fans’ page, and isn’t kept');
await fan(B, 50, 6);
x = await open(dj, `/live/${B}?as=fan`);
check(await says(x, '.lv-preview', 'This is what your crowd sees.'), 'a host can see what the crowd sees');
await x.click('.lv-ask');
check(await says(x, '.lv-done', 'This is only a preview'), 'without sending anything');
x = await open(other, '/live/zz99');
check(await says(x, '.lv-gone', 'There’s no room with the code zz99') && await x.getAttribute('.lv-gone a', 'href') === '/live', 'a code with no room says so');
await s.click('text=Settings');
await s.click('text=End the room');
check(await text(s, '.lv-risky:nth-child(3)') === 'Press again to delete the room' && one(env, 'SELECT 1 AS yes FROM rooms WHERE code = ?', tw.code).yes === 1, 'ending a room takes a second press');
await s.click('.lv-risky:nth-child(3)');
await s.waitForURL(/\/live$/);
check(!one(env, 'SELECT 1 AS yes FROM rooms WHERE code = ?', tw.code), 'then it’s gone');
await look(o);
check(await says(o, '.lv-gone', 'There’s no room with the code'), 'also from its screen');

console.log('### Not logged into Spotify');
const guest = await visitor({ preview: true });
x = await open(guest, '/live/' + B);
await says(x, '.lv-songs', T(6)); await x.click('.lv-songs .lv-name'); await says(x, '.lv-card', 'Send');
await x.waitForTimeout(300); await x.click('.lv-listen');
check(await says(x, '.lv-card', 'Without a Spotify login here you hear a preview') && !(await seen(x, 'text=Start it here')), 'a preview is said to be one, and has no moments to pick');
const [, pv] = await post('/live/open', { title: 'Previews' }, env, { ip: '3.3.3.4' });
await fan(pv.code, 1, 9, { start: 30, end: 33 }); await fan(pv.code, 2, 7, { start: 30, end: 33 });
await guest.addInitScript(([code, k2]) => localStorage.setItem('spotiky-rooms', JSON.stringify({ [code]: { key: k2, sound: 'here', auto: true } })), [pv.code, pv.key]);
x = await open(guest, '/live/' + pv.code);
await says(x, '.lv-queue', 'Hush'); await x.keyboard.press('n');
check(await says(x, '.lv-alert', 'Spotify is playing 30-second previews'), 'the host is told why, and how to hear the whole songs');
check(await until(x, id => window.__players.filter(z => z.playing).map(z => z.id).join() === id, tid(7), 9000), 'previews still play for as long as the part, one after another');

for (const [what, link] of [['a clip', `/track/${tid(13)}$60-82`], ['a song from 1:00', `/track/${tid(13)}$60`]]) {
  x = await open(guest, link);
  check(await until(x, () => window.__players.length === 1 && window.__players[0].playing && window.__players[0].from === 0 && window.__players[0].pos > 1000, null, 9000)
    && (await players(x))[0].asked.filter(z => z.load).map(z => z.at).join() === '60,0', `on the front page, ${what} starts later than a preview lasts: the preview plays from its beginning, not silence`);
  check(await says(x, '#status', 'Spotify is only playing a preview. Log in to Spotify in this browser to hear the exact clip.'), 'and the page says that’s what it is');
  await x.close();
}

console.log('### Other languages');
const english = /\b(the|your|song|songs|room|send|people|asked|line|played|open|name|with|what|where)\b/i;
// everything a page says, leaving out names of songs and artists, and what's the same everywhere
const wording = page => page.evaluate(() => {
  const n = document.querySelector('#liveView').cloneNode(true);
  n.querySelectorAll('.lv-t, .lv-a, .lv-on, .lv-ticket, style').forEach(z => z.remove());
  const attrs = [...n.querySelectorAll('*')].map(z => ['placeholder', 'title', 'aria-label'].map(k3 => z.getAttribute(k3) || '').join(' ')).join(' ');
  const texts = []; const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); while (walk.nextNode()) texts.push(walk.currentNode.nodeValue);
  return document.title + ' ' + texts.join(' ') + ' ' + attrs;
}).then(t => TUNES.reduce((x2, [name]) => x2.split(name).join(''), t).replace(/spotiky\S*|!song|Spotiky Live|What should we play\?/gi, ''));
for (const [locale, title, sendWord, front] of [['es-MX', 'Manda una canción', 'Mandar', 'Tu público manda las canciones.'], ['pt-BR', 'Mande uma música', 'Mandar', 'Seu público manda as músicas.'], ['fr-FR', 'Envoyez un titre', 'Envoyer', 'Votre public envoie les titres.'],
  ['de-DE', 'Schick einen Song', 'Schicken', 'Dein Publikum schickt die Songs.'], ['it-IT', 'Manda un brano', 'Manda', 'Il tuo pubblico manda i brani.'], ['tr-TR', 'Şarkı gönder', 'Gönder', 'Şarkıları kalabalık gönderir.'],
  ['id-ID', 'Kirim lagu', 'Kirim', 'Penontonmu mengirim lagunya.'], ['hi-IN', 'गाना भेजें', 'भेजें', 'गाने आपकी भीड़ भेजती है।'], ['ja-JP', '曲を送る', '送る', '曲はみんなが送る。'], ['ko-KR', '노래 보내기', '보내기', '노래는 사람들이 보내고']]) {
  const there = await visitor({ phone: true, locale });
  x = await open(there, '/live');
  await x.waitForSelector('.lv-headline');
  let left = '';
  for (const n of [1, 2, 3, 4]) { await x.click(`.uses button:nth-child(${n})`); left += await wording(x); }
  const home = left, wide = await x.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  x = await open(there, '/live/' + B);
  await x.waitForSelector('.lv-ticket');
  await x.fill('.lv-send input', 'midnight'); await x.waitForSelector('.lv-found li'); await x.click('.lv-found li'); await x.waitForFunction(() => !document.querySelector('.lv-card .lv-go').disabled);
  const words = await wording(x), de = locale === 'de-DE' ? t => t.replace(/\b(Song|Songs|Name|open)\b/g, '') : t => t;
  const still = [home, words].map(t => (de(t).match(english) || [])[0]).filter(Boolean);
  check(words.includes(title) && await text(x, '.lv-card .lv-go') === sendWord && home.includes(front) && !still.length && wide && await x.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    `${locale}: ${front} ${title}. ${sendWord}${still.length ? ` (left in English: ${still.join(', ')})` : ''}`);
  if (['ja-JP', 'de-DE', 'hi-IN'].includes(locale)) await shot(x, '08_fan_' + locale.slice(0, 2), true);
  await there.close();
}
const tokyo = await visitor({ size: { width: 1600, height: 900 }, locale: 'ja-JP' });
x = await open(tokyo, `/live/${B}/screen`);
check(await says(x, '.lv-sheet-link', '曲を送る'), 'and the screen speaks the language of the place it’s in');
x = await open(tokyo, '/live?for=show');
await x.waitForSelector('.lv-headline'); await x.waitForTimeout(500);
check(await x.inputValue('#lvTitle') === 'アンコールを選んで' && (await text(x, '.lv-stage .lv-poster-title')) === 'アンコールを 選んで', 'a room opened there asks its question in that language, its lines broken between words');
await shot(x, '09_home_ja', true);

console.log('### An artist’s page');
x = await open(other, '/artist/' + ARTIST);
check(await says(x, '#sourceHead', 'Neon Tide') && await says(x, '#sourceHead', 'Their top 10 songs, each from its best part: about 4 minutes in all.'), `spotiky.com/artist/…: "${await text(x, '#sourceHead')}"`);
check(await x.getAttribute('#sourceHead a[href^="/live"]', 'href') === '/live?artist=' + ARTIST, 'with a link that opens a room with these songs');
await x.click('#sourceHead a[href^="/live"]');
check(await says(x, '.lv-list .lv-news', 'Their 10 most played songs on Spotify') && await x.getAttribute('.uses [aria-checked="true"]', 'aria-checked') === 'true', 'where they’re already picked');
x = await open(other, '/');
check(await says(x, '#editorHint', 'Your crowd picks the songs.') && await x.getAttribute('.pitch a[href="/live"]', 'href') === '/live' && await x.getAttribute('.top-live', 'href') === '/live', 'and the front page says there are live rooms');
await x.fill('#rows .row input.song', 'https://open.spotify.com/artist/' + ARTIST);
check(await until(x, () => document.querySelectorAll('#rows .row').length >= 10), 'an artist’s Spotify link can be pasted into a list too');

check(errors.length === 0, `no script errors${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''}`);
console.log(`\n${pass} passed, ${fail} failed`);
await close();
process.exit(fail ? 1 : 0);
