// Browser tests for Party Mode (party.js, party-core.js and the party parts of live.js): a 2,500-song
// playlist pasted on a phone, read whole through the Web API, mixed, changed, heard and shared; the same
// link making the same mix; a party room with skip votes, the host keeping a song, and a start time; the
// way down when the Web API can't be used (the embed page's first 100, then a paste); a pasted list;
// and the other languages. The real Worker code answers; live_rig.mjs and the stand-ins below fake the rest.
//   NODE_PATH=$(npm root -g) node e2e_party_mode.mjs /path/to/repo [shots-folder] [archivo.woff2]
import path from 'node:path';
import { rig, state, tid, TUNES } from './live_rig.mjs';
import { post, PAGES, SONGS, SONG_COUNTS } from './worker/fakes.mjs';

const ROOT = process.argv[2], SHOTS = process.argv[3], FONT = process.argv[4];
let pass = 0, fail = 0;
const check = (ok, line) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + line); };

// A birthday playlist of 2,500 songs by 700 artists, with some songs twice and every fifth explicit
const LIST = 'B'.repeat(20) + 'd5', OWN = 'S'.repeat(20) + 'p7', SMALL = 'T'.repeat(20) + 'q8';
const pid = n => ('PM' + String(n).padStart(5, '0')).padEnd(22, 'z');
const hex = n => n.toString(16).padStart(24, '0');
const song = n => ({ id: pid(n), type: 'track', name: `Party Song ${n}`, artists: [{ id: ('AR' + String(n % 700).padStart(5, '0')).padEnd(22, 'r'), name: `Artist ${n % 700}` }],
  duration_ms: (150 + (n % 90)) * 1000, explicit: n % 5 === 0, album: { id: ('AL' + String(n % 1400).padStart(5, '0')).padEnd(22, 'l'), images: [{ url: `https://i.scdn.co/image/ab67616d00001e02${hex(n % 1400)}`, width: 300 }] } });
const ITEMS = Array.from({ length: 2500 }, (_, i) => ({ item: song(i < 2480 ? i : i - 2000) }));   // the last 20 repeat songs 480 to 499
const api = { list: [], items: 0, tracks: 0 };
const entity = e => `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: e } } } } })}</script></body></html>`;
for (let n = 0; n < 2500; n++) {   // each song's own embed page, for when the Web API isn't there
  const s = song(n);
  SONGS[s.id] = [s.name, s.artists[0].name];
  PAGES[s.id] = entity({ type: 'track', name: s.name, title: s.name, artists: [{ name: s.artists[0].name, uri: `spotify:artist:${s.artists[0].id}` }], isExplicit: s.explicit, duration: s.duration_ms,
    coverArt: { sources: [{ url: s.album.images[0].url, width: 300, height: 300 }] } });
}
const embedList = (name, n) => entity({ type: 'playlist', name, title: name, subtitle: 'Maya', coverArt: { sources: [] },
  trackList: ITEMS.slice(0, n).map(x => ({ uri: `spotify:track:${x.item.id}`, title: x.item.name, subtitle: x.item.artists[0].name, duration: x.item.duration_ms, isExplicit: x.item.explicit })) });
