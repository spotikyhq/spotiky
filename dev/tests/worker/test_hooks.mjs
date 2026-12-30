// Best parts: GET /hook finds where a song is best from where people clip it, from its synced lyrics
// (a stand-in LRCLIB with made-up songs), or by a guess. GET /spotify/list reads a public playlist's
// songs from Spotify's embed page. spotiky.com/playlist/<Spotify ID>, /album/<ID> and /charts get
// their own link previews.
import { readFileSync } from 'node:fs';
import { resend, goodAnswer, fakeAI, newEnv, post, get, one, all, T, worker, SONGS, PAGES, SONG_COUNTS } from './fakes.mjs';
const check = T.check.bind(T);
const SECRETS = { PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', RESEND_API_KEY: 're_test_key' };
const lastCode = () => (resend.sent[resend.sent.length - 1].text.match(/\b(\d{6})\b/) || [])[1];
async function signIn(env, email, ip) {
  await post('/auth/start', { email }, env, { ip });
  const [, b] = await post('/auth/verify', { email, code: lastCode() }, env);
  return b.token;
}

// ---- Made-up songs, as LRC ----
const at = s => `[${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}]`;
// parts: [start, lines, seconds between lines]
const lrc = parts => parts.flatMap(([t0, lines, step = 3.5]) => lines.map((l, i) => at(t0 + i * step) + l)).join('\n');
const verse = n => [`verse ${n} starts on a quiet street`, `verse ${n} keeps walking past the store`, `verse ${n} has a line about the rain`, `verse ${n} ends where the music turns`];
const PRE = ['and the night is getting longer', 'every window burning brighter'];
const CHORUS = ['we keep the lights on', 'all the way to morning', 'nobody sleeps tonight', 'we keep the lights on'];
const BRIDGE = ['a bridge that only happens once', 'it climbs and climbs', 'then it lets go'];

// A song a page asks about: Spotify's embed page data (title, artist, length) and LRCLIB's record
const ids = {};
let n = 0;
function addSong(title, artist, seconds, record) {
  const id = ('S' + String(++n).padStart(3, '0')).padEnd(22, 'x');
  SONGS[id] = [title, artist];
  PAGES[id] = `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: {
    type: 'track', name: title, title, artists: [{ name: artist }, { name: 'Someone Else' }], duration: seconds * 1000 + 123,
  } } } } } })}</script></body></html>`;
  ids[title] = id;
  if (record !== undefined) lyricsDB.push({ trackName: title, artistName: artist, duration: seconds, ...record });
  return id;
}

// ---- LRCLIB, as it answers ----
const lyricsDB = [];
const lrclib = { calls: [], busy: 0, agent: null };
const before = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://lrclib.net/')) {
    lrclib.calls.push(url);
    lrclib.agent = (init.headers || {})['User-Agent'];
    if (lrclib.busy) { lrclib.busy--; return new Response('{"name":"RateLimitExceeded","statusCode":429}', { status: 429, headers: { 'Retry-After': '42' } }); }
    const u = new URL(url), q = k => u.searchParams.get(k);
    const rec = r => ({ id: 1, name: r.trackName, albumName: '', instrumental: !!r.instrumental, plainLyrics: null, syncedLyrics: null, ...r });
    if (u.pathname === '/api/get') {
      const d = Number(q('duration'));
      const hit = lyricsDB.find(r => r.trackName === q('track_name') && r.artistName === q('artist_name') && (!d || Math.abs(r.duration - d) <= 2));
      return hit ? new Response(JSON.stringify(rec(hit)), { status: 200 }) : new Response('{"name":"TrackNotFound","statusCode":404}', { status: 404 });
    }
    if (u.pathname === '/api/search') {
      const list = lyricsDB.filter(r => r.trackName.toLowerCase() === (q('track_name') || '').toLowerCase() && (!q('artist_name') || r.artistName === q('artist_name')));
      return new Response(JSON.stringify(list.map(rec)), { status: 200 });
    }
    return new Response('nope', { status: 404 });
  }
  return before(input, init);
};

