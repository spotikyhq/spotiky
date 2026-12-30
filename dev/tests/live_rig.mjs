// What the live rooms' browser tests (e2e_live.mjs) run on: the site served from the repo, the real
// Worker code answering its calls, made-up songs, and stand-ins for Spotify's players (as many as a
// page makes, each keeping time), Twitch's chat, the search and the typeface.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { goodAnswer, fakeAI, newEnv, worker, SONGS, PAGES } from './worker/fakes.mjs';
const require = createRequire(path.join(process.env.NODE_PATH || '.', 'x.js'));
const { chromium } = require('playwright');

export const WORKER = 'https://spotiky-preview.spotikyhq.workers.dev';
export const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// [title, artist, seconds, color of its cover]
export const TUNES = [
  ['Glass Harbour', 'Neon Tide', 212, '#5b8fd6'], ['Half the Moon', 'Neon Tide', 187, '#d6a15b'], ['Slow Signal', 'Neon Tide', 243, '#7bc48a'], ['Everything After the Rain', 'Neon Tide', 226, '#9a7bd0'],
  ['Kerosene', 'Neon Tide', 171, '#e06a4a'], ['Paper Tigers at Dawn', 'Neon Tide', 205, '#e3c84f'], ['Call Me When It Snows (feat. Ola Brandt)', 'Neon Tide, Ola Brandt', 198, '#8fd3e0'], ['7 Exits', 'Neon Tide', 164, '#c94f7c'],
  ['The Long Way Down', 'Neon Tide', 251, '#4f7a5b'], ['Hush', 'Neon Tide', 149, '#b0b0b0'],
  ['Marigold Season', 'Juno Vale', 201, '#f0a030'], ['Neon Prayer', 'The Low Lights', 219, '#ff5fa2'], ['Tell Your Mother I Tried', 'Casimir & the Vans', 233, '#6a5acd'], ['Bad Weather Friends', 'Juno Vale', 176, '#2f9e8f'],
  ['Supermarket Flowers in the Dark', 'Ola Brandt', 208, '#a34a4a'], ['夜の標本', 'みなも', 254, '#2e3a6e'], ['Ghost of a Good Time - 2011 Remaster', 'The Low Lights', 191, '#777777'], ['Ay, Corazón', 'Los Faros', 183, '#d1495b'],
  ['Midnight Bakery', 'Juno Vale', 195, '#c58f5c'], ['Echo Park', 'Casimir & the Vans', 222, '#588157'],
];
export const tid = i => ('LV' + String(i).padStart(3, '0')).padEnd(22, 'x');
export const ARTIST = 'N'.repeat(21) + '7';
const entity = e => `<!DOCTYPE html><html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: e } } } } })}</script></body></html>`;
TUNES.forEach(([title, artist, secs], i) => {
  SONGS[tid(i)] = [title, artist];
  PAGES[tid(i)] = entity({ type: 'track', name: title, title, artists: [{ name: artist }], duration: secs * 1000, coverArt: { sources: [{ url: `https://image-cdn-ak.spotifycdn.com/image/cover${i}`, width: 300, height: 300 }] } });
});
PAGES[ARTIST] = entity({ type: 'artist', name: 'Neon Tide', title: 'Neon Tide', subtitle: 'Top tracks',
  trackList: Array.from({ length: 10 }, (_, i) => ({ uri: `spotify:track:${tid(i)}`, title: TUNES[i][0], subtitle: TUNES[i][1], duration: TUNES[i][2] * 1000 })),
  visualIdentity: { image: [{ url: 'https://image-cdn-fa.spotifycdn.com/image/artistphoto', maxWidth: 640 }] } });

