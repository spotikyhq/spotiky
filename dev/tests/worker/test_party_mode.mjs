// Party Mode on the Worker: whole playlists through Spotify's Web API (and what happens when it
// can't be used), songs by ID, artists' hits, short links, party rooms with skip votes, and the
// link preview with its picture. Stand-ins for Spotify's sign-in, Web API, embed pages and the site.
import { inflateSync } from 'node:zlib';
import { newEnv, get, post, one, all, T, worker, PAGES, SONGS } from './fakes.mjs';
const check = T.check.bind(T);

const CLIENT = 'c'.repeat(32), SECRET = 's3cret', KEYS = { SPOTIFY_SEARCH_ID: CLIENT, SPOTIFY_SEARCH_SECRET: SECRET, PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef' };
const tid = n => ('PARTY' + String(n).padStart(4, '0')).padEnd(22, 'q');
const aid = n => ('ARTST' + String(n).padStart(4, '0')).padEnd(22, 'a');
const LIST = 'L'.repeat(21) + '1', OTHER = 'M'.repeat(21) + '2', HIDDEN = 'N'.repeat(21) + '3', HEALTH = '3cEYpjA9oz9GiPac4AsH4n';
const cover = n => `https://i.scdn.co/image/cover${n}`;
// 250 songs by 60 artists on 120 albums; song 7 is a podcast episode, song 8 a file on someone's computer
const song = n => ({ id: tid(n), type: 'track', name: `Song ${n}`, artists: [{ id: aid(n % 60), name: `Artist ${n % 60}` }], duration_ms: 180000 + n * 1000,
  explicit: n % 5 === 0, album: { id: ('ALBUM' + String(n % 120).padStart(4, '0')).padEnd(22, 'b'), images: [{ url: cover(n) + 'big', width: 640 }, { url: cover(n), width: 300 }] } });
const ITEMS = Array.from({ length: 250 }, (_, i) => {
  if (i === 7) return { item: { id: 'EPISODE'.padEnd(22, 'e'), type: 'episode', name: 'A podcast' } };
  if (i === 8) return { item: { id: null, type: 'track', is_local: true, name: 'my-file.mp3' } };
  return { item: song(i) };
});
const svc = { snapshot: 'snap1', fieldsRefused: false, oldPath: false, items404: new Set([OTHER]), healthStatus: 200, busy: 0, emptyFor: new Set([HIDDEN]) };
const calls = { token: 0, api: [] };
const before = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === 'https://accounts.spotify.com/api/token') {
    calls.token++;
    return Response.json({ access_token: 'token-' + calls.token, expires_in: 3600 });
  }
  if (url.startsWith('https://api.spotify.com/v1/')) {
    const u = new URL(url), path = u.pathname.slice(3);
    calls.api.push(path + u.search);
    if (svc.busy) { svc.busy--; return new Response('{}', { status: 429, headers: { 'Retry-After': '7' } }); }
    if (svc.fieldsRefused && u.searchParams.get('fields')) return new Response('{"error":{"status":400,"message":"Invalid fields"}}', { status: 400 });
    let m;
    if ((m = path.match(/^\/playlists\/([A-Za-z0-9]{22})\/(items|tracks)$/))) {
      if (m[1] === HEALTH) return svc.healthStatus === 200 ? Response.json({ items: [{ item: song(1) }], total: 5 }) : new Response('{}', { status: svc.healthStatus });
      if (svc.items404.has(m[1])) return new Response('{}', { status: 404 });
      if (svc.emptyFor.has(m[1])) return Response.json({ items: [], total: 40 });
      if ((m[2] === 'items') === svc.oldPath) return new Response('{"error":{"status":404}}', { status: 404 });
      const offset = Number(u.searchParams.get('offset')), limit = Number(u.searchParams.get('limit'));
      const items = ITEMS.slice(offset, offset + limit).map(x => (svc.oldPath ? { track: x.item } : x));
      return Response.json({ items, total: ITEMS.length });
    }
    if ((m = path.match(/^\/playlists\/([A-Za-z0-9]{22})$/))) {
      if (m[1] === LIST) return Response.json({ name: 'Birthday 2,500', snapshot_id: svc.snapshot, owner: { display_name: 'Maya' }, images: [{ url: cover(0), width: 640 }], items: { total: ITEMS.length } });
      if (m[1] === HIDDEN) return Response.json({ name: 'Hidden songs', snapshot_id: 'h1', owner: {}, images: [], items: { total: 40 } });
      return new Response('{}', { status: 404 });
    }
    if (path === '/tracks') {
      const ids = u.searchParams.get('ids').split(',');
      return Response.json({ tracks: ids.map(id => ITEMS.map(x => x.item).find(t => t.id === id) || null) });
    }
    return new Response('{}', { status: 404 });
  }
  if (url === 'https://spotify.link/AbCd1234') {
    const r = new Response('<html></html>', { status: 200 });
    Object.defineProperty(r, 'url', { value: `https://open.spotify.com/playlist/${LIST}?si=abc` });
    return r;
  }
  if (url === 'https://spoti.fi/ZzYy9876') return new Response(`<script>location="https:\\/\\/open.spotify.com\\/playlist\\/${OTHER}"</script>`, { status: 200 });
  if (url.startsWith('https://spotiky.com/')) {   // GitHub Pages: the app page
    const page = '<!DOCTYPE html><html><head><title>Spotiky</title><meta property="og:title" content="Spotiky"></head><body>app</body></html>';
    return new Response(page, { status: new URL(url).pathname === '/' ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  return before(input, init);
};
const nextData = entity => `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script></body></html>`;

console.log('### The Web API, switched off');
for (const [extra, off, why] of [[{ ...KEYS, SPOTIFY_API_ENABLED: 'off' }, 'off', 'SPOTIFY_API_ENABLED=off'], [{ ...KEYS, SPOTIFY_API_ENABLED: 'FALSE' }, 'off', 'SPOTIFY_API_ENABLED=FALSE'], [{}, 'keys', 'no app keys']]) {
  const e = await newEnv(extra);
  const [st, r] = await get('/spotify/playlist?id=' + LIST, e);
  const [, h] = await get('/spotify/health', e);
  const [st2] = await get(`/spotify/tracks?ids=${tid(1)}`, e);
  check(st === 503 && r.off === off && h.ok === false && h.off === off && st2 === 503, `${why}: the page is told the API is off (${r.off}), and why: "${r.why}"`);
}
const env = await newEnv(KEYS);
const ON = await newEnv({ ...KEYS, SPOTIFY_API_ENABLED: 'on' });
check((await get('/spotify/health', ON))[1].ok === true, 'SPOTIFY_API_ENABLED=on (or unset) keeps it on');

console.log('### A whole playlist, 100 songs a request');
let [st, r] = await get('/spotify/playlist?id=' + LIST, env);
check(st === 200 && r.name === 'Birthday 2,500' && r.by === 'Maya' && r.total === 250 && r.snapshot === 'snap1' && r.pages === 3 && r.via === 'api' && r.image.url === cover(0),
  `its name, owner, size and snapshot: ${r.total} songs in ${r.pages} pages`);
check(calls.api.some(c => c.startsWith(`/playlists/${LIST}?fields=`)), 'asked with only the fields it needs');
const seen = [];
for (let p = 0; p < 3; p++) {
  [st, r] = await get(`/spotify/playlist/page?id=${LIST}&snapshot=snap1&page=${p}`, env);
  seen.push(...r.tracks);
}
const t9 = seen.find(t => t.id === tid(9));
check(seen.length === 248 && !seen.some(t => /^EPISODE/.test(t.id)), `248 songs: the podcast episode and the local file are left out`);
check(t9.title === 'Song 9' && t9.artist === 'Artist 9' && t9.artistId === aid(9) && t9.album === ('ALBUM0009').padEnd(22, 'b') && t9.image === cover(9) && t9.duration === 189 && t9.explicit === false && t9.at === 9,
  'each song with its artist and album IDs, a 300px cover, its length, whether it’s explicit, and its place in the list');
check(seen.find(t => t.id === tid(10)).explicit === true && seen.every(t => t.popularity === null), 'explicit songs say so; popularity is null (the Web API dropped it)');
const asked = calls.api.length;
[st, r] = await get(`/spotify/playlist/page?id=${LIST}&snapshot=snap1&page=1`, env);
[, r] = await get('/spotify/playlist?id=' + LIST, env);
check(st === 200 && r.tracks === undefined && calls.api.length === asked, 'a page read once comes from Spotiky after that, and the list itself is kept 10 minutes');
check(one(env, 'SELECT COUNT(*) AS n FROM list_pages WHERE list = ?', LIST).n === 3, 'three rows for 250 songs');
[st, r] = await get(`/spotify/playlist/page?id=${LIST}&snapshot=snap1&page=3`, env);
check(st === 404, 'no fourth page');
[st, r] = await get(`/spotify/playlist/page?id=${LIST}&snapshot=other&page=0`, env);
check(st === 409 && r.changed, 'a snapshot that isn’t the list’s: 409, open it again');
for (const q of ['id=nope&snapshot=s&page=0', `id=${LIST}&page=0`, `id=${LIST}&snapshot=s&page=30`, `id=${LIST}&snapshot=s&page=-1`]) {
  [st] = await get('/spotify/playlist/page?' + q, env);
  check(st === 400, `a page asked for wrongly (${q}): 400`);
}

console.log('### When the playlist changes');
svc.snapshot = 'snap2';
env.DB.sql.prepare('UPDATE lists SET at = ? WHERE id = ?').run(Date.now() - 11 * 60000, LIST);
[st, r] = await get('/spotify/playlist?id=' + LIST, env);
check(r.snapshot === 'snap2' && one(env, 'SELECT COUNT(*) AS n FROM list_pages WHERE list = ?', LIST).n === 0, 'after 10 minutes it’s asked again; a new snapshot clears the old one’s pages');
[st] = await get(`/spotify/playlist/page?id=${LIST}&snapshot=snap1&page=0`, env);
check(st === 409, 'and the old snapshot’s pages are no longer handed out');

console.log('### Spotify answering differently');
svc.fieldsRefused = true;
env.DB.sql.prepare('UPDATE lists SET at = 0').run();
[st, r] = await get('/spotify/playlist?id=' + LIST, env);
[st, r] = await get(`/spotify/playlist/page?id=${LIST}&snapshot=snap2&page=0`, env);
check(st === 200 && r.tracks.length === 98, 'fields Spotify no longer knows (400): asked again without them');
svc.fieldsRefused = false;
svc.oldPath = true;
[st, r] = await get(`/spotify/playlist/page?id=${LIST}&snapshot=snap2&page=1`, env);
check(st === 200 && r.tracks.length === 100 && r.tracks[0].at === 100, 'a server that only knows /tracks and "track" (the names before February 2026) still answers');
svc.oldPath = false;
svc.busy = 1;
[st, r, ] = await get(`/spotify/playlist/page?id=${LIST}&snapshot=snap2&page=2`, env);
const [, , hd] = await (async () => { svc.busy = 1; return get(`/spotify/playlist/page?id=${LIST}&snapshot=snap2&page=2`, env); })();
check(st === 429 && r.busy && r.wait === 7 && hd.get('Retry-After') === '7', 'Spotify’s 429 goes on to the page with its Retry-After, for the page to wait and try again');
[st, r] = await get(`/spotify/playlist/page?id=${LIST}&snapshot=snap2&page=2`, env);
check(st === 200 && r.tracks.length === 50, 'and then it answers');
[st, r] = await get('/spotify/playlist?id=' + HIDDEN, env);
[st, r] = await get(`/spotify/playlist/page?id=${HIDDEN}&snapshot=h1&page=0`, env);
check(st === 503 && r.off === 'hidden', 'a playlist the API shows without its songs: 503 hidden, so the page falls back to the embed');

console.log('### A playlist the API doesn’t show');
[st, r] = await get('/spotify/playlist?id=' + OTHER, env);
check(st === 404 && r.missing, 'Spotify’s own playlist, or a private one: 404 missing, while a public playlist still reads');
check(one(env, "SELECT ok FROM checks WHERE name = 'api'").ok === 1, 'the check of a public playlist is kept');
const env2 = await newEnv(KEYS);
svc.healthStatus = 403;
[st, r] = await get('/spotify/playlist?id=' + OTHER, env2);
check(st === 503 && r.off === 'down', 'when the public playlist doesn’t read either, the API is down for Spotiky: 503 down');
const before2 = calls.api.length;
[st, r] = await get('/spotify/playlist?id=' + LIST, env2);
check(st === 503 && r.off === 'down' && calls.api.length === before2, 'and Spotify isn’t asked again for half an hour');
[st, r] = await get('/spotify/health', env2);
check(r.ok === false && /403/.test(r.why) && r.list === HEALTH, `GET /spotify/health says so: "${r.why}"`);
svc.healthStatus = 503;
const env3 = await newEnv(KEYS);
await get('/spotify/health', env3);
const h3 = one(env3, "SELECT * FROM checks WHERE name = 'api'");
check(h3.ok === 0 && h3.until - h3.at === 2 * 60000, 'Spotify only seeming busy (503) is checked again after 2 minutes, not 30');
svc.healthStatus = 200;

console.log('### Songs by ID, for a pasted list');
[st, r] = await get(`/spotify/tracks?ids=${tid(1)},${tid(2)},${'X'.repeat(22)}`, env);
check(st === 200 && r.songs[tid(1)].title === 'Song 1' && r.songs[tid(2)].artistId === aid(2) && r.missing.join() === 'X'.repeat(22), 'up to 50 songs, and which ones Spotify doesn’t know');
[st] = await get('/spotify/tracks?ids=' + Array.from({ length: 51 }, (_, i) => tid(i)).join(','), env);
check(st === 400, '51: 400');

console.log('### Artists’ hits');
for (const n of [1, 2, 3, 4, 5]) PAGES[aid(n)] = nextData({ name: `Artist ${n}`, trackList: Array.from({ length: 10 }, (_, k) => ({ uri: `spotify:track:${tid(n + 60 * k)}`, title: `Song ${n + 60 * k}`, subtitle: `Artist ${n}` })) });
for (let n = 6; n < 20; n++) PAGES[aid(n)] = PAGES[aid(1)];
const twelve = [1, 59, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(aid);
[st, r] = await get(`/spotify/hits?artists=${twelve.join(',')}`, env);
check(st === 200 && r.hits[aid(1)].length === 10 && r.hits[aid(1)][0] === tid(1) && Object.keys(r.hits).length === 9 && r.failed.join() === aid(59) && r.missing.join() === [aid(10), aid(11)].join(),
  `ten artists read a request (${Object.keys(r.hits).length} found, ${r.failed.length} Spotify didn’t show, ${r.missing.length} for the next request)`);
[st, r] = await get(`/spotify/hits?artists=${[10, 11, 1].map(aid).join(',')}`, env);
check(Object.keys(r.hits).length === 3 && !r.missing.length && one(env, 'SELECT COUNT(*) AS n FROM artist_tops').n === 11, 'the rest next time; kept a week');

console.log('### Short links');
[st, r] = await get('/spotify/resolve?url=' + encodeURIComponent('https://spotify.link/AbCd1234?si=x'), env);
check(st === 200 && r.type === 'playlist' && r.id === LIST, 'spotify.link: where it went');
[st, r] = await get('/spotify/resolve?url=' + encodeURIComponent('https://spoti.fi/ZzYy9876'), env);
check(st === 200 && r.id === OTHER, 'spoti.fi: the address in its page');
[st] = await get('/spotify/resolve?url=' + encodeURIComponent('https://evil.example/AbCd1234'), env);
check(st === 400, 'nothing but Spotify’s short links');

console.log('### Songs say whether they’re explicit');
const EXPL = 'E'.repeat(21) + '5';
SONGS[EXPL] = ['Loud Song', 'Shouty'];
PAGES[EXPL] = `<html><body><h1><a href="https://open.spotify.com/track/${EXPL}">Loud Song</a></h1><h2><a href="https://open.spotify.com/artist/${aid(7)}">Shouty</a></h2><script>{"isExplicit":true,"duration":200000}</script></body></html>`;
[st, r] = await get('/?id=' + EXPL, env);
check(r.explicit === true && r.artistId === aid(7), 'a song looked up by itself: explicit and its artist’s ID');
[st, r] = await get('/songs?ids=' + EXPL, env);
check(r.songs[EXPL].explicit === true && r.songs[EXPL].artistId === aid(7), 'kept, so GET /songs has them too');

console.log('### A party room');
svc.snapshot = 'snap2';
const mix = [tid(12), tid(3), tid(44), EXPL, 'Y'.repeat(22)];   // two from the list's pages, one from the API, one looked up before, one nobody knows
const startAt = Date.now() + 10 * 60000;
[st, r] = await post('/live/open', { title: 'Maya turns 30', list: { type: 'party', id: LIST, snapshot: 'snap2', name: 'Birthday 2,500', source: 'api', total: 250, seed: 'k3j9x2' },
  songs: mix, clip: 22, skips: 3, startAt }, env);
const code = r.code, key = r.key;
let room = r.room;
check(st === 200 && room.list.type === 'party' && room.list.left === 1 && room.list.total === 250 && room.list.source === 'api' && room.list.seed === 'k3j9x2',
  `opened with the mix as its list; 1 song nobody could name is left out, and the room says so`);
check(room.songs.map(s => s.id).join() === mix.slice(0, 4).join() && room.songs[0].title === 'Song 12' && room.songs[3].title === 'Loud Song' && room.songs.every(s => !s.asked),
  'in the mix’s order, with names from the list’s pages, the songs table and the Web API');
check(room.clip === 22 && room.skips === 3 && room.startAt === startAt && room.title === 'Maya turns 30', 'with its clip length, skip votes and start time');
[st, r] = await post('/live/open', { list: { type: 'party' }, songs: [tid(1), tid(1)] }, env);
check(st === 400, 'a mix with a song twice: 400');
[st, r] = await post('/live/open', { list: { type: 'party' }, songs: Array.from({ length: 501 }, (_, i) => tid(i)) }, env);
check(st === 400, '501 songs: 400');
[st, r] = await post('/live/open', { list: { type: 'party', name: 'x' }, songs: [tid(1)], startAt: Date.now() + 3 * 86400000, clip: 21, skips: 4 }, env);
check(st === 200 && r.room.startAt === null && r.room.clip === null && r.room.skips === 3, 'a start time more than a day off, an odd clip length or skip count: left at the defaults');

[st, r] = await post('/live/open', { title: 'What should we play?', from: 'any', list: { type: 'songs', id: LIST, name: 'Top 50', source: 'playlist', total: 3 }, songs: [tid(20), tid(4), tid(30)] }, env);
check(st === 200 && r.room.list.type === 'songs' && r.room.list.name === 'Top 50' && r.room.songs.map(s => s.id).join() === [tid(20), tid(4), tid(30)].join() && r.room.skips === 0 && r.room.clip === null && r.room.from === 'any',
  'any list from the song list page (type songs): its songs in order, anyone can send a song, and no skip votes or clip length unless asked');

console.log('### Skip votes');
const me = n => ('guest' + n).padEnd(20, 'x');
[st, r] = await post('/live/send', { code, me: me(1), skip: true }, env);
check(st === 409, 'nothing on: no skip votes');
[st, r] = await post('/live/host', { code, key, do: 'play', track: tid(12), start: 40, end: 62 }, env);
for (const n of [1, 1, 2]) [st, r] = await post('/live/send', { code, me: me(n), skip: true }, env);
check(st === 200 && r.skips === 2 && r.need === 3, `the same guest twice counts once: ${r.skips} of ${r.need}`);
[st, r] = await get(`/live/room?code=${code}`, env);
check(r.now.id === tid(12) && r.now.skips === 2, 'everyone’s page sees the count');
[st, r] = await post('/live/host', { code, key, do: 'veto' }, env);
check(st === 200 && r.room.now.veto === true, 'the host keeps the song (veto)');
[st, r] = await post('/live/send', { code, me: me(3), skip: true }, env);
check(r.skips === 3 && r.kept === true, 'votes still count, and say the host is keeping it');
[st, r] = await post('/live/host', { code, key, do: 'play', track: tid(3), start: 0, end: 22 }, env);
check(!r.room.now.veto && r.room.now.skips === 0, 'the next song starts with no votes and no veto');
[st, r] = await post('/live/host', { code, key, do: 'set', clip: 15, skips: 0, startAt: null }, env);
check(r.room.clip === 15 && r.room.skips === 0 && r.room.startAt === null && r.room.now.skips === undefined, 'the host changes the clip length, turns votes off and drops the start time');
[st, r] = await post('/live/send', { code, me: me(1), skip: true }, env);
check(st === 409, 'with votes off, a vote is refused');
await post('/live/host', { code, key, do: 'end' }, env);
check(one(env, 'SELECT COUNT(*) AS n FROM room_skips WHERE room = ?', code).n === 0, 'ending the room clears its votes');

console.log('### The link preview and its picture');
const BOT = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
env.DB.sql.prepare('UPDATE lists SET at = ? WHERE id = ?').run(Date.now(), LIST);
let res = await worker.fetch(new Request(`https://spotiky.com/party/${LIST}?n=150&c=22`, { headers: { 'User-Agent': BOT } }), env, { waitUntil() {}, passThroughOnException() {} });
let html = await res.text();
const meta = k => (html.match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`)) || [])[1];
check(res.status === 200 && meta('og:title') === '250 songs? Here’s 58 minutes of the good parts.', `og:title: ${meta('og:title')}`);
check(/^Birthday 2,500: 150 clips of 22 seconds/.test(meta('og:description')) && meta('og:image') === `https://spotiky.com/party/${LIST}/card.png?n=150&amp;c=22`
  && meta('og:image:width') === '600' && meta('og:image:height') === '315' && meta('twitter:card') === 'summary_large_image', 'its description names the playlist; its picture is 600×315, which apps show large');
for (const [q, want, why] of [['n=470&c=22', '97 minutes', 'more clips than songs: as many clips as there are songs'], ['n=200&c=30', '1½ hours', 'from 100 minutes, in half hours'],
  ['n=250&c=30', '2 hours', 'a whole number of hours'], ['', '58 minutes', 'nothing asked: 150 clips of 22 seconds']]) {
  res = await worker.fetch(new Request(`https://spotiky.com/party/${LIST}?${q}`, { headers: { 'User-Agent': BOT } }), env, { waitUntil() {}, passThroughOnException() {} });
  html = await res.text();
  check(meta('og:title') === `250 songs? Here’s ${want} of the good parts.`, `${why} (${meta('og:title')})`);
}
res = await worker.fetch(new Request('https://spotiky.com/party', { headers: { 'User-Agent': BOT } }), env, { waitUntil() {}, passThroughOnException() {} });
html = await res.text();
check(res.status === 200 && /Party Mode/.test(meta('og:title')), `spotiky.com/party has its own card: ${meta('og:title')}`);

const t0 = performance.now();
res = await worker.fetch(new Request(`https://spotiky.com/party/${LIST}/card.png?n=150&c=22`), env, { waitUntil() {}, passThroughOnException() {} });
const ms = performance.now() - t0;
const png = new Uint8Array(await res.arrayBuffer());
const view = new DataView(png.buffer);
const chunks = [];
for (let at = 8; at < png.length;) {
  const len = view.getUint32(at), type = String.fromCharCode(...png.slice(at + 4, at + 8));
  chunks.push({ type, data: png.slice(at + 8, at + 8 + len), crc: view.getUint32(at + 8 + len), all: png.slice(at + 4, at + 8 + len) });
  at += 12 + len;
}
const crc32 = bytes => { let c = 0xffffffff; for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return (c ^ 0xffffffff) >>> 0; };
const ihdr = chunks[0] && new DataView(chunks[0].data.buffer, chunks[0].data.byteOffset);
check(res.status === 200 && res.headers.get('Content-Type') === 'image/png' && [137, 80, 78, 71].every((b, i) => png[i] === b), `a PNG (${png.length.toLocaleString()} bytes, ${ms.toFixed(0)} ms here)`);
check(chunks.map(c => c.type).join() === 'IHDR,PLTE,IDAT,IEND' && chunks.every(c => crc32(c.all) === c.crc) && ihdr.getUint32(0) === 600 && ihdr.getUint32(4) === 315
  && chunks[0].data[8] === 4 && chunks[0].data[9] === 3 && chunks[1].data.length === 48, '600×315, 16 colors, every chunk’s checksum right');
const raw = inflateSync(chunks[2].data);
let inked = 0;
for (let y = 0; y < 315; y++) for (let x = 1; x <= 300; x++) if (raw[y * 301 + x]) inked++;
check(raw.length === 301 * 315 && inked > 5000 && inked < 50000, `its rows unpack, and the words are on it (${inked.toLocaleString()} bytes with ink)`);
res = await worker.fetch(new Request(`https://spotiky.com/party/${'Z'.repeat(22)}/card.png`), env, { waitUntil() {}, passThroughOnException() {} });
check(res.status === 404, 'a playlist Spotify doesn’t show: no picture');
if (process.env.CARD_OUT) await import('node:fs').then(fs => fs.writeFileSync(process.env.CARD_OUT, png));   // to look at it
T.done();
