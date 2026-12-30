// Search by name: GET /search?q=… gives up to 8 songs. Spotify's search when the search app is set
// up and answering; otherwise Apple's, matched to Spotify IDs the way the genre charts' songs are.
// Answers are kept (a day, or an hour by way of Apple). Stand-ins for every service.
import { newEnv, get, post, one, T, worker } from './fakes.mjs';
const check = T.check.bind(T);

const CLIENT = 'c'.repeat(32), SECRET = 's3cret';
const tid = n => ('SRCH' + String(n).padStart(3, '0')).padEnd(22, 'z');
const cover = (n, size) => `https://i.scdn.co/image/${size}${n}`;
const track = (n, name, artists, ms) => ({ id: tid(n), name, artists: artists.map(a => ({ name: a })), duration_ms: ms,
  album: { images: [{ url: cover(n, 'big'), width: 640, height: 640 }, { url: cover(n, 'mid'), width: 300, height: 300 }, { url: cover(n, 'small'), width: 64, height: 64 }] } });
const CATALOG = [track(1, 'Blinding Lights', ['The Weeknd'], 200040), track(2, 'Blinding Lights - Remix', ['The Weeknd', 'ROSALÍA'], 201400),
  track(3, '夜に駆ける', ['YOASOBI'], 261000), track(4, 'Dreams', ['Fleetwood Mac'], 257800)];
const ARTISTS = [{ id: tid(90), name: 'The Weeknd', images: [{ url: cover(90, 'mid'), width: 320, height: 320 }, { url: cover(90, 'small'), width: 160, height: 160 }, { url: 'https://evil.example/x.png', width: 640 }] },
  { id: tid(91), name: 'The Weeknd Tribute Band', images: [] }, { id: 'nope', name: 'The Weeknd?' }];
const APPLE = {   // what the iTunes Store finds
  'dreams': [['Dreams', 'Fleetwood Mac', 257800], ['Dreams', 'The Cranberries', 272000], ['Dreams (2004 Remaster)', 'Fleetwood Mac', 258000]],
  'blinding lights': [['Blinding Lights', 'The Weeknd', 200040]],
  // the way Apple orders them: a remix and a cover ahead of the song itself
  'lights out': [['Lights Out (Remix)', 'Someone', 180000], ['Lights Out', 'Cover Band', 181000], ['Lights Out', 'Royal Blood', 237000], ['Lights Out (Live)', 'Royal Blood', 250000], ['Lights Out', 'Royal Blood', 237000]],
};
APPLE['lights out cover band'] = APPLE['lights out'];
const LB_KNOWS = { 'Fleetwood Mac|Dreams': tid(4), 'Fleetwood Mac|Dreams (2004 Remaster)': tid(4), 'The Weeknd|Blinding Lights': tid(1),
  'Someone|Lights Out (Remix)': tid(10), 'Cover Band|Lights Out': tid(11), 'Royal Blood|Lights Out': tid(12), 'Royal Blood|Lights Out (Live)': tid(13) };   // what ListenBrainz can match
