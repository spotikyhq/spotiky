// Genre charts: GET /genre?tag=… turns Last.fm's top tracks for a tag into Spotify songs with
// ListenBrainz's matcher (stand-ins for both here), keeps the chart a week, and gives
// spotiky.com/charts/genre/<tag> its own link preview.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { newEnv, get, one, T, worker, SONGS } from './fakes.mjs';
const check = T.check.bind(T);

// ---- Last.fm: tag.getTopTracks ----
const TAGS = {
  nightcore: { name: 'Nightcore', tracks: Array.from({ length: 50 }, (_, i) => ({ title: `Night Song ${i + 1}`, artist: `Uploader ${i % 7}` })) },
  'city pop': { name: 'city pop', tracks: [{ title: 'Plastic Love', artist: 'Mariya Takeuchi' }, { title: 'Stay With Me', artist: 'Miki Matsubara' }, { title: 'Unmatched Song', artist: 'Nobody' }, { title: 'Stay With Me', artist: 'Miki Matsubara' }] },
};
const idFor = (artist, title) => ('G' + createHash('sha1').update(`${artist}|${title}`).digest('hex')).slice(0, 22);   // a made-up Spotify ID, one per song
const calls = { lastfm: [], post: 0, get: 0 };
let lastfmDown = false, postWorks = true;
const before = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://ws.audioscrobbler.com/2.0/')) {
    calls.lastfm.push(url);
    if (lastfmDown) return new Response('<html>Bad gateway</html>', { status: 502 });
    const u = new URL(url);
    const t = TAGS[u.searchParams.get('tag')];
    if (u.searchParams.get('api_key') !== 'lf_test_key') return new Response(JSON.stringify({ error: 10, message: 'Invalid API key' }), { status: 403 });
    if (!t) return new Response(JSON.stringify({ error: 6, message: 'Tag not found' }), { status: 200 });
    return new Response(JSON.stringify({ tracks: { track: t.tracks.map((x, i) => ({ name: x.title, duration: '0', mbid: '', url: '', artist: { name: x.artist, mbid: '', url: '' }, '@attr': { rank: String(i + 1) } })), '@attr': { tag: t.name, page: '1', perPage: '50' } } }));
  }
  if (url.startsWith('https://labs.api.listenbrainz.org/spotify-id-from-metadata/json')) {
    const match = r => ({ recording_mbid: null, ...r, spotify_track_ids: /Unmatched/.test(r.track_name) ? [] : [idFor(r.artist_name, r.track_name)] });
    if ((init.method || 'GET') === 'POST') {
      calls.post++;
      if (!postWorks) return new Response('Method Not Allowed', { status: 405 });
      const rows = JSON.parse(init.body);
      return new Response(JSON.stringify(rows.map(match).reverse()));   // order isn't relied on
    }
    calls.get++;
    const q = Object.fromEntries(new URL(url).searchParams);
    if (!q.release_name) return new Response('missing release_name', { status: 400 });
    return new Response(JSON.stringify([match(q)]));
  }
  return before(input, init);
};

const off = await newEnv({});
let [st, r] = await get('/genre/status', off);
check(st === 200 && r.on === false, 'no Last.fm key: genre charts say they are off');
[st, r] = await get('/genre?tag=pop', off);
check(st === 503 && r.off === true, `and a chart asks for one: 503 "${r.error}"`);

const env = await newEnv({ LASTFM_KEY: 'lf_test_key' });
[st, r] = await get('/genre/status', env);
check(r.on === true, 'with a key: on');

console.log('### Building a chart');
let hd;
[st, r, hd] = await get('/genre?tag=%20Nightcore%20', env);
check(st === 200 && r.tag === 'nightcore' && r.name === 'Nightcore' && r.from === 'lastfm', `"Nightcore" (any case, spaces trimmed): ${r.items.length} songs named "${r.name}"`);
check(calls.lastfm.length === 1 && /method=tag\.gettoptracks&tag=nightcore&limit=50&api_key=lf_test_key&format=json/.test(calls.lastfm[0]), 'asks Last.fm for its top 50 for the tag');
check(calls.post === 1 && calls.get === 0, 'matches them all to Spotify in one request');
check(r.items.length === 50 && r.items[0].rank === 1 && r.items[0].id === idFor('Uploader 0', 'Night Song 1') && r.items[0].title === 'Night Song 1' && r.items[0].artist === 'Uploader 0',
  'each song: its Last.fm rank, Spotify ID, title and artist, in Last.fm’s order');
check(/max-age=3600/.test(hd.get('Cache-Control') || ''), 'browsers keep it an hour');
const kept = one(env, 'SELECT * FROM genre_charts WHERE tag = ?', 'nightcore');
check(kept && JSON.parse(kept.items).length === 50, 'kept in the database');
[st, r] = await get('/genre?tag=nightcore', env);
check(calls.lastfm.length === 1 && calls.post === 1 && r.items.length === 50, 'asked again within the week: from the database');

