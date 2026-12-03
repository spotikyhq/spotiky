// Browser tests for profiles: making one on /account (private first), the public spotiky.com/@name
// page, showing a playlist from its sheet, changing your handle (old links follow), and what
// visitors and the owner each see. The page talks to the real Worker code (worker/worker.mjs).
//   NODE_PATH=$(npm root -g) node e2e_profile.mjs /path/to/repo [shots-folder]
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ID1, ID2, ID3, resend, goodAnswer, fakeAI, newEnv, post, worker } from './worker/fakes.mjs';
const require = createRequire(path.join(process.env.NODE_PATH || '.', 'x.js'));
const { chromium } = require('playwright');

const ROOT = process.argv[2], SHOTS = process.argv[3];
const WORKER = 'https://spotiky-preview.spotikyhq.workers.dev';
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
const FAKE_API = `(function(){window.__calls=[];const ctrl={loadEntity(u,v,a){window.__calls.push({load:u.split(':').pop(),at:a});},play(){},pause(){},addListener(){}};
(function w(){if(!window.onSpotifyIframeApiReady)return setTimeout(w,10);window.onSpotifyIframeApiReady({createController(e,o,cb){cb(ctrl);}});})();})();`;

const env = await newEnv({ ...SECRETS, AI: fakeAI([goodAnswer]) });
let ipN = 20;
async function signIn(email) {
  await post('/auth/start', { email }, env, { ip: `8.8.8.${ipN++}` });
  const [, b] = await post('/auth/verify', { email, code: lastCode() }, env);
  return b.token;
}
const alice = await signIn('alice@example.com');
const bob = await signIn('bob@example.com');

