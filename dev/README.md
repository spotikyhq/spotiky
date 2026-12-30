# Working on Spotiky

The site is `index.html` (with `404.html` an exact copy, so every address like `/夜光` or
`/playlist/5mh夜歌` gets the same page) plus `collection.js`, which the page loads for
`spotiky.com/account` and for the label editor, and `live.js`, for the live rooms at
`spotiky.com/live`. The Cloudflare Worker is `preview-worker.js`,
deployed with `wrangler.jsonc`. Everything in `dev/` is for building and testing them.

## After changing the page

    cp index.html 404.html

When `collection.js` or `live.js` changes, bump `COLLECTION_JS = '/collection.js?v=…'` or
`LIVE_JS = '/live.js?v=…'` in `index.html` so browsers don't keep the old copy; for `party.js` and
`party-core.js`, bump `PARTY_JS` and `PARTY_CORE_JS` in `live.js`.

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
    cd dev/tests/worker && for t in test test_ids test_share test_accounts test_collection test_previews test_profiles test_spotify test_spotify_proof test_hooks test_genres test_party test_trending test_search test_live test_party_mode; do node $t.mjs; done

Party Mode's mixing (`party-core.js`), on its own:

    node dev/tests/test_party_core.mjs

Browser (Playwright and Chrome):

    cd dev/tests
    NODE_PATH=$(npm root -g) node e2e_v2.js ../..
    NODE_PATH=$(npm root -g) node e2e_codes.js ../..
    NODE_PATH=$(npm root -g) node e2e_share.js ../.. shot.png ../fonts/hieroglyphs.woff2
    NODE_PATH=$(npm root -g) node e2e_collection.mjs ../.. [screenshot-folder]
    NODE_PATH=$(npm root -g) node e2e_profile.mjs ../.. [screenshot-folder]
    NODE_PATH=$(npm root -g) node e2e_bestparts.mjs ../.. [screenshot-folder]
    NODE_PATH=$(npm root -g) node e2e_party.mjs ../.. [screenshot-folder]
    NODE_PATH=$(npm root -g) node e2e_live.mjs ../.. [screenshot-folder] [archivo.woff2]
    NODE_PATH=$(npm root -g) node e2e_party_mode.mjs ../.. [screenshot-folder] [archivo.woff2]
    NODE_PATH=$(npm root -g) node e2e_quick.mjs ../.. [screenshot-folder] [archivo.woff2]
    NODE_PATH=$(npm root -g) node e2e_podcasts.mjs ../.. [screenshot-folder] [archivo.woff2]
    NODE_PATH=$(npm root -g) node e2e_charts.mjs ../.. [screenshot-folder] [archivo.woff2]
    NODE_PATH=$(npm root -g) node e2e_autostart.js ../../index.html

`e2e_collection.mjs`, `e2e_profile.mjs`, `e2e_bestparts.mjs`, `e2e_party.mjs`, `e2e_live.mjs`, `e2e_party_mode.mjs`, `e2e_quick.mjs`, `e2e_podcasts.mjs` and `e2e_charts.mjs` run the page
against the real Worker code, so they need the `worker.mjs` build above. `e2e_live.mjs` can measure the
posters with their own typeface when it's given the file (`archivo-latin-wdth-normal.woff2` from the npm package
`@fontsource-variable/archivo`).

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

A listener's pick: while a song plays, its row has **★ Best part** beside Start here and End here.
One tap sends the row's clip as that listener's pick (`POST /pick`): one pick a person for a song,
kept in `clip_votes` as the list `pick:<who>`, where who is the account when signed in and
otherwise the scrambled key the rate limits use. Picks count with saved playlists' clips, so two
listeners near the same spot make it the song's best part for everyone, and one pick beats a guess.
Rows say where a best part came from: "picked by 3 listeners", "the chorus", or "best guess".

## Live rooms

