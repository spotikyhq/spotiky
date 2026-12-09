// Picks and trending. POST /pick is a listener saying "this is its best part" (two near the same
// spot make it the song's best part for everyone). GET /trending ranks songs by listeners, one a
// day for a song, over a week or a month: everywhere, on one kind of chart, or in one country,
// with the weeks and months before. spotiky.com/charts/trending… has a link preview.
import { readFileSync } from 'node:fs';
import { resend, goodAnswer, fakeAI, newEnv, post, get, one, all, T, worker, SONGS, ID1, ID2, ID3 } from './fakes.mjs';
const check = T.check.bind(T);
const SECRETS = { PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', RESEND_API_KEY: 're_test_key' };
const lastCode = () => (resend.sent[resend.sent.length - 1].text.match(/\b(\d{6})\b/) || [])[1];
async function signIn(env, email, ip) {
  await post('/auth/start', { email }, env, { ip });
  const [, b] = await post('/auth/verify', { email, code: lastCode() }, env);
  return b.token;
}
const env = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]) });
const DAY = 86400000, dayOf = ms => new Date(ms).toISOString().slice(0, 10);
// a visitor in a country plays songs on a kind of page
const plays = (country, ip, k, t) => worker.fetch(new Request('https://w.dev/seen', { method: 'POST',
  headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...(country ? { 'CF-IPCountry': country } : {}) }, body: JSON.stringify({ e: 'plays', k, t }) }), env);
const seed = (day, track, ctx, country, n) => env.DB.sql.prepare('INSERT INTO play_days (day, track, ctx, country, n) VALUES (?, ?, ?, ?, ?)').run(day, track, ctx, country, n);
const list = r => r.items.map(i => `${i.id === ID1 ? 'A' : i.id === ID2 ? 'B' : i.id === ID3 ? 'C' : '?'}${i.listeners}`).join(' ');

console.log('### Listeners, by song, place and country');
let [st, r] = await get('/genre/status', env);
check(r.trending === false, 'nothing played yet: nothing trending');
[st, r] = await get('/trending', env);
check(st === 200 && r.in === 'all' && r.span === 'week' && r.items.length === 0 && r.current && r.periods.length === 0 && !r.earlier && !r.later, 'and an empty chart for this week');
check(/^\d{4}-W\d{2}$/.test(r.at) && new Date(r.from + 'T00:00:00Z').getUTCDay() === 1 && Date.parse(r.to) - Date.parse(r.from) === 6 * DAY && r.from <= dayOf(Date.now()) && dayOf(Date.now()) <= r.to,
  `a week runs Monday to Sunday: ${r.at} is ${r.from} to ${r.to}`);
const week = r;
await get('/?id=' + ID1, env); await get('/?id=' + ID2, env);   // their names are known; the third song's isn't
await plays('CA', '1.0.0.1', 'genre:k-pop', [ID1, ID2]);
await plays('CA', '1.0.0.2', 'genre:k-pop', [ID1]);
await plays('US', '1.0.0.3', 'tag:nightcore', [ID1, ID3]);
await plays('US', '1.0.0.3', 'genre:k-pop', [ID1]);        // the same listener again today
await plays('JP', '1.0.0.4', 'trending', [ID2]);           // played from the trending page
await plays(null, '1.0.0.5', 'list', [ID2]);               // no country known
[st, r] = await get('/trending', env);
check(list(r) === 'A3 B2 C1' && r.items.map(i => i.rank).join() === '1,2,3', `everywhere, by listeners: ${list(r)} (a listener once a day for a song; plays on the trending page left out)`);
check(r.items[0].title === 'Blinding Lights' && r.items[0].artist === 'The Weeknd' && r.items[2].title === null, 'with the names Spotiky knows');
check(r.compared === false && r.items.every(i => i.was === null) && r.periods.length === 1 && r.periods[0].id === week.at, 'nothing to compare with yet; one week of history');
check(r.kinds.join() === 'genre:k-pop,tag:nightcore' && r.countries.join() === 'ca,us', `places with something to rank: ${r.kinds.join(', ')}; ${r.countries.join(', ')}`);
[st, r] = await get('/trending?in=genre:k-pop', env);
check(list(r) === 'A2 B1', `on one kind of chart: ${list(r)}`);
[st, r] = await get('/trending?in=country:us', env);
check(list(r) === 'A1 C1', `by listeners in one country: ${list(r)}`);
[st, r] = await get('/trending?in=country:jp', env);
check(st === 200 && r.items.length === 0, 'a country whose only plays were on the trending page has none');
[st, r] = await get('/trending?span=month', env);
check(list(r) === 'A3 B2 C1' && /^\d{4}-\d{2}$/.test(r.at) && r.from.endsWith('-01') && r.current, `this month: ${r.at}, ${r.from} to ${r.to}`);
check((await get('/genre/status', env))[1].trending === true, 'the charts page is told there is something trending');
const [, , hd] = await get('/trending', env);
check(/max-age=300/.test(hd.get('Cache-Control') || ''), 'kept five minutes');