// The usual pop song: intro, verse, pre-chorus, chorus (with its title), twice, a bridge, two choruses
const usual = lrc([[12, verse(1)], [26, PRE], [33, CHORUS], [50, verse(2)], [64, PRE], [71, CHORUS], [90, BRIDGE, 5], [110, CHORUS], [124, CHORUS]]);
const SONG = addSong('Lights On', 'The Testers', 200, { syncedLyrics: usual });
// It opens with its chorus, then comes back to it
const OPENS = addSong('Keep It', 'The Testers', 180, { syncedLyrics: lrc([[3, CHORUS.map(l => l.replace('lights on', 'keep it'))], [20, verse(1)], [34, PRE], [41, CHORUS.map(l => l.replace('lights on', 'keep it'))], [60, verse(2)], [80, CHORUS.map(l => l.replace('lights on', 'keep it'))]]) });
// The chorus comes back a little different each time
const FUZZY = addSong('Morning', 'The Testers', 210, { syncedLyrics: lrc([[15, verse(1)], [30, CHORUS], [55, verse(2)], [70, CHORUS.map(l => l + ' now')], [100, BRIDGE], [120, CHORUS.map(l => 'oh ' + l)]]) });
// No line comes back, but the title is sung in three places
const TITLED = addSong('Golden Hour', 'The Testers', 220, { syncedLyrics: lrc([
  [10, ['golden hour is the first thing you hear', 'then a long walk', 'past a long wall', 'into a field']],
  [30, ['the second part begins', 'with nothing repeated', 'and one more thing', 'before the end']],
  [50, ['golden hour comes back around', 'with new words here', 'and different ones there', 'every single time']],
  [80, ['a third verse arrives', 'it never repeats', 'it keeps on going', 'until it stops']],
  [100, ['in the golden hour again', 'other words follow', 'nothing the same', 'as before']],
]) });
// Through-composed: nothing repeats, no title in it. It gets a guess.
const WORDS = 'amber basin cobalt dune ember fjord garnet harbor iris juniper kettle lantern meadow nectar orchard pebble quarry ribbon saffron thistle umber velvet willow yarrow zephyr anchor bramble cinder delta estuary falcon glacier hollow inlet jasper kestrel lagoon marrow nimbus oxbow prairie quill rowan sorrel tundra'.split(' ');
let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const wander = Array.from({ length: 30 }, () => Array.from({ length: 6 }, () => WORDS[Math.floor(rnd() * WORDS.length)]).join(' '));
const PLAIN = addSong('Wander', 'The Testers', 200, { syncedLyrics: lrc([[10, wander]]) });
// An instrumental: LRCLIB says so. A guess too.
const INSTR = addSong('Interlude', 'The Testers', 150, { instrumental: true });
// LRCLIB has never heard of it
const UNKNOWN = addSong('Nobody Knows', 'The Testers', 190);
// Spotify's title has a remaster tag; LRCLIB's doesn't
const REMASTER = addSong('Lights On - Remastered 2011', 'The Testers', 200);
// A sped-up version of the usual song, with no lyrics of its own: 160 seconds, so 0.8x the original
const SPED = addSong('Lights On (Sped Up)', 'The Testers', 160);
const NIGHTCORE = addSong('Nightcore - Lights On', 'Nightcore Daily', 160);
const SLOWED = addSong('Lights On - Slowed + Reverb', 'The Testers', 250);

const env = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]) });
const hook = (id, ip) => get('/hook?id=' + id, env, { ip: ip || '9.9.9.9' });

console.log('### The chorus, from synced lyrics');
let [st, h, hd] = await hook(SONG);
check(st === 200 && h.from === 'lyrics' && h.start === 32 && h.end >= 47 && h.end <= 62, `the first chorus: ${h.start}-${h.end} from ${h.from} (sure: ${h.sure})`);
check(h.sure === 'high' && h.people === 0 && h.id === SONG, 'a clear chorus is "high", nobody has clipped it yet');
check(/max-age=600/.test(hd.get('Cache-Control') || ''), 'browsers may keep the answer for 10 minutes');
check(lrclib.agent === 'Spotiky (https://spotiky.com)', 'LRCLIB is told who is asking, as it asks');
check(lrclib.calls.some(u => /track_name=Lights%20On&artist_name=The%20Testers&duration=200/.test(u)), 'it asks with the title, the first artist and the length');
const asked = lrclib.calls.length;
[, h] = await hook(SONG);
check(lrclib.calls.length === asked && h.start === 32, 'asked again: from the database, LRCLIB not asked');
const kept = one(env, 'SELECT * FROM hooks WHERE track = ?', SONG);
check(kept && kept.source === 'lyrics' && kept.start === 32 && !('lrc' in kept) && !JSON.stringify(kept).includes('lights on'), 'only the times are kept, never the lyrics');

