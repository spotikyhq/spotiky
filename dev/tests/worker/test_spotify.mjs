// Linking a Spotify account (PKCE, all on the Worker) and "listening" on profiles, against a
// stand-in Spotify that checks the PKCE verifier, rotates refresh tokens and can end a sign-in.
import { createHash } from 'node:crypto';
import { ID1, ID2, ID3, resend, goodAnswer, fakeAI, newEnv, post, get, one, all, T, worker } from './fakes.mjs';
const check = T.check.bind(T);
const CLIENT = '0123456789abcdef0123456789abcdef';
const SECRETS = { PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', RESEND_API_KEY: 're_test_key' };
const lastCode = () => (resend.sent[resend.sent.length - 1].text.match(/\b(\d{6})\b/) || [])[1];
let ipN = 30;
async function signIn(env, email) {
  await post('/auth/start', { email }, env, { ip: `6.6.6.${ipN++}` });
  const [, b] = await post('/auth/verify', { email, code: lastCode() }, env);
  return b.token;
}

// ---- A stand-in Spotify ----
const sp = {
  users: { alice_sp: { id: 'alice_sp', display_name: 'Alice on Spotify‮', images: [{ url: 'https://i.scdn.co/image/a640', width: 640 }, { url: 'https://i.scdn.co/image/a300', width: 300 }] },
           bob_sp: { id: 'bob_sp', display_name: 'Bob S', images: [] },
           stranger: { id: 'stranger', display_name: 'Not Listed', images: [] } },
  notAllowed: new Set(['stranger']),
  codes: new Map(),      // code -> { challenge, user }
  access: new Map(),     // token -> user
  refresh: new Map(),    // token -> user
  playing: new Map(),    // user -> currently-playing body, or null for 204
  recent: new Map(),     // user -> recently-played item
  calls: [], n: 0,
};
const track = (id, name, artist) => ({ id, type: 'track', name, artists: [{ name: artist }], duration_ms: 200000,
  album: { images: [{ url: `https://i.scdn.co/image/${id}-640`, width: 640 }, { url: `https://i.scdn.co/image/${id}-300`, width: 300 }, { url: `https://i.scdn.co/image/${id}-64`, width: 64 }] } });
const s256 = v => createHash('sha256').update(v).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const issue = user => { const a = `acc-${++sp.n}`, r = `ref-${sp.n}`; sp.access.set(a, user); sp.refresh.set(r, user); return { access_token: a, token_type: 'Bearer', expires_in: 3600, refresh_token: r, scope: 'user-read-currently-playing user-read-recently-played' }; };
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const before = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === 'https://accounts.spotify.com/api/token') {
    const f = new URLSearchParams(String(init.body));
    sp.calls.push('token:' + f.get('grant_type'));
    if (f.get('client_id') !== CLIENT) return jsonRes({ error: 'invalid_client' }, 400);
    if (f.get('grant_type') === 'authorization_code') {
      const c = sp.codes.get(f.get('code'));
      sp.codes.delete(f.get('code'));
      if (!c || f.get('redirect_uri') !== 'https://spotiky.com/spotify/callback' || s256(f.get('code_verifier') || '') !== c.challenge) return jsonRes({ error: 'invalid_grant' }, 400);
      return jsonRes(issue(c.user));
    }
    const user = sp.refresh.get(f.get('refresh_token'));
    if (!user) return jsonRes({ error: 'invalid_grant', error_description: 'Refresh token revoked' }, 400);
    sp.refresh.delete(f.get('refresh_token'));   // PKCE: each refresh token works once
    return jsonRes(issue(user));
  }
  if (url.startsWith('https://api.spotify.com/v1/')) {
    const auth = ((init.headers || {}).Authorization || '').replace('Bearer ', '');
    const user = sp.access.get(auth);
    const path = url.replace('https://api.spotify.com/v1', '');
    sp.calls.push('api:' + path.split('?')[0]);
    if (!user) return jsonRes({ error: { status: 401, message: 'The access token expired' } }, 401);
    if (sp.notAllowed.has(user)) return jsonRes({ error: { status: 403, message: 'User not registered in the Developer Dashboard' } }, 403);
    if (path === '/me') { const u = sp.users[user]; return jsonRes({ ...u, external_urls: { spotify: `https://open.spotify.com/user/${u.id}` }, type: 'user' }); }
    if (path === '/me/player/currently-playing') { const p = sp.playing.get(user); return p ? jsonRes(p) : new Response(null, { status: 204 }); }
    if (path.startsWith('/me/player/recently-played')) { const r = sp.recent.get(user); return jsonRes({ items: r ? [r] : [] }); }
    return jsonRes({ error: { status: 404 } }, 404);
  }
  return before(input, init);
};
// The browser's ticket for a trip: sent to /spotify/link, and kept in the spotiky_link cookie
let ticket = 'browser-ticket-0000000000';
let lastCookie = null;
const callback = async (env, qs, cookie = ticket) => {
  const headers = cookie ? { Cookie: `theme=dark; spotiky_link=${cookie}` } : {};
  const r = await worker.fetch(new Request('https://spotiky.com/spotify/callback?' + qs, { headers }), env, { waitUntil() {}, passThroughOnException() {} });
  lastCookie = r.headers.get('set-cookie');
  return r.headers.get('location') || `(status ${r.status})`;
};
// Approve on "Spotify": the code Spotify would hand back for this trip
async function approve(env, token, user) {
  ticket = 'browser-ticket-' + Math.random().toString(36).slice(2).padEnd(12, 'x');
  const [, b] = await post('/spotify/link', { nonce: ticket }, env, { token });
  const u = new URL(b.url);
  const code = 'code-' + (++sp.n);
  sp.codes.set(code, { challenge: u.searchParams.get('code_challenge'), user });
  return { code, state: u.searchParams.get('state'), url: u };
}

