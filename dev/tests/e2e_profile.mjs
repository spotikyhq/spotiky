// Browser tests for profiles: making and editing one in the page (on /account, and on your own
// spotiky.com/@name), private until public, linking Spotify (a round trip through a stand-in
// Spotify and the Worker's callback), "listening" from Spotify and from Spotiky's own player,
// changing your handle, and phones. The page talks to the real Worker code (worker/worker.mjs).
//   NODE_PATH=$(npm root -g) node e2e_profile.mjs /path/to/repo [shots-folder]
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ID1, ID2, ID3, resend, goodAnswer, fakeAI, newEnv, post, worker } from './worker/fakes.mjs';
const require = createRequire(path.join(process.env.NODE_PATH || '.', 'x.js'));
const { chromium } = require('playwright');

const ROOT = process.argv[2], SHOTS = process.argv[3];
const WORKER = 'https://spotiky-preview.spotikyhq.workers.dev';
const CLIENT = '0123456789abcdef0123456789abcdef';
const SECRETS = { PEPPER: 'a-long-random-pepper-for-tests-0123456789abcdef', RESEND_API_KEY: 're_test_key' };
const lastCode = () => (resend.sent[resend.sent.length - 1].text.match(/\b(\d{6})\b/) || [])[1];
let pass = 0, fail = 0; const errors = [];
const check = (ok, line) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + line); };
const wait = ms => new Promise(r => setTimeout(r, ms));

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  const fp = path.join(ROOT, p === '/' ? 'index.html' : p.slice(1));
  if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
    res.writeHead(200, { 'Content-Type': /\.js$/.test(fp) ? 'application/javascript' : 'text/html' });
    return res.end(fs.readFileSync(fp));
  }
  res.writeHead(404, { 'Content-Type': 'text/html' });
  res.end(fs.readFileSync(path.join(ROOT, '404.html')));
});
// Spotify's embed player, which reports that it's playing a moment after play()
const FAKE_API = `(function(){window.__calls=[];let cb=null,uri=null;const ctrl={loadEntity(u,v,a){uri=u;window.__calls.push({load:u.split(':').pop(),at:a});},
play(){setTimeout(()=>{if(cb)cb({data:{position:6000,duration:200000,isPaused:false,isBuffering:false,playingURI:uri}});},60);},pause(){},
addListener(e,f){if(e==='playback_update')cb=f;}};
(function w(){if(!window.onSpotifyIframeApiReady)return setTimeout(w,10);window.onSpotifyIframeApiReady({createController(e,o,c){c(ctrl);}});})();})();`;

// ---- A stand-in Spotify for the Worker ----
const sp = { users: { alice_sp: { id: 'alice_sp', display_name: 'Alice on Spotify', images: [] }, stranger: { id: 'stranger', display_name: 'Not Listed', images: [] } },
  notAllowed: new Set(['stranger']), codes: new Map(), access: new Map(), refresh: new Map(), playing: new Map(), n: 0 };
