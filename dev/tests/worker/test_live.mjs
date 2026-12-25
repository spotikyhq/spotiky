// Live rooms: a host opens one, people send songs with the part they want, the host plays them.
// Opening (any song, or one artist's, album's or playlist's), sending, what comes first, the host's
// controls, songs from the host's Twitch chat, limits, what's kept, and the previews of its links.
import { readFileSync } from 'node:fs';
import { newEnv, post, get, one, all, T, worker, SONGS, PAGES } from './fakes.mjs';
import { everything } from './d1.mjs';
const check = T.check.bind(T);

const sid = n => ('LIVE' + String(n).padStart(3, '0')).padEnd(22, 'v');
for (let i = 0; i < 400; i++) SONGS[sid(i)] = [`Song ${i}`, `Artist ${i % 7}`];
const page = e => `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: e } } } } })}</script></body></html>`;
const ARTIST = 'R'.repeat(21) + '5', EMPTY = 'E'.repeat(21) + '5';
PAGES[ARTIST] = page({ type: 'artist', name: 'Neon Tide', title: 'Neon Tide', subtitle: 'Top tracks',
  trackList: Array.from({ length: 10 }, (_, i) => ({ uri: `spotify:track:${sid(i)}`, title: `Song ${i}`, subtitle: 'Neon Tide', duration: 200000 + i * 1000 })),
  visualIdentity: { image: [{ url: 'https://image-cdn-fa.spotifycdn.com/image/ab6761610000e5ebaf20f7db5288bce9', maxWidth: 640 }] } });
PAGES[EMPTY] = page({ type: 'playlist', name: 'Nothing', title: 'Nothing', subtitle: 'x', trackList: [] });
const me = n => 'browser-number-' + String(n).padStart(4, '0');
const send = (env, code, who, n, more = {}, ip = '7.7.7.' + (who % 250)) => post('/live/send', { code, me: me(who), track: sid(n), start: 40, end: 62, ...more }, env, { ip });
const host = (env, room, body) => post('/live/host', { code: room.code, key: room.key, ...body }, env);
const line = r => r.songs.filter(s => s.asked).map(s => `${s.title}×${s.fans}`).join(' / ');

