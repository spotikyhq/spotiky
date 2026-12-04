// Linking Spotify for everyone: a code to name a public playlist with, then the playlist's public
// page (its music:creator tag) says whose account it is. Stand-in open.spotify.com pages.
import { ID1, resend, goodAnswer, fakeAI, newEnv, post, get, one, all, T } from './fakes.mjs';
const check = T.check.bind(T);
const SECRETS = { PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', RESEND_API_KEY: 're_test_key' };
const lastCode = () => (resend.sent[resend.sent.length - 1].text.match(/\b(\d{6})\b/) || [])[1];
let ipN = 40;
async function signIn(env, email) {
  await post('/auth/start', { email }, env, { ip: `5.5.5.${ipN++}` });
  const [, b] = await post('/auth/verify', { email, code: lastCode() }, env);
  return b.token;
}

// ---- open.spotify.com, as its pages carry their tags ----
const PL = 'P'.repeat(21) + '1', PL2 = 'Q'.repeat(21) + '2';
const site = {
  playlists: {},   // id -> { title, description, creator }
  users: { 'alice.sp': { name: 'Alice &amp; Co', image: 'https://i.scdn.co/image/ab67757000003b82aaa' }, 'bob_sp': { name: 'Bob', image: 'https://evil.example/x.png' } },
  asked: [],
};
const esc = s => String(s).replace(/&(?!amp;)/g, '&amp;').replace(/"/g, '&quot;');
const before = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  const pl = url.match(/^https:\/\/open\.spotify\.com\/playlist\/([A-Za-z0-9]{22})$/);
  if (pl) {
    site.asked.push('playlist');
    const p = site.playlists[pl[1]];
    if (!p) return new Response('<html><head><title>Page not found</title></head></html>', { status: 404 });
    return new Response(`<!DOCTYPE html><html><head><title>${esc(p.title)} - playlist by someone | Spotify</title>
      <meta property="og:site_name" content="Spotify"/><meta property="og:title" content="${esc(p.title)}"/>
      <meta property="og:description" content="${esc(p.description || 'Playlist · 0 items')}"/>
      <meta name="music:creator" content="https://open.spotify.com/user/${p.creator}"/></head><body></body></html>`, { status: 200 });
  }
  const us = url.match(/^https:\/\/open\.spotify\.com\/user\/([^/?#]+)$/);
  if (us) {
    site.asked.push('user');
    const u = site.users[decodeURIComponent(us[1])];
    if (!u) return new Response('nope', { status: 404 });
    return new Response(`<html><head><title>${u.name} on Spotify</title><meta property="og:title" content="${u.name}"/>
      <meta property="og:image" content="${u.image}"/><meta property="og:type" content="profile"/></head></html>`, { status: 200 });
  }
  if (url.startsWith('https://api.spotify.com/') || url.startsWith('https://accounts.spotify.com/')) { site.asked.push('api'); return new Response('{}', { status: 500 }); }
  return before(input, init);
};

const env = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]) });   // no SPOTIFY_LINK_ID: sign-in is off, proof works
const alice = await signIn(env, 'alice@example.com');
const bob = await signIn(env, 'bob@example.com');

console.log('### A code to name a playlist with');
let [st, b] = await post('/spotify/claim', {}, env);
check(st === 401, 'signed out -> 401');
[st, b] = await post('/spotify/claim', {}, env, { token: alice });
const code = b.code;
check(st === 200 && /^spotiky-(?=[0-9a-z]*[0-9])[0-9a-hjkmnp-tv-z]{6}$/.test(code) && b.minutes === 60, `a code for an hour: ${code}`);
[, b] = await post('/spotify/claim', {}, env, { token: alice });
check(b.code === code, 'asking again gives the same code while it lasts');
let [, mine] = await get('/profile/mine', env, { token: alice });
check(mine.spotifyProof === true && mine.spotifyLinking === false && mine.spotify === null, 'anyone can link by proof, even with Spotify sign-in off');

