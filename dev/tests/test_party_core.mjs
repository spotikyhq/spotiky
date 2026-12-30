// Party Mode's mixing (party-core.js): the same seed gives the same mix, repeats and limits hold,
// a mix takes from the whole list, and the energy curve has the sizes it should.
//   node dev/tests/test_party_core.mjs
import { createRequire } from 'node:module';
const P = createRequire(import.meta.url)('../../party-core.js');
let pass = 0, fail = 0;
const check = (ok, msg) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + msg); };

// 2,500 songs by 400 artists on 1,000 albums, with scores; 30 repeats by ID and 20 by title
const id = n => ('S' + String(n).padStart(6, '0')).padEnd(22, 'x');
const big = Array.from({ length: 2500 }, (_, n) => ({ id: id(n), title: `Song ${n}`, artist: `Artist ${n % 400}`, artistId: ('A' + String(n % 400).padStart(5, '0')).padEnd(22, 'a'),
  album: ('B' + String(n % 1000).padStart(5, '0')).padEnd(22, 'b'), score: (n * 7919) % 100, at: n }));
const withRepeats = [...big, ...big.slice(100, 130), ...big.slice(200, 220).map((s, i) => ({ ...s, id: id(9000 + i), title: s.title + ' - 2011 Remaster' }))];

console.log('### Chance, the same every time');
const a = P.mulberry32(42), b = P.mulberry32(42), c = P.mulberry32(43);
const seqA = Array.from({ length: 5 }, a), seqB = Array.from({ length: 5 }, b), seqC = Array.from({ length: 5 }, c);
check(seqA.join() === seqB.join() && seqA.join() !== seqC.join() && seqA.every(x => x >= 0 && x < 1), 'mulberry32: one seed, one sequence; another seed, another');
check(P.mulberry32(42)().toFixed(10) === '0.6011037519', `and the same numbers everywhere (${P.mulberry32(42)()})`);
const seeds = new Set(Array.from({ length: 2000 }, () => P.newSeed()));
check([...seeds].every(s => /^[0-9a-z]{6}$/.test(s) && P.isSeed(s)) && seeds.size > 1990, 'new seeds: six letters and digits, nearly never the same');
check(!P.isSeed('ABC') && !P.isSeed('') && !P.isSeed('a'.repeat(13)) && P.isSeed('k3j9x2'), 'a seed in a link is checked');
const deck = Array.from({ length: 50 }, (_, i) => i);
const s1 = P.shuffled(deck, P.chance('k3j9x2', 'x')), s2 = P.shuffled(deck, P.chance('k3j9x2', 'x'));
check(s1.join() === s2.join() && s1.join() !== deck.join() && [...s1].sort((x, y) => x - y).join() === deck.join(), 'a shuffle is a shuffle, and the same for the same seed');

console.log('### The same seed, the same mix');
const m1 = P.order(P.pick(withRepeats, { count: 150, seed: 'k3j9x2' }).songs, { seed: 'k3j9x2' });
const m2 = P.order(P.pick(withRepeats, { count: 150, seed: 'k3j9x2' }).songs, { seed: 'k3j9x2' });
const m3 = P.order(P.pick(withRepeats, { count: 150, seed: 'q8w2z0' }).songs, { seed: 'q8w2z0' });
check(m1.songs.map(s => s.id).join() === m2.songs.map(s => s.id).join(), 'picked and ordered twice from one seed: the same 150 songs in the same order');
const overlap = m1.songs.filter(s => m3.songs.some(t => t.id === s.id)).length;
check(overlap < 40, `another seed, another mix (${overlap} of 150 songs in both)`);
const copy = withRepeats.map(s => ({ ...s }));
check(P.order(P.pick(copy, { count: 150, seed: 'k3j9x2' }).songs, { seed: 'k3j9x2' }).songs.map(s => s.id).join() === m1.songs.map(s => s.id).join(), 'the same list read again (new objects): the same mix');

