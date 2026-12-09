// Genre charts: GET /genre?genre=…&country=… (Apple's daily iTunes charts) and GET /tag?tag=…
// (Last.fm tags), the song matcher behind both (saved matches, ListenBrainz, Spotify search), and
// link previews for spotiky.com/charts/genre/… and /charts/tag/…. Stand-ins for every service.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { newEnv, get, one, all, T, worker, SONGS, post } from './fakes.mjs';
const check = T.check.bind(T);

const idFor = key => ('G' + createHash('sha1').update(key).digest('hex')).slice(0, 22);   // a made-up Spotify ID, one per song
const KEY = 'lf_test_key', CLIENT = 'c'.repeat(32), SECRET = 's3cret';

// ---- Apple: itunes.apple.com/<country>/rss/topsongs/limit=100/genre=<id>/json ----
const song = (title, artist) => ({ title, artist });
const CHARTS = {
  'us:51': [song('Love is Blind (feat. Jung Kook)', 'CODE KUNST'), song('Golden', 'HUNTR/X, EJAE & REI AMI'), song('Brand New Song', 'New Artist'),
    song('Not Anywhere', 'Nobody'), song('APT.', 'ROSÉ & Bruno Mars')],
  'jp:27': [song('エバーグリーン', 'Official髭男dism'), song('夜明けの歌声', '新しい歌手'), song('星が瞬くこんな夜に', 'supercell')],
  'us:14': [song('Only One', 'Solo Artist')],   // Apple sends a single song as an object
};
const LB_KNOWS = new Set(['Golden', 'APT.', '星が瞬くこんな夜に']);                        // songs ListenBrainz can match
const SPOTIFY_HAS = {                                                                   // what Spotify search finds
  'Love is Blind': [{ name: 'Love is Blind (feat. Jung Kook)', artists: ['CODE KUNST', 'Jung Kook'] }],
  'Brand New Song': [{ name: 'Brand New Song - Remix', artists: ['Someone Else'] }, { name: 'Brand New Song', artists: ['New Artist'] }],
  'エバーグリーン': [{ name: 'エバーグリーン', artists: ['OFFICIAL HIGE DANDISM'] }],       // the artist is spelled another way
  '夜明けの歌声': [{ name: '夜明けの歌声', artists: ['Yoake Singer'] }],
  'Only One': [{ name: 'Only One', artists: ['Solo Artist'] }],
};
const calls = { apple: [], lb: 0, lastfm: [], token: 0, search: [] };
const svc = { appleDown: false, lbDown: false, searchStatus: 200, tokenStatus: 200 };
const before = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  const apple = url.match(/^https:\/\/itunes\.apple\.com\/([a-z]{2})\/rss\/topsongs\/limit=100\/genre=(\d+)\/json$/);
  if (apple) {
    calls.apple.push(`${apple[1]}:${apple[2]}`);
    if (svc.appleDown) return new Response('down', { status: 503 });
    if (apple[1] === 'kr') return new Response('<html>no store</html>', { status: 400 });
    const list = CHARTS[`${apple[1]}:${apple[2]}`] || [];
    const entry = list.map(s => ({ 'im:name': { label: s.title }, 'im:artist': { label: s.artist }, id: { label: 'https://music.apple.com/x' } }));
    return new Response(JSON.stringify({ feed: { title: { label: 'iTunes Store: Top Songs' }, ...(entry.length ? { entry: entry.length === 1 ? entry[0] : entry } : {}) } }));
  }
  if (url.startsWith('https://labs.api.listenbrainz.org/spotify-id-from-metadata/json')) {
    calls.lb++;
    if (svc.lbDown) return new Response('down', { status: 502 });
    const rows = JSON.parse(init.body);
    return new Response(JSON.stringify(rows.map(r => ({ ...r, spotify_track_ids: LB_KNOWS.has(r.track_name) || /^Tag Song/.test(r.track_name) ? [idFor(r.track_name)] : [] }))));
  }
  if (url.startsWith('https://ws.audioscrobbler.com/2.0/')) {
    const u = new URL(url);
    calls.lastfm.push(u.searchParams.get('tag'));
    if (u.searchParams.get('api_key') !== KEY) return new Response(JSON.stringify({ error: 10, message: 'Invalid API key' }), { status: 403 });
    const tag = u.searchParams.get('tag');
    if (tag !== 'nightcore') return new Response(JSON.stringify({ error: 6, message: 'Tag not found' }));
    return new Response(JSON.stringify({ tracks: { track: Array.from({ length: 50 }, (_, i) => ({ name: `Tag Song ${i + 1}`, artist: { name: `Uploader ${i % 7}` }, '@attr': { rank: String(i + 1) } })), '@attr': { tag: 'Nightcore' } } }));
  }
  if (url === 'https://accounts.spotify.com/api/token') {
    calls.token++;
    const ok = init.headers.Authorization === 'Basic ' + btoa(`${CLIENT}:${SECRET}`) && init.body === 'grant_type=client_credentials';
    if (svc.tokenStatus !== 200 || !ok) return new Response('{"error":"invalid_client"}', { status: svc.tokenStatus !== 200 ? svc.tokenStatus : 400 });
    return new Response(JSON.stringify({ access_token: 'tok', token_type: 'Bearer', expires_in: 3600 }));
  }
  if (url.startsWith('https://api.spotify.com/v1/search?')) {
    const u = new URL(url);
    calls.search.push({ q: u.searchParams.get('q'), market: u.searchParams.get('market'), lang: (init.headers || {})['Accept-Language'] || null });
    if (svc.searchStatus !== 200) return new Response('{}', { status: svc.searchStatus });
    const q = u.searchParams.get('q');
    const title = (q.match(/^track:(.+?)(?: artist:.*)?$/) || [, null])[1];
    const artist = (q.match(/ artist:(.+)$/) || [, null])[1];
    let hits = [];
    for (const [t, list] of Object.entries(SPOTIFY_HAS)) {
      if (title ? title === t : q.startsWith(t + ' ')) {
        // the artist field only matches Spotify's own spelling of the artist
        hits = list.filter(h => !artist || h.artists.some(a => a.toLowerCase() === artist.toLowerCase() || /New Artist|Solo Artist|CODE KUNST/.test(artist)));
      }
    }
    if (q === 'track:Bohemian Rhapsody artist:Queen') hits = [{ name: 'Bohemian Rhapsody', artists: ['Queen'] }];
    return new Response(JSON.stringify({ tracks: { items: hits.map(h => ({ id: idFor(`${h.name}|${h.artists[0]}`), name: h.name, artists: h.artists.map(name => ({ name })) })) } }));
  }
  return before(input, init);
};
const ids = r => r.items.map(i => `#${i.rank}`).join(' ');

