// Profiles in the Worker: handles and their rules, private until made public, which playlists show
// (pinned first, deleted ones never), the codes you named, changing your handle (old links follow
// for 30 days, and nobody else can take it meanwhile), and the spotiky.com/@name preview card.
import { readFileSync } from 'node:fs';
import { ID1, ID2, ID3, resend, goodAnswer, fakeAI, newEnv, post, get, one, T, worker } from './fakes.mjs';
const check = T.check.bind(T);
const SECRETS = { PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', RESEND_API_KEY: 're_test_key' };
const lastCode = () => (resend.sent[resend.sent.length - 1].text.match(/\b(\d{6})\b/) || [])[1];
let ipN = 10;
async function signIn(env, email) {
  await post('/auth/start', { email }, env, { ip: `9.9.9.${ipN++}` });
  const [, b] = await post('/auth/verify', { email, code: lastCode() }, env);
  return b.token;
}

const env = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]) });
const alice = await signIn(env, 'alice@example.com');
const bob = await signIn(env, 'bob@example.com');

// Alice's playlists: three of hers, and one of Bob's
const [, sug] = await post('/playlist/suggest', { items: `${ID1}$4-8,${ID2}` }, env, { token: alice });
const base = { zh: sug.labels.zh, eg: sug.labels.eg, em: sug.labels.em };
const save = async (token, items, en) => (await post('/playlist/save', { items, labels: { ...base, en: { code: en } } }, env, { token }))[1];
const A1 = await save(alice, `${ID1}$4-8,${ID2}`, 'night-run');
const A2 = await save(alice, `${ID3}`, 'dream-state');
const A3 = await save(alice, `${ID2}$10-20`, 'ocean');
const B1 = await save(bob, `${ID3}$5`, 'bobs-list');

console.log('### Before there is a profile');
let [st, b] = await get('/profile/mine', env, { token: alice });
check(st === 200 && b.profile === null && b.rules.handleMax === 20 && b.rules.bioMax === 160, 'no profile yet: { profile: null } and the rules for the form');
[st] = await get('/profile/mine', env);
check(st === 401, 'signed out -> 401');
[st, b] = await post('/profile/save', { handle: 'alice' }, env);
check(st === 401, 'saving signed out -> 401');

console.log('\n### Handles');
const checkH = async h => (await get('/profile/check?handle=' + encodeURIComponent(h), env, { token: alice, ip: '5.5.5.5' }))[1];
const rules = [
  ['al', /3 to 20/], ['a'.repeat(21), /3 to 20/], ['al ice', /letters, numbers/], ['al-ice', /letters, numbers/], ['123', /one letter/],
  ['_alice', /Start with/], ['.alice', /Start with/], ['alice.', /end with a dot/], ['al..ice', /two in a row/],
  ['account', /kept for Spotiky/], ['a.d.m.i.n', /kept for Spotiky/], ['spotify_fan', /kept for Spotiky/], ['the.spotiky.team', /kept for Spotiky/],
  ['fuckyou', /doesn't use/], ['sh1t_post', /doesn't use/], ['big_ass', /doesn't use/], ['b1tch99', /doesn't use/],
];
const ruleOut = [];
for (const [h, re] of rules) { const r = await checkH(h); if (r.free !== false || !re.test(r.error || '')) ruleOut.push(`${h}: ${JSON.stringify(r)}`); }
check(!ruleOut.length, `${rules.length} handles outside the rules each say why` + (ruleOut.length ? ': ' + ruleOut.join('; ') : ''));
const fine = ['yamashita', 'classic_hits', 'japan.fan', 'therapist', 'dj.kat_99', 'Alice'];
const notFine = [];
for (const h of fine) { const r = await checkH(h); if (!r.free) notFine.push(`${h}: ${JSON.stringify(r)}`); }
check(!notFine.length, `ordinary handles are fine, even with a rude word inside a longer one (${fine.join(', ')})` + (notFine.length ? ': ' + notFine.join('; ') : ''));
b = await checkH('@Alice');
check(b.handle === 'alice' && b.free === true, 'a handle is lowercased and a leading @ dropped');