[, h] = await hook(OPENS);
check(h.from === 'lyrics' && h.start === 40, `a song that opens with its chorus: the next one after the intro (${h.start})`);
[, h] = await hook(FUZZY);
check(h.from === 'lyrics' && h.start === 29, `a chorus that changes a little each time still counts (${h.start}-${h.end})`);
[, h] = await hook(TITLED);
check(h.from === 'lyrics' && h.start === 49, `no repeats, but the title sung: the first time after the intro (${h.start})`);
[, h] = await hook(REMASTER);
check(h.from === 'lyrics' && h.start === 32, `"- Remastered 2011" is looked up without the tag (${h.start})`);

console.log('### Versions: sped up, nightcore, slowed');
[, h] = await hook(SPED);
check(h.from === 'lyrics' && h.start === Math.floor(32 * 0.8) && h.sure !== 'high', `sped up: the original's chorus at 0.8x (${h.start}-${h.end}, ${h.sure})`);
[, h] = await hook(NIGHTCORE);
check(h.from === 'lyrics' && h.start === Math.floor(32 * 0.8), `"Nightcore - Song" by a nightcore uploader: found by title alone (${h.start})`);
[, h] = await hook(SLOWED);
check(h.from === 'lyrics' && h.start === Math.floor(32 * 1.25), `slowed + reverb: stretched the other way (${h.start})`);

console.log('### Guesses');
[, h] = await hook(PLAIN);
check(h.from === 'guess' && h.start === 60 && h.end === 82 && h.sure === 'low', `nothing repeats: a guess a third of the way in (${h.start}-${h.end})`);
[, h] = await hook(INSTR);
check(h.from === 'guess' && h.start === 45, `an instrumental: a guess (${h.start})`);
[, h] = await hook(UNKNOWN);
check(h.from === 'guess' && h.start === 57, `no lyrics anywhere: a guess (${h.start})`);
check(one(env, 'SELECT source FROM hooks WHERE track = ?', UNKNOWN).source === 'guess', 'guesses are kept too, for a while');

const NOLEN = ('S' + String(++n).padStart(3, '0')).padEnd(22, 'x');
SONGS[NOLEN] = ['No Length', 'The Testers'];
PAGES[NOLEN] = '<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"state":{"data":{"entity":{"type":"track","artists":[{"name":"The Testers"}]}}}}}}</script></body></html>';
[, h] = await hook(NOLEN);
check(h.from === 'guess' && h.start === 50 && h.end === 72, `no length from Spotify: a guess where it'd be in a 3-minute song (${h.start}-${h.end})`);

console.log('### LRCLIB busy');
const BUSY = addSong('Busy Signal', 'The Testers', 200, { syncedLyrics: usual.replace(/lights on/g, 'busy signal') });
lrclib.busy = 1;
[st, h, hd] = await hook(BUSY);
check(st === 503 && h.busy === true && h.retry === 42 && hd.get('Retry-After') === '42', `LRCLIB says wait: 503, try again in ${h.retry}s`);
check(!one(env, 'SELECT * FROM hooks WHERE track = ?', BUSY), "nothing's kept while it's busy");
[st, h] = await hook(BUSY);
check(st === 200 && h.from === 'lyrics' && h.start === 32, 'once it answers, the chorus');

console.log('### Bad requests');
[st] = await hook('nope');
check(st === 400, 'not a song ID: 400');
[st] = await hook('Q'.repeat(22));
check(st === 404, "a song Spotify doesn't know: 404");