console.log('\n### Checking the playlist');
[st, b] = await post('/spotify/claim/check', { playlist: 'not a link' }, env, { token: alice });
check(st === 400, `not a playlist link -> 400 ("${b.error}")`);
[st, b] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}` }, env, { token: alice });
check(st === 404 && /public/.test(b.error), `a playlist Spotify won't show -> "${b.error}"`);
site.playlists[PL] = { title: 'Road trip', creator: 'alice.sp' };
[st, b] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}?si=abc123` }, env, { token: alice });
check(st === 409 && b.notYet && b.error.includes(code), `not renamed yet -> 409, naming the code: "${b.error}"`);
site.playlists[PL].title = `${code}x`;
[st, b] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}` }, env, { token: alice });
check(st === 409, 'the code inside a longer word doesn\'t count');
[st, b] = await post('/spotify/claim/check', { playlist: `spotify:playlist:${PL}` }, env, { token: bob });
check(st === 410 && b.expired, "Bob has no code of his own: Alice's code can't link anything for him");
site.playlists[PL].title = `Road trip ${code.toUpperCase().replace('-', ' ')}`;
site.asked.length = 0;
[st, b] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}?si=abc123` }, env, { token: alice });
check(st === 200 && b.spotify && b.spotify.name === 'Alice & Co' && b.spotify.url === 'https://open.spotify.com/user/alice.sp' && b.spotify.via === 'playlist'
  && b.spotify.image === 'https://i.scdn.co/image/ab67757000003b82aaa',
  `named "${site.playlists[PL].title}" (any case, a space for the dash): linked as "${b.spotify && b.spotify.name}", from the playlist's maker`);
check(site.asked.join() === 'playlist,user' && !site.asked.includes('api'), 'it read only the two public pages: no Spotify API, no sign-in');
const row = one(env, "SELECT * FROM spotify_links WHERE spotify_id = 'alice.sp'");
check(row.tokens === '' && row.via === 'playlist' && !one(env, 'SELECT 1 AS x FROM spotify_claims'), 'kept without tokens, and the code is used up');
[st, b] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}` }, env, { token: alice });
check(st === 410, 'the same code works once');

console.log('\n### On the profile');
await post('/profile/save', { handle: 'alice', name: 'Alice', public: true, showSpotify: true, showListening: true }, env, { token: alice });
[, b] = await get('/profile?handle=alice', env);
check(b.spotify && b.spotify.name === 'Alice & Co' && b.spotify.url === 'https://open.spotify.com/user/alice.sp', `"On Spotify as ${b.spotify && b.spotify.name}" on her profile`);
site.asked.length = 0;
await post('/me/listened', { track: ID1, start: 3, end: 9 }, env, { token: alice });
[, b] = await get('/profile?handle=alice', env);
check(b.listening && b.listening.source === 'spotiky' && !site.asked.includes('api'), "listening comes from Spotiky: a proved account has no sign-in to ask Spotify with");
[, mine] = await get('/profile/mine', env, { token: alice });
check(mine.spotify.via === 'playlist' && mine.spotify.name === 'Alice & Co', '/profile/mine says how it was linked');

console.log('\n### Pictures, names and odd usernames');
const [, bc] = await post('/spotify/claim', {}, env, { token: bob });
site.playlists[PL2] = { title: 'Mix', description: `For the gym. ${bc.code}`, creator: 'bob_sp' };
[st, b] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL2}` }, env, { token: bob });
check(st === 200 && b.spotify.name === 'Bob' && b.spotify.image === null, "the code can sit in the description; a picture from anywhere but Spotify's image server is left out");
const carol = await signIn(env, 'carol@example.com');
const [, cc] = await post('/spotify/claim', {}, env, { token: carol });
site.users['dj käthe'] = { name: 'DJ Käthe', image: 'https://i.scdn.co/image/ab67757000003b82ccc' };
site.playlists[PL2] = { title: cc.code, creator: encodeURIComponent('dj käthe') };
[st, b] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL2}` }, env, { token: carol });
check(st === 200 && b.spotify.name === 'DJ Käthe' && b.spotify.url === 'https://open.spotify.com/user/dj%20k%C3%A4the', `a username with spaces and accents: ${b.spotify && b.spotify.url}`);

console.log('\n### One Spotiky account per Spotify account');
const [, bc2] = await post('/spotify/claim', {}, env, { token: bob });
site.playlists[PL] = { title: bc2.code, creator: 'alice.sp' };   // Bob shows he controls the alice.sp account now
[st, b] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}` }, env, { token: bob });
const [, aMine] = await get('/profile/mine', env, { token: alice });
check(st === 200 && b.spotify.name === 'Alice & Co' && aMine.spotify === null, 'proving the same Spotify account from another account moves the link there');

