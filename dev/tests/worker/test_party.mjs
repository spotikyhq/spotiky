// Long playlists, songs in one answer, and counting what gets used. A playlist of up to 5,000
// songs saves (the clips its page filled in are remembered in one row, not one a song);
// GET /songs answers for many songs at once from what earlier look-ups kept; POST /seen and
// GET /stats count pages opened and songs played, never people.
import { resend, goodAnswer, fakeAI, newEnv, post, get, one, all, T, SONGS, ID1, ID2 } from './fakes.mjs';
const check = T.check.bind(T);
const SECRETS = { PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', RESEND_API_KEY: 're_test_key' };
const lastCode = () => (resend.sent[resend.sent.length - 1].text.match(/\b(\d{6})\b/) || [])[1];
async function signIn(env, email, ip) {
  await post('/auth/start', { email }, env, { ip });
  const [, b] = await post('/auth/verify', { email, code: lastCode() }, env);
  return b.token;
}
const env = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]) });
const DAYS = 86400000;

console.log('### Songs in one answer');
let [st, r, hd] = await get(`/songs?ids=${ID1},${ID2}`, env);
check(st === 200 && !Object.keys(r.songs).length && r.missing.join() === `${ID1},${ID2}`, 'nothing known yet: both songs are named as missing');
[st, r] = await get('/?id=' + ID1, env);
const kept = one(env, 'SELECT * FROM songs WHERE id = ?', ID1);
check(st === 200 && r.name === 'Blinding Lights' && kept && kept.title === 'Blinding Lights' && kept.artist === 'The Weeknd' && kept.image, 'a song looked up by itself is kept: name, artist and cover');
[st, r, hd] = await get(`/songs?ids=${ID1},${ID2}`, env);
check(r.songs[ID1].name === 'Blinding Lights' && r.songs[ID1].artist === 'The Weeknd' && r.songs[ID1].image === kept.image && r.missing.join() === ID2, 'then it comes with the others, and the rest are named as missing');
check(/max-age=300/.test(hd.get('Cache-Control') || '') && !Object.keys(r.hooks).length, 'browsers keep the answer five minutes; no best parts unless asked');
for (const [q, why] of [['', 'no songs'], ['ids=' + Array.from({ length: 61 }, (_, i) => String(i).padStart(22, 'x')).join(','), '61 songs'], ['ids=nope', 'not a song ID']]) {
  [st] = await get('/songs?' + q, env);
  check(st === 400, `${why}: 400`);
}
env.DB.sql.prepare('UPDATE songs SET checked = ? WHERE id = ?').run(Date.now() - 91 * DAYS, ID1);
[st, r] = await get(`/songs?ids=${ID1}`, env);
check(r.missing.join() === ID1, 'after 90 days a song is looked up again');
await get('/?id=' + ID1, env);