console.log('### Status');
let env = await newEnv({});
let [st, r] = await get('/genre/status', env);
check(st === 200 && r.genres.length >= 45 && r.genres.some(g => g.slug === 'k-pop' && g.name === 'K-Pop') && r.tags === false && r.search === 'off',
  `${r.genres.length} Apple genres; any-genre charts off; search off`);

console.log('### An iTunes chart without Spotify search');
let hd;
[st, r, hd] = await get('/genre?genre=k-pop&country=us', env);
check(st === 200 && r.from === 'itunes' && r.genre === 'k-pop' && r.country === 'us' && r.name === 'K-Pop' && r.total === 5, `K-Pop in the US: ${r.items.length} of ${r.total} songs`);
check(calls.apple.join() === 'us:51' && calls.lb === 1, "asks Apple for genre 51 in the US store, and ListenBrainz once for them all");
check(ids(r) === '#2 #5' && r.items[0].id === idFor('Golden') && r.items[0].title === 'Golden', `the songs ListenBrainz knows, ranks kept: ${ids(r)}`);
check(r.missing.map(m => m.rank).join() === '1,3,4' && r.missing[0].title === 'Love is Blind (feat. Jung Kook)', 'the rest listed as not found, by rank');
check(/max-age=900/.test(hd.get('Cache-Control') || ''), 'browsers keep it 15 minutes');
check(all(env, 'SELECT * FROM song_matches').length === 5 && one(env, "SELECT * FROM song_matches WHERE key = 'huntrx|golden'").via === 'listenbrainz',
  'every song’s match (or miss) is saved, by lead artist and plain title');
[st, r] = await get('/genre?genre=k-pop&country=us', env);
check(calls.apple.length === 1 && calls.lb === 1 && ids(r) === '#2 #5', 'asked again: from the database');