`spotiky.com/live`: someone opens a room, a crowd sends songs to it, each with the part they want to
hear, and the host plays them. It's made for an artist picking an encore or a setlist with their fans, a
streamer whose viewers send songs, someone looking for new music, and parties. All of it is `live.js`
and the "Live rooms" part of the Worker (`POST /live/open`, `GET /live/room`, `POST /live/send`,
`POST /live/host`; tables `rooms`, `room_songs`, `room_sends`, `room_blocks`, `room_skips`).

- **A room** takes any song on Spotify, or only the songs of one artist (their ten most played), album or
  playlist. What most people ask for comes first, set to the part most of them picked. Parts people pick
  by hand also count toward the song's best part everywhere (`clip_votes`).
- **The host** is whoever has the room's key. The key is made once, kept in the browser that opened the
  room (`localStorage`, `spotiky-rooms`), and only its hash is in the database. The host link
  (`/live/CODE#host=KEY`) hands it to another device; the part after `#` never reaches a server.
- **The sound** comes from two of Spotify's players side by side: one has the song that's on, the other
  has the next one loaded, so it starts in about a second. Or it comes from somewhere else (a band, DJ
  software, the host's own files), and then the page keeps the list, the times and the screen. That's how
  a show or a stream should use it: Spotify's terms are for personal listening only, and Twitch wants
  music the streamer has the rights to.
- **Not logged into Spotify**: its player has a preview of up to 30 seconds. Asked to start later than
  that, it sits silent at the preview's end while saying it plays (seen December 2026), so `live.js`
  loads previews from 0. `index.html` does the same for a single song (`playFromTop`).
- **The screen** (`/live/CODE/screen`) sets each title as a poster: lines broken so that each fills the
  width, by way of the width axis of the typeface (Archivo, 62% to 125%). `?obs` is a card on a clear
  background for OBS, `?dark` is on black for LED walls. QR codes are made in `live.js`; a room's link is
  written in capitals in them, which takes fewer squares, and the address works either way.
- **Twitch**: the host's page reads the channel's public chat the way any viewer's browser does, without
  a sign-in (`wss://irc-ws.chat.twitch.tv`). `!song name 1:12` or `!sr` puts a song in line; W and L count
  as votes on the song that's on. Nothing is ever written to the chat.
- **What it costs**: every change adds 1 to the room's `rev` and the room's answer is kept with it, so a
  page asking for news (the host and the screen, every 4 seconds) reads one row, and so does each person
  who opens the room. Phones ask only when they open the page, send something or come back to it.
  Someone who opens a room, finds a song and sends it is about a dozen requests and 25 rows written, so
  Cloudflare's free plan (100,000 of each a day) holds around 4,000 people a day. Before a big show, move
  to Workers Paid ($5 a month: 10 million requests and 50 million rows written).
- **Limits**: 1 to 20 songs in line a person (told apart by a random text their browser makes), 500 songs in
  line, and by address: 900 asks and 240 new songs an hour in a room, 10 rooms an hour. A room nobody has
  opened for 60 days is deleted with everything in it, a few at a time when new ones are opened.

`/live`, the crowd's page and the screen are in the site's languages (`LIVE_WORDS` in `live.js`); the
host's controls are in English for now.

`spotiky.com/artist/ID` (or `open.spotiky.com/artist/ID`) opens an artist's ten most played songs, each at
its best part, the way `/album/ID` and `/playlist/ID` do, with a link that opens a room with them.

## Party Mode

`spotiky.com/party`: someone pastes a long playlist's link (what Share → Copy link gives, on a phone too)
and gets a short mix of its best parts: "2,500 songs? Here's 58 minutes of the good parts." Then they
start the party, which is a live room with the mix as its list. `party.js` is the page, `party-core.js`
the mixing (no page or network in it, so the tests use it as it is), and live.js has the party parts of
rooms. In the Worker it's the "Party Mode" parts.

- **Where the songs come from**, tried in this order, each step down by itself. The page always says which
  one it has and how many songs that is.
  1. Spotify's Web API by way of the Worker (`GET /spotify/playlist`, then `GET /spotify/playlist/page` for
     each 100), with the search app's keys: client credentials, nobody signs in. Pages are kept for the
     list's snapshot (`lists`, `list_pages`), so a list is read from Spotify once until it changes. Since
     Spotify's change of 8 December 2026 the API reads any public playlist; Spotify's own (editorial ones,
     Discover Weekly) answer 404. 3,000 songs at most. `SPOTIFY_API_ENABLED=off` (or false, 0, no)
     switches this off; without the search app's keys it's off too. The Web API's Personal tier is for
     non-commercial use, with quotas per developer account; a bigger launch needs Spotify's Business tier.
  2. The playlist's embed page: its first 100 (`GET /spotify/list`).
  3. Song links pasted from Spotify's app or open.spotify.com (select all, copy). With the Web API they're
     looked up 50 at a time (`GET /spotify/tracks`); without it, only the songs the mix takes, as it takes them.