console.log('### Opening a room');
let env = await newEnv({ PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef' });
let [st, open] = await post('/live/open', { title: '  What should   I play tonight? ', from: 'any', per: 2 }, env);
const R = { code: open.code, key: open.key };
check(st === 200 && /^(?=.*[0-9])[0-9a-hjkmnp-tv-z]{4}$/.test(open.code) && open.key.length > 40, `a room with a four-character code (${open.code}) and a key for its host`);
check(open.room.title === 'What should I play tonight?' && open.room.open && open.room.from === 'any' && open.room.per === 2 && open.room.rev === 1 && open.room.now === null && !open.room.songs.length && !open.room.played.length, 'empty, open, and set up as asked');
check(!everything(env.DB).some(v => v.includes(open.key)) && one(env, 'SELECT key FROM rooms WHERE code = ?', open.code).key.length === 64, 'only a hash of the key is kept');
check((await post('/live/open', {}, env))[1].room.title === 'What should I play next?' && (await post('/live/open', {}, env))[1].room.per === 3, 'nothing filled in: a title and three songs each');
for (const [title, why] of [['visit spam.com now', /Leave links out/], ['what the fuck', /doesn't use/], ['x'.repeat(61), /60 characters/]]) {
  const [s, r] = await post('/live/open', { title }, env);
  check(s === 400 && r.field === 'title' && why.test(r.error), `a title like "${title.slice(0, 20)}…": "${r.error}"`);
}
check((await post('/live/open', { title: 'will.i.am or Dr.Dre?' }, env, { ip: '1.1.1.2' }))[0] === 200, 'names with dots in them are fine');
env.DB.sql.prepare('INSERT INTO songs (id, title, artist, image, duration, checked) VALUES (?, ?, ?, ?, ?, ?)').run(sid(3), 'Song 3', 'Neon Tide', 'https://i.scdn.co/image/three', 203, Date.now());
[st, open] = await post('/live/open', { title: 'Pick the encore', from: 'list', list: { type: 'artist', id: ARTIST } }, env);
const L = { code: open.code, key: open.key };
check(st === 200 && open.room.from === 'list' && open.room.list.name === 'Neon Tide' && open.room.songs.length === 10 && open.room.songs.every((s, i) => s.id === sid(i) && !s.asked && s.fans === 0) && open.room.waiting === 0,
  'only one artist’s songs: their top ten on offer, in order');
check(open.room.songs[3].image === 'https://i.scdn.co/image/three' && open.room.songs[0].duration === 200, 'with lengths, and covers Spotiky already knows');
[st, open] = await post('/live/open', { from: 'list' }, env);
check(st === 400 && open.field === 'list', `no list given: "${open.error}"`);
[st, open] = await post('/live/open', { from: 'list', list: { type: 'playlist', id: 'N'.repeat(22) } }, env);
check(st === 404 && /Is it public/.test(open.error), `a private playlist: "${open.error}"`);
[st, open] = await post('/live/open', { from: 'list', list: { type: 'playlist', id: EMPTY } }, env);
check(st === 404 && /no songs/.test(open.error), `an empty one: "${open.error}"`);
let last; for (let i = 0; i < 12; i++) last = await post('/live/open', { title: 'x' }, env, { ip: '5.5.5.5' });
check(last[0] === 429 && all(env, "SELECT code FROM rooms WHERE title = 'x'").length === 10, 'ten rooms an hour from one place');

console.log('### Sending songs');
let r;
[st, r] = await send(env, R.code, 1, 11, { name: ' Ana ' });
check(st === 200 && r.ok && r.place === 1 && r.left === 1 && !r.again && line(r.room) === 'Song 11×1' && r.room.songs[0].names.join() === 'Ana' && r.room.songs[0].artist === 'Artist 4' && r.room.songs[0].start === 40 && r.room.songs[0].end === 62,
  `Ana asks for a song at 0:40–1:02: it's first in line, and she can send ${r.left} more`);
check(r.room.rev === 2 && !!one(env, 'SELECT 1 AS yes FROM songs WHERE id = ?', sid(11)), 'the room has changed, and the song’s name and cover are known from now on');
[st, r] = await send(env, R.code, 2, 12);
[st, r] = await send(env, R.code, 3, 12, { name: 'Ben' });
check(line(r.room) === 'Song 12×2 / Song 11×1' && r.place === 1, `what more people ask for goes ahead: ${line(r.room)}`);
[st, r] = await send(env, R.code, 1, 13);
check(st === 200 && r.left === 0 && r.place === 3, 'Ana’s second');
[st, r] = await send(env, R.code, 1, 14);
check(st === 409 && r.full && /2 songs in line already/.test(r.error), `her third: "${r.error}"`);
[st, r] = await send(env, R.code, 1, 13, { start: 90, end: 110, picked: true });
check(st === 200 && r.again && r.left === 0 && r.room.songs.find(s => s.id === sid(13)).start === 90 && r.room.songs.find(s => s.id === sid(13)).fans === 1, 'the same song again: she changes its part, and still counts once');
for (const [who, start] of [[4, 100], [5, 101], [6, 30], [7, 102]]) [st, r] = await send(env, R.code, who, 12, { start, end: start + 20, picked: true, name: 'Fan ' + who });
const s12 = r.room.songs.find(s => s.id === sid(12));
check(s12.fans === 6 && s12.start === 101 && s12.end === 121 && JSON.stringify(s12.parts) === '[[101,121,3],[30,50,1]]', `the part most of them picked: ${JSON.stringify(s12.parts)}`);
check(s12.names.join() === 'Ben,Fan 4,Fan 5', `the first three names: ${s12.names.join(', ')}`);
check(one(env, "SELECT COUNT(*) AS n FROM clip_votes WHERE track = ? AND list LIKE 'pick:ip:%'", sid(12)).n === 4, 'parts picked by hand also teach Spotiky the song’s best part');
[st, r] = await get('/hook?id=' + sid(12), env);
check(r.from === 'people' && r.start === 101 && r.people === 3, 'which is where it starts from now on, everywhere');
[st, r] = await send(env, R.code, 8, 15, { start: 10, end: 400 });
check(r.room.songs.find(s => s.id === sid(15)).end === 100, 'a part is 90 seconds at most');
for (const [more, code, why] of [[{ start: 50, end: 50 }, 400, 'no length'], [{ start: 1.5, end: 9 }, 400, 'half seconds'], [{ track: 'nope' }, 400, 'not a song'], [{ track: 'Q'.repeat(22) }, 404, 'a song Spotify doesn’t know'],
  [{ me: 'short' }, 400, 'no browser text'], [{ name: 'bit.ly/x' }, 400, 'a link for a name'], [{ name: 'N1gger' }, 400, 'a slur for a name'], [{ name: 'x'.repeat(25) }, 400, 'a name that’s too long']]) {
  const [s, d] = await post('/live/send', { code: R.code, me: me(40), track: sid(16), start: 1, end: 9, ...more }, env, { ip: '8.8.8.8' });
  check(s === code && d.error, `${why}: ${s} "${d.error}"`);
}
check((await send(env, '9zz9', 1, 1))[0] === 404 && (await send(env, R.code.toUpperCase(), 9, 16))[0] === 200, 'a room that isn’t there: 404; a code in capitals works');
const kept = everything(env.DB);
check(!kept.some(v => v.includes('browser-number') || /7\.7\.7\./.test(v)), 'nobody’s browser text or address is kept');
[st, r] = await send(env, L.code, 1, 4);
check(st === 200 && r.room.songs[0].id === sid(4) && r.room.songs[0].asked && r.room.songs.filter(s => !s.asked).length === 9 && r.room.waiting === 1, 'on a list: the song asked for goes on top, the other nine stay on offer');
[st, r] = await send(env, L.code, 1, 30);
check(st === 400 && /room's list/.test(r.error), `another song: "${r.error}"`);
env.DB.sql.prepare('DELETE FROM sends').run();
let ok = 0; for (let i = 0; i < 905; i++) ok += (await send(env, L.code, 1000 + i, i % 10, {}, '6.6.6.6'))[0] === 200 ? 1 : 0;
check(ok === 900, `900 people an hour from one place can ask, so a venue's Wi-Fi isn't held up: ${ok}`);
[st, r] = await get(`/live/room?code=${L.code}`, env);
check(r.songs.reduce((n, s) => n + s.fans, 0) === 901 && r.songs.every(s => s.fans >= 90), `and every one of them counts: ${r.songs.map(s => s.fans).join(' ')}`);
[st, open] = await post('/live/open', {}, env, { ip: '9.1.1.1' });
ok = 0; for (let i = 0; i < 245; i++) ok += (await send(env, open.code, 5000 + i, 100 + i, {}, '6.6.6.7'))[0] === 200 ? 1 : 0;
check(ok === 240 && (await send(env, open.code, 9000, 100, {}, '6.6.6.7'))[0] === 200, `but 240 different songs at most (${ok}); more of them can still be asked for`);
[, r] = await get(`/live/room?code=${open.code}`, env);
check(r.songs.length === 100 && r.waiting === 240 && r.more === 140, 'a page gets the first hundred of a long line, and how many more there are');
env.DB.sql.prepare('DELETE FROM sends').run();
const crowd = await Promise.all(Array.from({ length: 40 }, (_, i) => send(env, open.code, 7000 + i, 399, { name: 'Fan ' + i }, '10.0.0.' + i)));
[, r] = await get(`/live/room?code=${open.code}`, env);
check(crowd.every(c => c[0] === 200) && r.songs[0].id === sid(399) && r.songs[0].fans === 40, `forty people sending one song at the same moment: ${r.songs[0].fans}`);

console.log('### Asking again costs one row');
[st, r] = await get(`/live/room?code=${R.code}`, env);
const rev = r.rev;
let h; [st, r, h] = await get(`/live/room?code=${R.code}&rev=${rev}`, env);
check(st === 200 && r.same === true && r.rev === rev && Math.abs(r.time - Date.now()) < 5000 && !r.songs && h.get('Cache-Control') === 'no-store', 'nothing changed: { same: true }');
await send(env, R.code, 20, 12);
[st, r] = await get(`/live/room?code=${R.code}&rev=${rev}`, env);
check(!r.same && r.rev === rev + 1 && r.songs.length > 3, 'a song later: the whole room again');
check((await get('/live/room?code=nope', env))[0] === 404 && (await get('/live/room', env))[1].gone === true, 'no such room');

let reads = 0;
const prepare = env.DB.prepare.bind(env.DB);
env.DB.prepare = sql => { if (/FROM room_songs/.test(sql)) reads++; return prepare(sql); };
for (let i = 0; i < 5; i++) await get(`/live/room?code=${R.code}`, env);
env.DB.prepare = prepare;
check(reads === 0, 'a crowd opening the room reads the answer kept with it, not every song in it');

console.log('### The host');
[st, r] = await post('/live/host', { code: R.code, key: 'x'.repeat(43), do: 'stop' }, env);
check(st === 403 && r.host === false, `another key: "${r.error}"`);
[st, r] = await host(env, R, { do: 'hello' });
check(st === 200 && r.room.rev === (await get(`/live/room?code=${R.code}`, env))[1].rev && (await host(env, R, { do: 'hello' }))[1].room.rev === r.room.rev, 'its own key: the room, unchanged');
check((await host(env, R, { do: 'constructor' }))[0] === 400 && (await host(env, R, {}))[0] === 400, 'only the things a host can do');
[st, r] = await host(env, R, { do: 'play', track: sid(12), start: 101, end: 121 });
check(st === 200 && r.room.now.id === sid(12) && r.room.now.title === 'Song 12' && r.room.now.fans === 7 && r.room.now.names[0] === 'Ben' && r.room.now.start === 101 && !r.room.songs.some(s => s.id === sid(12)) && r.room.played[0].id === sid(12),
  'plays the first: it’s on now, out of the line and in what was played');
[st, r] = await send(env, R.code, 21, 12);
check(st === 409 && r.played, `asked for again: "${r.error}"`);
[st, r] = await send(env, R.code, 4, 17);
check(st === 200 && r.left === 1, 'whoever asked for it can send another now');
[st, r] = await host(env, R, { do: 'play', track: sid(50), start: 5, end: 25 });
check(r.room.now.id === sid(50) && r.room.now.fans === 0 && r.room.played.map(s => s.title).join() === 'Song 50,Song 12', 'plays a song nobody sent');
[st, r] = await host(env, R, { do: 'keep', track: sid(12) });
check(r.room.played.find(s => s.id === sid(12)).kept && !r.room.played.find(s => s.id === sid(50)).kept, 'stars the ones to keep');
[st, r] = await host(env, R, { do: 'stop', score: { track: sid(50), yes: 31, no: 7 } });
check(r.room.now === null && r.room.played.length === 2, 'stops: nothing is on');
check(JSON.stringify(r.room.played.find(s => s.id === sid(50)).votes) === '[31,7]' && r.room.played.find(s => s.id === sid(12)).votes === null, 'with how the chat voted on it, W or L');
[st, r] = await host(env, R, { do: 'score', track: sid(12), yes: 5, no: 0 });
check(JSON.stringify(r.room.played.find(s => s.id === sid(12)).votes) === '[5,0]' && (await host(env, R, { do: 'score', track: sid(12), yes: -1, no: 2 }))[0] === 400, 'or later, by itself');
const before = line(r.room);
[st, r] = await host(env, R, { do: 'add', track: sid(51), start: 12, end: 30 });
check(r.room.songs[0].id === sid(51) && r.room.songs[0].pinned && r.room.songs[0].fans === 0 && r.room.songs[0].start === 12, 'puts a song of their own next');
[st, r] = await host(env, R, { do: 'pin', track: sid(17) });
check(r.room.songs.slice(0, 2).map(s => s.title).join() === 'Song 51,Song 17', 'moves one from the line up, after it');
[st, r] = await host(env, R, { do: 'pin', track: sid(17), on: false });
check(!r.room.songs.find(s => s.id === sid(17)).pinned && r.room.songs[1].id !== sid(17), 'and back');
[st, r] = await host(env, R, { do: 'set', order: 'first' });
const byTime = r.room.songs.slice(1).map(s => s.title).join();
check(byTime === 'Song 11,Song 13,Song 15,Song 16,Song 17', `first come, first served: ${byTime}`);
await host(env, R, { do: 'set', order: 'asked' });
[st, r] = await host(env, R, { do: 'drop', track: sid(16), block: true });
check(!r.room.songs.some(s => s.id === sid(16)), 'takes a song off');
check((await send(env, R.code, 9, 18))[1].blocked === true && (await send(env, R.code, 22, 16))[1].passed === true, 'and turns away the one person who sent it; nobody can send that song again');
[st, r] = await host(env, R, { do: 'back', track: sid(12) });
check(r.room.songs.some(s => s.id === sid(12) && s.fans === 7) && !r.room.played.some(s => s.id === sid(12)), 'puts a played one back in line, with everyone who asked');
[st, r] = await host(env, R, { do: 'set', chat: ' Some_Streamer ', votes: true });
check(r.room.chat === 'some_streamer' && r.room.votes === true, 'connects a Twitch channel, and its votes');
[st, r] = await host(env, R, { do: 'set', color: 4 });
check(r.room.color === 4 && (await host(env, R, { do: 'set', color: 12 }))[1].room.color === 4 && (await host(env, R, { do: 'set', color: null }))[1].room.color === null, 'picks one color for the screen, or lets each song have its own');
[st, r] = await host(env, R, { do: 'set', chat: 'twitch.tv/x' });
check(st === 400 && r.field === 'chat', `"${r.error}"`);
[st, r] = await host(env, R, { do: 'set', title: 'Last hour!', per: 5, names: false, next: false, open: false });
check(r.room.chat === 'some_streamer' && r.room.title === 'Last hour!' && r.room.per === 5 && r.room.names === false && r.room.next === false && r.room.open === false, 'changes the room');
[st, r] = await send(env, R.code, 30, 19);
check(st === 409 && r.closed, `closed: "${r.error}"`);
check((await host(env, R, { do: 'set', title: 'shit show' }))[1].field === 'title' && (await get(`/live/room?code=${R.code}`, env))[1].title === 'Last hour!', 'the same rules for a new title');
await host(env, R, { do: 'set', open: true });
await host(env, R, { do: 'play', track: sid(51), start: 12, end: 30 });
[st, r] = await host(env, R, { do: 'clear', what: 'played' });
check(!r.room.played.length && r.room.now === null && r.room.songs.length > 3, 'clears what was played, not the line');
[st, r] = await host(env, R, { do: 'clear', what: 'all' });
check(!r.room.songs.length && !all(env, 'SELECT * FROM room_sends WHERE room = ?', R.code).length && (await send(env, R.code, 22, 16))[0] === 200, 'or everything, songs it passed on too');
await host(env, L, { do: 'play', track: sid(4), start: 40, end: 60 });
await host(env, L, { do: 'drop', track: sid(9) });
[st, r] = await host(env, L, { do: 'clear', what: 'all' });
check(r.room.songs.length === 10 && r.room.songs.every((s, i) => s.id === sid(i) && !s.asked && s.fans === 0 && s.start === null) && !r.room.played.length, 'a list goes back to how it was opened');

console.log('### From the host’s Twitch chat');
const chat = (login, n, more = {}) => post('/live/send', { code: R.code, key: R.key, chat: login, name: login.toUpperCase(), track: sid(n), start: 30, end: 52, ...more }, env, { ip: '4.4.4.4' });
[st, r] = await chat('some_viewer', 40);
check(st === 200 && r.room.songs.find(s => s.id === sid(40)).names[0] === 'SOME_VIEWER', 'a song typed in chat, under the name that typed it');
for (let i = 41; i < 45; i++) [st, r] = await chat('some_viewer', i);
check(st === 200 && r.left === 0 && (await chat('some_viewer', 45))[1].full === true && (await chat('other', 45))[0] === 200, 'five each, like everyone else');
check((await chat('x', 46, { key: 'y'.repeat(43) }))[0] === 403 && (await chat('not a name', 46))[0] === 400, 'only from the room’s own host');
[st, r] = await chat('n1gger99', 46);
check(st === 200 && !r.room.songs.find(s => s.id === sid(46)).names.length, 'a chat name the site wouldn’t show stays off the screen');

console.log('### A crowd with one address');
const ask = async (path, ip) => (await worker.fetch(new Request('https://w.dev' + path, { headers: { 'CF-Connecting-IP': ip } }), env, { waitUntil() {}, passThroughOnException() {} })).status;
ok = 0; for (let i = 0; i < 245; i++) ok += (await ask('/search?q=nothing+called+' + i, '2.2.2.2')) !== 429 ? 1 : 0;
check(ok === 240 && (await ask('/search?q=one+more', '2.2.2.2')) === 429, 'one address has 240 searches an hour');
check((await ask(`/search?q=one+more+${1}&room=${R.code}`, '2.2.2.2')) !== 429 && (await ask('/search?q=one+more+2&room=zz9z', '2.2.2.2')) === 429, 'an open room it names has more, a made-up one doesn’t');
await host(env, R, { do: 'set', open: false });
check((await ask(`/search?q=one+more+3&room=${R.code}`, '2.2.2.2')) === 429, 'nor one that’s closed');
await host(env, R, { do: 'set', open: true });
const never = n => ('HOOK' + String(n).padStart(4, '0')).padEnd(22, 'h');   // songs nobody has looked up
let n429 = 0; for (let i = 0; i < 300; i++) n429 += (await ask('/hook?id=' + never(i), '2.2.2.3')) === 429 ? 1 : 0;
check(n429 === 0 && (await ask('/hook?id=' + never(301), '2.2.2.3')) === 429 && (await ask(`/hook?id=${never(302)}&room=${R.code}`, '2.2.2.3')) !== 429, 'best parts the same: 300 an hour, and the room’s after that');

console.log('### Rooms nobody opens any more');
env.DB.sql.prepare('UPDATE rooms SET seen = ? WHERE code = ?').run(Date.now() - 61 * 86400000, L.code);
env.DB.sql.prepare('UPDATE rooms SET seen = ? WHERE code = ?').run(Date.now() - 59 * 86400000, R.code);
await post('/live/open', {}, env, { ip: '3.3.3.3' });
check(!one(env, 'SELECT 1 AS yes FROM rooms WHERE code = ?', L.code) && !all(env, 'SELECT * FROM room_songs WHERE room = ?', L.code).length && !!one(env, 'SELECT 1 AS yes FROM rooms WHERE code = ?', R.code), 'are deleted after 60 days, with everything sent to them');
await get(`/live/room?code=${R.code}`, env);
check(Date.now() - one(env, 'SELECT seen FROM rooms WHERE code = ?', R.code).seen < 5000, 'opening one starts the 60 days again');
[st, r] = await host(env, R, { do: 'end' });
check(st === 200 && r.ended && (await get(`/live/room?code=${R.code}`, env))[0] === 404 && !all(env, 'SELECT * FROM room_songs WHERE room = ?', R.code).length, 'a host can end a room: it’s gone');
env.DB.sql.exec('DROP TABLE rooms; DROP TABLE room_songs; DROP TABLE room_sends; DROP TABLE room_blocks');
check((await post('/live/open', {}, env, { ip: '3.3.3.4' }))[0] === 200, 'an older database gets the tables by itself');
check((await post('/live/open', {}, {}))[0] === 503, 'no database: 503');

console.log('### Links and their previews');
[st, r] = await get('/spotify/list?type=artist&id=' + ARTIST, env);
check(st === 200 && r.type === 'artist' && r.name === 'Neon Tide' && r.by === '' && r.tracks.length === 10 && /ab6761610000e5eb/.test(r.image.url), 'an artist’s link gives their top songs and photo');
check((await get('/spotify/list?type=artist&id=' + 'N'.repeat(22), env))[1].error === "Spotify doesn't show this artist", 'an artist Spotify doesn’t know');
const PAGE = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8'), asked = [];
const spotifyFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith('https://spotiky.com/')) return spotifyFetch(input, init);
  asked.push(new URL(url).pathname);
  return url.includes('/live.js') ? new Response('js', { headers: { 'Content-Type': 'application/javascript' } }) : new Response(PAGE, { status: new URL(url).pathname === '/' ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
};
const see = async path => {
  const res = await worker.fetch(new Request('https://spotiky.com' + path, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)' } }), env, { waitUntil() {}, passThroughOnException() {} });
  const html = await res.text(), meta = k => ((html.split(/<\/head>/i)[0].match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`)) || [])[1] || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'");
  return { status: res.status, meta, type: res.headers.get('Content-Type') };
};
let p = await see('/live');
check(p.status === 200 && p.meta('og:title') === 'Spotiky Live: your crowd sends the songs', `spotiky.com/live: "${p.meta('og:title')}"`);
[st, open] = await post('/live/open', { title: 'Encore?' }, env, { ip: '3.3.3.5' });
await send(env, open.code, 1, 1);
p = await see('/live/' + open.code.toUpperCase());
check(p.status === 200 && p.meta('og:title') === 'Send a song: Encore?' && p.meta('og:description') === 'Pick a song and the part you want to hear. 1 song sent so far.', `a room: "${p.meta('og:title')}", "${p.meta('og:description')}"`);
check(p.meta('robots') === 'noindex' && (await see('/live')).meta('robots') === '', 'rooms stay out of search engines; the page that opens them doesn’t');
check((await see(`/live/${open.code}/screen`)).status === 200 && (await see('/live/7zz7')).status === 404, 'its screen; and a room that isn’t there: 404');
p = await see('/artist/' + ARTIST);
check(p.status === 200 && p.meta('og:title') === 'Neon Tide, the best parts' && p.meta('og:description') === 'Top 10 songs, each at its best part · Song 0, Song 1, Song 2' && /ab6761610000e5eb/.test(p.meta('og:image')), `an artist: "${p.meta('og:title')}", "${p.meta('og:description')}"`);
asked.length = 0;
p = await see('/live.js');
check(asked.join() === '/live.js' && /javascript/.test(p.type), 'live.js itself is fetched as it is');

T.done();