console.log('### Bad requests');
for (const [q, why] of [['genre=polka&country=us', 'a genre Spotiky has no chart for'], ['genre=k-pop&country=usa', 'a country that isn’t a code'], ['genre=k-pop', 'no country']]) {
  [st] = await get('/genre?' + q, env);
  check(st === 400, `${why}: 400`);
}
[st, r] = await get('/genre?genre=k-pop&country=kr', env);
check(st === 404 && r.none && /no iTunes Store/.test(r.error), `a country without an iTunes Store: 404 "${r.error}"`);
[st, r] = await get('/genre?genre=anime&country=us', env);
check(st === 404 && r.none && /no Anime chart/.test(r.error), `an empty chart: 404 "${r.error}"`);
[st, r] = await get('/genre?genre=pop&country=us', env);
check(st === 200 && r.total === 1 && r.missing.length === 1, 'a chart of one song (Apple sends it as an object, not a list)');

console.log('### Spotify search for what ListenBrainz misses');
env = await newEnv({ SPOTIFY_SEARCH_ID: CLIENT, SPOTIFY_SEARCH_SECRET: SECRET, LASTFM_KEY: KEY });
calls.lb = 0; calls.search.length = 0; calls.token = 0;
[st, r] = await get('/genre?genre=k-pop&country=us', env);
check(st === 200 && ids(r) === '#1 #2 #3 #5' && r.missing.map(m => m.rank).join() === '4', `with search: ${ids(r)}; still not found: #4`);
check(r.items[0].id === idFor('Love is Blind (feat. Jung Kook)|CODE KUNST'), 'a “(feat. …)” title is searched without it, and still matches');
check(r.items.find(i => i.rank === 3).id === idFor('Brand New Song|New Artist'), 'a remix by someone else is passed over for the song itself');
check(calls.token === 1 && calls.search.every(s => s.market === 'US' && s.lang === null), 'one Spotify sign-in; searches in the US market, English names');
check(calls.search.filter(s => /Brand New Song/.test(s.q)).length === 1 && calls.search.filter(s => /Not Anywhere/.test(s.q)).length === 2,
  'a search with fields first, and a plain one only when that finds nothing');
check(one(env, "SELECT via FROM song_matches WHERE key = 'codekunst|loveisblind'").via === 'spotify', 'search matches are saved too');
const searchesBefore = calls.search.length;
[st, r] = await get('/genre?genre=pop&country=us', env);
[st, r] = await get('/genre/status', env);
check(r.search === 'ok' && r.tags === true, `status: search "${r.search}", any-genre charts on`);

console.log('### Japanese names');
calls.search.length = 0;
[st, r] = await get('/genre?genre=j-pop&country=jp', env);
check(ids(r) === '#1 #2 #3', `J-Pop in Japan: ${ids(r)}`);
check(calls.search.every(s => s.lang === 'ja' && s.market === 'JP'), 'searches ask Spotify for Japanese names');
check(calls.search.some(s => s.q === 'track:エバーグリーン') && r.items[0].id === idFor('エバーグリーン|OFFICIAL HIGE DANDISM'),
  'an artist Spotify spells another way: found by its exact, long-enough title');
check(!calls.search.some(s => /星が瞬く/.test(s.q)), 'songs ListenBrainz knew aren’t searched');

console.log('### A short title alone is never trusted');
CHARTS['jp:29'] = [song('夜', '知らない人')];
SPOTIFY_HAS['夜'] = [{ name: '夜', artists: ['Somebody'] }];
[st, r] = await get('/genre?genre=anime&country=jp', env);
check(r.missing.length === 1 && !r.items.length, 'a one-letter title by an artist Spotify doesn’t know: left out rather than guessed');

console.log('### The 50-fetch limit');
CHARTS['us:18'] = Array.from({ length: 30 }, (_, i) => song(`Unknown ${i + 1}`, `Artist ${i + 1}`));
calls.search.length = 0;
[st, r] = await get('/genre?genre=hip-hop&country=us', env);
check(calls.search.length === 40 && r.missing.length === 30, `searches stop at 40 a chart (${calls.search.length})`);
const tried = all(env, "SELECT * FROM song_matches WHERE key LIKE 'artist%' AND via = 'spotify'").length;
check(tried === 20, `the 20 songs searched are saved as misses (${tried}); the other 10 wait`);
check(JSON.parse(one(env, "SELECT extra FROM genre_charts WHERE key = 'itunes:hip-hop:us'").extra).pending === true, 'the chart is marked as waiting on searches');
env.DB.sql.prepare("UPDATE genre_charts SET built = built - 11 * 60000 WHERE key = 'itunes:hip-hop:us'").run();
calls.search.length = 0;
[st, r] = await get('/genre?genre=hip-hop&country=us', env);
check(calls.search.length === 20 && !calls.search.some(s => /Unknown (1|2|3|4|5|6|7|8|9|10|11|12|13|14|15|16|17|18|19|20) /.test(s.q + ' ')),
  `ten minutes later, only the 10 left are searched (${calls.search.length} searches)`);
