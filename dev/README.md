# Working on Spotiky

The site is `index.html` (with `404.html` an exact copy, so every address like `/夜光` or
`/playlist/5mh夜歌` gets the same page) plus `collection.js`, which the page loads for
`spotiky.com/account` and for the label editor. The Cloudflare Worker is `preview-worker.js`,
deployed with `wrangler.jsonc`. Everything in `dev/` is for building and testing them.

## After changing the page

    cp index.html 404.html

When `collection.js` changes, bump `COLLECTION_JS = '/collection.js?v=…'` in `index.html` so
browsers don't keep the old copy.

## After changing the Worker

Edit `dev/codedata/worker.template.js`, never `preview-worker.js` itself, then build:

    python3 -I dev/codedata/build_worker.py preview-worker.js

The build fills in the hieroglyph signs, the Chinese characters, the emoji set and the English
blocklist (LDNOOBW, CC BY 4.0) from `dev/codedata/out`, `dev/emojiwork` and `dev/dl_badwords`.
`preview-worker.js` also has the `/audio` route (its import of `audio.js` and one line in
`fetch`), which the template doesn't: the build keeps those two lines where they are.

## Tests

Worker (Node 22+, no installs; a stand-in D1 database runs the real SQL). The tests use a build
of the template, without the `/audio` route:

    python3 -I dev/codedata/build_worker.py dev/tests/worker/worker.mjs
    cd dev/tests/worker && for t in test test_ids test_share test_accounts test_collection test_previews test_profiles test_spotify test_spotify_proof test_hooks test_genres; do node $t.mjs; done

Browser (Playwright and Chrome):

    cd dev/tests
    NODE_PATH=$(npm root -g) node e2e_v2.js ../..
    NODE_PATH=$(npm root -g) node e2e_codes.js ../..
    NODE_PATH=$(npm root -g) node e2e_share.js ../.. shot.png ../fonts/hieroglyphs.woff2
    NODE_PATH=$(npm root -g) node e2e_collection.mjs ../.. [screenshot-folder]
    NODE_PATH=$(npm root -g) node e2e_profile.mjs ../.. [screenshot-folder]
    NODE_PATH=$(npm root -g) node e2e_bestparts.mjs ../.. [screenshot-folder]
    NODE_PATH=$(npm root -g) node e2e_autostart.js ../../index.html

`e2e_collection.mjs`, `e2e_profile.mjs` and `e2e_bestparts.mjs` run the page against the real
Worker code, so they need the `worker.mjs` build above.

## Best parts

A song with no times gets its best part from the Worker (`GET /hook?id=…`): where people clip it
in their saved playlists (two or more people starting within 4 seconds of each other), else its
chorus from time-synced lyrics on LRCLIB (lrclib.net: free, no key), else a guess about a third of
the way in. The chorus is the stretch whose lines come back most, repeat together in runs, and
sing the title; sped-up, nightcore and slowed versions use the original's lyrics, stretched. Only
times are stored (table `hooks`), never lyrics. Each saved playlist's clips count as votes
(table `clip_votes`), except times the page filled in itself, which the page sends as `auto`.

Spotify playlists and albums open by their own address with f→k (`open.spotiky.com/playlist/ID`,
`/album/ID`) or pasted into the list. The Worker reads their songs from Spotify's embed page
(`GET /spotify/list`), which lists the first 100; the Web API no longer shows other people's
playlists to an app in Development Mode.

Your most-played songs: the page reads Spotify's data download (Extended streaming history, a zip
of JSON files) on the device itself. Nothing is uploaded.

## Charts

`spotiky.com/charts` has four parts, and every song in every chart starts at its best part:

- **Worldwide** and **By country**: Spotify's own chart playlists, listed in `charts/spotify.json`.
  Top 50 is updated daily and Top Songs weekly, for the world and 68 countries; each opens as
  `spotiky.com/playlist/<ID>`. Viral Hits is picked by Spotify's editors. Spotify's Viral 50
  playlists stopped updating in October 2026 and are gone, and its genre charts are only on charts.spotify.com behind a
  login, so neither is here. The playlist IDs don't change; check them now and then (an ID whose
  embed page says "Page not found" is gone).
- **By genre**: any genre or scene, `spotiky.com/charts/genre/<tag>` (see below).
- **From Spotiky**: charts researched by hand, below.

### Genre charts

`spotiky.com/charts/genre/nightcore` asks the Worker (`GET /genre?tag=nightcore`), which takes
Last.fm's 50 most-tagged songs for the tag (`tag.getTopTracks`), finds each on Spotify with
ListenBrainz's open matching service (`labs.api.listenbrainz.org/spotify-id-from-metadata`, no
key), and keeps the chart a week in the table `genre_charts`. Songs it can't find are left out.
The genre buttons are the `GENRES` list in `index.html`, as Last.fm tags (lower case); anything
else can be typed in. Each visitor can have 20 new charts made an hour; charts already made
always open.

