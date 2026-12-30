// Browser tests for best parts: a Spotify playlist or album (by its f→k address or pasted into a
// row) opens with every song at its best part; "Find the best parts" for songs added by hand;
// charts (spotiky.com/charts and a chart's page); and your most-played songs from Spotify's data
// download (a zip read in the page). The page talks to the real Worker code (worker/worker.mjs),
// with stand-ins for Spotify's pages and LRCLIB's synced lyrics.
//   NODE_PATH=$(npm root -g) node e2e_bestparts.mjs /path/to/repo [shots-folder]
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { goodAnswer, fakeAI, newEnv, worker, SONGS, PAGES, all } from './worker/fakes.mjs';
const require = createRequire(path.join(process.env.NODE_PATH || '.', 'x.js'));
const { chromium } = require('playwright');

const ROOT = process.argv[2], SHOTS = process.argv[3];
const WORKER = 'https://spotiky-preview.spotikyhq.workers.dev';
let pass = 0, fail = 0; const errors = [];
const check = (ok, line) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + line); };

// ---- Made-up songs: Spotify's embed page data for each, and LRCLIB's synced lyrics ----
const at = s => `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]`;
const lrc = parts => parts.flatMap(([t0, lines, step = 3.5]) => lines.map((l, i) => at(t0 + i * step) + l)).join('\n');
// verses that don't repeat and don't sing the title, as real ones mostly don't
const VERSES = [['the morning train is running late', 'a paper cup rolls on the floor', 'somebody hums along the hall', 'the radio keeps changing its mind'],
  ['my phone is buzzing on the shelf', 'the city breathes against the glass', 'a taxi idles by the door', 'the crossing signal blinks to green']];
const verse = n => VERSES[n - 1];
const chorus = w => [`we keep the ${w} on`, `all the way to morning`, `nobody sleeps tonight`, `we keep the ${w} on`];
// the chorus first comes in at `first` seconds
const songLrc = (w, first) => lrc([[first - 21, verse(1)], [first - 7, ['and the night is getting longer', 'every window burning brighter']], [first, chorus(w)],
  [first + 20, verse(2)], [first + 34, ['and the night is getting longer', 'every window burning brighter']], [first + 41, chorus(w)], [first + 70, chorus(w)]]);
const lyrics = [];
function song(n, title, artist, seconds, first) {
  const id = ('E2E' + n).padEnd(22, 'k');
  SONGS[id] = [title, artist];
  PAGES[id] = `<!DOCTYPE html><html><body><img alt="${title} cover" src="https://i.scdn.co/image/ab67616d0000b273${'c'.repeat(23)}${n}"><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: {
    type: 'track', name: title, title, artists: [{ name: artist }], duration: seconds * 1000,
    coverArt: { sources: [{ url: `https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e02${n}`, width: 300, height: 300 }] },
  } } } } } })}</script></body></html>`;
  if (first) lyrics.push({ trackName: title, artistName: artist, duration: seconds, syncedLyrics: songLrc(title.toLowerCase(), first) });
  return { id, title, artist, seconds, start: first ? first - 1 : null };
}
const S = [
  song(1, 'Lights', 'The Testers', 200, 40),
  song(2, 'Signals', 'Band Two', 180, 52),
  song(3, 'Harbor', 'The Testers', 210, 35),
  song(4, 'Static', 'Band Three', 150, null),   // no lyrics anywhere: a guess
  song(5, 'Morning', 'Band Two', 190, 61),
];
const guess4 = Math.round(150 * 0.3);
const PL = 'P'.repeat(21) + '7', AL = 'A'.repeat(21) + '7';
const listPage = (type, name, subtitle, songs) => `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: {
  type, name, title: name, subtitle, trackList: songs.map(x => ({ uri: `spotify:track:${x.id}`, title: x.title, subtitle: x.artist, duration: x.seconds * 1000 })),
  coverArt: { sources: [{ url: 'https://image-cdn-fa.spotifycdn.com/image/ab67706c0000d72cplaylist', width: 640, height: 640 }] },
} } } } } })}</script></body></html>`;
PAGES[PL] = listPage('playlist', 'Your Top Songs 2026', 'Spotify', S.slice(0, 4));
PAGES[AL] = listPage('album', 'Second Album', 'Band Two', [S[1], S[4]]);

