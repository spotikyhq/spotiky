// Stand-ins for the services whose charts Spotiky reads, as seen in December 2026: Spotify's embed page of
// a chart playlist, Apple Music's feed, the iTunes Store's, and ListenBrainz's matcher.
import { PAGES } from './fakes.mjs';
export const sid = n => 'CH' + String(n).padStart(20, '0');
// name, artist; the first 60 are on Spotify, and "Only on Apple" songs aren't
export const TUNE = n => (n >= 900 ? [`Only on Apple ${n}`, `Nobody ${n}`] : [`Song ${n}`, `Artist ${n}`]);
export const LISTS = { caTop: '37i9dQZEVXbKj23U1GF4IR', caWeek: '37i9dQZEVXbMda2apknTqH', usTop: '37i9dQZEVXbLRQDuF5jeBp', hot100: '6UeSakyzhiEt4NB3UAd6NQ', rapcaviar: '37i9dQZF1DX0XUsuxWHRQd', phonk: '37i9dQZF1DWWY64wDtewQt', aria: '4n9NnNVXLv1OVEjNb0p2jM', gfk: '0HFjjN19YWx5Snx38K5I2v' };
export const setList = (id, name, songs) => {
  PAGES[id] = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { type: 'playlist', name, subtitle: 'x',
    trackList: songs.map(n => ({ uri: 'spotify:track:' + sid(n), title: TUNE(n)[0], subtitle: TUNE(n)[1].replace(', ', ',\u00a0'), duration: 200000 })) } } } } } })}</script></html>`;
};
export const seq = (from, n) => Array.from({ length: n }, (_, i) => from + i);
export const world = { apple: {}, itunes: {}, down: new Set(), calls: [] };
// Apple's genre of a song: every third is hip-hop, the next pop, the next country
export const labelOf = n => [18, 14, 6][n % 3];
const before = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input), u = new URL(url);
  if (u.hostname === 'rss.marketingtools.apple.com') {
    const place = u.pathname.split('/')[3];
    world.calls.push('apple:' + place);
    if (world.down.has('apple')) return new Response('Forbidden', { status: 403 });
    return Response.json({ feed: { title: 'Top Songs', results: (world.apple[place] || []).map(n => ({ name: TUNE(n)[0], artistName: TUNE(n)[1], id: String(n), kind: 'songs', genres: [{ genreId: String(labelOf(n)), name: 'x' }, { genreId: '34', name: 'Music' }] })) } });
  }
  const itunes = url.match(/^https:\/\/itunes\.apple\.com\/([a-z]{2})\/rss\/topsongs\/limit=100\/(?:genre=(\d+)\/)?json$/);
  if (itunes && (!itunes[2] || world.itunes[`${itunes[1]}/${itunes[2]}`])) {
    const songs = world.itunes[itunes[2] ? `${itunes[1]}/${itunes[2]}` : itunes[1]] || [], genre = itunes[2];
    world.calls.push('itunes:' + itunes[1] + (genre ? '/' + genre : ''));
    if (world.down.has('itunes')) return new Response('Forbidden', { status: 403 });
    return Response.json({ feed: { entry: songs.map(n => ({ 'im:name': { label: TUNE(n)[0] }, 'im:artist': { label: TUNE(n)[1] }, category: { attributes: { 'im:id': genre || String(labelOf(n)) } } })) } });
  }
  if (url.startsWith('https://labs.api.listenbrainz.org/')) { world.calls.push('match'); return Response.json([]); }
  const embed = u.hostname === 'open.spotify.com' && u.pathname.match(/^\/embed\/playlist\/(\w{22})$/);
  if (embed) { world.calls.push('list:' + embed[1]); if (world.down.has(embed[1])) return new Response('', { status: 500 }); }
  const song = u.hostname === 'open.spotify.com' && url.match(/(CH0{10,}\d+)/);
  if (song) {
    const [title, artist] = TUNE(Number(song[1].slice(2)));
    if (u.pathname === '/oembed') return Response.json({ title, thumbnail_url: 'https://image-cdn-ak.spotifycdn.com/image/' + song[1] });
    return new Response(`<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { type: 'track', name: title, title, artists: [{ name: artist }], duration: 200000 } } } } } })}</script></html>`);
  }
  return before(input, init);
};
