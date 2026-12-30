// Stand-ins for Spotify's podcast pages, as seen in December 2026: an episode's embed page and oEmbed,
// the "Page not found" a song's page gives for an episode's ID (with a 200), an episode's own page
// with its description in the head, a podcast's page with its newest episodes, and search.
const id = s => s.padEnd(22, 'x');
export const EP = { long: id('EPLONG1'), acq: id('EPACQ02'), none: id('EPNONE3'), hosted: id('EPHOST4') }, SHOW = id('SHOWTALK1'), LONE = id('SHOWLONE2'), GONE = id('NOBODY00');
const pic = n => `https://image-cdn-ak.spotifycdn.com/image/pod${n}`;
export const EPISODES = {
  [EP.long]: { title: '#507 – A Long Talk', show: 'The Long Talk', secs: 9605, high: null, text: 'Someone talks. Sponsors: https://example.com/ep507OUTLINE:(00:00) - Introduction(03:04) - Sponsors &amp; Comments(24:44) - Working together(1:01:09) - Many agents(2:09:24) - The last partFollow us:- X: https://x.com/talk' },
  [EP.acq]: { title: 'A Company', show: 'The Long Talk', secs: 14483, high: null, text: 'Join us at 7:30 on Friday.00:00:00 Start00:00:32 Intro00:04:04 Origins (1916-1934)00:26:32 Bricks (1947-1950)‍Note: Not advice.' },
  [EP.none]: { title: 'News of the Day', show: 'The Long Talk', secs: 1512, high: null, text: 'Recorded at 9:15 and 9:45. No chapters here.' },
  [EP.hosted]: { title: 'My Path', show: 'Life at Work', secs: 2152, high: [520939, 580939], text: 'An interview.' },
};
export const calls = { search: [], show: 0 };
export const search = { refuse: false };
const next = entity => `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script></body></html>`;
const NOT_FOUND = '<!DOCTYPE html><html><body><h1>Page not found</h1><script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"status":404,"title":"Page not found"}}}</script></body></html>';
const embed = (i, e) => next({ type: 'episode', name: e.title, title: e.title, uri: `spotify:episode:${i}`, id: i, subtitle: e.show, duration: e.secs * 1000, isPlayable: true, isExplicit: false,
  audioPreview: { url: e.high ? `https://podz-content.spotifycdn.com/audio/clips/abc/clip_${e.high.join('_')}.mp3` : 'https://p.scdn.co/mp3-preview/abc' }, relatedEntityUri: `spotify:show:${SHOW}`,
  relatedEntityCoverArt: [{ url: pic('300'), maxWidth: 300, maxHeight: 300 }, { url: pic('640'), maxWidth: 640, maxHeight: 640 }] });
const plain = s => s.replace(/&amp;/g, '&');
const showPage = () => {
  const items = [EP.long, EP.acq, EP.none].map(i => ({ uid: 'u', entity: { data: { __typename: 'Episode', uri: `spotify:episode:${i}`, name: EPISODES[i].title, description: plain(EPISODES[i].text), duration: { totalMilliseconds: EPISODES[i].secs * 1000 },
    coverArt: { sources: [{ url: pic('640'), width: 640, height: 640 }] }, playability: { playable: true } } } }));
  const state = { entities: { items: { [`spotify:show:${SHOW}`]: { name: 'The Long Talk', coverArt: { sources: [{ url: pic('640'), width: 640, height: 640 }] }, episodesV2: { totalCount: 508, items } } } } };
  return `<!DOCTYPE html><html><head><title>x</title></head><body>${'y'.repeat(3000)}<script id="initialState" type="text/plain">${Buffer.from(JSON.stringify(state)).toString('base64')}</script></body></html>`;
};
const ok = (body, type = 'text/html') => new Response(body, { status: 200, headers: { 'Content-Type': type } });
const before = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input), u = new URL(url), last = u.pathname.split('/').pop();
  if (u.hostname === 'open.spotify.com') {
    if (u.pathname === '/oembed') {
      const [type, i] = decodeURIComponent(u.searchParams.get('url')).split('/').slice(-2);
      if (EPISODES[i]) return type === 'episode' ? ok(JSON.stringify({ title: EPISODES[i].title, thumbnail_url: pic('300'), iframe_url: `https://open.spotify.com/embed/episode/${i}?utm_source=oembed` }), 'application/json') : new Response('', { status: 404 });
      if (i === GONE) return new Response('', { status: 404 });
    }
    if (EPISODES[last]) {
      if (u.pathname.startsWith('/embed/track/')) return ok(NOT_FOUND);
      if (u.pathname.startsWith('/embed/episode/')) return ok(embed(last, EPISODES[last]));
      if (u.pathname.startsWith('/episode/')) return ok(`<!DOCTYPE html><html><head>${'<meta name="x" content="y"/>'.repeat(40)}<meta name="description" content="${EPISODES[last].text}"/></head><body>${'z'.repeat(200000)}</body></html>`);
    }
    if (last === GONE) return u.pathname.startsWith('/embed/') ? ok(NOT_FOUND) : new Response('', { status: 404 });
    if (last === SHOW) { calls.show++; return u.pathname.startsWith('/embed/') ? ok(embed(EP.long, EPISODES[EP.long])) : ok(showPage()); }
    if (last === LONE) return u.pathname.startsWith('/embed/') ? ok(embed(EP.hosted, EPISODES[EP.hosted])) : ok('<html>something new</html>');
  }
  if (url.startsWith('https://api.spotify.com/v1/search') && /show/.test(u.searchParams.get('type'))) {
    calls.search.push(u.searchParams.get('type'));
    if (search.refuse) return new Response('{}', { status: 400 });
    u.searchParams.set('type', 'track');
    const res = await before(u.toString(), init), data = await res.json(), q = u.searchParams.get('q').toLowerCase();
    const talk = /talk/.test(q);
    return Response.json({ ...data, shows: { items: talk ? [null, { id: SHOW, name: 'The Long Talk', images: [{ url: pic('640'), width: 640 }, { url: pic('64'), width: 64 }] }] : [] },
      episodes: { items: talk ? [{ id: EP.long, name: EPISODES[EP.long].title, duration_ms: 9605000, images: [{ url: pic('64'), width: 64 }] }] : [] } });
  }
  if (url.startsWith('https://api.spotify.com/v1/search')) calls.search.push(u.searchParams.get('type'));
  return before(input, init);
};