console.log('\n### Making a profile: private to start with');
[st, b] = await post('/profile/save', { handle: '@Alice', name: '  Alice  K.‮ ', bio: 'Night drives,\n\nsunrise clips.', lists: { [A1.id]: true, [A2.id]: true, [B1.id]: true } }, env, { token: alice });
check(st === 200 && b.profile.handle === 'alice' && b.profile.name === 'Alice K.' && b.profile.bio === 'Night drives, sunrise clips.' && b.profile.public === false,
  `saved as @${b.profile && b.profile.handle}, "${b.profile && b.profile.name}" (spaces and a direction mark cleaned), private`);
check(b.profile.listed === 2 && !one(env, 'SELECT 1 AS x FROM on_profile WHERE list = ?', B1.id), "two of Alice's playlists are on it; Bob's playlist in the list is ignored");
[st] = await get('/profile?handle=alice', env);
const [stBob] = await get('/profile?handle=alice', env, { token: bob });
const [stOwn, own] = await get('/profile?handle=alice', env, { token: alice });
check(st === 404 && stBob === 404 && stOwn === 200 && own.mine === true && own.public === false, 'private: 404 for everyone else, but Alice sees it (mine, not public)');
[st, b] = await get('/profile?handle=nobody', env);
check(st === 404 && /private/.test(b.error), 'a handle nobody has answers the same way as a private one');
[st, b] = await post('/profile/save', { handle: 'alice' }, env, { token: bob });
check(st === 409 && b.taken && b.field === 'handle', `someone else can't take it: "${b.error}"`);
b = (await get('/profile/check?handle=alice', env, { token: bob }))[1];
const mineToo = (await get('/profile/check?handle=alice', env, { token: alice }))[1];
check(b.free === false && mineToo.free === true, 'the check says taken to Bob, and free to Alice (it is hers)');
[st, b] = await post('/profile/save', { handle: 'alice', name: 'x'.repeat(31) }, env, { token: alice });
const [st2, b2] = await post('/profile/save', { handle: 'alice', bio: 'y'.repeat(161) }, env, { token: alice });
const [st3, b3] = await post('/profile/save', { handle: 'alice', bio: 'what the fuck' }, env, { token: alice });
check(st === 400 && b.field === 'name' && st2 === 400 && b2.field === 'bio' && st3 === 400 && /doesn't use/.test(b3.error),
  `names over 30 and bios over 160 characters, and blocked words, are turned down: "${b.error}", "${b2.error}", "${b3.error}"`);
[st, b] = await post('/profile/save', { handle: 'alice', name: '🌙 Alice 🎧' }, env, { token: alice });
check(st === 200 && b.profile.name === '🌙 Alice 🎧' && b.profile.bio === '' && b.profile.public === false, 'emoji are fine in a name; fields left out are emptied, not kept (the form sends them all)');
await post('/profile/save', { handle: 'alice', name: 'Alice K.', bio: 'Night drives, sunrise clips.' }, env, { token: alice });

console.log('\n### Public');
[st, b] = await post('/profile/save', { handle: 'alice', name: 'Alice K.', bio: 'Night drives, sunrise clips.', public: true }, env, { token: alice });
check(st === 200 && b.profile.public === true, 'made public');
[st, b] = await get('/profile?handle=ALICE', env);
check(st === 200 && b.handle === 'alice' && b.name === 'Alice K.' && b.mine === false && b.playlists.length === 2 && b.codes.length === 0 && b.showCodes === false,
  `anyone sees it now: ${b.playlists.length} playlists, no codes (that's off)`);
const p0 = b.playlists[0];
check(p0.items && p0.labels.en && p0.pinned === undefined && p0.crate === undefined && p0.listed === undefined && p0.mine === false,
  'its playlists come with songs and labels, but not how Alice keeps them (crates stay hers)');