check(JSON.parse(one(env, "SELECT extra FROM genre_charts WHERE key = 'itunes:hip-hop:us'").extra).pending === false, 'and then it waits the usual 3 hours');

console.log('### When Spotify says no');
env.DB.sql.prepare('DELETE FROM genre_charts').run();
env.DB.sql.prepare("DELETE FROM song_matches WHERE via = 'spotify'").run();
svc.searchStatus = 429;
calls.search.length = 0;
[st, r] = await get('/genre?genre=k-pop&country=us', env);
check(st === 200 && ids(r) === '#2 #5' && calls.search.length <= 4, `Spotify busy: the chart still comes, with what ListenBrainz found (${calls.search.length} searches tried)`);
check(JSON.parse(one(env, "SELECT extra FROM genre_charts WHERE key = 'itunes:k-pop:us'").extra).pending === true, 'and is made again soon');
svc.searchStatus = 403;
env.DB.sql.prepare('DELETE FROM genre_charts').run();
[st, r] = await get('/genre?genre=k-pop&country=us', env);
[, r] = await get('/genre/status', env);
check(r.search === 'refused 403', `Spotify refusing search shows in the status: "${r.search}"`);
svc.searchStatus = 200;

let env2 = await newEnv({ SPOTIFY_SEARCH_ID: CLIENT, SPOTIFY_SEARCH_SECRET: 'wrong' });
[, r] = await get('/genre/status', env2);
check(r.search === 'bad secret', `a wrong secret shows in the status: "${r.search}"`);
[st, r] = await get('/genre?genre=k-pop&country=us', env2);
check(st === 200 && ids(r) === '#2 #5', 'and charts still come, with what ListenBrainz found');

console.log('### When the sources are down');
env.DB.sql.prepare("UPDATE genre_charts SET built = built - 4 * 3600000").run();
const keptBefore = one(env, "SELECT items FROM genre_charts WHERE key = 'itunes:k-pop:us'").items;
svc.appleDown = true;
[st, r] = await get('/genre?genre=k-pop&country=us', env);
check(st === 200 && JSON.stringify(r.items) === keptBefore, 'Apple down: the last chart rather than nothing');
[st, r] = await get('/genre?genre=dance&country=us', env);
check(st === 503 && !/iTunes said/.test(r.error), `Apple down and nothing kept: 503 "${r.error}"`);
svc.appleDown = false;
svc.lbDown = true;
CHARTS['us:17'] = [song('Golden', 'HUNTR/X, EJAE & REI AMI')];
[st, r] = await get('/genre?genre=dance&country=us', env);
check(st === 200 && ids(r) === '#1', 'ListenBrainz down: saved matches still count');
svc.lbDown = false;

console.log('### Any genre or scene, from Last.fm');
[st, r] = await get('/tag?tag=%20Nightcore%20', env);
check(st === 200 && r.from === 'lastfm' && r.tag === 'nightcore' && r.name === 'Nightcore' && r.items.length === 50 && r.items[0].rank === 1, `"Nightcore": ${r.items.length} songs named "${r.name}"`);
check(calls.lastfm.join() === 'nightcore', 'asks Last.fm once');
[st, r] = await get('/tag?tag=nightcore', env);
check(calls.lastfm.length === 1, 'kept a week');
[st, r] = await get('/tag?tag=no-such-tag', env);
check(st === 404 && r.none, `a tag Last.fm doesn't know: 404 "${r.error}"`);
for (const bad of ['', '<b>x</b>', 'a'.repeat(41)]) {
  [st] = await get('/tag?tag=' + encodeURIComponent(bad), env);
  check(st === 400, `"${bad.slice(0, 12)}" isn't a tag: 400`);
}
env2 = await newEnv({});
[st, r] = await get('/tag?tag=nightcore', env2);
check(st === 503 && r.off, 'without a Last.fm key: off');