This needs a Last.fm API key, and since December 1, 2026 Last.fm gives API keys only to Last.fm
Pro subscribers ($4.99 a month). With Pro: make an API account at last.fm/api/account/create,
then add its API key to the Worker as the secret `LASTFM_KEY` (Cloudflare → the Worker →
Settings → Variables and Secrets). Until then the genre section is hidden. Last.fm's API terms: non-commercial use (ask Last.fm before Spotiky makes money from
these charts), credit Last.fm with a link (the page does), and keep stored Last.fm data under
100 MB (a chart is a few kilobytes).

Free sources tried instead (December 2026), for whoever picks this up:

- ListenBrainz's tag data (`/1/lb-radio/tags`; percent 0 is the most popular, despite its docs)
  with its listen counts: short, all-time lists that lean on 2000s Last.fm histories, and wrong
  for internet scenes like nightcore and VTuber.
- Apple's iTunes Store charts, `itunes.apple.com/<country>/rss/topsongs/limit=100/genre=<id>/json`
  (genre IDs from `itunes.apple.com/WebObjects/MZStoreServices.woa/ws/genres?id=34`): current,
  daily, about 50 genres with subgenres, per country. The catch is finding the songs on Spotify:
  ListenBrainz's matching misses most new releases (0 of Japan's J-Pop top 10), song.link no
  longer answers without a key, and Spotify's search needs a Development Mode app whose owner has
  Spotify Premium. With a reliable way to search Spotify, these would make the best genre charts.

### Spotiky's own charts

`spotiky.com/charts/<name>` plays `charts/<name>.json`, listed in `charts/index.json`. Both are
plain files served with the site, so a new chart is a pull request:

    { "title": "…", "blurb": "one line", "updated": "December 4, 2026",
      "method": "how the songs were picked and ranked, in a sentence or two",
      "ranked": true,          // false: no #1, #2… (the list is in some other order)
      "sources": [{ "name": "…", "url": "https://…" }],
      "items": [{ "rank": 1, "id": "<Spotify track ID>", "title": "…", "artist": "…", "duration": 200,
                  "stat": "41.2M views in November", "start": 83, "end": 105 }] }

`start` and `end` are optional: songs without them get their best parts like any list. Add the
chart to `charts/index.json` (newest first). The Worker gives `/charts/<name>` its own link preview
from the same file.

Numbers for a ranked monthly chart need a source that counts plays or views in that month, such as
the YouTube Data API (view counts; ranking by growth over a month needs YouTube's derived-metrics
terms, accepted in the API's audit form) or play counts recorded at the start and end of the month.
Write the source and the method into the chart so people can check it.

Setup script (a stand-in Wrangler and Chrome):

    node dev/tests/setup/run.mjs .

## Deploying

- The site: push to `main`; GitHub Pages serves it.
- Link previews: the Worker also runs on `spotiky.com/*` (the route in `wrangler.jsonc`), in
  front of GitHub Pages. GitHub Pages sends every page address (`/track/ID$13-44`, `/夜光83`,
  `/playlist/5mh夜歌`, `/@name`) as 404.html with status 404, and Discord and the other apps show no
  preview for a 404, so the Worker sends those pages with status 200 and the song's title,
  artist, cover and times in the `<head>`. Everything else passes straight through. Discord
  keeps a preview for about 30 minutes: to see a change sooner, share the link with `?v=2`.
- The Worker: `node setup.mjs --chrome-profile spotiky` deploys it (and skips setup steps
  already done). Or connect Workers Builds once with `node setup.mjs --connect --chrome-profile spotiky`,
  and every push that changes `preview-worker.js` or `wrangler.jsonc` deploys it.
- Secrets (`PEPPER`, `RESEND_API_KEY`) live only in Cloudflare. Never commit them.
- Genre charts need `LASTFM_KEY`, which takes Last.fm Pro (see Charts above). The other charts
  need no setup.
- Best parts need no setup. If LRCLIB ever asks Spotiky to slow down, register a server app on
  lrclib.net and add `LRCLIB_APP_ID` and `LRCLIB_KEY` as Worker secrets for a bigger allowance.
- Anyone can link their Spotify account to their profile with no setup: Spotiky gives them a code
  to name one of their public playlists with, and the playlist's public page says whose account
  it is. Showing what someone is playing on Spotify also needs Spotify sign-in, which is off until
  `SPOTIFY_LINK_ID` is set (Cloudflare → the Worker → Settings → Variables and Secrets; add it as a
  secret so deploys keep it). Its value is the Spotify app's Client ID. In that app's settings on
  developer.spotify.com, add the Redirect URI `https://spotiky.com/spotify/callback`. While the app
  is in Development Mode its owner needs Spotify Premium, and only the people added under User
  Management (5 at most) can sign in.
