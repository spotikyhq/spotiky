// Party Mode's mixing (spotiky.com/party): from a long list, a short mix of different songs, spread
// over the whole list and over its artists, in an order that warms up, peaks and cools down. All of
// it is decided by the mix's seed, a few letters in the mix's link, so the same link always gives
// the same mix. Nothing here reads the page or the network; the page and the tests share it.
//   PartyCore.pick(songs, { count, seed, perArtist, perAlbum, played })  → { songs, stats }
//   PartyCore.order(songs, { seed, curve, played, total })                → { songs, phases, ranked }
// A song is { id, title, artist, artistId, album, image, score, at }: "at" is its place in the
// list, "score" how big a song it is (bigger first), or null when nothing says.
(root => {
  'use strict';

  // ---- Chance, the same every time ------------------------------------------------------------------
  // mulberry32: a small generator with a 32-bit state, good enough to shuffle songs
  function mulberry32(state) {
    let a = state >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const hashOf = text => {   // FNV-1a, 32 bits
    let h = 2166136261;
    for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
    return h >>> 0;
  };
  // A seed is 1 to 12 lowercase letters and digits; new ones are 6 (2 billion mixes)
  const SEED_RE = /^[0-9a-z]{1,12}$/;
  const isSeed = s => SEED_RE.test(String(s || ''));
  function newSeed(random = null) {
    const n = random ? Math.floor(random() * 36 ** 6) : (() => {
      const c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random() * 2 ** 32);
      return c % 36 ** 6;
    })();
    return n.toString(36).padStart(6, '0');
  }
  // Each use of chance gets its own stream from the seed, so changing one step doesn't change the others
  const chance = (seed, what) => mulberry32(hashOf(`${seed}:${what}`));
  function shuffled(list, random) {   // Fisher–Yates, on a copy
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // ---- The same song twice ------------------------------------------------------------------------------
  // "Song (feat. X) - 2011 Remaster" and "Song" are one song; a remix, a live or acoustic take, a sped-up
  // or slowed one are songs of their own
  const OWN_TAKE = /\b(?:re-?mix|mix|live|acoustic|instrumental|cover|sped|speed|slowed|nightcore|reverb|demo|unplugged|orchestral|piano|karaoke|a ?cappella|session|rework|bootleg|mashup|flip)\b/i;
  const fold = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function plainTitle(title) {
    let t = fold(title);
    t = t.replace(/[([]([^)\]]*)[)\]]/g, (m, inside) => (OWN_TAKE.test(inside) && !/^\s*(?:feat|ft|with)\b/.test(inside) ? ` ${inside} ` : ' '));
    t = t.replace(/\s[-–—]\s(.*)$/, (m, rest) => (OWN_TAKE.test(rest) ? ` ${rest}` : ''));
    t = t.replace(/\s(?:feat|ft)\.?\s.*$/, '');
    return t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }
  const firstArtist = s => fold(String(s || '').split(/,|&| x | feat\.? | ft\.? /)[0]).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const songKey = s => (s.title ? `${plainTitle(s.title)}|${s.artistId || firstArtist(s.artist)}` : `id:${s.id}`);
  const artistKey = s => s.artistId || (s.artist ? 'name:' + firstArtist(s.artist) : null);
  // An album: its ID, else its cover (Spotify's cover addresses end the same for every size of one cover)
  const albumKey = s => s.album || (s.image ? 'cover:' + String(s.image).slice(-24) : null);

  // The list with every song once: the first time it comes, by ID and then by title and artist
  function unique(songs) {
    const ids = new Set(), keys = new Set(), out = [];
    let repeats = 0;
    for (const s of songs) {
      if (!s || !s.id) continue;
      const k = songKey(s);
      if (ids.has(s.id) || keys.has(k)) { repeats++; continue; }
      ids.add(s.id);
      keys.add(k);
      out.push(s);
    }
    return { songs: out, repeats };
  }

  // ---- Which songs ----------------------------------------------------------------------------------------
  // The list is cut into as many runs as there are songs to pick, and the songs are lined up one from
  // each run, then a second from each, and so on, each run and each round in the seed's order. So a mix
  // takes from the whole list, not its start. Taken in that line: first only songs by artists not in the
  // mix yet, then the rest, never more than perArtist songs by one artist or perAlbum from one album.
  // played: songs already heard at this party, which stay in and count toward the limits.
  function pick(all, { count = 150, seed = '0', perArtist = 2, perAlbum = 1, played = [] } = {}) {
    const { songs: list, repeats } = unique(all);
    const heard = new Set(played.map(s => s.id));
    const pool = list.filter(s => !heard.has(s.id));
    const want = Math.max(0, Math.min(count - played.length, pool.length));
    const runs = Math.max(1, Math.min(want || 1, pool.length));
    const random = chance(seed, 'pick');
    const groups = Array.from({ length: runs }, (_, r) => shuffled(pool.slice(Math.floor(r * pool.length / runs), Math.floor((r + 1) * pool.length / runs)), random));
    const turn = shuffled(groups.map((_, i) => i), random), line = [];
    for (let round = 0; line.length < pool.length; round++) for (const g of turn) if (groups[g][round]) line.push(groups[g][round]);

    const byArtist = new Map(), byAlbum = new Map(), chosen = [], taken = new Set();
    const add = (map, k) => k && map.set(k, (map.get(k) || 0) + 1);
    for (const s of played) { add(byArtist, artistKey(s)); add(byAlbum, albumKey(s)); }
    const fits = (s, fresh) => {
      const a = artistKey(s), b = albumKey(s);
      if (a && (byArtist.get(a) || 0) >= (fresh ? 1 : perArtist)) return false;
      return !(b && perAlbum && (byAlbum.get(b) || 0) >= perAlbum);
    };
    for (const fresh of [true, false]) {
      for (const s of line) {
        if (chosen.length >= want) break;
        if (taken.has(s.id) || !fits(s, fresh)) continue;
        chosen.push(s);
        taken.add(s.id);
        add(byArtist, artistKey(s));
        add(byAlbum, albumKey(s));
      }
    }
    const place = new Map(line.map((s, i) => [s.id, i]));
    chosen.sort((a, b) => place.get(a.id) - place.get(b.id));
    return {
      songs: chosen,
      stats: { given: all.length, different: list.length, repeats, played: played.length, picked: chosen.length, short: Math.max(0, want - chosen.length),
        artists: new Set(chosen.map(artistKey).filter(Boolean)).size },
    };
  }

  // ---- In what order ----------------------------------------------------------------------------------------
  // The energy curve: a fifth to warm up, three fifths at the peak, a fifth to cool down. With no tempo
  // to go by, a song's score stands for its energy (Spotify's popularity, or its place among its
  // artist's most played), and its place in the list decides between songs with the same score which
  // go to the peak. The peak gets the biggest songs in the seed's order; the rest go in turn to the
  // warm-up, rising, and the cool-down, falling. When every score is the same, or most songs have none,
  // there's nothing to rank by: a plain shuffle (ranked: false).
  function curveSizes(n) {
    const warm = Math.round(n * 0.2), cool = Math.round(n * 0.2);
    return { warm, peak: n - warm - cool, cool };
  }
  // Songs by the same artist apart where they can be, without leaving their part of the curve
  function apart(songs, phases) {
    const out = songs.slice();
    for (let i = 1; i < out.length; i++) {
      const a = artistKey(out[i]);
      if (!a || a !== artistKey(out[i - 1])) continue;
      for (let j = i + 1; j < out.length && phases[j] === phases[i]; j++) {
        if (artistKey(out[j]) === a) continue;
        [out[i], out[j]] = [out[j], out[i]];
        break;
      }
    }
    return out;
  }
  // played: the songs heard so far, in the order they played; they keep their places at the front, and
  // the rest fills the curve from where the party is. total: how long the whole mix is.
  function order(songs, { seed = '0', curve = true, played = [], total = null } = {}) {
    const heard = new Set(played.map(s => s.id));
    const rest = songs.filter(s => !heard.has(s.id));
    const n = Math.max(total || 0, played.length + rest.length);
    const random = chance(seed, 'order');
    const scores = rest.map(s => s.score).filter(Number.isFinite);
    const ranked = curve && rest.length > 2 && scores.length >= rest.length / 2 && new Set(scores).size > 1;   // something to rank by
    if (!ranked) {
      const mixed = shuffled(rest, random), phases = mixed.map(() => 'mix');
      return { songs: [...played, ...apart(mixed, phases)], phases: [...played.map(() => 'played'), ...phases], ranked: false };
    }
    const full = curveSizes(n), done = played.length;
    const left = {   // what's left of each part of the curve once the songs heard are taken off the front
      warm: Math.max(0, full.warm - done),
      peak: Math.max(0, full.peak - Math.max(0, done - full.warm)),
    };
    left.cool = rest.length - left.warm - left.peak;
    if (left.cool < 0) { left.peak = Math.max(0, left.peak + left.cool); left.cool = rest.length - left.warm - left.peak; }
    if (left.cool < 0) { left.warm = rest.length; left.peak = 0; left.cool = 0; }
    const score = s => (Number.isFinite(s.score) ? s.score : -1);
    const byScore = rest.slice().sort((a, b) => score(b) - score(a) || (a.at ?? 0) - (b.at ?? 0));
    const peak = shuffled(byScore.slice(0, left.peak), random), others = byScore.slice(left.peak);
    const warm = [], cool = [];
    others.forEach((s, i) => {
      const toWarm = warm.length < left.warm && (cool.length >= left.cool || i % 2 === 0);
      (toWarm ? warm : cool).push(s);
    });
    // the warm-up rising and the cool-down falling; songs with the same score in the seed's order
    const tie = new Map(rest.map(s => [s.id, random()]));
    warm.sort((a, b) => score(a) - score(b) || tie.get(a.id) - tie.get(b.id));
    cool.sort((a, b) => score(b) - score(a) || tie.get(a.id) - tie.get(b.id));
    const lined = [...warm, ...peak, ...cool], phases = [...warm.map(() => 'warm'), ...peak.map(() => 'peak'), ...cool.map(() => 'cool')];
    return { songs: [...played, ...apart(lined, phases)], phases: [...played.map(() => 'played'), ...phases], ranked: true };
  }

  // ---- Length ----------------------------------------------------------------------------------------------
  const GAP = 1.2;   // seconds from one clip to the next in the room's player
  const minutesFor = (count, clip) => Math.round(count * (clip + GAP) / 60);
  const countFor = (minutes, clip) => Math.max(1, Math.round(minutes * 60 / (clip + GAP)));

  const PartyCore = { mulberry32, hashOf, newSeed, isSeed, chance, shuffled, plainTitle, firstArtist, songKey, artistKey, albumKey, unique, pick, curveSizes, order, minutesFor, countFor, GAP };
  if (typeof module === 'object' && module.exports) module.exports = PartyCore;
  root.PartyCore = PartyCore;
})(typeof globalThis !== 'undefined' ? globalThis : this);