- **Health**: `GET /spotify/health` reads a public playlist (`HEALTH_LIST`, "Spotify Web API Testing
  playlist", 5 songs, seen 24 December 2026). The answer is kept 30 minutes (2 when Spotify only seemed
  busy), and while it says no, the page goes straight to the embed page.
- **The mix**: the seed (six letters and digits, `?s=` in the link) drives mulberry32, so a link always
  makes the same mix. Repeats go first: the same ID, then the same title and first artist ("- 2011
  Remaster" and "(feat. …)" don't make another song; a remix or a live take does). The list is cut into as
  many runs as there are clips and one song is taken from each, in the seed's order, so a mix comes from
  the whole list. Artists not in the mix yet come first, then at most 2 songs an artist and 1 an album
  (its ID, or the end of its cover's address, which is the same for every size).
- **The order**: a fifth to warm up, three fifths at the peak, a fifth to cool down. There's no tempo to
  go by, so a song's score stands for its energy: Spotify's popularity when the API gives it (it stopped
  in February 2026), else where it is among its artist's ten most played (`GET /spotify/hits`, from artists'
  embed pages, kept a week in `artist_tops`). Its place in the list decides between songs with the same
  score which go to the peak. With nothing to rank by (no scores, or all the same) it's a plain shuffle,
  and the page says so. No artist plays twice in a row where that can be helped. Songs already played stay
  where they were and never come again when more of the list arrives.
- **Length**: clips × (clip + 1.2 seconds): 150 clips of 22 seconds is 58 minutes. A room holds 500 songs,
  so a mix does too.
- **Clean versions only**: a song Spotify marks explicit is swapped for a clean version found with
  Spotify's search (the same title and first artist, not explicit), or left out. Songs nothing says
  either way about are left out too, and the page says how many.
- **The party**: `POST /live/open` with `list: { type: "party", … }` and the songs in order. Each song plays
  `clip` seconds (15, 22 or 30) from where its best part starts. Guests can vote to skip the song that's
  on (`POST /live/send { skip: true }`, table `room_skips`, 3 votes unless the host changes it); the host's
  page moves on by itself, unless the host presses Keep it on. A party can start at a time: guests and
  the screen count down, and the host's page starts it once the host has pressed Start by itself then (a
  page can't start a sound before someone presses something on it).
- **No crossfade**: the controller of Spotify's embed player has nothing for the volume (checked December
  2026), so songs can't fade into each other. The next one waits loaded in the second player instead and
  starts in about a second.