for (let a = 0; a < 700; a++) {   // each artist's most played: the songs of theirs on the list, the first a hit
  const mine = ITEMS.slice(0, 2480).map(x => x.item).filter(t => t.artists[0].id === song(a).artists[0].id);
  PAGES[song(a).artists[0].id] = entity({ type: 'artist', name: `Artist ${a}`, subtitle: 'Top tracks', trackList: [mine[mine.length - 1], ...mine.slice(0, -1)].map(t => ({ uri: `spotify:track:${t.id}`, title: t.name, subtitle: t.artists[0].name, duration: t.duration_ms })) });
}
PAGES[LIST] = embedList('Maya turns 30', 100);
PAGES[OWN] = embedList('Today’s Top Hits', 100);
PAGES[SMALL] = entity({ type: 'playlist', name: 'Tiny', title: 'Tiny', subtitle: 'Sam', trackList: TUNES.slice(0, 12).map((t, i) => ({ uri: `spotify:track:${tid(i)}`, title: t[0], subtitle: t[1], duration: t[2] * 1000 })) });
SONG_COUNTS[LIST] = 2500;
SONG_COUNTS[OWN] = 250;
const before = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {   // Spotify's Web API, for playlists and songs by ID
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://api.spotify.com/v1/playlists/') || url.startsWith('https://api.spotify.com/v1/tracks')) {
    const u = new URL(url), m = u.pathname.match(/^\/v1\/playlists\/([A-Za-z0-9]{22})(\/items)?$/);
    if (u.pathname === '/v1/tracks') { api.tracks++; return Response.json({ tracks: u.searchParams.get('ids').split(',').map(id => ITEMS.map(x => x.item).find(t => t.id === id) || null) }); }
    if (!m) return new Response('{}', { status: 404 });
    const [, id, items] = m;
    if (id === '3cEYpjA9oz9GiPac4AsH4n') return items ? Response.json({ items: [{ item: song(1) }], total: 5 }) : Response.json({ name: 'Health', snapshot_id: 'h', items: { total: 5 } });
    if (id !== LIST) return new Response('{}', { status: 404 });
    if (!items) { api.list.push(id); return Response.json({ name: 'Maya turns 30', snapshot_id: 'snap-1', owner: { display_name: 'Maya' }, images: [], items: { total: ITEMS.length } }); }
    api.items++;
    await new Promise(r => setTimeout(r, 40));   // the list arrives over a moment
    const offset = Number(u.searchParams.get('offset')), limit = Number(u.searchParams.get('limit'));
    return Response.json({ items: ITEMS.slice(offset, offset + limit), total: ITEMS.length });
  }
  return before(input, init);
};