console.log('### Where people clip it');
const s0 = await post('/playlist/suggest', { items: `${SONG}$70-90,${UNKNOWN}` }, env);
const labels = s0[1].labels;
const alice = await signIn(env, 'alice@example.com', '1.1.1.1');
const bob = await signIn(env, 'bob@example.com', '2.2.2.2');
let [, snap] = await post('/playlist/save', { items: `${SONG}$70-90,${UNKNOWN}`, labels }, env);
let votes = all(env, 'SELECT * FROM clip_votes WHERE list = ?', snap.id);
check(votes.length === 1 && votes[0].track === SONG && votes[0].start === 70 && votes[0].end === 90 && votes[0].who === 'snap:' + snap.id,
  'a snapshot counts its clip (a whole song is no vote)');
[, h] = await hook(SONG);
check(h.from === 'lyrics', "one person's clip doesn't beat the chorus");
[, h] = await hook(UNKNOWN);
check(h.from === 'guess', '…and a song played whole is no clip');
const [, mine] = await post('/playlist/save', { items: `${SONG}$74-96,${PLAIN}$100-120`, labels }, env, { token: alice });
[, h] = await hook(SONG);
check(h.from === 'people' && h.people === 2 && h.start === 70 && h.end === 90 && h.sure === 'medium', `two people near 1:10: their clip wins (${h.start}-${h.end}, ${h.people} people)`);
[, h] = await hook(PLAIN);
check(h.from === 'people' && h.start === 100 && h.people === 1, "one person's clip beats a guess");
await post('/playlist/save', { items: `${SONG}$75-95`, labels: { ...labels } }, env, { token: alice });
[, h] = await hook(SONG);
check(h.people === 2, 'the same person in another playlist still counts once');
await post('/playlist/save', { items: `${SONG}$140-160,${OPENS}$5-25`, labels }, env, { token: bob });
[, h] = await hook(SONG);
check(h.start === 70 && h.people === 2, 'one person elsewhere in the song: the bigger group wins');

console.log('### Times the page filled in itself');
const [, auto] = await post('/playlist/save', { items: `${FUZZY}$29-51,${TITLED}$80-100`, labels, auto: [0] }, env, { token: bob });
votes = all(env, 'SELECT track, auto FROM clip_votes WHERE list = ? ORDER BY track', auto.id);
check(votes.find(v => v.track === FUZZY).auto === 1 && votes.find(v => v.track === TITLED).auto === 0, 'a best part the page filled in is marked, a chosen clip is not');
await post('/playlist/save', { edit: auto.id, items: `${FUZZY}$29-51,${TITLED}$80-100,${INSTR}` }, env, { token: bob });
check(one(env, 'SELECT auto FROM clip_votes WHERE list = ? AND track = ?', auto.id, FUZZY).auto === 1, 'still marked after an edit that kept its times');
await post('/playlist/save', { edit: auto.id, items: `${FUZZY}$31-51,${TITLED}$80-100` }, env, { token: bob });
check(one(env, 'SELECT auto, start FROM clip_votes WHERE list = ? AND track = ?', auto.id, FUZZY).auto === 0, 'moved by hand: now a real clip');
check(!one(env, 'SELECT * FROM clip_votes WHERE list = ? AND track = ?', auto.id, INSTR), 'a song taken out takes its vote with it');

console.log('### Deleted playlists');
await post('/playlist/delete', { id: mine.id }, env, { token: alice });
[, h] = await hook(PLAIN);
check(h.from === 'guess', "a deleted playlist's clips stop counting");
await post('/playlist/restore', { id: mine.id }, env, { token: alice });
[, h] = await hook(PLAIN);
check(h.from === 'people', '…and count again when it comes back');

console.log('### Codes');
env.DB.sql.prepare("INSERT INTO song_codes (code, script, track, created) VALUES ('星光', 'zh', ?, '2026-01-01')").run(TITLED);
await post('/playlist/save', { items: `星光60-80,${SONG}`, labels }, env, { token: alice });
check(!!one(env, "SELECT * FROM clip_votes WHERE track = ? AND start = 60 AND who != ''", TITLED), 'a code with times counts for its song');

console.log('### Too many look-ups');
let last;
for (let i = 0; i < 301; i++) [last] = await hook(('Z' + String(i).padStart(4, '0')).padEnd(22, 'q'), '7.7.7.7');
check(last === 429, `fresh look-ups are limited per visitor (the 301st: ${last})`);
[st, h] = await hook(SONG, '7.7.7.7');
check(st === 200 && h.start === 70, 'what is already known still answers');