console.log('### Songs that are not on Spotify, and repeats');
[st, r] = await get('/genre?tag=city+pop', env);
check(st === 200 && r.items.map(i => i.rank).join() === '1,2' && r.items.map(i => i.title).join() === 'Plastic Love,Stay With Me', `left out, ranks kept: ${r.items.map(i => '#' + i.rank + ' ' + i.title).join(', ')}`);

console.log('### Matching one at a time');
postWorks = false;
TAGS.phonk = { name: 'phonk', tracks: Array.from({ length: 50 }, (_, i) => ({ title: `Drift ${i + 1}`, artist: 'Cowbell' })) };
[st, r] = await get('/genre?tag=phonk', env);
check(st === 200 && calls.get === 40 && r.items.length === 40 && r.items[39].rank === 40, `when the matcher won't take a list: one at a time, the first 40 (${calls.get} requests)`);
postWorks = true;

console.log('### A week later');
env.DB.sql.prepare('UPDATE genre_charts SET built = ? WHERE tag = ?').run(Date.now() - 8 * 86400000, 'nightcore');
TAGS.nightcore.tracks = [{ title: 'A New Number One', artist: 'Uploader 9' }, ...TAGS.nightcore.tracks.slice(0, 49)];
[st, r] = await get('/genre?tag=nightcore', env);
check(r.items[0].title === 'A New Number One' && calls.lastfm.filter(u => /tag=nightcore/.test(u)).length === 2, 'built again with the new number one');
env.DB.sql.prepare('UPDATE genre_charts SET built = ? WHERE tag = ?').run(Date.now() - 8 * 86400000, 'nightcore');
lastfmDown = true;
[st, r] = await get('/genre?tag=nightcore', env);
check(st === 200 && r.items[0].title === 'A New Number One', 'Last.fm down: last week’s chart rather than nothing');
[st, r] = await get('/genre?tag=shoegaze', env);
check(st === 503 && !/Last\.fm said/.test(r.error), `Last.fm down and nothing kept: 503 "${r.error}"`);
lastfmDown = false;

console.log('### Bad and unknown genres');
[st, r] = await get('/genre?tag=no-such-genre-here', env);
check(st === 404 && r.none === true && !one(env, 'SELECT * FROM genre_charts WHERE tag = ?', 'no-such-genre-here'), `a tag Last.fm doesn't know: 404 "${r.error}", nothing kept`);
for (const bad of ['', '<b>x</b>', 'a'.repeat(41), '-pop']) {
  [st] = await get('/genre?tag=' + encodeURIComponent(bad), env);
  check(st === 400, `"${bad.slice(0, 12)}" isn't a genre: 400`);
}
[st, r] = await get('/genre?tag=' + encodeURIComponent('ボカロ'), env);
check(st === 404 && r.none, 'a tag in another script is looked up too');

console.log('### Too many new charts');
let last;
for (let i = 0; i < 22; i++) [last] = await get(`/genre?tag=made-up-${i}`, env, { ip: '5.5.5.5' });
check(last === 429, `new charts are limited per visitor (the 22nd: ${last})`);
[st] = await get('/genre?tag=nightcore', env, { ip: '5.5.5.5' });
check(st === 200, 'charts already made still open');

console.log('### Link previews');
const PAGE = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const sitesFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://spotiky.com/')) return new Response(PAGE, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return sitesFetch(input, init);
};
SONGS[idFor('Uploader 9', 'A New Number One')] = ['A New Number One', 'Uploader 9'];
async function page(path) {
  const res = await worker.fetch(new Request('https://spotiky.com' + path, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)' } }), env, { waitUntil() {}, passThroughOnException() {} });
  const html = await res.text();
  const meta = k => ((html.split(/<\/head>/i)[0].match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`)) || [])[1] || '').replace(/&amp;/g, '&');
  return { status: res.status, meta };
}
let p = await page('/charts/genre/nightcore');
check(p.status === 200 && p.meta('og:title') === 'Top Nightcore songs, the best parts' && /^50 songs Last\.fm listeners tag Nightcore/.test(p.meta('og:description')), `a built chart: "${p.meta('og:title')}"`);
p = await page('/charts/genre/city%20pop');
check(p.meta('og:title') === 'Top city pop songs, the best parts', 'a space in the address');
p = await page('/charts/genre/hyperpop');
check(p.status === 200 && p.meta('og:title') === 'Top hyperpop songs, the best parts', 'not built yet: a card all the same');

console.log('### A database from before genre charts');
env.DB.sql.exec('DROP TABLE genre_charts');
[st, r] = await get('/genre?tag=city+pop', env);
check(st === 200 && r.items.length === 2 && one(env, 'SELECT * FROM genre_charts WHERE tag = ?', 'city pop'), 'the table is made, and the chart with it');

T.done();
