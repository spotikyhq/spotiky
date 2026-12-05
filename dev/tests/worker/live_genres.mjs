// A live check of genre charts: the real Apple, ListenBrainz, Last.fm and Spotify, with the test
// database. Not part of the test run (it needs the network and changes with the charts).
//   node live_genres.mjs k-pop:us anime:jp tag:nightcore
// LASTFM_KEY, SPOTIFY_SEARCH_ID and SPOTIFY_SEARCH_SECRET come from the environment when set.
const realFetch = globalThis.fetch;
const { newEnv, get } = await import('./fakes.mjs');
const fakeFetch = globalThis.fetch;
const LIVE = /^https:\/\/(itunes\.apple\.com|labs\.api\.listenbrainz\.org|ws\.audioscrobbler\.com|accounts\.spotify\.com|api\.spotify\.com)\//;
globalThis.fetch = (input, init) => (LIVE.test(String(input instanceof Request ? input.url : input)) ? realFetch(input, init) : fakeFetch(input, init));

const env = await newEnv(Object.fromEntries(['LASTFM_KEY', 'SPOTIFY_SEARCH_ID', 'SPOTIFY_SEARCH_SECRET'].filter(k => process.env[k]).map(k => [k, process.env[k]])));
const [, status] = await get('/genre/status', env);
console.log(`search: ${status.search}; any-genre charts: ${status.tags ? 'on' : 'off'}; ${status.genres.length} Apple genres`);
for (const arg of process.argv.slice(2)) {
  const [a, b] = arg.split(':');
  const path = a === 'tag' ? `/tag?tag=${encodeURIComponent(b)}` : `/genre?genre=${a}&country=${b}`;
  const t0 = Date.now();
  const [st, r] = await get(path, env);
  if (st !== 200) { console.log(`## ${arg}: ${st} ${r.error}`); continue; }
  const top10 = r.items.filter(i => i.rank <= 10).length;
  console.log(`## ${arg} "${r.name}": ${r.items.length} of ${r.total} on Spotify, ${top10} of the top 10; ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log('   ' + r.items.slice(0, 5).map(i => `#${i.rank} ${i.artist} – ${i.title}`).join(' | '));
  if (r.missing.length) console.log('   not found: ' + r.missing.slice(0, 5).map(m => `#${m.rank} ${m.title}`).join(' | '));
}