console.log('### Spotify playlists and albums');
const PL = 'P'.repeat(21) + '1', AL = 'A'.repeat(21) + '9', T1 = 'T'.repeat(21) + '1', T2 = 'T'.repeat(21) + '2', T3 = 'T'.repeat(21) + '3';
const entity = (type, name, subtitle, tracks, extra = {}) => `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: {
  type, name, title: name, subtitle, trackList: tracks.map(([uri, title, sub, ms]) => ({ uri, uid: 'u', title, subtitle: sub, duration: ms, isPlayable: true, entityType: 'track' })), ...extra,
} } } } } })}</script></body></html>`;
PAGES[PL] = entity('playlist', 'Late & Loud', 'Alice', [
  [`spotify:track:${T1}`, 'First <Song>', 'Band A, Band B', 201500],
  ['spotify:local:Someone:Something:Home+Recording:180', 'Home Recording', 'Someone', 180000],
  [`spotify:track:${T2}`, 'Second', 'Band C', 99000],
  [`spotify:track:${T1}`, 'First <Song>', 'Band A, Band B', 201500],
  [`spotify:track:${T3}`, 'Third', 'Band D', 240000],
], { coverArt: { sources: [
  { url: 'https://image-cdn-ak.spotifycdn.com/image/ab67706c0000da84cover300', width: 300, height: 300 },
  { url: 'https://image-cdn-fa.spotifycdn.com/image/ab67706c0000d72ccover640', width: 640, height: 640 },
  { url: 'https://evil.example/cover.png', width: 600, height: 600 },
] } });
PAGES[AL] = entity('album', 'Night Album', 'Band A', [[`spotify:track:${T2}`, 'Second', 'Band A', 99000], [`spotify:track:${T3}`, 'Third', 'Band A', 240000]],
  { visualIdentity: { image: [{ url: 'https://i.scdn.co/image/ab67616d0000b273aaaaaaaaaaaaaaaaaaaa' }] } });
let list;
[st, list, hd] = await get(`/spotify/list?id=${PL}`, env);
check(st === 200 && list.type === 'playlist' && list.name === 'Late & Loud' && list.by === 'Alice', `a playlist: "${list.name}" by ${list.by}`);
check(list.tracks.length === 3 && list.tracks.map(t => t.id).join() === [T1, T2, T3].join(), 'its songs in order: local files and repeats left out');
check(list.tracks[0].title === 'First <Song>' && list.tracks[0].artist === 'Band A, Band B' && list.tracks[0].duration === 202, 'each with its title, artists and length in seconds');
check(list.image && list.image.url.endsWith('cover640') && list.image.width === 640, 'the biggest Spotify cover up to 640px (other hosts skipped)');
check(/max-age=600/.test(hd.get('Cache-Control') || ''), 'kept for 10 minutes');
[st, list] = await get(`/spotify/list?id=${AL}&type=album`, env);
check(st === 200 && list.type === 'album' && list.tracks.length === 2 && list.image && /i\.scdn\.co/.test(list.image.url), 'an album, with its cover from the page data');
[st, h] = await get(`/spotify/list?id=${'N'.repeat(22)}`, env);
check(st === 404 && /public/.test(h.error), `a playlist Spotify won't show: 404 "${h.error}"`);
[st] = await get('/spotify/list?id=short', env);
check(st === 400, 'not an ID: 400');
check(list.total === undefined, 'a playlist shorter than 100 songs: no count asked for');
const BIG = 'B'.repeat(21) + '7', BIGGER = 'B'.repeat(21) + '8', BIGGEST = 'B'.repeat(21) + '9';
const hundred = Array.from({ length: 100 }, (_, i) => [`spotify:track:${('H' + String(i).padStart(3, '0')).padEnd(22, 'h')}`, `Song ${i}`, 'Band', 180000]);
PAGES[BIG] = entity('playlist', 'Birthday', 'Alice', hundred);
SONG_COUNTS[BIG] = 2500;
[st, list] = await get(`/spotify/list?id=${BIG}`, env);
check(st === 200 && list.tracks.length === 100 && list.total === 2500, `a playlist that fills the 100: its page says it has ${list.total} songs`);
PAGES[BIGGER] = entity('playlist', 'Exactly 100', 'Alice', hundred);
SONG_COUNTS[BIGGER] = 100;
PAGES[BIGGEST] = entity('playlist', 'Page gone', 'Alice', hundred);
const [st2, list2] = await get(`/spotify/list?id=${BIGGER}`, env), [st3, list3] = await get(`/spotify/list?id=${BIGGEST}`, env);
check(st2 === 200 && list2.total === undefined && st3 === 200 && list3.tracks.length === 100 && list3.total === undefined, 'exactly 100, or a page that says nothing: no total, and the songs still come');