const calls = { token: 0, search: [], apple: [], lb: 0 };
const svc = { searchStatus: 200, expireOnce: false, hiccup: 0, appleStatus: 200 };
const before = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === 'https://accounts.spotify.com/api/token' && String(init.body || '').includes('client_credentials')) {
    calls.token++;
    const ok = String((init.headers || {}).Authorization || '').startsWith('Basic ') && atob(init.headers.Authorization.slice(6)).startsWith(CLIENT + ':');
    return ok ? Response.json({ access_token: 'token-' + calls.token, expires_in: 3600 }) : new Response('{"error":"invalid_client"}', { status: 400 });
  }
  if (url.startsWith('https://api.spotify.com/v1/search?')) {
    const p = new URL(url).searchParams;
    calls.search.push({ q: p.get('q'), market: p.get('market'), limit: p.get('limit'), token: (init.headers || {}).Authorization });
    if (svc.expireOnce) { svc.expireOnce = false; return new Response('{"error":{"status":401}}', { status: 401 }); }
    if (svc.hiccup) { const status = svc.hiccup; svc.hiccup = 0; return new Response('upstream connect error', { status }); }
    if (svc.searchStatus !== 200) return new Response('{}', { status: svc.searchStatus });
    if (p.get('market') === 'CN') return new Response('{"error":{"status":400,"message":"Invalid market code"}}', { status: 400 });
    const q = p.get('q').toLowerCase();
    if (p.get('type') === 'artist') return Response.json({ artists: { items: ARTISTS.filter(a => a.name.toLowerCase().includes(q)) } });
    const items = CATALOG.filter(t => `${t.name} ${t.artists.map(a => a.name).join(' ')}`.toLowerCase().includes(q));
    return Response.json({ tracks: { items: [...items, { id: 'not an id', name: 'Broken' }].slice(0, Number(p.get('limit'))) } });
  }
  if (url.startsWith('https://itunes.apple.com/search?')) {
    const p = new URL(url).searchParams;
    calls.apple.push(`${p.get('country')}:${p.get('term')}`);
    if (svc.appleStatus !== 200) return new Response('down', { status: svc.appleStatus });
    if (p.get('country') === 'kr') return new Response('{"errorMessage":"Invalid value(s) for key(s): [country]"}', { status: 400 });
    const found = p.get('country') === 'jp' ? [] : APPLE[p.get('term').toLowerCase()] || [];   // nothing in the Japanese store, for the test
    return Response.json({ resultCount: found.length, results: found.map(([trackName, artistName, trackTimeMillis]) => ({ wrapperType: 'track', kind: 'song', trackName, artistName, trackTimeMillis, artworkUrl100: 'https://is1-ssl.mzstatic.com/x.jpg' })) });
  }
  if (url === 'https://labs.api.listenbrainz.org/spotify-id-from-metadata/json') {
    calls.lb++;
    const rows = JSON.parse(init.body);
    return Response.json(rows.map(r => ({ artist_name: r.artist_name, track_name: r.track_name, spotify_track_ids: LB_KNOWS[`${r.artist_name}|${r.track_name}`] ? [LB_KNOWS[`${r.artist_name}|${r.track_name}`]] : [] })));
  }
  return before(input, init);
};
const find = async (env, q, { country, ip = '7.7.7.7' } = {}) => {
  const r = await worker.fetch(new Request('https://w.dev/search' + (q == null ? '' : '?q=' + encodeURIComponent(q)), { headers: { 'CF-Connecting-IP': ip, ...(country ? { 'CF-IPCountry': country } : {}) } }), env);
  return [r.status, await r.json(), r.headers];
};
const names = d => (d.songs || []).map(s => s.title).join(' / ');

console.log('### By way of Spotify');
let env = await newEnv({ SPOTIFY_SEARCH_ID: CLIENT, SPOTIFY_SEARCH_SECRET: SECRET });
let [st, d, h] = await find(env, 'blinding lights');
check(st === 200 && d.via === 'spotify' && names(d) === 'Blinding Lights / Blinding Lights - Remix', `a song by its name: ${names(d)}`);
check(JSON.stringify(d.songs[1]) === JSON.stringify({ id: tid(2), title: 'Blinding Lights - Remix', artist: 'The Weeknd, ROSALÍA', image: cover(2, 'mid'), thumb: cover(2, 'small'), duration: 201, explicit: null, artistId: null }),
  'each with its ID, name, artists, cover (and a small one for the list), length, and whether it’s explicit (Spotify didn’t say)');
check(calls.search.length === 1 && calls.search[0].q === 'blinding lights' && calls.search[0].market === 'US' && calls.search[0].limit === '8', 'one question to Spotify, for 8 songs, in the visitor’s market (US when unknown)');
check(h.get('Cache-Control') === 'public, max-age=300', 'the browser keeps the answer five minutes');
[st, d] = await find(env, '  Blinding   LIGHTS ');
check(st === 200 && names(d) === 'Blinding Lights / Blinding Lights - Remix' && calls.search.length === 1 && !!one(env, "SELECT 1 AS yes FROM searches WHERE q = 'us|blinding lights' AND via = 'spotify'"),
  'asked again (other capitals, extra spaces): answered from what was kept');
let [, known] = await get(`/songs?ids=${tid(1)},${tid(2)}`, env);
check(known.songs[tid(1)] && known.songs[tid(1)].name === 'Blinding Lights' && known.songs[tid(1)].artist === 'The Weeknd' && known.songs[tid(1)].image === cover(1, 'mid') && known.songs[tid(1)].duration === 200 && !known.missing.length,
  'the songs found are known to GET /songs from then on');