console.log('### Off until SPOTIFY_LINK_ID is set');
{
  const off = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]) });
  const t = await signIn(off, 'zed@example.com');
  const [, mine] = await get('/profile/mine', off, { token: t });
  const [st, b] = await post('/spotify/link', { nonce: 'browser-ticket-0000000000' }, off, { token: t });
  check(mine.spotifyLinking === false && mine.spotify === null && st === 503 && /isn't set up/.test(b.error), `linking is off: /profile/mine says so and /spotify/link answers 503 ("${b.error}")`);
  check(await callback(off, 'code=x&state=y') === 'https://spotiky.com/account?spotify=off#profile', 'the callback sends people back saying it is off');
}

const env = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]), SPOTIFY_LINK_ID: CLIENT });
const alice = await signIn(env, 'alice@example.com');
const bob = await signIn(env, 'bob@example.com');

console.log('\n### A trip to Spotify');
let [st, b] = await post('/spotify/link', { nonce: ticket }, env);
check(st === 401, 'signed out -> 401');
[st, b] = await post('/spotify/link', {}, env, { token: alice });
check(st === 400, 'no browser ticket -> 400');
const trip = await approve(env, alice, 'alice_sp');
const q = trip.url.searchParams;
check(trip.url.origin + trip.url.pathname === 'https://accounts.spotify.com/authorize' && q.get('response_type') === 'code' && q.get('client_id') === CLIENT
  && q.get('redirect_uri') === 'https://spotiky.com/spotify/callback' && q.get('code_challenge_method') === 'S256' && /^[\w-]{43}$/.test(q.get('code_challenge'))
  && q.get('scope') === 'user-read-currently-playing user-read-recently-played' && /^[\w-]{43}$/.test(q.get('state')),
  `the Spotify address asks for a code with PKCE (S256), two read-only scopes and an unguessable state`);
check(!all(env, 'SELECT state FROM spotify_states').some(r => r.state === q.get('state')), 'the state is kept only as a hash');

console.log('\n### Coming back');
let loc = await callback(env, `code=${trip.code}&state=${trip.state}`);
check(loc === 'https://spotiky.com/account?spotify=linked#profile', `linked, back to /account (${loc})`);
check(/^spotiky_link=; Path=\/spotify; Max-Age=0/.test(lastCookie || ''), "the trip's cookie is cleared on the way back");
const row = one(env, 'SELECT * FROM spotify_links WHERE owner = (SELECT owner FROM sessions LIMIT 1)') || one(env, 'SELECT * FROM spotify_links');
check(row && row.spotify_id === 'alice_sp' && row.name === 'Alice on Spotify' && row.url === 'https://open.spotify.com/user/alice_sp' && row.image === 'https://i.scdn.co/image/a300',
  `the account's name (direction mark dropped), link and a 300px picture are kept: "${row && row.name}"`);