const s256 = v => createHash('sha256').update(v).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
// open.spotify.com's public pages, for linking by playlist: a playlist names its maker (music:creator)
const PL = 'P'.repeat(21) + '1';
const site = { playlists: {}, users: { alice_sp: { name: 'Alice on Spotify', image: 'https://i.scdn.co/image/ab67757000003b82aaa' } } };
const fakesFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = input instanceof Request ? input.url : String(input);
  const pl = url.match(/^https:\/\/open\.spotify\.com\/playlist\/([A-Za-z0-9]{22})$/);
  if (pl) {
    const p = site.playlists[pl[1]];
    return p ? new Response(`<html><head><title>${p.title} | Spotify</title><meta property="og:title" content="${p.title}"/>`
      + `<meta name="music:creator" content="https://open.spotify.com/user/${p.creator}"/></head></html>`) : new Response('', { status: 404 });
  }
  const us = url.match(/^https:\/\/open\.spotify\.com\/user\/([^/?#]+)$/);
  if (us) {
    const u = site.users[decodeURIComponent(us[1])];
    return u ? new Response(`<html><head><title>${u.name} on Spotify</title><meta property="og:title" content="${u.name}"/><meta property="og:image" content="${u.image}"/></head></html>`)
      : new Response('', { status: 404 });
  }
  if (url === 'https://accounts.spotify.com/api/token') {
    const f = new URLSearchParams(String(init.body));
    const c = f.get('grant_type') === 'authorization_code' ? sp.codes.get(f.get('code')) : null;
    const user = c && s256(f.get('code_verifier') || '') === c.challenge ? c.user : sp.refresh.get(f.get('refresh_token'));
    if (!user || f.get('client_id') !== CLIENT) return jsonRes({ error: 'invalid_grant' }, 400);
    const a = `acc-${++sp.n}`, r = `ref-${sp.n}`;
    sp.access.set(a, user); sp.refresh.set(r, user);
    return jsonRes({ access_token: a, token_type: 'Bearer', expires_in: 3600, refresh_token: r });
  }
  if (url.startsWith('https://api.spotify.com/v1/')) {
    const user = sp.access.get(((init.headers || {}).Authorization || '').replace('Bearer ', ''));
    if (!user) return jsonRes({ error: { status: 401 } }, 401);
    if (sp.notAllowed.has(user)) return jsonRes({ error: { status: 403 } }, 403);
    const p = url.replace('https://api.spotify.com/v1', '');
    if (p === '/me') return jsonRes({ ...sp.users[user], external_urls: { spotify: `https://open.spotify.com/user/${user}` } });
    if (p === '/me/player/currently-playing') return sp.playing.get(user) ? jsonRes(sp.playing.get(user)) : new Response(null, { status: 204 });
    if (p.startsWith('/me/player/recently-played')) return jsonRes({ items: [] });
  }
  return fakesFetch(input, init);
};

const env = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]), SPOTIFY_LINK_ID: CLIENT });
let ipN = 20;
async function signIn(email) {
  await post('/auth/start', { email }, env, { ip: `8.8.8.${ipN++}` });
  const [, b] = await post('/auth/verify', { email, code: lastCode() }, env);
  return b.token;
}
const alice = await signIn('alice@example.com');
const bob = await signIn('bob@example.com');
const carol = await signIn('carol@example.com');
const spotifyUser = new Map([[alice, 'alice_sp'], [carol, 'stranger']]);   // whose Spotify account approves a trip