check(b.playlists.map(p => p.id).join() === [A2.id, A1.id].join(), 'newest changed first while none is pinned');
await post('/playlist/shelf', { id: A1.id, pinned: true }, env, { token: alice });
[, b] = await get('/profile?handle=alice', env);
check(b.playlists[0].id === A1.id && b.playlists[0].featured === true && b.playlists[1].featured === false, 'a pinned playlist comes first, marked featured');

console.log('\n### One playlist at a time, from its sheet');
[st, b] = await post('/playlist/shelf', { id: A3.id, listed: true }, env, { token: alice });
check(st === 200 && b.listed === true && b.pinned === false, '/playlist/shelf { listed: true } puts it on the profile');
let [, mine] = await get('/playlists/mine', env, { token: alice });
check(mine.playlists.filter(p => p.listed).length === 3 && mine.playlists.every(p => typeof p.listed === 'boolean'), 'your playlists say which ones are on your profile');
[st, b] = await post('/playlist/shelf', { id: A3.id, listed: false }, env, { token: alice });
const [stX] = await post('/playlist/shelf', { id: A1.id, listed: false }, env, { token: bob });
check(st === 200 && b.listed === false && stX === 403, "taken off again; Bob can't touch Alice's");
[st, b] = await get('/playlist?id=' + A1.id, env);
check(st === 200 && b.listed === undefined, 'a playlist link never says whether it is on a profile');
await post('/playlist/delete', { id: A2.id }, env, { token: alice });
[, b] = await get('/profile?handle=alice', env);
check(b.playlists.map(p => p.id).join() === A1.id, 'a deleted playlist leaves the profile');
await post('/playlist/restore', { id: A2.id }, env, { token: alice });
[, b] = await get('/profile?handle=alice', env);
check(b.playlists.length === 2, '…and comes back with it when restored');
[st, b] = await post('/profile/save', { handle: 'alice', lists: Object.fromEntries(Array.from({ length: 91 }, (_, i) => [`a${i}b`, true])) }, env, { token: alice });
check(st === 400 && b.field === 'lists', `at most 90 playlist changes in one save: "${b.error}"`);

console.log('\n### Codes you named');
const [, csug] = await post('/suggest', { type: 'track', id: ID1 }, env);
await post('/claim', { type: 'track', id: ID1, zh: { code: csug.zh.code, chars: csug.zh.chars, why: csug.zh.why } }, env, { token: alice, ip: '7.7.7.7' });
[, b] = await get('/profile?handle=alice', env);
check(b.codes.length === 0, 'codes stay off the profile until Alice shows them');
await post('/profile/save', { handle: 'alice', name: 'Alice K.', bio: 'Night drives, sunrise clips.', public: true, showCodes: true }, env, { token: alice });
[, b] = await get('/profile?handle=alice', env);
check(b.showCodes && b.codes.length === 1 && b.codes[0].code === csug.zh.code && b.codes[0].track === ID1, `then they show: ${b.codes.map(c => c.code).join(' ')}`);

console.log('\n### A new handle');
[st, b] = await post('/profile/save', { handle: 'alice.k', name: 'Alice K.', public: true, showCodes: true }, env, { token: alice });
check(st === 200 && b.profile.handle === 'alice.k' && b.profile.handleChangesLeft === 2, `changed to @alice.k (${b.profile && b.profile.handleChangesLeft} changes left today)`);
[st, b] = await get('/profile?handle=alice', env);
check(st === 200 && b.moved === 'alice.k', 'the old handle points to the new one');
[st, b] = await post('/profile/save', { handle: 'alice' }, env, { token: bob });
const bobCheck = (await get('/profile/check?handle=alice', env, { token: bob }))[1];
check(st === 409 && bobCheck.free === false, 'and nobody else can take it for 30 days');
env.DB.sql.prepare("UPDATE old_handles SET until = ? WHERE handle = 'alice'").run(Date.now() - 1000);
check((await get('/profile/check?handle=alice', env, { token: bob }))[1].free === true && (await get('/profile?handle=alice', env))[0] === 404, 'after that it is free again, and no longer points anywhere');
env.DB.sql.prepare("UPDATE old_handles SET until = ? WHERE handle = 'alice'").run(Date.now() + 1e6);
[st, b] = await post('/profile/save', { handle: 'alice', name: 'Alice K.', public: true }, env, { token: alice });
check(st === 200 && b.profile.handle === 'alice' && !one(env, "SELECT 1 AS x FROM old_handles WHERE handle = 'alice'") && b.profile.handleChangesLeft === 1,
  'Alice can take her old handle back while it is kept for her');