console.log('\n### Signed in before');
const aliceOwner = one(env, "SELECT owner FROM profiles WHERE handle = 'alice'").owner;
env.DB.sql.prepare("DELETE FROM spotify_links WHERE spotify_id = 'alice.sp'").run();
env.DB.sql.prepare("INSERT INTO spotify_links (owner, spotify_id, name, url, image, tokens, linked, via) VALUES (?, 'alice.sp', 'Old', 'https://open.spotify.com/user/alice.sp', NULL, 'sealed-tokens', 'x', 'signin')").run(aliceOwner);
const [, ac] = await post('/spotify/claim', {}, env, { token: alice });
site.playlists[PL] = { title: ac.code, creator: 'alice.sp' };
await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}` }, env, { token: alice });
let r = one(env, 'SELECT * FROM spotify_links WHERE owner = ?', aliceOwner);
check(r.tokens === 'sealed-tokens' && r.via === 'signin' && r.name === 'Alice & Co', 'proving the account she already signed in with keeps its sign-in (and freshens the name)');
const [, ac2] = await post('/spotify/claim', {}, env, { token: alice });
site.users['other.sp'] = { name: 'Other', image: '' };
site.playlists[PL] = { title: ac2.code, creator: 'other.sp' };
await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}` }, env, { token: alice });
r = one(env, 'SELECT * FROM spotify_links WHERE owner = ?', aliceOwner);
check(r.spotify_id === 'other.sp' && r.tokens === '' && r.via === 'playlist', "proving a different account replaces it, without the old account's sign-in");

console.log('\n### Codes run out');
env.DB.sql.prepare('UPDATE spotify_claims SET expires = 1').run();
const [, dc] = await post('/spotify/claim', {}, env, { token: alice });
check(dc.code !== ac2.code && dc.minutes === 60, 'an old code is replaced by a new one');
env.DB.sql.prepare('UPDATE spotify_claims SET expires = 1').run();
site.playlists[PL] = { title: dc.code, creator: 'other.sp' };
[st, b] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}` }, env, { token: alice });
check(st === 410 && b.expired, `checking with a code that ran out -> "${b.error}"`);

console.log('\n### A database from before the via column');
{
  const old = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]) });
  old.DB.sql.exec('DROP TABLE spotify_links');
  old.DB.sql.exec(`CREATE TABLE spotify_links (owner TEXT PRIMARY KEY, spotify_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
     url TEXT NOT NULL DEFAULT '', image TEXT, tokens TEXT NOT NULL, linked TEXT NOT NULL, relink INTEGER NOT NULL DEFAULT 0,
     now TEXT, now_checked INTEGER NOT NULL DEFAULT 0, refreshing INTEGER NOT NULL DEFAULT 0)`);
  const z = await signIn(old, 'zoe@example.com');
  const [, zc] = await post('/spotify/claim', {}, old, { token: z });
  site.playlists[PL] = { title: zc.code, creator: 'bob_sp' };
  const [s1, r1] = await post('/spotify/claim/check', { playlist: `https://open.spotify.com/playlist/${PL}` }, old, { token: z });
  check(s1 === 200 && r1.spotify.via === 'playlist', 'the via column is added the first time a proof needs it');
}
T.done();