console.log('### Link previews');
const PAGE = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const CHART = { title: 'VTuber songs, Dec 2026', blurb: 'Each singer\'s most-played song on Spotify, at its best part.', items: [{ id: T1, title: 'First <Song>' }, { id: T2, title: 'Second' }] };
const CHART_INDEX = JSON.stringify({ charts: [{ slug: 'vtuber-2026-12', title: CHART.title }] });
const origin = [];
const spotifyFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://spotiky.com/')) {   // GitHub Pages, as it answers
    const path = new URL(url).pathname;
    origin.push(path);
    if (path === '/charts/vtuber-2026-12.json') return new Response(JSON.stringify(CHART), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (path === '/charts') return new Response('Moved', { status: 301, headers: { Location: 'https://spotiky.com/charts/' } });   // a folder
    if (path === '/charts/' || path === '/charts/index.json') return new Response(CHART_INDEX, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });   // its index.json
    if (path.endsWith('.json')) return new Response('Not found', { status: 404 });
    return new Response(PAGE, { status: path === '/' ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  return spotifyFetch(input, init);
};
SONGS[T1] = ['First <Song>', 'Band A'];
const DISCORD = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
const ctx = { waitUntil() {}, passThroughOnException() {} };
async function page(path) {
  const r = await worker.fetch(new Request('https://spotiky.com' + path, { headers: { 'User-Agent': DISCORD } }), env, ctx);
  const html = await r.text(), type = r.headers.get('Content-Type') || '';
  const meta = k => ((html.split(/<\/head>/i)[0].match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`)) || [])[1] || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  return { status: r.status, meta, html: /text\/html/.test(type) && /<!DOCTYPE html>/i.test(html) };
}
let p = await page(`/playlist/${PL}`);
check(p.status === 200 && p.meta('og:title') === 'Late & Loud, the best parts', `a Spotify playlist's address: "${p.meta('og:title')}"`);
check(/^3 songs, each at its best part · First <Song>, Second, Third$/.test(p.meta('og:description')) && p.meta('og:image').endsWith('cover640'), `…"${p.meta('og:description')}" with its cover`);
p = await page(`/album/${AL}`);
check(p.status === 200 && p.meta('og:title') === 'Night Album, the best parts' && p.meta('og:type') === 'music.album', 'an album (open.spotiky.com/album/ID)');
p = await page('/charts/vtuber-2026-12');
check(p.status === 200 && p.meta('og:title') === CHART.title && p.meta('og:description') === CHART.blurb, `a chart: "${p.meta('og:title')}"`);
origin.length = 0;
p = await page('/charts');
check(p.status === 200 && p.html && p.meta('og:title') === 'Spotiky charts' && origin.join() === '/', `the charts page, though GitHub Pages has a folder there (asked for: ${origin.join()})`);
p = await page('/charts/');
check(p.status === 200 && p.html && p.meta('og:title') === 'Spotiky charts', 'and with a slash, where GitHub Pages would answer with the folder’s index.json');
const raw = await worker.fetch(new Request('https://spotiky.com/charts/index.json'), env, ctx);
check(raw.status === 200 && /json/.test(raw.headers.get('Content-Type')) && (await raw.json()).charts.length === 1, 'the list of charts itself still comes as it is');
p = await page('/charts/no-such-chart');
check(p.status === 404 && p.html && p.meta('og:title') !== CHART.title, "a chart that doesn't exist: the page, as a 404");
const head = await worker.fetch(new Request('https://spotiky.com/charts', { method: 'HEAD' }), env, ctx);
check(head.status === 200 && /text\/html/.test(head.headers.get('Content-Type')) && !(await head.text()), 'HEAD /charts: the page’s headers, no body');

T.done();
