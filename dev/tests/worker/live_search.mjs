// A live check of search by name: the real Apple and ListenBrainz (and Spotify's search, when
// SPOTIFY_SEARCH_ID and SPOTIFY_SEARCH_SECRET are in the environment), with the test database.
// Not part of the test run (it needs the network, and what it finds changes).
//   node live_search.mjs "blinding lights" jp:夜に駆ける "br:evidências"
const realFetch = globalThis.fetch;
const { newEnv, worker } = await import('./fakes.mjs');
const fakeFetch = globalThis.fetch;
const LIVE = /^https:\/\/(itunes\.apple\.com|labs\.api\.listenbrainz\.org|accounts\.spotify\.com|api\.spotify\.com)\//;
globalThis.fetch = (input, init) => (LIVE.test(String(input instanceof Request ? input.url : input)) ? realFetch(input, init) : fakeFetch(input, init));

const env = await newEnv(Object.fromEntries(['SPOTIFY_SEARCH_ID', 'SPOTIFY_SEARCH_SECRET'].filter(k => process.env[k]).map(k => [k, process.env[k]])));
for (const arg of process.argv.slice(2)) {
  const m = arg.match(/^([a-z]{2}):(.+)$/), country = m ? m[1].toUpperCase() : 'US', q = m ? m[2] : arg;
  const t0 = Date.now();
  const r = await worker.fetch(new Request('https://w.dev/search?q=' + encodeURIComponent(q), { headers: { 'CF-IPCountry': country, 'CF-Connecting-IP': '203.0.113.9' } }), env);
  const d = await r.json();
  if (r.status !== 200) { console.log(`## "${q}" in ${country}: ${r.status} ${d.error}`); continue; }
  console.log(`## "${q}" in ${country}: ${d.songs.length} songs by way of ${d.via}; ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  for (const s of d.songs) console.log(`   ${s.id}  ${s.artist} – ${s.title}${s.duration ? ` (${Math.floor(s.duration / 60)}:${String(s.duration % 60).padStart(2, '0')})` : ''}${s.image ? '' : '  [no cover]'}`);
}
