// Podcasts on the Worker: an episode's ID wherever a song's goes, its chapters, a podcast's newest
// episodes, podcasts in search, what stays songs only, and the page previews.
import { newEnv, get, post, one, T, worker, ID1, PAGES } from './fakes.mjs';
const base = globalThis.fetch;
globalThis.fetch = async (input, init) => {   // the search app, and the site's page
  const url = input instanceof Request ? input.url : String(input);
  if (url === 'https://accounts.spotify.com/api/token') return Response.json({ access_token: 't', expires_in: 3600 });
  if (url.startsWith('https://api.spotify.com/v1/search')) return Response.json({ tracks: { items: [{ id: ID1, name: 'Blinding Lights', artists: [{ name: 'The Weeknd' }], album: { images: [] }, duration_ms: 200000 }] } });
  if (url.startsWith('https://spotiky.com/')) return new Response('<!DOCTYPE html><html><head><title>Spotiky</title></head><body>app</body></html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
  return base(input, init);
};
const { EP, SHOW, LONE, GONE, calls, search } = await import('./podcasts.mjs');
const check = T.check.bind(T);
const env = await newEnv({ SPOTIFY_SEARCH_ID: 'c'.repeat(32), SPOTIFY_SEARCH_SECRET: 's', PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef' });

console.log('### An episode by its ID');
let [st, r] = await get('/?id=' + EP.long, env);
check(st === 200 && r.name === '#507 – A Long Talk' && r.artist === 'The Long Talk' && r.kind === 'episode' && r.duration === 9605 && /pod640$/.test(r.image), `its title, podcast, cover and length: ${r.name}, ${r.artist}, ${r.duration} s`);
[st, r] = await get('/?id=' + ID1, env);
check(r.name === 'Blinding Lights' && !('kind' in r), 'a song is still a song');
[st, r] = await get(`/songs?ids=${EP.long},${ID1}`, env);
check(r.songs[EP.long].kind === 'episode' && r.songs[EP.long].artist === 'The Long Talk' && !r.songs[ID1].kind, 'kept, so lists get it in one answer');
[st, r] = await get('/?id=' + GONE, env);
check(!r.name, 'an ID that’s nobody’s has no name');

console.log('### Chapters');
[st, r] = await get('/episode?id=' + EP.long, env);
check(st === 200 && r.chapters.map(c => c.at).join() === '0,184,1484,3669,7764' && r.chapters[1].title === 'Sponsors & Comments' && r.chapters[4].title === 'The last part' && r.highlight === null,
  `“(1:01:09) - Many agents”, run together as Spotify gives them: ${r.chapters.map(c => c.title).join(' | ')}`);
[st, r] = await get('/episode?id=' + EP.acq, env);
check(r.chapters.map(c => c.at).join() === '0,32,244,1592' && r.chapters[2].title === 'Origins (1916-1934)' && r.chapters[3].title === 'Bricks (1947-1950)', `“00:00:32 Intro00:04:04 Origins”, and “7:30 on Friday” isn’t one: ${r.chapters.map(c => c.title).join(' | ')}`);
[st, r] = await get('/episode?id=' + EP.none, env);
check(st === 200 && r.chapters.length === 0, 'two times of day aren’t chapters');
[st, r] = await get('/episode?id=' + EP.hosted, env);
check(r.highlight.start === 521 && r.highlight.end === 581, 'the part Spotify picked, when it says');
[st, r] = await get('/episode?id=' + ID1, env);
check(st === 404, 'a song has none: 404');
[st] = await get('/episode?id=nope', env);
check(st === 400, 'not an ID: 400');

console.log('### A podcast');
[st, r] = await get('/spotify/list?type=show&id=' + SHOW, env);
check(st === 200 && r.type === 'show' && r.name === 'The Long Talk' && r.total === 508 && r.tracks.map(t => t.id).join() === [EP.long, EP.acq, EP.none].join() && r.tracks.every(t => t.kind === 'episode' && t.artist === 'The Long Talk'),
  `its ${r.tracks.length} newest of ${r.total} episodes, newest first`);
check(JSON.parse(one(env, 'SELECT chapters FROM episodes WHERE id = ?', EP.acq).chapters).length === 4, 'with their chapters kept from the same page');
[st, r] = await get('/spotify/list?type=show&id=' + LONE, env);
check(st === 200 && r.tracks.length === 1 && r.tracks[0].id === EP.hosted && r.name === 'Life at Work' && r.total === null, 'a page that doesn’t list them: the newest one, from the embed page');
[st, r] = await get('/spotify/list?type=show&id=' + GONE, env);
check(st === 404, 'no such podcast: 404');
const MIXED = 'M'.repeat(22);
PAGES[MIXED] = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { type: 'playlist', name: 'Mixed', trackList: [
  { uri: 'spotify:track:' + ID1, title: 'Blinding Lights', subtitle: 'The Weeknd', duration: 200000 }, { uri: 'spotify:episode:' + EP.none, title: 'News of the Day', subtitle: 'The Long Talk', duration: 1512000 }] } } } } } })}</script></html>`;
[st, r] = await get('/spotify/list?type=playlist&id=' + MIXED, env);
check(r.tracks.length === 2 && r.tracks[1].kind === 'episode', 'a playlist’s episodes come with its songs');

console.log('### Search');
[st, r] = await get('/search?q=long%20talk', env);
check(r.songs.length === 1 && r.podcasts.map(p => p.kind).join() === 'show,episode' && r.podcasts[0].id === SHOW && calls.search.join() === 'track,show,episode', 'podcasts and episodes beside the songs, from one request');
[st, r] = await get('/search?q=long%20talk', env);
check(r.podcasts.length === 2 && calls.search.length === 1, 'kept with the songs');
[st, r] = await get('/search?q=blinding', env);
check(r.songs.length === 1 && !('podcasts' in r), 'none found: the answer is as it was');
search.refuse = true;
calls.search.length = 0;
[st, r] = await get('/search?q=something', env);
check(st === 200 && r.songs.length === 1 && calls.search.join() === 'track,show,episode,track', 'Spotify refusing to look for podcasts: the songs still come');
[st, r] = await get('/search?q=another', env);
check(r.songs.length === 1 && calls.search.at(-1) === 'track' && calls.search.length === 3, 'and it isn’t asked for them again for a day');

console.log('### Codes work, rooms and best parts are for songs');
[st, r] = await post('/claim', { type: 'track', id: EP.long, em: { code: '🎧🧠', why: '' } }, env);

check(st === 200 && r.em && r.em.saved, 'an episode can have a code like a song' + (st === 200 ? '' : ': ' + JSON.stringify(r)));
[st, r] = await get('/hook?id=' + EP.long, env);
check(st === 404 && r.episode, 'no best part is guessed for an episode');
[st, r] = await post('/live/open', { title: 'Room' }, env);
const { code, key } = r;
[st, r] = await post('/live/send', { code, me: 'guest-guest-guest-1', track: EP.long, start: 0, end: 30 }, env);
check(st === 400 && /not podcasts/.test(r.error), `a guest sending one: “${r.error}”`);
[st, r] = await post('/live/host', { code, key, do: 'add', track: EP.none, start: 0, end: 30 }, env);
check(st === 400 && /not podcasts/.test(r.error), 'the host too');

console.log('### Page previews');
const page = async path => (await worker.fetch(new Request('https://spotiky.com' + path, { headers: { 'User-Agent': 'Discordbot/2.0' } }), env, { waitUntil() {}, passThroughOnException() {} })).text();
const meta = (h, k) => (h.match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`)) || [])[1];
let h = await page(`/episode/${EP.long}$1:01:09`);
check(meta(h, 'og:title') === '#507 – A Long Talk' && /^Starts at 1:01:09/.test(meta(h, 'og:description')) && meta(h, 'og:type') === 'website', `/episode/ID$1:01:09: ${meta(h, 'og:title')}, ${meta(h, 'og:description')}`);
h = await page('/show/' + SHOW);
check(meta(h, 'og:title') === 'The Long Talk' && /newest episodes/.test(meta(h, 'og:description')), `/show/ID: ${meta(h, 'og:title')}`);
const moved = await worker.fetch(new Request(`https://open.spotiky.com/episode/${EP.long}?si=x&t=600`), env, { waitUntil() {}, passThroughOnException() {} });
check(moved.status === 301 && moved.headers.get('Location') === `https://spotiky.com/episode/${EP.long}?si=x&t=600`, 'open.spotify.com’s address with f→k works for episodes');

console.log('### The first requests after this is deployed, on the database as it was');
const before = async () => { const e = await newEnv({ PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', SPOTIFY_SEARCH_ID: 'c'.repeat(32), SPOTIFY_SEARCH_SECRET: 's' });
  e.DB.sql.exec('ALTER TABLE songs DROP COLUMN kind; DROP TABLE episodes;'); return e; };
for (const [what, path, ok] of [['an episode', '/?id=' + EP.long, d => d.kind === 'episode'], ['its chapters', '/episode?id=' + EP.long, d => d.chapters.length === 5], ['a podcast', '/spotify/list?type=show&id=' + SHOW, d => d.tracks.length === 3],
  ['a list’s songs', `/songs?ids=${ID1}`, d => !!d.songs], ['a search', '/search?q=blinding', d => d.songs.length === 1], ['a song', '/?id=' + ID1, d => d.name === 'Blinding Lights']]) {
  const old = await before();
  [st, r] = await get(path, old);
  check(st === 200 && ok(r), what);
}
T.done();