const lrclibCalls = [];
const fakesFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://lrclib.net/')) {
    lrclibCalls.push(url);
    const u = new URL(url), q = k => u.searchParams.get(k);
    const rec = r => JSON.stringify({ id: 1, name: r.trackName, albumName: '', instrumental: false, plainLyrics: null, ...r });
    if (u.pathname === '/api/get') {
      const hit = lyrics.find(r => r.trackName === q('track_name') && r.artistName === q('artist_name'));
      return hit ? new Response(rec(hit), { status: 200 }) : new Response('{"statusCode":404}', { status: 404 });
    }
    return new Response('[]', { status: 200 });
  }
  const apple = url.match(/^https:\/\/itunes\.apple\.com\/([a-z]{2})\/rss\/topsongs\/limit=100\/genre=(\d+)\/json$/);
  if (apple) {   // K-Pop has two test songs and one Spotify doesn't have; other genres are empty
    const list = apple[2] === '51' ? [S[3], S[1], { title: 'Not On Spotify', artist: 'Nobody' }] : [];
    return new Response(JSON.stringify({ feed: { entry: list.map(x => ({ 'im:name': { label: x.title }, 'im:artist': { label: x.artist } })) } }));
  }
  if (url.startsWith('https://ws.audioscrobbler.com/2.0/')) {
    const tag = new URL(url).searchParams.get('tag');
    if (tag !== 'nightcore') return new Response(JSON.stringify({ error: 6, message: 'Tag not found' }));
    return new Response(JSON.stringify({ tracks: { track: [S[4], S[0], S[2]].map((x, i) => ({ name: x.title, artist: { name: x.artist }, '@attr': { rank: String(i + 1) } })), '@attr': { tag: 'Nightcore' } } }));
  }
  if (url.startsWith('https://labs.api.listenbrainz.org/spotify-id-from-metadata/json')) {
    const rows = JSON.parse(init.body);
    return new Response(JSON.stringify(rows.map(r => ({ ...r, spotify_track_ids: S.filter(x => x.title === r.track_name).map(x => x.id) }))));
  }
  return fakesFetch(input, init);
};