const { env, base, calls, errors, visitor, open, close } = await rig(ROOT, FONT);
const shot = async (page, name, full = false) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `party_${name}.png`), fullPage: full }); };
const text = (page, sel) => page.locator(sel).first().innerText({ timeout: 3000 }).then(t => t.replace(/\s+/g, ' ').trim(), () => '');
const until = (page, fn, arg, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const says = (page, sel, words, timeout = 10000) => until(page, ([s, w]) => [...document.querySelectorAll(s)].some(n => n.offsetParent !== null && n.innerText.replace(/\s+/g, ' ').includes(w)), [sel, words], timeout);
const firstTen = page => page.$$eval('.pm-first .lv-t', n => n.map(x => x.textContent));
const poster = page => page.$eval('.pm-sheet .lv-poster-title', n => n.textContent.replace(/\s+/g, ' ').trim()).catch(() => '');

console.log('### A playlist link, on a phone');
const phone = await visitor({ phone: true });
let p = await open(phone, '/party');
await says(p, '.pm-sheet', 'Paste a playlist');
const current = await p.getAttribute('.top-party', 'aria-current'), title = await p.title();
check(current === 'page' && title.startsWith('Party Mode'), `spotiky.com/party: its own page (${title}), and Party in the header says so (${current})`);
await shot(p, 'home_phone');
await p.fill('#pmLink', 'https://open.spotify.com/album/' + LIST);
await p.click('.pm-form .lv-go');
check(await says(p, '.lv-field-says', 'isn’t a link to a Spotify playlist'), 'an album link: it says it takes playlists');
await p.fill('#pmLink', `https://open.spotify.com/playlist/${LIST}?si=a1b2c3d4e5`);   // what Share → Copy link gives
await Promise.all([p.waitForURL(`**/party/${LIST}**`), p.click('.pm-form .lv-go')]);
const reading = await says(p, '.pm-from', 'Reading it from Spotify', 6000);
const learning = reading && await says(p, '.pm-learning', 'Shuffling as we learn the list', 3000);
check(reading && learning, 'while the list comes in, it says how much it has so far, and that it shuffles as it learns the list');
check(await says(p, '.pm-from', 'From Spotify: all 2,500 songs', 20000), `then the source and the count: “${await text(p, '.pm-from')}”`);
await until(p, () => /s=[0-9a-z]{6}/.test(location.search));
check(api.items === 25 && api.list.length === 1, `the Web API was asked for 25 pages of 100 (${api.items}) and the list once`);
check(await poster(p) === '2,500 songs?' && await text(p, '.pm-answer') === 'Here’s 58 minutes of the good parts.', `the question and its answer: “${await poster(p)} ${await text(p, '.pm-answer')}”`);
check(await text(p, '.pm-counts') === '2,500 in → 150 out' && /20 repeats taken out · 150 artists/.test(await text(p, '.pm-counts + .lv-small')), `“${await text(p, '.pm-counts')}”, ${await text(p, '.pm-counts + .lv-small')}`);
const address = new URL(p.url());
check(/^[0-9a-z]{6}$/.test(address.searchParams.get('s')) && address.searchParams.get('n') === '150' && address.searchParams.get('c') === '22', `the address now makes this mix again: ${address.search}`);
const ranked = await says(p, '.pm-shape', 'most played on Spotify', 30000);
const ten = await firstTen(p);
check(ten.length === 10 && new Set(ten).size === 10, `the first 10, shown: ${ten.slice(0, 3).join(', ')}…`);
const phases = await p.$$eval('.pm-first .pm-phase', n => n.map(x => x.textContent));
check(phases.slice(0, 10).every(x => x === 'Warm-up'), 'the first ones are the warm-up');
check(ranked, 'once it knows each artist’s hits, it says what “biggest” goes by: songs among their artist’s most played');
await shot(p, 'mix_phone');
await shot(p, 'mix_phone_full', true);

console.log('### The same link, the same mix');
const p2 = await open(await visitor(), address.pathname + address.search);
await says(p2, '.pm-from', 'From Spotify: all 2,500 songs', 20000);
await says(p2, '.pm-shape', 'most played on Spotify', 30000);
check((await firstTen(p2)).join() === ten.join() && api.items === 25, 'another browser with the link: the same first 10 in the same order, and Spotify isn’t asked for the list again');
await p2.close();

console.log('### Changing it');
await p.locator('#pmCount').fill('300');
await p.locator('#pmCount').dispatchEvent('change');
check(await says(p, '.pm-len', '300 clips, about 2 hours') && await text(p, '.pm-answer') === 'Here’s 2 hours of the good parts.' && /n=300/.test(p.url()), `the slider: ${await text(p, '.pm-len')}`);
await p.click('.pm-preset:has-text("1 hour")');
check(await says(p, '.pm-len', '155 clips, about 60 minutes') && await text(p, '.pm-counts') === '2,500 in → 155 out', `a preset: ${await text(p, '.pm-len')}`);
await p.click('.lv-choice button:has-text("30 seconds")');
check(await says(p, '.pm-len', '115 clips, about 60 minutes') && /c=30/.test(p.url()), `30-second clips keep the hour: ${await text(p, '.pm-len')}`);
await p.click('.lv-choice button:has-text("22 seconds")');
const seed = new URL(p.url()).searchParams.get('s');
await p.click('.pm-again');
await until(p, s => !location.search.includes('s=' + s), seed);
const ten2 = await firstTen(p);
check(ten2.join() !== ten.join() && (await text(p, '.pm-seed')).startsWith('Mix '), `shuffle again: a new seed (${await text(p, '.pm-seed')}), another first 10`);
await p.click('.lv-choice button:has-text("Plain shuffle")');
check(await until(p, () => [...document.querySelectorAll('.pm-first .pm-phase')].every(x => !x.textContent)) && /flat=1/.test(p.url()), 'plain shuffle: no warm-up or peak, and the link says flat=1');
await p.click('.lv-choice button:has-text("Warm up, peak, cool down")');
await p.click('.lv-choice[aria-label="Songs by one artist, at most"] button:has-text("1")');
await p.check('#pmClean');
check(await says(p, '.pm-shape', 'swapped for clean versions', 15000), `clean versions only: ${await text(p, '.pm-check + .lv-small')}`);
const mixed = await p.evaluate(() => [...document.querySelectorAll('.pm-first .lv-t')].map(n => n.textContent));
const explicitShown = mixed.filter(t => Number(t.replace('Party Song ', '')) % 5 === 0).length;
check(explicitShown === 0 && /clean=1/.test(p.url()), `no explicit song left in the first 10 (Spotify’s search has no clean versions of these, so they’re left out)`);
await p.uncheck('#pmClean');

console.log('### Hearing the first 10');
await p.click('.pm-listen');
check(await until(p, () => (window.__players || []).some(x => x.playing)), 'Play the first 10: the first one plays');
const heard = await p.evaluate(() => (window.__players || []).map(x => ({ id: x.id, asked: x.asked })));
check(heard.length >= 1 && /^PM/.test(heard[0].id || ''), 'one of the mix’s songs, from Spotify’s player on the page');
await p.click('.pm-listen');
check(await until(p, () => !(window.__players || []).some(x => x.playing)), 'Stop stops it');

console.log('### Sharing it');
const pc = await visitor();
p = await open(pc, address.pathname + address.search);
await says(p, '.pm-from', 'From Spotify: all 2,500 songs', 20000);
await p.click('.pm-share');
const copied = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
check(await says(p, '.pm-go .lv-small[role=status]', 'Link copied') && copied.startsWith(`https://spotiky.com/party/${LIST}?s=`), `Share this mix copies the link that makes it again: ${copied}`);
check(await until(p, () => !!document.querySelector('.pm-qr svg')), 'with a QR code of it');
await shot(p, 'mix_computer', true);

console.log('### Starting the party');
const tenHere = await firstTen(p);
await Promise.all([p.waitForURL(/\/live\/[0-9a-z]{4,6}/), p.click('.pm-start')]);
const code = new URL(p.url()).pathname.split('/')[2];
await says(p, '.lv-room-title', 'What should we play?');
const line = await p.$$eval('.lv-queue .lv-t', n => n.map(x => x.textContent));
check(line.slice(0, 10).join() === tenHere.join(), `a room (${code}) with the mix as its list, in the mix’s order`);
await p.click('button:has-text("Settings")');
check(await p.getAttribute('.lv-choice[aria-label="How long each song plays"] button[aria-checked="true"]', 'value') === '22'
  && await p.getAttribute('.lv-choice[aria-label="Skip votes"] button[aria-checked="true"]', 'value') === '3', 'its songs play 22 seconds each, and 3 skip votes take one off');
await p.click('button:has-text("Settings")');
await p.click('.lv-deck.next .lv-go');
check(await until(p, () => (window.__players || []).some(x => x.playing)), 'the host plays the first one');
const firstOn = await p.evaluate(() => (window.__players || []).find(x => x.playing));
const length = (Number(firstOn.id.slice(2, 7)) % 90) + 150;
const loaded = firstOn.asked.filter(x => x.load === firstOn.id).pop();
check(loaded && loaded.at === Math.round(length * 0.3), `from its best part (${loaded && loaded.at} of ${length} seconds), not from the start`);

console.log('### Skip votes from phones');
const guest = await open(await visitor({ phone: true }), `/live/${code}`);
check(await says(guest, '.lv-skip button', 'Skip this one'), 'a guest sees Skip this one under what’s on');
if (!(await guest.locator('.lv-skip button').isVisible())) { console.log((await guest.locator('body').innerText()).slice(0, 500), errors); process.exit(1); }
await guest.click('.lv-skip button');
check(await says(guest, '.lv-skip', '1 of 3 want to skip it.') && await guest.locator('.lv-skip button').isDisabled(), `their vote counts: ${await text(guest, '.lv-skip')}`);
const onFirst = await p.evaluate(() => (window.__players || []).find(x => x.playing).id);
for (const n of [1, 2]) await post('/live/send', { code, me: 'another-guest-browser-' + n, skip: true }, env, { ip: '9.9.9.' + n });
check(await says(p, '.lv-notes', 'Skipped: 3 people asked.', 12000), 'three votes: the host’s page skips to the next one by itself');
check(await until(p, id => { const on = (window.__players || []).find(x => x.playing); return on && on.id !== id; }, onFirst), 'and the next song plays');
for (const n of [3, 4]) await post('/live/send', { code, me: 'another-guest-browser-' + n, skip: true }, env, { ip: '9.9.9.' + n });
await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
await says(p, '.lv-votes', '2 of 3 skip votes');
await p.click('button:has-text("Keep it on")');
await post('/live/send', { code, me: 'another-guest-browser-5', skip: true }, env, { ip: '9.9.9.5' });
await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
check(await says(p, '.lv-votes', 'You’re keeping it on. 3 of 3'), 'the host keeps one on: three votes, and it stays');
await guest.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
await guest.waitForTimeout(16000);
check(await says(guest, '.lv-skip', 'The host is keeping this one on.'), 'and guests are told');
await shot(guest, 'guest_phone');

console.log('### A party that starts at a time');
const later = await open(pc, address.pathname + address.search);
await says(later, '.pm-from', 'From Spotify: all 2,500 songs', 20000);
await later.click('.pm-later summary');
const at = new Date(Date.now() + 3 * 60000);
await later.fill('#pmTime', `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`);
await Promise.all([later.waitForURL(/\/live\/[0-9a-z]{4,6}/), later.click('.pm-later .lv-go')]);
const code2 = new URL(later.url()).pathname.split('/')[2];
check(await says(later, '.lv-deck.now h3', 'Starts in ') && await says(later, '.lv-deck.now', 'Start by itself then'), `the host page counts down: ${await text(later, '.lv-deck.now h3')}`);
const g2 = await open(await visitor({ phone: true }), `/live/${code2}`);
check(await says(g2, '.lv-starts', 'The party starts in '), `guests see it: ${await text(g2, '.lv-starts')}`);
const screen = await open(await visitor({ size: { width: 1280, height: 720 } }), `/live/${code2}/screen`);
check(await says(screen, '.lv-sheet-by', 'The party starts in '), 'and so does the screen');
await later.click('.lv-deck.now button:has-text("Start now")');
check(await until(later, () => (window.__players || []).some(x => x.playing)), 'Start now starts it');
check(await until(g2, () => !document.querySelector('.lv-starts') || document.querySelector('.lv-starts').hidden, null, 15000), 'and the countdown goes from the guests’ page');

console.log('### When the Web API can’t be used');
env.SPOTIFY_API_ENABLED = 'off';
const items = api.items;
const desk = await open(pc, `/party/${LIST}`);
check(await says(desk, '.pm-from', 'From Spotify’s player: the first 100 of 2,500 songs', 15000) && api.items === items, `switched off: the embed page’s first 100, said so (“${await text(desk, '.pm-from')}”)`);
check(await poster(desk) === '100 songs?' && /100 in → 100 out/.test(await text(desk, '.pm-counts')), `and the question counts what it has: ${await poster(desk)} ${await text(desk, '.pm-counts')}`);
await desk.click('.pm-from-more .pm-paste summary');
const links = ITEMS.map(x => `https://open.spotify.com/track/${x.item.id}`).join('\n');
await desk.evaluate(t => { const dt = new DataTransfer(); dt.setData('text/plain', t); document.querySelector('.pm-from-more input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, links);
check(await says(desk, '.pm-from', 'Pasted: 2,500 songs', 30000) || await says(desk, '.pm-from', 'Pasted', 1000), `the rest, pasted: “${await text(desk, '.pm-from')}”`);
check(await says(desk, '.pm-counts', '2,500 in → 150 out', 60000), `${await text(desk, '.pm-counts')}`);
await shot(desk, 'fallback_paste');
const own = await open(pc, `/party/${OWN}`);
env.SPOTIFY_API_ENABLED = 'on';
await own.reload();
check(await says(own, '.pm-from-more', 'only the first 100 songs of its own playlists', 15000), 'Spotify’s own playlist (the Web API answers 404): the first 100, and why');
check(await text(own, '.pm-from') === 'From Spotify’s player: the first 100 of 250 songs', `“${await text(own, '.pm-from')}”`);

console.log('### A pasted list, on a phone');
p = await open(phone, '/party');
await p.click('.pm-paste summary');
await p.fill('.pm-paste textarea', TUNES.map((_, i) => `https://open.spotify.com/track/${tid(i)}?si=x`).join(' '));
await p.click('.pm-paste .lv-go');
check(await says(p, '.pm-from', `Pasted: ${TUNES.length} songs`, 20000), `“${await text(p, '.pm-from')}”`);
check(await says(p, '.pm-go', 'A pasted list has no link of its own') && await p.locator('.pm-share').isHidden(), 'no mix link for a pasted list, and it says how to get one');

console.log('### In other languages');
for (const [locale, question, answer, from] of [['es-ES', '¿2500 canciones?', 'Aquí tienes 58 minutos de lo mejor.', 'De Spotify: las 2500 canciones'],
  ['ja-JP', '2,500曲？', 'いいところだけ、58分。', 'Spotifyから：全2,500曲'], ['de-DE', '2.500 Songs?', 'Hier sind 58 Minuten mit den besten Stellen.', 'Von Spotify: alle 2.500 Songs']]) {
  const v = await visitor({ phone: true, locale });
  const q = await open(v, address.pathname + address.search);
  await says(q, '.pm-from', from, 20000);
  check(await poster(q) === question && await text(q, '.pm-answer') === answer, `${locale}: ${await poster(q)} ${await text(q, '.pm-answer')} · ${await text(q, '.pm-from')}`);
  if (locale.startsWith('ja')) await shot(q, 'mix_ja');
}

check(!errors.length, `no script errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
console.log(`\n${pass} passed, ${fail} failed`);
await close();
process.exit(fail ? 1 : 0);