// Alice's collection: three playlists and a code she named
const [, sug] = await post('/playlist/suggest', { items: `${ID1}$4-8,${ID2}` }, env, { token: alice });
const base4 = { zh: sug.labels.zh, eg: sug.labels.eg, em: sug.labels.em };
const made = [];
for (const [items, en, typed] of [[`${ID1}$4-8,${ID2}`, 'night-run', ['en']], [`${ID3}`, 'dream-state', []], [`${ID2}$10-20`, 'ocean', []]]) {
  const [st, p] = await post('/playlist/save', { items, labels: { ...base4, en: { code: en }, typed } }, env, { token: alice });
  if (st !== 200) throw new Error('seed failed ' + JSON.stringify(p));
  made.push(p);
}
const [P1, P2, P3] = made;
const [, csug] = await post('/suggest', { type: 'track', id: ID1 }, env);
await post('/claim', { type: 'track', id: ID1, zh: { code: csug.zh.code, chars: csug.zh.chars, why: csug.zh.why } }, env, { token: alice, ip: '7.7.7.7' });
const CODE = csug.zh.code;
const listenedCalls = [];

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  // Playwright doesn't pass a redirect's next request to route handlers, so these test stand-ins
  // send the browser on with a small page instead of a 302 (the real Worker answers 302)
  const hop = (route, to) => route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(to)})</script>` });
  const newCtx = async ({ token, viewport } = {}) => {
    const ctx = await browser.newContext(viewport ? { viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1200, height: 900 } });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    if (token) await ctx.addInitScript(t => { if (!localStorage.getItem('spotiky-session')) localStorage.setItem('spotiky-session', JSON.stringify({ token: t, expires: Date.now() + 864e5 })); }, token);
    await ctx.route('**/*', async route => {
      const req = route.request(), u = req.url();
      if (u.startsWith('https://open.spotify.com/embed/iframe-api')) return route.fulfill({ contentType: 'application/javascript', body: FAKE_API });
      if (u.startsWith('https://fonts.')) return route.fulfill({ status: 404, body: '' });
      // Spotify's approval page: approve as this browser's Spotify account and go back to spotiky.com
      if (u.startsWith('https://accounts.spotify.com/authorize')) {
        const q = new URL(u).searchParams;
        const code = 'code-' + (++sp.n);
        sp.codes.set(code, { challenge: q.get('code_challenge'), user: spotifyUser.get(token) });
        return hop(route, `${base}/spotify/callback?code=${code}&state=${encodeURIComponent(q.get('state'))}`);
      }
      // spotiky.com/spotify/callback is the Worker's, in front of GitHub Pages
      if (u.startsWith(base + '/spotify/callback')) {
        const cookie = (await req.allHeaders()).cookie;   // the browser's spotiky_link ticket for this trip
        const r = await worker.fetch(new Request(u.replace(base, 'https://spotiky.com'), { headers: cookie ? { Cookie: cookie } : {} }), env, { waitUntil() {}, passThroughOnException() {} });
        return r.status === 302 ? hop(route, (r.headers.get('location') || '').replace('https://spotiky.com', base)) : route.fulfill({ status: r.status, body: 'callback: ' + r.status });
      }
      if (u.startsWith(base)) return route.continue();
      if (u.startsWith(WORKER)) {
        const method = req.method();
        if (u.startsWith(WORKER + '/me/listened')) listenedCalls.push(token);
        const r = await worker.fetch(new Request(u.replace(WORKER, 'https://w.dev'), { method, headers: req.headers(), body: ['GET', 'HEAD', 'OPTIONS'].includes(method) ? undefined : req.postData() }), env);
        return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
      }
      return route.fulfill({ status: 404, body: '' });
    });
    return ctx;
  };
  const open = async (ctx, p) => {
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + p);
    return page;
  };
  const text = (page, sel) => page.textContent(sel).then(t => (t || '').replace(/\s+/g, ' ').trim(), () => '');
  const shot = async (page, name, full = false) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: full }); };
  const toastText = (page, re) => page.waitForFunction(src => [...document.querySelectorAll('.col-toast')].some(x => new RegExp(src).test(x.textContent)), re.source, { timeout: 6000 })
    .then(() => page.textContent('.col-toast'), () => page.textContent('.col-toast').catch(() => ''));
  const noteSays = (page, re) => page.waitForFunction(src => new RegExp(src).test((document.getElementById('pfHandleNote') || {}).textContent || ''), re.source, { timeout: 5000 })
    .then(() => true, () => false);
  const tileHas = (page, id, re) => page.$eval(`#colList .tile[data-id="${id}"] .sub`, (s, src) => new RegExp(src).test(s.textContent), re.source).catch(() => false);
  const sw = id => `#${id}`;

  console.log('### Making a profile on /account, in the page');
  const actx = await newCtx({ token: alice });
  const acc = await open(actx, '/account');
  await acc.waitForSelector('.pf-card', { timeout: 8000 });
  check(/Your profile/.test(await text(acc, '.pf-card h2')) && /stays private until you make it public/.test(await text(acc, '.pf-card')),
    'before there is one, the top of /account offers to make it and says it starts private');
  await acc.click('.pf-card >> text=Make your profile');
  await acc.waitForSelector('.pf-edit #pfHandle');
  check(!(await acc.$('.col-back')) && await acc.$eval('#collectionView', v => v.children[1] && v.children[1].classList.contains('pf-edit')),
    'the editor opens in the page, right where the card was (no pop-up)');
  check(await acc.evaluate(() => document.activeElement && document.activeElement.id) === 'pfHandle' && /3 to 20 lowercase letters/.test(await text(acc, '#pfHandleNote')),
    'it starts on the handle box, with its rules');
  await acc.type('#pfHandle', 'Admin');
  check(await acc.inputValue('#pfHandle') === 'admin' && await noteSays(acc, /kept for Spotiky/), 'typed capitals become lowercase, and a handle the site keeps says so');
  await acc.fill('#pfHandle', '');
  await acc.type('#pfHandle', '@Alice');
  check(await acc.inputValue('#pfHandle') === 'alice' && await noteSays(acc, /spotiky\.com\/@alice is free/), `a leading @ is dropped and the handle is checked: "${await text(acc, '#pfHandleNote')}"`);
  await acc.fill('#pfName', 'Alice K.');
  await acc.fill('#pfBio', 'Night drives and sunrise clips.');
  check(/8\/30/.test(await text(acc, 'label[for=pfName]')) && /31\/160/.test(await text(acc, 'label[for=pfBio]')), 'name and bio count their room as you type');
  check(!(await acc.isChecked(sw('pfPublic'))) && !(await acc.isChecked(sw('pfListening'))) && await acc.isVisible('#pfLinkSpotify'),
    'Public and listening start off, and Spotify can be linked');
  for (const id of [P1.id, P2.id]) {
    const i = await acc.$$eval('.pf-lists label', (ls, sid) => ls.findIndex(l => l.querySelector('.sid') && l.querySelector('.sid').textContent === sid), id);
    await acc.click(`.pf-lists li >> nth=${i} >> input[type=checkbox]`);
  }
  check(/2 of 3/.test(await text(acc, '.pf-lists-head h3')), 'the count follows the boxes');
  await shot(acc, 'profile-editor-laptop', true);
  await acc.click('.pf-edit button[type=submit]');
  check(/Only you can see it/.test(await toastText(acc, /Profile saved/)), 'saved; the toast says only Alice can see it');
  await acc.waitForSelector('.pf-card .pf-state');
  check(!(await acc.$('.pf-edit')) && await text(acc, '.pf-card .pf-state') === 'Private' && /@alice, 2 playlists on it/.test(await text(acc, '.pf-card .pf-at')),
    `the editor closes back into the card: "${await text(acc, '.pf-card h2')}", "${await text(acc, '.pf-card .pf-at')}"`);
  check(await tileHas(acc, P1.id, /On profile/) && await tileHas(acc, P2.id, /On profile/) && !(await tileHas(acc, P3.id, /On profile/)), 'the sleeves on it say On profile');
  await acc.click('.pf-card >> text=Copy link');
  check(/Only you can open it until your profile is public/.test(await toastText(acc, /Link copied/)) && await acc.evaluate(() => navigator.clipboard.readText()) === 'https://spotiky.com/@alice',
    "copying a private profile's link warns that it only opens for her");
  await acc.click('.pf-card button:has-text("Edit profile")');
  await acc.fill('#pfBio', 'Changed my mind');
  await acc.click('.pf-edit >> text=Cancel');
  check(!(await acc.$('.pf-edit')) && await acc.isVisible('.pf-card'), 'Cancel closes the editor without saving');
  await acc.click('.pf-card button:has-text("Edit profile")');
  check(await acc.inputValue('#pfBio') === 'Night drives and sunrise clips.', '…and reopening it shows what was saved');
  await acc.click('.pf-edit >> text=Cancel');

  console.log('\n### Private: the owner sees it, nobody else does');
  const vctx = await newCtx();
  let vis = await open(vctx, '/@alice');
  await vis.waitForSelector('.col-empty', { timeout: 8000 });
  check(/No profile here/.test(await text(vis, '.col-empty')) && await vis.isVisible('.col-empty >> text=Make your own profile'), 'a visitor gets "No profile here", with a way to make their own');
  const own = await open(actx, '/@alice');
  await own.waitForSelector('.pf-head', { timeout: 8000 });
  check(/Only you can see this page/.test(await text(own, '.pf-banner')) && await own.isVisible('.pf-head .pf-acts button:has-text("Edit profile")'), 'Alice sees her private profile, marked private, with Edit profile');
  check(await own.isHidden('#playlistView') && await own.isHidden('#subtitle'), 'a profile page has no song box or subtitle');

  console.log('\n### Editing on your own profile page');
  await own.click('.pf-head .pf-acts button:has-text("Edit profile")');
  await own.waitForSelector('.pf-edit #pfName', { timeout: 8000 });
  check(new URL(own.url()).pathname === '/@alice' && !(await own.$('.pf-head')) && await own.inputValue('#pfName') === 'Alice K.'
    && await own.evaluate(() => document.activeElement && document.activeElement.id) === 'pfName',
    'Edit profile turns the page into the editor, right there (same address), on her name');
  await own.check(sw('pfPublic'));
  await own.check(sw('pfCodes'));
  await own.click('.pf-edit button[type=submit]');
  check(/public at spotiky\.com\/@alice/.test(await toastText(own, /public/)), 'saving says where it lives now');
  await own.waitForSelector('.pf-head', { timeout: 8000 });
  check(!(await own.$('.pf-edit')) && !(await own.$('.pf-banner')) && /1 code named/.test(await text(own, '.pf-meta')), 'and the page shows the saved profile: public, with its code');
  await own.click('.pf-head .pf-acts button:has-text("Edit profile")');
  await own.waitForSelector('.pf-edit');
  await own.click('.pf-edit >> text=Cancel');
  check(await own.isVisible('.pf-head') && !(await own.$('.pf-edit')), 'Cancel there brings the profile back as it was');

  const deep = await open(actx, '/account#profile');
  await deep.waitForSelector('.pf-edit #pfName', { timeout: 8000 });
  check(new URL(deep.url()).hash === '' && await deep.inputValue('#pfHandle') === 'alice', 'spotiky.com/account#profile opens the editor in the page (and the address loses the #profile)');
  await deep.close();

  console.log('\n### What visitors see');
  vis = await open(vctx, '/@alice');
  await vis.waitForSelector('.pf-head', { timeout: 8000 });
  await wait(300);
  check(await text(vis, '.pf-head h2') === 'Alice K.' && await text(vis, '.pf-head .pf-at') === '@alice' && await text(vis, '.pf-bio') === 'Night drives and sunrise clips.',
    'a visitor sees her name, handle and bio');
  check(/^2 playlists, 1 code named, on Spotiky since \w+ \d{4}$/.test(await text(vis, '.pf-meta')), `under them: "${await text(vis, '.pf-meta')}"`);
  check(!(await vis.$('.pf-sp')) && !(await vis.$('.pf-now')), 'nothing about Spotify or listening while those are off');
  check(!(await vis.isVisible('.pf-head .pf-acts button:has-text("Edit profile")')) && await vis.isVisible('.pf-end >> text=Make your own profile'), 'no Edit button for a visitor, and a way to make their own');
  const tiles = await vis.$$eval('.pf-section .tile', ts => ts.map(t => t.getAttribute('href')));
  check(tiles.length === 2 && tiles.every(h => /^\/playlist\/[0-9a-z]+/.test(h)), `her two playlists, as sleeves that open them (${tiles.join(', ')})`);
  check((await vis.$$('.pf-section .item-row')).length === 1 && (await text(vis, '.pf-section .item-row .big')) === CODE, `the code she named: ${CODE}`);
  await vis.click('.pf-head >> text=Copy link');
  check(await toastText(vis, /Link copied/) === 'Link copied' && await vis.evaluate(() => navigator.clipboard.readText()) === 'https://spotiky.com/@alice', 'Copy link puts spotiky.com/@alice on the clipboard');
  await vis.click(`.pf-section .tile[href^="/playlist/${P1.id}"]`);
  await vis.waitForURL(new RegExp(`/playlist/${P1.id}`));
  await vis.waitForSelector('#rows .row.resolved', { timeout: 8000 });
  check((await vis.$$('#rows .row.resolved')).length === 2, 'a sleeve opens that playlist, ready to play');

  console.log('\n### Featured first, and one playlist at a time from its sheet');
  await post('/playlist/shelf', { id: P2.id, pinned: true }, env, { token: alice });
  vis = await open(vctx, '/@alice');
  await vis.waitForSelector('.pf-head', { timeout: 8000 });
  check((await vis.$$eval('.shelf .tile', ts => ts.map(t => t.getAttribute('href')))).every(h => h.startsWith(`/playlist/${P2.id}`))
    && /More playlists/.test(await text(vis, '.pf-section h2')), 'a pinned playlist stands on the Featured shelf; the rest are under More playlists');
  await acc.goto(base + '/account');
  await acc.waitForSelector('#colList .tile');
  await acc.click(`#colList .tile[data-id="${P3.id}"]`);
  await acc.waitForSelector('.col-sheet .sheet-acts');
  await acc.click('.col-sheet >> text=Show on profile');
  check(/^On your profile$/.test((await toastText(acc, /On your profile/)).trim()), 'Show on profile in its sheet puts it on');
  await acc.click('.col-sheet .sheet-close');
  check(await tileHas(acc, P3.id, /On profile/) && /3 playlists on it/.test(await text(acc, '.pf-card .pf-at')), 'its sleeve and the card count it');

  console.log('\n### Linking Spotify with a playlist (anyone can)');
  await acc.click('.pf-card button:has-text("Edit profile")');
  await acc.click('#pfLinkSpotify');
  await acc.waitForSelector('.pf-claim code', { timeout: 8000 });
  const claimCode = await text(acc, '.pf-claim code');
  check(/^spotiky-[0-9a-z]{6}$/.test(claimCode) && !(await acc.$('.col-back')) && new URL(acc.url()).pathname === '/account',
    `Link Spotify opens the steps right in the editor, with a code to name a playlist: ${claimCode}`);
  await acc.$eval('.pf-claim', n => n.scrollIntoView({ block: 'center' }));
  await shot(acc, 'profile-claim-steps');
  await acc.click('.pf-claim button:has-text("Copy")');
  check(await acc.evaluate(() => navigator.clipboard.readText()) === claimCode, 'Copy puts the code on the clipboard');
  site.playlists[PL] = { title: 'Late drives', creator: 'alice_sp' };
  await acc.fill('#pfPlaylist', `https://open.spotify.com/playlist/${PL}?si=abc123`);
  await acc.click('#pfCheckPlaylist');
  const notYet = await acc.waitForFunction(() => /isn't named/.test(document.querySelector('.pf-sp-box .pf-note').textContent), null, { timeout: 8000 }).then(() => true, () => false);
  check(notYet, `before the playlist is renamed, it says so: "${await text(acc, '.pf-sp-box .pf-note')}"`);
  site.playlists[PL].title = `Late drives ${claimCode}`;
  await acc.press('#pfPlaylist', 'Enter');
  check(/Linked as Alice on Spotify/.test(await toastText(acc, /Linked as/)) && await acc.$('.pf-edit'), 'renamed: Enter checks it again, "Linked as Alice on Spotify", and the editor stays open (Enter there doesn\'t save the form)');
  await acc.waitForSelector('#pfSpotify');
  check(await acc.isChecked('#pfSpotify') && /on Spotify as Alice on Spotify/.test(await text(acc, '.pf-sp-box')) && await acc.isVisible('#pfSignInSpotify'),
    '"Show my Spotify account" is switched on, ready to save, and sign-in is offered for what she plays on Spotify');
  await shot(acc, 'profile-editor-linked', true);
  await acc.check(sw('pfListening'));
  await acc.click('.pf-edit button[type=submit]');
  await toastText(acc, /Profile saved/);
  check(await acc.evaluate(() => localStorage.getItem('spotiky-listening')) === '1', 'with listening on, this browser knows to send what she plays');
  vis = await open(vctx, '/@alice');
  await vis.waitForSelector('.pf-sp', { timeout: 8000 });
  check(await text(vis, '.pf-sp') === 'On Spotify as Alice on Spotify' && await vis.getAttribute('.pf-sp a', 'href') === 'https://open.spotify.com/user/alice_sp' && !(await vis.$('.pf-now')),
    `visitors see "${await text(vis, '.pf-sp')}", linked to her Spotify page`);

  console.log('\n### Spotify sign-in, for what she plays there (approved accounts only)');
  await acc.click('.pf-card button:has-text("Edit profile")');
  await acc.fill('#pfBio', 'Unsaved words');
  await acc.click('#pfSignInSpotify');
  check(/Save your changes first/.test(await text(acc, '.pf-sp-box .pf-note')) && new URL(acc.url()).pathname === '/account', 'with unsaved changes, signing in asks to save first (it leaves the page)');
  await acc.click('.pf-edit >> text=Cancel');
  await acc.click('.pf-card button:has-text("Edit profile")');
  await Promise.all([acc.waitForURL(/spotify=linked/, { timeout: 10000 }), acc.click('#pfSignInSpotify')]);
  check(/Spotify linked as Alice on Spotify/.test(await toastText(acc, /Spotify linked/)), 'off to Spotify and back, in the same browser: "Spotify linked as Alice on Spotify"');
  await acc.waitForSelector('.pf-edit #pfSpotify', { timeout: 8000 });
  check(!/spotify=/.test(acc.url()) && await acc.isChecked('#pfSpotify') && !(await acc.$('#pfSignInSpotify')),
    'back in the editor, signed in now (so no sign-in button), still shown, with a clean address');
  await acc.click('.pf-edit >> text=Cancel');
  sp.playing.set('alice_sp', { is_playing: true, progress_ms: 83400, item: { id: ID1, type: 'track', name: 'Blinding Lights', artists: [{ name: 'The Weeknd' }], album: { images: [] } } });
  vis = await open(vctx, '/@alice');
  await vis.waitForSelector('.pf-now', { timeout: 8000 });
  const listenAlong = await vis.getAttribute('.pf-now a.act', 'href');
  check(/Listening now on Spotify/.test(await text(vis, '.pf-now .hd')) && await text(vis, '.pf-now .tt') === 'Blinding Lights' && await text(vis, '.pf-now .by') === 'The Weeknd'
    && new RegExp(`^/track/${ID1}\\$8\\d$`).test(listenAlong) && await text(vis, '.pf-now a.act') === 'Listen along',
    `visitors see what she's playing now, with Listen along at the same moment (${listenAlong})`);
  await shot(vis, 'profile-listening-laptop');
  const cctx = await newCtx({ token: carol });
  const cp = await open(cctx, '/account');
  await cp.waitForSelector('.pf-card');
  await cp.click('.pf-card >> text=Make your profile');
  await cp.click('#pfLinkSpotify');
  await cp.waitForSelector('.pf-claim');
  await Promise.all([cp.waitForURL(/spotify=not-allowed/, { timeout: 10000 }), cp.click('.pf-claim button:has-text("Sign in with Spotify instead")')]);
  check(/only the accounts on its list can link/.test(await toastText(cp, /didn't allow/)), "sign-in for an account Spotify hasn't approved comes back with a plain reason");

  console.log('\n### Listening on Spotiky');
  await post('/profile/save', { handle: 'bobby', name: 'Bob', public: true, showListening: true }, env, { token: bob });
  const bctx = await newCtx({ token: bob });
  const bp = await open(bctx, `/track/${ID3}$5-20`);
  await bp.waitForFunction(() => window.__calls && window.__calls.length > 0, null, { timeout: 8000 });
  await wait(1600);
  check(listenedCalls.filter(t => t === bob).length === 1, 'Bob plays a clip here, and the page sends it once');
  vis = await open(vctx, '/@bobby');
  await vis.waitForSelector('.pf-now', { timeout: 8000 });
  await vis.waitForFunction(() => document.querySelector('.pf-now .tt').textContent !== 'A song', null, { timeout: 8000 }).catch(() => {});
  check(/Listening now on Spotiky/.test(await text(vis, '.pf-now .hd')) && await text(vis, '.pf-now .tt') === 'Dreams' && /Fleetwood Mac/.test(await text(vis, '.pf-now'))
    && /Clip 0:05–0:20/.test(await text(vis, '.pf-now')) && await vis.getAttribute('.pf-now a.act', 'href') === `/track/${ID3}$5-20`,
    `his profile shows it: "${await text(vis, '.pf-now')}", and Play it opens the same clip`);
  const playIn = async (ctx, p) => {
    const pg = await open(ctx, p);
    await pg.waitForFunction(() => window.__calls && window.__calls.length > 0, null, { timeout: 8000 });
    await wait(1600);
    return pg;
  };
  await playIn(cctx, `/track/${ID2}`);
  check(listenedCalls.filter(t => t === carol).length === 0, "Carol's browser learned on /account that her profile doesn't show listening, so it sends nothing");
  const dave = await signIn('dave@example.com');
  const dctx = await newCtx({ token: dave });
  await playIn(dctx, `/track/${ID2}`);
  const dp = await playIn(dctx, `/track/${ID1}`);
  check(listenedCalls.filter(t => t === dave).length === 1 && await dp.evaluate(() => localStorage.getItem('spotiky-listening')) === '0',
    "a browser that doesn't know yet sends one play, is told no, and sends nothing after that");

  console.log('\n### A new handle');
  await acc.goto(base + '/account');
  await acc.waitForSelector('.pf-card');
  await acc.click('.pf-card button:has-text("Edit profile")');
  await acc.fill('#pfHandle', 'alice.k');
  check(await noteSays(acc, /is free\. Your old link will lead here for 30 days/), `changing it says the old link keeps working: "${await text(acc, '#pfHandleNote')}"`);
  await acc.click('.pf-edit button[type=submit]');
  await toastText(acc, /Profile saved/);
  check(await text(acc, '.pf-card code') === 'spotiky.com/@alice.k', 'the card has the new link');
  vis = await open(vctx, '/@alice');
  await vis.waitForURL(/\/@alice\.k$/, { timeout: 8000 }).catch(() => {});
  await vis.waitForSelector('.pf-head', { timeout: 8000 });
  check(new URL(vis.url()).pathname === '/@alice.k' && await text(vis, '.pf-head .pf-at') === '@alice.k', 'the old link takes visitors to the new one');
  vis = await open(vctx, '/@Alice.K/');
  await vis.waitForSelector('.pf-head', { timeout: 8000 });
  check(new URL(vis.url()).pathname === '/@alice.k', `capitals and a trailing slash settle on the plain address: ${new URL(vis.url()).pathname}`);
  vis = await open(vctx, '/@nobody.here');
  await vis.waitForSelector('.col-empty', { timeout: 8000 });
  check(/No profile here/.test(await text(vis, '.col-empty')), 'a handle nobody has: No profile here');

  console.log('\n### Phones');
  const pctx = await newCtx({ viewport: { width: 390, height: 844 } });
  await pctx.addInitScript(() => { navigator.share = d => { window.__shared = d; return Promise.resolve(); }; });   // a phone's share sheet
  const phone = await open(pctx, '/@alice.k');
  await phone.waitForSelector('.pf-now', { timeout: 8000 });
  await wait(400);
  check(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'the profile fits a 390px phone without scrolling sideways');
  await phone.click('.pf-head >> text=Share');
  const shared = await phone.evaluate(() => window.__shared);
  check(shared && shared.url === 'https://spotiky.com/@alice.k' && shared.title === 'Alice K. on Spotiky', `Share hands the phone's share sheet the link: ${JSON.stringify(shared)}`);
  await shot(phone, 'profile-public-phone', true);
  const plain = await open(vctx, '/@alice.k');
  await plain.waitForSelector('.pf-head', { timeout: 8000 });
  check(!(await plain.isVisible('.pf-head >> text=Share')) && await plain.isVisible('.pf-head >> text=Copy link'), 'browsers without a share sheet show only Copy link');
  const pacc = await newCtx({ token: alice, viewport: { width: 390, height: 844 } });
  const pa = await open(pacc, '/account');
  await pa.waitForSelector('.pf-card .pf-state', { timeout: 8000 });
  await pa.click('.pf-card button:has-text("Edit profile")');
  await pa.waitForSelector('.pf-edit #pfName');
  await wait(300);
  check(await pa.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'the editor fits a phone too');
  await shot(pa, 'profile-editor-phone', true);

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  server.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); if (errors.length) console.error('page errors: ' + errors.join(' | ')); process.exit(1); });