[st, d] = await find(env, '夜に駆ける', { country: 'JP' });
check(st === 200 && names(d) === '夜に駆ける' && calls.search.at(-1).market === 'JP' && !!one(env, "SELECT 1 AS yes FROM searches WHERE q = 'jp|夜に駆ける'"), 'in any writing, in the visitor’s own market');
[st, d] = await find(env, 'dreams', { country: 'CN' });
check(st === 200 && names(d) === 'Dreams' && calls.search.slice(-2).map(c => c.market).join() === 'CN,', 'a country Spotify isn’t in: searched again without a market');
[st, d] = await find(env, 'zzzz qqqq');
const asked = calls.search.length;
const [st2, d2] = await find(env, 'zzzz qqqq');
check(st === 200 && d.songs.length === 0 && st2 === 200 && d2.songs.length === 0 && calls.search.length === asked, 'nothing by that name: an empty list, kept too');
check(calls.token === 1, 'one sign-in to Spotify for all of it');
svc.expireOnce = true;
[st, d] = await find(env, 'weeknd');
check(st === 200 && d.via === 'spotify' && d.songs.length === 2 && calls.token === 2 && calls.search.at(-1).token === 'Bearer token-2', 'a token that ran out early: signed in again and answered');
svc.hiccup = 503;
const askedSoFar = calls.search.length;
[st, d] = await find(env, 'rosalía');
check(st === 200 && d.via === 'spotify' && names(d) === 'Blinding Lights - Remix' && calls.search.length === askedSoFar + 2, 'a 503 from Spotify is tried once more, and usually passes');
check((await find(env, null))[0] === 400 && (await find(env, 'a'))[0] === 400 && (await find(env, 'x'.repeat(81)))[0] === 400 && (await find(env, '🎉🎂'))[0] === 200, 'two letters at least, 80 at most');

console.log('### By way of Apple');
const env2 = await newEnv({ SPOTIFY_SEARCH_ID: CLIENT, SPOTIFY_SEARCH_SECRET: SECRET + '-2' });
svc.searchStatus = 429;
[st, d] = await find(env2, 'dreams');
check(st === 200 && d.via === 'apple' && JSON.stringify(d.songs) === JSON.stringify([{ id: tid(4), title: 'Dreams', artist: 'Fleetwood Mac', image: null, thumb: null, duration: 258 }]),
  `Spotify’s search busy: Apple’s songs, those with a Spotify ID, each once: ${JSON.stringify(d.songs.map(s => `${s.title} by ${s.artist}`))}`);
check(calls.apple.at(-1) === 'us:dreams' && calls.lb >= 1 && !one(env2, 'SELECT 1 AS yes FROM songs WHERE id = ?', tid(4)) && one(env2, "SELECT name FROM genre_charts WHERE key = '~search'").name === 'busy',
  'asked of the visitor’s iTunes Store, matched by ListenBrainz; Apple’s spellings aren’t kept as Spotify’s');
