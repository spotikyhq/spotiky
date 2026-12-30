// Browser tests for how playlists play, and for long ones: Shuffle, Repeat and "Each song plays";
// a list others opened before coming in one answer; 400 songs pasted the way the Spotify desktop
// app copies them (rows looked up as they come into view, best parts as songs come up, kept in
// this browser, a short link once saved); and the counts of what gets used. The page talks to the
// real Worker code (worker/worker.mjs), with stand-ins for Spotify's pages.
//   NODE_PATH=$(npm root -g) node e2e_party.mjs /path/to/repo [shots-folder]
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { goodAnswer, fakeAI, newEnv, worker, SONGS, PAGES, SONG_COUNTS, all, one } from './worker/fakes.mjs';
const require = createRequire(path.join(process.env.NODE_PATH || '.', 'x.js'));
const { chromium } = require('playwright');

const ROOT = process.argv[2], SHOTS = process.argv[3];
const WORKER = 'https://spotiky-preview.spotikyhq.workers.dev';
let pass = 0, fail = 0; const errors = [];
const check = (ok, line) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + line); };

// ---- 400 made-up songs, 200 to 249 seconds long, with no lyrics anywhere: their best parts are guesses ----
const N = 400;
const sid = i => ('PTY' + String(i).padStart(4, '0')).padEnd(22, 'q');
const secs = i => 200 + (i % 50);
const guess = i => Math.round(secs(i) * 0.3);   // where the Worker's guess starts; it runs 22 seconds
const entity = e => `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: e } } } } })}</script></body></html>`;
for (let i = 0; i < N; i++) {
  SONGS[sid(i)] = [`Party Song ${i}`, `Band ${i % 9}`];
  PAGES[sid(i)] = entity({ type: 'track', name: `Party Song ${i}`, title: `Party Song ${i}`, artists: [{ name: `Band ${i % 9}` }], duration: secs(i) * 1000,
    coverArt: { sources: [{ url: `https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e02${i}`, width: 300, height: 300 }] } });
}
const PL = 'P'.repeat(21) + '8', MIX = [300, 301, 302, 303, 304];
PAGES[PL] = entity({ type: 'playlist', name: 'Friday Mix', title: 'Friday Mix', subtitle: 'someone',
  trackList: MIX.map(i => ({ uri: `spotify:track:${sid(i)}`, title: `Party Song ${i}`, subtitle: `Band ${i % 9}`, duration: secs(i) * 1000 })),
  coverArt: { sources: [{ url: 'https://image-cdn-fa.spotifycdn.com/image/ab67706c0000d72cmix', width: 640, height: 640 }] } });

