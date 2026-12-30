// Browser tests for the real charts: a country's charts side by side, one tap to play any of them, places
// and how far songs moved, and what's there when the Worker or Apple isn't.
//   NODE_PATH=$(npm root -g) node e2e_charts.mjs /path/to/repo [shots-folder] [archivo.woff2]
import path from 'node:path';
import { rig } from './live_rig.mjs';
import { LISTS, setList, seq, sid, world, TUNE } from './worker/charts.mjs';

const ROOT = process.argv[2], SHOTS = process.argv[3], FONT = process.argv[4];
let pass = 0, fail = 0;
const check = (ok, line) => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + line); };
const { env, calls, errors, visitor, open, close } = await rig(ROOT, FONT);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `charts_${name}.png`) }); };
const until = (page, fn, arg, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);
const text = (page, sel) => page.locator(sel).first().innerText({ timeout: 3000 }).then(t => t.replace(/\s+/g, ' ').trim(), () => '');
const playing = p => p.evaluate(() => { const x = (window.__players || []).find(y => y.playing); return x ? x.uri || x.id : null; });
const cards = p => p.$$eval('.real-charts > li', ls => ls.map(l => l.innerText.replace(/\s+/g, ' ').trim()));

setList(LISTS.caTop, 'Top 50 - Canada', seq(1, 50));
setList(LISTS.caWeek, 'Top Songs - Canada', [3, 1, 2, ...seq(4, 47)]);
world.apple.ca = [2, 1, 900, ...seq(3, 40)];
world.itunes.ca = [7, 8, 9, ...seq(20, 30)];
setList(LISTS.hot100, 'Billboard Hot 100', seq(1, 99));
setList(LISTS.usTop, 'Top 50 - USA', seq(1, 50));
world.apple.us = seq(1, 60);
const phone = await visitor({ phone: true }), pc = await visitor({ size: { width: 1280, height: 1000 } });
const wide = p => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