check(!/acc-|ref-/.test(row.tokens) && /^[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/.test(row.tokens), 'its tokens are stored sealed, never as they are');
loc = await callback(env, `code=${trip.code}&state=${trip.state}`);
check(loc === 'https://spotiky.com/account?spotify=expired#profile', 'the same trip works only once');
const t2 = await approve(env, alice, 'alice_sp');
check(await callback(env, `error=access_denied&state=${t2.state}`) === 'https://spotiky.com/account?spotify=cancelled#profile', 'saying no on Spotify -> cancelled');
const t3 = await approve(env, alice, 'alice_sp');
env.DB.sql.prepare('UPDATE spotify_states SET expires = 1').run();
check(await callback(env, `code=${t3.code}&state=${t3.state}`) === 'https://spotiky.com/account?spotify=expired#profile', 'a trip older than 10 minutes -> expired');
check(await callback(env, 'code=nope&state=made-up') === 'https://spotiky.com/account?spotify=expired#profile', 'a made-up state -> expired');
const t5 = await approve(env, alice, 'alice_sp');
check(await callback(env, `code=${t5.code}&state=${t5.state}`, null) === 'https://spotiky.com/account?spotify=other-browser#profile', 'coming back without the cookie (another browser) -> other-browser');
const t6 = await approve(env, alice, 'alice_sp');
check(await callback(env, `code=${t6.code}&state=${t6.state}`, 'someone-elses-ticket-123456') === 'https://spotiky.com/account?spotify=other-browser#profile',
  "…and with another browser's cookie: so nobody can start a trip and get someone else to finish it");
const t4 = await approve(env, alice, 'alice_sp');
sp.codes.set(t4.code, { challenge: 'not-the-right-challenge', user: 'alice_sp' });
check(await callback(env, `code=${t4.code}&state=${t4.state}`) === 'https://spotiky.com/account?spotify=failed#profile', "a code Spotify won't swap (wrong verifier) -> failed");

console.log('\n### Only the accounts Spotify allows');
const carol = await signIn(env, 'carol@example.com');
const tc = await approve(env, carol, 'stranger');
check(await callback(env, `code=${tc.code}&state=${tc.state}`) === 'https://spotiky.com/account?spotify=not-allowed#profile'
  && !one(env, "SELECT 1 AS x FROM spotify_links WHERE spotify_id = 'stranger'"), "an account not on the app's list -> not-allowed, nothing kept");

console.log('\n### On the profile, when switched on');
let [, mine] = await get('/profile/mine', env, { token: alice });
check(mine.spotifyLinking === true && mine.spotify.name === 'Alice on Spotify' && mine.spotify.relink === false && !('tokens' in mine.spotify), '/profile/mine shows the linked account (never its tokens)');
await post('/profile/save', { handle: 'alice', name: 'Alice K.', public: true }, env, { token: alice });
[, b] = await get('/profile?handle=alice', env);
check(b.spotify === null && b.listening === null, 'linked but not shown: the profile says nothing about Spotify');
await post('/profile/save', { handle: 'alice', name: 'Alice K.', public: true, showSpotify: true }, env, { token: alice });
[, b] = await get('/profile?handle=alice', env);
check(b.spotify && b.spotify.name === 'Alice on Spotify' && b.spotify.url === 'https://open.spotify.com/user/alice_sp' && b.listening === null,
  `shown: "on Spotify as ${b.spotify && b.spotify.name}", linked to their Spotify page`);
[, mine] = await get('/profile/mine', env, { token: alice });
check(mine.profile.showSpotify === true && mine.profile.showListening === false, 'the switches come back with the profile');

console.log('\n### Listening: Spotify');
sp.playing.set('alice_sp', { is_playing: true, progress_ms: 83500, item: track(ID1, 'Blinding Lights', 'The Weeknd'), currently_playing_type: 'track' });
await post('/profile/save', { handle: 'alice', name: 'Alice K.', public: true, showSpotify: true, showListening: true }, env, { token: alice });
sp.calls.length = 0;
[, b] = await get('/profile?handle=alice', env);
let L = b.listening;
check(L && L.source === 'spotify' && L.now === true && L.track === ID1 && L.name === 'Blinding Lights' && L.artist === 'The Weeknd' && L.progress === 83 && L.image === `https://i.scdn.co/image/${ID1}-300`,
  `playing now on Spotify: ${L && L.name} by ${L && L.artist}, at ${L && L.progress}s`);
const asked = sp.calls.length;
[, b] = await get('/profile?handle=alice', env);
check(sp.calls.length === asked && b.listening.track === ID1, `a second view within 30 seconds doesn't ask Spotify again (${asked} calls the first time)`);
env.DB.sql.prepare('UPDATE spotify_links SET now_checked = now_checked - 20000').run();
[, b] = await get('/profile?handle=alice', env);
check(b.listening.progress >= 103, `while kept, "now" moves on with the clock (${b.listening.progress}s)`);
sp.playing.set('alice_sp', null);
sp.recent.set('alice_sp', { track: track(ID2, 'Ocean Eyes', 'Billie Eilish'), played_at: '2026-12-03T10:00:00.000Z' });
env.DB.sql.prepare('UPDATE spotify_links SET now_checked = 0').run();
[, b] = await get('/profile?handle=alice', env);
L = b.listening;
check(L.now === false && L.track === ID2 && L.at === Date.parse('2026-12-03T10:00:00.000Z'), 'nothing playing: the last song played, with when');

console.log('\n### Listening: Spotiky');
[st, b] = await post('/me/listened', { track: ID3, start: 5, end: 20, length: 200 }, env, { token: bob });
check(st === 200 && b.kept === false && !one(env, 'SELECT 1 AS x FROM listening'), "Bob's profile doesn't show listening (he has none): nothing is kept");
[st, b] = await post('/me/listened', { track: ID3, start: 5, end: 20 }, env, { token: alice });
check(st === 200 && b.kept === true, 'Alice shows listening: her play here is kept');
[, b] = await get('/profile?handle=alice', env);
L = b.listening;
check(L.source === 'spotiky' && L.track === ID3 && L.start === 5 && L.end === 20 && L.now === true, 'it is newer than her last Spotify play, so it shows: a clip, playing now');
sp.playing.set('alice_sp', { is_playing: true, progress_ms: 1000, item: track(ID1, 'Blinding Lights', 'The Weeknd') });
env.DB.sql.prepare('UPDATE spotify_links SET now_checked = 0').run();
env.DB.sql.prepare('UPDATE listening SET until = ?').run(Date.now() - 1);
[, b] = await get('/profile?handle=alice', env);
check(b.listening.source === 'spotify' && b.listening.now === true, 'something playing now on Spotify beats a finished play here');
[st] = await post('/me/listened', { track: 'nope' }, env, { token: alice });
const [stOut] = await post('/me/listened', { track: ID1 }, env);
check(st === 400 && stOut === 401, 'a bad song id -> 400; signed out -> 401');

console.log('\n### Refreshing tokens');
const sealedBefore = one(env, 'SELECT tokens FROM spotify_links WHERE spotify_id = ?', 'alice_sp').tokens;
sp.access.clear();   // Spotify turns the access token down
env.DB.sql.prepare('UPDATE spotify_links SET now_checked = 0').run();
sp.calls.length = 0;
[, b] = await get('/profile?handle=alice', env);
const sealedAfter = one(env, 'SELECT tokens FROM spotify_links WHERE spotify_id = ?', 'alice_sp').tokens;
check(b.listening && b.listening.source === 'spotify' && sp.calls.includes('token:refresh_token') && sealedAfter !== sealedBefore && [...sp.refresh.values()].filter(u => u === 'alice_sp').length === 1,
  `a turned-down token is refreshed once and the new pair kept (${sp.calls.join(', ')})`);
check(one(env, 'SELECT refreshing FROM spotify_links WHERE spotify_id = ?', 'alice_sp').refreshing === 0, 'the refresh lock is let go');
env.DB.sql.prepare('UPDATE spotify_links SET refreshing = ?').run(Date.now());
sp.access.clear();
env.DB.sql.prepare('UPDATE spotify_links SET now_checked = 0').run();
const refreshesBefore = sp.calls.filter(c => c === 'token:refresh_token').length;
[, b] = await get('/profile?handle=alice', env);
check(sp.calls.filter(c => c === 'token:refresh_token').length === refreshesBefore, 'while another view is refreshing, this one waits its turn (no second refresh)');
env.DB.sql.prepare('UPDATE spotify_links SET refreshing = 0').run();

console.log('\n### When Spotify ends the sign-in (after 6 months)');
sp.access.clear();
sp.refresh.clear();
env.DB.sql.prepare('UPDATE spotify_links SET now_checked = 0').run();
[st, b] = await get('/profile?handle=alice', env);
[, mine] = await get('/profile/mine', env, { token: alice });
check(st === 200 && b.listening && b.listening.source === 'spotiky' && mine.spotify.relink === true,
  'the profile still works (showing her last play here) and /account says to link Spotify again');
const tr = await approve(env, alice, 'alice_sp');
await callback(env, `code=${tr.code}&state=${tr.state}`);
[, mine] = await get('/profile/mine', env, { token: alice });
check(mine.spotify.relink === false, 'linking again clears it');

console.log('\n### One Spotiky account per Spotify account');
const tb = await approve(env, bob, 'alice_sp');
await callback(env, `code=${tb.code}&state=${tb.state}`);
const [, aMine] = await get('/profile/mine', env, { token: alice });
const [, bMine] = await get('/profile/mine', env, { token: bob });
check(aMine.spotify === null && bMine.spotify && bMine.spotify.name === 'Alice on Spotify', 'linking it from another account moves it there');
const ta = await approve(env, alice, 'alice_sp');
await callback(env, `code=${ta.code}&state=${ta.state}`);

console.log('\n### Turning things off');
await post('/profile/save', { handle: 'alice', name: 'Alice K.', public: true, showSpotify: true, showListening: false }, env, { token: alice });
check(!one(env, "SELECT 1 AS x FROM listening WHERE owner IN (SELECT owner FROM profiles WHERE handle = 'alice')")
  && one(env, "SELECT now FROM spotify_links WHERE spotify_id = 'alice_sp'").now === null, 'listening off: her kept play and the cached Spotify answer are forgotten');
[st, b] = await post('/me/listened', { track: ID1 }, env, { token: alice });
check(b.kept === false, '…and new plays are no longer kept');
[, b] = await get('/profile?handle=alice', env);
check(b.listening === null && b.spotify !== null, 'the profile shows no listening, but still the Spotify account');
[st, b] = await post('/spotify/unlink', {}, env, { token: alice });
[, mine] = await get('/profile/mine', env, { token: alice });
[, b] = await get('/profile?handle=alice', env);
check(st === 200 && mine.spotify === null && b.spotify === null && !one(env, "SELECT 1 AS x FROM spotify_links WHERE spotify_id = 'alice_sp'"), 'unlinking forgets the account and its tokens');
await post('/profile/save', { handle: 'alice', name: 'Alice K.', public: false, showSpotify: true, showListening: true }, env, { token: alice });
[st] = await get('/profile?handle=alice', env);
check(st === 404, 'a private profile shows none of it to anyone else');

console.log('\n### A database from before these columns');
{
  const old = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]), SPOTIFY_LINK_ID: CLIENT });
  old.DB.sql.exec('DROP TABLE profiles');
  old.DB.sql.exec(`CREATE TABLE profiles (owner TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '',
    public INTEGER NOT NULL DEFAULT 0, show_codes INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL)`);
  const z = await signIn(old, 'zoe@example.com');
  const [s1, r1] = await post('/profile/save', { handle: 'zoe', public: true, showListening: true }, old, { token: z });
  const cols = old.DB.sql.prepare('PRAGMA table_info(profiles)').all().map(c => c.name);
  check(s1 === 200 && r1.profile.showListening === true && cols.includes('show_spotify') && cols.includes('show_listening'),
    'a profiles table made before the switches gets its new columns the first time they are needed');
}
T.done();