console.log('### Each song once, and limits for artists and albums');
const { songs: once, repeats } = P.unique(withRepeats);
check(once.length === 2500 && repeats === 50, `the same ID twice, or the same title and artist ("- 2011 Remaster"): ${repeats} repeats taken out`);
check(P.songKey({ title: 'Song (feat. X)', artist: 'Y, X' }) === P.songKey({ title: 'Song', artist: 'Y' }), 'a featured artist doesn’t make another song');
check(P.songKey({ title: 'Song - Remix', artist: 'Y' }) !== P.songKey({ title: 'Song', artist: 'Y' }) && P.songKey({ title: 'Song (Live)', artist: 'Y' }) !== P.songKey({ title: 'Song', artist: 'Y' }),
  'a remix or a live take is its own song');
check(P.songKey({ title: 'Song', artist: 'Y' }) !== P.songKey({ title: 'Song', artist: 'Z' }), 'two artists’ songs with one title are two songs');
const picked = P.pick(withRepeats, { count: 150, seed: 'k3j9x2' });
const per = (list, key) => list.reduce((m, s) => m.set(key(s), (m.get(key(s)) || 0) + 1), new Map());
check(picked.songs.length === 150 && new Set(picked.songs.map(s => s.id)).size === 150, '150 different songs');
check(Math.max(...per(picked.songs, s => s.artistId).values()) === 1 && picked.stats.artists === 150, 'with 400 artists to choose from, 150 artists: none twice');
const few = Array.from({ length: 300 }, (_, n) => ({ id: id(n), title: `T${n}`, artist: `Band ${n % 10}`, album: ('C' + (n % 40)).padEnd(22, 'c'), at: n }));
const tight = P.pick(few, { count: 100, seed: 'abc', perArtist: 2, perAlbum: 1 });
check(tight.songs.length === 20 && Math.max(...per(tight.songs, s => s.artist).values()) === 2 && tight.stats.short === 80,
  `10 artists, at most 2 each: 20 songs, and the mix says it came out 80 short (${tight.stats.short})`);
const albums = P.pick(few, { count: 100, seed: 'abc', perArtist: 30, perAlbum: 1 });
check(albums.songs.length === 40 && Math.max(...per(albums.songs, s => s.album).values()) === 1, 'one song from an album: 40 albums, 40 songs');
const covers = Array.from({ length: 30 }, (_, n) => ({ id: id(n), title: `T${n}`, artist: `A${n}`, image: `https://i.scdn.co/image/ab67616d0000b273${String(n % 3).padStart(24, 'f')}`, at: n }));
const coverOnly = P.pick([...covers, ...covers.map((s, i) => ({ ...s, id: id(100 + i), title: `U${i}`, image: s.image.replace('ab67616d0000b273', 'ab67616d00001e02') }))], { count: 30, seed: 'abc' });
check(coverOnly.songs.length === 3, 'without album IDs, a cover (in any size) stands for its album');

console.log('### From the whole list, not its start');
const spread = P.pick(big, { count: 150, seed: 'k3j9x2' }).songs;
const tenths = Array.from({ length: 10 }, (_, d) => spread.filter(s => Math.floor(s.at / 250) === d).length);
check(tenths.every(n => n >= 12 && n <= 18), `each tenth of the list gives 12 to 18 of the 150 (${tenths.join(' ')})`);
const mean = spread.reduce((t, s) => t + s.at, 0) / spread.length;
check(Math.abs(mean - 1250) < 100, `the songs’ places average out in the middle (${Math.round(mean)} of 2,500)`);
let firstFifth = 0;
for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) firstFifth += P.pick(big, { count: 150, seed }).songs.filter(s => s.at < 500).length;
check(Math.abs(firstFifth / 8 - 30) <= 3, `over eight seeds, the list’s first fifth gives a fifth of the mix (${(firstFifth / 8).toFixed(1)} of 150)`);
const short = P.pick(big.slice(0, 90), { count: 150, seed: 'x' });
check(short.songs.length <= 90 && short.stats.short === 0, 'a list shorter than the mix: every song it can, and nothing called missing');