// Alice's collection: three playlists and a code she named
const [, sug] = await post('/playlist/suggest', { items: `${ID1}$4-8,${ID2}` }, env, { token: alice });
const base = { zh: sug.labels.zh, eg: sug.labels.eg, em: sug.labels.em };
const made = [];
for (const [items, en, typed] of [[`${ID1}$4-8,${ID2}`, 'night-run', ['en']], [`${ID3}`, 'dream-state', []], [`${ID2}$10-20`, 'ocean', []]]) {
  const [st, p] = await post('/playlist/save', { items, labels: { ...base, en: { code: en }, typed } }, env, { token: alice });
  if (st !== 200) throw new Error('seed failed ' + JSON.stringify(p));
  made.push(p);
}
const [P1, P2, P3] = made;
const [, csug] = await post('/suggest', { type: 'track', id: ID1 }, env);
await post('/claim', { type: 'track', id: ID1, zh: { code: csug.zh.code, chars: csug.zh.chars, why: csug.zh.why } }, env, { token: alice, ip: '7.7.7.7' });
const CODE = csug.zh.code;

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const newCtx = async ({ token, viewport } = {}) => {
    const ctx = await browser.newContext(viewport ? { viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1200, height: 900 } });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    if (token) await ctx.addInitScript(t => localStorage.setItem('spotiky-session', JSON.stringify({ token: t, expires: Date.now() + 864e5 })), token);
    await ctx.route('**/*', async route => {
      const req = route.request(), u = req.url();
      if (u.startsWith('https://open.spotify.com/embed/iframe-api')) return route.fulfill({ contentType: 'application/javascript', body: FAKE_API });
      if (u.startsWith('https://fonts.')) return route.fulfill({ status: 404, body: '' });
      if (u.startsWith(base)) return route.continue();
      if (u.startsWith(WORKER)) {
        const method = req.method();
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
  const toastText = (page, re) => page.waitForFunction(src => [...document.querySelectorAll('.col-toast')].some(x => new RegExp(src).test(x.textContent)), re.source, { timeout: 5000 })
    .then(() => page.textContent('.col-toast'), () => page.textContent('.col-toast').catch(() => ''));
  const noteSays = (page, re) => page.waitForFunction(src => new RegExp(src).test((document.getElementById('pfHandleNote') || {}).textContent || ''), re.source, { timeout: 5000 })
    .then(() => true, () => false);
  const tileHas = (page, id, re) => page.$eval(`#colList .tile[data-id="${id}"] .sub`, (s, src) => new RegExp(src).test(s.textContent), re.source).catch(() => false);

  console.log('### Making a profile on /account');
  const actx = await newCtx({ token: alice });
  const acc = await open(actx, '/account');
  await acc.waitForSelector('.pf-card', { timeout: 8000 });
  check(/Your profile/.test(await text(acc, '.pf-card h2')) && /stays private until you make it public/.test(await text(acc, '.pf-card')),
    'before there is one, the top of /account offers to make it and says it starts private');
  check(await acc.$eval('.pf-card', c => c.nextElementSibling && c.nextElementSibling.classList.contains('col-tabs')), 'the card sits above the tabs');
  await acc.click('.pf-card >> text=Make your profile');
  await acc.waitForSelector('.pf-form #pfHandle');
  check(await acc.evaluate(() => document.activeElement && document.activeElement.id) === 'pfHandle' && /3 to 20 lowercase letters/.test(await text(acc, '#pfHandleNote')),
    'the editor opens on the handle box, with its rules');
  await acc.type('#pfHandle', 'Admin');
  check(await acc.inputValue('#pfHandle') === 'admin' && await noteSays(acc, /kept for Spotiky/), 'typed capitals become lowercase, and a handle the site keeps says so');
  await acc.fill('#pfHandle', '');
  await acc.type('#pfHandle', '@Alice');
  check(await acc.inputValue('#pfHandle') === 'alice' && await noteSays(acc, /spotiky\.com\/@alice is free/), `a leading @ is dropped and the handle is checked: "${await text(acc, '#pfHandleNote')}"`);
  await acc.fill('#pfName', 'Alice K.');
  await acc.fill('#pfBio', 'Night drives and sunrise clips.');
  check(/8\/30/.test(await text(acc, 'label[for=pfName]')) && /31\/160/.test(await text(acc, 'label[for=pfBio]')), 'name and bio count their room as you type');
  check(await acc.isChecked('.pf-switch input >> nth=0') === false, 'Public profile starts off');
  const rows = await acc.$$eval('.pf-lists label', ls => ls.map(l => l.textContent.replace(/\s+/g, ' ').trim()));
  check(rows.length === 3 && /“night-run”/.test(rows.join('|')) && /0 of 3/.test(await text(acc, '.pf-lists-head h3')), `every playlist can be picked (none yet): ${rows.join(' | ')}`);
  for (const id of [P1.id, P2.id]) {
    const i = await acc.$$eval('.pf-lists label', (ls, sid) => ls.findIndex(l => l.querySelector('.sid') && l.querySelector('.sid').textContent === sid), id);
    await acc.click(`.pf-lists li >> nth=${i} >> input[type=checkbox]`);
  }
  check(/2 of 3/.test(await text(acc, '.pf-lists-head h3')), 'the count follows the boxes');
  await shot(acc, 'profile-editor-laptop');
  await acc.click('.pf-form button[type=submit]');
  check(/Only you can see it/.test(await toastText(acc, /Profile saved/)), 'saved; the toast says only Alice can see it');
  await acc.waitForSelector('.pf-card .pf-state');
  check(/Alice K\./.test(await text(acc, '.pf-card h2')) && await text(acc, '.pf-card .pf-state') === 'Private' && /@alice, 2 playlists on it/.test(await text(acc, '.pf-card .pf-at')),
    `the card: "${await text(acc, '.pf-card h2')}", "${await text(acc, '.pf-card .pf-at')}"`);
  check(await text(acc, '.pf-card code') === 'spotiky.com/@alice' && await acc.isVisible('.pf-card >> text=Edit profile'), 'with its link and an Edit profile button');
  check(await tileHas(acc, P1.id, /On profile/) && await tileHas(acc, P2.id, /On profile/) && !(await tileHas(acc, P3.id, /On profile/)), 'the sleeves on it say On profile');
  await acc.click('.pf-card >> text=Copy link');
  check(/Only you can open it until your profile is public/.test(await toastText(acc, /Link copied/)) && await acc.evaluate(() => navigator.clipboard.readText()) === 'https://spotiky.com/@alice',
    "copying a private profile's link warns that it only opens for her");
  await shot(acc, 'profile-card-private');

  console.log('\n### Private: the owner sees it, nobody else does');
  const vctx = await newCtx();
  let vis = await open(vctx, '/@alice');
  await vis.waitForSelector('.col-empty', { timeout: 8000 });
  check(/No profile here/.test(await text(vis, '.col-empty')) && await vis.isVisible('.col-empty >> text=Make your own profile'), 'a visitor gets "No profile here", with a way to make their own');
  const own = await open(actx, '/@alice');
  await own.waitForSelector('.pf-head', { timeout: 8000 });
  check(/Only you can see this page/.test(await text(own, '.pf-banner')) && await own.isVisible('.pf-head >> text=Edit profile'), 'Alice sees her private profile, marked private, with Edit profile');
  check(await own.isHidden('#playlistView') && await own.isHidden('#subtitle'), 'a profile page has no song box or subtitle');

  console.log('\n### Making it public');
  await own.click('.pf-head >> text=Edit profile');
  await own.waitForURL(/\/account$/);
  await own.waitForSelector('.pf-form #pfName', { timeout: 8000 });
  check(await own.inputValue('#pfHandle') === 'alice' && /This is your handle/.test(await text(own, '#pfHandleNote')) && await own.inputValue('#pfName') === 'Alice K.',
    '/account#profile opens the editor with what she saved (and the address loses the #profile)');
  await own.check('.pf-switch input >> nth=0');
  await own.check('.pf-switch input >> nth=1');
  await own.click('.pf-form button[type=submit]');
  check(/public at spotiky\.com\/@alice/.test(await toastText(own, /public/)), 'the toast says where it lives now');
  check(await text(own, '.pf-card .pf-state') === 'Public', 'the card says Public');

  vis = await open(vctx, '/@alice');
  await vis.waitForSelector('.pf-head', { timeout: 8000 });
  await wait(400);
  check(await text(vis, '.pf-head h2') === 'Alice K.' && await text(vis, '.pf-head .pf-at') === '@alice' && await text(vis, '.pf-bio') === 'Night drives and sunrise clips.',
    'a visitor sees her name, handle and bio');
  check(/^2 playlists, 1 code named, on Spotiky since \w+ \d{4}$/.test(await text(vis, '.pf-meta')), `under them: "${await text(vis, '.pf-meta')}"`);
  check(await vis.isHidden('.pf-banner') && !(await vis.isVisible('.pf-head >> text=Edit profile')) && await vis.isVisible('.pf-end >> text=Make your own profile'),
    'no private banner or Edit button for a visitor, and a way to make their own');
  const tiles = await vis.$$eval('.pf-section .tile', ts => ts.map(t => t.getAttribute('href')));
  check(tiles.length === 2 && tiles.every(h => /^\/playlist\/[0-9a-z]+/.test(h)) && !(await vis.$('.shelf')), `her two playlists, as sleeves that open them (${tiles.join(', ')}); no Featured row while nothing is pinned`);
  check((await vis.$$('.pf-section .item-row')).length === 1 && (await text(vis, '.pf-section .item-row .big')) === CODE && /Codes @alice named/.test(await text(vis, '.pf-section:last-of-type h2')),
    `the code she named, under "Codes @alice named": ${CODE}`);
  check(await vis.title() === 'Alice K. · Spotiky', `the tab says "${await vis.title()}"`);
  await vis.click('.pf-head >> text=Copy link');
  check(await toastText(vis, /Link copied/) === 'Link copied' && await vis.evaluate(() => navigator.clipboard.readText()) === 'https://spotiky.com/@alice', 'Copy link puts spotiky.com/@alice on the clipboard');
  await shot(vis, 'profile-public-laptop');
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
  check(await acc.isVisible('.col-sheet >> text=Take off profile'), 'and the button turns into Take off profile');
  await acc.click('.col-sheet .sheet-close');
  check(await tileHas(acc, P3.id, /On profile/) && /3 playlists on it/.test(await text(acc, '.pf-card .pf-at')), 'its sleeve and the card count it');

  console.log('\n### A new handle');
  await acc.click('.pf-card >> text=Edit profile');
  await acc.waitForSelector('#pfHandle');
  await acc.fill('#pfHandle', 'alice.k');
  check(await noteSays(acc, /is free\. Your old link will lead here for 30 days/), `changing it says the old link keeps working: "${await text(acc, '#pfHandleNote')}"`);
  await acc.click('.pf-form button[type=submit]');
  await toastText(acc, /Profile saved/);
  check(await text(acc, '.pf-card code') === 'spotiky.com/@alice.k', 'the card has the new link');
  vis = await open(vctx, '/@alice');
  await vis.waitForURL(/\/@alice\.k$/, { timeout: 8000 }).catch(() => {});
  await vis.waitForSelector('.pf-head', { timeout: 8000 });
  check(new URL(vis.url()).pathname === '/@alice.k' && await text(vis, '.pf-head .pf-at') === '@alice.k', 'the old link takes visitors to the new one');
  const bctx = await newCtx({ token: bob });
  const bp = await open(bctx, '/account');
  await bp.waitForSelector('.pf-card');
  await bp.click('.pf-card >> text=Make your profile');
  await bp.type('#pfHandle', 'alice');
  check(await noteSays(bp, /taken/), "Bob can't take Alice's old handle while it's kept for her");
  await bp.close();
  vis = await open(vctx, '/@Alice.K/');
  await vis.waitForSelector('.pf-head', { timeout: 8000 });
  check(new URL(vis.url()).pathname === '/@alice.k', `capitals and a trailing slash settle on the plain address: ${new URL(vis.url()).pathname}`);
  vis = await open(vctx, '/@nobody.here');
  await vis.waitForSelector('.col-empty', { timeout: 8000 });
  check(/No profile here/.test(await text(vis, '.col-empty')), 'a handle nobody has: No profile here');

  console.log('\n### Phones');
  const pctx = await newCtx({ viewport: { width: 390, height: 844 } });
  // A phone's share sheet (headless Chrome has none): it records what it was handed
  await pctx.addInitScript(() => { navigator.share = d => { window.__shared = d; return Promise.resolve(); }; });
  const phone = await open(pctx, '/@alice.k');
  await phone.waitForSelector('.pf-head', { timeout: 8000 });
  await wait(400);
  const fits = await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check(fits, 'the profile fits a 390px phone without scrolling sideways');
  check(await phone.isVisible('.pf-head >> text=Share'), 'phones that can share get a Share button');
  await phone.click('.pf-head >> text=Share');
  const shared = await phone.evaluate(() => window.__shared);
  check(shared && shared.url === 'https://spotiky.com/@alice.k' && shared.title === 'Alice K. on Spotiky', `…which hands the share sheet the link: ${JSON.stringify(shared)}`);
  const plain = await open(vctx, '/@alice.k');
  await plain.waitForSelector('.pf-head', { timeout: 8000 });
  check(!(await plain.isVisible('.pf-head >> text=Share')) && await plain.isVisible('.pf-head >> text=Copy link'), 'browsers without a share sheet show only Copy link');
  await shot(phone, 'profile-public-phone', true);
  const pacc = await newCtx({ token: alice, viewport: { width: 390, height: 844 } });
  const pa = await open(pacc, '/account');
  await pa.waitForSelector('.pf-card .pf-state', { timeout: 8000 });
  await wait(300);
  check(await pa.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '/account with the card fits a phone too');
  await shot(pa, 'profile-card-phone');
  await pa.click('.pf-card >> text=Edit profile');
  await pa.waitForSelector('.pf-form #pfName');
  await wait(300);
  await shot(pa, 'profile-editor-phone');

  check(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log(`\n${pass} passed, ${fail} failed`);
  await browser.close();
  server.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