const searches = [], appleAsked = [];
const APPLE_CHART = [40, 41, 42, 43, 44, 45];   // what Apple's K-Pop chart has, for the test
let spotifyBusy = false;
const fakesFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === 'https://accounts.spotify.com/api/token' && String(init.body || '').includes('client_credentials')) return Response.json({ access_token: 'search-token', expires_in: 3600 });
  if (url.startsWith('https://itunes.apple.com/')) return new Response('Forbidden', { status: 403 });   // Apple turns the Worker away (browsers are let in, below)
  if (url === 'https://labs.api.listenbrainz.org/spotify-id-from-metadata/json') {   // ListenBrainz knows every made-up song
    return Response.json(JSON.parse(init.body).map(r => { const m = /^Party Song (\d+)$/.exec(r.track_name); return { ...r, spotify_track_ids: m ? [sid(Number(m[1]))] : [] }; }));
  }
  if (url.startsWith('https://api.spotify.com/v1/search?')) {   // Spotify's search, over the made-up songs
    if (spotifyBusy) return new Response('{}', { status: 429 });
    const q = new URL(url).searchParams.get('q').toLowerCase();
    searches.push(q);
    const hits = q === '夜曲' ? [5] : [...Array(N).keys()].filter(i => `party song ${i} band ${i % 9}`.includes(q)).slice(0, 8);
    return Response.json({ tracks: { items: hits.map(i => ({ id: sid(i), name: `Party Song ${i}`, artists: [{ name: `Band ${i % 9}` }], duration_ms: secs(i) * 1000,
      album: { images: [{ url: `https://i.scdn.co/image/cover${i}`, width: 300, height: 300 }, { url: `https://i.scdn.co/image/small${i}`, width: 64, height: 64 }] } })) } });
  }
  if (url.startsWith('https://lrclib.net/')) return new URL(url).pathname === '/api/get' ? new Response('{"statusCode":404}', { status: 404 }) : new Response('[]', { status: 200 });
  return fakesFetch(input, init);
};
const env = await newEnv({ PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', AI: fakeAI([goodAnswer]), SPOTIFY_SEARCH_ID: 'c'.repeat(32), SPOTIFY_SEARCH_SECRET: 'search-secret' });

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  const fp = path.join(ROOT, p === '/' ? 'index.html' : p.slice(1));
  if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
    res.writeHead(200, { 'Content-Type': /\.js$/.test(fp) ? 'application/javascript' : /\.json$/.test(fp) ? 'application/json' : 'text/html' });
    return res.end(fs.readFileSync(fp));
  }
  res.writeHead(404, { 'Content-Type': 'text/html' });
  res.end(fs.readFileSync(path.join(ROOT, '404.html')));
});
// Spotify's embed player: loadEntity(uri, preferVideo, startAt) is where a song starts
const FAKE_API = `(function(){window.__calls=[];let cb=null,uri=null;const ctrl={loadEntity(u,v,a){uri=u;window.__calls.push({load:u.split(':').pop(),at:a});},
play(){setTimeout(()=>{if(cb)cb({data:{position:6000,duration:200000,isPaused:false,isBuffering:false,playingURI:uri}});},60);},pause(){},
addListener(e,f){if(e==='playback_update')cb=f;}};
(function w(){if(!window.onSpotifyIframeApiReady)return setTimeout(w,10);window.onSpotifyIframeApiReady({createController(e,o,c){c(ctrl);}});})();})();`;
// the same shuffle the page does, with the same made-up dice
const dice = () => { let seed = 42; return () => (seed = (seed * 16807) % 2147483647) / 2147483647; };
const shuffledWith = (list, rnd) => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const loadDice = page => page.evaluate(() => { let seed = 42; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; });

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const calls = [], saves = [];
  const count = what => calls.filter(c => c === what).length;
  const newCtx = async ({ viewport, quiet, locale, userAgent, mac } = {}) => {
    const ctx = await browser.newContext({ ...(viewport ? { viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1200, height: 900 } }), ...(userAgent ? { userAgent } : {}), ...(locale ? { locale } : {}) });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    if (quiet) await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
    if (mac) await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }));
    await ctx.route('**/*', async route => {
      const req = route.request(), u = req.url();
      if (u.startsWith('https://open.spotify.com/embed/iframe-api')) return route.fulfill({ contentType: 'application/javascript', body: FAKE_API });
      if (u.startsWith(base)) return route.continue();
      if (u.startsWith(WORKER)) {
        const method = req.method();
        calls.push(`${method} ${new URL(u).pathname}`);
        if (u.startsWith(WORKER + '/playlist/save')) saves.push(JSON.parse(req.postData() || '{}'));
        const r = await worker.fetch(new Request(u.replace(WORKER, 'https://w.dev'), { method, headers: req.headers(), body: ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : req.postData() }), env);
        return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
      }
      if (u.startsWith('https://itunes.apple.com/')) {   // Apple, as a browser reaches it: any page may read it
        const url = new URL(u), headers = { 'access-control-allow-origin': '*' };
        appleAsked.push(url.pathname + url.search);
        if (/^\/[a-z]{2}\/rss\/topsongs\/limit=100\/genre=\d+\/json$/.test(url.pathname)) {
          const entry = [...APPLE_CHART.map(i => [`Party Song ${i}`, `Band ${i % 9}`]), ['A Song Nobody Has', 'Nobody']].map(([name, artist]) => ({ 'im:name': { label: name }, 'im:artist': { label: artist } }));
          return route.fulfill({ status: 200, headers, contentType: 'text/javascript; charset=UTF-8', body: JSON.stringify({ feed: { entry } }) });
        }
        if (url.pathname === '/search') {
          const term = (url.searchParams.get('term') || '').toLowerCase();
          const hits = [...Array(N).keys()].filter(i => `party song ${i} band ${i % 9}`.includes(term)).slice(0, 20);
          return route.fulfill({ status: 200, headers, contentType: 'text/javascript; charset=utf-8',
            body: JSON.stringify({ resultCount: hits.length, results: hits.map(i => ({ wrapperType: 'track', kind: 'song', trackName: `Party Song ${i}`, artistName: `Band ${i % 9}`, trackTimeMillis: secs(i) * 1000 })) }) });
        }
      }
      return route.fulfill({ status: 404, body: '' });
    });
    return ctx;
  };
  const open = async (ctx, p) => {
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + p);
    return page;
  };
  const text = (page, sel) => page.textContent(sel).then(t => (t || '').replace(/\s+/g, ' ').trim(), () => '');
  const shot = async (page, name, full = false) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: full }); };
  const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const pressed = (page, sel) => page.getAttribute(sel, 'aria-pressed');
  const now = page => page.evaluate(() => ({ id: clip.id, start: clip.start, end: clip.end, label: clip.label }));
  const loads = page => page.evaluate(() => window.__calls.map(c => c.load));
  const loaded = (page, n) => page.waitForFunction(k => window.__calls.length === k, n, { timeout: 8000 }).then(() => true, () => false);
  const end = page => page.evaluate(() => finishClip());   // the clip reaches its end
  const songRows = (page, n) => page.waitForFunction(k => document.querySelectorAll('#rows .row').length === k + 1 && !/Adding songs/.test(document.getElementById('status').textContent), n, { timeout: 30000 }).then(() => true, () => false);
  const timed = page => page.waitForFunction(() => { const b = [...document.querySelectorAll('#rows .row:not(.empty) .t-start')]; return b.length > 0 && b.every(x => x.value); }, null, { timeout: 15000 }).then(() => true, () => false);

  console.log('### A list others have opened comes in one answer');
  const ctx = await newCtx();
  let page = await open(ctx, `/playlist/${PL}`);
  check(await timed(page), 'a Spotify playlist of 5 songs opens, each at its best part');
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.has-cover').length >= 5, null, { timeout: 8000 }).catch(() => {});
  check(count('GET /') === 5 && count('GET /hook') === 5, `its first visitor: a look-up for each song's cover (${count('GET /')}) and for each best part (${count('GET /hook')})`);
  await page.close();
  calls.length = 0;
  page = await open(ctx, `/playlist/${PL}`);
  await timed(page);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.has-cover').length >= 5, null, { timeout: 8000 }).catch(() => {});
  const starts = await page.$$eval('#rows .row:not(.empty) .t-start', bs => bs.map(b => b.value));
  check(count('GET /songs') === 1 && count('GET /') === 0 && count('GET /hook') === 0, `the next visitor: one request for all five (${count('GET /songs')}), none for a single song (${count('GET /') + count('GET /hook')})`);
  check(starts.join() === MIX.map(i => mmss(guess(i))).join() && await page.$$eval('#rows .row.has-cover', r => r.length) === 5, `with the same best parts and covers: ${starts.join(', ')}`);
  await page.close();

  console.log('### Shuffle, Repeat and how much of each song');
  const FIVE = [310, 311, 312, 313, 314];
  page = await open(ctx, `/playlist/${FIVE.map((i, k) => `${sid(i)}$${10 + k}-${30 + k}`).join(',')}`);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 5, null, { timeout: 8000 }).catch(() => {});
  check(await page.isVisible('#playOpts') && await pressed(page, '#shuffleBtn') === 'false' && await pressed(page, '#repeatBtn') === 'false' && await page.isHidden('#bestOpt'),
    'a playlist has Shuffle, Repeat and "Each song plays", all off to begin with; a short one has no Best parts switch');
  await shot(page, 'party-options');
  await page.click('#playBtn');
  await loaded(page, 1);
  let c = await now(page);
  check(c.id === sid(310) && c.start === 10 && c.end === 30 && c.label === 'Song 1 of 5', `in order, each at its own times: ${c.label}, ${c.start}–${c.end}`);
  await page.selectOption('#lenPick', '15');
  await end(page);
  c = await now(page);
  check(c.id === sid(311) && c.start === 11 && c.end === 26, `"15 seconds": the next song stops 15 seconds after its start (${c.start}–${c.end})`);
  await page.selectOption('#lenPick', 'rest');
  await end(page);
  c = await now(page);
  check(c.id === sid(312) && c.start === 12 && c.end === null, '"to its end": the next plays from its start to its last second');
  await page.selectOption('#lenPick', 'set');
  await loadDice(page);
  await page.click('#shuffleBtn');
  const rest = shuffledWith([0, 1, 3, 4], dice());
  check(await pressed(page, '#shuffleBtn') === 'true', 'Shuffle switched on while the third song plays');
  for (let k = 0; k < 4; k++) await end(page);
  let l = await loads(page);
  c = await now(page);
  check(l.slice(3).join() === rest.map(i => sid(FIVE[i])).join() && l.length === 7, `the other four follow in a shuffled order: ${l.slice(3).map(id => FIVE.indexOf(Number(id.slice(3, 7))) + 1).join(', ')}`);
  check(c.end === c.start + 20, 'back at their own times');
  await end(page);
  check(await text(page, '#status') === 'Playlist finished' && (await loads(page)).length === 7, 'and the playlist finishes after them');

  await loadDice(page);
  await page.click('#rows .row:nth-child(3) .lead');   // Shuffle on, playing from the third song
  await loaded(page, 8);
  for (let k = 0; k < 4; k++) await end(page);
  l = (await loads(page)).slice(7);
  check(l.join() === [2, ...shuffledWith([0, 1, 3, 4], dice())].map(i => sid(FIVE[i])).join(), 'Shuffle from a picked song: it first, then the others, each once');
  await end(page);
  check(await text(page, '#status') === 'Playlist finished', 'then finished');

  await page.click('#shuffleBtn');
  await page.click('#repeatBtn');
  await page.click('#rows .row:nth-child(5) .lead');
  await loaded(page, 13);
  c = await now(page);
  const lastLabel = c.label;
  await end(page);
  c = await now(page);
  check(lastLabel === 'Song 5 of 5' && c.id === sid(310) && c.label === 'Song 1 of 5', 'Repeat: after the last song the list starts again');
  await page.selectOption('#lenPick', '30');
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 5, null, { timeout: 8000 }).catch(() => {});
  check(await pressed(page, '#repeatBtn') === 'true' && await pressed(page, '#shuffleBtn') === 'false' && await page.inputValue('#lenPick') === '30', 'the choices are remembered in this browser');
  await page.click('#repeatBtn');
  await page.selectOption('#lenPick', 'set');
  await page.close();
  page = await open(ctx, `/track/${sid(310)}$10-30`);
  await page.waitForSelector('#rows .row.resolved', { timeout: 8000 }).catch(() => {});
  check(await page.isHidden('#playOpts'), 'one song by itself has none of them');
  await page.close();

  console.log('### A long playlist: 400 songs pasted');
  page = await open(ctx, '/');
  await page.waitForSelector('#rows input.song');
  calls.length = 0;
  // the Spotify desktop app's Ctrl+A, Ctrl+C: a link a line
  const pasted = Array.from({ length: N }, (_, i) => `https://open.spotify.com/track/${sid(i)}?si=${i}f3a`).join('\n');
  const paste = (pg, t) => pg.evaluate(text => {
    const input = document.querySelector('#rows input.song'), data = new DataTransfer();
    data.setData('text', text);
    input.focus();
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, t);
  const t0 = Date.now();
  await paste(page, pasted);
  check(await songRows(page, N), `all 400 are in (${Date.now() - t0} ms)`);
  check(await text(page, '#status') === '400 songs. Their names and best parts load as each one comes up.', `and it says what happens next: "${await text(page, '#status')}"`);
  check(new URL(page.url()).pathname === '/playlist' && await page.evaluate(() => document.body.classList.contains('long-list')) && await text(page, '#plCount') === '400 songs',
    'too long for the address bar, which stays /playlist');
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length >= 150, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(700);
  const named = await page.$$eval('#rows .row.resolved', r => r.length);
  check(named >= 150 && named < 200 && count('GET /') <= named && count('GET /hook') === 0, `only the songs near the top are looked up: ${named} of 400 named, with ${count('GET /')} look-ups and no best parts yet`);
  check(count('GET /songs') >= 3 && count('GET /songs') <= 5, `asked for 50 at a time (${count('GET /songs')} requests)`);
  check(await page.isVisible('#bestOpt') && await pressed(page, '#bestOpt') === 'true' && await page.isHidden('#bestBtn'), 'a Best parts switch, on, takes the place of "Find the best parts"');
  const box = await page.$eval('#rows', el => ({ top: el.scrollTop, inside: el.scrollHeight > el.clientHeight + 1000, fits: el.getBoundingClientRect().bottom < innerHeight,
    playShown: document.getElementById('playBtn').getBoundingClientRect().top < innerHeight, focus: el.contains(document.activeElement) }));
  check(box.top === 0 && box.inside && box.playShown && !box.focus, 'the list scrolls in a box of its own, at its top, with Play still on screen');
  check(await page.$eval('#rows .row:nth-child(390)', r => !r.classList.contains('resolved')), 'a song far down the list is just its link');
  await page.evaluate(() => document.querySelector('#rows .row:nth-child(390)').scrollIntoView());
  await page.waitForFunction(() => document.querySelector('#rows .row:nth-child(390)').classList.contains('resolved'), null, { timeout: 8000 }).catch(() => {});
  check(await text(page, '#rows .row:nth-child(390) .chip .title') === 'Party Song 389', 'until it comes into view');
  await shot(page, 'party-long');

  await page.reload();
  await page.waitForSelector('#draftBar:not([hidden])', { timeout: 8000 }).catch(() => {});
  check(/400 songs/.test(await text(page, '#draftText')), `left and come back to: "${await text(page, '#draftText')}"`);
  await page.click('#draftBar button');
  check(await songRows(page, N), 'Restore brings all 400 back');

  await page.evaluate(() => window.scrollTo(0, 0));
  calls.length = 0;
  await page.click('#playBtn');
  check(await loaded(page, 1), 'Play starts the first song once its best part is found');
  c = await now(page);
  check(c.id === sid(0) && c.start === guess(0) && c.end === guess(0) + 22 && c.label === 'Song 1 of 400', `${c.label}, at its best part (${c.start}–${c.end})`);
  const first = await page.$eval('#rows .row:nth-child(1)', r => ({ start: r.querySelector('.t-start').value, info: r.querySelector('.info').textContent }));
  check(first.start === mmss(guess(0)) && first.info === 'Best guess: change the times if it’s off', `its row shows it: ${first.start}, "${first.info}"`);
  await page.waitForTimeout(700);
  check(count('GET /hook') === 4, `best parts are looked up for this song and the next three, no more (${count('GET /hook')})`);
  await end(page);
  await loaded(page, 2);
  c = await now(page);
  check(c.id === sid(1) && c.start === guess(1) && c.end === guess(1) + 22, 'the next song had its best part ready');

  await loadDice(page);
  await page.click('#shuffleBtn');
  const order = [1, ...shuffledWith([...Array(N).keys()].filter(i => i !== 1), dice())];
  await end(page);
  await loaded(page, 3);
  c = await now(page);
  check(order[1] > 150 && c.id === sid(order[1]) && c.start === guess(order[1]) && c.label === 'Song 2 of 400', `Shuffle jumps to a song far down the list (number ${order[1] + 1}), found and timed as it came up`);
  await page.waitForFunction(i => document.querySelectorAll('#rows .row')[i].classList.contains('resolved'), order[1], { timeout: 8000 }).catch(() => {});
  const seen = await page.$eval(`#rows .row:nth-child(${order[1] + 1})`, r => {
    const a = r.getBoundingClientRect(), b = document.getElementById('rows').getBoundingClientRect();
    return { title: r.querySelector('.chip .title').textContent, shown: a.top >= b.top - 1 && a.bottom <= b.bottom + 1, playing: r.classList.contains('playing') };
  });
  check(seen.title === `Party Song ${order[1]}` && seen.shown && seen.playing, 'and its row is brought into view, named and marked as playing');
  await page.click('#bestOpt');
  for (let k = 0; k < 4; k++) { await end(page); await loaded(page, 4 + k); }
  c = await now(page);
  check(await pressed(page, '#bestOpt') === 'false' && c.id === sid(order[5]) && c.start === 0 && c.end === null, 'Best parts switched off: songs not yet looked up play whole');
  await page.click('#bestOpt');
  await page.click('#shuffleBtn');

  await page.click('#copyBtn');
  check(/too long for a plain link/.test(await text(page, '#status')), `Copy link says: "${await text(page, '#status')}"`);
  await page.waitForSelector('#sharePanel .code-card[data-script="zh"] .copy-code:not([disabled])', { timeout: 15000 }).catch(() => {});
  await page.click('#sharePanel .code-card[data-script="zh"] .copy-code');
  await page.waitForFunction(() => /^\/playlist\/.+/.test(location.pathname), null, { timeout: 8000 }).catch(() => {});
  const save = saves[saves.length - 1] || { items: '' };
  const link = decodeURI(new URL(page.url()).pathname);
  check(save.items.split(',').length === N && Array.isArray(save.auto) && save.auto.length >= 6 && save.auto.includes(0), `saved whole: 400 songs, the ${(save.auto || []).length} best parts found so far marked as the page's`);
  check(link.length < 40 && link !== '/playlist', `and it has a short link: ${link}`);
  const page2 = await open(ctx, encodeURI(link));
  check(await songRows(page2, N) && decodeURI(new URL(page2.url()).pathname) === link, 'which opens all 400 again');
  check(await page2.$eval('#rows .row:nth-child(1) .t-start', b => b.value) === mmss(guess(0)) && await text(page2, '#plCount') === '400 songs', 'with the times it was saved with');
  await page2.close();

  console.log('### Counting what gets used');
  await page.close();
  page = await open(ctx, `/playlist/${FIVE.map((i, k) => `${sid(i)}$${10 + k}-${30 + k}`).join(',')}`);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 5, null, { timeout: 8000 }).catch(() => {});
  const started = () => page.waitForFunction(() => clip && clip.started && !clip.done, null, { timeout: 5000 }).catch(() => {});
  env.DB.sql.exec('DELETE FROM play_days');
  await page.click('#playBtn');
  await started();
  for (let k = 0; k < 2; k++) { await end(page); await started(); }
  await page.click('#copyBtn');
  await page.waitForFunction(() => /Link copied/.test(document.getElementById('status').textContent), null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(1200);   // the page has been open long enough to count as opened
  await page.evaluate(() => sendPlays());
  await page.waitForTimeout(500);
  const plays = all(env, 'SELECT * FROM play_days ORDER BY track');
  const sum = what => (one(env, 'SELECT SUM(n) AS n FROM stat_days WHERE what = ?', what) || {}).n || 0;
  const counted = all(env, 'SELECT what, key, SUM(n) AS n FROM stat_days GROUP BY what, key').map(x => `${x.what} ${x.key} ${x.n}`).join('; ');
  check(plays.length === 3 && plays.map(p => p.track).join() === [310, 311, 312].map(sid).join() && plays.every(p => p.ctx === 'list' && p.n === 1), `the three songs that started playing are counted, on a list (${plays.length})`);
  check(sum('view') >= 2 && all(env, "SELECT DISTINCT key FROM stat_days WHERE what = 'view'").some(v => v.key === 'list'), `pages opened too: ${counted}`);
  check(sum('did:long') >= 1 && sum('did:shuffle') >= 1 && sum('did:save') === 1 && sum('did:copy') >= 1, 'and a long list added, a shuffled play, a save and a copied link');
  await page.close();
  const seenBefore = count('POST /seen');
  const shy = await newCtx({ quiet: true });
  page = await open(shy, `/playlist/${PL}`);
  await timed(page);
  await page.click('#playBtn');
  await loaded(page, 1);
  await page.waitForTimeout(1900);
  await page.evaluate(() => sendPlays());
  await page.waitForTimeout(300);
  check(count('POST /seen') === seenBefore, 'a browser that asks not to be tracked sends nothing');
  await page.close();

  console.log('### A listener’s pick');
  const fiveList = `/playlist/${FIVE.map((i, k) => `${sid(i)}$${10 + k}-${30 + k}`).join(',')}`;
  page = await open(ctx, fiveList);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 5, null, { timeout: 8000 }).catch(() => {});
  await page.click('#playBtn');
  await started();
  check(await page.isVisible('.now-line .pick') && await text(page, '.now-line') === 'Start hereEnd here★ Best part', 'while a song plays its row has ★ Best part, beside Start here and End here');
  calls.length = 0;
  await page.click('.now-line .pick');
  await page.waitForFunction(() => /^Thanks/.test(document.getElementById('status').textContent), null, { timeout: 5000 }).catch(() => {});
  const vote = one(env, "SELECT * FROM clip_votes WHERE track = ? AND list LIKE 'pick:%'", sid(310));
  check(count('POST /pick') === 1 && vote && vote.start === 10 && vote.end === 30, 'one tap sends the clip as this listener’s pick');
  check(/another listener picks about the same spot/.test(await text(page, '#status')) && await text(page, '#rows .row:nth-child(1) .info') === 'Your pick of its best part',
    `and says what it takes: "${await text(page, '#status')}"`);
  env.DB.sql.prepare('INSERT INTO clip_votes (list, track, start, "end", who, auto, at) VALUES (?, ?, ?, ?, ?, 0, ?)').run('pick:ip:someone-else', sid(310), 12, 33, 'ip:someone-else', Date.now());
  await page.click('.now-line .pick');
  await page.waitForFunction(() => /2 listeners/.test(document.getElementById('status').textContent), null, { timeout: 5000 }).catch(() => {});
  check(/^Thanks\. 2 listeners picked this part/.test(await text(page, '#status')) && await text(page, '#rows .row:nth-child(1) .info') === 'Best part: picked by 2 listeners',
    `with someone else near the same spot: "${await text(page, '#status')}"`);
  await shot(page, 'party-pick');
  await page.close();
  page = await open(ctx, `/playlist/${sid(310)},${sid(311)}`);
  await page.waitForSelector('#bestBtn:not([hidden])', { timeout: 8000 }).catch(() => {});
  await page.click('#bestBtn');
  await timed(page);
  const picked = await page.$eval('#rows .row:nth-child(1)', r => ({ start: r.querySelector('.t-start').value, end: r.querySelector('.t-end').value, info: r.querySelector('.info').textContent }));
  check(picked.start === '0:10' && picked.end === '0:30' && picked.info === 'Best part: picked by 2 listeners', `anyone else's list gets that part for the song: ${picked.start}–${picked.end}, "${picked.info}"`);
  await page.close();

  console.log('### Trending');
  const DAY = 86400000, dayOf = ms => new Date(ms).toISOString().slice(0, 10);
  const thisWeek = await (await worker.fetch(new Request('https://w.dev/trending'), env)).json();
  const lastWeek = dayOf(Date.parse(thisWeek.from) - 3 * DAY);
  env.DB.sql.exec('DELETE FROM play_days');
  const heard = (day, i, ctx, country, n) => env.DB.sql.prepare('INSERT INTO play_days (day, track, ctx, country, n) VALUES (?, ?, ?, ?, ?)').run(day, sid(i), ctx, country, n);
  heard(dayOf(Date.now()), 312, 'genre:k-pop', 'CA', 9); heard(dayOf(Date.now()), 310, 'genre:k-pop', 'CA', 4); heard(dayOf(Date.now()), 313, 'list', 'US', 1);
  heard(lastWeek, 310, 'genre:k-pop', 'CA', 7); heard(lastWeek, 312, 'genre:k-pop', 'CA', 2);
  const chart = pg => pg.$$eval('#rows .row:not(.empty)', rs => rs.map(r => `${r.querySelector('.chip .title').textContent} | ${r.querySelector('.note-view').textContent.replace('♪ ', '')}`));
  const shown = async pg => { await pg.waitForSelector('#sourceHead details', { timeout: 8000 }).catch(() => {}); await pg.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length >= 1, null, { timeout: 8000 }).catch(() => {}); };
  page = await open(ctx, '/charts/trending');
  await shown(page);
  await timed(page);
  let rowsNow = await chart(page);
  check(await text(page, '#sourceHead h2') === 'Trending on Spotiky' && rowsNow.join(' / ') === 'Party Song 312 | #1 · 9 listeners · up 1 / Party Song 310 | #2 · 4 listeners · down 1 / Party Song 313 | #3 · 1 listener · new',
    `spotiky.com/charts/trending: ${rowsNow.join(' / ')}`);
  check(await text(page, '#sourceHead > p') === 'The 3 songs Spotiky’s listeners played most this week, each starting at its best part.' && await page.getAttribute('.trend-spans a:first-child', 'aria-current') === 'true',
    `says what it is: "${await text(page, '#sourceHead > p')}"`);
  check((await page.$$eval('#rows .row:not(.empty) .t-start', bs => bs.map(b => b.value))).join() === [mmss(guess(312)), '0:10', mmss(guess(313))].join(), 'each song at its best part (the one two listeners picked, for the second)');
  const places = await page.$$eval('#trendWhere option', os => os.map(o => o.textContent));
  check(places.join() === 'Everywhere on Spotiky,K-Pop,Canada,United States', `a menu of where: ${places.join(', ')}`);
  await shot(page, 'party-trending');
  await page.click('#rows .row:nth-child(3) .lead');   // played from the trending page
  await started();
  await page.evaluate(() => sendPlays());
  await page.waitForTimeout(500);
  check(!!one(env, "SELECT n FROM play_days WHERE track = ? AND ctx = 'trending'", sid(313)), 'a play from this page is counted as from this page, which the ranking leaves out');
  await Promise.all([page.waitForURL(/\/charts\/trending\/genre\/k-pop$/), page.selectOption('#trendWhere', 'genre:k-pop')]);
  await shown(page);
  rowsNow = await chart(page);
  check(await text(page, '#sourceHead h2') === 'Trending in K-Pop' && rowsNow.length === 2 && /listeners of the K-Pop charts played most this week/.test(await text(page, '#sourceHead > p')), `one kind of chart: ${await text(page, '#sourceHead h2')}, ${rowsNow.length} songs`);
  const earlier = await text(page, '.trend-nav a');
  await Promise.all([page.waitForURL(/\/charts\/trending\/genre\/k-pop\/\d{4}-w\d{2}$/), page.click('.trend-nav a')]);
  await shown(page);
  rowsNow = await chart(page);
  check(/^‹ [A-Z][a-z]{2} \d+ to /.test(earlier) && rowsNow.join(' / ') === 'Party Song 310 | #1 · 7 listeners / Party Song 312 | #2 · 2 listeners' && /in the week of [A-Z][a-z]{2} \d+ to /.test(await text(page, '#sourceHead > p')),
    `the week before ("${earlier}"): ${rowsNow.join(' / ')}`);
  check(/ ›$/.test(await text(page, '.trend-nav a')) && await page.getAttribute('.trend-spans a:first-child', 'aria-current') === null, 'with a way back to this week');
  await Promise.all([page.waitForURL(/\/charts\/trending\/genre\/k-pop\/month$/), page.click('.trend-spans a:nth-child(2)')]);
  await shown(page);
  check((await chart(page)).length === 2 && await page.getAttribute('.trend-spans a:nth-child(2)', 'aria-current') === 'true' && /this month/.test(await text(page, '#sourceHead > p')), 'This month: the same songs over the month');
  await page.close();
  page = await open(ctx, '/charts/trending/country/jp');
  await page.waitForSelector('#sourceHead details', { timeout: 8000 }).catch(() => {});
  check(await text(page, '#sourceHead h2') === 'Trending in Japan' && /^Nothing was counted this week here/.test(await text(page, '#sourceHead > p')) && await page.isVisible('#trendWhere'), `a place with nothing yet: "${await text(page, '#sourceHead > p')}"`);
  await page.close();
  page = await open(ctx, '/charts');
  await page.waitForSelector('#sourceHead .chart-list a[href="/charts/trending#play"]', { timeout: 8000 }).catch(() => {});
  check((await page.$$eval('#sourceHead h3', hs => hs.map(h => h.textContent))).includes('Trending on Spotiky') && !!(await page.$('#sourceHead .chart-list a[href="/charts/trending/month#play"]')), 'the charts page links to it once songs have played');
  await page.close();

  console.log('### A playlist longer than its link');
  const LONG = 'LONGPLAYLIST'.padEnd(21, 'x') + '4';
  PAGES[LONG] = `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: {
    type: 'playlist', name: 'Birthday 2026', title: 'Birthday 2026', subtitle: 'Sam', trackList: Array.from({ length: 100 }, (_, i) => ({ uri: `spotify:track:${sid(i)}`, title: `Party Song ${i}`, subtitle: `Band ${i % 9}`, duration: secs(i) * 1000 })),
  } } } } } })}</script></body></html>`;
  SONG_COUNTS[LONG] = N;
  const everySong = Array.from({ length: N }, (_, i) => `https://open.spotify.com/track/${sid(i)}?si=${i}abc`).join('\n');   // what Spotify's app copies
  const pasteInto = (pg, selector, text) => pg.evaluate(([sel, t]) => {
    const box = document.querySelector(sel), data = new DataTransfer();
    data.setData('text/plain', t);
    box.focus();
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, [selector, text]);
  const head = pg => pg.$$eval('#sourceHead .more-songs p, #sourceHead > p', ps => ps.map(p => p.textContent.trim()));
  page = await open(ctx, `/playlist/${LONG}`);
  await page.waitForSelector('#sourceHead .more-songs', { timeout: 10000 }).catch(() => {});
  let said = await head(page);
  check(said.includes('This playlist has 400 songs, and its link brings the first 100.') && said.includes('To add the rest: open it in Spotify on a computer (the app or open.spotify.com), click a song, press Ctrl+A then Ctrl+C, and paste here.'),
    `a playlist whose link brings 100 of its 400 songs says so, with the keys to press: "${said.find(x => /^This playlist/.test(x))}"`);
  check(await page.getAttribute('#sourceHead a[href^="spotify:playlist:"]', 'href') === `spotify:playlist:${LONG}` && await text(page, '#sourceHead a[href^="spotify:playlist:"]') === 'Open in the Spotify app'
    && await page.getAttribute(`#sourceHead a[href="https://open.spotify.com/playlist/${LONG}"]`, 'target') === '_blank' && await page.getAttribute('.paste-all', 'placeholder') === 'Paste the songs here',
    'a link straight into this playlist in Spotify’s app, one to its web player, and a box to paste into');
  check(!(await page.$('#sourceHead button:has-text("Send this page")')), 'and no send-to-computer button: this is a computer');
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length >= 100, null, { timeout: 10000 }).catch(() => {});
  await page.fill('#rows .row:nth-child(3) .t-start', '0:42');
  await page.fill('#rows .row:nth-child(3) .t-end', '1:00');
  await page.press('#rows .row:nth-child(3) .t-end', 'Tab');
  await shot(page, 'party-long-link');
  calls.length = 0;
  await pasteInto(page, '.paste-all', everySong);
  await page.waitForFunction(n => [...document.querySelectorAll('#rows .row')].filter(r => r.item && r.item.id).length === n, N, { timeout: 15000 }).catch(() => {});
  const after = await page.evaluate(() => { const items = [...document.querySelectorAll('#rows .row')].map(r => r.item).filter(it => it && it.id); return { n: items.length, first: items[0].id, last: items[items.length - 1].id, third: [items[2].start, items[2].end], unique: new Set(items.map(it => it.id)).size }; });
  check(after.n === N && after.unique === N && after.first === sid(0) && after.last === sid(N - 1), `pasted in the box, the whole playlist takes the place of its first 100 (not added after them): ${after.n} songs, ${after.unique} different`);
  check(after.third.join() === '42,60', `times set on one of the first 100 stay with that song: ${after.third.join('–')}`);
  said = await head(page);
  check(said[0] === 'All 400 songs are in. Share the list as a code to get a short link for your phone.' && !(await page.$('.paste-all')), `the head says so: "${said[0]}"`);
  check(await page.evaluate(() => location.pathname) === '/playlist' && await page.evaluate(() => document.body.classList.contains('long-list')), 'it’s a long list now, kept as a draft until it’s saved');
  await shot(page, 'party-long-pasted');
  await page.close();
  page = await open(ctx, `/playlist/${LONG}`);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length >= 100, null, { timeout: 10000 }).catch(() => {});
  await pasteInto(page, '#rows .row:last-child input.song', everySong);
  await page.waitForFunction(n => [...document.querySelectorAll('#rows .row')].filter(r => r.item && r.item.id).length === n, N, { timeout: 15000 }).catch(() => {});
  check(await page.evaluate(() => [...document.querySelectorAll('#rows .row')].filter(r => r.item && r.item.id).length) === N, 'pasted in the list’s own empty row, the same');
  await page.close();
  page = await open(ctx, `/playlist/${LONG}`);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length >= 100, null, { timeout: 10000 }).catch(() => {});
  await pasteInto(page, '.paste-all', [sid(300), sid(301)].map(id => `https://open.spotify.com/track/${id}`).join('\n'));
  await page.waitForFunction(() => [...document.querySelectorAll('#rows .row')].filter(r => r.item && r.item.id).length === 102, null, { timeout: 8000 }).catch(() => {});
  check(await page.evaluate(() => [...document.querySelectorAll('#rows .row')].filter(r => r.item && r.item.id).length) === 102 && !!(await page.$('.paste-all')), 'a few other songs pasted there are added after the 100');
  await page.close();
  const mac = await newCtx({ mac: true });
  page = await open(mac, `/playlist/${LONG}`);
  await page.waitForSelector('#sourceHead .more-songs', { timeout: 10000 }).catch(() => {});
  check((await head(page)).includes('To add the rest: open it in Spotify on a computer (the app or open.spotify.com), click a song, press ⌘A then ⌘C, and paste here.'), 'on a Mac, the Mac keys');
  await page.close();
  const iphone = await newCtx({ viewport: { width: 390, height: 780 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' });
  await iphone.addInitScript(() => { navigator.share = data => { window.__shared = data; return Promise.resolve(); }; });
  page = await open(iphone, `/playlist/${LONG}`);
  await page.waitForSelector('#sourceHead .more-songs', { timeout: 10000 }).catch(() => {});
  said = await head(page);
  check(said.includes('A phone can’t copy a whole playlist: Spotify’s app copies one song at a time. Open this page on a computer to add the rest there.') && !(await page.$('.paste-all')) && !(await page.$('#sourceHead a[href^="spotify:playlist:"]')),
    'on a phone it says a phone can’t copy the rest, with no keys to press or box to paste into');
  await page.click('#sourceHead .more-songs button');
  const sent = await page.evaluate(() => window.__shared);
  check(await text(page, '#sourceHead .more-songs button') === 'Send this page to your computer' && sent && sent.url.endsWith(`/playlist/${LONG}`) && sent.title === 'Birthday 2026', `"Send this page to your computer" opens the phone's share sheet with this page: ${sent && sent.url}`);
  await shot(page, 'party-long-phone');
  await page.close();
  const esLong = await newCtx({ locale: 'es-ES' });
  page = await open(esLong, `/playlist/${LONG}`);
  await page.waitForSelector('#sourceHead .more-songs', { timeout: 10000 }).catch(() => {});
  said = await head(page);
  check(said.includes('Esta playlist tiene 400 canciones y su enlace trae las primeras 100.') && said.includes('Para añadir el resto: ábrela en Spotify en una computadora (la app u open.spotify.com), haz clic en una canción, pulsa Ctrl+A y luego Ctrl+C, y pégalas aquí.')
    && (await page.$eval('#editorHint .fine', p => p.textContent.replace(/\s+/g, ' ').trim())) === 'Inicia sesión en Spotify en este navegador para oír canciones completas. Cómo copiar una playlist entera', 'in Spanish too, and the tip at the top');
  await page.close();
  page = await open(ctx, '/');
  await page.waitForSelector('#editorHint');
  check((await page.$eval('#editorHint .fine', p => p.textContent.replace(/\s+/g, ' ').trim())) === 'Log into Spotify in this browser for full songs. How to copy a whole playlist'
    && await page.isHidden('#copyTips'), 'under the front page’s lines, how to copy a whole playlist is one tap away');
  await page.click('#copyTipsBtn');
  const tips = await page.$$eval('#copyTips li', ls => ls.map(l => l.textContent.replace(/\s+/g, ' ').trim()));
  check(await page.isVisible('#copyTips') && await page.getAttribute('#copyTipsBtn', 'aria-expanded') === 'true' && tips.length === 3
    && tips[0] === "On a computer, in Spotify's app or at open.spotify.com: open the playlist (or Liked Songs), click a song, press Ctrl+A then Ctrl+C (⌘A and ⌘C on a Mac), and paste here. Up to 5,000 songs."
    && /^Spotify's phone app copies one song at a time/.test(tips[1]), `"How to copy a whole playlist" opens them: ${tips.map(t => t.slice(0, 40)).join(' | ')}`);
  await shot(page, 'party-copy-tips');
  await page.click('#copyTipsBtn');
  check(await page.isHidden('#copyTips'), 'and closes them');
  await page.close();

  console.log('### Search by name');
  page = await open(ctx, '/');
  await page.waitForSelector('#rows .row input.song');
  check(await page.getAttribute('#rows .row input.song', 'placeholder') === 'Song name, link or code' && await text(page, '.pitch li:first-child .pitch-words > span') === 'Type its name or paste its link.', 'the page says a song’s name works too');
  const rowN = n => `#rows .row:nth-child(${n})`;
  const focusIn = n => page.evaluate(k => document.activeElement === document.querySelector(`#rows .row:nth-child(${k}) input.song`), n);
  calls.length = 0;
  await page.click(`${rowN(1)} input.song`);
  await page.keyboard.type('party song 31', { delay: 15 });
  await page.waitForSelector(`${rowN(1)} .finds:not([hidden]) li`, { timeout: 5000 }).catch(() => {});
  const found = await page.$$eval(`${rowN(1)} .finds li`, ls => ls.map(l => `${l.querySelector('.t').textContent} · ${l.querySelector('.a').textContent} · ${l.querySelector('.len').textContent}`));
  check(found.length === 8 && found[0] === `Party Song 31 · Band 4 · ${mmss(secs(31))}` && found[1] === `Party Song 310 · Band 4 · ${mmss(secs(310))}`, `typing a name offers the songs found: ${found.slice(0, 3).join(' / ')}…`);
  check(count('GET /search') === 1 && searches.at(-1) === 'party song 31', 'one search, once the typing stops');
  check(await page.getAttribute(`${rowN(1)} input.song`, 'aria-expanded') === 'true' && await page.getAttribute(`${rowN(1)} .finds li:nth-child(1)`, 'aria-selected') === 'true', 'the first is marked');
  await shot(page, 'party-search');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  check(await page.getAttribute(`${rowN(1)} .finds li:nth-child(3)`, 'aria-selected') === 'true' && (await page.getAttribute(`${rowN(1)} input.song`, 'aria-activedescendant') || '').endsWith('-2'), 'the arrow keys move through them');
  calls.length = 0;
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => { const r = document.querySelector('#rows .row'); return r.classList.contains('resolved') && r.querySelector('.t-start').value; }, null, { timeout: 8000 }).catch(() => {});
  const got = await page.$eval(rowN(1), r => ({ title: r.querySelector('.chip .title').textContent, start: r.querySelector('.t-start').value, end: r.querySelector('.t-end').value, info: r.querySelector('.info').textContent, list: !!r.querySelector('.finds:not([hidden])') }));
  check(got.title === 'Party Song 311' && got.start === mmss(guess(311)) && got.end === mmss(guess(311) + 22) && /^Best guess/.test(got.info) && !got.list, `Enter takes the marked one, at its best part: ${got.title} ${got.start}–${got.end}`);
  check(count('GET /') === 0, 'its name and cover came with the search: no look-up of its own');
  check(await focusIn(2), 'and the next row is ready for another');
  await page.keyboard.type('party song 399');
  await page.keyboard.press('Enter');   // before the answer is in
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 2, null, { timeout: 8000 }).catch(() => {});
  check(await text(page, `${rowN(2)} .chip .title`) === 'Party Song 399' && await focusIn(3), 'a name and Enter, without waiting: the first song found');
  await page.keyboard.type('band 3');
  await page.waitForSelector(`${rowN(3)} .finds:not([hidden]) li:nth-child(2)`, { timeout: 5000 }).catch(() => {});
  const second = await text(page, `${rowN(3)} .finds li:nth-child(2) .t`);
  await page.click(`${rowN(3)} .finds li:nth-child(2)`);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 3, null, { timeout: 8000 }).catch(() => {});
  check(second === 'Party Song 12' && await text(page, `${rowN(3)} .chip .title`) === second && await focusIn(4), `or a click: ${second}`);
  await timed(page);
  const listPath = await page.evaluate(() => decodeURIComponent(location.pathname));
  check(new RegExp(`^/playlist/${sid(311)}\\$\\d+-\\d+,${sid(399)}\\$\\d+-\\d+,${sid(12)}\\$\\d+-\\d+$`).test(listPath), `the address is the list of the three, each at its best part: ${listPath.slice(0, 44)}…`);
  await page.keyboard.type('zzzzzz');
  await page.waitForFunction(() => /No song found/.test(document.querySelector('#rows .row:nth-child(4) .info').textContent), null, { timeout: 5000 }).catch(() => {});
  check(await text(page, `${rowN(4)} .info`) === 'No song found by that name. Add the artist, or paste the song’s Spotify link.' && await page.$eval(`${rowN(4)} .info`, n => n.classList.contains('bad')), 'nothing by that name: the row says so');
  await page.keyboard.press('Enter');
  check(await focusIn(4) && await page.$$eval('#rows .row', rs => rs.length) === 4, 'and Enter stays put');
  await page.fill(`${rowN(4)} input.song`, '');
  await page.keyboard.insertText('party song 20');
  await page.waitForSelector(`${rowN(4)} .finds:not([hidden]) li`, { timeout: 5000 }).catch(() => {});
  check(await page.$$eval('#rows .row', rs => rs.length) === 4 && await text(page, `${rowN(4)} .finds li:nth-child(1) .t`) === 'Party Song 20', 'a name that arrives all at once (pasted, or from a phone’s keyboard) stays one name');
  await page.keyboard.press('Escape');
  check(!(await page.isVisible(`${rowN(4)} .finds`)) && await page.inputValue(`${rowN(4)} input.song`) === 'party song 20', 'Escape closes the list and keeps what was typed');
  await page.fill(`${rowN(4)} input.song`, '');
  await page.keyboard.type('夜曲', { delay: 30 });
  await page.waitForSelector(`${rowN(4)} .finds:not([hidden]) li`, { timeout: 5000 }).catch(() => {});
  check(await text(page, `${rowN(4)} .info`) === 'Nothing has that code or link. Songs by that name:' && await text(page, `${rowN(4)} .finds li .t`) === 'Party Song 5', 'Chinese characters with no code behind them are tried as a name');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 4, null, { timeout: 8000 }).catch(() => {});
  check(await text(page, `${rowN(4)} .chip .title`) === 'Party Song 5', 'and picked the same way');
  await page.waitForTimeout(300);
  check(((one(env, "SELECT SUM(n) AS n FROM stat_days WHERE what = 'did:search'") || {}).n || 0) >= 4, 'songs picked from search are counted');
  await page.close();

  console.log('### Languages');
  const fiveTimed = `/playlist/${FIVE.map((i, k) => `${sid(i)}$${10 + k}-${30 + k}`).join(',')}`;
  const es = await newCtx({ locale: 'es-MX' });
  page = await open(es, '/');
  await page.waitForFunction(() => /^Reproductor listo/.test(document.getElementById('status').textContent), null, { timeout: 8000 }).catch(() => {});
  check(await text(page, '#subtitle') === 'Reproduce canciones de Spotify desde cualquier momento: una canción o una lista entera' && await page.evaluate(() => document.documentElement.lang) === 'es',
    `a Spanish browser gets the page in Spanish: "${await text(page, '#subtitle')}"`);
  const hints = await page.$$eval('.pitch li', ls => ls.map(l => `${l.querySelector('b').textContent} ${l.querySelector('.pitch-words > span').textContent}`.replace(/\s+/g, ' ').trim()));
  check(hints[0] === 'Cualquier canción o pódcast, desde cualquier segundo. Escribe su nombre o pega su enlace.'
    && hints[1] === 'Playlists enteras, cada canción desde su mejor parte. Pega una playlist o un álbum de Spotify, o usa tu historial de escucha.'
    && hints[2] === 'Las listas de éxitos, con un toque. Cada país, cada género.' && hints[3] === 'Tu público elige las canciones. Salas en vivo para conciertos, streams y fiestas.'
    && /^Inicia sesión en Spotify/.test(await text(page, '#editorHint .fine')), `what it says at the top: ${hints.join(' | ')}`);
  check(await page.getAttribute('.pitch li:nth-child(3) a', 'href') === '/charts' && await text(page, '#editorHint button.link-btn') === 'tu historial de escucha', 'with the links still links, in their place in the sentence');
  check(await page.getAttribute('#rows .row input.song', 'placeholder') === 'Nombre, enlace o código de la canción' && await page.getAttribute('#rows .row .t-start', 'placeholder') === 'Inicio'
    && await text(page, '#playBtn') === 'Reproducir' && await text(page, '#status') === 'Reproductor listo: escribe el nombre de una canción o pega su enlace', `the song box, the Play button and the status line: "${await text(page, '#status')}"`);
  await page.click('#rows .row input.song');
  await page.keyboard.type('zzzzzz');
  await page.waitForFunction(() => /No se encontró/.test(document.querySelector('#rows .row .info').textContent), null, { timeout: 5000 }).catch(() => {});
  check(/^No se encontró ninguna canción con ese nombre/.test(await text(page, '#rows .row .info')), 'what a row says');
  await shot(page, 'party-lang-es', true);
  await page.close();
  page = await open(es, fiveTimed);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 5, null, { timeout: 8000 }).catch(() => {});
  const opts = await page.$$eval('#playOpts .opt:not([hidden]), #playOpts .opt-len, #lenPick option', xs => xs.map(x => (x.tagName === 'LABEL' ? x.firstChild.nodeValue : x.textContent).replace(/\s+/g, ' ').trim()));
  check(await text(page, '#playBtn') === 'Reproducir playlist' && opts.join(' | ') === 'Aleatorio | Repetir | Cada canción suena | su parte elegida | 15 segundos | 30 segundos | 45 segundos | 1 minuto | hasta el final'
    && /^5 canciones · /.test(await text(page, '#plCount')), `a playlist's controls: ${opts.slice(0, 4).join(' | ')}…, ${await text(page, '#plCount')}`);
  await page.click('#playBtn');
  await started();
  await page.waitForFunction(() => /Reproduciendo/.test(document.getElementById('status').textContent), null, { timeout: 5000 }).catch(() => {});
  check(/^Canción 1 de 5 · .*Reproduciendo 0:\d\d \/ 0:30/.test(await text(page, '#status')) && await text(page, '.now-line') === 'Empezar aquíTerminar aquí★ Mejor parte', `and what it says while playing: "${await text(page, '#status')}"`);
  await page.close();
  page = await open(es, '/charts');
  await page.waitForSelector('#sourceHead h3', { timeout: 8000 }).catch(() => {});
  const heads = await page.$$eval('#sourceHead h2, #sourceHead h3', hs => hs.map(h => h.textContent));
  check(heads[0] === 'Listas de éxitos' && ['En todo el mundo', 'Por país', 'Por género'].every(h => heads.includes(h)), `the charts page's headings: ${heads.join(', ')}`);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  check(await page.inputValue('#langPick') === 'es' && await text(page, '.lang-line label') === 'Idioma' && (await page.$$eval('#langPick option', os => os.map(o => o.textContent))).join() === 'English,Español,Português,Français,Deutsch,Italiano,Türkçe,Bahasa Indonesia,हिन्दी,日本語,한국어',
    'at the foot of the page, the language and the others there are');
  await Promise.all([page.waitForNavigation(), page.selectOption('#langPick', 'ja')]);
  await page.waitForSelector('#sourceHead h2', { timeout: 8000 }).catch(() => {});
  check(await text(page, '#sourceHead h2') === 'チャート' && await page.evaluate(() => document.documentElement.lang + localStorage.getItem('spotiky-lang')) === 'jaja', 'picking another reloads the page in it');
  await page.close();
  page = await open(es, '/');
  await page.waitForSelector('#rows .row input.song');
  check(await text(page, '#subtitle') === 'Spotifyの曲を好きな場面から再生。1曲でも、リストまるごとでも' && await text(page, '#playBtn') === '再生', 'and it stays picked in this browser');
  await shot(page, 'party-lang-ja', true);
  const table = await page.evaluate(() => ({ rows: WORDS.length, bad: WORDS.filter(r => r.length !== 1 + LANG_CODES.length || r.some(x => typeof x !== 'string' || !x.trim())
    || r.some(x => (x.match(/\{\d\}/g) || []).sort().join() !== (r[0].match(/\{\d\}/g) || []).sort().join() || (x.match(/\[/g) || []).length !== (r[0].match(/\[/g) || []).length)).map(r => r[0]),
    twice: WORDS.length - new Set(WORDS.map(r => r[0])).size }));
  check(table.rows > 80 && !table.bad.length && !table.twice, `every one of the ${table.rows} rows has all ten languages, with the same blanks and links as the English${table.bad.length ? ': not ' + table.bad.join(' | ') : ''}`);
  await Promise.all([page.waitForNavigation(), page.selectOption('#langPick', 'en')]);
  await page.waitForSelector('#rows .row input.song');
  check(await text(page, '#subtitle') === 'Play Spotify songs from any moment: one song, or a whole list' && await page.getAttribute('#rows .row input.song', 'placeholder') === 'Song name, link or code', 'English can be picked back');
  await page.close();
  const sv = await newCtx({ locale: 'sv-SE' });
  page = await open(sv, '/');
  await page.waitForSelector('#rows .row input.song');
  check(await text(page, '#subtitle') === 'Play Spotify songs from any moment: one song, or a whole list' && await page.inputValue('#langPick') === 'en', 'a browser in a language the page doesn’t have gets English');
  await page.close();
  const de = await newCtx({ viewport: { width: 390, height: 780 }, locale: 'de-DE' });
  page = await open(de, fiveTimed);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 5, null, { timeout: 8000 }).catch(() => {});
  check(await text(page, '#playBtn') === 'Playlist abspielen' && !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'German fits a phone');
  await shot(page, 'party-lang-de-phone', true);
  await page.close();

  console.log('### When Apple won’t answer the Worker');
  calls.length = 0; appleAsked.length = 0;
  page = await open(ctx, '/charts/genre/k-pop/us');
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 6, null, { timeout: 10000 }).catch(() => {});
  const kpop = await page.$$eval('#rows .row:not(.empty)', rs => rs.map(r => `${r.querySelector('.note-view').textContent.replace('♪ ', '')} ${r.querySelector('.chip .title').textContent}`));
  check(kpop.join(' / ') === APPLE_CHART.map((i, k) => `#${k + 1} Party Song ${i}`).join(' / ') && /K-Pop/.test(await text(page, '#sourceHead h2')), `a genre chart still comes: ${kpop.slice(0, 3).join(' / ')}…`);
  check(count('GET /genre') === 1 && count('POST /genre') === 1 && appleAsked.join() === '/us/rss/topsongs/limit=100/genre=51/json',
    'the Worker couldn’t read Apple’s chart, so the browser read it and the Worker matched the songs');
  check(/6 of its 7 songs are on Spotify/.test(await text(page, '#sourceHead')), 'and says how many of Apple’s songs it found: 6 of its 7');
  check(!one(env, "SELECT 1 AS yes FROM genre_charts WHERE key = 'itunes:k-pop:us'"), 'what a browser read isn’t kept as the chart for everyone');
  await shot(page, 'party-genre-by-browser');
  await page.close();
  spotifyBusy = true;   // and for a search, with Spotify's search not answering either
  calls.length = 0; appleAsked.length = 0;
  page = await open(ctx, '/');
  await page.waitForSelector('#rows .row input.song');
  await page.click('#rows .row input.song');
  await page.keyboard.type('party song 77', { delay: 15 });
  await page.waitForSelector('#rows .row .finds:not([hidden]) li', { timeout: 8000 }).catch(() => {});
  const viaApple = await page.$$eval('#rows .finds li', ls => ls.map(l => l.querySelector('.t').textContent + (l.querySelector('.no-cover') ? '' : ' (with a cover)')));
  check(viaApple[0] === 'Party Song 77' && count('GET /search') === 1 && count('POST /search') === 1 && appleAsked.join() === '/search?term=party+song+77&media=music&entity=song&limit=20&country=us',
    `a search still finds songs, by way of the browser and Apple: ${viaApple.slice(0, 3).join(' / ')}`);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 1, null, { timeout: 8000 }).catch(() => {});
  check(await text(page, '#rows .row:nth-child(1) .chip .title') === 'Party Song 77', 'and the song picked gets its name and cover from Spotify as usual');
  spotifyBusy = false;
  await page.close();

  console.log('### On a phone');
  const phone = await newCtx({ viewport: { width: 390, height: 780 } });
  page = await open(phone, `/playlist/${FIVE.map((i, k) => `${sid(i)}$${10 + k}-${30 + k}`).join(',')}`);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.resolved').length === 5, null, { timeout: 8000 }).catch(() => {});
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'the play options fit a phone');
  await page.evaluate(() => document.getElementById('playOpts').scrollIntoView({ block: 'center' }));
  await shot(page, 'party-options-phone');
  await page.close();
  page = await open(phone, '/');
  await page.waitForSelector('#rows .row input.song');
  await page.click('#rows .row input.song');
  await page.keyboard.type('party song 31', { delay: 15 });
  await page.waitForSelector('#rows .row .finds:not([hidden]) li', { timeout: 5000 }).catch(() => {});
  const fit = await page.evaluate(() => { const b = document.querySelector('#rows .finds').getBoundingClientRect(); return { wide: b.width, over: document.documentElement.scrollWidth > window.innerWidth + 1 }; });
  check(fit.wide >= 320 && !fit.over, `the songs found use the row's whole width on a phone: ${Math.round(fit.wide)}px`);
  await shot(page, 'party-search-phone');
  await page.close();

  check(errors.length === 0, errors.length ? `page errors: ${errors.slice(0, 3).join(' | ')}` : 'no page errors');
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  server.close();
  process.exit(fail ? 1 : 0);
})();