console.log('### Too many new charts');
let last;
for (let i = 0; i < 32; i++) [last] = await get(`/tag?tag=made-up-${i}`, env, { ip: '5.5.5.5' });
check(last === 429, `new charts are limited per visitor (the 32nd: ${last})`);
[st] = await get('/genre?genre=k-pop&country=us', env, { ip: '5.5.5.5' });
check(st === 200, 'charts already made still open');

console.log('### Link previews');
const PAGE = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const sitesFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://spotiky.com/')) return new Response(PAGE, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return sitesFetch(input, init);
};
SONGS[idFor('Golden')] = ['Golden', 'HUNTR/X'];
async function page(path) {
  const res = await worker.fetch(new Request('https://spotiky.com' + path, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)' } }), env, { waitUntil() {}, passThroughOnException() {} });
  const html = await res.text();
  const meta = k => ((html.split(/<\/head>/i)[0].match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`)) || [])[1] || '').replace(/&amp;/g, '&');
  return { status: res.status, meta };
}
let p = await page('/charts/genre/k-pop/us');
check(p.status === 200 && p.meta('og:title') === 'Top K-Pop songs in United States, the best parts' && /^\d+ songs from today’s iTunes chart/.test(p.meta('og:description')),
  `a built iTunes chart: "${p.meta('og:title')}" / "${p.meta('og:description')}"`);
p = await page('/charts/genre/house/gb');
check(p.meta('og:title') === 'Top House songs in United Kingdom, the best parts', 'not built yet: a card all the same');
p = await page('/charts/tag/nightcore');
check(p.meta('og:title') === 'Top Nightcore songs, the best parts', `a Last.fm chart: "${p.meta('og:title')}"`);
p = await page('/charts/genre/city%20pop');
check(p.meta('og:title') === 'Top city pop songs, the best parts', '/charts/genre/<not an Apple genre> is a tag');

console.log('### A database from before genre charts');
env.DB.sql.exec('DROP TABLE genre_charts');
console.log('### When Apple doesn’t answer the Worker');
svc.appleDown = true;
const envB = await newEnv({});
[st, r] = await get('/genre?genre=k-pop&country=us', envB);
check(st === 503 && r.ask === 'apple' && r.feed === 'https://itunes.apple.com/us/rss/topsongs/limit=100/genre=51/json' && /Couldn't make this chart/.test(r.error),
  `no chart, and where the visitor's browser can read it: ${r.feed}`);
[st, r] = await post('/genre', { genre: 'k-pop', country: 'us', songs: CHARTS['us:51'] }, envB);
check(st === 200 && r.from === 'itunes' && r.by === 'browser' && r.genre === 'k-pop' && r.country === 'us' && r.name === 'K-Pop' && r.total === 5 && r.built > 0, `the songs the browser read there, sent back: the same chart, ${r.items.length} of ${r.total}`);
check(ids(r) === '#2 #5' && r.items[0].id === idFor('Golden') && r.missing.map(m => m.rank).join() === '1,3,4', `matched the same way, ranks kept: ${ids(r)}`);
check(!one(envB, "SELECT 1 AS yes FROM genre_charts WHERE key = 'itunes:k-pop:us'"), 'what a browser sent isn’t kept as the chart for others');
check((await post('/genre', { genre: 'no-such-genre', country: 'us', songs: CHARTS['us:51'] }, envB))[0] === 400 && (await post('/genre', { genre: 'k-pop', country: 'usa', songs: CHARTS['us:51'] }, envB))[0] === 400,
  'only for Apple’s genres and real country codes');
[st, r] = await post('/genre', { genre: 'k-pop', country: 'us', songs: [{ title: '', artist: 'Nobody' }, 'junk', null, { title: 'No artist' }] }, envB);
check(st === 404 && r.none === true, `nothing usable sent: "${r.error}"`);
[st, r] = await post('/genre', { genre: 'k-pop', country: 'us', songs: Array.from({ length: 150 }, (_, i) => ({ title: `Tag Song ${i + 1}`, artist: 'Uploader', extra: 'x'.repeat(500) })) }, envB);
check(st === 200 && r.total === 100 && r.items.length === 100 && r.items[99].rank === 100, 'a hundred songs at most');
svc.appleDown = false;

env.DB.sql.exec('DROP TABLE song_matches');
[st, r] = await get('/genre?genre=k-pop&country=us', env);
check(st === 200 && r.items.length >= 2 && one(env, "SELECT * FROM genre_charts WHERE key = 'itunes:k-pop:us'"), 'the tables are made, and the chart with them');

T.done();