console.log('### The energy curve');
for (const [n, want] of [[150, [30, 90, 30]], [100, [20, 60, 20]], [7, [1, 5, 1]], [3, [1, 1, 1]], [2, [0, 2, 0]], [1, [0, 1, 0]], [0, [0, 0, 0]]]) {
  const z = P.curveSizes(n);
  check([z.warm, z.peak, z.cool].join() === want.join(), `${n} ${n === 1 ? 'song' : 'songs'}: ${z.warm} to warm up, ${z.peak} at the peak, ${z.cool} to cool down`);
}
const o = P.order(spread, { seed: 'k3j9x2' });
const phase = p => o.songs.filter((_, i) => o.phases[i] === p);
const lo = Math.min(...phase('peak').map(s => s.score)), hiWarm = Math.max(...phase('warm').map(s => s.score)), hiCool = Math.max(...phase('cool').map(s => s.score));
check(o.ranked && phase('warm').length === 30 && phase('peak').length === 90 && phase('cool').length === 30 && o.phases.slice(0, 30).every(p => p === 'warm') && o.phases.slice(120).every(p => p === 'cool'),
  '150 songs: 30 warm-up, 90 peak, 30 cool-down, in that order');
check(lo >= hiWarm && lo >= hiCool, `the peak has the biggest songs (its smallest scores ${lo}; the warm-up’s biggest ${hiWarm}, the cool-down’s ${hiCool})`);
const rising = phase('warm').map(s => s.score), falling = phase('cool').map(s => s.score);
const mostly = (list, up) => list.slice(1).filter((x, i) => (up ? x >= list[i] : x <= list[i])).length >= list.length - 1 - 4;
check(mostly(rising, true) && mostly(falling, false), 'the warm-up rises and the cool-down falls (but for songs moved so one artist doesn’t play twice in a row)');
const adjacent = o.songs.slice(1).filter((s, i) => s.artistId === o.songs[i].artistId).length;
check(adjacent === 0, 'no artist twice in a row');
const flat = P.order(spread, { seed: 'k3j9x2', curve: false });
check(!flat.ranked && flat.phases.every(p => p === 'mix') && flat.songs.length === 150 && flat.songs.map(s => s.id).join() !== o.songs.map(s => s.id).join(), 'flattened: a plain shuffle');
const unscored = P.order(spread.map(s => ({ ...s, score: null })), { seed: 'k3j9x2' });
check(!unscored.ranked, 'nothing to rank by: a plain shuffle, and the page is told (ranked: false)');
const level = P.order(spread.map(s => ({ ...s, score: 20 })), { seed: 'k3j9x2' });
check(!level.ranked && level.phases.every(p => p === 'mix'), 'every song with the same score is nothing to rank by too');
const twoLevels = P.order(spread.map((s, i) => ({ ...s, score: i % 3 ? 20 : 90 })), { seed: 'k3j9x2' });
const warmPlaces = twoLevels.songs.filter((_, i) => twoLevels.phases[i] === 'warm').map(s => s.at);
const sorted = warmPlaces.slice().sort((a, b) => a - b);
check(twoLevels.ranked && warmPlaces.join() !== sorted.join() && warmPlaces.join() !== sorted.slice().reverse().join(), 'songs with the same score aren’t lined up by their place in the list: the seed orders them');

console.log('### Learning the list as it comes');
const firstPage = big.slice(0, 100);
const early = P.order(P.pick(firstPage, { count: 40, seed: 's' }).songs, { seed: 's' });
const heard = early.songs.slice(0, 6);
const later = P.pick(big, { count: 40, seed: 's', played: heard });
const next = P.order([...heard, ...later.songs], { seed: 's', played: heard, total: 40 });
check(next.songs.slice(0, 6).map(s => s.id).join() === heard.map(s => s.id).join() && next.phases.slice(0, 6).every(p => p === 'played'), 'with more of the list, the songs already played stay where they were');
check(new Set(next.songs.map(s => s.id)).size === 40 && !later.songs.some(s => heard.some(h => h.id === s.id)), 'and none of them plays again');
check(next.phases.slice(6).filter(p => p === 'warm').length === 2 && next.phases.slice(6).filter(p => p === 'cool').length === 8, 'the curve goes on from where the party is: 2 more to warm up (8 of 40), then the peak and 8 to cool down');
check(later.songs.some(s => s.at >= 100), 'and the rest now comes from the whole list');

console.log('### Length');
check(P.minutesFor(150, 22) === 58 && P.countFor(60, 22) === 155 && P.countFor(180, 22) === 466 && P.minutesFor(P.countFor(90, 15), 15) === 90, 'clips and minutes, one from the other (22-second clips: 150 is 58 minutes, an hour is 155)');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