console.log('### The weeks and months before');
const lastWeek = dayOf(Date.parse(week.from) - 3 * DAY);
seed(lastWeek, ID2, 'genre:k-pop', 'CA', 5); seed(lastWeek, ID3, 'genre:k-pop', 'CA', 2); seed(lastWeek, ID1, 'genre:k-pop', 'CA', 1);
[st, r] = await get('/trending', env);
check(r.compared && r.items.map(i => i.was).join() === '3,1,2', `each song's place the week before: ${r.items.map(i => `#${i.rank} was #${i.was}`).join(', ')}`);
check(r.periods.length === 2 && r.earlier === r.periods[1].id && r.later === null, `history: ${r.periods.map(p => p.id).join(', ')}`);
const before = r.earlier;
[st, r] = await get('/trending?at=' + before, env);
check(list(r) === 'B5 C2 A1' && r.current === false && r.later === week.at && r.earlier === null && r.compared === false && r.to < week.from, `the week before, by its name (${before}): ${list(r)}`);
[st, r] = await get('/trending?span=month&in=tag:old', env);
const lastMonth = dayOf(Date.parse(r.from) - 2 * DAY);
seed(lastMonth, ID3, 'tag:old', 'CA', 4);
[st, r] = await get('/trending?span=month&in=tag:old', env);
check(r.items.length === 0 && r.periods.length === 1 && r.earlier === lastMonth.slice(0, 7), 'a chart with nothing this month still shows its earlier months');
[st, r] = await get('/trending?span=month&in=tag:old&at=' + lastMonth.slice(0, 7), env);
check(list(r) === 'C4' && r.from === lastMonth.slice(0, 8) + '01' && r.to >= lastMonth && r.to.slice(0, 7) === lastMonth.slice(0, 7) && !r.current, `and opens them: ${r.at} ${list(r)}`);
for (const [id, from, to] of [['2026-W50', '2026-12-07', '2026-12-13'], ['2021-W01', '2021-01-04', '2021-01-10'], ['2020-W53', '2020-12-28', '2021-01-03'], ['2027-w01', '2027-01-04', '2027-01-10']]) {
  [st, r] = await get('/trending?at=' + id, env);
  check(st === 200 && r.from === from && r.to === to && r.at === id.toUpperCase(), `${id} is ${from} to ${to}`);
}
for (const [q, why] of [['at=2021-W53', 'a week its year doesn’t have'], ['at=2026-13&span=month', 'a 13th month'], ['at=2026-12', 'a month asked of the weeks'], ['in=list', 'a place that isn’t a chart'],
  ['in=Genre%3A%3Cb%3E', 'an odd place'], ['at=last', 'an odd period']]) {
  [st] = await get('/trending?' + q, env);
  check(st === 400, `${why}: 400`);
}
for (let i = 0; i < 60; i++) seed(dayOf(Date.now()), ('M' + String(i).padStart(3, '0')).padEnd(22, 'm'), 'tag:many', 'CA', 60 - i);
[st, r] = await get('/trending?in=tag:many', env);
check(r.items.length === 50 && r.items[0].listeners === 60 && r.items[49].rank === 50, 'the top 50');

console.log('### Picks');
for (const [body, why] of [[{}, 'nothing'], [{ track: 'nope', start: 5 }, 'not a song'], [{ track: ID3, start: -1 }, 'a start before the song'], [{ track: ID3, start: 1.5 }, 'half a second'],
  [{ track: ID3, start: 50, end: 50 }, 'an end that isn’t after the start'], [{ track: ID3, start: 0, end: 700 }, 'eleven minutes']]) {
  [st] = await post('/pick', body, env, { ip: '5.5.5.9' });
  check(st === 400, `${why}: 400`);
}
[st, r] = await post('/pick', { track: ID3, start: 100, end: 125 }, env, { ip: '5.5.5.1' });
let votes = all(env, 'SELECT * FROM clip_votes WHERE track = ?', ID3);
check(st === 200 && r.ok && r.people === 1 && r.best.start === 100 && votes.length === 1 && votes[0].list === 'pick:' + votes[0].who && /^ip:[0-9a-f]{64}$/.test(votes[0].who) && votes[0].auto === 0,
  'a listener’s pick is kept, by a scrambled key and not their address');
[st, r] = await get('/hook?id=' + ID3, env);
check(r.from === 'people' && r.start === 100 && r.end === 125 && r.people === 1, 'one pick beats a guess');
[st, r] = await post('/pick', { track: ID3, start: 102 }, env, { ip: '5.5.5.2' });
check(r.people === 2 && one(env, 'SELECT "end" AS e FROM clip_votes WHERE track = ? AND start = 102', ID3).e === 124, 'a second listener near the same spot: 2 people (no end given: 22 seconds)');
[st, r] = await get(`/songs?hooks=1&ids=${ID3}`, env);
check(r.hooks[ID3].from === 'people' && r.hooks[ID3].people === 2 && r.hooks[ID3].start === 100, 'and that is the song’s best part for everyone, in one answer with its name');
[st, r] = await post('/pick', { track: ID3, start: 200, end: 220 }, env, { ip: '5.5.5.1' });
votes = all(env, 'SELECT * FROM clip_votes WHERE track = ? ORDER BY start', ID3);
check(r.people === 1 && r.best.start === 102 && votes.length === 2 && votes[1].start === 200, 'picking again moves your pick: one a person for a song');
const alice = await signIn(env, 'alice@example.com', '6.6.6.1');
[st, r] = await post('/pick', { track: ID2, start: 30, end: 50 }, env, { token: alice, ip: '6.6.6.1' });
const mine = one(env, 'SELECT * FROM clip_votes WHERE track = ?', ID2);
check(st === 200 && !mine.who.startsWith('ip:') && mine.list === 'pick:' + mine.who, 'signed in, the pick is your account’s');
const labels = (await post('/playlist/suggest', { items: `${ID1},${ID2}$31-52` }, env))[1].labels;
await post('/playlist/save', { items: `${ID1},${ID2}$31-52`, labels }, env, { token: alice });
[st, r] = await get('/hook?id=' + ID2, env);
check(all(env, 'SELECT * FROM clip_votes WHERE track = ?', ID2).length === 2 && r.people === 1, 'and your pick and your own playlist’s clip count as one person');
let last;
for (let i = 0; i < 42; i++) [last] = await post('/pick', { track: ID1, start: 10 + i }, env, { ip: '5.5.5.7' });
check(last === 429, `40 picks an hour from one place (the 42nd: ${last})`);

console.log('### Link previews');
const PAGE = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
const sitesFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith('https://spotiky.com/')) return new Response(PAGE, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return sitesFetch(input, init);
};
async function page(path) {
  const res = await worker.fetch(new Request('https://spotiky.com' + path, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)' } }), env, { waitUntil() {}, passThroughOnException() {} });
  const html = await res.text();
  return { status: res.status, title: ((html.split(/<\/head>/i)[0].match(/<meta (?:property|name)="og:title" content="([^"]*)"/) || [])[1] || '') };
}
for (const path of ['/charts/trending', '/charts/trending/month', '/charts/trending/genre/k-pop/2026-w50']) {
  const p = await page(path);
  check(p.status === 200 && p.title === 'Trending on Spotiky', `${path}: "${p.title}"`);
}

T.done();