- **The link preview** of `/party/<ID>?n=&c=` says "2,500 songs? Here's 58 minutes of the good parts.",
  with a 600×315 picture the Worker draws (`/party/<ID>/card.png`, kept a day in Cloudflare's cache): the
  size apps show large, and a bigger one takes too much of the 10 ms a request gets on the free plan
  (this one takes 2 to 4 ms once the Worker is warm, measured in Node). The letters are drawn once by
  `dev/codedata/build_card_font.py` (Archivo, SIL Open Font License) into `out/card-font.json`, and the
  Worker sets them into a PNG of 16 shades of two poster colors. It only counts what Party Mode can read: the
  Web API's total (3,000 at most), else the embed page's 100. A playlist name with letters the picture
  doesn't have is left off the picture.
- **Short links**: `GET /spotify/resolve?url=https://spotify.link/…` finds where one of Spotify's short
  links goes. It hasn't been tried with a real one yet.

The page and the guests' party words are in the site's languages (`PARTY_WORDS` in `party.js`); the host's
new controls are in English, like the rest of the host's page.

## Podcasts

An episode's ID looks like a song's and is never one, so episodes go wherever songs do: links, lists,
codes and drafts hold the bare ID. Looking an ID up says which it is (`kind: "episode"`, kept in
`songs.kind`), and the page remembers it (`isEpisode`), which decides `spotify:episode:` or
`spotify:track:` for the player and `/episode/ID` or `/track/ID` for the address.

- **For an episode's ID, Spotify's song page answers 200** with "Page not found" in its data. `embedPage`
  reads the page's own status and then asks for the episode's page.
- **Chapters** (`GET /episode?id=`) are the times in the episode's description, read from the `description`
  tag in its page's head. Its lines come run together (`(00:00) - Intro(03:04) - Sponsors`), so
  `chaptersIn` takes the longest run of three or more rising times. A show that lists none has none:
  the page says so. When Spotify hosts the show, the part it picked as a preview is offered too.
- **A podcast's link** (`/show/ID`, `GET /spotify/list?type=show`) brings its newest episodes: about 12, all
  its page lists. When that page can't be read, the newest one, from the embed page.
- **Search** asks Spotify for `track,show,episode` in one request. If Spotify refuses that, it's asked for
  songs alone, and podcasts aren't asked for again for a day.
- **Without a Spotify login** an episode plays a 60-second preview (a song's is 30).
- **Songs only:** best parts, trending, live rooms, Party Mode and the clips for Discord.

## Search by name

Text typed into a song box that reads as a name, and not as a link, an ID or a code, is looked
up by name (`nameLike` in the page, `GET /search?q=…` in the Worker). The songs found (8 at most)
show under the row: a click, or the arrow keys and Enter, puts one in the row at its best part,
and the next row is ready. Enter alone takes the first, even before the answer is in. Chinese
characters and emoji are tried as a code first, and as a name when no song has that code; the
same goes for a name that looks like a playlist's short link (`505`). A pasted name stays one
name, where pasted links are a song each (`pastedName`).

The Worker asks Spotify's search when the search app is set up (`SPOTIFY_SEARCH_ID`,
`SPOTIFY_SEARCH_SECRET`) and answering, with the visitor's country as the market. Otherwise it
asks Apple (iTunes Search, no key) and matches each song to its Spotify ID with the genre
charts' matcher; those come without covers, which the page gets from Spotify once one is picked.
Apple's order often has remixes and covers first, so `appleOrder` puts songs whose whole title
is in the search first, then the artist the search names, then the artist with the most of the
songs found, then plain titles. A country
whose store has nothing (South Korea's has no songs) is asked again in the US store.
`node live_search.mjs "blinding lights" jp:夜に駆ける` (in `dev/tests/worker`) tries it on the real services.

Apple turns away some of Cloudflare's addresses, so the Worker often gets no answer from Apple
where a browser does. When neither Spotify's search nor Apple's answers the Worker, `GET /search`
replies 503 with `ask: "apple"` and the visitor's country: the page asks Apple's search itself
(`searchByBrowser`; Apple lets any page read it) and posts what it read to `POST /search`, where
the songs are put in order and matched. What a browser sends isn't kept as the answer for others.
After Spotify says no, it's left alone for a while (30 seconds when busy, 5 minutes otherwise).
An answer is kept a day for a query and country, an hour when it came by way of Apple (table
`searches`), and a visitor gets 240 fresh searches an hour. What Spotify's search found is also
kept in `songs`, so the picked song's row costs no look-up.

## How playlists play, and long ones

Under Play, a playlist has **Shuffle**, **Repeat** and **Each song plays** (its set part, 15, 30,
45 or 60 seconds from its start, or to its end). They're kept in the browser (`spotiky-play` in
localStorage) and change how the list plays there, not the list. `pl.order` is the playing order
(places in `pl.entries`), `pl.pos` the place in that order, `pl.index` the place in the list.

A playlist's link brings 100 songs at most (that's all Spotify's embed page lists). For more,
someone copies the songs in Spotify on a computer, in the app or the web player at open.spotify.com
(Ctrl+A, Ctrl+C; ⌘A, ⌘C on a Mac), and
pastes: a paste of 50 links or more is read for its song links alone (`manyLinks`), so a file
exported from Spotify works too. A playlist holds 5,000 songs (`MAX_SONGS` in the page and the
Worker). The tip at the top has "How to copy a whole playlist" (`#copyTips`).

Both of Spotify's players on a computer copy a whole list: a test with a 658-song playlist at
open.spotify.com copied all 658 (an earlier check here, which said only the app could, was wrong). The phone app copies one link at a time, and a phone's
browser gets a page with the first 30 songs and an Open App button. (Spotify's iPhone app opens
every `open.spotify.com/playlist/…` link except those under `/__noul__/`, which stay in the
browser; `play.spotify.com` only forwards to `open.spotify.com`.)

So when a playlist fills the 100, `GET /spotify/list` also gives `total`, from the
`music:song_count` tag in the head of the playlist's own page (only the head is read). The page
then says how many are missing (`moreSongs`): on a computer, the keys to press, a link into this
playlist in the app (`spotify:playlist:ID`), one to get the app, and a box to paste into; on a
phone, a button that sends the page to a computer (the share sheet, or the link copied). The whole
playlist pasted onto the first 100 takes their place instead of adding them twice
(`wholePlaylist`), keeping times someone set on those songs, and the head then says to save it
with a code for a short link.

From 150 rows on, a list is a long list (`longList()`, `body.long-list`):

- Rows go in a slice at a time (`addRowsSlowly`) and scroll in a box of their own, so Play stays
  in reach. Off-screen rows cost nothing to draw (`content-visibility`).
- A song is looked up when its row comes into view or it's about to play (`rowWatch`, `loadRow`).
- Best parts are found as songs come up: the one playing and the next three (`bestPartFor`), by
  the **Best parts** switch beside Shuffle, on by default. When the answer isn't there in time,
  the usual guess stands in (`guessPart`, the same sum as the Worker's).
- The list is too long for the address bar (`PATH_MAX`), which stays `/playlist`: it's kept as a
  draft in the browser, and gets a short link when it's saved (Share as a code).
- Saved, a long list's clips aren't kept one row a song: the people's picks go in `clip_votes`
  (280 at most) and the times the page filled in are remembered together in `list_auto`, so they
  never turn into picks when the list is saved again from another browser.

## Fewer requests: songs in one answer

Whatever a song look-up finds (`GET /?id=…`: name, artist, cover, length) is kept in the table
`songs`, and `GET /songs?ids=…&hooks=1` answers for up to 60 songs at once from it, with the best
parts already known. The page asks for a list's songs together (`songFacts`, 50 a request) and
only asks one at a time for what's missing. A list of 50 songs that someone opened before costs
one request instead of a hundred, which matters because the Workers free plan stops at 100,000
requests a day for everything (then the site shows Error 1027 until midnight UTC). Workers Paid
($5 a month) has no daily stop.

## What gets used

The page tells the Worker what happened (`POST /seen`, by `navigator.sendBeacon`): a page opened
(with the kind of page and the site the visitor came from, never the address), songs that started
playing, and things done (save, copy, shuffle, a long list, a pick, the Spotify login wall). The
Worker adds them to the day's counts: `stat_days` (by kind of page, country and referring site)
and `play_days` (listeners by song, kind of page and country: a listener counts once a day for a
song, told by a scrambled mark in `play_marks` that's dropped after two days). No cookies, no
visitor IDs; a browser with Do Not Track or Global Privacy Control sends nothing.

`GET /stats?days=14` gives the counts back as JSON: by day, by kind of page, by country, by
referring site, the songs with the most listeners, and totals. It's open unless the secret
`STATS_KEY` is set, and then needs `?key=…`.

    curl -s https://spotiky-preview.spotikyhq.workers.dev/stats?days=7

## Languages

The page's main wording comes in ten more languages: Spanish, Portuguese, French, German,
Italian, Turkish, Indonesian, Hindi, Japanese and Korean. The table `WORDS` at the top of the
page's script has a row for each piece of wording: the English, then the same in the order of
`LANG_CODES`. `tr('English')` gives it in the visitor's language, or the English where there's
no row, so a new piece of wording works before it's translated. `{0}` and `{1}` stand for what's
put in (`tr('Song {0} of {1}', 3, 12)`), and `[ ]` mark a link's words in a sentence that has
links (the element gets `data-say`). `sayPage()` words what's already on the page, and
`setStatus()` words the status line.

The language is the browser's, or the one picked at the foot of the page, which is kept in the
browser (`spotiky-lang` in localStorage). Covered: the home page, a playlist and its controls,
what rows and the status line say, search, and the charts page's headings. Still English:
sharing as a code, accounts, the listening-history import, how each chart is made, and what the
Worker answers. To add a language, add its code to `LANG_CODES`, its name to `LANG_NAMES`, and a
last column to every row; `e2e_party.mjs` checks that every row has every language, with the
same blanks and links as the English.

## Charts

`spotiky.com/charts` puts the charts people already follow side by side for one country (or the world),
then the genres, scenes and Spotiky's own. Every song in every chart starts at its best part.

- **The real charts** (`/charts/<country>`, `/charts/world`, and `/charts/<country>/<chart>` for one of them):
  - **Spotify** Top 50 (daily) and Top Songs (weekly): Spotify's own chart playlists, `charts/spotify.json`.
    68 countries and the world. `"itunes": false` marks the ones with no iTunes Store.
  - **Apple Music** Top 100 (daily), from the feed Apple publishes for websites. It has names only, so each song
    is found on Spotify: from the names on Spotify's charts first, then ListenBrainz, then Spotify's search.
  - **iTunes** Top 100 (daily), the same way, from its feed. When Apple turns the Worker away, the page asks.
  - **Official charts** (weekly), `charts/official.json`: Billboard, the UK's Official Charts, ARIA, GfK, FIMI and
    others, each from the public playlist its owner keeps on its own Spotify account. Only the owner's: Spotify is
    full of copies. An owner can stop (Spain's, Austria's and Norway's have, so they're out): look again now and
    then. A few songs can be missing from an owner's playlist, and the page says so.
  - **Every chart in one**: Spotify's daily chart, Apple Music's and the country's official one together. A song
    gets 1 / (10 + its place) from each. An average place would sink a song that one playlist lacks.
  - **How far songs moved.** The table `charts` keeps each chart with the order it had before. A change counts as a
    new edition after 20 hours (daily) or 5 days (weekly); sooner, it's the same one put right. The Worker's
    `scheduled()` (every 5 minutes, `triggers` in `wrangler.jsonc`) reads the two charts most overdue: each about once a
    day, and every few hours the ones people open. Nothing shows until there's something to compare with.
  - Not here: Shazam (it turns automated readers away) and YouTube Music (its charts need a Google API key).
    Spotify's Viral 50 stopped in October 2026; its genre charts are only on charts.spotify.com behind a login.
  - `charts/spotify.json`, `charts/official.json` and `charts/genres.json` are copied into the Worker when it's built: build it after a change.
- **By genre** (`/charts/genre/<genre>/<country>`, and `/<chart>` for one of its charts): 68 genres, `charts/genres.json`.
  First come the ones a country listens to most: how many songs on its Apple Music Top 100 are each genre's. A genre has
  - **iTunes**: the store's chart of the genre in that country, for the genres Apple has (`"itunes"`).
  - **On Spotify, On Apple Music, On Billboard** (or the country's own): the genre's songs on the country's charts, in
    their order there. Apple says each song's genres (`"apple"` lists the numbers that count). The table `song_labels`
    keeps that by the song's name, so it goes for the song on any chart. Fewer than 5 songs isn't shown.
  - **Every chart in one**: those together, as for a country. A chart with fewer than 10 of the genre's songs has no say.
  - **Playlists** Spotify's editors, Shazam or Beatport keep on their own accounts (RapCaviar, mint, Hip-Hop Risers…):
    picks, not rankings. They aren't part of the one above, and only show what's new in them. One nobody has changed for
    60 days isn't shown. When adding one, check that it's the owner's own and that its first songs are recent.
  - **Last.fm**: the genre's tag.
  A genre Spotiky doesn't know opens as a Last.fm tag. `scheduled()` also keeps the playlists, 11 big genres' iTunes
  charts in the US, UK and Canada, and any genre chart opened in the last week.
- **Any scene**: Last.fm tags, for what Apple doesn't chart (nightcore, VTuber, phonk…).
- **Trending on Spotiky**: what listeners here played most, shown once anything has been counted.
- **From Spotiky**: charts researched by hand, below.

Every chart on the charts page links to itself with `#play`, so one tap opens it and plays it (the page
reads the `#` when it opens, as putting the list's address up drops it). At the top of a chart, and of
a Spotify playlist, album or artist, are **Play** and **Open a live room**. That opens a room in one tap,
with no form: the list's songs in order as the room's list (`POST /live/open` with list type `songs`),
anyone can send a song, songs play one after another on this device, and the host's page opens with
`?start=1`, which starts the first song by itself. Where the browser wants a tap on that page first,
Play it is the button to press. The room's players fold away while they have nothing loaded.

## The front page

Five lines, each with a picture beside it, like a deck's slides: any song from any second, whole
playlists, the charts, live rooms and Party Mode. The pictures are small SVG drawings in the room
posters' colors, in `index.html`. The first two lines are about the box under them; the other three
link to their pages. Over a list from somewhere (a chart, a Spotify playlist), and over a long list,
the lines step aside so the list comes first.

### Genre and scene charts

`spotiky.com/charts/genre/<genre>/<country>` (`/charts/genre/k-pop/jp`) is Apple's iTunes Store
chart for the genre in that country, updated daily (`itunes.apple.com/<country>/rss/topsongs/
limit=100/genre=<id>/json`; Apple publishes these lists for websites to show). The Worker builds
it (`GET /genre?genre=k-pop&country=jp`) and keeps it 3 hours. The genres are `ITUNES_GENRES` in
the Worker, with Apple's IDs from `itunes.apple.com/WebObjects/MZStoreServices.woa/ws/genres?id=34`;
`GET /genre/status` gives them to the page. Without a country the page uses the visitor's.
Some charts are short because few people buy that genre on iTunes (US Hip-Hop/Rap: about 20).

`spotiky.com/charts/tag/<tag>` (`/charts/tag/nightcore`) is Last.fm's 50 most-tagged songs for a
genre or scene (`tag.getTopTracks`, made again weekly), built by `GET /tag?tag=…` and kept a week.
The scene buttons are `SCENES` in `index.html`; anything else can be typed in, and
`/charts/genre/<anything Apple doesn't chart>` opens as a tag.

Both kinds are names and artists, found on Spotify in this order (`matchSongs` in the Worker):

1. Matches saved earlier (table `song_matches`, by lead artist and plain title). Misses are
   tried again after a day.
2. ListenBrainz's open matcher (`labs.api.listenbrainz.org/spotify-id-from-metadata`, no key), all
   songs in one request. It knows most songs older than a few weeks, but few new releases.
3. Spotify's own search, for what's left, when `SPOTIFY_SEARCH_ID` and `SPOTIFY_SEARCH_SECRET`
   are set. A Worker request makes at most 50 fetches, so a chart searches 40 songs at most, top
   ranks first, and is built again 10 minutes later for the rest. Japanese, Korean, Chinese and
   other non-Latin markets search in their own language; an artist Spotify spells another way
   (Official髭男dism is OFFICIAL HIGE DANDISM) is found by an exact title of 4 letters or more.

Songs not found are left out of the list and named under "How this chart is made". Each visitor can
have 30 new charts made an hour; charts already made always open.

Setup:

- Scene charts need a Last.fm API key, and since December 1, 2026 Last.fm gives API keys only to
  Last.fm Pro subscribers ($4.99 a month). Spotiky's API account is "Spotiky", registered to the
  Last.fm user spotiky (last.fm/api/accounts). Add its API key to the Worker as the secret
  `LASTFM_KEY`. Until then the scene section is hidden. Last.fm's API terms: non-commercial use
  (ask Last.fm before Spotiky makes money from these charts), credit Last.fm with a link (the page
  does), and keep stored Last.fm data under 100 MB (a chart is a few kilobytes).
- Spotify search: a Spotify app's Client ID as the variable `SPOTIFY_SEARCH_ID` and its Client
  secret as the secret `SPOTIFY_SEARCH_SECRET` (developer.spotify.com → Dashboard → the app →
  Settings). Spotify requires the app's owner to have Premium while the app is in Development
  Mode. It's a pair of its own so it doesn't switch on account linking (`SPOTIFY_LINK_ID`).
  `GET /genre/status` says how search is doing: `off`, `ok`, `bad secret`, `refused 403` (Spotify
  turned the app down), or `busy`.
- Without either, genre charts still work, with the songs ListenBrainz knows.

A live check against the real services (not part of the test run):

    cd dev/tests/worker && LASTFM_KEY=… SPOTIFY_SEARCH_ID=… SPOTIFY_SEARCH_SECRET=… node live_genres.mjs k-pop:us anime:jp tag:nightcore

ListenBrainz's own tag data (`/1/lb-radio/tags`; percent 0 is the most popular, despite its docs)
was tried as a free source for genres too: its lists are short, lean on 2000s listening, and are
wrong for internet scenes, so it isn't used.

When Apple doesn't answer the Worker (it turns away some of Cloudflare's addresses, and did for
every genre chart on the live site in December 2026), `GET /genre` replies 503 with `ask: "apple"`
and the feed's address. The page then reads the feed itself (`genreByBrowser`; Apple lets any
page read it) and posts the songs to `POST /genre`, which matches them and answers with the same
chart. What a browser sends isn't kept as the chart for others, so each visitor's browser reads
Apple, and the Worker only matches (saved matches make that one or two database reads).

### Trending on Spotiky

`spotiky.com/charts/trending` ranks songs by listeners on Spotiky (`GET /trending`, from
`play_days`): this week, or with `/month` this month, and `/2026-w50` or `/2026-11` for a week or
month by name (a week runs Monday to Sunday, UTC). Before those can come where:
`/charts/trending/genre/k-pop` (plays on the K-Pop charts in any country), `/tag/nightcore`,
`/chart/<name>`, or `/country/ca` (listeners in Canada). Each song shows its listeners and how it
moved since the period before; the page links the earlier weeks and months that have anything.
Plays on the trending pages are counted as `trending` and left out of every ranking, or the top
would keep itself on top. Genre and scene charts link to their trending page.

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
- `keep_vars` in `wrangler.jsonc` keeps the variables set in the Cloudflare dashboard through a
  deploy. Without it a deploy removes the ones saved as Text.
- Scene charts need `LASTFM_KEY` (Last.fm Pro), and genre charts find brand-new songs with
  `SPOTIFY_SEARCH_ID` and `SPOTIFY_SEARCH_SECRET` (see Charts above). The other charts need no setup.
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