try {
  console.log('### The charts page');
  let p = await open(phone, '/charts/ca');
  check(await until(p, () => document.querySelectorAll('.real-charts ol').length === 5, null, 30000), `Canada’s, as they’re read: ${(await cards(p)).map(c => c.split(' 1 ')[0]).join(' | ')}`);
  const list = await cards(p);
  check(/^Every chart in one Spotify \+ Apple Music 1 Song/.test(list[0]) && /^Spotify Top 50 Updated daily 1 Song 1 Artist 1 2 Song 2/.test(list[1]) && /^Apple Music Top 100 Updated daily 1 Song 2/.test(list[2]) && /^Spotify Top Songs Updated weekly/.test(list[3]) && /^iTunes Top 100/.test(list[4]),
    `each with who makes it, how often, and its top three: ${list[2].slice(0, 80)}`);
  check((await p.$$eval('.real-charts a', as => as.map(a => a.getAttribute('href')))).every(h => /^\/charts\/ca\/[a-z-]+#play$/.test(h)), 'a tap on any opens it and plays it');
  check(await wide(p), 'nothing runs off a phone’s screen');
  await shot(p, 'index_phone');
  await p.selectOption('#countryPick', 'us');
  check(await until(p, () => /Billboard Hot 100/.test(document.querySelector('.real-charts').innerText) && document.querySelectorAll('.real-charts ol').length >= 4, null, 30000) && new URL(p.url()).pathname === '/charts/us', 'picking the United States brings Billboard’s, at its own address');
  await p.goto(new URL('/charts/us/spotify', p.url()).href);
  check(await until(p, () => /most played songs on Spotify in the United States/.test(document.querySelector('#sourceHead').innerText)), 'in the United States, not in United States');
  await p.goto(new URL('/charts/us', p.url()).href);
  await p.waitForSelector('.genre-chips a');
  check((await p.$$eval('.genre-chips a', as => as[0].getAttribute('href'))).endsWith('/us#play'), 'and its genres');
  p = await open(phone, '/charts');
  check(await until(p, () => document.querySelector('#countryPick') && document.querySelector('#countryPick').value === 'us'), 'the country is remembered');
  await p.selectOption('#countryPick', 'world');
  check(await until(p, () => /Global Top 40|Viral Hits/.test(document.querySelector('.real-charts').innerText)), 'and there’s the whole world');

  console.log('### One tap');
  p = await open(phone, '/charts/ca');
  await until(p, () => document.querySelectorAll('.real-charts ol').length === 5, null, 30000);
  await Promise.all([p.waitForURL('**/charts/ca/apple**'), p.click('.real-charts a[href="/charts/ca/apple#play"]')]);
  check(await until(p, () => (window.__players || []).some(x => x.playing), null, 20000) && /CH0+2$/.test(await playing(p)), `Apple Music’s Top 100 plays, number one first (${await playing(p)})`);
  await until(p, () => document.querySelectorAll('.row.resolved').length > 10);
  check(await p.$$eval('.row.charted .place b', b => b.slice(0, 4).map(x => x.textContent).join()) === '1,2,4,5', 'with the chart’s own numbers: the song that isn’t on Spotify leaves a gap');
  check(/42 of its 43 songs are on Spotify/.test(await text(p, '#sourceHead')), `and it says so: “${(await text(p, '#sourceHead')).match(/The 43[^.]*\.[^.]*\./)}”`);
  check(!(await p.$('.mv')) && /only just started following/.test(await p.$eval('#sourceHead details', d => d.textContent)), 'nothing is said about moves on the first day');
  check(await p.$$eval('.row.charted:not(.playing) .times', ts => ts.every(t => t.offsetParent === null)) && await p.isVisible('.row.charted.playing .times'), 'only the song that’s playing shows its times');
  check(await p.$$eval('.row.charted .title', ts => ts.slice(0, 12).every(t => t.scrollWidth <= t.clientWidth + 1)) && await wide(p), 'so names fit');
  await p.click('.row.charted:nth-child(5) .chip');
  check(await until(p, id => (window.__players || []).some(x => x.playing && (x.uri || x.id).endsWith(id)), sid(5)), 'a tap on a song’s name plays it');
  await shot(p, 'chart_phone');
  check(await p.isVisible('.list-actions .list-room'), 'and a live room is a tap away, as before');
  await p.click('.place-charts a[href="/charts/ca/all#play"]');
  await p.waitForURL('**/charts/ca/all**');
  check(await until(p, () => document.querySelectorAll('.row.charted .on-charts').length > 10) && await text(p, '.on-charts') === 'Spotify 1 · Apple Music 2', `Every chart in one, from there: “${await text(p, '.on-charts')}”`);
  check(/The 50 biggest songs in Canada right now, from Spotify and Apple Music’s charts together/.test(await text(p, '#sourceHead')), 'and what it’s made of');

  console.log('### Genres');
  world.itunes['ca/18'] = [9, 6, ...seq(100, 40).map(n => n * 3)];
  setList(LISTS.rapcaviar, 'RapCaviar', seq(201, 50));
  setList(LISTS.phonk, 'phonk', seq(300, 60));
  p = await open(phone, '/charts/ca');
  check(await until(p, () => document.querySelectorAll('.genre-cards li').length === 3, null, 20000), `the genres Canada listens to most: ${(await p.$$eval('.genre-cards li', ls => ls.map(l => l.innerText.replace(/\s+/g, ' ').trim()))).join(' | ')}`);
  check(await until(p, () => document.querySelectorAll('.genre-cards img').length === 3) && await wide(p), 'each with its first song’s cover, two side by side on a phone');
  await p.locator('.genre-cards').scrollIntoViewIfNeeded();
  await shot(p, 'genre_cards');
  await Promise.all([p.waitForURL('**/charts/genre/hip-hop/ca**'), p.click('.genre-cards a[href="/charts/genre/hip-hop/ca#play"]')]);
  check(await until(p, () => (window.__players || []).some(x => x.playing), null, 20000) && /^Hip-Hop/.test(await text(p, '#sourceHead h2')), 'a tap plays hip-hop');
  check((await p.$$eval('.place-charts a', as => as.map(a => a.textContent))).join('|') === 'Every chart in one|iTunes Top 100|On Spotify|On Apple Music|RapCaviar|Most Necessary|Beats & Rhymes|Hip-Hop Risers|Last.fm'
    || !(await p.$('.place-charts a:text-is("Last.fm")')), `its charts, a tap away: ${(await p.$$eval('.place-charts a', as => as.map(a => a.textContent))).join(', ')}`);
  check(/The 50 biggest Hip-Hop songs in Canada right now, from iTunes, Spotify and Apple Music’s charts together|from Spotify and Apple Music’s charts together/.test(await text(p, '#sourceHead')), `“${(await text(p, '#sourceHead')).match(/The \d+ biggest[^.]*\./)}”`);
  await shot(p, 'genre_all');
  await p.click('.place-charts a:has-text("On Apple Music")');
  await p.waitForURL('**/charts/genre/hip-hop/ca/apple**');
  check(await until(p, () => /of all songs/.test((document.querySelector('.on-charts') || {}).textContent || '')) && /Hip-Hop songs on the Apple Music Top 100 in Canada, in their order there/.test(await text(p, '#sourceHead')), `on Apple Music alone, with the place on the whole chart: “${await text(p, '.on-charts')}”`);
  await p.goto(new URL('/charts/genre/hip-hop/ca/rapcaviar', p.url()).href);
  check(await until(p, () => document.querySelectorAll('.row.charted').length === 50) && /picked by Spotify’s editors/.test(await text(p, '#sourceHead')) && /not a ranking/.test(await p.$eval('#sourceHead details', d => d.textContent)), 'RapCaviar, said to be a pick');
  await p.goto(new URL('/charts/genre/phonk', p.url()).href);
  check(await until(p, () => document.querySelectorAll('.row.charted').length === 60) && /^\/charts\/genre\/phonk\/(world|[a-z]{2})$/.test(new URL(p.url()).pathname), 'a niche one opens on its playlist, with a country written into the address');
  check(await wide(p), 'nothing runs off a phone’s screen');

  console.log('### How far songs moved');
  const ago = Date.now() - 26 * 3600000;
  env.DB.sql.exec(`UPDATE charts SET began = ${ago}, changed = ${ago}, checked = ${ago}, tried = ${ago} WHERE key LIKE 'ca:%'`);
  for (const r of env.DB.sql.prepare("SELECT key, seen FROM charts WHERE key LIKE 'ca:%'").all()) {   // as if they had been read yesterday
    env.DB.sql.prepare('UPDATE charts SET seen = ? WHERE key = ?').run(JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(r.seen)).map(([k, v]) => [k, [v[0] - 1, v[1], v[2] - 1]]))), r.key);
  }
  setList(LISTS.caTop, 'Top 50 - Canada', [4, 1, 70, 2, 3, ...seq(5, 45)]);
  p = await open(pc, '/charts/ca');
  await p.waitForTimeout(1500);
  p = await open(pc, '/charts/ca/spotify');
  check(await until(p, () => document.querySelectorAll('.row.charted .mv').length > 5), 'the next day the arrows are there');
  const mv = await p.$$eval('.row.charted .place', ps => ps.slice(0, 5).map(x => x.innerText.replace(/\s+/g, '')).join(' '));
  check(mv === '1▲3 2▼1 3NEW 4▼2 5▼2', `next to each place: ${mv}`);
  check(/say how many places a song moved since/.test(await p.$eval('#sourceHead details', d => d.textContent)), 'and since when');
  await until(p, () => document.querySelectorAll('.row.has-cover').length > 5);
  await shot(p, 'moves_computer');
  p = await open(phone, '/charts/ca');
  await until(p, () => document.querySelectorAll('.real-charts .mv').length > 1);
  check(/^Spotify Top 50 Updated daily 1 Song 4 Artist 4 ▲3 2 Song 1 Artist 1 ▼1 3 Song 70 Artist 70 NEW$/.test((await cards(p))[1].replace(' ▶', '')), `on the charts page as well: ${(await cards(p))[1]}`);
  await shot(p, 'index_moves');

  console.log('### In Spanish');
  p = await open(await visitor({ phone: true, locale: 'es-MX' }), '/charts/ca');
  await until(p, () => document.querySelectorAll('.real-charts ol').length === 5, null, 30000);
  check(/^Todas las listas en una/.test((await cards(p))[0]) && /Se actualiza a diario/.test((await cards(p))[1]) && /NUEVA/.test((await cards(p))[1]), (await cards(p))[1].slice(0, 70));

  console.log('### Something not answering');
  world.down.add('itunes');
  env.DB.sql.exec("DELETE FROM charts WHERE key LIKE 'fr:%'");
  p = await open(phone, '/charts/fr/apple');
  check(await until(p, () => /Apple Music isn't answering right now/.test(document.querySelector('#sourceHead').innerText)), `“${(await text(p, '#sourceHead p')).slice(0, 90)}”`);
  p = await open(phone, '/charts/ca/nothing');
  check(await until(p, () => /doesn't have that chart/.test(document.querySelector('#sourceHead').innerText)), 'a chart there isn’t says so, with a way back');
  const off = await visitor({ phone: true });
  await off.route('**/charts?place=*', r => r.abort());
  p = await open(off, '/charts/ca');
  check(await until(p, () => (document.querySelector('.real-charts a') || {}).pathname === '/playlist/37i9dQZEVXbKj23U1GF4IR'), 'with no Worker, Spotify’s own playlists still open');
  check(errors.length === 0, `no script errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
} catch (e) { check(false, 'stopped: ' + e.message.split('\n').slice(0, 3).join(' ')); console.log(errors.slice(0, 5)); }
console.log(`\n${pass} passed, ${fail} failed`);
await close();
process.exit(fail ? 1 : 0);