svc.searchStatus = 200;
const askedBefore = calls.search.length;
[st, d] = await find(env2, 'blinding lights');
check(st === 200 && d.via === 'apple' && names(d) === 'Blinding Lights' && calls.search.length === askedBefore, 'and Spotify is left alone for a while after it said busy');
const env3 = await newEnv();   // no search app at all
[st, d] = await find(env3, 'dreams', { country: 'KR' });
check(st === 200 && d.via === 'apple' && names(d) === 'Dreams' && calls.apple.slice(-2).join() === 'kr:dreams,us:dreams', 'no search app: Apple’s search; a country with no iTunes Store uses the US one');
[st, d] = await find(env3, 'dreams', { country: 'JP' });
check(st === 200 && names(d) === 'Dreams' && calls.apple.slice(-2).join() === 'jp:dreams,us:dreams', 'and so does a country whose store has nothing by that name');
const by = d => (d.songs || []).map(s => `${s.artist}: ${s.title}`).join(' / ');
[st, d] = await find(env3, 'lights out');
check(by(d) === 'Royal Blood: Lights Out / Cover Band: Lights Out / Royal Blood: Lights Out (Live) / Someone: Lights Out (Remix)', `the song itself ahead of its covers and remixes, whatever Apple's order: ${by(d)}`);
[st, d] = await find(env3, 'lights out cover band');
check(by(d).startsWith('Cover Band: Lights Out / Royal Blood: Lights Out'), `unless the search names the artist: ${by(d)}`);
let apples = calls.apple.length;
await find(env3, 'dreams', { country: 'KR' });
check(calls.apple.length === apples, 'kept');
env3.DB.sql.prepare("UPDATE searches SET at = at - ? WHERE q = 'kr|dreams'").run(61 * 60000);
await find(env3, 'dreams', { country: 'KR' });
check(calls.apple.length === apples + 2, 'for an hour, then asked again (Spotify’s answers keep a day)');
svc.appleStatus = 503;
[st, d] = await find(env3, 'something new');
check(st === 503 && /Paste the song's Spotify link instead/.test(d.error), `nothing answering: "${d.error}"`);
env3.DB.sql.prepare("UPDATE searches SET at = at - ? WHERE q = 'kr|dreams'").run(61 * 60000);
[st, d] = await find(env3, 'dreams', { country: 'KR' });
check(st === 200 && names(d) === 'Dreams', 'but an old answer beats none');
svc.appleStatus = 200;

console.log('### When Apple doesn’t answer the Worker');
svc.appleStatus = 403;
const env5 = await newEnv();
[st, d] = await find(env5, 'lights out', { country: 'CA' });
check(st === 503 && d.ask === 'apple' && d.country === 'ca' && /Paste the song's Spotify link instead/.test(d.error), 'no answer, and word that the visitor’s browser can ask Apple, in their country’s store');
const read = APPLE['lights out'].map(([title, artist, ms]) => ({ title, artist, duration: Math.round(ms / 1000) }));   // what the browser read at Apple
[st, d] = await post('/search', { q: 'lights out', country: 'ca', songs: read }, env5, { ip: '7.7.7.7' });
check(st === 200 && d.via === 'apple' && by(d) === 'Royal Blood: Lights Out / Cover Band: Lights Out / Royal Blood: Lights Out (Live) / Someone: Lights Out (Remix)' && d.songs[0].id === tid(12) && d.songs[0].duration === 237,
  `what the browser read, sent back: put in order and matched here: ${by(d)}`);
check(!one(env5, 'SELECT 1 AS yes FROM searches'), 'and not kept as the answer for others');
check((await post('/search', { q: 'x', songs: read }, env5))[0] === 400 && (await post('/search', { songs: read }, env5))[0] === 400, 'it needs what was searched for');
[st, d] = await post('/search', { q: 'lights out', songs: 'junk' }, env5);
const [st3, d3] = await post('/search', { q: 'lights out', country: 'nowhere', songs: [null, { title: 'Lights Out' }, ...Array.from({ length: 25 }, () => ({ title: 'Never matched', artist: 'Nobody' })), ...read] }, env5);
check(st === 200 && d.songs.length === 0 && st3 === 200 && d3.songs.length === 0, 'junk is passed over, and twenty songs at most are looked at');
svc.appleStatus = 200;

console.log('### Artists');
const artist = async (env, q) => { const r = await worker.fetch(new Request('https://w.dev/search?what=artist&q=' + encodeURIComponent(q), { headers: { 'CF-Connecting-IP': '7.7.7.7' } }), env, { waitUntil() {}, passThroughOnException() {} }); return [r.status, await r.json()]; };
const env6 = await newEnv({ SPOTIFY_SEARCH_ID: CLIENT, SPOTIFY_SEARCH_SECRET: SECRET });
await find(env6, 'the weeknd');
const asks = calls.search.length;
[st, d] = await artist(env6, 'The Weeknd');
check(st === 200 && d.artists.map(a => a.name).join() === 'The Weeknd,The Weeknd Tribute Band' && d.artists[0].id === tid(90) && d.artists[0].image === cover(90, 'mid') && d.artists[0].thumb === cover(90, 'small') && d.artists[1].image === null && !d.songs,
  'an artist by name, with their ID and photo: ' + d.artists.map(a => a.name).join(' / '));
await artist(env6, 'the weeknd');
check(calls.search.length === asks + 1, 'kept apart from songs of the same words, and asked for once');
[st, d] = await artist(await newEnv(), 'the weeknd');
check(st === 503 && /artist's Spotify link/.test(d.error) && !d.ask, `without Spotify's search: "${d.error}"`);

console.log('### Limits');
const env4 = await newEnv();
let ok = 0;
for (let i = 0; i < 240; i++) ok += (await find(env4, 'song number ' + i, { ip: '9.9.9.9' }))[0] === 200 ? 1 : 0;
[st, d] = await find(env4, 'one more', { ip: '9.9.9.9' });
check(ok === 240 && st === 429 && /Too many searches from here/.test(d.error), `240 fresh searches an hour from one place, then: "${d.error}"`);
check((await find(env4, 'song number 7', { ip: '9.9.9.9' }))[0] === 200 && (await find(env4, 'one more', { ip: '9.9.9.8' }))[0] === 200, 'kept answers still come, and other visitors aren’t held up');
check((await worker.fetch(new Request('https://w.dev/search?q=dreams'), {})).status === 503, 'no database: 503');
env4.DB.sql.exec('DROP TABLE searches');
[st, d] = await find(env4, 'dreams', { ip: '9.9.9.8' });
check(st === 200 && names(d) === 'Dreams', 'its table is made again if it’s missing');

T.done();