await post('/profile/save', { handle: 'alice.k2', public: true }, env, { token: alice });
[st, b] = await post('/profile/save', { handle: 'alice.k3', public: true }, env, { token: alice });
check(st === 429 && b.field === 'handle', `${3} handle changes a day: "${b.error}"`);
[st, b] = await post('/profile/save', { handle: 'alice.k2', name: 'Still Alice', public: true }, env, { token: alice });
check(st === 200 && b.profile.name === 'Still Alice', 'other changes still save when no handle changes are left');
[st, b] = await post('/profile/save', { handle: 'bobby', name: 'Bob', public: false }, env, { token: bob });
await post('/profile/save', { handle: 'bobby2', public: false }, env, { token: bob });
[st, b] = await get('/profile?handle=bobby', env);
check(st === 404, "a private profile's old handle doesn't say where it went");

console.log('\n### The spotiky.com/@name page and its preview card');
const PAGE = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const spotifyFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://spotiky.com/')) return new Response(PAGE, { status: new URL(url).pathname === '/' ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return spotifyFetch(input, init);
};
const DISCORD = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
const page = async (path, ua = DISCORD) => {
  const r = await worker.fetch(new Request('https://spotiky.com' + path, { headers: { 'User-Agent': ua } }), env, { waitUntil() {}, passThroughOnException() {} });
  return { status: r.status, text: r.status === 302 ? '' : await r.text(), location: r.headers.get('location') };
};
const meta = (html, k) => { const m = html.match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`)); return m && m[1].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); };
let r = await page('/@alice.k2');
check(r.status === 200 && meta(r.text, 'og:title') === 'Still Alice (@alice.k2)' && meta(r.text, 'og:type') === 'profile' && meta(r.text, 'og:description') === '2 playlists on Spotiky',
  `a public profile's page: 200, "${meta(r.text, 'og:title')}", "${meta(r.text, 'og:description')}"`);
check(meta(r.text, 'og:image') === 'https://i.scdn.co/x' && /<title>Still Alice \(@alice\.k2\) · Spotiky<\/title>/.test(r.text), "the first featured playlist's first cover, and the page title");
const oe = await worker.fetch(new Request('https://spotiky.com/oembed?url=' + encodeURIComponent('https://spotiky.com/@alice.k2'), { headers: { 'User-Agent': DISCORD } }), env);
const oej = await oe.json();
check(oe.status === 200 && oej.author_name === '@alice.k2 · 2 playlists', `its oEmbed answer gives Discord the handle line: "${oej.author_name}"`);
await post('/profile/save', { handle: 'alice.k2', name: 'Still Alice', bio: 'Clips & "quotes" <3', public: true }, env, { token: alice });
r = await page('/@Alice.K2/');
check(r.status === 200 && meta(r.text, 'og:description') === 'Clips & "quotes" <3' && !/<3"/.test(r.text.split('</head>')[0].replace(/content="[^"]*"/g, '')), 'a bio becomes the description, escaped');
r = await page('/@bobby2');
check(r.status === 404 && meta(r.text, 'og:type') !== 'profile' && !/bobby|Bob/.test(r.text.split('</head>')[0]), "a private profile's page stays a 404 with the home page's own tags: nothing about Bob");
r = await page('/@alice.k');
check(r.status === 302 && r.location === 'https://spotiky.com/@alice.k2', `an old handle's page sends people on: ${r.location}`);
r = await page('/@nobody-here');
check(r.status === 404, 'not a handle -> the page as GitHub sends it');
T.done();