export const state = { searches: [], down: false, searchDown: false };   // down: the Worker can't be reached
const plainFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url === 'https://accounts.spotify.com/api/token' && String(init.body || '').includes('client_credentials')) return Response.json({ access_token: 'search-token', expires_in: 3600 });
  if (url.startsWith('https://api.spotify.com/v1/search?')) {
    const p = new URL(url).searchParams, q = p.get('q').toLowerCase();
    state.searches.push(q);
    if (state.searchDown) return new Response('{}', { status: 503 });
    if (p.get('type') === 'artist') return Response.json({ artists: { items: 'neon tide'.includes(q) ? [{ id: ARTIST, name: 'Neon Tide', images: [{ url: 'https://i.scdn.co/image/artistphoto', width: 320 }] }, { id: 'M'.repeat(21) + '7', name: 'Neon Tide Tribute', images: [] }] : [] } });
    const words = q.split(' ');
    const hits = TUNES.map((t, i) => [t, i]).filter(([t]) => words.every(w => `${t[0]} ${t[1]}`.toLowerCase().includes(w))).slice(0, 8);
    return Response.json({ tracks: { items: hits.map(([t, i]) => ({ id: tid(i), name: t[0], artists: t[1].split(', ').map(name => ({ name })), duration_ms: t[2] * 1000,
      album: { images: [{ url: `https://i.scdn.co/image/cover${i}`, width: 300, height: 300 }] } })) } });
  }
  if (url.startsWith('https://lrclib.net/')) return new URL(url).pathname === '/api/get' ? new Response('{"statusCode":404}', { status: 404 }) : new Response('[]', { status: 200 });
  if (url.startsWith('https://itunes.apple.com/')) return new Response('Forbidden', { status: 403 });
  return plainFetch(input, init);
};

// Spotify's iFrame API, with players that keep time and say so four times a second. window.__players
// has them in the order they were made, with everything the page asked of each. As the real one was
// seen to do (December 2026): the first report of a song comes without its length; and with nobody
// logged in it has a preview of 22 to 30 seconds, and sits at its end, silent but "playing", when it
// was asked to start later than that. A podcast episode's preview is a minute.
const FAKE_API = `(function(){
  window.__players=[];window.__preview=${'${PREVIEW}'};
  function make(el,opts,cb){
    const box=document.createElement('div');box.className='fake-embed';box.style.cssText='height:'+(opts.height||80)+'px;display:flex;align-items:center;padding:0 16px;color:#cfcfcf;font-size:14px';el.replaceWith(box);
    const p={asked:[],uri:null,pos:0,playing:false,dur:200000,box};let hear=null,last=0;
    const len=()=>window.__preview?/episode/.test(p.uri||'')?60000:(p.id&&p.id.charCodeAt(4)%2?22075:29713):(window.__secs||{})[p.id]*1000||200000;
    const tell=()=>{box.textContent='Spotify: '+(p.uri?p.id.slice(0,5):'')+' '+(p.playing?'playing':'ready')+' '+(p.pos/1000).toFixed(0)+'s';if(hear&&p.uri)hear({data:{position:Math.round(p.pos),duration:len(),isPaused:!p.playing,isBuffering:false,playingURI:p.uri}});};
    const step=()=>{const t=performance.now();if(p.playing&&!(window.__preview&&p.from*1000>=len())){p.pos+=t-last;if(p.pos>=len()){p.pos=len();p.playing=false;}}last=t;};
    setInterval(()=>{if(!p.playing)return;step();tell();},250);
    const c={loadEntity(u,v,a){step();p.uri=u;p.id=u.split(':').pop();p.from=a||0;p.pos=Math.min((a||0)*1000,len());p.playing=false;p.asked.push({load:p.id,at:a,t:Date.now()});tell();},
      play(){last=performance.now();p.playing=true;p.asked.push({play:p.id,t:Date.now()});if(hear)hear({data:{position:0,duration:0,isPaused:false,isBuffering:true,playingURI:''}});setTimeout(tell,40);},
      pause(){step();if(p.playing)p.asked.push({pause:p.id,t:Date.now()});p.playing=false;tell();},
      resume(){last=performance.now();p.playing=true;p.asked.push({resume:p.id});tell();},togglePlay(){p.playing?c.pause():c.resume();},
      addListener(e,f){if(e==='playback_update')hear=f;},destroy(){}};
    window.__players.push(p);setTimeout(()=>cb(c),30);
  }
  (function w(){if(!window.onSpotifyIframeApiReady)return setTimeout(w,10);window.onSpotifyIframeApiReady({createController:make});})();})();`;