console.log('### Best parts with them');
[st, r] = await get('/hook?id=' + ID1, env);
const guess = r;
check(st === 200 && guess.from === 'guess', `a best part found the usual way (a ${guess.from}, ${guess.start}–${guess.end})`);
[st, r] = await get(`/songs?hooks=1&ids=${ID1},${ID2}`, env);
check(r.hooks[ID1] && r.hooks[ID1].start === guess.start && r.hooks[ID1].end === guess.end && r.hooks[ID1].from === 'guess' && !r.hooks[ID2], 'comes with the songs next time; a song without one has none');
const vote = (list, track, start, end, who, auto = 0) =>
  env.DB.sql.prepare('INSERT INTO clip_votes (list, track, start, "end", who, auto, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(list, track, start, end, who, auto, Date.now());
vote('l1', ID1, 61, 80, 'ann');
[st, r] = await get(`/songs?hooks=1&ids=${ID1}`, env);
check(r.hooks[ID1].from === 'people' && r.hooks[ID1].start === 61 && r.hooks[ID1].people === 1, 'one person’s clip beats a guess');
vote('l1', ID2, 30, 50, 'ann'); vote('l2', ID2, 32, 55, 'bob'); vote('l3', ID2, 100, 120, 'cat', 1);
[st, r] = await get(`/songs?hooks=1&ids=${ID2}`, env);
check(r.hooks[ID2] && r.hooks[ID2].from === 'people' && r.hooks[ID2].people === 2 && r.hooks[ID2].start === 30, 'two people’s clips make a best part with no look-up (times a page filled in don’t count)');
const viaHook = (await get('/hook?id=' + ID2, env))[1];
check(viaHook.start === r.hooks[ID2].start && viaHook.end === r.hooks[ID2].end && viaHook.from === 'people', 'the same answer GET /hook gives');
env.DB.sql.prepare('UPDATE hooks SET checked = ? WHERE track = ?').run(Date.now() - 15 * DAYS, ID1);
env.DB.sql.prepare('DELETE FROM clip_votes WHERE track = ?').run(ID1);
[st, r] = await get(`/songs?hooks=1&ids=${ID1}`, env);
check(!r.hooks[ID1], 'a guess older than two weeks is left for a fresh look-up');

console.log('### Long playlists');
const lid = i => ('L' + String(i).padStart(4, '0')).padEnd(22, 'x');
for (let i = 0; i < 8; i++) SONGS[lid(i)] = [`Long Song ${i}`, 'Band'];
const clips = (n, change = {}) => Array.from({ length: n }, (_, i) => `${lid(i)}$${change[i] || 10 + i}-${400 + i}`).join(',');
const sug = await post('/playlist/suggest', { items: clips(600) }, env);
const labels = sug[1].labels;
check(sug[0] === 200 && labels && Object.keys(labels).length > 0, 'a playlist of 600 songs gets labels (named from its first songs)');
const auto = Array.from({ length: 600 }, (_, i) => i).filter(i => i % 100 !== 7);   // the page filled in all but six
let [s1, saved] = await post('/playlist/save', { items: clips(600), labels, auto }, env);
const songsIn = id => one(env, 'SELECT items FROM playlists WHERE id = ?', id).items.split(',').length;
check(s1 === 200 && saved.id && songsIn(saved.id) === 600, 'and saves');
let votes = all(env, 'SELECT * FROM clip_votes WHERE list = ? ORDER BY track', saved.id);
check(votes.length === 6 && votes.every(v => v.auto === 0) && votes[0].track === lid(7), `only the 6 clips someone set are kept as picks (${votes.length} rows)`);
let memo = one(env, 'SELECT clips FROM list_auto WHERE list = ?', saved.id);
check(memo && memo.clips.split(',').length === 594 && memo.clips.startsWith(`${lid(0)}$10-400,`), 'the 594 the page filled in are remembered in one row');
[st, r] = await get('/playlist?id=' + saved.id, env);
check(st === 200 && r.items.split(',').length === 600, 'it opens again whole');

const alice = await signIn(env, 'alice@example.com', '1.1.1.1');
const [, mine] = await post('/playlist/save', { items: clips(600), labels, auto }, env, { token: alice });
check(mine.mine && all(env, 'SELECT * FROM clip_votes WHERE list = ?', mine.id).length === 6, 'your own long playlist: the same');
// saved again from a browser that doesn't know which times were the page's, with one clip moved
let [s2] = await post('/playlist/save', { edit: mine.id, items: clips(600, { 3: 99 }) }, env, { token: alice });
votes = all(env, 'SELECT * FROM clip_votes WHERE list = ? ORDER BY track', mine.id);
memo = one(env, 'SELECT clips FROM list_auto WHERE list = ?', mine.id);
check(s2 === 200 && votes.length === 7 && votes.some(v => v.track === lid(3) && v.start === 99) && memo.clips.split(',').length === 593,
  `saved again without saying which were the page's: they still are, and the one clip that moved is a pick (${votes.length} picks, ${memo.clips.split(',').length} remembered)`);
[s2] = await post('/playlist/save', { edit: mine.id, items: clips(100, { 3: 99 }) }, env, { token: alice });
votes = all(env, 'SELECT * FROM clip_votes WHERE list = ?', mine.id);
check(s2 === 200 && votes.length === 100 && votes.filter(v => !v.auto).length === 2 && !one(env, 'SELECT clips FROM list_auto WHERE list = ?', mine.id),
  'cut down to 100 songs: kept clip by clip again, the page’s still the page’s');
const bare = n => Array.from({ length: n }, (_, i) => lid(i)).join(',');
[st, r] = await post('/playlist/save', { items: bare(5000), labels }, env);
check(st === 200 && songsIn(r.id) === 5000, 'a playlist holds 5,000 songs');
[st] = await post('/playlist/save', { items: bare(5001), labels }, env);
check(st === 400, 'and no more: 5,001 is turned down');

console.log('### Counting what gets used');
[st, r] = await post('/seen', { e: 'view', k: 'genre:k-pop', r: 'discord.com' }, env, { ip: '9.9.9.1' });
check(st === 200 && r.ok === true, 'a page opened');
await post('/seen', { e: 'view', k: 'genre:k-pop', r: 'discord.com' }, env, { ip: '9.9.9.2' });
await post('/seen', { e: 'view', k: 'home', r: 'evil.com/<script>' }, env, { ip: '9.9.9.2' });
let row = one(env, "SELECT * FROM stat_days WHERE what = 'view' AND key = 'genre:k-pop'");
check(row && row.n === 2 && row.ref === 'discord.com' && row.country === 'XX' && /^\d{4}-\d\d-\d\d$/.test(row.day), 'counted by day, kind of page, country and the site they came from: one row, counting 2');
check(Object.keys(row).sort().join() === 'country,day,key,n,ref,what', 'nothing about the visitor is kept: ' + Object.keys(row).sort().join(', '));
check(one(env, "SELECT ref FROM stat_days WHERE key = 'home'").ref === '', 'a referrer that isn’t a plain site name is dropped');
await post('/seen', { e: 'plays', k: 'genre:k-pop', t: [ID1, ID2, ID1, 'bad'] }, env, { ip: '9.9.9.1' });
await post('/seen', { e: 'plays', k: 'list', t: [ID1] }, env, { ip: '9.9.9.1' });   // the same listener, the same day
await post('/seen', { e: 'plays', k: 'list', t: [ID1] }, env, { ip: '9.9.9.2' });
const heard = ctx => (one(env, 'SELECT n FROM play_days WHERE track = ? AND ctx = ?', ID1, ctx) || {}).n;
check(heard('genre:k-pop') === 1 && heard('list') === 1 && one(env, "SELECT n FROM stat_days WHERE what = 'songs' AND key = 'list'").n === 2,
  'songs that played: every play is counted, and a listener once a day for a song');
const marks = all(env, 'SELECT * FROM play_marks');
check(marks.length === 3 && marks.every(m => /^[0-9a-f]{64}$/.test(m.mark) && Object.keys(m).sort().join() === 'day,mark'), 'told apart by scrambled marks, not addresses');
await post('/seen', { e: 'did', k: 'list', w: 'save' }, env);
check(one(env, "SELECT n FROM stat_days WHERE what = 'did:save'").n === 1, 'and things done, like saving');
const before = all(env, 'SELECT * FROM stat_days').length;
for (const body of [{ e: 'view', k: 'Bad Kind!' }, { e: 'did', k: 'list', w: 'hack' }, { e: 'plays', k: 'list', t: ['x'] }, { e: 'other', k: 'home' }, 'text', null]) {
  [st, r] = await post('/seen', body, env);
  if (st !== 200 || r.ok !== false) check(false, `${JSON.stringify(body)} should be ignored`);
}
check(all(env, 'SELECT * FROM stat_days').length === before, 'anything else is ignored');
let last;
for (let i = 0; i < 245; i++) [last] = await post('/seen', { e: 'view', k: 'home' }, env, { ip: '7.7.7.7' });
check(last === 429, `one visitor can send 240 an hour (the 245th: ${last})`);

[st, r] = await get('/stats?days=7', env);
check(st === 200 && r.days === 7 && r.byKind['genre:k-pop'].view === 2 && r.byKind['genre:k-pop'].songs === 2 && r.byKind.list['did:save'] === 1, 'GET /stats: views, songs and things done by kind of page');
check(r.byRef.find(x => x.ref === 'discord.com').views === 2 && r.byRef.some(x => x.ref === 'direct') && r.byCountry[0].country === 'XX', 'where visitors came from, and their countries');
const day = Object.keys(r.byDay)[0];
check(Object.keys(r.byDay).length === 1 && r.byDay[day].view >= 240 && r.byDay[day].songs === 4, `by day: ${day} ${JSON.stringify(r.byDay[day])}`);
check(r.topSongs[0].id === ID1 && r.topSongs[0].listeners === 2 && r.topSongs[0].title === 'Blinding Lights' && r.topSongs[1].listeners === 1, 'the songs with the most listeners, with their names');
check(r.totals.playlists >= 3 && r.totals.songs >= 1 && r.totals.bestParts >= 1 && r.totals.songsPeoplePicked >= 1, `totals: ${JSON.stringify(r.totals)}`);
const locked = await newEnv({ ...SECRETS, STATS_KEY: 'k3y' });
check((await get('/stats', locked))[0] === 403 && (await get('/stats?key=nope', locked))[0] === 403 && (await get('/stats?key=k3y', locked))[0] === 200, 'with STATS_KEY set, the counts need the key');

console.log('### A database from before these');
for (const t of ['songs', 'list_auto', 'stat_days', 'play_days', 'play_marks']) env.DB.sql.exec(`DROP TABLE ${t}`);
[st] = await get(`/songs?ids=${ID1}`, env);
[, r] = await post('/seen', { e: 'view', k: 'home' }, env);
check(st === 200 && r.ok === true, 'the tables are made when first needed');
env.DB.sql.exec('DROP TABLE songs'); env.DB.sql.exec('DROP TABLE list_auto');
await get('/?id=' + ID2, env);
[st, r] = await post('/playlist/save', { items: `${ID1}$5-25,${ID2}$7-30`, labels }, env);
check(one(env, 'SELECT title FROM songs WHERE id = ?', ID2).title === 'Ocean Eyes' && st === 200 && all(env, 'SELECT * FROM clip_votes WHERE list = ?', r.id).length === 2,
  'also by a song look-up and by saving a playlist');

T.done();