const env = await newEnv({ PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', AI: fakeAI([goodAnswer]), LASTFM_KEY: 'lf_test_key' });

// A test chart, beside the real ones in charts/
const CHART = {
  title: 'Test Chart, December 2026', blurb: 'Five songs for testing, ranked by made-up numbers.', updated: 'December 4, 2026',
  method: 'Ranked by plays someone made up for this test.', sources: [{ name: 'The source', url: 'https://example.com/source' }, { name: 'Not https', url: 'javascript:alert(1)' }],
  items: [
    { rank: 1, id: S[2].id, title: S[2].title, artist: S[2].artist, stat: '41.2M plays' },
    { rank: 2, id: S[0].id, title: S[0].title, artist: S[0].artist, stat: '30.1M plays', start: 100, end: 120 },
    { rank: 3, id: S[4].id, title: S[4].title, artist: S[4].artist, stat: '12M plays' },
    { rank: 4, id: 'not-an-id', title: 'Broken', stat: '1 play' },
  ],
};

// Spotify's data download: an Extended streaming history file, and the short kind (names, no links)
const day = d => new Date(Date.UTC(2026, 10, d, 20)).toISOString().replace('.000', '');
const plays = [];
const play = (s, d, ms) => plays.push({ ts: day(d), platform: 'android', ms_played: ms, conn_country: 'CA', ip_addr: '203.0.113.9',
  master_metadata_track_name: s.title, master_metadata_album_artist_name: s.artist, master_metadata_album_album_name: 'An Album',
  spotify_track_uri: `spotify:track:${s.id}`, reason_start: 'trackdone', reason_end: 'trackdone', shuffle: false, skipped: false, offline: false, incognito_mode: false });
for (let i = 0; i < 6; i++) play(S[3], 1 + i, 150000);            // Static: 6 full plays
for (let i = 0; i < 4; i++) play(S[1], 2 + i, 170000);            // Signals: 4
for (let i = 0; i < 9; i++) play(S[1], 3 + i, 5000);              // Signals skipped 9 times: plays under 30 s don't count
for (let i = 0; i < 2; i++) play(S[0], 4 + i, 190000);            // Lights: 2
plays.push({ ts: day(6), ms_played: 99000, spotify_track_uri: null, master_metadata_track_name: null, episode_name: 'A Podcast' });
const zipOf = files => {
  const locals = [], centrals = [];
  let offset = 0;
  for (const f of files) {
    const data = Buffer.from(f.text, 'utf8'), comp = zlib.deflateRawSync(data), name = Buffer.from(f.name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8); local.writeUInt32LE(zlib.crc32(data), 14);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(zlib.crc32(data), 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, name, comp);
    centrals.push(central, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
};
const ZIP = zipOf([
  { name: 'Spotify Extended Streaming History/ReadMeFirst_ExtendedStreamingHistory.pdf.json', text: '{"not":"plays"}' },
  { name: 'Spotify Extended Streaming History/Streaming_History_Audio_2026_7.json', text: JSON.stringify(plays) },
  { name: 'Spotify Extended Streaming History/Streaming_History_Video_2026.json', text: '[]' },
]);
const SHORT = JSON.stringify([{ endTime: '2026-11-03 20:00', artistName: 'Band Two', trackName: 'Signals', msPlayed: 170000 }]);

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p === '/charts/test-chart.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(CHART)); }
  if (p === '/charts/index.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const real = JSON.parse(fs.readFileSync(path.join(ROOT, 'charts/index.json'), 'utf8'));
    return res.end(JSON.stringify({ charts: [{ slug: 'test-chart', title: CHART.title, blurb: CHART.blurb }, ...real.charts, { slug: 'Bad Slug!', title: 'x' }] }));
  }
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

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const saves = [];
  const newCtx = async ({ viewport } = {}) => {
    const ctx = await browser.newContext(viewport ? { viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1200, height: 900 } });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    await ctx.route('**/*', async route => {
      const req = route.request(), u = req.url();
      if (u.startsWith('https://open.spotify.com/embed/iframe-api')) return route.fulfill({ contentType: 'application/javascript', body: FAKE_API });
      if (u.startsWith(base)) return route.continue();
      if (u.startsWith(WORKER)) {
        const method = req.method();
        if (u.startsWith(WORKER + '/playlist/save')) saves.push(JSON.parse(req.postData() || '{}'));
        const r = await worker.fetch(new Request(u.replace(WORKER, 'https://w.dev'), { method, headers: req.headers(), body: ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : req.postData() }), env);
        return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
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
  const rows = page => page.$$eval('#rows .row', rs => rs.filter(r => !r.classList.contains('empty')).map(r => ({
    title: r.querySelector('.chip .title').textContent, artist: r.querySelector('.chip .artist').textContent,
    start: r.querySelector('.t-start').value, end: r.querySelector('.t-end').value, info: r.querySelector('.info').textContent,
    note: (r.querySelector('.note-view').hidden ? r.querySelector('textarea.note').value : r.querySelector('.note-view').textContent), cover: r.classList.contains('has-cover'),
  })));
  const settled = page => page.waitForFunction(() => !document.getElementById('bestBtn').disabled && !/Finding the best/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).then(() => true, () => false);
  const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  console.log('### A Spotify playlist by its own address (open.spotify.com → open.spotiky.com)');
  const ctx = await newCtx();
  let page = await open(ctx, `/playlist/${PL}`);
  await page.waitForSelector('#sourceHead h2', { timeout: 8000 });
  check(await text(page, "#sourceHead h2") === "Your Top Songs 2026" && /^A playlist by Spotify with 4 songs\. Each starts at its best part/.test(await text(page, "#sourceHead p")),
    `its name and what happens: "${await text(page, '#sourceHead p')}"`);
  check(await page.$eval('#sourceHead a', a => a.href) === `https://open.spotify.com/playlist/${PL}`, 'a link back to it on Spotify');
  check(await settled(page), 'the best parts are found');
  let r = await rows(page);
  check(r.length === 4 && r.map(x => x.title).join() === 'Lights,Signals,Harbor,Static', `its songs in order, named at once: ${r.map(x => x.title).join(', ')}`);
  check(r[0].start === mmss(S[0].start) && r[1].start === mmss(S[1].start) && r[2].start === mmss(S[2].start), `each at its chorus: ${r.map(x => x.start + '–' + x.end).join(', ')}`);
  check(r[0].info === 'Best part: the chorus' && r[3].info === 'Best guess: change the times if it’s off' && r[3].start === mmss(guess4), `says where each came from ("${r[0].info}", "${r[3].info}")`);
  await page.waitForFunction(() => document.querySelectorAll('#rows .row.has-cover').length >= 4, null, { timeout: 8000 }).catch(() => {});
  r = await rows(page);
  check(r.every(x => x.cover), 'covers fill in after the names');
  check(new URL(page.url()).pathname === `/playlist/${PL}`, `the address stays the playlist's own: ${new URL(page.url()).pathname}`);
  check(await page.isHidden('#bestBtn'), 'no "Find the best parts" once every song has one');
  check(await text(page, '#status') === 'All 4 songs start at their best parts', `status: "${await text(page, '#status')}"`);
  await shot(page, 'bestparts-spotify-playlist', true);
  await page.click('#copyBtn');
  await page.waitForFunction(() => /Link copied/.test(document.getElementById('status').textContent), null, { timeout: 4000 }).catch(() => {});
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  check(copied === `https://spotiky.com/playlist/${PL}`, `Copy link copies the playlist’s spotiky.com address (${copied})`);
  await page.click('#playBtn');
  await page.waitForFunction(() => window.__calls && window.__calls.length, null, { timeout: 5000 }).catch(() => {});
  const calls = await page.evaluate(() => window.__calls);
  check(calls[0] && calls[0].load === S[0].id && calls[0].at === S[0].start, `Play starts the first song at its best part (${calls[0] && calls[0].at}s)`);
  // a time typed by hand: the address becomes the list's own, and the note goes
  const firstStart = (await page.$$('#rows .row .t-start'))[1];
  await firstStart.fill('0:30');
  await firstStart.dispatchEvent('input');
  r = await rows(page);
  check(r[1].info === '' && /\/playlist\/.+\$30-/.test(decodeURIComponent(page.url())), `changed by hand: the note goes and the address is the edited list (${decodeURIComponent(new URL(page.url()).pathname).slice(0, 40)}…)`);
  await page.close();

  console.log('### Saving: best parts the page found are marked as such');
  page = await open(ctx, `/playlist/${PL}`);
  await settled(page);
  const s2 = (await page.$$('#rows .row .t-start'))[2];
  await s2.fill('1:00');
  await s2.dispatchEvent('input');
  await page.click('#shareBtn');
  await page.waitForSelector('#sharePanel .code-card[data-script="zh"] .copy-code:not([disabled])', { timeout: 8000 });
  await page.click('#sharePanel .code-card[data-script="zh"] .copy-code');
  await page.waitForFunction(n => window.__savedTimes !== n, saves.length, { timeout: 100 }).catch(() => {});
  for (let i = 0; i < 40 && !saves.length; i++) await new Promise(res => setTimeout(res, 100));
  const save = saves[saves.length - 1] || {};
  check(JSON.stringify(save.auto) === '[0,1,3]', `the save says which times the page filled in: auto ${JSON.stringify(save.auto)} (the 3rd was changed by hand)`);
  await new Promise(res => setTimeout(res, 300));
  const votes = all(env, 'SELECT track, auto FROM clip_votes ORDER BY rowid');
  check(votes.length === 4 && votes.filter(v => v.auto === 0).map(v => v.track).join() === S[2].id, 'so only the clip set by hand counts as someone’s pick');
  await page.close();

  console.log('### An album, and a playlist pasted into the list');
  page = await open(ctx, `/album/${AL}`);
  await page.waitForSelector('#sourceHead h2', { timeout: 8000 });
  await settled(page);
  r = await rows(page);
  check(await text(page, '#sourceHead h2') === 'Second Album' && r.length === 2 && r[1].start === mmss(S[4].start), `open.spotiky.com/album/ID: ${r.map(x => x.title + ' ' + x.start).join(', ')}`);
  await page.close();
  page = await open(ctx, '/');
  await page.waitForSelector('#rows .row input.song');
  await page.fill('#rows .row input.song', `https://open.spotify.com/playlist/${PL}?si=abc123`);
  await page.dispatchEvent('#rows .row input.song', 'input');
  await page.waitForSelector('#sourceHead h2', { timeout: 8000 });
  await settled(page);
  r = await rows(page);
  check(r.length === 4 && r[2].start === mmss(S[2].start) && await text(page, '#sourceHead h2') === 'Your Top Songs 2026',
    'a Spotify playlist link pasted into the list opens into its songs, each at its best part');
  check(new URL(page.url()).pathname === `/playlist/${PL}`, 'and the address becomes its spotiky.com address');
  await page.close();

  console.log('### "Find the best parts" for songs added by hand');
  page = await open(ctx, `/playlist/${S[1].id},${S[4].id}$5-25`);
  await page.waitForSelector('#rows .row.resolved');
  check(await page.isVisible('#bestBtn') && await text(page, '#bestBtn') === 'Find its best part', `a song without times: the button shows ("${await text(page, '#bestBtn')}")`);
  await page.click('#bestBtn');
  await settled(page);
  r = await rows(page);
  check(r[0].start === mmss(S[1].start) && r[1].start === '0:05' && r[1].end === '0:25', `only songs without times get one: ${r.map(x => x.start + '–' + x.end).join(', ')}`);
  check(await page.isHidden('#bestBtn'), 'then the button goes');
  await page.close();

  console.log('### Charts');
  page = await open(ctx, '/charts');
  await page.waitForSelector('#sourceHead .genre-chips a', { timeout: 8000 });
  await page.waitForSelector('#genreInput', { timeout: 8000 });
  const heads = (await page.$$eval('#sourceHead h3', hs => hs.map(h => h.textContent))).filter(h => h !== 'Trending on Spotiky');   // there once songs have played
  check(heads.join() === 'Worldwide,By country,By genre,Any scene,From Spotiky', `the charts page: ${heads.join(', ')}`);
  const world = await page.$$eval('#sourceHead h3:first-of-type + .chart-list a', as => as.map(a => [a.getAttribute('href'), [...a.childNodes].find(n => n.nodeType === 3).textContent]));
  check(world.map(w => w[1]).join() === 'Top 50, worldwide,Top Songs, worldwide,Viral Hits' && world[0][0] === '/playlist/37i9dQZEVXbMDoHDwVN2tF#play',
    `worldwide: ${world.map(w => w[1]).join(', ')}, each a Spotify playlist with best parts, that plays when it opens`);
  const genreLinks = () => page.$$eval('#sourceHead .genre-chips a', as => as.map(a => a.getAttribute('href')));
  let gl = await genreLinks();
  check(gl.length >= 45 && gl.includes('/charts/genre/k-pop/us#play') && /in United States/.test(await text(page, '#sourceHead')),
    `${gl.length} genres, each today's iTunes chart in the visitor's country (here the United States)`);
  const countries = await page.$$eval('#countryPick option', os => os.length - 1);
  await page.selectOption('#countryPick', 'Canada');
  const canada = await page.$$eval('.country-charts a', as => as.map(a => [...a.childNodes].find(n => n.nodeType === 3).textContent));
  check(countries === 68 && canada.join() === 'Top 50, Canada,Top Songs, Canada', `${countries} countries; Canada: ${canada.join(', ')}`);
  gl = await genreLinks();
  check(gl.every(h => h.endsWith('/ca#play')) && /each genre in Canada/.test(await text(page, '#sourceHead')), 'picking Canada makes the genres Canada’s');
  await page.selectOption('#countryPick', 'South Korea');
  gl = await genreLinks();
  check(gl.every(h => h.endsWith('/us#play')) && /no iTunes Store in South Korea/.test(await text(page, '#sourceHead')), 'a country without an iTunes Store says so, and shows the United States');
  await page.selectOption('#countryPick', 'Canada');
  const own = await page.$$eval('#sourceHead h3:last-of-type + .chart-list a', as => as.map(a => a.getAttribute('href')));
  check(own.join() === '/charts/test-chart#play,/charts/vtuber-singers-2026-12#play', `Spotiky's own charts (a bad name left out): ${own.join(', ')}`);
  check(await page.$$eval('#sourceHead h3:nth-of-type(4) ~ .chart-chips a', as => as.length) >= 20 && /Last\.fm/.test(await text(page, '#sourceHead')), 'scenes to pick, credited to Last.fm');
  check(await page.isHidden('#rows') && await page.isHidden('#playBtn'), 'no list editor on the charts page');
  await shot(page, 'bestparts-charts', true);
  await page.click('#sourceHead .genre-chips a:has-text("K-Pop")');
  await page.waitForSelector('#sourceHead h2:has-text("Top K-Pop songs")', { timeout: 8000 });
  await page.waitForSelector('#sourceHead details', { timeout: 8000 });
  await settled(page);
  r = await rows(page);
  check(new URL(page.url()).pathname === '/charts/genre/k-pop/ca' && await page.inputValue('#chartCountry') === 'ca', 'K-Pop in Canada, at its own address, with Canada picked');
  check(r.map(x => x.title).join() === `${S[3].title},${S[1].title}` && /#1$/.test(r[0].note) && /#2$/.test(r[1].note), `the songs in Apple's order: ${r.map(x => x.title + ' ' + x.note.replace('♪ ', '')).join(', ')}`);
  const about = await text(page, '#sourceHead > p');
  check(/Today’s iTunes Store chart in Canada\. 2 of its 3 songs are on Spotify/.test(about), `says what it is: "${about}"`);
  check(/#3 Not On Spotify — Nobody/.test(await page.textContent('#sourceHead .missing-list')), 'and names the song it couldn’t find');
  await shot(page, 'bestparts-genre', true);
  await Promise.all([page.waitForURL(/\/charts\/genre\/k-pop\/us$/), page.selectOption('#chartCountry', 'us')]);
  await page.waitForSelector('#sourceHead details', { timeout: 8000 });
  check(/in United States/.test(await text(page, '#sourceHead > p')), 'switching the country opens that country’s chart');
  await page.close();
  page = await open(ctx, '/charts/genre/k-pop');
  await page.waitForSelector('#sourceHead details', { timeout: 8000 });
  check(new URL(page.url()).pathname === '/charts/genre/k-pop/us', 'no country in the address: the visitor’s, written into it');
  await page.close();
  page = await open(ctx, '/charts');
  await page.waitForSelector('#genreInput', { timeout: 8000 });
  await page.click('#sourceHead .chart-chips a:has-text("Nightcore")');
  await page.waitForSelector('#sourceHead h2:has-text("Top Nightcore songs")', { timeout: 8000 });
  await page.waitForSelector('#sourceHead details', { timeout: 8000 });
  await settled(page);
  r = await rows(page);
  check(r.map(x => x.title).join() === 'Morning,Lights,Harbor' && /#1$/.test(r[0].note) && r[1].start === mmss(S[0].start),
    `a scene chart: ${r.map(x => x.title + ' ' + x.note.replace('♪ ', '') + ' ' + x.start).join(', ')}`);
  check(new URL(page.url()).pathname === '/charts/tag/nightcore' && await page.getAttribute('#sourceHead p a', 'href') === 'https://www.last.fm/tag/nightcore/tracks', 'its own address, and a link to Last.fm');
  await shot(page, 'bestparts-tag');
  await page.close();
  page = await open(ctx, '/charts/genre/' + encodeURIComponent('made up genre'));
  await page.waitForSelector('#sourceHead h2 + p, #sourceHead p', { timeout: 8000 });
  await page.waitForFunction(() => /tagged|Couldn/.test(document.querySelector('#sourceHead').textContent), null, { timeout: 8000 });
  check(/no songs tagged/.test(await text(page, '#sourceHead')) && new URL(page.url()).pathname === '/charts/tag/made%20up%20genre',
    `a genre Apple doesn't chart is looked up as a scene: "${await text(page, '#sourceHead p')}"`);
  await page.close();
  delete env.LASTFM_KEY;
  page = await open(ctx, '/charts');
  await page.waitForSelector('#sourceHead .genre-chips a', { timeout: 8000 });
  await page.waitForTimeout(300);
  const heads2 = await page.$$eval('#sourceHead h3', hs => hs.map(h => h.textContent));
  check(heads2.join() === 'Worldwide,By country,By genre,From Spotiky', 'Last.fm not switched on: genres, but no scenes');
  await page.close();
  page = await open(ctx, '/charts/test-chart');
  await page.waitForSelector('#sourceHead h2', { timeout: 8000 });
  await settled(page);
  r = await rows(page);
  check(await text(page, '#sourceHead h2') === CHART.title && r.length === 3, `a chart: "${await text(page, '#sourceHead h2')}", ${r.length} songs (one with a broken ID left out)`);
  check(r.map(x => x.note).join(' | ') === '♪ #1 · 41.2M plays | ♪ #2 · 30.1M plays | ♪ #3 · 12M plays' || r.map(x => x.note).join(' | ') === '#1 · 41.2M plays | #2 · 30.1M plays | #3 · 12M plays',
    `each song's rank and number as its liner note: ${r.map(x => x.note).join(' | ')}`);
  check(r[0].start === mmss(S[2].start) && r[1].start === '1:40' && r[1].end === '2:00', `songs start at their best parts, or where the chart says (${r.map(x => x.start).join(', ')})`);
  await page.click('#sourceHead summary');
  const srcLinks = await page.$$eval('#sourceHead details a', as => as.map(a => a.href));
  check(/Ranked by plays someone made up/.test(await text(page, '#sourceHead details')) && srcLinks.length === 1 && srcLinks[0] === 'https://example.com/source', 'how it is made and its sources (only https links)');
  check(new URL(page.url()).pathname === '/charts/test-chart', 'the address stays the chart’s');
  await shot(page, 'bestparts-chart', true);
  await page.close();
  page = await open(ctx, '/charts/vtuber-singers-2026-12');
  await page.waitForSelector('#sourceHead h2', { timeout: 8000 });
  r = await rows(page);
  check(r.length === 22 && r[0].title === 'The Last Frontier' && /AZKi’s most-played song$/.test(r[0].note) && !/#/.test(r[0].note), `the real first chart: 22 songs, unranked (${r[0].note})`);
  await page.close();
  page = await open(ctx, '/charts/no-such-chart');
  await page.waitForSelector('#sourceHead h2', { timeout: 8000 });
  check(await text(page, '#sourceHead h2') === "There's no chart here", 'a chart that isn’t there says so');
  await page.close();

  console.log('### Your most-played songs, from Spotify’s data download');
  page = await open(ctx, '/');
  await page.click('#editorHint .link-btn');
  check(await page.isVisible('#historyPanel') && /Extended streaming history/.test(await text(page, '#historyPanel')) && /never uploaded/.test(await text(page, '#historyPanel')),
    'the panel says what to ask Spotify for, and that the file stays on this device');
  await shot(page, 'bestparts-history-ask');
  await page.setInputFiles('#historyPanel input[type=file]', { name: 'StreamingHistory_music_0.json', mimeType: 'application/json', buffer: Buffer.from(SHORT) });
  await page.waitForSelector('#historyPanel .bad', { timeout: 5000 });
  check(/short history/.test(await text(page, '#historyPanel .bad')), `the short history (names, no links) says what to ask for: "${await text(page, '#historyPanel .bad')}"`);
  await page.setInputFiles('#historyPanel input[type=file]', { name: 'my_spotify_data.zip', mimeType: 'application/zip', buffer: ZIP });
  await page.waitForSelector('#historyPanel select', { timeout: 5000 });
  check(/^21 plays of 3 songs, Nov 2026 to Nov 2026\.$/.test(await text(page, '#historyPanel .found')), `the zip is read here: "${await text(page, '#historyPanel .found')}"`);
  const periods = await page.$$eval('#historyPeriod option', os => os.map(o => o.textContent));
  check(periods.join() === 'All time,2026,November 2026', `pick a time: ${periods.join(', ')}`);
  await shot(page, 'bestparts-history-pick');
  await page.selectOption('#historyPeriod', { label: 'November 2026' });
  await page.selectOption('#historyCount', '10');
  await page.click('#historyPanel button:has-text("Make the playlist")');
  await page.waitForSelector('#sourceHead h2', { timeout: 5000 });
  await settled(page);
  r = await rows(page);
  check(r.map(x => x.title).join() === 'Static,Signals,Lights' && /#1 · 6 plays$/.test(r[0].note) && /#2 · 4 plays$/.test(r[1].note),
    `most-played first, skips under 30 s left out: ${r.map(x => x.title + ' (' + x.note.replace('♪ ', '') + ')').join(', ')}`);
  check(await text(page, '#sourceHead h2') === 'Your top 3, November 2026' && r[1].start === mmss(S[1].start), 'each at its best part');
  check(await page.isHidden('#historyPanel'), 'the panel closes');
  await shot(page, 'bestparts-history-list', true);
  await page.close();

  console.log('### Phone');
  const phone = await newCtx({ viewport: { width: 390, height: 844 } });
  page = await open(phone, `/playlist/${PL}`);
  await page.waitForSelector('#sourceHead h2', { timeout: 8000 });
  await settled(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check(!overflow, 'nothing runs off the side on a phone');
  await shot(page, 'bestparts-phone', true);
  await page.close();
  env.LASTFM_KEY = 'lf_test_key';
  page = await open(phone, '/charts');
  await page.waitForSelector('#sourceHead .chart-chips a', { timeout: 8000 });
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), 'the charts page fits a phone');
  await shot(page, 'bestparts-charts-phone', true);
  await page.close();

  check(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  server.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