// Twitch's chat server, in the page: window.__say(who, name, text) puts a line in the chat of every channel joined
const FAKE_TWITCH = `(function(){const Real=window.WebSocket;window.__chats=[];
  window.WebSocket=function(url,...rest){if(!/irc-ws\\.chat\\.twitch\\.tv/.test(url))return new Real(url,...rest);
    const ws={sent:[],channel:null,close(){this.closed=true;setTimeout(()=>ws.onclose&&ws.onclose(),0);},send(line){ws.sent.push(line);const m=line.match(/^JOIN #(\\S+)/);if(!m)return;
      if(m[1]==='nobody_here')return;ws.channel=m[1];setTimeout(()=>ws.onmessage&&ws.onmessage({data:'@emote-only=0;room-id=1 :tmi.twitch.tv ROOMSTATE #'+m[1]+'\\r\\n'}),20);}};
    window.__chats.push(ws);setTimeout(()=>ws.onopen&&ws.onopen(),10);return ws;};
  window.__say=(who,name,text)=>{for(const ws of window.__chats)if(ws.channel&&!ws.closed)ws.onmessage({data:'@badge-info=;color=#1E90FF;display-name='+name+';emotes=;id=x :'+who+'!'+who+'@'+who+'.tmi.twitch.tv PRIVMSG #'+ws.channel+' :'+text+'\\r\\n'});};})();`;

export async function rig(root, fontFile) {
  const env = await newEnv({ PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', AI: fakeAI([goodAnswer]), SPOTIFY_SEARCH_ID: 'c'.repeat(32), SPOTIFY_SEARCH_SECRET: 'search-secret' });
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split(/[?#]/)[0]), fp = path.join(root, p === '/' ? 'index.html' : p.slice(1));
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { 'Content-Type': /\.js$/.test(fp) ? 'application/javascript' : /\.json$/.test(fp) ? 'application/json' : 'text/html' });
      return res.end(fs.readFileSync(fp));
    }
    res.writeHead(404, { 'Content-Type': 'text/html' });
    res.end(fs.readFileSync(path.join(root, '404.html')));
  });
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=document-user-activation-required'] });
  const calls = [], errors = [];
  let visitors = 0;
  // A visitor: a browser of their own, with an address of their own
  async function visitor({ phone, size, locale, preview, quiet } = {}) {
    const ip = `10.1.0.${++visitors}`;
    const ctx = await browser.newContext({ ...(phone ? { viewport: size || { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: size || { width: 1280, height: 860 } }), ...(locale ? { locale } : {}) });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    await ctx.addInitScript(FAKE_TWITCH);
    await ctx.addInitScript(secs => { window.__secs = secs; }, Object.fromEntries(TUNES.map((t, i) => [tid(i), t[2]])));
    if (quiet) await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true }));
    await ctx.route('**/*', async route => {
      const req = route.request(), u = req.url();
      if (u.startsWith('https://open.spotify.com/embed/iframe-api')) return route.fulfill({ contentType: 'application/javascript', body: FAKE_API.replace('${PREVIEW}', preview ? 'true' : 'false') });
      if (u.startsWith(base)) return route.continue();
      if (u.startsWith(WORKER)) {
        if (state.down) return route.abort('internetdisconnected');
        const method = req.method(), at = new URL(u);
        calls.push({ what: `${method} ${at.pathname}`, body: req.postData(), ip });
        const r = await worker.fetch(new Request(u.replace(WORKER, 'https://w.dev'), { method, headers: { ...req.headers(), 'CF-Connecting-IP': ip }, body: ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : req.postData() }), env);
        return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) }).catch(() => {});
      }
      const pic = u.match(/^https:\/\/(?:i\.scdn\.co|image-cdn-[a-z]+\.spotifycdn\.com)\/image\/(.+)$/);
      if (pic) {
        const n = (pic[1].match(/^cover(\d+)$/) || [])[1], color = n ? TUNES[n][3] : '#c9a27a';
        return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="${color}"/><circle cx="${n ? 80 + n * 9 : 150}" cy="190" r="70" fill="#fff" opacity=".55"/><path d="M0 240L300 ${n ? 120 + n * 6 : 200}V300H0z" fill="#000" opacity=".35"/></svg>` });
      }
      if (fontFile && u.startsWith('https://fonts.googleapis.com/css2?family=Archivo')) {
        return route.fulfill({ contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: "@font-face{font-family:'Archivo';font-weight:100 900;font-stretch:62% 125%;font-display:swap;src:url(https://fonts.gstatic.com/archivo.woff2) format('woff2')}" });
      }
      if (fontFile && u === 'https://fonts.gstatic.com/archivo.woff2') return route.fulfill({ contentType: 'font/woff2', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(fontFile) });
      return route.fulfill({ status: 404, body: '' });
    });
    return ctx;
  }
  async function open(ctx, p) {
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${p}: ${e.message}`));
    await page.goto(base + p);
    return page;
  }
  const close = async () => { await browser.close(); server.close(); };
  return { env, base, browser, calls, errors, visitor, open, close };
}
