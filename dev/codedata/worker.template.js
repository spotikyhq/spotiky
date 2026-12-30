// Spotiky Worker. Runs on Cloudflare Workers, not GitHub Pages.
// Live at https://spotiky-preview.spotikyhq.workers.dev, and in front of GitHub Pages on
// spotiky.com, where it gives every song, code and playlist link its own preview card in
// Discord, iMessage, WhatsApp, Slack and X (see "spotiky.com: pages with link previews").
//
// Songs
//   GET  /?id=TRACK_ID        a track's preview MP3 and song name: { preview_url, name, source }
//   GET  /codes?c=夜光,𓇰𓇶      which song each code stands for: { "夜光": {type: "track", id}, "𓇰𓇶": null }
//   POST /suggest             { type: "track", id } -> code suggestions for the song
//   POST /claim               the same, plus { zh: {code, chars, why}, eg: {code, why}, em: {code, why} } -> saves them
// Best parts: where to start a song when nobody has picked a clip
//   GET  /hook?id=TRACK_ID    { id, start, end, from: "people" | "lyrics" | "guess", sure, people }
//   GET  /spotify/list?id=ID&type=playlist|album|artist   a public Spotify playlist's or album's songs (the
//                             first 100), or an artist's top ten: { type, id, name, by, image, tracks: [{ id, title, artist, duration }] }
//   GET  /genre?genre=k-pop&country=us   today's iTunes Store chart for a genre in a country, as Spotify
//                             songs: { from, genre, country, name, items: [{ rank, id, title, artist }],
//                             missing: [{ rank, title, artist }] (not found on Spotify), total, built }
//   GET  /tag?tag=nightcore   the songs Last.fm listeners tag with a genre or scene most, the same shape
//   GET  /genre/status        { genres: [{ slug, name }], tags (LASTFM_KEY set), search: off | ok | …, trending (anything to rank) }
//   GET  /songs?ids=A,B&hooks=1  what's already known about up to 60 songs, in one answer:
//                             { songs: { ID: { name, artist, image, duration } }, hooks: { ID: { start, end, from, … } }, missing: [ID] }
//   POST /pick                { track, start, end }: a listener's pick of a song's best part → { ok, people, best }
//   GET  /search?q=blinding lights  up to 8 songs by name: { songs: [{ id, title, artist, image, thumb, duration }], via }
//                              (Spotify's search when the search app below is set up and answering; otherwise Apple's,
//                              each song matched to its Spotify ID)
//   POST /search { q, country, songs }  and  POST /genre { genre, country, songs }: the same answers from
//                              what the visitor's own browser read at Apple, for when Apple doesn't answer
//                              the Worker (a 503 from the GET with ask: "apple" says so)
//   GET  /trending?in=all|genre:k-pop|tag:…|country:ca&span=week|month&at=2026-W50
//                             the songs listeners here played most: { in, span, at, from, to, items: [{ rank, id,
//                             title, artist, listeners, was }], compared, periods, earlier, later, kinds, countries }
//   POST /seen                counts what gets used (a page opened, songs played, a playlist saved), never who
//   GET  /stats?days=14       those counts, by day, kind of page, country and where visitors came from
// Live rooms: spotiky.com/live/<code>, where a crowd sends songs and a host plays them (see "Live rooms")
//   POST /live/open           { title, from: "any" | "list", list: { type, id }, per } → { code, key, room }
//   GET  /live/room?code=k7m2&rev=12   the room, or { same: true } when nothing changed since rev 12
//   POST /live/send           { code, me, track, start, end, picked, name }: someone asks for a song, at the part they want
//   POST /live/host           { code, key, do, … }: the host plays, keeps, pins or removes songs, and runs the room
// Real charts: spotiky.com/charts/<country> (see "Real charts"). scheduled() keeps them up to date
//   GET  /charts?place=ca                      a country's charts (or world's), with the top of each
//   GET  /chart?place=ca&chart=apple           a whole chart, each song with how far it moved
//   GET  /chart?place=ca&genre=hip-hop&chart=itunes   one of a genre's charts, or without chart its main one
// Podcasts: an episode's ID works wherever a song's does (see "Podcasts")
//   GET  /episode?id=ID                        its chapters, and the part Spotify plays as its highlight
//   GET  /spotify/list?type=show&id=ID         a podcast's newest episodes
// Party Mode: spotiky.com/party, a short mix of a long playlist's best parts (see "Party Mode")
//   GET  /spotify/playlist?id=ID               a whole public playlist by way of Spotify's Web API: { name, total, snapshot, pages }
//   GET  /spotify/playlist/page?id=&snapshot=&page=   its songs, 100 a page
//   GET  /spotify/tracks?ids=A,B               up to 50 songs from the Web API, for a pasted list
//   GET  /spotify/health                       whether the Web API reads public playlists right now
//   GET  /spotify/hits?artists=A,B             each artist's ten most played songs, to rank a mix by
//   GET  /spotify/resolve?url=…                where a spotify.link short link goes
//   POST /live/open { list: { type: "party", … }, songs, clip, skips, startAt }   a party room with the mix as its list
//   POST /live/send { code, me, skip: true }   a guest asks to skip the song that's on
// Playlists
//   GET  /playlist?id=5mh     a saved playlist: { id, items, labels, mine }
//   POST /playlist/suggest    { items } -> an ID and a set of four labels for the playlist
//   POST /playlist/save       { items, labels } saves it (signed in, it's yours); { edit: id, items } changes yours
//   GET  /playlists/mine      the signed-in person's playlists
//   POST /playlist/shelf      { id, pinned?, crate?, listed? } pins it, crates it, or shows it on your profile
// Profiles: spotiky.com/@name, private until its owner makes it public
//   GET  /profile?handle=name a public profile: { handle, name, bio, playlists, codes }; its owner sees it while private
//   GET  /profile/mine        your profile and its settings ({ profile: null } before you pick a handle)
//   GET  /profile/check?handle=name  whether a handle can be yours: { handle, free, error? }
//   POST /profile/save        { handle, name, bio, public, showCodes, showSpotify, showListening, lists: { id: true | false } }
//   POST /me/listened         { track, start, end, length }: what you just played here, kept only while your profile shows it
// Spotify: link your account. Anyone can, by naming a public playlist with a code:
//   POST /spotify/claim       -> { code, minutes }: the code to name one of your public playlists with
//   POST /spotify/claim/check { playlist } -> links the account that made that playlist
// Or with Spotify sign-in (Authorization Code with PKCE), which also shows what's playing there;
// off until SPOTIFY_LINK_ID is set, and Spotify caps it at 5 accounts:
//   POST /spotify/link        { nonce } -> { url } to send you to Spotify; Spotify sends you back to spotiky.com/spotify/callback
//   POST /spotify/unlink      forgets your Spotify account (and its tokens, if it signed in)
// Accounts: email + a 6-digit code. Signed-in requests carry "Authorization: Bearer <token>".
//   POST /auth/start          { email } -> emails a sign-in code
//   POST /auth/verify         { email, code } -> { token }
//   GET  /auth/me             who's signed in
//   POST /auth/signout        ends this sign-in
//
// Settings (Worker -> Settings):
//   DB              binding to a D1 database; the Worker creates its own tables
//   AI              binding to Workers AI, which suggests codes from what a song is about
//   RESEND_API_KEY  secret: sends the sign-in codes (resend.com)
//   PEPPER          secret: long random text mixed into every stored hash. Never change it.
//   STATS_KEY       secret, optional: when set, GET /stats needs ?key=… (without it the counts are open)
//   LASTFM_KEY      secret: a Last.fm API key, for charts of any genre or scene (/charts/tag/…). Off
//                   when unset. Since December 2026 Last.fm gives API keys only to Last.fm Pro subscribers.
//   SPOTIFY_SEARCH_ID, SPOTIFY_SEARCH_SECRET  optional: a Spotify app's Client ID (a variable) and Client
//                   secret (a secret): search by name (GET /search) then asks Spotify itself, and genre
//                   charts find brand-new songs (ListenBrainz knows most others). Without them, search
//                   goes by way of Apple and ListenBrainz. Its own pair, so it doesn't switch on account linking.
//                   Party Mode reads whole playlists with the same pair, through Spotify's Web API.
//   SPOTIFY_API_ENABLED  optional, on when unset: "off" (or false, 0, no) stops Party Mode from asking
//                   Spotify's Web API for playlists. Party Mode then works from each playlist's first 100
//                   songs and from pasted lists, and says so.
//   LRCLIB_APP_ID, LRCLIB_KEY  optional: a registered LRCLIB server app (lrclib.net) gets more
//                   lyrics look-ups a minute than an anonymous one. Best parts work without them.
//   SPOTIFY_LINK_ID the Spotify app's Client ID, for linking Spotify accounts (not a secret; leave it
//                   unset to keep linking off). The app needs https://spotiky.com/spotify/callback
//                   as a Redirect URI, and while it's in Development Mode only the people on its
//                   User Management list (5 at most) can link.
// Only hashes of emails, sign-in codes and sign-ins are stored, never the emails themselves.
// Spotify tokens are stored encrypted with a key made from PEPPER.
//
// Songs: Spotify's Web API returns preview_url: null now, so previews come from the public
// embed page (open.spotify.com/embed/track/ID). Titles come from Spotify's oEmbed API,
// artists from the embed page.
//
// Song codes: a song gets one Chinese code (2-3 common Simplified characters), one
// hieroglyph code (2-3 signs from the Spotiky set of 98) and one emoji code (2-3 emoji that
// look the same on Windows, Mac, iPhone and Android). A code belongs to one song for good,
// first come, first served. The database itself refuses a second owner, so two people
// claiming the same code at the same moment can't both get it. Skin tones aren't part of a
// code: 👋🏾🌙 and 👋🌙 are one code, and the person sharing picks the tone for their link.
//
// Playlist links: spotiky.com/playlist/<id><label>, like 5mh夜歌 or 5mh-night-drive. The ID
// (3 or more characters from 32 that can't be mixed up, always with a digit) finds the
// playlist. The label is one of a matching set in Chinese, hieroglyphs, emoji and English;
// labels can repeat. Saved without signing in, a playlist is a snapshot whose ID comes from a
// fingerprint of its songs and times. A signed-in person's playlist gets its own ID and stays
// theirs to edit.

// Workers AI models, in order. Cloudflare retires models now and then (the Qwen3 30B this used
// went on 2026-11-20), so when one fails the next is asked. These are the smaller models
// Cloudflare suggested as replacements. Gemma 4 runs on the free plan.
const MODELS = ["@cf/google/gemma-4-26b-a4b-it", "@cf/qwen/qwen3.8-27b"];
// Both can think before answering. Here that only costs time: with thinking on, a playlist took
// over 20 seconds and the thinking used up every token, leaving an empty reply.
const NO_THINKING = { enable_thinking: false };
// How long one model gets before the next is asked, so a model that's queued doesn't hang the page
const AI_TIMEOUT_MS = 30000;
const WORDS_URL = "https://raw.githubusercontent.com/spotikyhq/spotiky/main/zh-words.json";
const FROM = "Spotiky <code@spotiky.com>";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
const SCRIPTS = ["zh", "eg", "em"];            // kinds of song code
const LABELS = ["zh", "eg", "em", "en"];       // kinds of playlist label
const CODE_RE = /^[\p{Script=Han}\p{Script=Egyptian_Hieroglyphs}\p{Emoji_Presentation}]{1,6}$/u;
const ID_RE = /^[a-zA-Z0-9]{22}$/;
const ITEM_RE = /^(?:[a-zA-Z0-9]{22}(?:\$\d+(?:-\d+)?)?|[\p{Script=Han}\p{Script=Egyptian_Hieroglyphs}\p{Emoji_Presentation}]{1,6}(?:\d+(?:-\d+)?)?)$/u;
const ID_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";   // no i, l, o or u: nothing to mix up with 1 or 0
// Every playlist ID has a digit (5mh, k7f), so a word is never read as an ID
const PLAYLIST_ID_RE = /^(?=.*[0-9])[0-9a-hjkmnp-tv-z]{3,13}$/;
// Words no ID may contain, also when spelled with numbers: a55, 5h1t, b00b, 8008, c0ck.
// Letters IDs can't have (i, l, o, u) only ever show up as their number stand-ins.
const ID_BLOCK = ["ass", "sex", "fag", "fgt", "fuck", "phuck", "fck", "fk", "kkk", "xxx", "wtf", "fap", "shit", "sht",
  "dick", "dck", "dik", "cock", "cunt", "cum", "piss", "tit", "boob", "penis", "porn", "slut", "whore", "hoe",
  "bitch", "btch", "twat", "wank", "jizz", "vag", "rape", "pedo", "kys", "nig", "negro", "nazi", "hitler", "1488",
  "kike", "spic", "chink", "gook", "coon", "jap", "wop", "dyke", "homo", "tranny", "retard"];
const LEET = { a: "4", b: "8", c: "k", e: "3", g: "69", i: "1", l: "1", o: "0", s: "5", t: "7", u: "v", z: "2" };
const ID_BLOCK_RE = new RegExp(ID_BLOCK.map(w => [...w].map(ch => LEET[ch] ? `[${ch}${LEET[ch]}]` : ch).join("")).join("|"));
const EN_RE = /^[a-z]{2,12}(?:-[a-z]{2,12})?$/;
const MINUTE = 60e3, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const CODE_MINUTES = 10, CODE_TRIES = 5, SESSION_DAYS = 30;
const RENAMES_PER_DAY = 3;     // per playlist, over the last 24 hours
const MAX_PINNED = 4;          // playlists on an owner's featured shelf
const NOTE_MAX = 140;          // characters in a liner note
const stripVS = s => String(s || "").replace(/[︎️]/g, "");   // ❤️ and ❤ are one code
const stripTones = s => String(s || "").replace(/[\u{1F3FB}-\u{1F3FF}]/gu, "");   // so are 👋🏾 and 👋
const canon = s => stripTones(stripVS(s));

// ---- Character data (generated from the Spotiky glyph review, China's 2013 character
// table and Unicode's emoji list: single emoji from Emoji 11.0 or earlier, no flags) ----
const GLYPHS = /*GLYPHS*/;
const ZH_POOL = new Set(/*ZH_POOL*/);
const ZH_SHAPES = /*ZH_SHAPES*/;
const ZH_BLOCK = new Set(/*ZH_BLOCK*/);
const EMOJI = /*EMOJI*/;
const TONEABLE = new Set(/*TONEABLE*/);   // emoji whose five skin tones show everywhere (Emoji 11.0 or earlier)
// English words a label can't use: the LDNOOBW list (github.com/LDNOOBW, CC BY 4.0)
const EN_BLOCK = new Set(/*EN_BLOCK*/);
const GLYPH_BY_CHAR = new Map(GLYPHS.map(g => [g.c, g]));
const EMOJI_BY_CHAR = new Map(EMOJI.map(x => [x.e, x]));

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

const ROUTES = {
  "GET /codes": codes,
  "POST /suggest": suggest,
  "POST /claim": claim,
  "GET /hook": getHook,
  "GET /spotify/list": spotifyList,
  "GET /charts": getCharts,
  "GET /chart": getChart,
  "GET /episode": getEpisode,
  "GET /spotify/playlist": apiPlaylist,
  "GET /spotify/playlist/page": apiPlaylistPage,
  "GET /spotify/tracks": apiTracks,
  "GET /spotify/health": apiHealth,
  "GET /spotify/hits": artistHits,
  "GET /spotify/resolve": resolveLink,
  "GET /genre": genreChart,
  "POST /genre": genreFromBrowser,
  "GET /tag": tagChart,
  "GET /genre/status": genreStatus,
  "GET /songs": songsBatch,
  "POST /seen": seen,
  "POST /pick": pick,
  "GET /trending": trending,
  "GET /search": search,
  "POST /search": searchFromBrowser,
  "GET /stats": stats,
  "POST /live/open": liveOpen,
  "GET /live/room": liveRoom,
  "POST /live/send": liveSend,
  "POST /live/host": liveHost,
  "GET /playlist": getPlaylist,
  "POST /playlist/suggest": suggestPlaylist,
  "POST /playlist/save": savePlaylist,
  "GET /playlists/mine": myPlaylists,
  "GET /playlist/history": playlistHistory,
  "POST /playlist/rename": renamePlaylist,
  "POST /playlist/shelf": shelvePlaylist,
  "POST /playlist/delete": deletePlaylist,
  "POST /playlist/restore": restorePlaylist,
  "POST /labels": labelsFor,
  "GET /codes/mine": myCodes,
  "GET /sets": sets,
  "GET /profile": getProfile,
  "GET /profile/mine": myProfile,
  "GET /profile/check": checkHandle,
  "POST /profile/save": saveProfile,
  "POST /me/listened": listened,
  "POST /spotify/claim": claimSpotify,
  "POST /spotify/claim/check": checkClaim,
  "POST /spotify/link": linkSpotify,
  "POST /spotify/unlink": unlinkSpotify,
  "POST /auth/start": startSignIn,
  "POST /auth/verify": verifySignIn,
  "GET /auth/me": me,
  "POST /auth/signout": signOut,
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (SITE_HOSTS.has(url.hostname)) return site(request, env, ctx, url);
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    const handler = ROUTES[`${request.method} ${url.pathname}`];
    if (!handler) return preview(url, env, ctx);
    const body = request.method === "POST" ? await request.json().catch(() => null) : null;
    const req = { url, body, request, env, ctx };
    try {
      return await handler(req);
    } catch (err) {
      if (err instanceof OutOfAI) return outOfAI();
      // A new database has no tables yet, or an older one lacks a newer column: make them, then try once more
      if (env.DB && /no such (table|column)|has no column named/i.test(String(err && err.message))) {
        try {
          await upgradeDB(env.DB);
          return await handler(req);
        } catch (err2) {
          return err2 instanceof OutOfAI ? outOfAI() : serverError(err2);
        }
      }
      return serverError(err);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(keepCharts(env).catch(err => console.log(`charts: ${err}`)));
  },
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS song_codes (code TEXT PRIMARY KEY, script TEXT NOT NULL, track TEXT NOT NULL,
     chars TEXT, word TEXT, why TEXT, created TEXT NOT NULL, UNIQUE (track, script))`,
  `CREATE TABLE IF NOT EXISTS zh_shapes (shape TEXT PRIMARY KEY, code TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS playlists (id TEXT PRIMARY KEY, items TEXT NOT NULL, hash TEXT NOT NULL, owner TEXT,
     labels TEXT NOT NULL, why TEXT, created TEXT NOT NULL, updated TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS playlist_snapshots ON playlists (hash) WHERE owner IS NULL`,
  `CREATE INDEX IF NOT EXISTS playlists_by_owner ON playlists (owner, updated)`,
  `CREATE TABLE IF NOT EXISTS owners (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sign_in_codes (email TEXT PRIMARY KEY, code TEXT NOT NULL, expires INTEGER NOT NULL,
     tries INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sends (key TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sends_by_key ON sends (key, at)`,
  // A playlist's trail: when it was made, renamed and edited
  `CREATE TABLE IF NOT EXISTS playlist_history (list TEXT NOT NULL, at TEXT NOT NULL, kind TEXT NOT NULL,
     detail TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS history_by_list ON playlist_history (list, at)`,
  // How an owner keeps their playlists: pinned to the featured shelf, in a crate, or deleted
  `CREATE TABLE IF NOT EXISTS shelf (id TEXT PRIMARY KEY, owner TEXT NOT NULL, pinned TEXT, crate TEXT, deleted TEXT)`,
  `CREATE INDEX IF NOT EXISTS shelf_by_owner ON shelf (owner)`,
  // A line of text per song of an owned playlist, shown while it plays
  `CREATE TABLE IF NOT EXISTS liner_notes (list TEXT PRIMARY KEY, notes TEXT NOT NULL)`,
  // Song codes saved while signed in: shown in that person's collection, still everyone's to use
  `CREATE TABLE IF NOT EXISTS namers (code TEXT PRIMARY KEY, owner TEXT NOT NULL, at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS namers_by_owner ON namers (owner, at)`,
  // Profiles: spotiky.com/@handle. Private (public = 0) until their owner says otherwise.
  `CREATE TABLE IF NOT EXISTS profiles (owner TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
     bio TEXT NOT NULL DEFAULT '', public INTEGER NOT NULL DEFAULT 0, show_codes INTEGER NOT NULL DEFAULT 0,
     show_spotify INTEGER NOT NULL DEFAULT 0, show_listening INTEGER NOT NULL DEFAULT 0,
     created TEXT NOT NULL, updated TEXT NOT NULL)`,
  // Handles their owners moved away from, kept for them a while (until, in ms) so old links find the new one
  `CREATE TABLE IF NOT EXISTS old_handles (handle TEXT PRIMARY KEY, owner TEXT NOT NULL, until INTEGER NOT NULL)`,
  // The playlists an owner shows on their profile
  `CREATE TABLE IF NOT EXISTS on_profile (list TEXT PRIMARY KEY, owner TEXT NOT NULL, at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS on_profile_by_owner ON on_profile (owner, at)`,
  // A linked Spotify account: its public name and link, its tokens (encrypted), and what it was
  // last seen playing (kept briefly, so profile views don't ask Spotify every time)
  `CREATE TABLE IF NOT EXISTS spotify_links (owner TEXT PRIMARY KEY, spotify_id TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
     url TEXT NOT NULL DEFAULT '', image TEXT, tokens TEXT NOT NULL, linked TEXT NOT NULL, relink INTEGER NOT NULL DEFAULT 0,
     now TEXT, now_checked INTEGER NOT NULL DEFAULT 0, refreshing INTEGER NOT NULL DEFAULT 0)`,
  // A trip to Spotify to link an account, for 10 minutes: the state (hashed), the PKCE verifier, and
  // the browser that set out (a hash of the nonce in its spotiky_link cookie)
  `CREATE TABLE IF NOT EXISTS spotify_states (state TEXT PRIMARY KEY, owner TEXT NOT NULL, verifier TEXT NOT NULL, browser TEXT NOT NULL,
     expires INTEGER NOT NULL)`,
  // A code an owner can name a playlist with, to prove a Spotify account is theirs (60 minutes)
  `CREATE TABLE IF NOT EXISTS spotify_claims (owner TEXT PRIMARY KEY, code TEXT NOT NULL, expires INTEGER NOT NULL)`,
  // The last song an owner played on Spotiky: one row each, overwritten, kept only while their profile shows it
  `CREATE TABLE IF NOT EXISTS listening (owner TEXT PRIMARY KEY, track TEXT NOT NULL, start INTEGER NOT NULL DEFAULT 0,
     "end" INTEGER, at INTEGER NOT NULL, until INTEGER NOT NULL)`,
  // Best parts found from lyrics (or guessed), so each song is looked up once in a while, not every time
  `CREATE TABLE IF NOT EXISTS hooks (track TEXT PRIMARY KEY, start INTEGER NOT NULL, "end" INTEGER NOT NULL,
     source TEXT NOT NULL, sure TEXT NOT NULL, checked INTEGER NOT NULL)`,
  // The clips in saved playlists, one per song per playlist: where people clip each song. "who" is the
  // owner (or the snapshot), so one person counts once; "auto" marks times the page filled in itself.
  `CREATE TABLE IF NOT EXISTS clip_votes (list TEXT NOT NULL, track TEXT NOT NULL, start INTEGER NOT NULL, "end" INTEGER,
     who TEXT NOT NULL, auto INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (list, track))`,
  `CREATE INDEX IF NOT EXISTS clip_votes_by_track ON clip_votes (track)`,
  // Genre charts, built from Last.fm and ListenBrainz when someone asks, kept a week
  `CREATE TABLE IF NOT EXISTS genre_charts (key TEXT PRIMARY KEY, name TEXT NOT NULL, items TEXT NOT NULL, built INTEGER NOT NULL, extra TEXT)`,
  // Songs found on Spotify by artist and title (key: folded lead artist|title), and misses (id NULL)
  `CREATE TABLE IF NOT EXISTS song_matches (key TEXT PRIMARY KEY, id TEXT, via TEXT NOT NULL, checked INTEGER NOT NULL)`,
  // What a look-up found out about a song, so the next visitor gets many songs in one answer (GET /songs)
  `CREATE TABLE IF NOT EXISTS songs (id TEXT PRIMARY KEY, title TEXT NOT NULL, artist TEXT, image TEXT, duration INTEGER, checked INTEGER NOT NULL)`,
  // A long playlist's clips that the page filled in ("ID$start-end,…"): one row, not one per song
  `CREATE TABLE IF NOT EXISTS list_auto (list TEXT PRIMARY KEY, clips TEXT NOT NULL)`,
  // Counts of what gets used, a day at a time: pages opened and things done, and songs played
  `CREATE TABLE IF NOT EXISTS stat_days (day TEXT NOT NULL, what TEXT NOT NULL, key TEXT NOT NULL, country TEXT NOT NULL, ref TEXT NOT NULL,
     n INTEGER NOT NULL, PRIMARY KEY (day, what, key, country, ref))`,
  `CREATE TABLE IF NOT EXISTS play_days (day TEXT NOT NULL, track TEXT NOT NULL, ctx TEXT NOT NULL, country TEXT NOT NULL, n INTEGER NOT NULL,
     PRIMARY KEY (day, track, ctx, country))`,
  `CREATE INDEX IF NOT EXISTS play_days_by_ctx ON play_days (ctx, day)`,
  `CREATE INDEX IF NOT EXISTS play_days_by_country ON play_days (country, day)`,
  // A listener counts once a day for a song: a scrambled mark of (visitor, song, day), dropped after two days
  `CREATE TABLE IF NOT EXISTS play_marks (mark TEXT PRIMARY KEY, day TEXT NOT NULL)`,
  // What a search by name found, kept a day for a query and country (GET /search)
  `CREATE TABLE IF NOT EXISTS searches (q TEXT PRIMARY KEY, items TEXT NOT NULL, via TEXT, at INTEGER NOT NULL)`,
  // Live rooms: "key" is the hash of the host's key, "now" what's on (JSON), "rev" goes up with every change,
  // and "reply" is the room as its pages get it, worked out once for each rev
  `CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, key TEXT NOT NULL, title TEXT NOT NULL, opts TEXT NOT NULL,
     open INTEGER NOT NULL DEFAULT 1, now TEXT, rev INTEGER NOT NULL DEFAULT 1, made INTEGER NOT NULL, seen INTEGER NOT NULL,
     reply TEXT, reply_rev INTEGER)`,
  `CREATE INDEX IF NOT EXISTS rooms_by_seen ON rooms (seen)`,
  // A room's songs. state: offer (on the host's list, nobody asked yet), waiting, played or passed (the host
  // took it off). fans, names, start, "end" and parts are worked out from room_sends when a song is sent.
  `CREATE TABLE IF NOT EXISTS room_songs (room TEXT NOT NULL, track TEXT NOT NULL, title TEXT NOT NULL, artist TEXT, image TEXT,
     duration INTEGER, state TEXT NOT NULL, fans INTEGER NOT NULL DEFAULT 0, names TEXT, start INTEGER, "end" INTEGER, parts TEXT,
     kept INTEGER NOT NULL DEFAULT 0, pin INTEGER, place INTEGER, at INTEGER NOT NULL, played INTEGER, yes INTEGER, no INTEGER,
     PRIMARY KEY (room, track))`,
  // Who asked for what: "who" is a scrambled random text from their browser, "picked" says they chose the part themselves
  `CREATE TABLE IF NOT EXISTS room_sends (room TEXT NOT NULL, track TEXT NOT NULL, who TEXT NOT NULL, name TEXT, start INTEGER NOT NULL,
     "end" INTEGER NOT NULL, picked INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (room, track, who))`,
  `CREATE INDEX IF NOT EXISTS room_sends_by_who ON room_sends (room, who)`,
  `CREATE TABLE IF NOT EXISTS room_blocks (room TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY (room, who))`,
  // Party rooms: who asked to skip a song while it played ("at" is when it started)
  `CREATE TABLE IF NOT EXISTS room_skips (room TEXT NOT NULL, track TEXT NOT NULL, at INTEGER NOT NULL, who TEXT NOT NULL, PRIMARY KEY (room, at, who))`,
  // Party Mode: a playlist as the Web API gave it, and its pages of 100 songs for that snapshot (Spotify's
  // version of the list), kept until the list changes
  `CREATE TABLE IF NOT EXISTS lists (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, name TEXT, by TEXT, image TEXT, total INTEGER NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS list_pages (list TEXT NOT NULL, snapshot TEXT NOT NULL, page INTEGER NOT NULL, tracks TEXT NOT NULL, at INTEGER NOT NULL,
     PRIMARY KEY (list, snapshot, page))`,
  `CREATE INDEX IF NOT EXISTS list_pages_by_at ON list_pages (at)`,
  // How a check of something Spotiky depends on went (name "api": GET /spotify/health)
  `CREATE TABLE IF NOT EXISTS checks (name TEXT PRIMARY KEY, ok INTEGER NOT NULL, why TEXT, at INTEGER NOT NULL, until INTEGER NOT NULL)`,
  // A podcast episode's chapters, from its description, and Spotify's highlight (GET /episode)
  `CREATE TABLE IF NOT EXISTS episodes (id TEXT PRIMARY KEY, chapters TEXT NOT NULL, high_start INTEGER, high_end INTEGER, checked INTEGER NOT NULL)`,
  // The real charts (GET /charts), as last read: "items" its songs, "base" the order it had before this edition
  // ("began"), "seen" every song it has had
  `CREATE TABLE IF NOT EXISTS charts (key TEXT PRIMARY KEY, items TEXT, base TEXT, base_at INTEGER, seen TEXT, began INTEGER, changed INTEGER,
     checked INTEGER, tried INTEGER NOT NULL, asked INTEGER, pending INTEGER, edition TEXT, cover TEXT)`,
  // Apple's genre numbers for a song, by its name ("18,34")
  `CREATE TABLE IF NOT EXISTS song_labels (key TEXT PRIMARY KEY, labels TEXT NOT NULL)`,
  // An artist's ten most played songs on Spotify (GET /spotify/hits)
  `CREATE TABLE IF NOT EXISTS artist_tops (artist TEXT PRIMARY KEY, tracks TEXT NOT NULL, at INTEGER NOT NULL)`,
];

// Columns added to tables after they were first made. Each runs once; one already there is skipped.
const COLUMNS = [
  ["profiles", "show_spotify", "INTEGER NOT NULL DEFAULT 0"],
  ["profiles", "show_listening", "INTEGER NOT NULL DEFAULT 0"],
  ["spotify_links", "via", "TEXT NOT NULL DEFAULT 'signin'"],   // 'signin' (has tokens) or 'playlist' (proved with a code)
  ["songs", "explicit", "INTEGER"],    // 1 when Spotify marks the song explicit, 0 when not, NULL when it hasn't said
  ["songs", "artist_id", "TEXT"],      // the first artist's Spotify ID
  ["songs", "kind", "TEXT"],           // 'episode' for a podcast episode, NULL for a song
];

async function upgradeDB(db) {
  await db.batch(SCHEMA.map(s => db.prepare(s)));
  for (const [table, column, type] of COLUMNS) {
    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`).run();
    } catch (err) {
      if (!/duplicate column/i.test(String(err && err.message))) throw err;
    }
  }
}

const notSetUp = () => json({ error: "Codes aren't set up on this Worker yet. It needs its DB binding." }, 503);
const serverError = err => json({ error: "Server error", details: String((err && err.message) || err) }, 500);

// ---- Song codes: looking up -----------------------------------------------------------

async function codes({ url, env }) {
  if (!env.DB) return notSetUp();
  const list = [...new Set((url.searchParams.get("c") || "").split(",").map(c => stripVS(c).trim()).filter(Boolean))];
  if (!list.length || list.length > 50) {
    return json({ error: "Pass 1 to 50 codes, separated by commas, as ?c=" }, 400);
  }
  const keys = [...new Set(list.map(stripTones).filter(c => CODE_RE.test(c)))];
  const rows = keys.length
    ? (await env.DB.prepare(`SELECT code, track FROM song_codes WHERE code IN (${keys.map(() => "?").join(",")})`).bind(...keys).all()).results
    : [];
  const found = new Map(rows.map(r => [r.code, r.track]));
  const out = {};
  for (const asked of list) {   // answered under the code as asked, skin tone and all
    const track = found.get(stripTones(asked));
    out[asked] = track ? { type: "track", id: track } : null;
  }
  // A saved code never changes, so answers can be cached; "no song yet" can change any minute
  const allFound = list.every(c => out[c]);
  return json(out, 200, { "Cache-Control": allFound ? "public, max-age=300" : "no-store" });
}

// The codes a song already has: { zh?, eg?, em? }, each marked saved
async function songCodes(db, track) {
  const rows = (await db.prepare("SELECT code, script, chars, word, why FROM song_codes WHERE track = ?").bind(track).all()).results;
  const out = {};
  for (const r of rows) {
    out[r.script] = r.script === "zh"
      ? { code: r.code, chars: parseChars(r.chars, r.code), word: r.word || null, why: r.why || "", saved: true }
      : { code: r.code, chars: [...r.code].map(r.script === "eg" ? glyphChar : emojiChar), why: r.why || "", saved: true };
  }
  return out;
}

function parseChars(value, code) {
  try {
    const list = JSON.parse(value || "[]");
    if (Array.isArray(list) && list.length === [...code].length) return list;
  } catch (err) {}
  return [...code].map(ch => ({ char: ch, meaning: "" }));
}

// ---- Song codes: suggesting -----------------------------------------------------------

async function suggest({ body, env }) {
  if (!env.DB) return notSetUp();
  const track = body && body.type === "track" && ID_RE.test(body.id || "") ? body.id : null;
  if (!track) return json({ error: "Send a song id" }, 400);

  // Codes the song already has stay; only kinds it doesn't have yet get suggestions
  const saved = await songCodes(env.DB, track);
  const missing = SCRIPTS.filter(s => !saved[s]);
  if (!missing.length) return json({ existing: true, ...saved });

  if (!env.AI) return json({ error: "Code suggestions aren't set up on this Worker yet" }, 503);
  const songs = await songsFor(track, env.DB);
  if (!songs.length) return json({ error: "Couldn't read this song from Spotify. Try again in a moment." }, 502);

  const words = await loadWords();
  const built = await askForCodes(env, songs, false, missing, words);
  if (missing.every(s => !built[s].cands.length)) {
    if (Object.keys(saved).length) return json({ existing: true, ...saved });
    return json({ error: "Couldn't come up with codes for this one. Try again." }, 502);
  }
  const picks = await Promise.all(missing.map(s => pickFree(env.DB, s, built[s], track, words)));
  const out = { ...saved };
  missing.forEach((s, i) => { if (picks[i]) out[s] = { ...picks[i], saved: false }; });
  return json({ existing: false, ...out, about: songs.map(songLabel) });
}

// The first suggestion nobody else has. If every one is taken, add a third character.
async function pickFree(db, script, built, track, words) {
  if (!built.cands.length) return null;
  for (const c of built.cands) {
    if (await isFree(db, script, c.code, track)) return withOptions(c, built, false);
  }
  const first = built.cands[0];
  for (const extra of built.alts[1] || []) {
    const code = first.code + extra.char;
    if (problem(script, code) || !(await isFree(db, script, code, track))) continue;
    const longer = { ...first, code, chars: [...first.chars, extra] };
    if (script === "zh") longer.word = wordFor(code, words) || null;
    return withOptions(longer, built, false);
  }
  return withOptions(first, built, true);   // all taken: the sharer swaps a character
}

// Dropdown choices for each position: the pick first, then alternatives, then other suggestions' characters
function withOptions(pick, built, taken) {
  const options = pick.chars.map((chosen, i) => {
    const seen = new Set(), list = [];
    for (const o of [chosen, ...(built.alts[i] || []), ...built.cands.map(c => c.chars[i]).filter(Boolean)]) {
      if (!o || seen.has(o.char)) continue;
      seen.add(o.char);
      list.push(o);
    }
    return list.slice(0, 7);
  });
  return { ...pick, options, taken };
}

async function isFree(db, script, code, track) {
  const row = await db.prepare("SELECT track FROM song_codes WHERE code = ?").bind(code).first();
  if (row && row.track !== track) return false;
  if (script === "zh" && hasShapeChar(code)) {
    const shape = await db.prepare("SELECT code FROM zh_shapes WHERE shape = ?").bind(shapeOf(code)).first();
    if (shape && shape.code !== code) return false;   // a look-alike of a code that exists
  }
  return true;
}

// ---- Song codes: saving ------------------------------------------------------------------

async function claim({ body, env, request }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const track = body && body.type === "track" && ID_RE.test(body.id || "") ? body.id : null;
  if (!track) return json({ error: "Send a song id" }, 400);
  if (!(await allow(db, "claim:" + (await ipKey(request, env)), 30, HOUR))) {
    return json({ error: "Too many codes saved from here. Try again in a while." }, 429);
  }

  let saved = await songCodes(db, track);
  let codes = wantedCodes(body, saved);
  if (!Object.keys(codes).length) {
    if (Object.keys(saved).length) return json({ existing: true, ...saved });
    return json({ error: "Send a Chinese, hieroglyph or emoji code" }, 400);
  }
  for (const [script, code] of Object.entries(codes)) {
    const why = problem(script, code);
    if (why) return json({ error: why, script, code }, 400);
    if (!(await isFree(db, script, code, track))) return takenReply(script, code);
  }
  // Only real songs get codes, so nobody can sit on codes with made-up song IDs
  if (!(await oembedTitle(track)) && !(await embedPage(track))) {
    return json({ error: "Couldn't find this song on Spotify." }, 404);
  }

  const words = await loadWords();
  const namer = await signedIn(request, env);   // codes saved while signed in show in that person's collection
  for (let attempt = 0; attempt < 2; attempt++) {
    const at = new Date().toISOString();
    const out = {}, writes = [];
    for (const [script, code] of Object.entries(codes)) {
      const given = body[script] || {};
      const why = text(given.why, 90);
      if (script === "zh") {
        const g = Array.isArray(given.chars) ? given.chars : [];
        const chars = [...code].map((ch, i) => ({ char: ch, meaning: text(g[i] && g[i].char === ch ? g[i].meaning : "", 30) }));
        const word = wordFor(code, words) || text(given.word, 40) || null;
        out.zh = { code, chars, word, why, saved: true };
        writes.push(db.prepare("INSERT INTO song_codes (code, script, track, chars, word, why, created) VALUES (?, 'zh', ?, ?, ?, ?, ?)")
          .bind(code, track, JSON.stringify(chars), word, why, at));
        if (hasShapeChar(code)) writes.push(db.prepare("INSERT INTO zh_shapes (shape, code) VALUES (?, ?)").bind(shapeOf(code), code));
      } else {
        out[script] = { code, chars: [...code].map(script === "eg" ? glyphChar : emojiChar), why, saved: true };
        writes.push(db.prepare("INSERT INTO song_codes (code, script, track, chars, word, why, created) VALUES (?, ?, ?, NULL, NULL, ?, ?)")
          .bind(code, script, track, why, at));
      }
    }
    if (namer) for (const code of Object.values(codes)) writes.push(db.prepare("INSERT INTO namers (code, owner, at) VALUES (?, ?, ?)").bind(code, namer, at));
    try {
      // One transaction: every code is saved, or none is
      await db.batch(writes);
      return json({ existing: Object.keys(saved).length > 0, ...saved, ...out });
    } catch (err) {
      if (!isConflict(err)) throw err;
    }
    // Someone else saved first: a code went to another song, or this song gained codes
    saved = await songCodes(db, track);
    for (const [script, code] of Object.entries(codes)) {
      if (!saved[script] && !(await isFree(db, script, code, track))) return takenReply(script, code, true);
    }
    codes = wantedCodes(body, saved);
    if (!Object.keys(codes).length) break;
  }
  return json({ existing: true, ...saved });
}

function wantedCodes(body, saved) {
  const codes = {};
  for (const s of SCRIPTS) {
    const raw = body[s] && typeof body[s].code === "string" ? canon(body[s].code).replace(/\s+/g, "") : "";
    if (raw && !saved[s]) codes[s] = raw;   // kinds the song already has stay as they are
  }
  return codes;
}

function takenReply(script, code, justNow) {
  const whose = script === "zh" ? "song or a look-alike code" : "song";
  return json({ error: `${code} ${justNow ? "just went" : "already belongs"} to another ${whose}`, script, code, taken: true }, 409);
}

// ---- Asking the AI ---------------------------------------------------------------------------

const SYSTEM = "You name songs with short, poetic codes for Spotiky, a music link app. You write in your own words, never quote song lyrics, and reply with JSON only.";

// Suggestions for the given kinds: { zh: {cands, alts}, ... }. If an answer leaves a kind with
// nothing usable, the next model is asked for it.
async function askForCodes(env, songs, isPlaylist, kinds, words) {
  const readers = { zh: ai => readChinese(ai, words), eg: readGlyphs, em: readEmoji, en: readEnglish };
  const built = Object.fromEntries(kinds.map(s => [s, { cands: [], alts: [] }]));
  await askAI(env, buildPrompt(songs, isPlaylist), isPlaylist ? 1700 : 1400,
    ai => fillFrom(built, kinds, readers, ai), () => kinds.some(s => !built[s].cands.length));
  return built;
}

// Keeps the first usable suggestions for each kind; alternatives alone count until then
function fillFrom(built, kinds, readers, ai) {
  for (const s of kinds) {
    if (built[s].cands.length) continue;
    const r = readers[s](ai);
    if (r.cands.length || !built[s].alts.length) built[s] = r;
  }
}

function buildPrompt(songs, isPlaylist) {
  const subject = isPlaylist
    ? `a playlist of these songs:\n${songs.map((s, i) => `${i + 1}. ${songLabel(s)}`).join("\n")}`
    : `the song ${songLabel(songs[0])}`;
  const what = isPlaylist ? "playlist" : "song";
  const glyphLines = GLYPHS.map(g => `${g.c} ${g.name}: ${g.meaning}`).join("\n");
  const english = isPlaylist
    ? `\nEnglish: give 3 different labels. Each is one or two common English words in lowercase, joined by a hyphen when there are two (like "night-drive"), that capture the playlist.\n`
    : "";
  return `Make Spotiky codes for ${subject}

A code is two characters that capture what the ${what} is about: its story, mood or imagery, not just the words in its title. Describe themes in your own words and never quote lyrics.

Chinese: give 3 different codes. Each is 2 common Simplified Chinese characters that read naturally to a Chinese speaker, as a real word or a poetic pair. Avoid slang, rude, unlucky or political readings. Give each character a short English meaning. If the pair is an existing Chinese word, put that word's meaning in "word", otherwise null.

Hieroglyphs: give 3 different codes. Each is 2 signs taken only from this list (sign, name: meaning):
${glyphLines}

Emoji: give 3 different codes. Each is 2 emoji, taken only from this list, that tell the ${what}'s story at a glance. Leave people and hands in their default color with no skin tone; the person sharing picks one.
${EMOJI.map(x => x.e).join("")}
${english}
For every kind, also give 4 alternatives for each position of your first code: characters, signs, emoji${isPlaylist ? " or words" : ""} that would also fit in that spot.
Write each "why" as one short English line, under 12 words, about the ${what}.

Reply with JSON only, in exactly this shape:
{"zh":[{"code":"..","chars":[{"char":"..","meaning":".."},{"char":"..","meaning":".."}],"word":null,"why":".."}],
"zh_alts":[[{"char":"..","meaning":".."}],[{"char":"..","meaning":".."}]],
"eg":[{"code":"..","why":".."}],
"eg_alts":[["..",".."],["..",".."]],
"em":[{"code":"..","why":".."}],
"em_alts":[["..",".."],["..",".."]]${isPlaylist ? `,
"en":[{"code":"..","why":".."}],
"en_alts":[["..",".."],["..",".."]]` : ""}}`;
}

// Workers AI's free plan allows 10,000 neurons a day, reset at 00:00 UTC. Past that, every call
// fails with error 3036 until the reset, so trying again doesn't help.
class OutOfAI extends Error {}
const AI_LIMIT_RE = /\b3036\b|daily free allocation/i;

// Errors that mean a model can't be used at all: retired (5028), unknown (5007) or paid plan only (5035)
const MODEL_GONE_RE = /\b(5028|5007|5035)\b|deprecated|no such model/i;
// Errors that mean the request itself was refused, as when a model doesn't take the thinking switch
const BAD_INPUT_RE = /\b5006\b|chat_template_kwargs|validation|oneOf|additional propert/i;
// Per Worker instance, so a model that's gone or won't take the switch isn't asked that way every time
const goneModels = new Set(), noSwitch = new Set();

// Asks each model in turn. With `take`, every usable answer goes to it, and the next model is
// asked only while `wanted()` says something is still missing; without, the first usable answer
// is returned. Any failure moves on to the next model. Only running out of the daily
// allowance stops it, since every model shares that.
async function askAI(env, prompt, maxTokens, take, wanted) {
  const limit = Number(env.AI_TIMEOUT_MS) || AI_TIMEOUT_MS;
  for (const model of MODELS) {
    if (goneModels.has(model) && model !== MODELS[MODELS.length - 1]) continue;
    const started = Date.now();
    let res;
    try {
      res = await runModel(env, model, prompt, maxTokens, limit);
    } catch (err) {
      const why = String((err && err.message) || err);
      console.log(`Workers AI failed (${model}): ` + why.slice(0, 300));   // shows in `wrangler tail`
      if (AI_LIMIT_RE.test(why)) throw new OutOfAI(why);
      if (MODEL_GONE_RE.test(why)) goneModels.add(model);
      continue;
    }
    const out = replyOf(res);
    const answer = typeof out === "object" ? out : parseJsonLoose(out);
    if (!answer) {
      // The end of the reply shows whether it was cut off or just wasn't JSON; the finish reason
      // and token counts show whether thinking used up the budget
      const c = res && res.choices && res.choices[0];
      const why = [c && c.finish_reason && `finish ${c.finish_reason}`, res && res.usage && `tokens ${JSON.stringify(res.usage)}`].filter(Boolean).join(", ");
      console.log(`Workers AI reply wasn't JSON (${model}, ${out.length} chars${why ? ", " + why : ""}), ending: ` + out.slice(-200));
      continue;
    }
    console.log(`Workers AI answered (${model}) in ${Date.now() - started} ms`);
    if (!take) return answer;
    take(answer);
    if (!wanted || !wanted()) return answer;
  }
  return null;
}

async function runModel(env, model, prompt, maxTokens, limit) {
  const input = {
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }],
    max_tokens: maxTokens,
    temperature: 0.7,
  };
  if (!noSwitch.has(model)) input.chat_template_kwargs = NO_THINKING;
  try {
    return await withTimeout(env.AI.run(model, input), limit);
  } catch (err) {
    const why = String((err && err.message) || err);
    if (!input.chat_template_kwargs || !BAD_INPUT_RE.test(why)) throw err;
    console.log(`Workers AI refused the thinking switch (${model}), asking without it: ` + why.slice(0, 200));
    noSwitch.add(model);
    const { chat_template_kwargs, ...plain } = input;
    return await withTimeout(env.AI.run(model, plain), limit);
  }
}

// The reply's text, or its object when the model gave JSON directly. Newer models answer in the
// chat completions shape, older ones in `response`.
function replyOf(res) {
  const c = res && res.choices && res.choices[0];
  for (const v of [res && res.response, c && c.message && c.message.content, c && c.text]) {
    if (v && typeof v === "object") return v;
    if (typeof v === "string" && v.trim()) return v;
  }
  return "";
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer within ${Math.round(ms / 1000)} s`)), ms); }),
  ]);
}

function outOfAI() {
  const now = new Date();
  const secs = Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now) / 1000);
  const hours = Math.ceil(secs / 3600);
  const when = hours <= 1 ? "in under an hour" : `in about ${hours} hours`;
  // 429, not 503: the page reads 503 as the Worker not being set up
  return json({ error: `Spotiky has used up today's code suggestions. They come back ${when}.` }, 429, { "Retry-After": String(secs) });
}

function parseJsonLoose(text) {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/```(?:json)?/g, "");
  const start = cleaned.indexOf("{"), end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (err) { return null; }
}

function readChinese(ai, words) {
  const cands = [];
  for (const c of Array.isArray(ai && ai.zh) ? ai.zh : []) {
    const code = typeof (c && c.code) === "string" ? c.code.trim() : "";
    if (zhProblem(code) || cands.some(x => x.code === code)) continue;
    const given = Array.isArray(c.chars) ? c.chars : [];
    cands.push({
      code,
      chars: [...code].map((ch, i) => ({
        char: ch,
        meaning: text((given[i] && given[i].char === ch ? given[i] : given.find(g => g && g.char === ch) || {}).meaning, 30),
      })),
      word: wordFor(code, words) || text(c.word, 40) || null,   // the dictionary wins over the model
      why: text(c.why, 90),
    });
  }
  const alts = [0, 1].map(i => {
    const list = Array.isArray(ai && ai.zh_alts) && Array.isArray(ai.zh_alts[i]) ? ai.zh_alts[i] : [];
    return list
      .filter(a => a && typeof a.char === "string" && [...a.char].length === 1 && ZH_POOL.has(a.char))
      .map(a => ({ char: a.char, meaning: text(a.meaning, 30) }));
  });
  return { cands, alts };
}

function readGlyphs(ai) {
  const cands = [];
  for (const c of Array.isArray(ai && ai.eg) ? ai.eg : []) {
    const code = typeof (c && c.code) === "string" ? c.code.replace(/\s+/g, "") : "";
    if (egProblem(code) || cands.some(x => x.code === code)) continue;
    cands.push({ code, chars: [...code].map(glyphChar), why: text(c.why, 90) });
  }
  const alts = [0, 1].map(i => {
    const list = Array.isArray(ai && ai.eg_alts) && Array.isArray(ai.eg_alts[i]) ? ai.eg_alts[i] : [];
    return list.map(a => (typeof a === "string" ? a : a && a.char)).filter(a => GLYPH_BY_CHAR.has(a)).map(glyphChar);
  });
  return { cands, alts };
}

function glyphChar(ch) {
  const g = GLYPH_BY_CHAR.get(ch);
  return { char: ch, name: g ? g.name : "", meaning: g ? g.meaning : "" };
}

function readEmoji(ai) {
  const cands = [];
  for (const c of Array.isArray(ai && ai.em) ? ai.em : []) {
    const code = typeof (c && c.code) === "string" ? canon(c.code).replace(/\s+/g, "") : "";
    if (emProblem(code) || cands.some(x => x.code === code)) continue;
    cands.push({ code, chars: [...code].map(emojiChar), why: text(c.why, 90) });
  }
  const alts = [0, 1].map(i => {
    const list = Array.isArray(ai && ai.em_alts) && Array.isArray(ai.em_alts[i]) ? ai.em_alts[i] : [];
    return list.map(a => canon(typeof a === "string" ? a : (a && a.char) || "")).filter(a => EMOJI_BY_CHAR.has(a)).map(emojiChar);
  });
  return { cands, alts };
}

// toneable: the page offers skin tones for it
function emojiChar(ch) {
  const x = EMOJI_BY_CHAR.get(ch);
  return { char: ch, name: x ? x.name : "", meaning: x ? x.name : "", toneable: TONEABLE.has(ch) };
}

// English labels are words; each word is one swappable "character"
function readEnglish(ai) {
  const cands = [];
  for (const c of Array.isArray(ai && ai.en) ? ai.en : []) {
    const code = cleanEnglish(c && c.code);
    if (enProblem(code) || cands.some(x => x.code === code)) continue;
    cands.push({ code, chars: code.split("-").map(wordChar), why: text(c.why, 90) });
  }
  const alts = [0, 1].map(i => {
    const list = Array.isArray(ai && ai.en_alts) && Array.isArray(ai.en_alts[i]) ? ai.en_alts[i] : [];
    return list.map(a => cleanEnglish(typeof a === "string" ? a : a && a.char))
      .filter(w => /^[a-z]{2,12}$/.test(w) && !EN_BLOCK.has(w)).map(wordChar);
  });
  return { cands, alts };
}

const cleanEnglish = v => (typeof v === "string" ? v.trim().toLowerCase().replace(/[\s_]+/g, "-") : "");
const wordChar = w => ({ char: w, name: "", meaning: "" });

// ---- Rules for codes and labels --------------------------------------------------------

function problem(script, code) {
  return script === "zh" ? zhProblem(code) : script === "eg" ? egProblem(code) : script === "em" ? emProblem(code) : enProblem(code);
}

function emProblem(code) {
  const cs = [...String(code || "")];
  if (cs.length < 2 || cs.length > 3) return "An emoji code needs 2 or 3 emoji";
  if (!cs.every(c => EMOJI_BY_CHAR.has(c))) return "Emoji codes use emoji from the Spotiky set only";
  return null;
}

function zhProblem(code) {
  const cs = [...String(code || "")];
  if (cs.length < 2 || cs.length > 3) return "A Chinese code needs 2 or 3 characters";
  if (!cs.every(c => ZH_POOL.has(c))) return "Chinese codes use common Simplified characters only";
  for (let i = 0; i + 1 < cs.length; i++) {
    if (ZH_BLOCK.has(cs[i] + cs[i + 1])) return "That code reads as a word Spotiky doesn't use";
  }
  return null;
}

function egProblem(code) {
  const cs = [...String(code || "")];
  if (cs.length < 2 || cs.length > 3) return "A hieroglyph code needs 2 or 3 signs";
  if (!cs.every(c => GLYPH_BY_CHAR.has(c))) return "Hieroglyph codes use signs from the Spotiky set only";
  return null;
}

function enProblem(label) {
  if (!EN_RE.test(label || "") || label.length > 20) return "An English label is one or two lowercase words, like night-drive";
  if (EN_BLOCK.has(label) || label.split("-").some(w => EN_BLOCK.has(w))) return "That label uses a word Spotiky doesn't use";
  return null;
}

const hasShapeChar = code => [...code].some(c => ZH_SHAPES[c]);
const shapeOf = code => [...code].map(c => ZH_SHAPES[c] || c).join("");

// ---- Playlists ------------------------------------------------------------------------------

const MAX_SONGS = 5000, MAX_ITEMS_LENGTH = 200000;   // a playlist's songs, and their text ("ID$83-105," is about 30 characters)

// A playlist's songs written one standard way, or null: "ID1$83,夜光4-8,🌃💡83-105"
function cleanItems(value) {
  if (typeof value !== "string") return null;
  const items = canon(value).trim();   // the same songs with other skin tones are the same playlist
  const tokens = items.split(",");
  if (!items || items.length > MAX_ITEMS_LENGTH || tokens.length > MAX_SONGS || !tokens.every(t => ITEM_RE.test(t))) return null;
  return items;
}

async function getPlaylist({ url, request, env }) {
  if (!env.DB) return notSetUp();
  const id = String(url.searchParams.get("id") || "").toLowerCase();
  if (!PLAYLIST_ID_RE.test(id)) return json({ error: "That isn't a playlist link" }, 400);
  const row = await env.DB.prepare(`${WITH_SHELF} WHERE p.id = ?`).bind(id).first();
  if (!row) return json({ error: "No playlist has this link" }, 404);
  if (row.deleted) return json({ error: "Its owner deleted this playlist", deleted: true }, 410);
  const owner = await signedIn(request, env);
  const reply = playlistReply(row, owner, true);
  if (reply.mine) reply.renamesLeft = await renamesLeft(env.DB, id);
  return json(reply);
}

// A playlist with how its owner keeps it (and whether it's on their profile), and its liner notes
const WITH_SHELF = `SELECT p.*, s.pinned AS pinned, s.crate AS crate, s.deleted AS deleted, n.notes AS liner, o.at AS listed
  FROM playlists p LEFT JOIN shelf s ON s.id = p.id LEFT JOIN liner_notes n ON n.list = p.id LEFT JOIN on_profile o ON o.list = p.id`;

const parseDetail = d => { try { return JSON.parse(d) || {}; } catch (err) { return {}; } };
const parseList = v => { try { const a = JSON.parse(v); return Array.isArray(a) ? a : null; } catch (err) { return null; } };
const labelCodes = stored => {
  const s = typeof stored === "string" ? JSON.parse(stored) : stored || {};
  return Object.fromEntries(LABELS.filter(k => s[k] && s[k].code).map(k => [k, s[k].code]));
};
const historyRow = (db, list, at, kind, detail) =>
  db.prepare("INSERT INTO playlist_history (list, at, kind, detail) VALUES (?, ?, ?, ?)").bind(list, at, kind, JSON.stringify(detail));
const dayAgo = () => new Date(Date.now() - DAY).toISOString();

async function renamesLeft(db, id) {
  const n = await db.prepare("SELECT COUNT(*) AS n FROM playlist_history WHERE list = ? AND kind = 'rename' AND at > ?").bind(id, dayAgo()).first();
  return Math.max(0, RENAMES_PER_DAY - ((n && n.n) || 0));
}

// The owner's own playlist, ready to change: { row } or { reply } with the reason it can't be
async function ownPlaylist(db, request, env, rawId) {
  const owner = await signedIn(request, env);
  if (!owner) return { reply: json({ error: "Sign in to change your playlist" }, 401) };
  const id = String(rawId || "").toLowerCase();
  if (!PLAYLIST_ID_RE.test(id)) return { reply: json({ error: "That isn't a playlist link" }, 400) };
  const row = await db.prepare(`${WITH_SHELF} WHERE p.id = ?`).bind(id).first();
  if (!row) return { reply: json({ error: "No playlist has this link" }, 404) };
  if (row.owner !== owner) return { reply: json({ error: "Only its owner can change this playlist" }, 403) };
  return { row, owner };
}

async function suggestPlaylist({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const items = cleanItems(body && body.items);
  if (!items) return json({ error: "Send the playlist's songs" }, 400);
  const hash = await fingerprint(items);
  const owner = await signedIn(request, env);

  // Already saved: your own copy when you're signed in, else the shared snapshot
  if (owner) {
    const own = await db.prepare(`${WITH_SHELF} WHERE p.owner = ? AND p.hash = ? AND s.deleted IS NULL`).bind(owner, hash).first();
    if (own) return json(playlistReply(own, owner));
  }
  const snap = await db.prepare("SELECT * FROM playlists WHERE owner IS NULL AND hash = ?").bind(hash).first();
  if (snap && !owner) return json(playlistReply(snap, null));

  let labels, why = "", about = [];
  if (snap) {
    labels = describeLabels(JSON.parse(snap.labels));   // a signed-in copy of a snapshot starts with its labels
    why = snap.why || "";
    for (const k of LABELS) if (labels[k]) labels[k].saved = false;
  } else {
    if (!env.AI) return json({ error: "Code suggestions aren't set up on this Worker yet" }, 503);
    const songs = await songsFor(items, db);
    if (!songs.length) return json({ error: "Couldn't read these songs from Spotify. Try again in a moment." }, 502);
    about = songs.map(songLabel);
    const built = await askForCodes(env, songs, true, LABELS, await loadWords());
    labels = {};
    for (const k of LABELS) if (built[k].cands.length) labels[k] = { ...withOptions(built[k].cands[0], built[k], false), saved: false };
    if (!Object.keys(labels).length) return json({ error: "Couldn't come up with labels for this one. Try again." }, 502);
    why = (LABELS.map(k => labels[k] && labels[k].why).find(Boolean)) || "";
  }
  // The ID the link will have. A signed-in person's comes with a signature, so saving can keep
  // it without letting anyone pick their own (custom IDs are for paid links later).
  const id = await freshId(db, owner ? randomIds() : snapshotIds(items, hash));
  const reply = { id, labels, why, saved: false, mine: !!owner, owned: !!owner, about };
  if (owner) reply.idSig = await keyed(env, `pid:${owner}:${id}`);
  return json(reply);
}

async function savePlaylist({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const items = cleanItems(body && body.items);
  if (!items) return json({ error: "Send the playlist's songs" }, 400);
  const hash = await fingerprint(items);
  const at = new Date().toISOString();

  // An owner changing their playlist's songs (and liner notes): the link stays.
  // Its labels change only through /playlist/rename, which has a daily limit.
  if (body.edit) {
    const { row, owner, reply } = await ownPlaylist(db, request, env, body.edit);
    if (reply) return reply;
    if (row.deleted) return json({ error: "This playlist is deleted. Restore it first.", deleted: true }, 410);
    const notes = body.notes === undefined ? null : cleanNotes(body.notes, items);
    if (notes && notes.error) return json(notes, 400);
    const writes = [db.prepare("UPDATE playlists SET items = ?, hash = ?, updated = ? WHERE id = ? AND owner = ?").bind(items, hash, at, row.id, owner)];
    if (notes) writes.push(notesWrite(db, row.id, notes.notes));
    else if (items !== row.items) writes.push(db.prepare("DELETE FROM liner_notes WHERE list = ?").bind(row.id));   // they were for other songs
    if (items !== row.items) writes.push(historyRow(db, row.id, at, "edit", { songs: items.split(",").length }));
    await db.batch(writes);
    await keepVotes(db, row.id, items, owner, body.auto);
    const saved = await db.prepare(`${WITH_SHELF} WHERE p.id = ?`).bind(row.id).first();
    return json({ ...playlistReply(saved, owner, true), renamesLeft: await renamesLeft(db, row.id) });
  }

  const owner = await signedIn(request, env);
  if (!(await allow(db, "save:" + (await ipKey(request, env)), 60, HOUR))) {
    return json({ error: "Too many playlists saved from here. Try again in a while." }, 429);
  }
  const labels = cleanLabels(body.labels);
  if (labels.error) return json(labels, 400);
  const row = { items, hash, labels: JSON.stringify(labels.stored), why: labels.why, created: at, updated: at };

  if (owner) {
    const own = await db.prepare(`${WITH_SHELF} WHERE p.owner = ? AND p.hash = ? AND s.deleted IS NULL`).bind(owner, hash).first();
    if (own) return json(playlistReply(own, owner));
    const notes = body.notes === undefined ? null : cleanNotes(body.notes, items);
    if (notes && notes.error) return json(notes, 400);
    const shown = typeof body.id === "string" && typeof body.idSig === "string"
      && sameText(body.idSig, await keyed(env, `pid:${owner}:${body.id}`)) ? [body.id] : [];
    const id = await insertPlaylist(db, { ...row, owner }, withFirst(shown, randomIds()), notes && notes.notes);
    await keepVotes(db, id, items, owner, body.auto);
    const saved = await db.prepare(`${WITH_SHELF} WHERE p.id = ?`).bind(id).first();
    return json({ ...playlistReply(saved, owner), renamesLeft: RENAMES_PER_DAY });
  }
  // A snapshot: first come, first served, like song codes. Snapshots have no liner notes.
  const snap = await db.prepare("SELECT * FROM playlists WHERE owner IS NULL AND hash = ?").bind(hash).first();
  if (snap) return json(playlistReply(snap, null));
  const id = await insertPlaylist(db, { ...row, owner: null }, snapshotIds(items, hash));
  if (!id) {   // the same snapshot was saved a moment ago
    const again = await db.prepare("SELECT * FROM playlists WHERE owner IS NULL AND hash = ?").bind(hash).first();
    if (again) return json(playlistReply(again, null));
    throw new Error("Couldn't save the playlist");
  }
  await keepVotes(db, id, items, "snap:" + id, body.auto);
  return json(playlistReply({ ...row, id, owner: null }, null));
}

// Counting a playlist's clips toward best parts never stops the playlist saving
async function keepVotes(db, ...args) {
  try {
    await voteClips(db, ...args);
  } catch (err) {
    if (!/no such (table|column)|has no column named/i.test(String(err && err.message))) return console.log("Couldn't count clips: " + err);
    try {
      await upgradeDB(db);
      await voteClips(db, ...args);
    } catch (err2) {
      console.log("Couldn't count clips: " + err2);
    }
  }
}

async function myPlaylists({ request, env }) {
  if (!env.DB) return notSetUp();
  const owner = await signedIn(request, env);
  if (!owner) return json({ error: "Sign in to see your playlists" }, 401);
  const rows = (await env.DB.prepare(`SELECT p.*, s.pinned AS pinned, s.crate AS crate, n.notes AS liner, o.at AS listed,
      (SELECT COUNT(*) FROM playlist_history h WHERE h.list = p.id AND h.kind = 'rename' AND h.at > ?) AS renames
    FROM playlists p LEFT JOIN shelf s ON s.id = p.id LEFT JOIN liner_notes n ON n.list = p.id LEFT JOIN on_profile o ON o.list = p.id
    WHERE p.owner = ? AND s.deleted IS NULL ORDER BY p.updated DESC LIMIT 300`).bind(dayAgo(), owner).all()).results;
  const playlists = rows.map(r => ({ ...playlistReply(r, owner, true), renamesLeft: Math.max(0, RENAMES_PER_DAY - r.renames) }));
  const crates = [...new Set(playlists.map(p => p.crate).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return json({ playlists, crates, maxPinned: MAX_PINNED, renamesPerDay: RENAMES_PER_DAY });
}

// Saves a playlist under the first free ID it's offered; returns the ID, or null when the
// same snapshot was saved a moment ago
async function insertPlaylist(db, row, ids, notes) {
  for await (const id of ids) {
    const writes = [db.prepare("INSERT INTO playlists (id, items, hash, owner, labels, why, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, row.items, row.hash, row.owner, row.labels, row.why || "", row.created, row.updated)];
    if (row.owner) {
      const s = JSON.parse(row.labels);
      writes.push(historyRow(db, id, row.created, "born", { labels: labelCodes(s), typed: s._typed || [] }));
      if (notes) writes.push(notesWrite(db, id, notes));
    }
    try {
      await db.batch(writes);   // all or nothing
      return id;
    } catch (err) {
      if (!isConflict(err)) throw err;
      if (row.owner === null) {
        const same = await db.prepare("SELECT id FROM playlists WHERE owner IS NULL AND hash = ?").bind(row.hash).first();
        if (same) return null;
      }
      // that ID belongs to another playlist: try the next one
    }
  }
  throw new Error("Couldn't find a free playlist ID");
}

// Snapshot IDs: the start of the playlist's fingerprint, one character longer each time it's
// taken, then the fingerprint of a variation. Starts that spell something rude are skipped.
async function* snapshotIds(items, hash) {
  let h = hash;
  for (let variation = 1; variation <= 20; variation++) {
    for (let len = 3; len <= 13; len++) {
      const id = withDigit(h.slice(0, len));
      if (!rude(id)) yield id;
    }
    h = await fingerprint(items + "\n" + variation);
  }
}

// Own playlists get random IDs: a few tries at each length before going one longer
function* randomIds() {
  for (let len = 3; len <= 13; len++) {
    for (let n = 0; n < (len < 13 ? 6 : 30); n++) {
      const id = withDigit(randomId(len));
      if (!rude(id)) yield id;
    }
  }
}

// An ID made only of letters gets its last letter turned into a digit (the same one each time)
function withDigit(id) {
  if (/[0-9]/.test(id)) return id;
  return id.slice(0, -1) + String(ID_ALPHABET.indexOf(id[id.length - 1]) % 10);
}

async function* withFirst(first, rest) {
  yield* first;
  yield* rest;
}

async function freshId(db, ids) {
  for await (const id of ids) {
    if (!(await db.prepare("SELECT 1 AS x FROM playlists WHERE id = ?").bind(id).first())) return id;
  }
  return null;
}

const rude = id => ID_BLOCK_RE.test(id);

// Labels as sent by the page -> { stored, why } or { error, kind }
function cleanLabels(given) {
  if (!given || typeof given !== "object") return { error: "Send the playlist's labels" };
  const stored = {};
  let why = "";
  for (const k of LABELS) {
    const g = given[k];
    if (!g || typeof g.code !== "string") continue;
    const code = k === "en" ? cleanEnglish(g.code) : k === "em" ? canon(g.code).replace(/\s+/g, "") : g.code.replace(/\s+/g, "");
    const p = problem(k, code);
    if (p) return { error: p, kind: k };
    if (k === "zh") {
      const chars = Array.isArray(g.chars) ? g.chars : [];
      stored.zh = { code, chars: [...code].map((ch, i) => ({ char: ch, meaning: text(chars[i] && chars[i].char === ch ? chars[i].meaning : "", 30) })) };
    } else {
      stored[k] = { code };
    }
    why = why || text(g.why, 90);
  }
  if (!Object.keys(stored).length) return { error: "Send at least one label" };
  // The labels the person wrote themselves, shown in quotes like a name tag on a weapon
  const typed = Array.isArray(given.typed) ? LABELS.filter(k => given.typed.includes(k) && stored[k]) : [];
  if (typed.length) stored._typed = typed;
  return { stored, why };
}

// Liner notes as sent: one per song, in order -> { notes } (null when all are empty) or { error, note }
function cleanNotes(value, items) {
  const count = items.split(",").length;
  if (!Array.isArray(value) || value.length !== count) return { error: "Send one note per song" };
  const notes = [];
  for (let i = 0; i < value.length; i++) {
    const v = typeof value[i] === "string" ? value[i] : "";
    // no control or direction-changing characters; spaces squeezed
    const note = v.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
    if ([...note].length > NOTE_MAX) return { error: `Note ${i + 1} is longer than ${NOTE_MAX} characters`, note: i };
    if (blockedWordIn(note)) return { error: `Note ${i + 1} uses a word Spotiky doesn't use`, note: i };
    notes.push(note);
  }
  return { notes: notes.some(Boolean) ? notes : null };
}

// Whether text uses a word, or a pair of words, from the English blocklist
function blockedWordIn(text) {
  const words = String(text).toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const pairs = words.slice(1).map((w, k) => words[k] + "-" + w);
  return [...words, ...pairs].some(w => EN_BLOCK.has(w));
}

const notesWrite = (db, id, notes) => notes
  ? db.prepare("INSERT INTO liner_notes (list, notes) VALUES (?, ?) ON CONFLICT (list) DO UPDATE SET notes = excluded.notes").bind(id, JSON.stringify(notes))
  : db.prepare("DELETE FROM liner_notes WHERE list = ?").bind(id);

// ---- Naming: a label or code the person typed themselves ---------------------------------
// POST /labels { fixed: {en: "night-drive", zh: "夜歌"}, items | id | track, match }
// Checks what they typed; with match, the AI writes the other kinds to mean the same, each with
// a couple of whole alternatives to reroll through.
async function labelsFor({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const track = body && typeof body.track === "string" && ID_RE.test(body.track) ? body.track : null;
  const kindsHere = track ? SCRIPTS : LABELS;   // songs have no English codes
  const fixed = {};
  for (const k of kindsHere) {
    const g = body && body.fixed && body.fixed[k];
    if (typeof g !== "string" || !g.trim()) continue;
    const code = k === "en" ? cleanEnglish(g) : k === "em" ? canon(g).replace(/\s+/g, "") : g.replace(/\s+/g, "");
    const p = problem(k, code);
    if (p) return json({ error: p, kind: k, code }, 400);
    fixed[k] = code;
  }
  if (!Object.keys(fixed).length) return json({ error: "Type a label first" }, 400);
  const words = await loadWords();
  const out = {};
  for (const [k, code] of Object.entries(fixed)) out[k] = describeTyped(k, code, words);
  if (!body.match) return json({ labels: out });

  // Matching the other kinds is an AI call
  if (!(await allow(db, "name:" + (await ipKey(request, env)), 60, HOUR))) {
    return json({ error: "A lot of naming from here just now. Try again in a while." }, 429);
  }
  if (!env.AI) return json({ error: "Code suggestions aren't set up on this Worker yet" }, 503);
  let items = track ? null : cleanItems(body && body.items);
  if (!track && !items && typeof body.id === "string" && PLAYLIST_ID_RE.test(body.id.toLowerCase())) {
    const row = await db.prepare("SELECT items FROM playlists WHERE id = ?").bind(body.id.toLowerCase()).first();
    if (row) items = row.items;
  }
  if (!track && !items) return json({ error: "Send the playlist's songs" }, 400);
  const songs = await songsFor(track || items, db);
  if (!songs.length) return json({ error: "Couldn't read these songs from Spotify. Try again in a moment." }, 502);
  const wanted = kindsHere.filter(k => !fixed[k]);
  const built = await askForMatches(env, songs, !track, fixed, out, wanted, words);
  for (const k of wanted) {
    if (!built[k] || !built[k].cands.length) continue;
    const [first, ...rest] = built[k].cands;
    out[k] = { ...withOptions(first, built[k], false), saved: false, matched: true,
      alternates: rest.slice(0, 3).map(c => ({ ...withOptions(c, built[k], false), saved: false, matched: true })) };
  }
  if (!wanted.some(k => out[k])) return json({ error: "Couldn't come up with matching labels. Try again." }, 502);
  const why = wanted.map(k => out[k] && out[k].why).find(Boolean) || "";
  return json({ labels: out, why });
}

// What a typed label looks like on a card: its characters named from our own lists
function describeTyped(k, code, words) {
  const chars = k === "zh" ? [...code].map(ch => ({ char: ch, meaning: "" }))
    : k === "eg" ? [...code].map(glyphChar)
    : k === "em" ? [...code].map(emojiChar)
    : code.split("-").map(wordChar);
  const d = { code, chars, saved: false, typed: true, why: "" };
  if (k === "zh") d.word = wordFor(code, words) || null;
  return d;
}

// Suggestions for the kinds the person didn't write, matched to the one they did
async function askForMatches(env, songs, isPlaylist, fixed, described, kinds, words) {
  const readers = { zh: ai => readChinese(ai, words), eg: readGlyphs, em: readEmoji, en: readEnglish };
  const prompt = buildMatchPrompt(songs, isPlaylist, fixed, kinds);
  const built = Object.fromEntries(kinds.map(s => [s, { cands: [], alts: [] }]));
  await askAI(env, prompt, 1500, ai => {
    fillFrom(built, kinds, readers, ai);
    // The person's own Chinese characters get their meanings from the same answer
    if (fixed.zh && described.zh && Array.isArray(ai.fixed_chars)) {
      for (const c of described.zh.chars) {
        const hit = ai.fixed_chars.find(f => f && f.char === c.char && typeof f.meaning === "string");
        if (hit && !c.meaning) c.meaning = text(hit.meaning, 30);
      }
    }
  }, () => kinds.some(s => !built[s].cands.length));
  return built;
}

const KIND_NAMES = { zh: "Chinese", eg: "hieroglyph", em: "emoji", en: "English" };

function buildMatchPrompt(songs, isPlaylist, fixed, kinds) {
  const what = isPlaylist ? "playlist" : "song";
  const subject = isPlaylist
    ? `a playlist of these songs:\n${songs.map((s, i) => `${i + 1}. ${songLabel(s)}`).join("\n")}`
    : `the song ${songLabel(songs[0])}`;
  const chosen = Object.entries(fixed).map(([k, code]) => `${KIND_NAMES[k]} "${code}"`).join(" and ");
  const parts = [];
  if (kinds.includes("zh")) parts.push(`Chinese: give 3 different codes. Each is 2 common Simplified Chinese characters that read naturally to a Chinese speaker, as a real word or a poetic pair. Avoid slang, rude, unlucky or political readings. Give each character a short English meaning.`);
  if (kinds.includes("eg")) parts.push(`Hieroglyphs: give 3 different codes. Each is 2 signs taken only from this list (sign, name: meaning):\n${GLYPHS.map(g => `${g.c} ${g.name}: ${g.meaning}`).join("\n")}`);
  if (kinds.includes("em")) parts.push(`Emoji: give 3 different codes. Each is 2 emoji, taken only from this list. Leave people and hands in their default color with no skin tone.\n${EMOJI.map(x => x.e).join("")}`);
  if (kinds.includes("en")) parts.push(`English: give 3 different labels. Each is one or two common English words in lowercase, joined by a hyphen when there are two (like "night-drive").`);
  const shapes = [];
  if (kinds.includes("zh")) shapes.push(`"zh":[{"code":"..","chars":[{"char":"..","meaning":".."},{"char":"..","meaning":".."}],"word":null,"why":".."}],\n"zh_alts":[[{"char":"..","meaning":".."}],[{"char":"..","meaning":".."}]]`);
  if (kinds.includes("eg")) shapes.push(`"eg":[{"code":"..","why":".."}],\n"eg_alts":[["..",".."],["..",".."]]`);
  if (kinds.includes("em")) shapes.push(`"em":[{"code":"..","why":".."}],\n"em_alts":[["..",".."],["..",".."]]`);
  if (kinds.includes("en")) shapes.push(`"en":[{"code":"..","why":".."}],\n"en_alts":[["..",".."],["..",".."]]`);
  if (fixed.zh) shapes.push(`"fixed_chars":[{"char":"..","meaning":".."},{"char":"..","meaning":".."}]`);
  return `The person sharing ${subject} named it themselves: their label is ${chosen}.

Make codes in the other kinds below that mean what their label means, fitted to the ${what}. Capture the same image or feeling, not a translation word by word, and never quote lyrics.

${parts.join("\n\n")}

For every kind, also give 4 alternatives for each position of your first code: characters, signs, emoji or words that would also fit in that spot.
Write each "why" as one short English line, under 12 words, linking their label to the ${what}.${fixed.zh ? `\nAlso give a short English meaning for each character of their Chinese label ${fixed.zh}, as "fixed_chars".` : ""}

Reply with JSON only, in exactly this shape:
{${shapes.join(",\n")}}`;
}

// ---- Your collection: renaming, the shelf, deleting ------------------------------------------

// POST /playlist/rename { id, labels, typed }: new labels for an owner's playlist, a few times a
// day. Its ID and links stay; an old label in a link still opens it.
async function renamePlaylist({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const { row, owner, reply } = await ownPlaylist(db, request, env, body && body.id);
  if (reply) return reply;
  if (row.deleted) return json({ error: "This playlist is deleted. Restore it first.", deleted: true }, 410);
  const labels = cleanLabels({ ...((body && body.labels) || {}), typed: body && body.typed });
  if (labels.error) return json(labels, 400);
  const before = typeof row.labels === "string" ? JSON.parse(row.labels) : row.labels;
  const left = await renamesLeft(db, row.id);
  const same = JSON.stringify(labelCodes(before)) === JSON.stringify(labelCodes(labels.stored))
    && JSON.stringify(before._typed || []) === JSON.stringify(labels.stored._typed || []);
  if (same) return json({ ...playlistReply(row, owner, true), renamesLeft: left, unchanged: true });
  if (left <= 0) {
    const first = await db.prepare("SELECT MIN(at) AS at FROM playlist_history WHERE list = ? AND kind = 'rename' AND at > ?").bind(row.id, dayAgo()).first();
    const nextAt = first && first.at ? new Date(Date.parse(first.at) + DAY).toISOString() : null;
    return json({ error: `You've renamed this playlist ${RENAMES_PER_DAY} times today. Try again tomorrow.`, renamesLeft: 0, nextAt }, 429);
  }
  // Chinese meanings the person didn't send stay from before, when the characters are the same
  if (labels.stored.zh && before.zh && labels.stored.zh.code === before.zh.code) {
    labels.stored.zh.chars = labels.stored.zh.chars.map((c, i) => c.meaning ? c : { ...c, meaning: (before.zh.chars && before.zh.chars[i] && before.zh.chars[i].meaning) || "" });
  }
  const at = new Date().toISOString();
  await db.batch([
    db.prepare("UPDATE playlists SET labels = ?, why = ?, updated = ? WHERE id = ? AND owner = ?")
      .bind(JSON.stringify(labels.stored), labels.why || row.why || "", at, row.id, owner),
    historyRow(db, row.id, at, "rename", { from: labelCodes(before), to: labelCodes(labels.stored), typed: labels.stored._typed || [] }),
  ]);
  const saved = await db.prepare(`${WITH_SHELF} WHERE p.id = ?`).bind(row.id).first();
  return json({ ...playlistReply(saved, owner, true), renamesLeft: left - 1 });
}

// POST /playlist/shelf { id, pinned?, crate?, listed? }: pin to the featured shelf, move into a
// crate, or show it on the owner's profile (listed: true) and take it off again
async function shelvePlaylist({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const { row, owner, reply } = await ownPlaylist(db, request, env, body && body.id);
  if (reply) return reply;
  if (row.deleted) return json({ error: "This playlist is deleted. Restore it first.", deleted: true }, 410);
  let pinned = row.pinned || null, crate = row.crate || null;
  if (body.pinned === true && !pinned) {
    const n = await db.prepare("SELECT COUNT(*) AS n FROM shelf WHERE owner = ? AND pinned IS NOT NULL AND deleted IS NULL").bind(owner).first();
    if (n && n.n >= MAX_PINNED) return json({ error: `Your featured shelf holds ${MAX_PINNED}. Unpin one first.`, full: true }, 409);
    pinned = new Date().toISOString();
  } else if (body.pinned === false) {
    pinned = null;
  }
  if (body.crate !== undefined) {
    crate = typeof body.crate === "string"
      ? body.crate.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim().slice(0, 24) || null
      : null;
  }
  const writes = [shelfWrite(db, row.id, owner, pinned, crate, null)];
  let listed = !!row.listed;
  if (typeof body.listed === "boolean" && body.listed !== listed) {
    listed = body.listed;
    writes.push(listed
      ? db.prepare("INSERT OR IGNORE INTO on_profile (list, owner, at) VALUES (?, ?, ?)").bind(row.id, owner, new Date().toISOString())
      : db.prepare("DELETE FROM on_profile WHERE list = ?").bind(row.id));
  }
  await db.batch(writes);
  return json({ id: row.id, pinned: !!pinned, crate, listed });
}

const shelfWrite = (db, id, owner, pinned, crate, deleted) =>
  db.prepare(`INSERT INTO shelf (id, owner, pinned, crate, deleted) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET pinned = excluded.pinned, crate = excluded.crate, deleted = excluded.deleted`)
    .bind(id, owner, pinned, crate, deleted);

// POST /playlist/delete { id }: it leaves the collection and its links stop working. The ID is
// never given to another playlist, so /playlist/restore can bring it back as it was.
async function deletePlaylist({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const { row, owner, reply } = await ownPlaylist(env.DB, request, env, body && body.id);
  if (reply) return reply;
  await shelfWrite(env.DB, row.id, owner, null, row.crate || null, row.deleted || new Date().toISOString()).run();
  return json({ id: row.id, deleted: true });
}

async function restorePlaylist({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const { row, owner, reply } = await ownPlaylist(env.DB, request, env, body && body.id);
  if (reply) return reply;
  await shelfWrite(env.DB, row.id, owner, null, row.crate || null, null).run();
  const saved = await env.DB.prepare(`${WITH_SHELF} WHERE p.id = ?`).bind(row.id).first();
  return json({ ...playlistReply(saved, owner, true), renamesLeft: await renamesLeft(env.DB, row.id) });
}

// GET /playlist/history?id=: when it was made, renamed and edited. Anyone can see a playlist's trail.
async function playlistHistory({ url, env }) {
  if (!env.DB) return notSetUp();
  const id = String(url.searchParams.get("id") || "").toLowerCase();
  if (!PLAYLIST_ID_RE.test(id)) return json({ error: "That isn't a playlist link" }, 400);
  const row = await env.DB.prepare(`${WITH_SHELF} WHERE p.id = ?`).bind(id).first();
  if (!row) return json({ error: "No playlist has this link" }, 404);
  if (row.deleted) return json({ error: "Its owner deleted this playlist", deleted: true }, 410);
  const rows = (await env.DB.prepare("SELECT at, kind, detail FROM playlist_history WHERE list = ? ORDER BY at DESC, rowid DESC LIMIT 50").bind(id).all()).results;
  return json({ id, created: row.created, history: rows.map(h => ({ at: h.at, kind: h.kind, ...parseDetail(h.detail) })) });
}

// GET /codes/mine: the song codes this person saved while signed in
async function myCodes({ request, env }) {
  if (!env.DB) return notSetUp();
  const owner = await signedIn(request, env);
  if (!owner) return json({ error: "Sign in to see your codes" }, 401);
  const rows = (await env.DB.prepare(`SELECT c.code, c.script, c.track, c.chars, c.word, c.why, n.at
    FROM namers n JOIN song_codes c ON c.code = n.code WHERE n.owner = ? ORDER BY n.at DESC LIMIT 500`).bind(owner).all()).results;
  return json({
    codes: rows.map(r => ({
      code: r.code, script: r.script, track: r.track, at: r.at, why: r.why || "", word: r.word || null,
      chars: r.script === "zh" ? parseChars(r.chars, r.code) : [...r.code].map(r.script === "eg" ? glyphChar : emojiChar),
    })),
  });
}

// GET /sets: the hieroglyph signs and emoji codes and labels can use, for the pickers
async function sets() {
  return json({
    glyphs: GLYPHS.map(g => ({ c: g.c, name: g.name, meaning: g.meaning })),
    emoji: EMOJI.map(x => ({ e: x.e, name: x.name, toneable: TONEABLE.has(x.e) })),
  }, 200, { "Cache-Control": "public, max-age=86400" });
}

function describeLabels(stored) {
  const out = {};
  for (const k of LABELS) {
    const s = stored && stored[k];
    if (!s || typeof s.code !== "string") continue;
    const chars = k === "zh" ? parseChars(JSON.stringify(s.chars || []), s.code)
      : k === "eg" ? [...s.code].map(glyphChar)
      : k === "em" ? [...s.code].map(emojiChar)
      : s.code.split("-").map(wordChar);
    out[k] = { code: s.code, chars, saved: true };
  }
  return out;
}

function playlistReply(row, owner, withItems) {
  const stored = typeof row.labels === "string" ? JSON.parse(row.labels) : row.labels;
  const mine = !!owner && row.owner === owner;
  const reply = {
    id: row.id,
    labels: describeLabels(stored),
    typed: (stored && stored._typed) || [],
    why: row.why || "",
    saved: true,
    mine,
    owned: !!row.owner,
    created: row.created,
    updated: row.updated,
  };
  if (withItems) {
    reply.items = row.items;
    const notes = row.liner ? parseList(row.liner) : null;
    if (notes && notes.length === row.items.split(",").length) reply.notes = notes;
  }
  if (mine) {
    reply.pinned = !!row.pinned;
    reply.crate = row.crate || null;
    reply.listed = !!row.listed;   // on the owner's profile
  }
  return reply;
}

// ---- Profiles: spotiky.com/@handle -------------------------------------------------------------
// A profile is a handle, a display name, a short bio, and the playlists its owner chooses to show,
// pinned ones first; it can also list the song codes they named. It's private until its owner
// makes it public: until then its link answers as if nothing were there, for everyone but them.
// Playlists left off a profile are unlisted, not secret: anyone with a playlist's link can open it.
// A handle its owner moves away from stays theirs for HANDLE_HOLD_DAYS, and its link finds the
// new one, so a shared link doesn't land on someone else.

const HANDLE_MIN = 3, HANDLE_MAX = 20, NAME_MAX = 30, BIO_MAX = 160;
const HANDLE_HOLD_DAYS = 30, HANDLE_CHANGES_PER_DAY = 3;
const PROFILE_LISTS = 100;      // playlists a profile shows
const LIST_CHANGES_MAX = 90;    // playlists one save can put on or take off (D1 allows 100 values per query)
const HANDLE_SHAPE = /^[a-z0-9._]{3,20}$/;
// Addresses the site uses or might, and names that would pass for Spotiky's (or Spotify's) own
const RESERVED_HANDLES = new Set(["about", "account", "accounts", "admin", "administrator", "api", "app", "apps", "audio",
  "auth", "beats", "blog", "code", "codes", "collection", "contact", "dev", "discord", "docs", "edit", "email", "explore",
  "faq", "feed", "help", "home", "info", "legal", "login", "logout", "mail", "me", "mod", "moderator", "new", "news",
  "null", "oembed", "official", "playlist", "playlists", "privacy", "profile", "profiles", "resume", "root", "search",
  "security", "settings", "share", "signin", "signout", "signup", "site", "staff", "status", "support", "system", "team",
  "terms", "track", "tracks", "undefined", "user", "users", "www", "you"]);
const BRANDS = ["spotiky", "spotify"];
// Words a handle can't hold anywhere, even run together with other letters (fuckyou, sh1tpost).
// Shorter words only count on their own (big_ass is out, classic is fine).
const HANDLE_BLOCK = ["fuck", "nigger", "nigga", "faggot", "whore", "bitch", "cunt", "pussy", "hitler"];
const ID_BLOCK_WORDS = new Set(ID_BLOCK);
const UNLEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g" };

const cleanHandle = v => String(v == null ? "" : v).trim().replace(/^@/, "").toLowerCase();

// Why a handle can't be used, or null
function handleProblem(handle) {
  if (handle.length < HANDLE_MIN || handle.length > HANDLE_MAX) return `A handle is ${HANDLE_MIN} to ${HANDLE_MAX} characters`;
  if (!/^[a-z0-9._]+$/.test(handle)) return "Use letters, numbers, dots and underscores";
  if (!/[a-z]/.test(handle)) return "A handle needs at least one letter";
  if (!/^[a-z0-9]/.test(handle)) return "Start with a letter or a number";
  if (/\.$|\.\./.test(handle)) return "A handle can't end with a dot or have two in a row";
  const flat = handle.replace(/[._]/g, "");
  if (RESERVED_HANDLES.has(handle) || RESERVED_HANDLES.has(flat) || BRANDS.some(b => flat.includes(b))) return "That handle is kept for Spotiky";
  if (rudeHandle(handle)) return "That handle uses a word Spotiky doesn't use";
  return null;
}

function rudeHandle(handle) {
  const unleet = s => s.replace(/[0-9]/g, d => UNLEET[d] || d);
  if (HANDLE_BLOCK.some(w => unleet(handle.replace(/[._]/g, "")).includes(w))) return true;
  const words = handle.split(/[._]+/).map(s => unleet(s.replace(/^[0-9]+|[0-9]+$/g, ""))).filter(Boolean);
  const pairs = words.slice(1).map((w, k) => words[k] + "-" + w);
  return [...words, ...pairs].some(w => EN_BLOCK.has(w) || ID_BLOCK_WORDS.has(w));
}

// A display name or bio as typed -> { value } or { error }
function profileText(v, max, what) {
  if (v == null) return { value: "" };
  if (typeof v !== "string") return { error: `Send your ${what} as text` };
  // no control or direction-changing characters; spaces squeezed
  const value = v.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim();
  if ([...value].length > max) return { error: `Keep your ${what} to ${max} characters` };
  if (blockedWordIn(value)) return { error: `Your ${what} uses a word Spotiky doesn't use` };
  return { value };
}

// Whether a handle can be this owner's: nobody else has it, and nobody else moved away from it lately
async function handleFree(db, handle, owner) {
  const has = await db.prepare("SELECT owner FROM profiles WHERE handle = ?").bind(handle).first();
  if (has) return !!owner && has.owner === owner;
  const held = await db.prepare("SELECT owner FROM old_handles WHERE handle = ? AND until > ?").bind(handle, Date.now()).first();
  return !held || (!!owner && held.owner === owner);
}

async function handleChangesLeft(db, owner) {
  const n = await db.prepare("SELECT COUNT(*) AS n FROM sends WHERE key = ? AND at > ?").bind("handle:" + owner, Date.now() - DAY).first();
  return Math.max(0, HANDLE_CHANGES_PER_DAY - ((n && n.n) || 0));
}

// The playlists on a profile, pinned ones first (in the order they were pinned), then the
// most recently changed. Deleted ones are left out.
const PROFILE_LISTS_SQL = `SELECT p.*, s.pinned AS pinned FROM on_profile o JOIN playlists p ON p.id = o.list
  LEFT JOIN shelf s ON s.id = p.id WHERE o.owner = ? AND p.owner = ? AND s.deleted IS NULL
  ORDER BY s.pinned IS NULL, s.pinned, p.updated DESC LIMIT ${PROFILE_LISTS}`;
const profileLists = (db, owner) => db.prepare(PROFILE_LISTS_SQL).bind(owner, owner).all().then(r => r.results);

// GET /profile?handle=name: a public profile. Its owner sees it while it's private too. A handle
// its owner moved away from answers { moved: "newhandle" } while it's kept for them.
async function getProfile({ url, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const handle = cleanHandle(url.searchParams.get("handle"));
  const none = () => json({ error: "No profile here. It may be private, or its link may have changed." }, 404);
  if (!HANDLE_SHAPE.test(handle)) return none();
  const viewer = await signedIn(request, env);
  const row = await db.prepare("SELECT * FROM profiles WHERE handle = ?").bind(handle).first();
  if (!row) {
    const moved = await db.prepare(`SELECT p.handle AS handle, p.public AS public, p.owner AS owner FROM old_handles o
      JOIN profiles p ON p.owner = o.owner WHERE o.handle = ? AND o.until > ?`).bind(handle, Date.now()).first();
    if (moved && (moved.public || moved.owner === viewer)) return json({ moved: moved.handle });
    return none();
  }
  const mine = !!viewer && viewer === row.owner;
  if (!row.public && !mine) return none();
  const [lists, codes, spotify, listening] = await Promise.all([
    profileLists(db, row.owner),
    row.show_codes
      ? db.prepare(`SELECT c.code, c.script, c.track, n.at FROM namers n JOIN song_codes c ON c.code = n.code
          WHERE n.owner = ? ORDER BY n.at DESC LIMIT 100`).bind(row.owner).all().then(r => r.results)
      : [],
    row.show_spotify ? db.prepare("SELECT name, url FROM spotify_links WHERE owner = ?").bind(row.owner).first() : null,
    row.show_listening ? nowListening(db, env, row.owner).catch(() => null) : null,
  ]);
  return json({
    handle: row.handle,
    name: row.name || "",
    bio: row.bio || "",
    public: !!row.public,
    showCodes: !!row.show_codes,
    since: row.created,
    mine,
    playlists: lists.map(r => ({ ...playlistReply(r, null, true), featured: !!r.pinned })),
    codes: codes.map(c => ({ code: c.code, script: c.script, track: c.track, at: c.at })),
    spotify: spotify ? { name: spotify.name, url: spotify.url } : null,   // "on Spotify as …", when they show it
    listening,                                                             // playing now or last played, when they show it
  }, 200, { "Cache-Control": "no-store" });
}

// Your profile as you set it, for /account
async function ownProfile(db, row) {
  const [lists, left] = await Promise.all([profileLists(db, row.owner), handleChangesLeft(db, row.owner)]);
  return {
    handle: row.handle, name: row.name || "", bio: row.bio || "", public: !!row.public, showCodes: !!row.show_codes,
    showSpotify: !!row.show_spotify, showListening: !!row.show_listening,
    created: row.created, updated: row.updated, listed: lists.length, handleChangesLeft: left,
  };
}

// Your linked Spotify account, as /account shows it (never its tokens)
async function ownSpotify(db, owner) {
  const link = await db.prepare("SELECT name, url, image, linked, relink, via FROM spotify_links WHERE owner = ?").bind(owner).first();
  return link ? { name: link.name, url: link.url, image: link.image || null, linked: link.linked, relink: !!link.relink, via: link.via || "signin" } : null;
}

const PROFILE_RULES = { handleMin: HANDLE_MIN, handleMax: HANDLE_MAX, nameMax: NAME_MAX, bioMax: BIO_MAX, holdDays: HANDLE_HOLD_DAYS, changesPerDay: HANDLE_CHANGES_PER_DAY };

// GET /profile/mine
async function myProfile({ request, env }) {
  if (!env.DB) return notSetUp();
  const owner = await signedIn(request, env);
  if (!owner) return json({ error: "Sign in to see your profile" }, 401);
  const [row, spotify] = await Promise.all([
    env.DB.prepare("SELECT * FROM profiles WHERE owner = ?").bind(owner).first(),
    ownSpotify(env.DB, owner),
  ]);
  // spotifyProof: anyone can link by naming a playlist; spotifyLinking: Spotify sign-in is set up too
  return json({ profile: row ? await ownProfile(env.DB, row) : null, spotify, spotifyProof: true, spotifyLinking: !!spotifyClient(env), rules: PROFILE_RULES });
}

// GET /profile/check?handle=name: whether it can be yours, checked as you type
async function checkHandle({ url, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const handle = cleanHandle(url.searchParams.get("handle"));
  const problem = handleProblem(handle);
  if (problem) return json({ handle, free: false, error: problem });
  if (!(await allow(db, "handle-check:" + (await ipKey(request, env)), 300, HOUR))) {
    return json({ error: "Too many checks from here. Try again in a while." }, 429);
  }
  return json({ handle, free: await handleFree(db, handle, await signedIn(request, env)) });
}

// POST /profile/save { handle, name, bio, public, showCodes, lists }: makes your profile or changes
// it. lists ({ playlistId: true | false }) puts your playlists on it or takes them off.
async function saveProfile({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const owner = await signedIn(request, env);
  if (!owner) return json({ error: "Sign in to make your profile" }, 401);
  body = body && typeof body === "object" ? body : {};
  const handle = cleanHandle(body.handle);
  const problem = handleProblem(handle);
  if (problem) return json({ error: problem, field: "handle" }, 400);
  const name = profileText(body.name, NAME_MAX, "name");
  if (name.error) return json({ ...name, field: "name" }, 400);
  const bio = profileText(body.bio, BIO_MAX, "bio");
  if (bio.error) return json({ ...bio, field: "bio" }, 400);
  const lists = await listChanges(db, owner, body.lists);
  if (lists.error) return json({ ...lists, field: "lists" }, 400);
  if (!(await allow(db, "profile:" + owner, 60, HOUR))) return json({ error: "Too many changes. Try again in a while." }, 429);

  const before = await db.prepare("SELECT * FROM profiles WHERE owner = ?").bind(owner).first();
  if (!(await handleFree(db, handle, owner))) return json({ error: "That handle is taken. Try another.", field: "handle", taken: true }, 409);
  const now = Date.now(), at = new Date(now).toISOString();
  const writes = [];
  if (before && before.handle !== handle) {
    if ((await handleChangesLeft(db, owner)) <= 0) {
      return json({ error: `You can change your handle ${HANDLE_CHANGES_PER_DAY} times a day. Try again tomorrow.`, field: "handle" }, 429);
    }
    // the old handle stays yours for a while, and its link finds your new one
    writes.push(db.prepare(`INSERT INTO old_handles (handle, owner, until) VALUES (?, ?, ?)
      ON CONFLICT (handle) DO UPDATE SET owner = excluded.owner, until = excluded.until`).bind(before.handle, owner, now + HANDLE_HOLD_DAYS * DAY));
    writes.push(db.prepare("INSERT INTO sends (key, at) VALUES (?, ?)").bind("handle:" + owner, now));
  }
  writes.push(db.prepare("DELETE FROM old_handles WHERE handle = ? AND owner = ?").bind(handle, owner));   // taking back one of your own
  const pub = body.public === true ? 1 : 0, codes = body.showCodes === true ? 1 : 0;
  const showSpotify = body.showSpotify === true ? 1 : 0, showListening = body.showListening === true ? 1 : 0;
  writes.push(before
    ? db.prepare("UPDATE profiles SET handle = ?, name = ?, bio = ?, public = ?, show_codes = ?, show_spotify = ?, show_listening = ?, updated = ? WHERE owner = ?")
        .bind(handle, name.value, bio.value, pub, codes, showSpotify, showListening, at, owner)
    : db.prepare(`INSERT INTO profiles (owner, handle, name, bio, public, show_codes, show_spotify, show_listening, created, updated)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(owner, handle, name.value, bio.value, pub, codes, showSpotify, showListening, at, at));
  if (!showListening) {   // listening isn't shown: forget what was kept for it
    writes.push(db.prepare("DELETE FROM listening WHERE owner = ?").bind(owner));
    writes.push(db.prepare("UPDATE spotify_links SET now = NULL, now_checked = 0 WHERE owner = ?").bind(owner));
  }
  writes.push(...lists.writes(at));
  try {
    await db.batch(writes);   // all or nothing
  } catch (err) {
    if (isConflict(err)) return json({ error: "That handle is taken. Try another.", field: "handle", taken: true }, 409);
    throw err;
  }
  const row = await db.prepare("SELECT * FROM profiles WHERE owner = ?").bind(owner).first();
  return json({ profile: await ownProfile(db, row) });
}

// { id: true | false } -> { writes(at) } putting those playlists (only the owner's own) on the
// profile or taking them off, or { error }
async function listChanges(db, owner, given) {
  if (given == null) return { writes: () => [] };
  if (typeof given !== "object" || Array.isArray(given)) return { error: "Send the playlists as { id: true or false }" };
  const entries = Object.entries(given).map(([id, on]) => [String(id).toLowerCase(), on === true])
    .filter(([id]) => PLAYLIST_ID_RE.test(id));
  if (entries.length > LIST_CHANGES_MAX) return { error: `Change up to ${LIST_CHANGES_MAX} playlists at a time` };
  const on = entries.filter(e => e[1]).map(e => e[0]), off = entries.filter(e => !e[1]).map(e => e[0]);
  const marks = n => Array(n).fill("?").join(",");
  return {
    writes: at => [
      ...(on.length ? [db.prepare(`INSERT OR IGNORE INTO on_profile (list, owner, at) SELECT id, owner, ? FROM playlists
          WHERE owner = ? AND id IN (${marks(on.length)})`).bind(at, owner, ...on)] : []),
      ...(off.length ? [db.prepare(`DELETE FROM on_profile WHERE owner = ? AND list IN (${marks(off.length)})`).bind(owner, ...off)] : []),
    ],
  };
}

// ---- Spotify: linking an account, and what's playing -------------------------------------------
// Linking uses Spotify's Authorization Code flow with PKCE, all on the Worker: the page asks for a
// trip to Spotify (POST /spotify/link), the person approves there, and Spotify sends them back to
// spotiky.com/spotify/callback, where the Worker swaps the code for tokens. Tokens never reach the
// page and are stored sealed (AES-GCM, with a key made from PEPPER). Spotiky reads the account's
// public name and link and, for "listening", what it's playing or played last. None of it shows on
// a profile until its owner switches it on. Spotify ends a sign-in after 6 months; the account
// then says to link again.
// Spotify's Development Mode lets 5 people link at most (the ones on the app's User Management
// list); anyone else gets "not-allowed" back. Spotiky's own player works for everyone: while a
// profile shows listening, the last song or clip its owner played here is kept (just that one).

const SPOTIFY_ACCOUNTS = "https://accounts.spotify.com";
const SPOTIFY_API = "https://api.spotify.com/v1";
const SPOTIFY_CALLBACK = "https://spotiky.com/spotify/callback";
const SPOTIFY_SCOPES = "user-read-currently-playing user-read-recently-played";
const NOW_FRESH_MS = 30 * 1000;   // a "now playing" answer is reused this long
const spotifyClient = env => {
  const id = typeof env.SPOTIFY_LINK_ID === "string" ? env.SPOTIFY_LINK_ID.trim() : "";
  return /^[0-9a-f]{32}$/i.test(id) ? id : null;
};
const base64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
// Names from Spotify, without control or direction-changing characters
const plainText = (v, max) => String(v || "").replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const bestImage = list => {
  const ok = (Array.isArray(list) ? list : []).filter(i => i && typeof i.url === "string" && /^https:\/\//.test(i.url))
    .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0));
  const pick = ok.find(i => (Number(i.width) || 0) <= 320) || ok[ok.length - 1];
  return pick ? pick.url : null;
};

let sealKey = null, sealFor = null;
async function sealingKey(env) {
  if (sealFor !== env.PEPPER) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.PEPPER), "HKDF", false, ["deriveKey"]);
    sealKey = await crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode("spotiky"), info: new TextEncoder().encode("spotify tokens") },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    sealFor = env.PEPPER;
  }
  return sealKey;
}
const toB64 = bytes => btoa(String.fromCharCode(...bytes));
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function seal(env, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await sealingKey(env), new TextEncoder().encode(JSON.stringify(value)));
  return toB64(iv) + "." + toB64(new Uint8Array(data));
}
async function unseal(env, sealed) {
  try {
    const [iv, data] = String(sealed).split(".");
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, await sealingKey(env), fromB64(data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch (err) {
    return null;
  }
}

// ---- Linking by proof: a playlist named with a code ----
// Spotify's sign-in serves 5 accounts at most for an app like Spotiky, so anyone can also link by
// proof. Spotiky gives a code; they name one of their public playlists with it and paste its link;
// the playlist's public page says who made it (its music:creator tag), and that account's public
// page gives its name and picture. That's what gets linked: no tokens, so what's playing on
// Spotify still needs sign-in. The playlist can be renamed or deleted afterwards.

const CLAIM_MINUTES = 60;

// POST /spotify/claim -> { code, minutes }: the code (the same one while it lasts)
async function claimSpotify({ request, env }) {
  if (!env.DB) return notSetUp();
  const owner = await signedIn(request, env);
  if (!owner) return json({ error: "Sign in to link Spotify" }, 401);
  const db = env.DB;
  const now = Date.now();
  const kept = await db.prepare("SELECT code, expires FROM spotify_claims WHERE owner = ?").bind(owner).first();
  if (kept && kept.expires > now + 10 * MINUTE) return json({ code: kept.code, minutes: Math.floor((kept.expires - now) / MINUTE) });
  if (!(await allow(db, "spotify-claim:" + owner, 20, HOUR))) return json({ error: "Too many codes. Try again in a while." }, 429);
  let code;
  do code = "spotiky-" + withDigit(randomId(6)); while (rude(code.slice(8)));
  await db.prepare(`INSERT INTO spotify_claims (owner, code, expires) VALUES (?, ?, ?)
    ON CONFLICT (owner) DO UPDATE SET code = excluded.code, expires = excluded.expires`).bind(owner, code, now + CLAIM_MINUTES * MINUTE).run();
  return json({ code, minutes: CLAIM_MINUTES });
}

// POST /spotify/claim/check { playlist }: links the account that made the playlist named with your code
async function checkClaim({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const owner = await signedIn(request, env);
  if (!owner) return json({ error: "Sign in to link Spotify" }, 401);
  const db = env.DB;
  const claim = await db.prepare("SELECT code, expires FROM spotify_claims WHERE owner = ?").bind(owner).first();
  if (!claim || claim.expires < Date.now()) return json({ error: "Your code ran out. Get a new one, then rename the playlist.", expired: true }, 410);
  const m = String((body && body.playlist) || "").match(/playlist[/:]([A-Za-z0-9]{22})(?![A-Za-z0-9])/);
  if (!m) return json({ error: "Paste the playlist's link, like open.spotify.com/playlist/…" }, 400);
  if (!(await allow(db, "spotify-check:" + owner, 30, HOUR))) return json({ error: "Too many checks. Try again in a while." }, 429);
  const page = await spotifyPage(`https://open.spotify.com/playlist/${m[1]}`);
  if (!page) return json({ error: "Couldn't open that playlist. Make sure it's public, then try again." }, 404);
  const meta = metaTags(page);
  // The code, as written or with a space or underscore after "spotiky", in any case
  const wanted = new RegExp("spotiky[\\s_-]*" + claim.code.slice(8) + "(?![0-9a-z])", "i");
  if (![meta["og:title"], meta["og:description"], meta.title].some(t => t && wanted.test(t))) {
    return json({ error: `That playlist isn't named ${claim.code} yet. If you just renamed it, Spotify can take a minute to show it: try again shortly.`, notYet: true }, 409);
  }
  const made = String(meta["music:creator"] || "").match(/^https:\/\/open\.spotify\.com\/user\/([^/?#\s"]{1,128})\/?$/);
  if (!made) return json({ error: "Couldn't tell who made that playlist. Try again in a moment." }, 502);
  let id = made[1];
  try { id = decodeURIComponent(id); } catch (err) { /* already plain */ }
  if (!id || id.length > 64) return json({ error: "Couldn't tell who made that playlist. Try again in a moment." }, 502);
  const url = `https://open.spotify.com/user/${encodeURIComponent(id)}`;
  const profile = await spotifyPage(url);
  const pm = profile ? metaTags(profile) : {};
  const name = plainText(pm["og:title"] || String(pm.title || "").replace(/\s+on Spotify$/i, ""), 60) || id;
  const image = /^https:\/\/i\.scdn\.co\/image\/[A-Za-z0-9]+$/.test(pm["og:image"] || "") ? pm["og:image"] : null;
  // The same account signed in before keeps its tokens; another account replaces the link
  await db.batch([
    db.prepare("DELETE FROM spotify_links WHERE spotify_id = ? AND owner != ?").bind(id, owner),   // one Spotiky account per Spotify account
    db.prepare(`INSERT INTO spotify_links (owner, spotify_id, name, url, image, tokens, linked, via) VALUES (?, ?, ?, ?, ?, '', ?, 'playlist')
      ON CONFLICT (owner) DO UPDATE SET name = excluded.name, url = excluded.url, image = excluded.image, linked = excluded.linked,
        tokens = CASE WHEN spotify_links.spotify_id = excluded.spotify_id THEN spotify_links.tokens ELSE '' END,
        via = CASE WHEN spotify_links.spotify_id = excluded.spotify_id THEN spotify_links.via ELSE 'playlist' END,
        now = CASE WHEN spotify_links.spotify_id = excluded.spotify_id THEN spotify_links.now ELSE NULL END,
        spotify_id = excluded.spotify_id, relink = 0`).bind(owner, id, name, url, image, new Date().toISOString()),
    db.prepare("DELETE FROM spotify_claims WHERE owner = ?").bind(owner),
  ]);
  return json({ spotify: await ownSpotify(db, owner) });
}

// A public open.spotify.com page, or null
async function spotifyPage(url) {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" } });
    return res.ok ? await res.text() : null;
  } catch (err) {
    return null;
  }
}

// A page's <meta property|name="…" content="…"> tags (lowercase keys) and its <title>, unescaped
function metaTags(html) {
  const out = {};
  const head = String(html).slice(0, 300000);
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const key = (tag.match(/\b(?:property|name)\s*=\s*(["'])(.*?)\1/i) || [])[2];
    const content = (tag.match(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i) || [])[2];
    if (key && content != null && !(key.toLowerCase() in out)) out[key.toLowerCase()] = entities(content);
  }
  const t = head.match(/<title[^>]*>([^<]*)<\/title>/i);
  if (t) out.title = entities(t[1]).trim();
  return out;
}

// POST /spotify/link { nonce } -> { url }: where to send the person to approve linking on Spotify.
// The page also puts the nonce in a short-lived spotiky_link cookie; the callback only links when
// it comes back in that same browser, so nobody can start a trip and get someone else to finish
// it (which would put that person's Spotify account on the starter's profile).
async function linkSpotify({ body, request, env }) {
  if (!env.DB || !env.PEPPER) return notSetUp();
  const client = spotifyClient(env);
  if (!client) return json({ error: "Linking Spotify isn't set up on this site yet" }, 503);
  const owner = await signedIn(request, env);
  if (!owner) return json({ error: "Sign in to link Spotify" }, 401);
  const db = env.DB;
  const nonce = body && typeof body.nonce === "string" && /^[A-Za-z0-9_-]{22,128}$/.test(body.nonce) ? body.nonce : null;
  if (!nonce) return json({ error: "Reload the page and try again" }, 400);
  if (!(await allow(db, "spotify-link:" + owner, 10, HOUR))) return json({ error: "Too many tries. Try again in a while." }, 429);
  const state = randomToken(), verifier = randomToken() + randomToken();   // 86 characters, as PKCE wants (43-128)
  const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const now = Date.now();
  await db.batch([
    db.prepare("DELETE FROM spotify_states WHERE expires < ? OR owner = ?").bind(now, owner),   // only the newest trip counts
    db.prepare("INSERT INTO spotify_states (state, owner, verifier, browser, expires) VALUES (?, ?, ?, ?, ?)")
      .bind(await keyed(env, "spotify-state:" + state), owner, verifier, await keyed(env, "spotify-browser:" + nonce), now + 10 * MINUTE),
  ]);
  const q = new URLSearchParams({ response_type: "code", client_id: client, scope: SPOTIFY_SCOPES, redirect_uri: SPOTIFY_CALLBACK,
    state, code_challenge_method: "S256", code_challenge: challenge });
  return json({ url: `${SPOTIFY_ACCOUNTS}/authorize?${q}` });
}

// spotiky.com/spotify/callback?code=…&state=…: Spotify sends the person back here. Swap the code
// for tokens, read the account's name, keep them, and go back to /account saying how it went.
async function spotifyCallback(request, env, url) {
  // Back to /account saying how it went; the trip's cookie is done with either way
  const back = how => new Response(null, { status: 302, headers: {
    Location: `${SITE}/account?spotify=${how}#profile`,
    "Set-Cookie": "spotiky_link=; Path=/spotify; Max-Age=0; Secure; HttpOnly; SameSite=Lax",
    "Cache-Control": "no-store",
  } });
  const client = spotifyClient(env);
  if (!env.DB || !env.PEPPER || !client) return back("off");
  const db = env.DB;
  const key = await keyed(env, "spotify-state:" + (url.searchParams.get("state") || ""));
  const trip = await db.prepare("SELECT owner, verifier, browser, expires FROM spotify_states WHERE state = ?").bind(key).first();
  if (trip) await db.prepare("DELETE FROM spotify_states WHERE state = ?").bind(key).run();   // each trip works once
  if (!trip || trip.expires < Date.now()) return back("expired");
  const cookie = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)spotiky_link=([A-Za-z0-9_-]{22,128})/);
  if (!cookie || !sameText(await keyed(env, "spotify-browser:" + cookie[1]), trip.browser)) return back("other-browser");
  const code = url.searchParams.get("code");
  if (url.searchParams.get("error") || !code) return back("cancelled");
  const res = await fetch(`${SPOTIFY_ACCOUNTS}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: SPOTIFY_CALLBACK, client_id: client, code_verifier: trip.verifier }),
  });
  const tok = await res.json().catch(() => ({}));
  if (!res.ok || !tok.access_token || !tok.refresh_token) return back("failed");
  const me = await fetch(`${SPOTIFY_API}/me`, { headers: { Authorization: "Bearer " + tok.access_token } });
  if (me.status === 403) return back("not-allowed");   // Development Mode: not on the app's User Management list
  const user = me.ok ? await me.json().catch(() => null) : null;
  if (!user || typeof user.id !== "string" || !user.id) return back("failed");
  const page = user.external_urls && typeof user.external_urls.spotify === "string" && /^https:\/\/open\.spotify\.com\//.test(user.external_urls.spotify)
    ? user.external_urls.spotify : `https://open.spotify.com/user/${encodeURIComponent(user.id)}`;
  const tokens = await seal(env, { access: tok.access_token, refresh: tok.refresh_token, accessExpires: Date.now() + (Number(tok.expires_in) || 3600) * 1000 });
  const writes = () => [
    db.prepare("DELETE FROM spotify_links WHERE spotify_id = ? AND owner != ?").bind(user.id, trip.owner),   // one Spotiky account per Spotify account
    db.prepare(`INSERT INTO spotify_links (owner, spotify_id, name, url, image, tokens, linked, via) VALUES (?, ?, ?, ?, ?, ?, ?, 'signin')
      ON CONFLICT (owner) DO UPDATE SET spotify_id = excluded.spotify_id, name = excluded.name, url = excluded.url, image = excluded.image,
        tokens = excluded.tokens, linked = excluded.linked, via = 'signin', relink = 0, now = NULL, now_checked = 0, refreshing = 0`)
      .bind(trip.owner, user.id, plainText(user.display_name || user.id, 60), page, bestImage(user.images), tokens, new Date().toISOString()),
  ];
  await db.batch(writes()).catch(async err => {   // a table from before the via column: add it, then write again
    if (!/no such (table|column)|has no column named/i.test(String(err && err.message))) throw err;
    await upgradeDB(db);
    await db.batch(writes());
  });
  return back("linked");
}

// POST /spotify/unlink: forgets the account, its tokens and what it was playing. (Spotify lists
// Spotiky among the person's apps until they remove it at spotify.com/account/apps.)
async function unlinkSpotify({ request, env }) {
  if (!env.DB) return notSetUp();
  const owner = await signedIn(request, env);
  if (!owner) return json({ error: "Sign in first" }, 401);
  await env.DB.prepare("DELETE FROM spotify_links WHERE owner = ?").bind(owner).run();
  return json({ unlinked: true });
}

// A live access token for a linked account, refreshed when it's run out (or when forced, after
// Spotify turned it down). Spotify retires a refresh token once it's used, so one refresh runs at
// a time; a sign-in Spotify ended (after 6 months) marks the account to be linked again.
async function spotifyToken(db, env, link, force) {
  const t = await unseal(env, link.tokens);
  if (!t || !t.refresh) return null;
  if (!force && t.access && t.accessExpires > Date.now() + MINUTE) return t.access;
  const now = Date.now();
  const lock = await db.prepare("UPDATE spotify_links SET refreshing = ? WHERE owner = ? AND refreshing < ?").bind(now, link.owner, now - 20000).run();
  if (!lock.meta || lock.meta.changes !== 1) return null;   // another view is refreshing it right now
  try {
    const res = await fetch(`${SPOTIFY_ACCOUNTS}/api/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: spotifyClient(env) }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.access_token) {
      if (d.error === "invalid_grant") {
        link.relink = 1;
        await db.prepare("UPDATE spotify_links SET relink = 1, now = NULL WHERE owner = ?").bind(link.owner).run();
      }
      return null;
    }
    const next = { access: d.access_token, refresh: d.refresh_token || t.refresh, accessExpires: Date.now() + (Number(d.expires_in) || 3600) * 1000 };
    link.tokens = await seal(env, next);
    await db.prepare("UPDATE spotify_links SET tokens = ? WHERE owner = ?").bind(link.tokens, link.owner).run();
    return next.access;
  } finally {
    await db.prepare("UPDATE spotify_links SET refreshing = 0 WHERE owner = ?").bind(link.owner).run();
  }
}

// A Spotify API call for a linked account -> Response, or null when there's no token to use
async function spotifyGet(db, env, link, path) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await spotifyToken(db, env, link, attempt > 0);
    if (!token) return null;
    const res = await fetch(SPOTIFY_API + path, { headers: { Authorization: "Bearer " + token } });
    if (res.status !== 401) return res;
  }
  return null;
}

const nowFrom = (t, rest) => ({
  source: "spotify",
  track: t.id,
  name: plainText(t.name, 200),
  artist: plainText((Array.isArray(t.artists) ? t.artists : []).map(a => a && a.name).filter(Boolean).join(", "), 200),
  image: bestImage(t.album && t.album.images),
  ...rest,
});
const parseNow = s => { try { return s ? JSON.parse(s) : null; } catch (err) { return null; } };

// What a linked account is playing now, or played last: { source, track, name, artist, image, now, progress?, at }
async function spotifyNow(db, env, link) {
  const t = Date.now();
  if (link.now_checked > t - NOW_FRESH_MS) {
    const kept = parseNow(link.now);
    if (kept && kept.now && kept.progress != null) kept.progress += Math.floor((t - link.now_checked) / 1000);
    return kept;
  }
  const cur = await spotifyGet(db, env, link, "/me/player/currently-playing");
  if (!cur || cur.status === 429 || cur.status >= 500) {
    // Spotify didn't answer this time: the last answer, but no longer "now" (and nothing once the sign-in has ended)
    const kept = link.relink ? null : parseNow(link.now);
    if (kept) kept.now = false;
    return kept;
  }
  let found = null;
  if (cur.status === 200) {
    const d = await cur.json().catch(() => null);
    const item = d && d.item;
    if (item && item.type === "track" && ID_RE.test(item.id || "")) {
      found = nowFrom(item, { now: !!d.is_playing, progress: Math.floor((Number(d.progress_ms) || 0) / 1000), at: t });
    }
  }
  if (!found && (cur.status === 200 || cur.status === 204)) {
    const rec = await spotifyGet(db, env, link, "/me/player/recently-played?limit=1");
    const d = rec && rec.status === 200 ? await rec.json().catch(() => null) : null;
    const item = d && Array.isArray(d.items) ? d.items[0] : null;
    if (item && item.track && ID_RE.test(item.track.id || "")) found = nowFrom(item.track, { now: false, at: Date.parse(item.played_at) || t });
  }
  await db.prepare("UPDATE spotify_links SET now = ?, now_checked = ? WHERE owner = ?").bind(found ? JSON.stringify(found) : null, t, link.owner).run();
  return found;
}

// Playing now, or played last, on Spotify (when linked) or on Spotiky: playing beats played, then newest
async function nowListening(db, env, owner) {
  const [link, here] = await Promise.all([
    spotifyClient(env) ? db.prepare("SELECT * FROM spotify_links WHERE owner = ? AND relink = 0 AND tokens != ''").bind(owner).first() : null,
    db.prepare("SELECT * FROM listening WHERE owner = ?").bind(owner).first(),
  ]);
  const spotify = link ? await spotifyNow(db, env, link).catch(() => null) : null;
  const local = here ? { source: "spotiky", track: here.track, start: here.start || 0, end: here.end == null ? null : here.end, now: Date.now() < here.until, at: here.at } : null;
  return [spotify, local].filter(Boolean).sort((a, b) => (Number(b.now) - Number(a.now)) || (b.at - a.at))[0] || null;
}

// POST /me/listened { track, start, end, length }: the song or clip just played on Spotiky. Kept,
// only the latest one, while the profile shows listening; otherwise nothing is kept at all.
async function listened({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const owner = await signedIn(request, env);
  if (!owner) return json({ error: "Sign in first" }, 401);
  const db = env.DB;
  const prof = await db.prepare("SELECT show_listening FROM profiles WHERE owner = ?").bind(owner).first();
  if (!prof || !prof.show_listening) return json({ kept: false });
  const track = body && typeof body.track === "string" && ID_RE.test(body.track) ? body.track : null;
  if (!track) return json({ error: "Send a song id" }, 400);
  const secs = v => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(36000, Math.floor(Number(v)))));
  const start = secs(body.start) || 0, length = secs(body.length);
  const end = secs(body.end) != null && secs(body.end) > start ? secs(body.end) : null;
  if (!(await allow(db, "listen:" + owner, 240, HOUR))) return json({ kept: false, error: "Too many plays at once" }, 429);
  const playFor = end != null ? end - start : length && length > start ? length - start : 240;
  const at = Date.now();
  await db.prepare(`INSERT INTO listening (owner, track, start, "end", at, until) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (owner) DO UPDATE SET track = excluded.track, start = excluded.start, "end" = excluded."end", at = excluded.at, until = excluded.until`)
    .bind(owner, track, start, end, at, at + playFor * 1000).run();
  return json({ kept: true });
}

// ---- Accounts: email + a 6-digit code ----------------------------------------------------------

async function startSignIn({ body, request, env }) {
  if (!env.DB || !env.PEPPER || !env.RESEND_API_KEY) return json({ error: "Sign-in isn't set up on this Worker yet" }, 503);
  const db = env.DB;
  const email = cleanEmail(body && body.email);
  if (!email) return json({ error: "Enter a valid email address" }, 400);
  const who = await keyed(env, "email:" + email);
  const ip = await ipKey(request, env);
  // 3 codes per email per 15 minutes, 10 per connection per hour, 90 a day in all (Resend's free plan sends 100)
  if (!(await allow(db, "code:" + who, 3, 15 * MINUTE)) || !(await allow(db, "code-ip:" + ip, 10, HOUR))) {
    return json({ error: "Too many codes asked for. Wait a few minutes and try again." }, 429);
  }
  if (!(await allow(db, "code-all", 90, DAY))) {
    return json({ error: "Sign-in emails are paused for today. Try again tomorrow." }, 429);
  }
  const code = sixDigits();
  await db.prepare(`INSERT INTO sign_in_codes (email, code, expires, tries) VALUES (?, ?, ?, 0)
                    ON CONFLICT (email) DO UPDATE SET code = excluded.code, expires = excluded.expires, tries = 0`)
    .bind(who, await keyed(env, `code:${who}:${code}`), Date.now() + CODE_MINUTES * MINUTE).run();
  if (!(await sendCode(env, email, code))) return json({ error: "Couldn't send the email. Try again in a moment." }, 502);
  return json({ sent: true, minutes: CODE_MINUTES });
}

async function verifySignIn({ body, env }) {
  if (!env.DB || !env.PEPPER) return json({ error: "Sign-in isn't set up on this Worker yet" }, 503);
  const db = env.DB;
  const email = cleanEmail(body && body.email);
  const code = String((body && body.code) || "").replace(/\D/g, "");
  if (!email || code.length !== 6) return json({ error: "Enter the 6-digit code from the email" }, 400);
  const who = await keyed(env, "email:" + email);
  const row = await db.prepare("SELECT code, expires, tries FROM sign_in_codes WHERE email = ?").bind(who).first();
  if (!row || row.expires < Date.now()) return json({ error: "That code has expired. Ask for a new one.", expired: true }, 400);
  if (row.tries >= CODE_TRIES) return json({ error: "Too many wrong tries. Ask for a new code.", expired: true }, 429);
  const hashed = await keyed(env, `code:${who}:${code}`);
  if (!sameText(row.code, hashed)) {
    await db.prepare("UPDATE sign_in_codes SET tries = tries + 1 WHERE email = ?").bind(who).run();
    return json({ error: "That code isn't right", triesLeft: Math.max(0, CODE_TRIES - row.tries - 1) }, 400);
  }
  // The code works once: whoever removes it first is the one signed in
  const used = await db.prepare("DELETE FROM sign_in_codes WHERE email = ? AND code = ?").bind(who, hashed).run();
  if (!used.meta || used.meta.changes !== 1) return json({ error: "That code was just used. Ask for a new one.", expired: true }, 400);
  // The account is made the first time someone signs in with this email
  await db.prepare("INSERT INTO owners (id, email, created) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING")
    .bind(randomId(16), who, new Date().toISOString()).run();
  const owner = await db.prepare("SELECT id FROM owners WHERE email = ?").bind(who).first();
  const token = randomToken();
  const expires = Date.now() + SESSION_DAYS * DAY;
  await db.prepare("INSERT INTO sessions (token, owner, expires) VALUES (?, ?, ?)").bind(await sha256hex(token), owner.id, expires).run();
  return json({ token, expires });
}

async function me({ request, env }) {
  if (!env.DB) return notSetUp();
  const owner = await signedIn(request, env);
  if (!owner) return json({ signedIn: false }, 401);
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM playlists WHERE owner = ?").bind(owner).first();
  return json({ signedIn: true, playlists: row ? row.n : 0 });
}

async function signOut({ request, env }) {
  if (!env.DB) return notSetUp();
  const token = bearer(request);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token = ?").bind(await sha256hex(token)).run();
  return json({ signedOut: true });
}

// The account behind this request's sign-in, or null
async function signedIn(request, env) {
  const token = bearer(request);
  if (!token || !env.DB) return null;
  const row = await env.DB.prepare("SELECT owner, expires FROM sessions WHERE token = ?").bind(await sha256hex(token)).first();
  return row && row.expires > Date.now() ? row.owner : null;
}

function bearer(request) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer\s+([A-Za-z0-9_-]{20,100})$/);
  return m ? m[1] : null;
}

async function sendCode(env, email, code) {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.EMAIL_FROM || FROM,
        to: [email],
        subject: `Your Spotiky code: ${code}`,
        text: `Your Spotiky sign-in code is ${code}\n\nIt works for ${CODE_MINUTES} minutes. If you didn't ask for it, you can ignore this email.`,
      }),
    });
    if (!res.ok) {
      // Resend's reason, for the Worker's logs (npx wrangler tail). Only the kind of error: its
      // message can include the email address, and emails are never kept.
      const why = await res.json().catch(() => ({}));
      console.log(`Resend didn't send a sign-in code: ${res.status} ${why.name || ""}`.trim());
    }
    return res.ok;
  } catch (err) {
    console.log("Couldn't reach Resend: " + (err && err.message));
    return false;
  }
}

function cleanEmail(value) {
  const e = String(value || "").trim().toLowerCase();
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

// Rate limits: allows `limit` events per `windowMs` for a key, counting this one
async function allow(db, key, limit, windowMs) {
  const now = Date.now();
  const row = await db.prepare("SELECT COUNT(*) AS n FROM sends WHERE key = ? AND at > ?").bind(key, now - windowMs).first();
  if (row && row.n >= limit) return false;
  await db.prepare("INSERT INTO sends (key, at) VALUES (?, ?)").bind(key, now).run();
  if (Math.random() < 0.02) await db.prepare("DELETE FROM sends WHERE at < ?").bind(now - 2 * DAY).run();
  return true;
}

// Where a request comes from, hashed so no IP address is ever stored
const ipKey = (request, env) => keyed(env, "ip:" + (request.headers.get("CF-Connecting-IP") || "unknown"));

// ---- Best parts: where a song is at its best --------------------------------------------------
// GET /hook?id=TRACK: the clip to play when nobody has picked one. In this order:
//   people  where people clip the song in their saved playlists (two or more people, starting
//           within a few seconds of each other)
//   lyrics  its chorus, from time-synced lyrics (LRCLIB): the lines that come back most, the
//           runs of lines that repeat together, and the lines with the song's title in them. A
//           sped-up, nightcore or slowed version uses the original's lyrics, stretched to fit.
//   guess   about a third of the way in, when there's nothing better to go on
// Only the times are kept. The lyrics are read and dropped, never stored or shown.

const LRCLIB = "https://lrclib.net";
const LRCLIB_AGENT = "Spotiky (https://spotiky.com)";
const HOOK_LEN = 22, HOOK_MIN = 12, HOOK_MAX = 30;   // seconds: a best part's usual, shortest and longest length
const HOOK_NEAR = 4;            // seconds: clips that start this close together are the same pick
const HOOKS_PER_HOUR = 300;     // songs one visitor can have looked up fresh in an hour
const HOOK_CACHE = { "Cache-Control": "public, max-age=600" };
const hookKeep = source => (source === "lyrics" ? 180 : 14) * DAY;   // then look again: lyrics get added

class LyricsBusy extends Error {
  constructor(wait) { super("LRCLIB is busy"); this.wait = Math.min(Math.max(Number(wait) || 30, 5), 600); }
}

async function getHook({ url, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const id = String(url.searchParams.get("id") || "");
  if (!ID_RE.test(id)) return json({ error: "That isn't a Spotify song" }, 400);
  const people = await peopleHook(db, id);
  if (people && people.people >= 2) return json(hookReply(id, people), 200, HOOK_CACHE);
  // one person's clip beats a guess, but not the chorus
  const pick = found => people && found.source === "guess" ? people : found;
  const kept = await db.prepare("SELECT * FROM hooks WHERE track = ?").bind(id).first();
  if (kept && Date.now() - kept.checked < hookKeep(kept.source)) return json(hookReply(id, pick(kept)), 200, HOOK_CACHE);
  if (!(await allow(db, "hook:" + (await ipKey(request, env)), HOOKS_PER_HOUR, HOUR)) && !(await allowRoom(db, "hook", url))) {
    if (kept) return json(hookReply(id, pick(kept)), 200, HOOK_CACHE);
    return json({ error: "Too many songs looked up from here. Try again in a while." }, 429);
  }
  const facts = await trackFacts(id);
  if (!facts) return json({ error: "Spotify doesn't know this song" }, 404);
  if (facts.episode) return json({ error: "Best parts are for songs. A podcast episode has chapters (GET /episode)", episode: true }, 404);
  let found;
  try {
    found = await lyricsHook(facts, env);
  } catch (err) {
    if (!(err instanceof LyricsBusy)) throw err;
    if (kept) return json(hookReply(id, pick(kept)), 200, HOOK_CACHE);
    return json({ error: "The lyrics service is busy. Try again in a minute.", busy: true, retry: err.wait }, 503, { "Retry-After": String(err.wait) });
  }
  const row = found ? { source: "lyrics", ...found } : { source: "guess", ...guessHook(facts.duration) };
  await db.prepare(`INSERT INTO hooks (track, start, "end", source, sure, checked) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (track) DO UPDATE SET start = excluded.start, "end" = excluded."end", source = excluded.source,
    sure = excluded.sure, checked = excluded.checked`).bind(id, row.start, row.end, row.source, row.sure, Date.now()).run();
  return json(hookReply(id, pick(row)), 200, HOOK_CACHE);
}

const hookReply = (id, h) => ({ id, start: h.start, end: h.end, from: h.source, sure: h.sure, people: h.people || 0 });

// Where people clip this song: the biggest group of clips starting within HOOK_NEAR seconds of
// each other, each person counted once. Deleted playlists and times the page filled in don't count.
async function peopleHook(db, id) {
  const { results } = await db.prepare(`SELECT v.start AS start, v."end" AS "end", v.who AS who FROM clip_votes v
    LEFT JOIN shelf s ON s.id = v.list WHERE v.track = ? AND v.auto = 0 AND s.deleted IS NULL LIMIT 500`).bind(id).all();
  return pickOf(results);
}
function pickOf(votes) {
  if (!votes || !votes.length) return null;
  const results = votes.slice().sort((a, b) => a.start - b.start);
  let best = null;
  for (const first of results) {
    const group = results.filter(v => v.start >= first.start && v.start <= first.start + HOOK_NEAR);
    const who = new Set(group.map(v => v.who)).size;
    if (!best || who > best.who) best = { group, who };
  }
  const middle = list => list[Math.floor((list.length - 1) / 2)];
  const start = middle(best.group.map(v => v.start));
  const ends = best.group.map(v => v.end).filter(e => e != null && e > start).sort((a, b) => a - b);
  const end = ends.length ? middle(ends) : start + HOOK_LEN;
  return { source: "people", start, end, sure: best.who >= 5 ? "high" : best.who >= 2 ? "medium" : "low", people: best.who };
}

// With nothing to go on: about a third of the way in, where a first chorus or drop usually is
function guessHook(duration) {
  const d = Number(duration) || 0;
  if (!d) return { start: 50, end: 50 + HOOK_LEN, sure: "low" };   // length unknown: where it would be in a 3-minute song
  if (d < 40) return { start: 0, end: Math.round(d), sure: "low" };
  const start = Math.min(Math.max(Math.round(d * 0.3), 15), Math.max(d - HOOK_LEN, 0));
  return { start, end: Math.min(start + HOOK_LEN, d), sure: "low" };
}

// What LRCLIB needs to find a song: its title, first artist and length in seconds
async function trackFacts(id) {
  const [title, html] = await Promise.all([oembedTitle(id), embedPage(id)]);
  if (episodeIn(html)) return { episode: true };
  const name = title || (html && titleIn(html));
  if (!name) return null;
  const artist = html ? firstArtist(html) : null;
  return { title: name, artist, duration: html ? durationIn(html) : null };
}

function firstArtist(html) {
  const list = html.match(/"artists":\s*\[\s*\{[^\]]*?"name":\s*"((?:[^"\\]|\\.)*)"/);
  if (list) return unjson(list[1]).trim() || null;
  const all = artistsIn(html);
  return all ? all.split(", ")[0] : null;
}

// The best part from the song's synced lyrics, or null when there are none (or they don't
// show a chorus). Throws LyricsBusy when LRCLIB asks to wait.
async function lyricsHook(facts, env) {
  const found = await syncedLyrics(facts, env);
  if (!found || !found.lrc) return null;
  const hook = findHook(found.lrc, found.scale === 1 ? facts.duration : found.length, facts.title);
  if (!hook) return null;
  if (found.scale === 1) return hook;
  const d = Number(facts.duration) || 0;   // a sped-up or slowed version: the original's times, stretched
  const start = Math.floor(hook.start * found.scale), end = Math.ceil(hook.end * found.scale);
  return { start, end: d ? Math.min(end, d) : end, sure: hook.sure === "high" ? "medium" : "low" };
}

const enc = encodeURIComponent;

// LRCLIB's record for this song: { lrc, scale, length }, { lrc: null } for an instrumental, or null
async function syncedLyrics({ title, artist, duration }, env) {
  if (!artist) return null;
  const d = Number(duration) || 0;
  const exact = await lrclib(`/api/get?track_name=${enc(title)}&artist_name=${enc(artist)}` + (d ? `&duration=${d}` : ""), env);
  if (exact && exact.instrumental) return { lrc: null };
  if (exact && exact.syncedLyrics) return { lrc: exact.syncedLyrics, scale: 1 };
  const plain = plainTitle(title);
  const list = await lrclib(`/api/search?track_name=${enc(plain)}&artist_name=${enc(artist)}`, env);
  const near = Array.isArray(list) && list.find(r => r && r.syncedLyrics && (!d || Math.abs(Number(r.duration) - d) <= 3));
  if (near) return { lrc: near.syncedLyrics, scale: 1 };
  const speed = speedVersion(title);
  if (!speed || !d) return null;
  // Nightcore uploads are often credited to the uploader, so look for the original by title alone
  const by = /nightcore|sped|speed|slowed/i.test(artist) ? "" : `&artist_name=${enc(artist)}`;
  const originals = await lrclib(`/api/search?track_name=${enc(speed.base)}${by}`, env);
  const fits = r => {
    const ratio = d / Number(r.duration);
    return speed.dir === "up" ? ratio >= 0.6 && ratio <= 0.97 : ratio >= 1.03 && ratio <= 1.6;
  };
  const original = Array.isArray(originals) && originals.find(r => r && r.syncedLyrics && Number(r.duration) > 0 && fits(r));
  return original ? { lrc: original.syncedLyrics, scale: d / Number(original.duration), length: Number(original.duration) } : null;
}

async function lrclib(path, env) {
  const headers = { "User-Agent": LRCLIB_AGENT };
  if (env && env.LRCLIB_APP_ID && env.LRCLIB_KEY) {
    headers["Lrclib-App-Id"] = env.LRCLIB_APP_ID;
    headers["Lrclib-Api-Key"] = env.LRCLIB_KEY;
  }
  let res;
  try {
    res = await fetch(LRCLIB + path, { headers });
  } catch (err) {
    throw new LyricsBusy(30);
  }
  if (res.status === 404) return null;
  if (res.status === 400) return null;   // a title LRCLIB won't take
  if (!res.ok) throw new LyricsBusy(res.headers.get("Retry-After"));
  return res.json().catch(() => null);
}

// A title without what versions add: "Song - Remastered 2011" and "Song (feat. X)" are "Song"
const plainTitle = title => String(title || "")
  .replace(/\s+-\s+(?:.*\b(?:remaster(?:ed)?|version|edit|mix|live|mono|stereo|from)\b.*)$/i, "")
  .replace(/\s*[([](?:feat\.?|ft\.?|featuring|with|from|prod\.?)\s[^)\]]*[)\]]/gi, "")
  .trim() || String(title || "");

// "Song (Sped Up)", "Song - Nightcore", "Nightcore - Song", "Song (slowed + reverb)": which way, and the song
function speedVersion(title) {
  const t = String(title || "");
  const dir = /\b(?:sped|speed)[\s-]*up\b|\bnightcore\b/i.test(t) ? "up" : /\bslowed\b/i.test(t) ? "down" : null;
  if (!dir) return null;
  const base = t
    .replace(/\s*[([【][^)\]】]*\b(?:sped|speed|nightcore|slowed|reverb)\b[^)\]】]*[)\]】]/gi, "")
    .replace(/\s+[-–—]\s+[^-–—]*\b(?:sped|speed|nightcore|slowed|reverb)\b.*$/i, "")
    .replace(/^\s*nightcore\s*[-–—:]\s*/i, "")
    .trim();
  return base && base !== t ? { base, dir } : null;
}

// LRC lines: [mm:ss.xx] text, a line can carry several times
function lrcLines(lrc) {
  const out = [];
  for (const raw of String(lrc || "").split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!tags.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, "").trim();
    for (const t of tags) out.push({ t: Number(t[1]) * 60 + Number(t[2].replace(":", ".")), text });
  }
  return out.sort((a, b) => a.t - b.t);
}

// A line as it's compared: same letters, no punctuation, ad-libs in brackets left out
const lyricKey = s => String(s).normalize("NFKC").toLowerCase().replace(/\([^)]*\)/g, " ")
  .replace(/[\p{P}\p{S}]/gu, " ").replace(/\s+/g, " ").trim();
const WIDE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

// The title as it would be sung: no "- Remastered", "(feat. …)" or bracketed extras
function titleKey(title) {
  const t = lyricKey(String(title || "").replace(/\s+-\s+.*$/, "").replace(/[([（【].*?[)\]）】]/g, " ").replace(/\b(?:feat|ft|with)\b.*$/i, ""));
  const n = t.replace(/\s/g, "").length;
  return n >= 3 || (n >= 2 && WIDE_SCRIPT.test(t)) ? t : null;
}

// A line's letter pairs as sorted numbers, and how much two lines share (Dice's coefficient)
function bigrams(s) {
  const x = " " + s + " ", out = new Float64Array(Math.max(x.length - 1, 0));
  for (let i = 0; i + 1 < x.length; i++) out[i] = x.charCodeAt(i) * 65536 + x.charCodeAt(i + 1);
  return out.sort();
}
function dice(a, b) {
  let i = 0, j = 0, shared = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { shared++; i++; j++; } else if (a[i] < b[j]) i++; else j++;
  }
  return a.length + b.length ? 2 * shared / (a.length + b.length) : 1;
}
// A line's letter pairs hashed into 128 bits: close lines have close sketches
function sketch(s) {
  const x = " " + s + " ", bits = new Uint32Array(4);
  for (let i = 0; i + 1 < x.length; i++) {
    const h = Math.imul(x.charCodeAt(i) * 31 + x.charCodeAt(i + 1), 2654435761) >>> 25;
    bits[h >> 5] |= 1 << (h & 31);
  }
  return bits;
}
const ones = v => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24); };
function sketchNear(a, b) {
  let both = 0, total = 0;
  for (let i = 0; i < 4; i++) { both += ones(a[i] & b[i]); total += ones(a[i]) + ones(b[i]); }
  return total ? 2 * both / total : 1;
}

// The chorus: each moment scores by how often its lines come back (choruses return with small
// changes, so nearly-the-same lines count as the same), whether they repeat as a run of three or
// more, and whether they sing the title. The first 8 seconds count fully and the next 12 by half,
// so the best part starts where the chorus does. The earliest strong peak wins, so a first chorus
// beats a longer last one. { start, end, sure } in whole seconds, or null.
function findHook(lrc, duration, title) {
  const all = lrcLines(lrc);
  if (!all.length) return null;
  const last = Number(duration) || all[all.length - 1].t + 6;
  const lines = [];
  for (let i = 0; i < all.length; i++) {
    const key = lyricKey(all[i].text);
    if (key) lines.push({ t: all[i].t, end: i + 1 < all.length ? all[i + 1].t : Math.min(last, all[i].t + 6), key });
  }
  const N = lines.length;
  if (N < 6) return null;
  // Lines that are the same, or nearly: a cheap 128-bit sketch first, the full comparison only
  // for lines whose sketches are close (this keeps a long song to a millisecond or two)
  const reps = [], group = [], exact = new Map();
  for (let i = 0; i < N; i++) {
    const k = lines[i].key;
    let g = exact.get(k);
    if (g === undefined) {
      const sk = sketch(k);
      let bg = null;
      g = -1;
      for (let r = 0; r < reps.length && g < 0; r++) {
        const rep = reps[r];
        if (Math.abs(rep.key.length - k.length) > 0.4 * Math.max(rep.key.length, k.length) || sketchNear(rep.sk, sk) < 0.65) continue;
        if (dice(rep.bg || (rep.bg = bigrams(rep.key)), bg || (bg = bigrams(k))) >= 0.8) g = r;
      }
      if (g < 0) { reps.push({ key: k, sk, bg, n: 0 }); g = reps.length - 1; }
      exact.set(k, g);
    }
    group.push(g);
    reps[g].n++;
  }
  const inRun = new Uint8Array(N);   // part of three or more lines that come back together
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      if (group[i] !== group[j] || (i > 0 && group[i - 1] === group[j - 1])) continue;
      let r = 0;
      while (j + r < N && i + r < j && group[i + r] === group[j + r]) r++;
      if (r >= 3) for (let k = 0; k < r; k++) inRun[i + k] = inRun[j + k] = 1;
    }
  }
  const tk = titleKey(title);
  const count = i => reps[group[i]].n;
  const sung = i => !!tk && lines[i].key.includes(tk);
  const weight = i => Math.min((count(i) - 1) ** 2, 9) + (inRun[i] ? 2 : 0) + (sung(i) ? 4 : 0);
  const score = i => {
    let s = sung(i) ? 3 : 0;
    for (let j = i; j < N && lines[j].t < lines[i].t + 20; j++) s += weight(j) * (lines[j].t < lines[i].t + 8 ? 1 : 0.5);
    return s;
  };
  const cand = [];
  for (let i = 0; i < N; i++) if (count(i) >= 2 || sung(i)) cand.push({ i, t: lines[i].t, s: score(i) });
  if (!cand.length) return null;
  const best = Math.max(...cand.map(c => c.s));
  if (best < 6) return null;   // nothing stands out: no chorus to go on
  const peaks = cand.filter(c => !cand.some(o => o !== c && Math.abs(o.t - c.t) <= 10 && (o.s > c.s || (o.s === c.s && o.t < c.t))));
  const sure = best >= 18 ? "high" : best >= 10 ? "medium" : "low";
  const good = peaks.filter(c => c.s >= (sure === "low" ? 0.5 : 0.7) * best);
  const pick = good.find(c => c.t >= 15) || good[0];
  const p = pick.i, start = Math.max(0, Math.floor(lines[p].t - 1));
  let end = null;
  for (let j = p; j < N; j++) {
    const e = lines[j].end;
    if (e - start > HOOK_MAX) break;
    if (e - start >= 15) end = e;
    if (e - start >= HOOK_LEN) break;
    if (j + 1 < N && lines[j + 1].t - e >= 4 && e - start >= HOOK_MIN) { end = e; break; }   // a break after the chorus
  }
  end = end == null ? Math.min(start + HOOK_LEN, Math.ceil(last)) : Math.ceil(end);
  return end > start ? { start, end, sure } : null;
}

// ---- Clips people pick: votes for where each song is best ----------------------------------------
// A saved playlist's clips (songs with a start or an end) count toward that song's best part.
// Times the page filled in by itself (auto: the items' positions) don't, and stay that way through
// later saves while their times are the same.
const CLIP_TOKEN_RE = /^([a-zA-Z0-9]{22})\$(\d+)(?:-(\d+))?$/;
const CODE_CLIP_RE = /^([\p{Script=Han}\p{Script=Egyptian_Hieroglyphs}\p{Emoji_Presentation}]{1,6})(\d+)(?:-(\d+))?$/u;

const VOTE_ROWS = 14;      // clips per INSERT: 7 values each, and D1 takes 100 values a statement
const VOTES_KEPT = 280;    // a playlist's clips kept one by one; a longer playlist keeps only the picks people made
async function voteClips(db, list, items, who, auto) {
  const skip = new Set(Array.isArray(auto) ? auto.filter(n => Number.isInteger(n) && n >= 0) : []);
  const clips = [], codes = new Set();
  items.split(",").forEach((token, i) => {
    const m = token.match(CLIP_TOKEN_RE), c = !m && token.match(CODE_CLIP_RE);
    if (m) clips.push({ track: m[1], start: Number(m[2]), end: m[3] != null ? Number(m[3]) : null, auto: skip.has(i) });
    else if (c) { clips.push({ code: c[1], start: Number(c[2]), end: c[3] != null ? Number(c[3]) : null, auto: skip.has(i) }); codes.add(c[1]); }
  });
  if (codes.size) {
    const all = [...codes], track = new Map();
    for (let i = 0; i < all.length; i += 90) {
      const part = all.slice(i, i + 90);
      const { results } = await db.prepare(`SELECT code, track FROM song_codes WHERE code IN (${part.map(() => "?").join(",")})`).bind(...part).all();
      for (const r of results) track.set(r.code, r.track);
    }
    for (const c of clips) if (c.code) c.track = track.get(c.code) || null;
  }
  // Times the page filled in stay "filled in" while they don't change, whoever saves the playlist next
  const key = v => `${v.track}$${v.start}-${v.end}`;
  const { results: before } = await db.prepare(`SELECT track, start, "end" AS "end", auto FROM clip_votes WHERE list = ?`).bind(list).all();
  const memo = await db.prepare("SELECT clips FROM list_auto WHERE list = ?").bind(list).first();
  const wasAuto = new Set([...before.filter(v => v.auto).map(key), ...(memo && memo.clips ? memo.clips.split(",") : [])]);
  const at = Date.now(), seen = new Set(), rows = [];
  for (const c of clips) {
    if (!c.track || seen.has(c.track) || (c.end != null && c.end <= c.start)) continue;
    seen.add(c.track);
    rows.push({ track: c.track, start: c.start, end: c.end, auto: c.auto || wasAuto.has(key(c)) });
  }
  const long = rows.length > VOTES_KEPT;
  const kept = long ? rows.filter(r => !r.auto).slice(0, VOTES_KEPT) : rows;
  const writes = [db.prepare("DELETE FROM clip_votes WHERE list = ?").bind(list)];
  for (let i = 0; i < kept.length; i += VOTE_ROWS) {
    const part = kept.slice(i, i + VOTE_ROWS);
    writes.push(db.prepare(`INSERT INTO clip_votes (list, track, start, "end", who, auto, at) VALUES ${part.map(() => "(?, ?, ?, ?, ?, ?, ?)").join(", ")}`)
      .bind(...part.flatMap(c => [list, c.track, c.start, c.end, who, c.auto ? 1 : 0, at])));
  }
  writes.push(long
    ? db.prepare("INSERT INTO list_auto (list, clips) VALUES (?, ?) ON CONFLICT (list) DO UPDATE SET clips = excluded.clips").bind(list, rows.filter(r => r.auto).map(key).join(","))
    : db.prepare("DELETE FROM list_auto WHERE list = ?").bind(list));
  await db.batch(writes);
}

// ---- Spotify playlists, albums and artists --------------------------------------------------------
// GET /spotify/list?id=ID&type=playlist|album|artist: a public playlist's or album's songs, or an
// artist's top ten, read from Spotify's embed page (the Web API no longer shows other people's
// playlists to apps like this one). The embed page lists a playlist's first 100 songs. When a
// playlist fills them, its page on open.spotify.com says how many it has in all: that's total, so
// the page can say what's missing.
const LIST_TYPES = new Set(["playlist", "album", "artist"]);
async function spotifyList({ url, request, env }) {
  const asked = url.searchParams.get("type"), type = LIST_TYPES.has(asked) || asked === "show" ? asked : "playlist";
  const id = String(url.searchParams.get("id") || "");
  if (!ID_RE.test(id)) return json({ error: `That isn't a Spotify ${type}` }, 400);
  if (env.DB && !(await allow(env.DB, "list:" + (await ipKey(request, env)), 120, HOUR))) {
    return json({ error: "Too many playlists opened from here. Try again in a while." }, 429);
  }
  if (type === "show") return showList(id, env);
  const entity = await embedEntity(type, id);
  if (!entity) return json({ error: noList(type) }, 404);
  const reply = spotifyListReply(type, id, entity, true);
  if (type === "playlist" && entity.trackList.length >= 100) {
    const total = await playlistTotal(id);
    if (total > reply.tracks.length) reply.total = total;
  }
  return json(reply, 200, { "Cache-Control": "public, max-age=600" });
}

// How many songs a playlist has, from the music:song_count tag in its page's head. Only the head
// is read (about 30 KB of a 500 KB page). Spotify sends that page with its tags to a plain browser
// name like UA; a full Chrome one gets a lighter page without them.
async function playlistTotal(id) {
  const m = await headOf(`https://open.spotify.com/playlist/${id}`, /<meta name="music:song_count" content="(\d{1,6})"/);
  return m ? Number(m[1]) : null;
}
// A tag in the head of one of Spotify's pages, as a match, or null. Reading stops at the tag.
async function headOf(url, tag) {
  let reader = null;
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (!res.ok || !res.body) return null;
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (text.length < 300000) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      const m = text.match(tag);
      if (m) return m;
      if (text.includes("</head>")) return null;
    }
    return null;
  } catch (err) {
    return null;
  } finally {
    if (reader) reader.cancel().catch(() => {});
  }
}

const noList = type => `Spotify doesn't show this ${type}` + (type === "playlist" ? ". Is it public?" : "");

// The playlist, album or artist on its embed page: Spotify's own data for the page, with its track list
async function embedEntity(type, id) {
  let res;
  try {
    res = await fetch(`https://open.spotify.com/embed/${type}/${id}`, { headers: { "User-Agent": UA } });
  } catch (err) {
    return null;
  }
  if (!res.ok) return null;
  const html = await res.text();
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const e = JSON.parse(m[1]).props.pageProps.state.data.entity;
    return e && Array.isArray(e.trackList) ? e : null;
  } catch (err) {
    return null;
  }
}

// Songs, and with episodes true a playlist's podcast episodes too (rooms and Party Mode take songs only)
function spotifyListReply(type, id, e, episodes = false) {
  const tracks = [];
  for (const t of e.trackList) {
    const m = String((t && t.uri) || "").match(/^spotify:(track|episode):([A-Za-z0-9]{22})$/);
    if (!m || (m[1] === "episode" && !episodes) || tracks.some(x => x.id === m[2])) continue;
    tracks.push({
      id: m[2],
      ...(m[1] === "episode" ? { kind: "episode" } : {}),
      title: String(t.title || "").slice(0, 200),
      artist: String(t.subtitle || "").slice(0, 200),
      duration: Math.round((Number(t.duration) || 0) / 1000) || null,
      explicit: typeof t.isExplicit === "boolean" ? t.isExplicit : null,
      ...(t.isPlayable === false ? { unplayable: true } : {}),
    });
    if (tracks.length >= 100) break;
  }
  return { type, id, name: String(e.name || e.title || "").slice(0, 200), by: type === "artist" ? "" : String(e.subtitle || "").slice(0, 200), image: listCover(e), tracks };   // an artist's subtitle is "Top tracks"
}

// The cover: the playlist's own art, else the first Spotify image the page data has
const SPOTIFY_IMAGE_RE = /^https:\/\/(?:[a-z0-9-]+\.)*(?:scdn\.co|spotifycdn\.com)\//;
function listCover(e) {
  const sources = e.coverArt && Array.isArray(e.coverArt.sources) ? e.coverArt.sources : [];
  const sized = sources.filter(s => s && SPOTIFY_IMAGE_RE.test(s.url)).sort((a, b) => (b.width || 0) - (a.width || 0));
  const fit = sized.find(s => (s.width || 0) <= 640) || sized[0];
  if (fit) return { url: fit.url, width: fit.width || null, height: fit.height || null };
  const any = JSON.stringify(e).match(/https:\/\/(?:i\.scdn\.co|image-cdn-[a-z]{2}\.spotifycdn\.com)\/image\/[a-f0-9]{20,64}/);
  return any ? { url: any[0], width: null, height: null } : null;
}

// ---- Genre charts ------------------------------------------------------------------------------
// Two kinds, each where it is strongest:
// - spotiky.com/charts/genre/<genre>/<country>: Apple's iTunes Store chart for one of about 50
//   genres in one country, updated daily. Apple publishes these lists for websites to show
//   (performance-partners.apple.com/tools). Kept 3 hours.
// - spotiky.com/charts/tag/<tag>: any genre or scene Apple doesn't chart (nightcore, VTuber,
//   phonk…): Last.fm's most-tagged songs for the tag. Needs LASTFM_KEY. Kept a week.
// Both give names and artists; matchSongs() finds them on Spotify. Spotify's own genre charts are
// only shown to people logged in at charts.spotify.com, so they can't be used.
const LASTFM = "https://ws.audioscrobbler.com/2.0/";
const LB_MATCH = "https://labs.api.listenbrainz.org/spotify-id-from-metadata/json";
const ITUNES_KEEP = 3 * HOUR;
const ITUNES_RETRY = 10 * 60 * 1000;   // sooner, when songs are left that Spotify search hasn't tried yet
const TAG_KEEP = 7 * DAY;
const TAG_SONGS = 50;                  // asked of Last.fm; the ones found on Spotify make the chart
const GENRE_BUILDS_PER_HOUR = 30;      // new charts one visitor can have built in an hour
const GENRE_CACHE = { "Cache-Control": "public, max-age=900" };

const GENRE_CHARTS = /*GENRE_CHARTS*/;   // charts/genres.json
// Apple's genres that have an iTunes chart: [address name, name, Apple's genre ID, group]
const ITUNES_GENRES = GENRE_CHARTS.genres.filter(g => g.itunes).map(g => [g.slug, g.name, g.itunes, g.group]);
const itunesGenre = slug => ITUNES_GENRES.find(g => g[0] === slug) || null;
const COUNTRY_RE = /^[a-z]{2}$/;

// A tag as Last.fm keeps it: lower case, single spaces. Letters in any script, numbers, & ' + . -
function genreTag(raw) {
  const t = String(raw || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  return /^[\p{L}\p{N}][\p{L}\p{N} &'+.\-]{0,39}$/u.test(t) ? t : null;
}

async function genreStatus({ env }) {
  const search = spotifySearchOn(env) ? (await spotifySearchState(env)) : "off";
  const played = env.DB ? await env.DB.prepare("SELECT 1 AS yes FROM play_days WHERE day >= ? AND ctx != 'trending' LIMIT 1").bind(dayOf(Date.now() - 35 * DAY)).first() : null;
  return json({ genres: GENRE_CHARTS.genres.map(({ slug, name, group }) => ({ slug, name, group })), tags: !!env.LASTFM_KEY, search, trending: !!played },
    200, { "Cache-Control": "public, max-age=300" });
}

// GET /genre?genre=k-pop&country=us: today's iTunes chart for the genre, as Spotify songs
async function genreChart({ url, request, env }) {
  if (!env.DB) return notSetUp();
  const genre = itunesGenre(String(url.searchParams.get("genre") || "").toLowerCase());
  const country = String(url.searchParams.get("country") || "").toLowerCase();
  if (!genre) return json({ error: "Spotiky has no chart for that genre" }, 400);
  if (!COUNTRY_RE.test(country)) return json({ error: "That isn't a country code" }, 400);
  return keptOrBuilt(env, request, `itunes:${genre[0]}:${country}`, row => {
    const age = Date.now() - row.built, extra = JSON.parse(row.extra || "{}");
    return age < (extra.pending ? ITUNES_RETRY : ITUNES_KEEP);
  }, () => buildItunes(genre, country, env), { ask: "apple", feed: itunesFeed(genre[2], country) });
}

// POST /genre { genre, country, songs: [{ title, artist }] }: the same chart from the songs the
// visitor's own browser read in Apple's feed. Apple turns away some of Cloudflare's addresses, so
// when it doesn't answer the Worker, GET /genre says ask: "apple" with the feed's address, the page
// reads the feed itself (Apple lets any page), and only the matching is done here. Nothing is kept
// as the chart for others: what a browser sends can't be trusted to be Apple's.
async function genreFromBrowser({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const slug = String((body && body.genre) || "").toLowerCase(), genre = slug === "all" ? ["all", "iTunes"] : itunesGenre(slug);   // all: the chart of every genre
  const country = String((body && body.country) || "").toLowerCase();
  if (!genre) return json({ error: "Spotiky has no chart for that genre" }, 400);
  if (!COUNTRY_RE.test(country)) return json({ error: "That isn't a country code" }, 400);
  const songs = sentSongs(body.songs, 100).map((song, i) => ({ rank: i + 1, title: song.title, artist: song.artist }));
  if (!songs.length) return json({ error: `Apple has no ${genre[1]} chart in this country today`, none: true }, 404);
  if (!(await allow(env.DB, "genre:" + (await ipKey(request, env)), GENRE_BUILDS_PER_HOUR, HOUR))) {
    return json({ error: "Too many charts made from here. Try again in a while." }, 429);
  }
  const { ids, pending } = await matchSongs(songs, env, country);
  const built = chartFrom(genre[1], songs, ids, { pending });
  return json({ from: "itunes", by: "browser", genre: genre[0], country, name: built.name, items: built.items, built: Date.now(),
    missing: built.extra.missing, total: built.extra.total });
}

// Songs as a browser sent them: titles and artists, cut to size
const sentSongs = (list, most) => (Array.isArray(list) ? list : []).slice(0, most).map(song => ({
  title: String((song && song.title) || "").trim().slice(0, 200),
  artist: String((song && song.artist) || "").trim().slice(0, 200),
  duration: song && Number.isFinite(song.duration) && song.duration > 0 && song.duration < 86400 ? Math.round(song.duration) : null,
})).filter(song => song.title && song.artist);

// GET /tag?tag=nightcore: the songs Last.fm listeners tag with it most, as Spotify songs
async function tagChart({ url, request, env }) {
  if (!env.DB) return notSetUp();
  const tag = genreTag(url.searchParams.get("tag"));
  if (!tag) return json({ error: "That isn't a genre Spotiky can look up" }, 400);
  const fresh = row => Date.now() - row.built < TAG_KEEP;
  if (!env.LASTFM_KEY) {
    const kept = await env.DB.prepare("SELECT * FROM genre_charts WHERE key = ?").bind("tag:" + tag).first();
    return kept ? json(chartReply(kept), 200, GENRE_CACHE) : json({ error: "Charts for any genre aren't switched on yet", off: true }, 503);
  }
  return keptOrBuilt(env, request, "tag:" + tag, fresh, () => buildTag(tag, env));
}

// A chart from the database while fresh; else built now, unless this visitor has built too many
// lately or the source is down, when the old one (if any) is better than nothing
async function keptOrBuilt(env, request, key, fresh, build, orElse = null) {
  const db = env.DB;
  const kept = await db.prepare("SELECT * FROM genre_charts WHERE key = ?").bind(key).first();
  if (kept && fresh(kept)) return json(chartReply(kept), 200, GENRE_CACHE);
  if (!(await allow(db, "genre:" + (await ipKey(request, env)), GENRE_BUILDS_PER_HOUR, HOUR))) {
    return kept ? json(chartReply(kept), 200, GENRE_CACHE) : json({ error: "Too many charts made from here. Try again in a while." }, 429);
  }
  let built;
  try {
    built = await build();
  } catch (err) {
    console.log(`Couldn't build the chart ${key}: ${err}`);
    return kept ? json(chartReply(kept), 200, GENRE_CACHE) : json({ error: "Couldn't make this chart right now. Try again in a minute.", ...(orElse || {}) }, 503);
  }
  if (built.none) return json({ error: built.none, none: true }, 404);
  const row = { key, name: built.name, items: JSON.stringify(built.items), built: Date.now(), extra: JSON.stringify(built.extra || {}) };
  await db.prepare(`INSERT INTO genre_charts (key, name, items, built, extra) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (key) DO UPDATE SET name = excluded.name, items = excluded.items, built = excluded.built, extra = excluded.extra`)
    .bind(row.key, row.name, row.items, row.built, row.extra).run();
  return json(chartReply(row), 200, GENRE_CACHE);
}

function chartReply(row) {
  const [kind, a, b] = row.key.split(":");
  const extra = JSON.parse(row.extra || "{}");
  const base = { name: row.name, items: JSON.parse(row.items), built: row.built, missing: extra.missing || [], total: extra.total || 0 };
  return kind === "itunes" ? { from: "itunes", genre: a, country: b, ...base } : { from: "lastfm", tag: row.key.slice(4), ...base };
}

const itunesFeed = (id, country) => `https://itunes.apple.com/${country}/rss/topsongs/limit=100/genre=${id}/json`;
async function buildItunes([slug, name, id], country, env) {
  const res = await fetch(itunesFeed(id, country), { headers: { "User-Agent": LRCLIB_AGENT } });
  if (res.status === 400 || res.status === 404) return { none: "Apple has no iTunes Store in that country" };
  if (!res.ok) throw new Error(`iTunes said ${res.status}`);
  const feed = ((await res.json().catch(() => null)) || {}).feed;
  if (!feed) throw new Error("iTunes sent no chart");
  const raw = feed.entry;
  const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];   // one song comes as an object, not a list
  const label = (o, k) => String((o && o[k] && o[k].label) || "").trim().slice(0, 200);
  const songs = entries.map((e, i) => ({ rank: i + 1, title: label(e, "im:name"), artist: label(e, "im:artist") })).filter(s => s.title && s.artist);
  if (!songs.length) return { none: `Apple has no ${name} chart in this country today` };
  const { ids, pending } = await matchSongs(songs, env, country);
  return chartFrom(name, songs, ids, { pending });
}

async function buildTag(tag, env) {
  const res = await fetch(`${LASTFM}?method=tag.gettoptracks&tag=${enc(tag)}&limit=${TAG_SONGS}&api_key=${enc(env.LASTFM_KEY)}&format=json`,
    { headers: { "User-Agent": LRCLIB_AGENT } });
  const data = await res.json().catch(() => null);
  if (!data) throw new Error(`Last.fm said ${res.status}`);
  if (data.error) {
    if (data.error === 6) return { none: `Last.fm has no songs tagged “${tag}”` };
    throw new Error(`Last.fm error ${data.error}: ${data.message}`);
  }
  const raw = data.tracks && data.tracks.track;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];   // Last.fm sends one song as an object, not a list
  const songs = list.map((t, i) => ({
    rank: Number(t && t["@attr"] && t["@attr"].rank) || i + 1,
    title: String((t && t.name) || "").trim().slice(0, 200),
    artist: String((t && t.artist && t.artist.name) || "").trim().slice(0, 200),
  })).filter(t => t.title && t.artist);
  if (!songs.length) return { none: `Last.fm has no songs tagged “${tag}”` };
  const { ids } = await matchSongs(songs, env, null);
  const name = String((data.tracks && data.tracks["@attr"] && data.tracks["@attr"].tag) || tag).slice(0, 40);
  const built = chartFrom(name, songs, ids, {});
  if (!built.items.length) return { none: `Spotiky couldn't find Last.fm's “${tag}” songs on Spotify` };
  return built;
}

// Chart rows in rank order: the songs found on Spotify, and the names of the ones that weren't
function chartFrom(name, songs, ids, extra) {
  const items = [], missing = [], seen = new Set();
  songs.forEach((s, i) => {
    if (!ids[i]) return missing.push({ rank: s.rank, title: s.title, artist: s.artist });
    if (seen.has(ids[i])) return;
    seen.add(ids[i]);
    items.push({ rank: s.rank, id: ids[i], title: s.title, artist: s.artist });
  });
  return { name, items, extra: { ...extra, missing: missing.slice(0, 100), total: songs.length } };
}

// ---- Real charts ---------------------------------------------------------------------------------
// spotiky.com/charts/<country> and /charts/<country>/<chart>: the charts people already follow, side
// by side for a country (or "world"), each playable:
// - spotify, spotify-week: Spotify's own chart playlists (charts/spotify.json), read from their embed pages
// - apple: Apple Music's 100 most played songs, from the feed Apple publishes for websites
//   (rss.marketingtools.apple.com). Names only: matchSongs() finds them on Spotify
// - itunes: the iTunes Store's bestsellers, from its feed
// - Billboard, Official Charts, ARIA and so on: from the public playlist each owner keeps on its own
//   Spotify account (charts/official.json)
// - all: Spotify's daily chart, Apple Music's and the country's official one as one list
// A row in the table charts is a chart as last read, songs that aren't on Spotify included, with the
// order it had before ("base") so each song can say how far it moved. scheduled() reads them round the
// clock, as moves need yesterday's chart; charts people open are read more often.
const SPOTIFY_CHARTS = /*SPOTIFY_CHARTS*/;
const OFFICIAL_CHARTS = /*OFFICIAL_CHARTS*/;
const APPLE_FEED = place => `https://rss.marketingtools.apple.com/api/v2/${place}/music/most-played/100/songs.json`;
const ITUNES_ALL = (place, genre = null) => `https://itunes.apple.com/${place}/rss/topsongs/limit=100/${genre ? `genre=${genre}/` : ""}json`;
const CHART_PLACES = new Map([["world", "Worldwide"], ...SPOTIFY_CHARTS.countries.map(c => [c.code, c.name])]);
const CHART_SEARCHES = 28;                                   // Spotify searches one read may make
const CHART_FRESH = { day: 3 * HOUR, week: 6 * HOUR };       // read again, when someone opens it
const CHART_ROUND = { day: 20 * HOUR, week: 44 * HOUR };     // read again, whoever opens it (scheduled)
const CHART_ASKED = { day: 4 * HOUR, week: 8 * HOUR };       // the same, for a chart opened in the last 3 days
const CHART_GAP = { day: 20 * HOUR, week: 5 * DAY };         // a change sooner than this is the same edition, corrected
const CHART_AGAIN = 10 * 60 * 1000;                          // after a read that failed
const ALL_SONGS = 50;
const CHARTS_CACHE = { "Cache-Control": "public, max-age=300" };

function chartsOf(place) {
  const sp = place === "world" ? SPOTIFY_CHARTS.world : SPOTIFY_CHARTS.countries.find(c => c.code === place);
  if (!sp) return [];
  const page = id => `https://open.spotify.com/playlist/${id}`;
  const list = [
    { slug: "spotify", name: "Spotify Top 50", by: "Spotify", every: "day", list: sp.top50, size: 50, link: page(sp.top50) },
    ...(place === "world" ? [] : [{ slug: "apple", name: "Apple Music Top 100", by: "Apple Music", every: "day", size: 100, link: `https://music.apple.com/${place}/new/top-charts/songs` }]),
    ...OFFICIAL_CHARTS.charts.filter(c => c.place === place).map(c => ({ slug: c.slug, name: c.name, by: c.by, every: "week", list: c.id, size: c.size, link: c.link, official: true })),
    { slug: "spotify-week", name: "Spotify Top Songs", by: "Spotify", every: "week", list: sp.weekly, size: 50, link: page(sp.weekly) },
    ...(place === "world" || sp.itunes === false ? [] : [{ slug: "itunes", name: "iTunes Top 100", by: "iTunes", every: "day", size: 100, link: "https://www.apple.com/itunes/" }]),
  ].filter(c => c.list || !("list" in c));
  const own = list.find(c => c.official), of = list.filter(c => c.slug === "spotify" || c.slug === "apple" || c === own);
  return of.length > 1 ? [{ slug: "all", name: "Every chart in one", by: "Spotiky", every: "day", of: of.map(c => c.slug), from: of.map(({ slug, by }) => ({ slug, by })), size: ALL_SONGS }, ...list] : list;
}

// A chart's songs in order: { songs: [{ id or null, title, artist }], edition, pending }
async function readChart(place, def, env) {
  if (def.list) {
    const e = await embedEntity("playlist", def.list);
    if (!e) throw new Error("Spotify didn't show the playlist");
    const songs = spotifyListReply("playlist", def.list, e).tracks.map(t => ({ id: t.id, title: t.title, artist: t.artist }));
    // some owners write the week or date in the playlist's name
    const dated = def.official && String(e.name || "").match(/\b\d{1,2}\.\d{1,2}\.\d{4}\b|\b(?:week|vecka|woche)\s*\d{1,2}(?:\s*\/\s*\d{4})?/i);
    return { songs, edition: dated ? dated[0] : null, pending: false };
  }
  const itunes = def.slug !== "apple";
  const res = await fetch(itunes ? ITUNES_ALL(place, def.itunes) : APPLE_FEED(place), { headers: { "User-Agent": LRCLIB_AGENT } });
  if (!res.ok) throw new Error(`Apple said ${res.status}`);
  const feed = ((await res.json().catch(() => null)) || {}).feed || {};
  const cut = v => String(v || "").trim().slice(0, 200), label = (o, k) => cut(o && o[k] && o[k].label);
  const raw = itunes ? feed.entry : feed.results;
  const songs = (Array.isArray(raw) ? raw : raw ? [raw] : []).slice(0, 100)
    .map(e => (itunes ? { title: label(e, "im:name"), artist: label(e, "im:artist"), labels: [(((e && e.category) || {}).attributes || {})["im:id"], def.itunes] }
      : { title: cut(e && e.name), artist: cut(e && e.artistName), labels: (Array.isArray(e && e.genres) ? e.genres : []).map(g => g && g.genreId) })).filter(s => s.title && s.artist);
  if (!songs.length) return { songs, edition: null, pending: false };
  await keepLabels(env.DB, songs);
  const { ids, pending } = await matchSongs(songs, env, place, CHART_SEARCHES);
  const used = new Set();
  return { songs: songs.map((s, i) => { const id = ids[i] && !used.has(ids[i]) ? ids[i] : null; if (id) used.add(id); return { id, title: s.title, artist: s.artist }; }), edition: null, pending };
}

// Apple's genres for a song, by its name: what puts a song from any chart in a genre's. 34 is "Music".
const labelsOf = async (db, keys) => new Map(((await db.prepare("SELECT key, labels FROM song_labels WHERE key IN (SELECT value FROM json_each(?))")
  .bind(JSON.stringify([...new Set(keys.map(k => k.replace(/#\d+$/, "")))])).all()).results || []).map(r => [r.key, r.labels.split(",").map(Number)]));
async function keepLabels(db, songs) {
  const known = await labelsOf(db, songs.map(songKey)), fresh = new Map();
  for (const s of songs) {
    const k = songKey(s), had = fresh.get(k) || known.get(k) || [], now = [...new Set([...had, ...s.labels.map(Number).filter(n => n > 0 && n !== 34)])];
    if (now.length > had.length) fresh.set(k, now.slice(0, 12));
  }
  const writes = [...fresh].map(([k, l]) => db.prepare("INSERT INTO song_labels (key, labels) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET labels = excluded.labels").bind(k, l.join(",")));
  if (writes.length) await db.batch(writes);
}

// One name for a song whatever chart it's on; a second version of it on the same chart gets a number
function chartKeys(songs) {
  const n = new Map();
  return songs.map(s => { const k = songKey(s), c = (n.get(k) || 0) + 1; n.set(k, c); return c > 1 ? `${k}#${c}` : k; });
}

// Several charts as one. A song gets points from each chart it's on, more the higher it is: 1 / (10 + its
// place). So one at the top of two charts isn't sunk by a third that lacks it (an owner's playlist can miss
// a few of its chart's songs), as an average place would.
function combineCharts(charts) {
  const songs = [], byId = new Map(), byKey = new Map();
  for (const { slug, items } of charts) {
    const keys = chartKeys(items);
    items.forEach((s, i) => {
      let song = (s.id && byId.get(s.id)) || byKey.get(keys[i]);
      if (!song) songs.push(song = { id: s.id, title: s.title, artist: s.artist, on: {} });
      if (song.on[slug]) return;
      song.on[slug] = i + 1;
      if (!song.id) song.id = s.id;
      if (s.id) byId.set(s.id, song);
      byKey.set(keys[i], song);
    });
  }
  const points = s => Object.values(s.on).reduce((sum, place) => sum + 1 / (10 + place), 0);
  for (const s of songs) s.points = points(s);
  return songs.sort((a, b) => b.points - a.points)
    .slice(0, ALL_SONGS).map(({ id, title, artist, on }) => ({ id, title, artist, on }));
}

const chartRows = async (db, place, slugs) => new Map(((await db.prepare(`SELECT * FROM charts WHERE key IN (${slugs.map(() => "?").join(",")})`)
  .bind(...slugs.map(s => `${place}:${s}`)).all()).results || []).map(r => [r.key.split(":")[1], r]));

// Reads one chart and keeps it. The row as it is now, or as it was when the chart can't be read.
async function refreshChart(env, place, def, now = Date.now(), given = null) {
  const db = env.DB, key = def.key || `${place}:${def.slug}`;
  const old = await db.prepare("SELECT * FROM charts WHERE key = ?").bind(key).first();
  let read = null;
  try {
    if (given) read = { songs: given, edition: null, pending: false };
    else if (def.of) {
      const rows = await chartRows(db, place, def.of), had = def.of.filter(s => rows.has(s) && rows.get(s).items);
      if (had.length < 2) return old;
      read = { songs: combineCharts(had.map(slug => ({ slug, items: JSON.parse(rows.get(slug).items) }))), edition: null, pending: false };
    } else read = await readChart(place, def, env);
  } catch (err) {
    console.log(`Couldn't read the chart ${key}: ${err}`);
  }
  const was = old && old.items ? JSON.parse(old.items) : [];
  if (!read || read.songs.length < Math.min(def.all ? 1 : 10, was.length || 1)) {
    await db.prepare("INSERT INTO charts (key, tried) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET tried = excluded.tried").bind(key, now).run();
    return old;
  }
  const keys = chartKeys(read.songs), wasKeys = chartKeys(was), same = keys.join("\n") === wasKeys.join("\n");
  let { base = null, base_at = null, began = now, changed = now } = was.length ? old : {};
  if (was.length && !same) {
    changed = now;
    if (now - began >= CHART_GAP[def.every]) { base = JSON.stringify(wasKeys); base_at = old.checked; began = now; }
  }
  // every song it has had since Spotiky began reading it: [first seen, best place, last seen], in days
  const today = Math.floor(now / DAY), seen = new Map(Object.entries((old && old.seen && JSON.parse(old.seen)) || {}));
  keys.forEach((k, i) => { const s = seen.get(k) || [today, i + 1, today]; seen.set(k, [s[0], Math.min(s[1], i + 1), today]); });
  const kept = [...seen].sort((a, b) => b[1][2] - a[1][2]).slice(0, 400);
  // Spotify's own lists say which ID a name has: kept, so Apple's charts find the same songs without a search
  const names = def.list ? read.songs.map((s, i) => [keys[i], s.id]).filter(([k]) => !k.includes("#") && !(old && old.seen && seen.get(k)[0] < today)) : [];
  if (names.length) {
    await db.batch(names.map(([k, id]) => db.prepare(`INSERT INTO song_matches (key, id, via, checked) VALUES (?, ?, 'chart', ?)
      ON CONFLICT (key) DO UPDATE SET id = excluded.id, via = excluded.via, checked = excluded.checked WHERE song_matches.id IS NULL`).bind(k, id, now)));
  }
  const top = read.songs.find(s => s.id), topWas = was.find(s => s.id);
  let cover = old && old.cover && top && topWas && top.id === topWas.id ? old.cover : null;
  if (!cover && top) cover = ((await factsOf(db, top.id).catch(() => null)) || {}).image || null;
  const row = { key, items: JSON.stringify(read.songs), base, base_at, seen: JSON.stringify(Object.fromEntries(kept)), began, changed, checked: now, tried: now,
    asked: (old && old.asked) || null, pending: read.pending ? 1 : 0, edition: read.edition, cover };
  const cols = Object.keys(row);
  await db.prepare(`INSERT INTO charts (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})
    ON CONFLICT (key) DO UPDATE SET ${cols.filter(c => c !== "key" && c !== "asked").map(c => `${c} = excluded.${c}`).join(", ")}`).bind(...cols.map(c => row[c])).run();
  return row;
}
// Some of a country's charts, and then the one that puts them together
async function refreshCharts(env, place, defs) {
  const all = chartsOf(place).find(d => d.of);
  for (const def of defs) await refreshChart(env, place, def);
  if (all && defs.some(d => !d.key && all.of.includes(d.slug))) await refreshChart(env, place, all);
}

const chartLate = (row, def, now, keep) => !row || !row.items || now - row.checked > (row.pending ? Math.min(keep[def.every], ITUNES_RETRY) : keep[def.every]);
const chartRested = (row, now) => !row || row.checked === row.tried || now - row.tried > CHART_AGAIN;   // not right after a failed read

// The chart as pages get it. move: places up (a minus is down), "new", or "back" for a song it has had before
function chartOut(row) {
  const songs = JSON.parse(row.items), keys = chartKeys(songs), base = row.base ? new Map(JSON.parse(row.base).map((k, i) => [k, i + 1])) : null;
  const seen = JSON.parse(row.seen || "{}"), began = Math.floor(row.began / DAY);
  const move = (k, i) => (base.has(k) ? base.get(k) - (i + 1) : seen[k] && seen[k][0] < began ? "back" : "new");
  const items = songs.map((s, i) => ({ rank: i + 1, id: s.id, title: s.title, artist: s.artist, ...(s.on ? { on: s.on } : {}), ...(s.at ? { at: s.at } : {}), ...(base ? { move: move(keys[i], i) } : {}) }));
  return { top: items.slice(0, 3), items: items.filter(s => s.id), missing: items.filter(s => !s.id).map(({ rank, title, artist }) => ({ rank, title, artist })), total: songs.length };
}
const chartAbout = (def, row) => ({ slug: def.slug, name: def.name, by: def.by, every: def.every, size: def.size, link: def.link || null, official: !!def.official, picks: !!def.picks, of: def.from || null, in: def.in || null,
  ...(row && row.items ? { checked: row.checked, changed: row.changed, since: row.base ? row.base_at : null, edition: row.edition || null, cover: row.cover || null } : { loading: true }) });

// Notes that people open these charts, at most every few hours: the ones they do are read more often
const chartsAsked = (db, rows, now) => {
  const late = rows.filter(r => r && (!r.asked || now - r.asked > 6 * HOUR)).map(r => r.key);
  return late.length ? db.prepare(`UPDATE charts SET asked = ? WHERE key IN (${late.map(() => "?").join(",")})`).bind(now, ...late).run() : null;
};
const later = async (ctx, work) => { const p = Promise.resolve(work).catch(err => console.log(`charts: ${err}`)); if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p; };

// GET /charts?place=ca: a country's charts with the top of each. One that hasn't been read yet says
// loading and is read after the answer has gone; the page asks again.
async function getCharts({ url, request, env, ctx }) {
  if (!env.DB) return notSetUp();
  const place = String(url.searchParams.get("place") || "").toLowerCase(), defs = chartsOf(place), now = Date.now();
  if (!defs.length) return json({ error: "Spotiky has no charts for that place" }, 400);
  const rows = await chartRows(env.DB, place, defs.map(d => d.slug));
  const due = defs.filter(d => !d.of && chartLate(rows.get(d.slug), d, now, CHART_FRESH) && chartRested(rows.get(d.slug), now)).slice(0, 2);
  if (due.length && await allow(env.DB, "charts:" + (await ipKey(request, env)), 120, HOUR)) await later(ctx, refreshCharts(env, place, due));
  await later(ctx, chartsAsked(env.DB, [...rows.values()], now));
  const charts = defs.map(d => {
    const row = rows.get(d.slug), has = row && row.items;
    if (!has && row && !chartRested(row, now)) return { ...chartAbout(d, null), loading: false, down: true };   // just tried, and it couldn't be read
    return { ...chartAbout(d, row), ...(has ? { top: chartOut(row).top } : {}) };
  });
  return json({ place, name: CHART_PLACES.get(place), charts, genres: await genresOf(env.DB, defs, rows) }, 200, charts.some(c => c.loading) ? NO_STORE : CHARTS_CACHE);
}

// GET /chart?place=ca&chart=apple: the whole chart
async function getChart({ url, request, env, ctx }) {
  if (!env.DB) return notSetUp();
  if (url.searchParams.get("genre")) return getGenreChart({ url, request, env, ctx });
  const place = String(url.searchParams.get("place") || "").toLowerCase(), defs = chartsOf(place), def = defs.find(d => d.slug === url.searchParams.get("chart")), now = Date.now();
  if (!def) return json({ error: "Spotiky doesn't have that chart" }, 404);
  const rows = await chartRows(env.DB, place, defs.map(d => d.slug));
  let row = rows.get(def.slug);
  const parts = def.of ? defs.filter(d => def.of.includes(d.slug)) : [def];
  const has = row && row.items && now - row.checked < 3 * DAY;
  const due = parts.filter(d => (has ? chartLate(rows.get(d.slug), d, now, CHART_FRESH) : def.of ? !(rows.get(d.slug) || {}).items : true) && chartRested(rows.get(d.slug), now));
  if (due.length || !has) {
    const may = await allow(env.DB, "charts:" + (await ipKey(request, env)), 120, HOUR);
    if (may && has) await later(ctx, refreshCharts(env, place, due.slice(0, 2)));
    else if (may) {
      await refreshCharts(env, place, due);
      row = (await chartRows(env.DB, place, [def.slug])).get(def.slug) || row;
    }
  }
  if (!row || !row.items) {
    return json({ error: `${def.by === "Spotiky" ? "The charts aren't" : def.by + " isn't"} answering right now. Try again in a few minutes.`, ...(def.slug === "itunes" ? { ask: "apple", feed: ITUNES_ALL(place) } : {}) }, 503, NO_STORE);
  }
  await later(ctx, chartsAsked(env.DB, [row], now));
  return json({ place, placeName: CHART_PLACES.get(place), ...chartAbout(def, row), ...chartOut(row), charts: defs.map(({ slug, name }) => ({ slug, name })) }, 200, CHARTS_CACHE);
}

// ---- A genre's charts: spotiky.com/charts/genre/<genre>/<country>, and /<chart> for one of them
// For each genre in charts/genres.json, in one country:
// - itunes: the iTunes Store's chart of the genre
// - spotify, apple and the official chart: the genre's songs on the country's own charts, in their order
//   there. Apple says each song's genres (song_labels), which goes for the song wherever it is
// - all: those as one, the way a country's charts are. Kept as a row, so songs can move
// - playlists Spotify's editors, Shazam or Beatport keep for the genre. They're picks, not a ranking, so
//   they aren't part of "all", and only what's new in them is marked
const GENRES = new Map(GENRE_CHARTS.genres.map(g => [g.slug, g]));
const GENRES_KEPT = new Set(["hip-hop", "pop", "rnb", "country", "rock", "alternative", "dance", "latin", "k-pop", "metal", "afrobeats"]);
const GENRE_FEW = 5;                 // fewer songs than this isn't a chart
const GENRE_JOINS = 10;              // and one with fewer than this has no say in "all": its first would count as much as a full chart's
const PICKS_OLD = 60 * DAY;          // a playlist nobody has touched for this long isn't shown
function genreDefs(place, genre) {
  if (!genre || !CHART_PLACES.has(place)) return [];
  const g = `g/${genre.slug}/`, page = id => `https://open.spotify.com/playlist/${id}`, own = chartsOf(place);
  const store = own.some(c => c.slug === "itunes") && genre.itunes;
  return [
    { slug: "all", name: "Every chart in one", by: "Spotiky", every: "day", size: ALL_SONGS, all: true, key: `${place}:${g}all` },
    ...(store ? [{ slug: "itunes", name: "iTunes Top 100", by: "iTunes", every: "day", size: 100, itunes: genre.itunes, key: `${place}:${g}itunes`, link: "https://www.apple.com/itunes/" }] : []),
    ...(genre.apple.length ? own.filter((c, i) => c.slug === "spotify" || c.slug === "apple" || (c.official && own.findIndex(x => x.official) === i))
      .map(c => ({ slug: c.slug, name: `On ${c.by}`, by: c.by, every: c.every, link: c.link, slice: true, in: { name: c.name, size: c.size } })) : []),
    ...genre.lists.map(l => ({ slug: l.slug, name: l.name, by: l.by, every: "week", list: l.id, picks: true, key: `world:${g}${l.slug}`, link: page(l.id) })),
  ];
}
const inGenre = (labels, genre) => !!labels && labels.some(n => genre.apple.includes(n));
// The genre's songs on one of the country's charts, as a chart of its own: numbered among themselves, with
// their place on the whole chart ("at")
function genreSlice(row, genre, labels) {
  const has = k => inGenre(labels.get(k.replace(/#\d+$/, "")), genre), songs = JSON.parse(row.items), keys = chartKeys(songs);
  return { ...row, cover: null, items: JSON.stringify(songs.map(({ id, title, artist }, i) => ({ id, title, artist, at: i + 1 })).filter((s, i) => has(keys[i]))),
    base: row.base ? JSON.stringify(JSON.parse(row.base).filter(has)) : null };
}
const rowKeys = rows => rows.filter(r => r && r.items).flatMap(r => [...chartKeys(JSON.parse(r.items)), ...(r.base ? JSON.parse(r.base) : [])]);

// GET /chart?place=us&genre=hip-hop&chart=itunes: one chart of a genre, or without chart its main one
async function getGenreChart({ url, request, env, ctx }) {
  const db = env.DB, now = Date.now(), place = String(url.searchParams.get("place") || "").toLowerCase(), want = url.searchParams.get("chart") || "";
  const genre = GENRES.get(String(url.searchParams.get("genre")).toLowerCase()), defs = genreDefs(place, genre);
  if (!genre) return json({ error: "Spotiky has no charts for that genre", unknown: true }, 404);
  if (!defs.length || (want && !defs.some(d => d.slug === want))) return json({ error: "Spotiky doesn't have that chart" }, 404);
  const parents = chartsOf(place), keyOf = d => d.key || `${place}:${d.slug}`;
  const load = async () => new Map(((await db.prepare("SELECT * FROM charts WHERE key IN (SELECT value FROM json_each(?))").bind(JSON.stringify(defs.map(keyOf))).all()).results || []).map(r => [r.key, r]));
  let rows = await load();
  // read what's asked for when it has never been: one chart, as each can take a lot of looking up
  const real = d => (d.slice ? parents.find(p => p.slug === d.slug) : d), row = d => rows.get(keyOf(d)), has = d => !!(row(d) || {}).items;
  const needed = want && want !== "all" ? defs.filter(d => d.slug === want) : [...defs.filter(d => d.itunes), ...defs.filter(d => d.slice), ...defs.filter(d => d.picks)];
  const missing = needed.filter(d => !has(d) && chartRested(row(d), now)), old = needed.filter(d => has(d) && chartLate(row(d), d, now, CHART_FRESH) && chartRested(row(d), now));
  if ((missing.length || old.length) && await allow(db, "charts:" + (await ipKey(request, env)), 120, HOUR)) {
    for (const d of missing.slice(0, 3)) {   // the first that can be read
      await refreshCharts(env, place, [real(d)]);
      rows = await load();
      if (has(d)) break;
    }
    if (old.length || missing.length > 1) await later(ctx, refreshCharts(env, place, [real(old[0] || missing[1])]));
  }
  const labels = genre.apple.length ? await labelsOf(db, rowKeys(defs.filter(d => d.slice).map(row))) : new Map();
  const slices = new Map(defs.filter(d => d.slice && has(d)).map(d => [d.slug, genreSlice(row(d), genre, labels)]).filter(([, r]) => JSON.parse(r.items).length >= GENRE_FEW));
  const rowOf = d => (d.slice ? slices.get(d.slug) : row(d)), ranked = defs.filter(d => (d.itunes && has(d)) || (slices.has(d.slug) && JSON.parse(rowOf(d).items).length >= GENRE_JOINS));
  const all = defs.find(d => d.all), together = ranked.length > 1;
  if (together && (!want || want === "all")) {
    all.from = ranked.map(({ slug, by }) => ({ slug, by }));
    const was = rows.get(all.key), newest = Math.max(...ranked.map(d => rowOf(d).checked));
    if (!was || !was.items || newest > was.checked) rows.set(all.key, await refreshChart(env, place, all, now, combineCharts(ranked.map(d => ({ slug: d.slug, items: JSON.parse(rowOf(d).items) })))) || was);
  }
  const open = defs.filter(d => (d.all ? together : d.slice ? slices.has(d.slug) : d.itunes ? true : !has(d) || now - row(d).changed < PICKS_OLD));
  const def = want ? defs.find(d => d.slug === want) : open.find(d => (d.slice ? true : has(d)));
  const about = { place, placeName: CHART_PLACES.get(place), genre: { slug: genre.slug, name: genre.name, tag: env.LASTFM_KEY ? genre.tag : null }, charts: open.map(({ slug, name }) => ({ slug, name })) };
  const shown = def && rowOf(def);
  if (!shown || !shown.items) {
    const few = def && def.slice && has(def), store = defs.find(d => d.itunes);
    return json({ ...about, error: few ? `Fewer than ${GENRE_FEW} songs on the ${def.in.name} are ${genre.name} right now.` : `${def && !def.all ? `${def.by} isn't` : "The charts aren't"} answering right now. Try again in a few minutes.`,
      ...(store && (!def || def.itunes) ? { ask: "apple", feed: ITUNES_ALL(place, genre.itunes) } : {}) }, few ? 404 : 503, NO_STORE);
  }
  await later(ctx, chartsAsked(db, [shown, ...defs.filter(d => d.itunes).map(row)].filter(r => r && r.key), now));
  const out = chartOut(shown);
  if (def.picks) for (const s of out.items) if (typeof s.move === "number") delete s.move;   // an order somebody likes isn't a ranking
  return json({ ...about, ...chartAbout(def, shown), ...out }, 200, CHARTS_CACHE);
}

// The genres a country listens to most, for its charts page: how many of its chart's songs are each one's,
// and the first of them
async function genresOf(db, defs, rows) {
  const def = ["apple", "spotify"].map(s => defs.find(d => d.slug === s)).find(d => d && (rows.get(d.slug) || {}).items);
  if (!def) return [];
  const row = rows.get(def.slug), labels = await labelsOf(db, rowKeys([row]));
  const big = GENRE_CHARTS.genres.map(g => ({ g, songs: JSON.parse(genreSlice(row, g, labels).items) })).filter(x => x.songs.length >= 3).sort((a, b) => b.songs.length - a.songs.length);
  // Pop in Korea is K-Pop: a genre that's mostly a smaller one here makes way for it
  const shares = (a, b) => a.songs.filter(s => b.songs.some(x => x.at === s.at)).length;
  const found = big.filter((x, i) => !big.some((y, j) => j > i && shares(x, y) >= 0.6 * x.songs.length)).slice(0, 8);
  const ids = found.map(x => (x.songs.find(s => s.id) || {}).id).filter(Boolean);
  const covers = new Map(ids.length ? ((await db.prepare("SELECT id, image FROM songs WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all()).results || []).map(r => [r.id, r.image]) : []);
  return found.map(({ g, songs }) => { const top = songs.find(s => s.id) || songs[0]; return { slug: g.slug, name: g.name, count: songs.length, of: def.name, size: JSON.parse(row.items).length, top: { id: top.id, title: top.title, artist: top.artist }, cover: covers.get(top.id) || null }; });
}

// Every few minutes (wrangler.jsonc, "triggers"): the charts most overdue are read again
async function keepCharts(env, now = Date.now(), most = 2) {
  if (!env.DB) return [];
  const read = () => env.DB.prepare("SELECT key, checked, tried, asked, pending, items IS NOT NULL AS items FROM charts").all();
  const rows = new Map((((await read().catch(async () => { await upgradeDB(env.DB); return read(); })).results) || []).map(r => [r.key, r]));
  const big = ["world", "us", "gb", "ca", "au", "de", "jp", "br", "mx", "fr", "in", "kr"], late = [];
  for (const place of CHART_PLACES.keys()) {
    for (const def of chartsOf(place)) {
      const row = rows.get(`${place}:${def.slug}`);
      if (def.of || !chartRested(row, now)) continue;
      const asked = row && row.asked && now - row.asked < 3 * DAY, keep = Math.min((asked ? CHART_ASKED : CHART_ROUND)[def.every], row && row.pending ? HOUR : Infinity);   // pending: songs Spotify's search hasn't tried yet
      const lateness = row && row.items ? (now - row.checked) / keep : 3 + (big.includes(place) ? big.length - big.indexOf(place) : 0);
      if (lateness >= 1) late.push({ place, def, lateness });
    }
  }
  // and genres' own charts: the ones people opened this week, every genre's playlists now and then, and the
  // biggest genres' in a few big countries. New ones come after every country's charts.
  const wanted = new Map();
  for (const [key, row] of rows) if (key.includes(":g/") && row.asked && now - row.asked < 7 * DAY) wanted.set(key, 1);
  for (const g of GENRE_CHARTS.genres) {
    for (const l of g.lists) wanted.set(`world:g/${g.slug}/${l.slug}`, 1);
    if (g.itunes && GENRES_KEPT.has(g.slug)) for (const place of ["us", "gb", "ca"]) wanted.set(`${place}:g/${g.slug}/itunes`, 1);
  }
  for (const key of wanted.keys()) {
    const [place, slug] = key.split(":"), [, g, chart] = slug.split("/"), row = rows.get(key);
    const def = genreDefs(place, GENRES.get(g)).find(d => d.key === key && !d.all);
    if (!def || !chartRested(row, now)) continue;
    const lateness = row && row.items ? (now - row.checked) / Math.min(CHART_ROUND[def.every], row.pending ? HOUR : Infinity) : 1.5;
    if (lateness >= 1) late.push({ place, def, lateness });
  }
  const next = late.sort((a, b) => b.lateness - a.lateness).slice(0, most);
  for (const { place, def } of next) await refreshCharts(env, place, [def]);
  return next.map(n => n.def.key || `${n.place}:${n.def.slug}`);
}

// ---- Finding songs on Spotify by name ------------------------------------------------------------
// In order: matches saved earlier (table song_matches), ListenBrainz's open matcher (all at once;
// it knows most songs older than a few weeks), then Spotify's own search for what's left, when
// SPOTIFY_SEARCH_ID and SPOTIFY_SEARCH_SECRET are set. A Worker request makes at most 50 fetches, so search
// takes the top songs first and leaves the rest for the next build (that's "pending").
const MATCH_KEEP = 180 * DAY;
const MISS_RETRY = DAY;
const SEARCH_BUDGET = 40;
const SEARCH_AT_ONCE = 4;

const fold = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
// plainTitle (with the lyrics code): "Love is Blind (feat. Jung Kook)" → "Love is Blind"
// "HUNTR/X, EJAE & REI AMI" → "HUNTR/X"
const leadArtist = a => String(a || "").split(/\s*,\s*|\s+&\s+|\s+(?:feat\.?|ft\.?|featuring|x|×|with|and)\s+/i)[0].trim() || String(a || "").trim();
const songKey = s => `${fold(leadArtist(s.artist))}|${fold(plainTitle(s.title))}`;

async function matchSongs(songs, env, country, budget = SEARCH_BUDGET) {
  const db = env.DB;
  const keys = songs.map(songKey);
  const ids = new Array(songs.length).fill(null);
  const saved = new Map();
  const unique = [...new Set(keys)];
  for (let i = 0; i < unique.length; i += 90) {   // D1 takes 100 values a query
    const part = unique.slice(i, i + 90);
    const { results } = await db.prepare(`SELECT key, id, via, checked FROM song_matches WHERE key IN (${part.map(() => "?").join(",")})`).bind(...part).all();
    for (const r of results || []) saved.set(r.key, r);
  }
  const search = spotifySearchOn(env) && !searchPaused(env);
  const now = Date.now();
  const todo = [];
  keys.forEach((k, i) => {
    const r = saved.get(k);
    if (r && r.id && now - r.checked < MATCH_KEEP) ids[i] = r.id;
    else if (r && !r.id && now - r.checked < MISS_RETRY && (r.via === "spotify" || !search)) { /* missed lately: leave it */ }
    else todo.push(i);
  });
  const found = [];   // [key, id or null, via]
  if (todo.length) {
    const lb = await listenBrainzIds(todo.map(i => songs[i]));
    todo.forEach((i, j) => { if (lb[j]) { ids[i] = lb[j]; found.push([keys[i], lb[j], "listenbrainz"]); } });
  }
  let left = todo.filter(i => !ids[i]);
  let pending = false;
  if (left.length && search) {
    const done = new Set();
    try {
      const token = await spotifyAccess(env);
      let next = 0, spent = 0;
      const worker = async () => {
        while (next < left.length && spent < budget) {
          const i = left[next++];
          const r = await spotifySearch(token, songs[i], country, () => (spent < budget ? ++spent > 0 : false));
          done.add(i);
          if (r) ids[i] = r;
          found.push([keys[i], r, "spotify"]);
        }
      };
      await Promise.all(Array.from({ length: SEARCH_AT_ONCE }, worker));
      await noteSearch(db, "ok");
    } catch (err) {
      if (err instanceof SearchStop) await noteSearch(db, err.state);
      else throw err;
    }
    pending = left.some(i => !done.has(i));
    left = left.filter(i => !done.has(i));
  }
  for (const i of left) found.push([keys[i], null, "listenbrainz"]);
  const latest = new Map(found.map(f => [f[0], f]));   // one row a song
  const writes = [...latest.values()].map(([k, id, via]) => db.prepare(`INSERT INTO song_matches (key, id, via, checked) VALUES (?, ?, ?, ?)
    ON CONFLICT (key) DO UPDATE SET id = excluded.id, via = excluded.via, checked = excluded.checked`).bind(k, id, via, now));
  for (let i = 0; i < writes.length; i += 50) await db.batch(writes.slice(i, i + 50));
  // a song found later in the list counts for the same song elsewhere in it
  const byKey = new Map(keys.map((k, i) => [k, ids[i]]).filter(([, id]) => id));
  keys.forEach((k, i) => { if (!ids[i] && byKey.has(k)) ids[i] = byKey.get(k); });
  return { ids, pending };
}

// Spotify IDs for songs known by artist and title, from ListenBrainz in one request
async function listenBrainzIds(songs) {
  const rows = songs.map(s => ({ artist_name: s.artist, release_name: "x", track_name: s.title }));   // it wants an album, but finds songs without one
  const first = r => (r && Array.isArray(r.spotify_track_ids) && ID_RE.test(r.spotify_track_ids[0] || "")) ? r.spotify_track_ids[0] : null;
  const key = (a, t) => `${fold(a)}\u0000${fold(t)}`;
  try {
    const res = await fetch(LB_MATCH, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": LRCLIB_AGENT }, body: JSON.stringify(rows) });
    if (!res.ok) return rows.map(() => null);
    const out = await res.json();
    if (!Array.isArray(out)) return rows.map(() => null);
    const found = new Map(out.filter(r => r && first(r)).map(r => [key(r.artist_name, r.track_name), first(r)]));
    // matched by name; if the answer names songs differently but has one row per song, by place
    return rows.map((r, i) => found.get(key(r.artist_name, r.track_name)) || (out.length === rows.length ? first(out[i]) : null));
  } catch (err) {
    console.log(`ListenBrainz matching failed: ${err}`);
    return rows.map(() => null);
  }
}

// ---- Party Mode: whole playlists, read through Spotify's Web API --------------------------------------
// spotiky.com/party/<playlist ID> turns a long playlist into a short mix of its best parts. The mixing
// (shuffle, trim, order) happens in the browser, in party-core.js; the Worker reads the list. The page
// tries these by itself, in this order, and always says which one it got and how many songs:
//   1. Spotify's Web API: the whole list, 100 songs a request, with the search app's keys (client
//      credentials, so nobody signs in). Since Spotify's change of 8 December 2026 the API reads any
//      playlist its owner made public; Spotify's own playlists (its editorial ones, Discover Weekly)
//      still answer 404. Off with SPOTIFY_API_ENABLED=off, and off without the keys.
//   2. The playlist's embed page: its first 100 songs (GET /spotify/list).
//   3. Song links pasted from Spotify's player (select all, copy).
// A list's pages are kept for its snapshot (Spotify's version of the list), so 2,500 songs cost
// Spotify 25 requests once, and none again until someone changes the playlist.
const HEALTH_LIST = "3cEYpjA9oz9GiPac4AsH4n";   // "Spotify Web API Testing playlist" by JMPerez: public, 5 songs (seen 24 December 2026)
const API_PAGE = 100, API_MOST = 3000;          // songs a request, and the most read from one playlist
const LIST_KEEP = 10 * MINUTE, PAGE_KEEP = 30 * DAY, HEALTH_KEEP = 30 * MINUTE, HEALTH_RETRY = 2 * MINUTE;
const LISTS_PER_HOUR = 60, TRACKS_PER_HOUR = 400;
const API_OFF = {
  off: "Spotiky's use of Spotify's Web API is switched off (SPOTIFY_API_ENABLED)",
  keys: "Spotiky has no Spotify app keys set up (SPOTIFY_SEARCH_ID and SPOTIFY_SEARCH_SECRET)",
  down: "Spotify's Web API isn't reading playlists for Spotiky right now",
  refused: "Spotify's sign-in for apps turned Spotiky's app away",
  hidden: "Spotify's Web API shows this playlist without its songs",
  changed: "Spotify's Web API answered in a way Spotiky doesn't know",
};
const apiOff = env => (/^(?:off|false|0|no)$/i.test(String(env.SPOTIFY_API_ENABLED ?? "").trim()) ? "off" : searchApp(env) ? null : "keys");
const offReply = off => json({ off, why: API_OFF[off], error: API_OFF[off] }, 503, NO_STORE);
const busyReply = wait => json({ error: "Spotify asked Spotiky to slow down. Trying again…", busy: true, wait: wait || 5 }, 429, { ...NO_STORE, "Retry-After": String(wait || 5) });
const slowReply = () => json({ error: "Spotify isn't answering right now. Try again in a moment.", busy: true }, 502, NO_STORE);
const ITEM_FIELDS = "id,name,type,is_local,is_playable,duration_ms,explicit,popularity,artists(id,name),album(id,images)";

// One request to the Web API with the search app's token → { status, data, wait }. A token Spotify
// refuses is made again once; its sign-in saying no comes out as SearchStop.
async function apiGet(env, path) {
  for (let tries = 0; ; tries++) {
    const token = await spotifyAccess(env);
    const res = await fetch(SPOTIFY_API + path, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401 && !tries) { searchToken = null; continue; }
    const wait = Math.min(Number(res.headers.get("Retry-After")) || 0, 120) || null;
    return { status: res.status, data: res.ok ? await res.json().catch(() => null) : null, wait };
  }
}

// A song from the Web API → what a mix needs of it, or null for a podcast episode or a file on
// someone's computer
function apiSong(t) {
  if (!t || (t.type && t.type !== "track") || t.is_local || !ID_RE.test(String(t.id || ""))) return null;
  const artists = Array.isArray(t.artists) ? t.artists.filter(a => a && a.name) : [];
  const album = t.album && typeof t.album === "object" ? t.album : {};
  const covers = (Array.isArray(album.images) ? album.images : []).filter(i => i && SPOTIFY_IMAGE_RE.test(i.url || "")).sort((a, b) => (a.width || 0) - (b.width || 0));
  const cover = covers.find(i => (i.width || 0) >= 250) || covers[covers.length - 1];
  return {
    id: t.id,
    title: String(t.name || "").slice(0, 200) || "A song",
    artist: artists.map(a => a.name).join(", ").slice(0, 200) || null,
    artistId: ID_RE.test(String((artists[0] || {}).id || "")) ? artists[0].id : null,
    album: ID_RE.test(String(album.id || "")) ? album.id : null,
    image: cover ? cover.url : null,
    duration: Number.isFinite(t.duration_ms) ? Math.round(t.duration_ms / 1000) : null,
    explicit: typeof t.explicit === "boolean" ? t.explicit : null,
    popularity: Number.isFinite(t.popularity) ? t.popularity : null,
    ...(t.is_playable === false ? { unplayable: true } : {}),
  };
}
const listReply = row => ({
  id: row.id, name: row.name || "", by: row.by || "", image: row.image ? { url: row.image } : null, total: row.total, snapshot: row.snapshot,
  pages: Math.ceil(Math.min(row.total, API_MOST) / API_PAGE), most: API_MOST, via: "api",
});

// GET /spotify/playlist?id=ID → { id, name, by, image, total, snapshot, pages, most, via: "api" };
// 503 { off, why } when the API can't be used, 404 { missing: true } when it doesn't show this playlist
async function apiPlaylist({ url, request, env }) {
  const id = String(url.searchParams.get("id") || "");
  if (!ID_RE.test(id)) return json({ error: "That isn't a Spotify playlist" }, 400);
  const off = apiOff(env);
  if (off) return offReply(off);
  if (!env.DB) return notSetUp();
  const db = env.DB, now = Date.now();
  const kept = await db.prepare("SELECT * FROM lists WHERE id = ?").bind(id).first();
  if (kept && now - kept.at < LIST_KEEP) return json(listReply(kept), 200, NO_STORE);
  const health = await db.prepare("SELECT * FROM checks WHERE name = 'api'").first();
  if (health && !health.ok && health.until > now) return offReply("down");
  if (!(await allow(db, "lists:" + (await ipKey(request, env)), LISTS_PER_HOUR, HOUR))) {
    return json({ error: "Too many playlists opened from here. Try again in a while." }, 429);
  }
  let got;
  try {
    got = await apiGet(env, `/playlists/${id}?fields=${encodeURIComponent("name,snapshot_id,owner(display_name),images,items(total),tracks(total)")}`);
    if (got.status === 400) got = await apiGet(env, `/playlists/${id}`);   // a field Spotify no longer knows
  } catch (err) {
    if (err instanceof SearchStop) return offReply("refused");
    throw err;
  }
  if (got.status === 404 || got.status === 403) {   // not this list (private, deleted or Spotify's own), or no list at all?
    if (!(await apiHealthOf(env, db)).ok) return offReply("down");
    return json({ missing: true, error: "Spotify's Web API doesn't show this playlist" }, 404, NO_STORE);
  }
  if (got.status === 429) return busyReply(got.wait);
  const d = got.data;
  if (!d) return slowReply();
  const total = [d.items, d.tracks].map(x => x && x.total).find(Number.isInteger);
  if (total == null || typeof d.snapshot_id !== "string" || !d.snapshot_id) return offReply("changed");
  const images = (Array.isArray(d.images) ? d.images : []).filter(i => i && SPOTIFY_IMAGE_RE.test(i.url || "")).sort((a, b) => (b.width || 0) - (a.width || 0));
  const image = images.find(i => (i.width || 0) <= 640) || images[0];
  const row = { id, snapshot: d.snapshot_id.slice(0, 200), name: String(d.name || "").slice(0, 200), by: String((d.owner && d.owner.display_name) || "").slice(0, 200),
    image: image ? image.url : null, total, at: now };
  await db.batch([
    db.prepare(`INSERT INTO lists (id, snapshot, name, by, image, total, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET
      snapshot = excluded.snapshot, name = excluded.name, by = excluded.by, image = excluded.image, total = excluded.total, at = excluded.at`)
      .bind(row.id, row.snapshot, row.name, row.by, row.image, row.total, row.at),
    db.prepare("DELETE FROM list_pages WHERE (list = ? AND snapshot != ?) OR at < ?").bind(id, row.snapshot, now - PAGE_KEEP),
  ]);
  return json(listReply(row), 200, NO_STORE);
}

// A page of a playlist's songs. "items" is the Web API's name for them since February 2026; an
// answer of 404 tries the name before it once, and whichever works is used from then on.
let itemsPath = "items";
async function apiItems(env, id, offset, limit = API_PAGE) {
  const ask = (path, fields) => apiGet(env, `/playlists/${id}/${path}?offset=${offset}&limit=${limit}${fields ? "&fields=" + encodeURIComponent(fields) : ""}`);
  let got = await ask(itemsPath, `items(item(${ITEM_FIELDS}),track(${ITEM_FIELDS})),total`);
  if (got.status === 400) got = await ask(itemsPath, "");   // a field Spotify no longer knows
  if (got.status === 404) {
    const other = itemsPath === "items" ? "tracks" : "items", again = await ask(other, "");
    if (again.status === 200) { itemsPath = other; return again; }
  }
  return got;
}
const songsOfItems = (items, from) => {
  const out = [];
  items.forEach((x, i) => { const s = apiSong(x && (x.item || x.track)); if (s) out.push({ ...s, at: from + i }); });
  return out;
};

// GET /spotify/playlist/page?id=ID&snapshot=S&page=N → { page, tracks: [{ id, title, artist, artistId,
// album, image, duration, explicit, popularity, at }] }: songs N×100 to N×100+99, "at" their place in
// the playlist (from 0). Only for a playlist opened with GET /spotify/playlist, at its snapshot.
async function apiPlaylistPage({ url, env }) {
  const id = String(url.searchParams.get("id") || ""), snapshot = String(url.searchParams.get("snapshot") || ""), page = Number(url.searchParams.get("page"));
  if (!ID_RE.test(id) || !snapshot || snapshot.length > 200 || !Number.isInteger(page) || page < 0 || page >= API_MOST / API_PAGE) {
    return json({ error: "Ask for a page of a playlist: its ID, snapshot and page" }, 400);
  }
  const off = apiOff(env);
  if (off) return offReply(off);
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const have = await db.prepare("SELECT tracks FROM list_pages WHERE list = ? AND snapshot = ? AND page = ?").bind(id, snapshot, page).first();
  if (have) return json({ page, tracks: parseList(have.tracks) || [] }, 200, { "Cache-Control": "public, max-age=86400" });
  const list = await db.prepare("SELECT snapshot, total FROM lists WHERE id = ?").bind(id).first();
  if (!list || list.snapshot !== snapshot) return json({ error: "This playlist has changed since it was opened. Open it again.", changed: true }, 409, NO_STORE);
  if (page * API_PAGE >= Math.min(list.total, API_MOST)) return json({ error: "The playlist isn't that long" }, 404);
  let got;
  try {
    got = await apiItems(env, id, page * API_PAGE);
  } catch (err) {
    if (err instanceof SearchStop) return offReply("refused");
    throw err;
  }
  if (got.status === 429) return busyReply(got.wait);
  if (got.status === 401 || got.status === 403 || got.status === 404) return offReply("down");
  const items = got.data && Array.isArray(got.data.items) ? got.data.items : null;
  if (!items) return slowReply();
  if (!items.length && page === 0 && list.total > 0) return offReply("hidden");
  const tracks = songsOfItems(items, page * API_PAGE);
  await db.prepare("INSERT INTO list_pages (list, snapshot, page, tracks, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(id, snapshot, page, JSON.stringify(tracks), Date.now()).run();
  return json({ page, tracks }, 200, { "Cache-Control": "public, max-age=86400" });
}

// GET /spotify/tracks?ids=A,B → { songs: { ID: { id, title, artist, … } }, missing }: up to 50 songs,
// for a pasted list. Answers are kept a day in Cloudflare's cache, where there is one.
async function apiTracks({ url, request, env, ctx }) {
  const ids = [...new Set(String(url.searchParams.get("ids") || "").split(",").filter(Boolean))];
  if (!ids.length || ids.length > 50 || !ids.every(i => ID_RE.test(i))) return json({ error: "Send up to 50 song IDs" }, 400);
  const off = apiOff(env);
  if (off) return offReply(off);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = new Request("https://cache.spotiky.com/spotify/tracks?ids=" + ids.join(","));
  const hit = cache && (await cache.match(key).catch(() => null));
  if (hit) return hit;
  if (env.DB && !(await allow(env.DB, "tracks:" + (await ipKey(request, env)), TRACKS_PER_HOUR, HOUR))) {
    return json({ error: "Too many songs looked up from here. Try again in a while." }, 429);
  }
  let got;
  try {
    got = await apiGet(env, `/tracks?ids=${ids.join(",")}`);
  } catch (err) {
    if (err instanceof SearchStop) return offReply("refused");
    throw err;
  }
  if (got.status === 429) return busyReply(got.wait);
  if (got.status === 401 || got.status === 403 || got.status === 404) return offReply("down");
  const list = got.data && Array.isArray(got.data.tracks) ? got.data.tracks : null;
  if (!list) return slowReply();
  const songs = {};
  for (const t of list) { const s = apiSong(t); if (s) songs[s.id] = s; }
  const res = json({ songs, missing: ids.filter(i => !songs[i]) }, 200, { "Cache-Control": "public, max-age=86400" });
  if (cache) {
    const put = cache.put(key, res.clone()).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(put);
  }
  return res;
}

// Whether the Web API reads a public playlist right now: kept 30 minutes, 2 when Spotify only seemed busy
async function apiHealthOf(env, db) {
  const kept = await db.prepare("SELECT * FROM checks WHERE name = 'api'").first();
  if (kept && kept.until > Date.now()) return kept;
  let ok = false, why = null, again = HEALTH_KEEP;
  try {
    const got = await apiItems(env, HEALTH_LIST, 0, 5);
    ok = !!(got.data && Array.isArray(got.data.items) && songsOfItems(got.data.items, 0).length);
    if (!ok) {
      why = got.status === 200 ? "a public playlist came without its songs" : `a public playlist answered ${got.status}`;
      if (got.status === 429 || got.status >= 500) again = HEALTH_RETRY;
    }
  } catch (err) {
    if (err instanceof SearchStop) why = `Spotify's sign-in for apps: ${err.state}`;
    else { why = "Spotify didn't answer"; again = HEALTH_RETRY; }
  }
  const now = Date.now(), row = { name: "api", ok: ok ? 1 : 0, why, at: now, until: now + again };
  await db.prepare(`INSERT INTO checks (name, ok, why, at, until) VALUES (?, ?, ?, ?, ?) ON CONFLICT (name) DO UPDATE SET
    ok = excluded.ok, why = excluded.why, at = excluded.at, until = excluded.until`).bind(row.name, row.ok, row.why, row.at, row.until).run();
  return row;
}
// GET /spotify/health → { ok, why, checked, list }
async function apiHealth({ env }) {
  const off = apiOff(env);
  if (off) return json({ ok: false, off, why: API_OFF[off] }, 200, NO_STORE);
  if (!env.DB) return notSetUp();
  const h = await apiHealthOf(env, env.DB);
  return json({ ok: !!h.ok, why: h.why || null, checked: h.at, list: HEALTH_LIST }, 200, NO_STORE);
}

// GET /spotify/hits?artists=A,B → { hits: { artistID: [songID, …] }, missing, failed }: each artist's ten
// most played songs on Spotify, from the artist's embed page, kept a week. With no popularity in the
// Web API any more, a mix ranks a song by where it is among its artist's hits. Ten artists not yet
// known are read a request (missing has the rest; failed, those Spotify didn't show).
const HITS_KEEP = 7 * DAY, HITS_AT_ONCE = 20, HITS_READ = 10;
async function artistHits({ url, env }) {
  const ids = [...new Set(String(url.searchParams.get("artists") || "").split(",").filter(Boolean))];
  if (!ids.length || ids.length > HITS_AT_ONCE || !ids.every(i => ID_RE.test(i))) return json({ error: `Send up to ${HITS_AT_ONCE} artist IDs` }, 400);
  if (!env.DB) return notSetUp();
  const db = env.DB, now = Date.now(), hits = {}, failed = [];
  const { results } = await db.prepare(`SELECT artist, tracks, at FROM artist_tops WHERE artist IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
  for (const r of results || []) if (now - r.at < HITS_KEEP) hits[r.artist] = parseList(r.tracks) || [];
  const read = await Promise.all(ids.filter(a => !hits[a]).slice(0, HITS_READ).map(async a => [a, await embedEntity("artist", a)]));
  const writes = [];
  for (const [a, e] of read) {
    if (!e) { failed.push(a); continue; }
    hits[a] = spotifyListReply("artist", a, e).tracks.map(t => t.id).slice(0, 10);
    writes.push(db.prepare("INSERT INTO artist_tops (artist, tracks, at) VALUES (?, ?, ?) ON CONFLICT (artist) DO UPDATE SET tracks = excluded.tracks, at = excluded.at")
      .bind(a, JSON.stringify(hits[a]), now));
  }
  if (writes.length) await db.batch(writes);
  return json({ hits, missing: ids.filter(a => !hits[a] && !failed.includes(a)), failed }, 200, { "Cache-Control": failed.length ? "no-store" : "public, max-age=3600" });
}

// GET /spotify/resolve?url=https://spotify.link/… → { type, id }: where a short link from Spotify's
// Share button goes. Its page is read until it names an open.spotify.com address.
const SHORT_LINK_RE = /^https:\/\/(?:spotify\.link|spoti\.fi)\/[A-Za-z0-9_-]{4,40}$/;
const SPOTIFY_TARGET_RE = /https:\/\/open\.spotify\.com\/(?:intl-[a-z-]{2,8}\/)?(playlist|album|artist|track)\/([A-Za-z0-9]{22})/;
async function resolveLink({ url, request, env }) {
  const link = String(url.searchParams.get("url") || "").trim().replace(/[?#].*$/, "");
  if (!SHORT_LINK_RE.test(link)) return json({ error: "That isn't a short link from Spotify" }, 400);
  if (env.DB && !(await allow(env.DB, "resolve:" + (await ipKey(request, env)), 60, HOUR))) {
    return json({ error: "Too many links opened from here. Try again in a while." }, 429);
  }
  const found = await shortLinkTarget(link);
  return found ? json(found, 200, { "Cache-Control": "public, max-age=86400" }) : json({ error: "Spotify didn't say where that link goes" }, 404);
}
async function shortLinkTarget(link) {
  let reader = null;
  try {
    const res = await fetch(link, { headers: { "User-Agent": UA }, redirect: "follow" });
    const m = String(res.url || "").match(SPOTIFY_TARGET_RE);
    if (m) return { type: m[1], id: m[2] };
    if (!res.ok || !res.body) return null;
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = "", read = 0;
    while (read < 300000) {
      const { done, value } = await reader.read();
      if (done) break;
      read += value.length;
      text += decoder.decode(value, { stream: true }).replace(/\\\//g, "/");
      const found = text.match(SPOTIFY_TARGET_RE);
      if (found) return { type: found[1], id: found[2] };
      text = text.slice(-200);
    }
    return null;
  } catch (err) {
    return null;
  } finally {
    if (reader) reader.cancel().catch(() => {});
  }
}

// ---- Spotify search (client credentials) ---------------------------------------------------------
class SearchStop extends Error {
  constructor(state) { super(state); this.state = state; }
}
const searchApp = env => {
  const id = String(env.SPOTIFY_SEARCH_ID || "").trim(), secret = String(env.SPOTIFY_SEARCH_SECRET || "").trim();
  return /^[0-9a-f]{32}$/i.test(id) && secret ? { id, secret } : null;
};
const spotifySearchOn = env => !!searchApp(env);
let searchToken = null;   // { app, value, until }, kept while this Worker instance lives

async function spotifyAccess(env) {
  const { id, secret } = searchApp(env);
  const app = `${id}:${secret}`;   // a new secret means a new sign-in
  if (searchToken && searchToken.app === app && searchToken.until > Date.now() + 60000) return searchToken.value;
  const res = await fetch(`${SPOTIFY_ACCOUNTS}/api/token`, {
    method: "POST",
    headers: { "Authorization": "Basic " + btoa(`${id}:${secret}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new SearchStop(res.status === 400 || res.status === 401 ? "bad secret" : `refused ${res.status}`);
  const data = await res.json();
  searchToken = { app, value: data.access_token, until: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
  return searchToken.value;
}

// The Spotify ID for a song, or null. First a search with artist and title as fields, which Spotify
// matches against its own spellings of the artist, so then the title alone has to match; then a
// plain search, where the artist has to match too. An artist in another script (Official髭男dism is
// OFFICIAL HIGE DANDISM to Spotify) may still miss both: then the title alone, which must match
// exactly and be long enough not to be some other song's. Names come back in the country's language
// where it isn't written in Latin letters, the way Apple's chart for that country spells them.
const SEARCH_LANGS = { jp: "ja", kr: "ko", tw: "zh-TW", hk: "zh-HK", th: "th", sa: "ar", ae: "ar", eg: "ar", il: "he", gr: "el", ua: "uk", by: "ru", bg: "bg" };
const notLatin = s => /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(String(s || ""));

async function spotifySearch(token, song, country, spend) {
  const title = plainTitle(song.title), artist = leadArtist(song.artist);
  const queries = [[`track:${title} artist:${artist}`, "title"], [`${title} ${artist}`, "both"]];
  if (notLatin(artist) && notLatin(title) && fold(title).length >= 4) queries.push([`track:${title}`, "exact"]);
  const lang = country && SEARCH_LANGS[country];
  for (const [q, need] of queries) {
    if (!spend()) return null;
    const ask = () => fetch(`${SPOTIFY_API}/search?${new URLSearchParams({ q, type: "track", limit: "5", ...(country ? { market: country.toUpperCase() } : {}) })}`,
      { headers: { "Authorization": `Bearer ${token}`, ...(lang ? { "Accept-Language": lang } : {}) } });
    let res = await ask();
    if (res.status >= 500 && spend()) {   // Spotify's 502s and 503s usually pass: once more, then give up
      await new Promise(done => setTimeout(done, 300));
      res = await ask();
    }
    if (res.status === 429) throw new SearchStop("busy");
    if (res.status === 401) { searchToken = null; throw new SearchStop("token expired"); }
    if (res.status === 403) throw new SearchStop("refused 403");
    if (!res.ok) throw new SearchStop(`refused ${res.status}`);
    const data = await res.json().catch(() => null);
    const tracks = (data && data.tracks && Array.isArray(data.tracks.items)) ? data.tracks.items : [];
    const id = bestTrack(tracks, title, song.artist, need);
    if (id) return id;
  }
  return null;
}

// need: "title" (the title matches), "both" (title and an artist), "exact" (the title, letter for letter)
function bestTrack(tracks, title, artists, need) {
  const want = fold(title), names = String(artists || "").split(/\s*,\s*|\s+&\s+|\s+(?:feat\.?|ft\.?|featuring|x|×|with|and)\s+/i).map(fold).filter(Boolean);
  let best = null, bestScore = 0;
  for (const t of tracks) {
    if (!t || !ID_RE.test(t.id || "")) continue;
    const got = fold(plainTitle(t.name));
    const near = got && want && (got.startsWith(want) || want.startsWith(got)) && Math.min(got.length, want.length) / Math.max(got.length, want.length) >= 0.6;
    const sameTitle = got === want ? 1 : near && need !== "exact" ? 0.9 : 0;
    if (!sameTitle) continue;
    const artistOk = (t.artists || []).some(a => { const n = fold(a && a.name); return n && names.some(w => w === n || (w.length >= 3 && n.length >= 3 && (w.includes(n) || n.includes(w)))); });
    if (need === "both" && !artistOk) continue;
    const score = sameTitle + (artistOk ? 1 : 0);
    if (score > bestScore) { best = t.id; bestScore = score; }   // ties keep Spotify's own order
  }
  return best;
}

// Whether search works, as the last build found it; asked of Spotify when nothing is known
async function noteSearch(db, state) {
  await db.prepare(`INSERT INTO genre_charts (key, name, items, built, extra) VALUES ('~search', ?, '[]', ?, '{}')
    ON CONFLICT (key) DO UPDATE SET name = excluded.name, built = excluded.built`).bind(state, Date.now()).run();
}
async function spotifySearchState(env) {
  if (!env.DB) return "unknown";
  const row = await env.DB.prepare("SELECT name, built FROM genre_charts WHERE key = '~search'").first().catch(() => null);
  if (row && Date.now() - row.built < 6 * HOUR) return row.name;
  try {
    const token = await spotifyAccess(env);
    const id = await spotifySearch(token, { title: "Bohemian Rhapsody", artist: "Queen" }, "us", () => true);
    const state = id ? "ok" : "no results";
    await noteSearch(env.DB, state);
    return state;
  } catch (err) {
    const state = err instanceof SearchStop ? err.state : "unknown";
    await noteSearch(env.DB, state).catch(() => {});
    return state;
  }
}

// ---- Songs in one go ---------------------------------------------------------------------------
// GET /songs?ids=ID1,ID2,…(&hooks=1): what Spotiky already knows about up to 60 songs, in one
// answer. Names, artists, covers and lengths are kept in the table `songs` whenever a song is
// looked up (GET /?id=…); with hooks=1 each song's best part comes too, when it's already known.
// Nothing is asked of Spotify or LRCLIB here: the page asks for the songs in `missing`, and for
// best parts that aren't in `hooks`, one at a time as before. A list of 50 songs that others have
// played costs the page one request, not a hundred.
const SONGS_AT_ONCE = 60;
const SONG_KEEP = 90 * DAY;

async function songsBatch({ url, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const ids = [...new Set(String(url.searchParams.get("ids") || "").split(",").filter(Boolean))];
  if (!ids.length || ids.length > SONGS_AT_ONCE || !ids.every(id => ID_RE.test(id))) return json({ error: `Send up to ${SONGS_AT_ONCE} song IDs` }, 400);
  const marks = ids.map(() => "?").join(","), now = Date.now();
  const { results } = await db.prepare(`SELECT * FROM songs WHERE id IN (${marks})`).bind(...ids).all();
  const songs = {};
  for (const r of results || []) {
    if (now - r.checked < SONG_KEEP) {
      songs[r.id] = { name: r.title, artist: r.artist || null, image: r.image || null, duration: r.duration || null,
        explicit: r.explicit == null ? null : !!r.explicit, artistId: r.artist_id || null, ...(r.kind ? { kind: r.kind } : {}) };
    }
  }
  const hooks = {};
  if (url.searchParams.get("hooks") === "1") {
    const [kept, votes] = await Promise.all([
      db.prepare(`SELECT * FROM hooks WHERE track IN (${marks})`).bind(...ids).all(),
      db.prepare(`SELECT v.track AS track, v.start AS start, v."end" AS "end", v.who AS who FROM clip_votes v LEFT JOIN shelf s ON s.id = v.list
        WHERE v.track IN (${marks}) AND v.auto = 0 AND s.deleted IS NULL LIMIT 5000`).bind(...ids).all(),
    ]);
    const keptBy = new Map((kept.results || []).map(h => [h.track, h]));
    for (const id of ids) {
      const people = pickOf((votes.results || []).filter(v => v.track === id));
      const k = keptBy.get(id);
      const fresh = k && now - k.checked < hookKeep(k.source) ? k : null;
      if (people && people.people >= 2) hooks[id] = hookReply(id, people);
      else if (fresh) hooks[id] = hookReply(id, people && fresh.source === "guess" ? people : fresh);   // one person's clip beats a guess, but not the chorus
    }
  }
  return json({ songs, hooks, missing: ids.filter(id => !songs[id]) }, 200, { "Cache-Control": "public, max-age=300" });
}

const songWrite = (db, id, song) => db.prepare(`INSERT INTO songs (id, title, artist, image, duration, explicit, artist_id, kind, checked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (id) DO UPDATE SET title = excluded.title, artist = COALESCE(excluded.artist, songs.artist),
  image = COALESCE(excluded.image, songs.image), duration = COALESCE(excluded.duration, songs.duration),
  explicit = COALESCE(excluded.explicit, songs.explicit), artist_id = COALESCE(excluded.artist_id, songs.artist_id), kind = COALESCE(excluded.kind, songs.kind), checked = excluded.checked`)
  .bind(id, song.title, song.artist || null, song.image || null, song.duration || null, typeof song.explicit === "boolean" ? Number(song.explicit) : null,
    song.artistId || null, song.kind || null, Date.now());
async function keepSong(db, id, song) {
  const write = () => songWrite(db, id, song).run();
  try {
    await write();
  } catch (err) {
    if (!/no such (table|column)|has no column named/i.test(String(err && err.message))) throw err;
    await upgradeDB(db);
    await write();
  }
}

// ---- Search: a song by its name -------------------------------------------------------------------
// GET /search?q=blinding lights → { songs: [{ id, title, artist, image, thumb, duration }], via }
// GET /search?what=artist&q=…   → { artists: [{ id, name, image, thumb }] }, from Spotify only (Apple's
// artists have no Spotify ID): someone opening a live room with their own songs types their name.
// Up to 8 songs. Spotify's own search when the search app is set up and answering, with the
// visitor's country as the market, so what's found plays there. Otherwise Apple's (iTunes Search,
// no key), each song matched to its Spotify ID the way the genre charts' songs are; those come
// without covers, which the page gets from Spotify once a song is picked. An answer is kept a day
// for a query and country, an hour when it came by way of Apple (table searches).
const SEARCH_PER_HOUR = 240;   // fresh searches one visitor can run in an hour
const SEARCH_SONGS = 8;
const SEARCH_KEEP = DAY, SEARCH_KEEP_APPLE = HOUR;
let searchPause = null;        // { app, until }: Spotify's search said no, so it isn't asked again for a bit
const searchPaused = env => {
  const app = searchApp(env);
  return !!(app && searchPause && searchPause.app === `${app.id}:${app.secret}` && searchPause.until > Date.now());
};

async function search({ url, request, env, ctx }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const q = String(url.searchParams.get("q") || "").normalize("NFKC").replace(/\s+/g, " ").trim();
  if ([...q].length < 2) return json({ error: "Type at least two letters of the song's name" }, 400);
  if ([...q].length > 80) return json({ error: "That's too long to search for. Try just the song's name." }, 400);
  const cc = String((request.cf && request.cf.country) || request.headers.get("CF-IPCountry") || "").toLowerCase();
  const country = /^[a-z]{2}$/.test(cc) && cc !== "xx" ? cc : "us";
  const what = url.searchParams.get("what") === "artist" ? "artist" : "track";
  const key = `${what === "artist" ? "artist:" : ""}${country}|${q.toLowerCase()}`;
  const found = (await db.prepare("SELECT q, items, via, at FROM searches WHERE q IN (?, ?)").bind(key, "podcast:" + key).all()).results || [];
  const kept = found.find(r => r.q === key) || null, keptPods = found.find(r => r.q !== key);
  const pods = (keptPods && parseList(keptPods.items)) || [];
  const old = (() => { try { const a = JSON.parse(kept.items); return Array.isArray(a) ? a : null; } catch (err) { return null; } })();
  const answer = (songs, via) => json({ [what === "artist" ? "artists" : "songs"]: songs, ...(pods.length ? { podcasts: pods } : {}), via }, 200, { "Cache-Control": "public, max-age=300" });
  if (old && Date.now() - kept.at < (kept.via === "spotify" ? SEARCH_KEEP : SEARCH_KEEP_APPLE)) return answer(old, kept.via);
  if (!(await allow(db, "search:" + (await ipKey(request, env)), SEARCH_PER_HOUR, HOUR)) && !(await allowRoom(db, "search", url))) {
    return json({ error: "Too many searches from here. Paste the song's Spotify link instead, or try again in a while." }, 429);
  }
  let songs = null, via = "spotify";
  const app = searchApp(env);
  if (app && !searchPaused(env)) {
    try {
      const fresh = [];
      songs = await spotifyFind(env, q, country, what, fresh);
      pods.splice(0, pods.length, ...fresh);
    } catch (err) {
      if (!(err instanceof SearchStop)) throw err;
      searchPause = { app: `${app.id}:${app.secret}`, until: Date.now() + (err.state === "busy" ? 30000 : 5 * 60000) };
      await noteSearch(db, err.state).catch(() => {});
    }
  }
  if (!songs && what === "track") { songs = await appleFind(env, q, country); via = "apple"; }
  if (!songs) {
    if (old) return answer(old, kept.via);   // an old answer beats none
    if (what === "artist") return json({ error: "Search isn't answering right now. Paste the artist's Spotify link instead." }, 503);
    // Apple didn't answer here either: the visitor's browser can ask it (POST /search)
    return json({ error: "Search isn't answering right now. Paste the song's Spotify link instead.", ask: "apple", country }, 503);
  }
  const writes = [db.prepare(`INSERT INTO searches (q, items, via, at) VALUES (?, ?, ?, ?)
    ON CONFLICT (q) DO UPDATE SET items = excluded.items, via = excluded.via, at = excluded.at`).bind(key, JSON.stringify(songs), via, Date.now())];
  if (via === "spotify" && what === "track") {
    for (const song of songs) writes.push(songWrite(db, song.id, song));   // so GET /songs knows them
    writes.push(db.prepare(`INSERT INTO searches (q, items, via, at) VALUES (?, ?, ?, ?)
      ON CONFLICT (q) DO UPDATE SET items = excluded.items, via = excluded.via, at = excluded.at`).bind("podcast:" + key, JSON.stringify(pods), via, Date.now()));
  }
  if (Math.random() < 0.02) writes.push(db.prepare("DELETE FROM searches WHERE at < ?").bind(Date.now() - 2 * SEARCH_KEEP));
  const keep = db.batch(writes).catch(err => console.log(`search: couldn't keep the answer for "${q}": ${err}`));
  if (ctx && ctx.waitUntil) ctx.waitUntil(keep); else await keep;
  return answer(songs, via);
}

// POST /search { q, country, songs: [{ title, artist, duration }] }: Apple's answer as the visitor's
// own browser read it, for when Apple doesn't answer the Worker (GET /search then says ask: "apple").
// The songs are put in order and matched to their Spotify IDs here. Nothing is kept as the answer
// for others: what a browser sends can't be trusted to be Apple's.
async function searchFromBrowser({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const q = String((body && body.q) || "").normalize("NFKC").replace(/\s+/g, " ").trim();
  if ([...q].length < 2 || [...q].length > 80) return json({ error: "That isn't something to search for" }, 400);
  const cc = String((body && body.country) || "").toLowerCase();
  const country = COUNTRY_RE.test(cc) ? cc : "us";
  const found = appleOrder(sentSongs(body.songs, 20), q);
  if (!found.length) return json({ songs: [], via: "apple" });
  if (!(await allow(env.DB, "found:" + (await ipKey(request, env)), SEARCH_PER_HOUR, HOUR))) {
    return json({ error: "Too many searches from here. Paste the song's Spotify link instead, or try again in a while." }, 429);
  }
  return json({ songs: await matchFound(found, env, country), via: "apple" });
}

// Spotify's search, as the songs it found. A token that ran out early is asked for again, a
// country Spotify isn't in is searched without a market, and a 502 or 503 is tried once more.
// With pods (a list), the podcasts and episodes found in the same request go in it. Should Spotify
// refuse to look for those, it's asked for the songs alone, and for a day podcasts aren't asked for.
let podsRefused = 0;
async function spotifyFind(env, q, country, what = "track", pods = null) {
  let market = country.toUpperCase(), withPods = !!pods && what === "track" && Date.now() > podsRefused;
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await spotifyAccess(env);
    const ask = () => fetch(`${SPOTIFY_API}/search?${new URLSearchParams({ q, type: withPods ? "track,show,episode" : what, limit: String(SEARCH_SONGS), ...(market ? { market } : {}) })}`,
      { headers: { "Authorization": `Bearer ${token}` } });
    let res = await ask();
    if (res.status >= 500) {
      await new Promise(done => setTimeout(done, 300));
      res = await ask();
    }
    if (res.status === 401 && attempt < 2) { searchToken = null; continue; }
    if (withPods && (res.status === 400 || res.status === 403)) { withPods = false; podsRefused = Date.now() + DAY; continue; }
    if (res.status === 400 && market) { market = ""; continue; }
    if (res.status === 429) throw new SearchStop("busy");
    if (!res.ok) throw new SearchStop(`refused ${res.status}`);
    const data = await res.json().catch(() => null);
    if (withPods) pods.push(...podcastsIn(data, "show"), ...podcastsIn(data, "episode"));
    const list = data && data[what === "artist" ? "artists" : "tracks"];
    const found = list && Array.isArray(list.items) ? list.items : [];
    const had = new Set();
    return found.filter(t => t && ID_RE.test(t.id || "") && t.name && !had.has(t.id) && had.add(t.id)).map(t => {
      const pictures = what === "artist" ? t.images : t.album && t.album.images;
      const covers = (Array.isArray(pictures) ? pictures : [])
        .filter(i => i && /^https:\/\/[a-z0-9.-]+\.(?:scdn\.co|spotifycdn\.com)\//.test(i.url || ""))
        .sort((a, b) => (a.width || 0) - (b.width || 0));
      const image = (covers.find(i => (i.width || 0) >= 300) || covers[covers.length - 1] || {}).url || null;
      if (what === "artist") return { id: t.id, name: String(t.name).slice(0, 200), image, thumb: (covers[0] || {}).url || image };
      return {
        id: t.id,
        title: String(t.name).slice(0, 200),
        artist: (t.artists || []).map(a => a && a.name).filter(Boolean).join(", ").slice(0, 200) || null,
        image,
        thumb: (covers[0] || {}).url || image,
        duration: Number.isFinite(t.duration_ms) ? Math.round(t.duration_ms / 1000) : null,
        explicit: typeof t.explicit === "boolean" ? t.explicit : null,
        artistId: t.artists && t.artists[0] && ID_RE.test(String(t.artists[0].id || "")) ? t.artists[0].id : null,
      };
    });
  }
  throw new SearchStop("token expired");
}

// The first two podcasts, or episodes, a search found
function podcastsIn(data, kind) {
  const list = data && data[kind + "s"], items = list && Array.isArray(list.items) ? list.items : [];
  return items.filter(p => p && ID_RE.test(p.id || "") && p.name).slice(0, 2).map(p => {
    const pictures = (Array.isArray(p.images) ? p.images : []).filter(i => i && SPOTIFY_IMAGE_RE.test(i.url || "")).sort((a, b) => (a.width || 0) - (b.width || 0));
    return { kind, id: p.id, title: String(p.name).slice(0, 200), thumb: (pictures[0] || {}).url || null, duration: Number.isFinite(p.duration_ms) ? Math.round(p.duration_ms / 1000) : null };
  });
}

// Apple's search, for when Spotify's isn't there: names from the iTunes Store, IDs from the matcher
async function appleFind(env, q, country) {
  const ask = async store => {
    const res = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term: q, media: "music", entity: "song", limit: "20", country: store })}`,
      { headers: { "User-Agent": LRCLIB_AGENT } });
    if (!res.ok) return res.status === 400 ? [] : null;   // 400: a country with no iTunes Store
    const data = await res.json().catch(() => null);
    return (data && Array.isArray(data.results)) ? data.results : null;
  };
  try {
    let results = await ask(country);
    if (results && !results.length && country !== "us") results = await ask("us");   // nothing in that country's store (South Korea's has no songs)
    if (!results) return null;
    const found = appleOrder(results.filter(r => r && r.trackName && r.artistName && (r.kind === "song" || r.wrapperType === "track")).map(r => ({
      title: String(r.trackName).slice(0, 200),
      artist: String(r.artistName).slice(0, 200),
      duration: Number.isFinite(r.trackTimeMillis) ? Math.round(r.trackTimeMillis / 1000) : null,
    })), q);
    return found.length ? await matchFound(found, env, country) : [];
  } catch (err) {
    console.log(`Apple search failed: ${err}`);
    return null;
  }
}
// Apple's songs with their Spotify IDs: those that have one, each once, the first 8
async function matchFound(found, env, country) {
  const { ids } = await matchSongs(found, env, country);
  const had = new Set(), songs = [];
  found.forEach((song, i) => {
    const id = ids[i];
    if (!id || had.has(id) || songs.length >= SEARCH_SONGS) return;
    had.add(id);
    songs.push({ id, title: song.title, artist: song.artist, image: null, thumb: null, duration: song.duration });
  });
  return songs;
}

// Apple's own order often has remixes and covers ahead of the song itself. First come songs whose
// whole title is in the search (the longer the title, the better it fits); among those, songs by
// an artist the search names; then by the artist with the most of these songs (the song itself
// is on more records than any cover of it); then plain titles ahead of "(Live)" and "- Remix".
function appleOrder(found, q) {
  const asked = fold(q), count = new Map();
  const artistOf = song => fold(leadArtist(song.artist));
  for (const song of found) count.set(artistOf(song), (count.get(artistOf(song)) || 0) + 1);
  const place = (song, i) => {
    const artist = artistOf(song), title = fold(plainTitle(song.title));
    const fits = title.length >= 2 && asked.includes(title) ? title.length : 0;
    const rest = fits ? asked.replace(title, "") : asked;
    const named = rest.length >= 3 && artist.length >= 3 && (rest.includes(artist) || artist.includes(rest));
    return [-fits, named ? 0 : 1, -count.get(artist), /[(\[]| - /.test(song.title) ? 1 : 0, i];
  };
  return found.map((song, i) => [place(song, i), song])
    .sort((a, b) => a[0][0] - b[0][0] || a[0][1] - b[0][1] || a[0][2] - b[0][2] || a[0][3] - b[0][3] || a[0][4] - b[0][4])
    .map(pair => pair[1]);
}

// ---- What gets used: counts, never people ---------------------------------------------------------
// POST /seen: the page says what happened and the Worker adds it to the day's counts, by kind of
// page, the visitor's country and the site they came from. No cookies, no visitor IDs, and no
// address is kept (one is hashed for the hour's rate limit, like everywhere else here). A browser
// that asks not to be tracked sends nothing.
//   { e: "view",  k: "genre:k-pop", r: "discord.com" }     a page opened
//   { e: "plays", k: "genre:k-pop", t: ["ID1", "ID2"] }    songs that started playing: each adds to the plays, and to a
//                                                         song's listeners that day when this visitor hasn't played it yet today
//                                                         (told by a scrambled mark of visitor, song and day, kept two days)
//   { e: "did",   k: "list", w: "save" }                   a thing done: see DID
// GET /stats?days=14 gives the counts back (with ?key=… when the secret STATS_KEY is set).
const SEEN_PER_HOUR = 240;
const KIND_RE = /^[a-z]{2,12}(?::[\p{L}\p{N}][\p{L}\p{N} &'+.\-]{0,39})?$/u;
const REF_RE = /^[a-z0-9][a-z0-9.\-]{0,59}$/;
const DID = new Set(["save", "copy", "share", "shuffle", "repeat", "length", "long", "wall", "best", "search", "pick", "room", "send", "chat", "party"]);

async function seen({ body, request, env }) {
  const no = (status = 200) => json({ ok: false }, status);
  if (!env.DB || !body || typeof body !== "object") return no();
  const db = env.DB;
  const kind = typeof body.k === "string" && KIND_RE.test(body.k) ? body.k : null;
  if (!kind) return no();
  const who = await ipKey(request, env);
  if (!(await allow(db, "seen:" + who, SEEN_PER_HOUR, HOUR))) return no(429);
  const cc = String((request.cf && request.cf.country) || request.headers.get("CF-IPCountry") || "").toUpperCase();
  const country = /^[A-Z]{2}$/.test(cc) ? cc : "XX";
  const day = new Date().toISOString().slice(0, 10);
  const bump = (what, ref, n) => db.prepare(`INSERT INTO stat_days (day, what, key, country, ref, n) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (day, what, key, country, ref) DO UPDATE SET n = n + excluded.n`).bind(day, what, kind, country, ref, n);
  if (body.e === "view") {
    await bump("view", typeof body.r === "string" && REF_RE.test(body.r) ? body.r : "", 1).run();
  } else if (body.e === "plays") {
    const ids = [...new Set(Array.isArray(body.t) ? body.t.filter(id => typeof id === "string" && ID_RE.test(id)) : [])].slice(0, 24);
    if (!ids.length) return no();
    const marks = await Promise.all(ids.map(id => keyed(env, `heard:${day}:${who}:${id}`)));
    const { results } = await db.prepare(`INSERT INTO play_marks (mark, day) VALUES ${ids.map(() => "(?, ?)").join(", ")}
      ON CONFLICT (mark) DO NOTHING RETURNING mark`).bind(...marks.flatMap(m => [m, day])).all();
    const fresh = new Set((results || []).map(r => r.mark));
    const heard = ids.filter((id, i) => fresh.has(marks[i]));   // the songs this visitor hadn't played yet today
    const writes = [bump("songs", "", ids.length)];
    if (heard.length) {
      writes.push(db.prepare(`INSERT INTO play_days (day, track, ctx, country, n) VALUES ${heard.map(() => "(?, ?, ?, ?, 1)").join(", ")}
        ON CONFLICT (day, track, ctx, country) DO UPDATE SET n = n + 1`).bind(...heard.flatMap(id => [day, id, kind, country])));
    }
    if (Math.random() < 0.02) writes.push(db.prepare("DELETE FROM play_marks WHERE day < ?").bind(new Date(Date.now() - 2 * DAY).toISOString().slice(0, 10)));
    await db.batch(writes);
  } else if (body.e === "did" && DID.has(body.w)) {
    await bump("did:" + body.w, "", 1).run();
  } else {
    return no();
  }
  return json({ ok: true });
}

async function stats({ url, env }) {
  if (!env.DB) return notSetUp();
  if (env.STATS_KEY && !sameText(String(url.searchParams.get("key") || ""), String(env.STATS_KEY))) return json({ error: "This needs the stats key" }, 403);
  const db = env.DB;
  const days = Math.min(Math.max(parseInt(url.searchParams.get("days"), 10) || 14, 1), 90);
  const since = new Date(Date.now() - (days - 1) * DAY).toISOString().slice(0, 10);
  const rows = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results || [];
  const [dayRows, kindRows, countries, refs, songs, totals] = await Promise.all([
    rows("SELECT day, what, SUM(n) AS n FROM stat_days WHERE day >= ? GROUP BY day, what ORDER BY day", since),
    rows("SELECT key, what, SUM(n) AS n FROM stat_days WHERE day >= ? GROUP BY key, what", since),
    rows("SELECT country, SUM(n) AS views FROM stat_days WHERE day >= ? AND what = 'view' GROUP BY country ORDER BY views DESC LIMIT 40", since),
    rows("SELECT ref, SUM(n) AS views FROM stat_days WHERE day >= ? AND what = 'view' GROUP BY ref ORDER BY views DESC LIMIT 40", since),
    rows(`SELECT p.track AS id, SUM(p.n) AS listeners, s.title AS title, s.artist AS artist FROM play_days p LEFT JOIN songs s ON s.id = p.track
      WHERE p.day >= ? GROUP BY p.track ORDER BY listeners DESC, p.track LIMIT 40`, since),
    db.prepare(`SELECT (SELECT COUNT(*) FROM playlists) AS playlists, (SELECT COUNT(*) FROM songs) AS songs,
      (SELECT COUNT(*) FROM hooks) AS bestParts, (SELECT COUNT(*) FROM hooks WHERE source = 'lyrics') AS fromLyrics,
      (SELECT COUNT(DISTINCT track) FROM clip_votes WHERE auto = 0) AS songsPeoplePicked, (SELECT COUNT(*) FROM genre_charts) AS charts`).first(),
  ]);
  const byDay = {}, byKind = {};
  for (const r of dayRows) (byDay[r.day] = byDay[r.day] || {})[r.what] = r.n;
  for (const r of kindRows) (byKind[r.key] = byKind[r.key] || {})[r.what] = r.n;
  const top = Object.entries(byKind).sort((a, b) => ((b[1].view || 0) + (b[1].songs || 0)) - ((a[1].view || 0) + (a[1].songs || 0))).slice(0, 80);
  return json({ days, since, byDay, byKind: Object.fromEntries(top), byCountry: countries, byRef: refs.map(r => ({ ref: r.ref || "direct", views: r.views })),
    topSongs: songs, totals }, 200, { "Cache-Control": "no-store" });
}

// ---- Picks: a listener says "this is its best part" ------------------------------------------------
// POST /pick { track, start, end }: one pick a person for a song (a new one takes its place),
// counted with the clips in saved playlists (see peopleHook): two people within a few seconds of
// each other, and that's the song's best part for everyone. Signed in, the pick is the account's;
// otherwise it goes by where the request comes from (the same scrambled key the rate limits use).
const PICKS_PER_HOUR = 40;
const pickWrite = (db, who, track, start, end) => db.prepare(`INSERT INTO clip_votes (list, track, start, "end", who, auto, at) VALUES (?, ?, ?, ?, ?, 0, ?)
  ON CONFLICT (list, track) DO UPDATE SET start = excluded.start, "end" = excluded."end", who = excluded.who, auto = 0, at = excluded.at`)
  .bind("pick:" + who, track, start, end, who, Date.now());

async function pick({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const track = String((body && body.track) || "");
  const start = Number(body && body.start), end = body && body.end != null ? Number(body.end) : null;
  if (!ID_RE.test(track) || !Number.isInteger(start) || start < 0 || start > 36000
    || (end != null && (!Number.isInteger(end) || end <= start || end - start > 600))) {
    return json({ error: "Send the song and where its best part starts and ends" }, 400);
  }
  const ip = await ipKey(request, env);
  if (!(await allow(db, "pick:" + ip, PICKS_PER_HOUR, HOUR))) return json({ error: "Too many picks from here. Try again in a while." }, 429);
  const who = (await signedIn(request, env)) || "ip:" + ip;
  await pickWrite(db, who, track, start, end == null ? start + HOOK_LEN : end).run();
  const best = await peopleHook(db, track);
  const with_ = best && Math.abs(best.start - start) <= HOOK_NEAR;   // this pick is in the biggest group
  return json({ ok: true, people: with_ ? best.people : 1, best: best ? hookReply(track, best) : null });
}

// ---- Live rooms: a crowd sends the songs -----------------------------------------------------------
// spotiky.com/live/<code>. A host (an artist planning a show or on stage, a streamer, someone looking
// for music, a party) opens a room and shares its link or QR code. People send songs, each with the
// part they want to hear. What most people ask for comes first, set to the part most of them picked.
// The host plays it here, or plays it their own way and marks it as on, and a screen for a stage or
// for OBS shows what's on and who asked.
//   POST /live/open  { title, from, list, per } → { code, key, room }. from "any": any song on Spotify;
//                    "list": only the songs of one artist (their top ten), album or playlist
//   GET  /live/room?code=…&rev=…  → the room (see roomReply), or { same: true, rev, time }
//   POST /live/send  { code, me, track, start, end, picked, name } → { ok, again, place, left, room }
//                    From the host's Twitch chat: { code, key, chat: "login", name, track, start, end }
//   POST /live/host  { code, key, do, … } → { ok, room }, where do is
//     play { track, start, end }  it's on now      stop          nothing is on
//     add  { track, start, end }  puts a song next pin { track, on }  moves one up front
//     keep { track, on }          stars a played song      back { track }  puts a song back in line
//     drop { track, block }       takes a song off; block also turns away the one person who sent it
//     set  { title, open, per, order, names, next, chat, votes, color }   clear { what: waiting | played | all }   end
//     score { track, yes, no }  how the chat voted on a song; play and stop take it too, as score: { … }
//     hello  changes nothing: the page asks whether its key is the room's
// There are no accounts here. Whoever has the room's key is its host: it's made once, sent to the
// browser that opened the room, and only its hash is kept. A person counts once for a song, told by
// a random text their browser makes for the room (me), scrambled before it's kept.
// rev goes up with every change. A page that asks again says the one it has, and the usual answer
// ("same") reads a single row, so a screen can ask every few seconds all night. The room as its pages
// get it is worked out once for each change and kept, so a crowd opening it reads a single row too.
// A room nobody has opened for ROOM_DAYS days is deleted with everything sent to it.
const ROOM_DAYS = 60, ROOM_SONGS = 500, ROOM_SHOWN = 100, ROOM_PLAYED = 60;
const ROOM_TITLE = 60, ROOM_NAME = 24, ROOM_PER = 20, PART_MAX = 90;   // characters, characters, songs a person, seconds
const ROOMS_PER_HOUR = 10;          // rooms opened from one place
const SENDS_PER_HOUR = 900;         // songs asked for in a room from one place (a venue's Wi-Fi is one place, and so are many phones)
const NEW_PER_HOUR = 240;           // of those, songs that weren't in the room yet
const CHAT_PER_HOUR = 1500;         // songs sent to a room from its host's chat
const ROOM_CODE_RE = /^(?=.*[0-9])[0-9a-hjkmnp-tv-z]{4,6}$/;
// A crowd on one Wi-Fi has one address, and so has a streamer's whole chat. When an address has used up
// its own searches (or best parts), an open room it names (&room=code) has this many more an hour.
const ROOM_FINDS_PER_HOUR = 1200;
async function allowRoom(db, what, url) {
  if (!url.searchParams.get("room")) return false;
  const room = await roomOf(db, url.searchParams.get("room"));
  return !!(room && room.open) && allow(db, `${what}-room:${room.code}`, ROOM_FINDS_PER_HOUR, HOUR);
}
const NO_STORE = { "Cache-Control": "no-store" };

async function roomOf(db, given) {
  const code = String(given || "").toLowerCase();
  const room = ROOM_CODE_RE.test(code) ? await db.prepare("SELECT * FROM rooms WHERE code = ?").bind(code).first() : null;
  if (room) room.opts = { from: "any", list: null, per: 3, order: "asked", names: true, next: true, chat: "", votes: false, color: null, clip: null, skips: 0, startAt: null, ...parseDetail(room.opts) };
  return room;
}
const noRoom = () => json({ error: "There's no room with that code", gone: true }, 404);
const isHost = async (room, key) => typeof key === "string" && key.length >= 20 && sameText(await sha256hex(key), room.key);

// A title or a name as typed → { value } or { error }
function roomText(v, max, what) {
  const t = profileText(v, max, what);
  if (t.error || !t.value) return t;
  // links, but not names with dots in them (will.i.am, Dr.Dre)
  if (/https?:|www\.|[a-z0-9]\.(?:com|net|org|gg|tv|io|co|ly|me|link|xyz|site|shop|app|live|info|biz|top|click|online|store|ru|cn)(?:\/|\s|$)/i.test(t.value)) return { error: `Leave links out of your ${what}` };
  const flat = t.value.toLowerCase().replace(/[0-9]/g, d => UNLEET[d] || d).replace(/[^a-z]/g, "");
  return HANDLE_BLOCK.some(w => flat.includes(w)) ? { error: `Your ${what} uses a word Spotiky doesn't use` } : t;
}
const roomPer = v => (Number.isInteger(v) && v >= 1 && v <= ROOM_PER ? v : null);
// The part of a song to play → { start, end } in whole seconds, 90 at most, or null
function roomPart(body) {
  const start = Number(body.start), end = Number(body.end);
  if (body.start == null || body.end == null || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > 36000 || end <= start) return null;
  return { start, end: Math.min(end, start + PART_MAX) };
}

// A party: a room opened from Party Mode with its mix as the host's list, in the mix's order.
// POST /live/open { list: { type: "party", id, snapshot, name, source, total, seed }, songs: [ID, …], clip, skips, startAt }
// A room with any list from the song list page (a chart, a playlist, songs pasted in) is the same,
// with list type "songs": "Open a live room" there opens it in one tap.
// The songs' names come from what Spotiky already has (the playlist's pages from the Web API, songs
// looked up before, the playlist's embed page), else from the Web API; a song nobody can name is left
// out, and the room says how many were (list.left).
const PARTY_SOURCES = new Set(["api", "embed", "paste", "chart", "playlist", "album", "artist", "list"]);
const ROOM_CLIPS = new Set([15, 22, 30]);    // seconds of each song, in a room that plays the same length of each
const ROOM_SKIPS = new Set([0, 2, 3, 5, 10]); // skip votes that take a song off, 0 for none
const SKIPS_PER_HOUR = 900;
const roomStart = (v, now) => Number.isInteger(v) && v > now && v < now + DAY;

function partyIn(body) {
  const l = body.list;
  if (!l || typeof l !== "object" || (l.type !== "party" && l.type !== "songs")) return null;
  const ids = Array.isArray(body.songs) ? body.songs.map(String) : [];
  if (!ids.length || ids.length > ROOM_SONGS || !ids.every(i => ID_RE.test(i)) || new Set(ids).size !== ids.length) {
    return { error: `Send the mix: 1 to ${ROOM_SONGS} songs, each once` };
  }
  const name = roomText(String(l.name || "").slice(0, 100), 100, "playlist's name");
  return {
    type: l.type,
    id: ID_RE.test(String(l.id || "")) ? String(l.id) : null,
    snapshot: typeof l.snapshot === "string" && l.snapshot && l.snapshot.length <= 200 ? l.snapshot : null,
    ids,
    total: Number.isInteger(l.total) && l.total >= ids.length && l.total <= 1e6 ? l.total : ids.length,
    source: PARTY_SOURCES.has(l.source) ? l.source : "paste",
    name: name.error ? "" : name.value || "",
    seed: /^[0-9a-z]{1,12}$/.test(String(l.seed || "")) ? String(l.seed) : null,
  };
}

async function partySongs(db, env, party) {
  const facts = new Map(), wanted = () => party.ids.filter(i => !facts.has(i));
  const take = rows => { for (const r of rows || []) if (r && r.id && r.title && !facts.has(r.id)) facts.set(r.id, r); };
  if (party.id && party.snapshot) {
    take((await db.prepare(`SELECT j.value ->> '$.id' AS id, j.value ->> '$.title' AS title, j.value ->> '$.artist' AS artist,
      j.value ->> '$.image' AS image, j.value ->> '$.duration' AS duration FROM list_pages p, json_each(p.tracks) j
      WHERE p.list = ? AND p.snapshot = ? AND (j.value ->> '$.id') IN (SELECT value FROM json_each(?))`)
      .bind(party.id, party.snapshot, JSON.stringify(party.ids)).all()).results);
  }
  if (wanted().length) {
    take((await db.prepare("SELECT id, title, artist, image, duration FROM songs WHERE id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(wanted())).all()).results);
  }
  if (wanted().length && party.id) {
    const e = await embedEntity("playlist", party.id);
    if (e) take(spotifyListReply("playlist", party.id, e).tracks);
  }
  for (let left = wanted(), i = 0; left.length && i < 10 && !apiOff(env); i++, left = wanted()) {   // the Web API, 50 at a time
    let got;
    try { got = await apiGet(env, `/tracks?ids=${left.slice(0, 50).join(",")}`); } catch (err) { break; }
    take(((got.data && got.data.tracks) || []).map(apiSong));
    if (got.status !== 200) break;
    for (const id of left.slice(0, 50)) if (!facts.has(id)) facts.set(id, null);   // Spotify doesn't know it
  }
  const tracks = [];
  for (const id of party.ids) {
    const f = facts.get(id);
    if (!f) continue;
    tracks.push({ id, title: String(f.title).slice(0, 200), artist: f.artist ? String(f.artist).slice(0, 200) : null,
      image: SPOTIFY_IMAGE_RE.test(String(f.image || "")) ? f.image : null, duration: Number(f.duration) || null });
  }
  return { tracks, left: party.ids.length - tracks.length };
}

// POST /live/send { code, me, skip: true }: someone at the party asks to skip the song that's on.
// Enough of them (the room's "skips") and the host's page moves on, unless the host keeps it.
async function skipVote(db, room, me, request, env) {
  if (!room.opts.skips) return json({ error: "This room doesn't take skip votes" }, 409);
  let on = null;
  try { on = room.now ? JSON.parse(room.now) : null; } catch (err) { /* nothing on */ }
  if (!on) return json({ error: "Nothing is playing" }, 409);
  const who = (await keyed(env, `room:${room.code}:${me}`)).slice(0, 32);
  if (await db.prepare("SELECT 1 AS x FROM room_blocks WHERE room = ? AND who = ?").bind(room.code, who).first()) {
    return json({ error: "The host isn't taking votes from you in this room", blocked: true }, 403);
  }
  if (!(await allow(db, `skip:${room.code}:${await ipKey(request, env)}`, SKIPS_PER_HOUR, HOUR))) {
    return json({ error: "Too many votes from here. Try again in a while." }, 429);
  }
  const added = await db.prepare("INSERT INTO room_skips (room, track, at, who) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(room.code, on.id, on.at, who).run();
  if (added.meta && added.meta.changes) await changed(db, room, Date.now()).run();
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM room_skips WHERE room = ? AND at = ?").bind(room.code, on.at).first();
  return json({ ok: true, skips: n, need: room.opts.skips, kept: !!on.veto }, 200, NO_STORE);
}

async function liveOpen({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  if (!body || typeof body !== "object") return json({ error: "Send what the room is for" }, 400);
  const title = roomText(body.title, ROOM_TITLE, "title");
  if (title.error) return json({ error: title.error, field: "title" }, 400);
  const from = body.from === "list" ? "list" : "any";
  const party = partyIn(body);
  if (party && party.error) return json({ error: party.error, field: "list" }, 400);
  const asked = !party && from === "list" && body.list && typeof body.list === "object" ? body.list : null;
  if (!party && from === "list" && !(asked && LIST_TYPES.has(asked.type) && ID_RE.test(String(asked.id || "")))) {
    return json({ error: "Paste a Spotify link to an artist, an album or a playlist", field: "list" }, 400);
  }
  if (!(await allow(db, "room:" + (await ipKey(request, env)), ROOMS_PER_HOUR, HOUR))) {
    return json({ error: "Too many rooms opened from here. Try again in a while." }, 429);
  }
  let list = null, tracks = [];
  if (asked) {
    const entity = await embedEntity(asked.type, asked.id);
    if (!entity) return json({ error: noList(asked.type), field: "list" }, 404);
    const found = spotifyListReply(asked.type, asked.id, entity);
    if (!found.tracks.length) return json({ error: `This ${asked.type} has no songs Spotiky can play`, field: "list" }, 404);
    list = { type: found.type, id: found.id, name: found.name };
    tracks = found.tracks;
  }
  if (party) {
    const found = await partySongs(db, env, party);
    if (!found.tracks.length) return json({ error: "Spotify doesn't know these songs", field: "list" }, 404);
    list = { type: party.type, id: party.id, name: party.name, source: party.source, total: party.total, seed: party.seed, left: found.left };
    tracks = found.tracks;
  }
  const code = await freshRoom(db);
  if (!code) return serverError(new Error("no free room code"));
  const key = randomToken(), now = Date.now();
  const opts = { from, list, per: roomPer(body.per) || 3, order: "asked", names: true, next: true, chat: "", votes: false,
    clip: ROOM_CLIPS.has(body.clip) ? body.clip : null, skips: ROOM_SKIPS.has(body.skips) ? body.skips : party && party.type === "party" ? 3 : 0,
    startAt: roomStart(body.startAt, now) ? body.startAt : null };
  const writes = [db.prepare("INSERT INTO rooms (code, key, title, opts, made, seen) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(code, await sha256hex(key), title.value || (party ? "What should we play?" : "What should I play next?"), JSON.stringify(opts), now, now)];
  if (tracks.length) {   // the list in one statement, its order kept as "place"
    writes.push(db.prepare(`INSERT INTO room_songs (room, track, title, artist, image, duration, state, place, at)
      SELECT ?, value ->> '$.id', value ->> '$.title', value ->> '$.artist', value ->> '$.image', value ->> '$.duration', 'offer', key, ? FROM json_each(?)`)
      .bind(code, now, JSON.stringify(tracks.map(t => ({ id: t.id, title: t.title || "A song", artist: t.artist || null, image: t.image || null, duration: t.duration || null })))));
  }
  await db.batch(writes);
  await sweepRooms(db, now).catch(err => console.log("Couldn't clear old rooms: " + err));
  return json({ code, key, room: await roomNow(db, await roomOf(db, code)) }, 200, NO_STORE);
}

// Four characters to read out loud or type from a screen, always with a digit; five once those run short
async function freshRoom(db) {
  for (let i = 0; i < 12; i++) {
    const code = withDigit(randomId(i < 8 ? 4 : 5));
    if (!rude(code) && !(await db.prepare("SELECT 1 AS x FROM rooms WHERE code = ?").bind(code).first())) return code;
  }
  return null;
}

const ROOM_TABLES = ["room_songs", "room_sends", "room_blocks", "room_skips"];
const endRoom = (db, code) => db.batch([...ROOM_TABLES.map(t => db.prepare(`DELETE FROM ${t} WHERE room = ?`).bind(code)), db.prepare("DELETE FROM rooms WHERE code = ?").bind(code)]);
async function sweepRooms(db, now) {
  const { results } = await db.prepare("SELECT code FROM rooms WHERE seen < ? ORDER BY seen LIMIT 5").bind(now - ROOM_DAYS * DAY).all();
  for (const r of results || []) await endRoom(db, r.code);
}

async function liveRoom({ url, env }) {
  if (!env.DB) return notSetUp();
  const room = await roomOf(env.DB, url.searchParams.get("code"));
  if (!room) return noRoom();
  const now = Date.now();
  if (now - room.seen > 6 * HOUR) await env.DB.prepare("UPDATE rooms SET seen = ? WHERE code = ?").bind(now, room.code).run();
  if (Number(url.searchParams.get("rev")) === room.rev) return json({ same: true, rev: room.rev, time: now }, 200, NO_STORE);
  return json(await roomNow(env.DB, room), 200, NO_STORE);
}

async function roomNow(db, room) {
  if (room.reply && room.reply_rev === room.rev) {
    try { return { ...JSON.parse(room.reply), time: Date.now() }; } catch (err) { /* worked out again */ }
  }
  const reply = await roomReply(db, room);
  await db.prepare("UPDATE rooms SET reply = ?, reply_rev = ? WHERE code = ? AND rev = ?").bind(JSON.stringify(reply), room.rev, room.code, room.rev).run();
  return reply;
}
// One change more. "seen" has an index, so it's only written when it's hours old.
const changed = (db, room, now) => db.prepare(`UPDATE rooms SET rev = rev + 1${now - room.seen > 6 * HOUR ? `, seen = ${Number(now)}` : ""} WHERE code = ?`).bind(room.code);

// The room as every page of it gets it: what's on, the songs in line (the host's own picks first, then
// by how many people asked, or by who came first), then the rest of the host's list, then what was
// played, newest first. Who sent what is never in it, only the names people chose to give.
async function roomReply(db, room) {
  const { results } = await db.prepare(`SELECT r.*, s.image AS cover, s.duration AS length FROM room_songs r LEFT JOIN songs s ON s.id = r.track
    WHERE r.room = ? AND r.state != 'passed' LIMIT 1500`).bind(room.code).all();
  const rows = results || [];
  const song = r => ({ id: r.track, title: r.title, artist: r.artist || null, image: r.image || r.cover || null, duration: r.duration || r.length || null,
    start: r.start, end: r.end, fans: r.fans, names: parseList(r.names), parts: parseList(r.parts) });
  const first = room.opts.order === "first";
  const waiting = rows.filter(r => r.state === "waiting").sort((a, b) => (a.pin == null) - (b.pin == null) || (a.pin || 0) - (b.pin || 0) || (first ? 0 : b.fans - a.fans) || a.at - b.at);
  const offers = rows.filter(r => r.state === "offer").sort((a, b) => a.place - b.place);
  const played = rows.filter(r => r.state === "played").sort((a, b) => b.played - a.played);
  let on = null;
  try { on = room.now ? JSON.parse(room.now) : null; } catch (err) { /* nothing on */ }
  const { from, list, per, order, names, next, chat, votes, color, clip, skips, startAt } = room.opts;
  if (on && skips) on.skips = (await db.prepare("SELECT COUNT(*) AS n FROM room_skips WHERE room = ? AND at = ?").bind(room.code, on.at).first()).n;
  return {
    code: room.code, title: room.title, open: !!room.open, from, list, per, order, names, next, chat, votes, color, clip, skips, startAt,
    rev: room.rev, time: Date.now(), now: on,
    songs: [...waiting.slice(0, ROOM_SHOWN).map(r => ({ ...song(r), asked: true, pinned: r.pin != null })), ...offers.map(r => ({ ...song(r), asked: false }))],
    more: Math.max(0, waiting.length - ROOM_SHOWN), waiting: waiting.length,
    played: played.slice(0, ROOM_PLAYED).map(r => ({ ...song(r), kept: !!r.kept, votes: r.yes || r.no ? [r.yes || 0, r.no || 0] : null })), playedAll: played.length,
  };
}

// The parts people picked for a song, the most wanted first: [[start, end, people], …], three at most
function partsOf(votes) {
  const out = [];
  let left = votes;
  while (left.length && out.length < 3) {
    const p = pickOf(left);
    out.push([p.start, p.end, p.people]);
    left = left.filter(v => Math.abs(v.start - p.start) > HOOK_NEAR);
  }
  return out;
}

const NO_PODCASTS = "Rooms play songs, not podcasts";
async function liveSend({ body, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  if (!body || typeof body !== "object") return json({ error: "Send a song" }, 400);
  const room = await roomOf(db, body.code);
  if (!room) return noRoom();
  let chat = null;   // a name from the host's Twitch chat; the host's page sends those
  if (body.chat != null) {
    if (!(await isHost(room, body.key))) return json({ error: "Only the room's host can send songs from their chat" }, 403);
    chat = String(body.chat).toLowerCase();
    if (!/^[a-z0-9_]{1,25}$/.test(chat)) return json({ error: "That isn't a chat name" }, 400);
  }
  const me = chat ? "chat:" + chat : String(body.me || "");
  if (!chat && !/^[A-Za-z0-9_-]{16,64}$/.test(me)) return json({ error: "Reload the page and try again" }, 400);
  if (body.skip === true && !chat) return skipVote(db, room, me, request, env);
  if (!room.open) return json({ error: "This room isn't taking songs right now", closed: true }, 409);
  const track = String(body.track || ""), part = roomPart(body);
  if (!ID_RE.test(track) || !part) return json({ error: "Pick a song and the part you want to hear" }, 400);
  const name = roomText(body.name, ROOM_NAME, "name");
  if (name.error && !chat) return json({ error: name.error, field: "name" }, 400);
  const who = (await keyed(env, `room:${room.code}:${me}`)).slice(0, 32);
  if (await db.prepare("SELECT 1 AS x FROM room_blocks WHERE room = ? AND who = ?").bind(room.code, who).first()) {
    return json({ error: "The host isn't taking songs from you in this room", blocked: true }, 403);
  }
  const ip = await ipKey(request, env);
  if (!(await allow(db, `send:${room.code}:${chat ? "chat" : ip}`, chat ? CHAT_PER_HOUR : SENDS_PER_HOUR, HOUR))) {
    return json({ error: "Too many songs sent from here. Try again in a while." }, 429);
  }
  const have = await db.prepare("SELECT * FROM room_songs WHERE room = ? AND track = ?").bind(room.code, track).first();
  if (!have && room.opts.from === "list") return json({ error: "Pick one of the songs on this room's list" }, 400);
  if (have && have.state === "played") return json({ error: "That one has been played already", played: true }, 409);
  if (have && have.state === "passed") return json({ error: "The host passed on that one", passed: true }, 409);
  const mine = (await db.prepare(`SELECT s.track AS track, s.name AS name FROM room_sends s JOIN room_songs r ON r.room = s.room AND r.track = s.track
    WHERE s.room = ? AND s.who = ? AND r.state = 'waiting'`).bind(room.code, who).all()).results || [];
  const before = mine.find(r => r.track === track), again = !!before, per = room.opts.per;
  if (!again && mine.length >= per) {
    return json({ error: `You have ${per === 1 ? "a song" : per + " songs"} in line already. When one has been played you can send another.`, full: true, left: 0 }, 409);
  }
  const now = Date.now();
  if (!have) {
    const line = await db.prepare("SELECT COUNT(*) AS n FROM room_songs WHERE room = ? AND state = 'waiting'").bind(room.code).first();
    if (line.n >= ROOM_SONGS) return json({ error: "The line is full for now. Try again after a few songs.", full: true }, 409);
    if (!chat && !(await allow(db, `new:${room.code}:${ip}`, NEW_PER_HOUR, HOUR))) return json({ error: "Too many songs sent from here. Try again in a while." }, 429);
    const facts = await factsOf(db, track);
    if (!facts) return json({ error: "Spotify doesn't know this song" }, 404);
    if (facts.kind === "episode") return json({ error: NO_PODCASTS }, 400);
    await db.prepare(`INSERT INTO room_songs (room, track, title, artist, image, duration, state, at) VALUES (?, ?, ?, ?, ?, ?, 'waiting', ?)
      ON CONFLICT (room, track) DO NOTHING`).bind(room.code, track, facts.title, facts.artist, facts.image, facts.duration, now).run();
  }
  const picked = body.picked === true || body.picked === 1 ? 1 : 0, called = (name.error ? "" : name.value) || null;
  const added = await db.prepare(`INSERT INTO room_sends (room, track, who, name, start, "end", picked, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (room, track, who) DO NOTHING`)
    .bind(room.code, track, who, called, part.start, part.end, picked, now).run();
  const one = added.meta && added.meta.changes === 1 ? 1 : 0;   // counted in the database, so a crowd sending at once adds up
  if (!one) {
    await db.prepare(`UPDATE room_sends SET name = ?, start = ?, "end" = ?, picked = ? WHERE room = ? AND track = ? AND who = ?`)
      .bind(called, part.start, part.end, picked, room.code, track, who).run();
  }
  // The part most people picked, from 300 of them (in the order of their scrambled marks, so a fair
  // sample), and the first three names
  const { results: sends } = await db.prepare('SELECT who, start, "end", picked FROM room_sends WHERE room = ? AND track = ? LIMIT 300').bind(room.code, track).all();
  const parts = partsOf(sends.filter(v => v.picked));
  const best = parts[0] || (have && have.fans > (again ? 1 : 0) && have.start != null ? [have.start, have.end] : [part.start, part.end]);
  const names = (parseList(have && have.names) || []).filter(n => !before || n !== before.name);
  if (called && !names.includes(called) && names.length < 3) names.push(called);
  await db.batch([
    db.prepare(`UPDATE room_songs SET fans = fans + ?, names = ?, start = ?, "end" = ?, parts = ?, at = CASE WHEN state = 'offer' THEN ? ELSE at END, state = 'waiting' WHERE room = ? AND track = ?`)
      .bind(one, JSON.stringify(names), best[0], best[1], JSON.stringify(parts), now, room.code, track),
    changed(db, room, now),
  ]);
  // a part someone chose by hand also counts as a pick of the song's best part, once from one place
  if (picked && !chat && (await allow(db, "pick:" + ip, PICKS_PER_HOUR, HOUR))) await pickWrite(db, "ip:" + ip, track, part.start, part.end).run();
  const reply = await roomNow(db, await roomOf(db, room.code));
  return json({ ok: true, again, place: reply.songs.findIndex(x => x.asked && x.id === track) + 1 || null, left: per - mine.length - (again ? 0 : 1), room: reply }, 200, NO_STORE);
}

async function liveHost({ body, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  if (!body || typeof body !== "object") return json({ error: "Send what to do" }, 400);
  const room = await roomOf(db, body.code);
  if (!room) return noRoom();
  if (!(await isHost(room, body.key))) return json({ error: "This link can't run the room. Open it with the host link.", host: false }, 403);
  const act = Object.prototype.hasOwnProperty.call(HOST_DOES, String(body.do)) ? HOST_DOES[body.do] : null;
  if (!act) return json({ error: "That isn't something a host can do" }, 400);
  const track = String(body.track || "");
  const done = await act({ db, room, body, track, code: room.code, now: Date.now() });
  if (done && done.error) return json({ error: done.error, ...(done.field ? { field: done.field } : {}) }, done.status || 400);
  if (done && done.ended) return json({ ok: true, ended: true }, 200, NO_STORE);
  if (done && done.same) return json({ ok: true, room: await roomNow(db, room) }, 200, NO_STORE);
  await changed(db, room, Date.now()).run();
  return json({ ok: true, room: await roomNow(db, await roomOf(db, room.code)) }, 200, NO_STORE);
}

// A song the host names, with its row in the room (made when it isn't there yet) → { row, part } or { error }
async function hostSong({ db, body, track, code, now }) {
  const part = roomPart(body);
  if (!ID_RE.test(track) || !part) return { error: "Pick a song and the part to play" };
  const get = () => db.prepare("SELECT r.*, s.image AS cover, s.duration AS length FROM room_songs r LEFT JOIN songs s ON s.id = r.track WHERE r.room = ? AND r.track = ?").bind(code, track).first();
  let row = await get();
  if (!row) {
    const facts = await factsOf(db, track);
    if (!facts) return { error: "Spotify doesn't know this song", status: 404 };
    if (facts.kind === "episode") return { error: NO_PODCASTS };
    await db.prepare(`INSERT INTO room_songs (room, track, title, artist, image, duration, state, at) VALUES (?, ?, ?, ?, ?, ?, 'passed', ?)
      ON CONFLICT (room, track) DO NOTHING`).bind(code, track, facts.title, facts.artist, facts.image, facts.duration, now).run();
    row = await get();
  }
  return { row, part };
}
const oneSong = (db, sql) => ({ code, track, args = [] }) => db.prepare(`UPDATE room_songs SET ${sql} WHERE room = ? AND track = ?`).bind(...args, code, track).run();

// How the host's chat voted on a song: { track, yes, no }
async function keepScore(db, code, score) {
  const n = v => (Number.isInteger(v) && v >= 0 && v <= 1e6 ? v : null);
  if (!score || typeof score !== "object" || !ID_RE.test(String(score.track || "")) || n(score.yes) == null || n(score.no) == null) return false;
  await db.prepare("UPDATE room_songs SET yes = ?, no = ? WHERE room = ? AND track = ? AND state = 'played'").bind(score.yes, score.no, code, score.track).run();
  return true;
}

const ROOM_COLORS = 12;   // the posters live.js has
const HOST_DOES = {
  hello: () => ({ same: true }),
  async play(x) {
    const got = await hostSong(x);
    if (got.error) return got;
    if (x.body.score) await keepScore(x.db, x.code, x.body.score);
    const { row, part } = got;
    const on = { id: row.track, title: row.title, artist: row.artist || null, image: row.image || row.cover || null, duration: row.duration || row.length || null,
      ...part, names: parseList(row.names), fans: row.fans, at: x.now };
    await oneSong(x.db, `state = 'played', played = ?, pin = NULL, yes = NULL, no = NULL, start = ?, "end" = ?`)({ ...x, args: [x.now, part.start, part.end] });
    await x.db.prepare("UPDATE rooms SET now = ? WHERE code = ?").bind(JSON.stringify(on), x.code).run();
  },
  async stop(x) {
    if (x.body.score) await keepScore(x.db, x.code, x.body.score);
    await x.db.prepare("UPDATE rooms SET now = NULL WHERE code = ?").bind(x.code).run();
  },
  score: async x => ((await keepScore(x.db, x.code, x.body)) ? null : { error: "Send the song and its votes" }),
  async add(x) {
    const got = await hostSong(x);
    if (got.error) return got;
    await oneSong(x.db, `at = CASE WHEN state = 'waiting' THEN at ELSE ? END, state = 'waiting', played = NULL, pin = ?, start = ?, "end" = ?`)({ ...x, args: [x.now, x.now, got.part.start, got.part.end] });
  },
  pin: x => oneSong(x.db, "pin = ?")({ ...x, args: [x.body.on === false ? null : x.now] }).then(() => null),
  keep: x => oneSong(x.db, "kept = ?")({ ...x, args: [x.body.on === false ? 0 : 1] }).then(() => null),
  back: x => oneSong(x.db, "state = CASE WHEN fans = 0 AND place IS NOT NULL THEN 'offer' ELSE 'waiting' END, played = NULL, kept = 0, pin = NULL")(x).then(() => null),
  async drop(x) {
    const { results: from } = await x.db.prepare("SELECT who FROM room_sends WHERE room = ? AND track = ? LIMIT 2").bind(x.code, x.track).all();
    if (x.body.block === true && from.length === 1) {
      await x.db.prepare("INSERT INTO room_blocks (room, who) VALUES (?, ?) ON CONFLICT DO NOTHING").bind(x.code, from[0].who).run();
    }
    await oneSong(x.db, "state = 'passed', pin = NULL")(x);
  },
  async set(x) {
    const b = x.body, opts = { ...x.room.opts };
    let title = x.room.title;
    if (b.title !== undefined) {
      const t = roomText(b.title, ROOM_TITLE, "title");
      if (t.error) return { error: t.error, field: "title" };
      if (t.value) title = t.value;
    }
    if (roomPer(b.per)) opts.per = b.per;
    if (b.order === "asked" || b.order === "first") opts.order = b.order;
    for (const k of ["names", "next", "votes"]) if (typeof b[k] === "boolean") opts[k] = b[k];
    if (b.color === null || (Number.isInteger(b.color) && b.color >= 0 && b.color < ROOM_COLORS)) opts.color = b.color;
    if (b.clip === null || ROOM_CLIPS.has(b.clip)) opts.clip = b.clip;
    if (ROOM_SKIPS.has(b.skips)) opts.skips = b.skips;
    if (b.startAt === null || roomStart(b.startAt, x.now)) opts.startAt = b.startAt;
    if (typeof b.chat === "string") {   // the host's Twitch channel: the room's screen reads the votes in it too
      const channel = b.chat.trim().toLowerCase();
      if (channel && !/^[a-z0-9_]{2,25}$/.test(channel)) return { error: "That isn't a Twitch channel's name", field: "chat" };
      opts.chat = channel;
    }
    const open = typeof b.open === "boolean" ? (b.open ? 1 : 0) : x.room.open;
    await x.db.prepare("UPDATE rooms SET title = ?, opts = ?, open = ? WHERE code = ?").bind(title, JSON.stringify(opts), open, x.code).run();
  },
  // A fresh start with the same link. Songs on the host's own list go back on offer, the rest go.
  async clear(x) {
    const states = { waiting: ["waiting"], played: ["played"], all: ["waiting", "played", "passed"] }[x.body.what];
    if (!states) return { error: "Say what to clear" };
    const marks = states.map(() => "?").join(", "), at = [x.code, ...states];
    await x.db.batch([
      x.db.prepare(`DELETE FROM room_sends WHERE room = ? AND track IN (SELECT track FROM room_songs WHERE room = ? AND state IN (${marks}))`).bind(x.code, ...at),
      x.db.prepare(`DELETE FROM room_songs WHERE room = ? AND state IN (${marks}) AND place IS NULL`).bind(...at),
      x.db.prepare(`UPDATE room_songs SET state = 'offer', fans = 0, names = NULL, parts = NULL, start = NULL, "end" = NULL, kept = 0, pin = NULL, played = NULL, yes = NULL, no = NULL
        WHERE room = ? AND state IN (${marks}) AND place IS NOT NULL`).bind(...at),
      ...(x.body.what === "waiting" ? [] : [x.db.prepare("UPDATE rooms SET now = NULL WHERE code = ?").bind(x.code)]),
    ]);
  },
  end: x => endRoom(x.db, x.code).then(() => ({ ended: true })),
  // The host keeps the song that's on, whatever the skip votes say (on: false lets the votes count again)
  async veto(x) {
    let on = null;
    try { on = x.room.now ? JSON.parse(x.room.now) : null; } catch (err) { /* nothing on */ }
    if (!on) return { error: "Nothing is playing" };
    on.veto = x.body.on !== false;
    await x.db.prepare("UPDATE rooms SET now = ? WHERE code = ?").bind(JSON.stringify(on), x.code).run();
  },
};

// The preview of a room's link
async function liveCard(db, code) {
  const room = await roomOf(db, code);
  if (!room) return null;
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM room_songs WHERE room = ? AND fans > 0").bind(room.code).first();
  return { type: "website", title: `Send a song: ${room.title}`, description: "Pick a song and the part you want to hear." + (n ? ` ${n} ${n === 1 ? "song" : "songs"} sent so far.` : ""), color: GREEN, hide: true };
}

// ---- Trending: what listeners here play most ------------------------------------------------------
// GET /trending?in=…&span=week|month&at=…: songs ranked by listeners (one a day for a song, see
// POST /seen) over a week (Monday to Sunday, UTC) or a month:
//   in=all           everywhere on Spotiky
//   in=genre:k-pop   on one kind of chart or page (also tag:nightcore, chart:<name>)
//   in=country:ca    by listeners in one country
// with each song's place the period before, the periods that have something to show (the
// history), and the places with something to rank. Plays on the trending pages themselves
// aren't ranked, or the top would keep itself on top.
const TREND_SONGS = 50;
const dayOf = ms => new Date(ms).toISOString().slice(0, 10);
function weekAt(ms) {   // the ISO week a moment falls in: 2026-W50 is December 7 to 13
  const d = new Date(ms);
  const mon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const year = new Date(mon + 3 * DAY).getUTCFullYear();   // a week belongs to the year its Thursday is in
  const jan4 = Date.UTC(year, 0, 4), week1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY;
  const n = Math.round((mon - week1) / (7 * DAY)) + 1;
  return { id: `${year}-W${String(n).padStart(2, "0")}`, from: dayOf(mon), to: dayOf(mon + 6 * DAY), before: mon - 7 * DAY };
}
function monthAt(ms) {
  const d = new Date(ms), y = d.getUTCFullYear(), m = d.getUTCMonth();
  return { id: `${y}-${String(m + 1).padStart(2, "0")}`, from: dayOf(Date.UTC(y, m, 1)), to: dayOf(Date.UTC(y, m + 1, 1) - DAY), before: Date.UTC(y, m - 1, 1) };
}
// A period by its name ("2026-W50", "2026-12"), the one now when there's no name, or null
function periodOf(span, name) {
  if (!name) return (span === "month" ? monthAt : weekAt)(Date.now());
  const w = span === "week" && String(name).match(/^(\d{4})-W(\d{2})$/i), m = span === "month" && String(name).match(/^(\d{4})-(\d{2})$/);
  if (w) {
    const jan4 = Date.UTC(Number(w[1]), 0, 4), week1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY;
    const p = weekAt(week1 + (Number(w[2]) - 1) * 7 * DAY);
    return p.id === `${w[1]}-W${w[2]}` ? p : null;   // a year has 52 or 53 weeks
  }
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? monthAt(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) : null;
}
function trendFilter(where) {
  if (where === "all") return { sql: "p.ctx != 'trending'", args: [] };
  const country = where.match(/^country:([a-z]{2})$/);
  if (country) return { sql: "p.country = ? AND p.ctx != 'trending'", args: [country[1].toUpperCase()] };
  return where.includes(":") && KIND_RE.test(where) ? { sql: "p.ctx = ?", args: [where] } : null;
}

async function trending({ url, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB;
  const where = String(url.searchParams.get("in") || "all").toLowerCase();
  const span = url.searchParams.get("span") === "month" ? "month" : "week";
  const at = span === "month" ? monthAt : weekAt;
  const filter = trendFilter(where), period = periodOf(span, url.searchParams.get("at"));
  if (!filter || !period) return json({ error: "Spotiky has no trending chart like that" }, 400);
  const top = (p, limit) => db.prepare(`SELECT p.track AS id, SUM(p.n) AS listeners FROM play_days p
    WHERE p.day >= ? AND p.day <= ? AND ${filter.sql} GROUP BY p.track ORDER BY listeners DESC, p.track LIMIT ${limit}`).bind(p.from, p.to, ...filter.args).all();
  const lately = dayOf(Date.now() - 35 * DAY);
  const [now, before, days, kinds, countries] = await Promise.all([
    top(period, TREND_SONGS),
    top(at(period.before), 200),
    db.prepare(`SELECT DISTINCT p.day AS day FROM play_days p WHERE ${filter.sql} ORDER BY p.day DESC LIMIT 400`).bind(...filter.args).all(),
    db.prepare("SELECT ctx, SUM(n) AS n FROM play_days WHERE day >= ? AND ctx LIKE '%:%' GROUP BY ctx ORDER BY n DESC, ctx LIMIT 40").bind(lately).all(),
    db.prepare("SELECT country, SUM(n) AS n FROM play_days WHERE day >= ? AND ctx != 'trending' AND country != 'XX' GROUP BY country ORDER BY n DESC, country LIMIT 40").bind(lately).all(),
  ]);
  const found = now.results || [], names = new Map();
  if (found.length) {
    const { results } = await db.prepare(`SELECT id, title, artist FROM songs WHERE id IN (${found.map(() => "?").join(",")})`).bind(...found.map(r => r.id)).all();
    for (const r of results || []) names.set(r.id, r);
  }
  const was = new Map((before.results || []).map((r, i) => [r.id, i + 1]));
  const items = found.map((r, i) => ({ rank: i + 1, id: r.id, title: (names.get(r.id) || {}).title || null, artist: (names.get(r.id) || {}).artist || null,
    listeners: r.listeners, was: was.get(r.id) || null }));
  const periods = [], seenPeriods = new Set();
  for (const d of days.results || []) {
    const p = at(Date.parse(d.day + "T00:00:00Z"));
    if (!seenPeriods.has(p.id) && periods.length < 30) { seenPeriods.add(p.id); periods.push({ id: p.id, from: p.from, to: p.to }); }
  }
  const earlier = periods.find(p => p.from < period.from), later = [...periods].reverse().find(p => p.from > period.from);
  return json({ in: where, span, at: period.id, from: period.from, to: period.to, current: period.id === at(Date.now()).id, items, compared: was.size > 0,
    periods, earlier: earlier ? earlier.id : null, later: later ? later.id : null,
    kinds: (kinds.results || []).map(k => k.ctx), countries: (countries.results || []).map(c => c.country.toLowerCase()) }, 200, { "Cache-Control": "public, max-age=300" });
}

// ---- Song details ------------------------------------------------------------------------

// Up to 8 songs to describe: a song ID, or a playlist's songs (codes looked up)
async function songsFor(itemsOrId, db) {
  const ids = [];
  for (const token of String(itemsOrId).split(",")) {
    if (ids.length >= 8) break;
    const id = token.slice(0, 22);
    if (ID_RE.test(id)) { ids.push(id); continue; }
    const row = await db.prepare("SELECT track FROM song_codes WHERE code = ?").bind(canon(token.replace(/[\d-]+$/, ""))).first();
    if (row) ids.push(row.track);
  }
  return (await Promise.all(ids.map(songInfo))).filter(Boolean);
}

// A song's title and artists. The title comes from Spotify's oEmbed API (the embed page
// stopped carrying a <title>); the artists come from the embed page.
async function songInfo(id) {
  const [oembed, html] = await Promise.all([oembedTitle(id), embedPage(id)]), episode = episodeIn(html);
  if (episode && episode.title) return { title: episode.title, artist: episode.artist };
  const title = oembed || (html && titleIn(html));
  return title ? { title, artist: (html && artistsIn(html)) || null } : null;
}

async function oembedTitle(id) {
  const data = await oembedData(id);
  return data && typeof data.title === "string" && data.title.trim() ? data.title.trim() : null;
}

// Spotify's oEmbed answer for a song or an episode: its title and a 300px cover
async function oembedData(id) {
  for (const type of ["track", "episode"]) {
    try {
      const page = encodeURIComponent(`https://open.spotify.com/${type}/${id}`);
      const res = await fetch(`https://open.spotify.com/oembed?url=${page}`, { headers: { "User-Agent": UA } });
      if (res.ok) return await res.json();
      if (res.status !== 404) return null;
    } catch (err) {
      return null;
    }
  }
  return null;
}

// The public embed page: it carries the preview MP3 and the artists. For an ID that isn't a song's,
// Spotify answers 200 with "Page not found" in the page's data; it may be a podcast episode's.
const NOT_THERE = /"pageProps":\s*\{"status":4\d\d/;
async function embedPage(id) {
  for (const type of ["track", "episode"]) {
    try {
      const res = await fetch(`https://open.spotify.com/embed/${type}/${id}`, { headers: { "User-Agent": UA } });
      const html = res.ok ? await res.text() : null;
      if (html && !NOT_THERE.test(html)) return html;
      if (!html && res.status !== 404) return null;
    } catch (err) {
      return null;
    }
  }
  return null;
}

// ---- Podcasts ----------------------------------------------------------------------------------------
// An episode's ID looks like a song's (22 letters and digits) and never is one, so episodes go
// wherever songs do: links, lists and codes hold the bare ID, and looking it up says which it is
// (kind "episode"). Its "artist" is its podcast's name. Best parts, trending, live rooms and Party
// Mode are for songs; an episode has chapters instead, read from the times in its description.
// Spotify's embed page data for one song or episode
function embedData(html) {
  const m = String(html || "").match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  try { return m ? JSON.parse(m[1]).props.pageProps.state.data.entity || null : null; } catch (err) { return null; }
}
const largest = list => (Array.isArray(list) ? list : []).filter(i => i && SPOTIFY_IMAGE_RE.test(i.url || ""))
  .sort((a, b) => (b.maxWidth || b.width || 0) - (a.maxWidth || a.width || 0))[0] || null;
// The episode an embed page is for, or null when it's a song's page
function episodeIn(html) {
  if (!html || !/"type":\s*"episode"/.test(html)) return null;
  const e = embedData(html);
  if (!e || e.type !== "episode") return null;
  const image = largest(e.relatedEntityCoverArt), show = String(e.relatedEntityUri || "").match(/^spotify:show:([A-Za-z0-9]{22})$/);
  const high = String((e.audioPreview || {}).url || "").match(/\/clip_(\d{1,8})_(\d{1,8})\./);   // Spotify's highlight, in milliseconds, for shows it hosts
  return { title: String(e.name || e.title || "").trim().slice(0, 200) || null, artist: String(e.subtitle || "").trim().slice(0, 200) || null,
    image: image ? image.url : null, duration: Math.round((Number(e.duration) || 0) / 1000) || null, explicit: typeof e.isExplicit === "boolean" ? e.isExplicit : null,
    artistId: null, kind: "episode", show: show ? show[1] : null,
    highlight: high && Number(high[2]) > Number(high[1]) ? { start: Math.round(high[1] / 1000), end: Math.round(high[2] / 1000) } : null };
}

// Chapters from a description, whose lines come run together: "(00:00) - Intro(03:04) - Sponsors",
// "00:00:00 Start00:00:32 Intro". The longest run of three or more rising times, from near the start.
function chaptersIn(text, duration) {
  const s = String(text || ""), found = [];
  for (const m of s.matchAll(/(?<![\d:])[([]?((?:\d{1,2}:)?\d{1,2}:\d{2})[)\]]?(?![\d:])/g)) {
    found.push({ at: m[1].split(":").reduce((n, p) => n * 60 + Number(p), 0), from: m.index, to: m.index + m[0].length });
  }
  let best = [], run = [];
  for (const f of found) {
    if (duration && f.at >= duration) continue;
    run = run.length && f.at > run[run.length - 1].at ? [...run, f] : [f];
    if (run.length > best.length) best = run;
  }
  if (best.length < 3 || best[0].at > 600) return [];
  const usual = [];
  return best.slice(0, 100).map((c, i, all) => {
    const next = all[i + 1];
    let title = s.slice(c.to, next ? next.from : c.to + 400).replace(/[\s\u200b-\u200f\u2060\ufeff]+/g, " ").replace(/^[\s\-–—:|•.]+/, "").replace(/[\s\-–—|•]+$/, "");
    if (!next) {   // after the last one comes the rest of the description
      title = title.split(/https?:|www\.|\blearn more\b|\bdisclaimer\b|\bfollow\b|\bsubscribe\b|\bsponsors?:|\bcredits?:|\bnote:|\bthis is a public episode\b|\s[-–—]{2,}|\s#\w/i)[0]
        .split(/\b[A-Z][A-Z ]{5,}:|(?<=[a-z.!?)])(?=(?:Follow|Thank|Get|Check|Sign|Join|Watch|Listen|Visit|Music|Email|Support|Produced|Links?|Our|If you)\b)/)[0].trim();
      const most = Math.max(40, ...usual);
      if (title.length > most) title = title.slice(0, most).replace(/\s+\S*$/, "") + "…";
    }
    usual.push(title.length);
    return { at: c.at, title: title.slice(0, 140) };
  }).filter(c => c.title);
}

// The description of an episode, whole, from its page's head on open.spotify.com
const episodeText = async id => {
  const m = await headOf(`https://open.spotify.com/episode/${id}`, /<meta name="description" content="([^"]*)"/);
  return m ? entities(m[1]) : null;
};
const EPISODE_KEEP = 7 * DAY;
const episodeWrite = (db, id, chapters, highlight) => db.prepare(`INSERT INTO episodes (id, chapters, high_start, high_end, checked) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT (id) DO UPDATE SET chapters = excluded.chapters, high_start = COALESCE(excluded.high_start, episodes.high_start),
  high_end = COALESCE(excluded.high_end, episodes.high_end), checked = excluded.checked`)
  .bind(id, JSON.stringify(chapters), highlight ? highlight.start : null, highlight ? highlight.end : null, Date.now());

// GET /episode?id=ID → { id, chapters: [{ at, title }], highlight: { start, end } | null }
async function getEpisode({ url, request, env }) {
  if (!env.DB) return notSetUp();
  const db = env.DB, id = String(url.searchParams.get("id") || "");
  if (!ID_RE.test(id)) return json({ error: "That isn't a podcast episode" }, 400);
  const reply = (chapters, highlight) => json({ id, chapters, highlight }, 200, { "Cache-Control": "public, max-age=3600" });
  const kept = await db.prepare("SELECT * FROM episodes WHERE id = ?").bind(id).first();
  const old = kept && [parseList(kept.chapters) || [], kept.high_start != null ? { start: kept.high_start, end: kept.high_end } : null];
  if (kept && Date.now() - kept.checked < EPISODE_KEEP) return reply(...old);
  if (!(await allow(db, "episode:" + (await ipKey(request, env)), 240, HOUR))) {
    return old ? reply(...old) : json({ error: "Too many episodes looked up from here. Try again in a while." }, 429);
  }
  const [html, text] = await Promise.all([embedPage(id), episodeText(id)]);
  const e = episodeIn(html);
  if (!e || text == null) return old ? reply(...old) : json({ error: e || !html ? "Spotify isn't answering right now. Try again in a moment." : "That isn't a podcast episode" }, e || !html ? 502 : 404, NO_STORE);
  const chapters = chaptersIn(text, e.duration);
  await db.batch([songWrite(db, id, e), episodeWrite(db, id, chapters, e.highlight)]);
  return reply(chapters, e.highlight);
}

// A podcast's newest episodes (Spotify's page for it lists about 12, each with its description), or
// just the newest, from its embed page, when that page doesn't say
async function showEpisodes(id) {
  let page = null;
  try {
    const res = await fetch(`https://open.spotify.com/show/${id}`, { headers: { "User-Agent": UA } });
    page = res.ok ? await res.text() : null;
  } catch (err) { /* the embed page, then */ }
  const at = page ? page.indexOf('<script id="initialState"') : -1, from = at < 0 ? -1 : page.indexOf(">", at) + 1;
  try {
    const state = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(page.slice(from, page.indexOf("</script>", from))), c => c.charCodeAt(0))));
    const show = state.entities.items[`spotify:show:${id}`], list = Object.values(show).find(v => v && Array.isArray(v.items) && v.items.some(i => i && i.entity));
    const name = String(show.name || "").slice(0, 200), cover = largest((show.coverArt || {}).sources), episodes = [];
    for (const { entity } of list.items) {
      const e = entity && entity.data, m = String((e && e.uri) || "").match(/^spotify:episode:([A-Za-z0-9]{22})$/);
      if (!m || !e.name || (e.playability && e.playability.playable === false)) continue;
      const image = largest((e.coverArt || {}).sources) || cover, duration = Math.round(((e.duration || {}).totalMilliseconds || 0) / 1000) || null;
      episodes.push({ id: m[1], title: String(e.name).trim().slice(0, 200), artist: name || null, image: image ? image.url : null, duration, kind: "episode",
        chapters: chaptersIn(e.description, duration) });
    }
    if (episodes.length) return { name, image: cover ? { url: cover.url } : null, total: Number(list.totalCount) || episodes.length, episodes };
  } catch (err) { /* a page that doesn't say what it did */ }
  try {
    const res = await fetch(`https://open.spotify.com/embed/show/${id}`, { headers: { "User-Agent": UA } });
    const html = res.ok ? await res.text() : null, e = episodeIn(html), uri = String(((html && embedData(html)) || {}).uri || "").match(/^spotify:episode:([A-Za-z0-9]{22})$/);
    if (e && e.title && uri) return { name: e.artist || "", image: e.image ? { url: e.image } : null, total: null, episodes: [{ id: uri[1], title: e.title, artist: e.artist, image: e.image, duration: e.duration, kind: "episode" }] };
  } catch (err) { /* nothing, then */ }
  return null;
}
async function showList(id, env) {
  const show = await showEpisodes(id);
  if (!show) return json({ error: "Spotify doesn't show this podcast" }, 404);
  if (env.DB) {   // kept, so its episodes' names, covers and chapters come in one answer
    const writes = show.episodes.flatMap(e => [songWrite(env.DB, e.id, e), ...(e.chapters ? [episodeWrite(env.DB, e.id, e.chapters, null)] : [])]);
    await env.DB.batch(writes).catch(async () => { await upgradeDB(env.DB); await env.DB.batch(writes); });
  }
  return json({ type: "show", id, name: show.name, by: "", image: show.image, total: show.total, tracks: show.episodes.map(({ chapters, ...e }) => e) }, 200, { "Cache-Control": "public, max-age=600" });
}

// The title on an embed page, for when oEmbed doesn't answer
function titleIn(html) {
  for (const m of [
    html.match(/<title[^>]*>([^<]+)<\/title>/),
    html.match(/<h1\b[^>]*>(?:\s*<[^>]+>)*\s*([^<]+)</),
    html.match(/<img\b[^>]*\balt="([^"]+?) cover"/),
  ]) {
    if (!m) continue;
    const t = entities(m[1]).replace(/\s*\|\s*Spotify\s*$/i, "").replace(/\s+-\s+song(?: and lyrics)? by\s+.+$/i, "").trim();
    if (t && !/^spotify(?: embed)?$/i.test(t)) return t;
  }
  return null;
}

// A track's length in whole seconds, from the embed page data: "duration" is milliseconds
function durationIn(html) {
  const m = html.match(/"duration(?:_ms)?":\s*(\d{4,8})/);
  if (!m) return null;
  const secs = Math.round(Number(m[1]) / 1000);
  return secs > 0 && secs < 36000 ? secs : null;
}

// Up to three artist names from an embed page: its data's "artists" list, else its artist links
function artistsIn(html) {
  const names = [];
  const add = n => { n = (n || "").trim(); if (n && !names.includes(n) && names.length < 3) names.push(n); };
  const list = html.match(/"artists":\s*\[([^\]]*)\]/);
  if (list) for (const m of list[1].matchAll(/"name":\s*"((?:[^"\\]|\\.)*)"/g)) add(unjson(m[1]));
  if (!names.length) {
    for (const m of html.matchAll(/<a\b[^>]*\bhref="[^"]*\/artist\/[A-Za-z0-9]{22}[^"]*"[^>]*>(?:\s*<[^>]+>)*\s*([^<]+)</g)) add(entities(m[1]));
  }
  if (!names.length) {
    const t = html.match(/<title[^>]*>[^<]*?\s-\s+song(?: and lyrics)? by\s+([^<|]+)/i);
    if (t) add(entities(t[1]));
  }
  return names.length ? names.join(", ") : null;
}

const songLabel = s => `"${s.title}"` + (s.artist ? ` by ${s.artist}` : "");

const unjson = s => { try { return JSON.parse(`"${s}"`); } catch (err) { return s; } };

function entities(s) {
  const cp = n => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");
  return s.replace(/&#x([0-9a-f]+);/gi, (_, h) => cp(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => cp(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

// Common two-character words, so a code that is also a real word says what that word means
let wordsPromise = null;
function loadWords() {
  if (!wordsPromise) {
    wordsPromise = fetch(WORDS_URL, { cf: { cacheTtl: 86400, cacheEverything: true } })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error("words " + r.status))))
      .catch(() => { wordsPromise = null; return {}; });
  }
  return wordsPromise;
}

function wordFor(code, words) {
  return (words && typeof words[code] === "string" && words[code]) || null;
}

// A song's title, artists, cover and length, from its oEmbed answer and its embed page
function factsFrom(oe, html) {
  const episode = episodeIn(html);
  if (episode && episode.title) return { ...episode, image: episode.image || (coverFrom(oe) || {}).url || null };
  if (!html && oe && /\/embed\/episode\//.test(oe.iframe_url || "")) return { title: oe.title, artist: null, image: (coverFrom(oe) || {}).url || null, duration: null, explicit: null, artistId: null, kind: "episode" };
  const title = (oe && typeof oe.title === "string" && oe.title.trim()) || (html && titleIn(html));
  const cover = (html && coverIn(html)) || coverFrom(oe);
  return { title: title || null, artist: (html && artistsIn(html)) || null, image: (cover && cover.url) || null, duration: (html && durationIn(html)) || null,
    explicit: html ? explicitIn(html) : null, artistId: html ? artistIdIn(html) : null };
}
const explicitIn = html => { const m = html.match(/"isExplicit":\s*(true|false)/); return m ? m[1] === "true" : null; };
const artistIdIn = html => { const m = html.match(/spotify:artist:([A-Za-z0-9]{22})/) || html.match(/open\.spotify\.com\/artist\/([A-Za-z0-9]{22})/); return m ? m[1] : null; };
// The same for a song by its ID: what's kept in the table songs, else read from Spotify and kept
async function factsOf(db, id) {
  const known = await db.prepare("SELECT title, artist, image, duration, kind FROM songs WHERE id = ?").bind(id).first();
  if (known && known.title) return known;
  const [oe, html] = await Promise.all([oembedData(id), embedPage(id)]);
  const song = factsFrom(oe, html);
  if (!song.title) return null;
  await keepSong(db, id, song);
  return song;
}

// ---- Previews ----------------------------------------------------------------------------

async function preview(url, env, ctx) {
  const trackId = url.searchParams.get("id");

  if (!trackId || !/^[a-zA-Z0-9]{22}$/.test(trackId)) {
    return json({ error: "Missing or invalid track id" }, 400);
  }

  try {
    const [oe, html] = await Promise.all([oembedData(trackId), embedPage(trackId)]);
    const song = factsFrom(oe, html);   // the playlist maker shows the cover, artist and length beside each song
    if (html == null && !song.title) {
      return json({ error: "Could not load embed page" }, 502);
    }

    let previewUrl = null;
    if (html) {
      const match1 = html.match(/https:\/\/p\.scdn\.co\/mp3-preview\/[a-zA-Z0-9]+/);
      if (match1) previewUrl = match1[0];

      if (!previewUrl) {
        const nextDataMatch = html.match(/"audioPreview":\s*{\s*"url":\s*"([^"]+)"/);
        if (nextDataMatch) previewUrl = nextDataMatch[1];
      }
    }

    if (song.title && env && env.DB) {   // kept, so the next list with this song gets it in one answer (GET /songs)
      const kept = keepSong(env.DB, trackId, song).catch(err => console.log("Couldn't keep a song: " + err));
      if (ctx && ctx.waitUntil) ctx.waitUntil(kept); else await kept;
    }
    return json({
      preview_url: previewUrl,
      name: song.title,
      artist: song.artist,
      image: song.image,
      duration: song.duration,
      explicit: song.explicit,
      artistId: song.artistId,
      ...(song.kind ? { kind: song.kind } : {}),
      source: previewUrl ? "embed" : null,
    });
  } catch (err) {
    return json({ error: "Server error", details: err.message }, 500);
  }
}

// ---- spotiky.com: pages with link previews ----------------------------------------------------
// The Worker also runs in front of GitHub Pages on spotiky.com (the route in wrangler.jsonc).
// GitHub Pages answers every page address (/track/ID$13-44, /夜光83-105, /playlist/5mh夜歌, /@name)
// with 404.html, which is the page itself sent with status 404, and Discord, iMessage,
// WhatsApp, Slack and X show no preview for a 404. So for those addresses the Worker sends the
// same page with status 200, with the song's title, artist, cover and clip times in its <head>.
// Everything else (the home page, collection.js, the resume and site folders) passes straight
// through, and if anything here fails, the request goes on to GitHub Pages as if the Worker
// weren't there.
//
// What Discord shows for spotiky.com/track/ID$13-44:
//   Spotiky                        site name (from the oEmbed answer below)
//   The Weeknd                     artist, linked to their Spotify page
//   Blinding Lights                song title, linked to the Spotiky page
//   Clip 0:13–0:44 · 夜光 · 🌃💡    the times, then the song's codes
//   [cover]                        640px cover art; the stripe beside it takes the cover's color

const SITE = "https://spotiky.com";
const SITE_HOSTS = new Set(["spotiky.com", "www.spotiky.com", "open.spotiky.com"]);
const GREEN = "#1DB954";
const GONE = { gone: true };   // a playlist its owner deleted
// Preview fetchers get the whole card; a person opening the page waits no longer than PERSON_WAIT
const PREVIEW_BOTS = /bot|crawl|spider|preview|externalhit|facebot|whatsapp|telegram|slack|discord|skype|teams|linkedin|embedly|iframely|pinterest|snapchat|kakao|line\/|mastodon|http\.rb|bluesky|cardyb|curl|wget|python|go-http|okhttp|java\//i;
const BOT_WAIT = 4000, PERSON_WAIT = 700;   // milliseconds; Discord gives a whole preview 10 seconds
const MAKER_CARD = { type: "website", title: "Make a playlist on Spotiky", description: "Line up songs and clips, then share them as one link." };
const ACCOUNT_CARD = { type: "website", title: "Your Spotiky collection", description: "Your playlists, the codes you named and your clips." };
const CHARTS_CARD = { type: "website", title: "Spotiky charts", description: "The songs everyone's playing, each at its best part." };
const LIVE_CARD = { type: "website", title: "Spotiky Live: your crowd sends the songs", description: "Open a room and share its link or QR code. People send songs, each from the part they want to hear." };
const TRENDING_CARD = { type: "website", title: "Trending on Spotiky", description: "The songs listeners here played most, each at its best part." };
// The collection page's sleeve colors, so a playlist's preview matches its sleeve
const SLEEVES = ["#2b4c7e", "#7a2e3b", "#1f5c4a", "#5b3a82", "#b8532c", "#233d3f", "#8a6d1f", "#2f2f2f", "#3e5f8a", "#6b4f3a", "#1d4b2c", "#4a2545"];
// …and their record labels, the color of a profile's picture
const RECORD_LABELS = ["#f2c14e", "#f4d6c6", "#ece5cf", "#f0a6c8", "#1d1d1d", "#9ed9c9", "#f7f0dc", "#e2533d", "#e7eef6", "#e8c27a", "#d9f27a", "#ffb38a"];
const hashOf = s => { let x = 2166136261; for (const c of String(s)) x = Math.imul(x ^ c.codePointAt(0), 16777619); return x >>> 0; };

// Links as the page reads them (index.html): a time is 83, 1:23, 1.23 or 1:02:03, and a clip
// adds "-end". Codes take their times right after the code: /夜光83-105, /track/夜光1:23-1:45
const TIME = String.raw`\d+(?:[.:,]\d+)*`;
const RANGE = String.raw`(${TIME})(?:-[$.]?(${TIME}))?`;
const RANGE_RE = new RegExp(String.raw`(?:\$|[?&]t=|^\.)` + RANGE, "i");     // …$83  …&t=1:23  ID.83
const TRAILING_RE = new RegExp(String.raw`\.` + RANGE + String.raw`\/?$`);    // …?si=abc.83
const CODE_RANGE_RE = new RegExp(String.raw`^(?:\$|[?&]t=|\.)?` + RANGE, "i");
const CODE_CHARS = String.raw`\p{Script=Han}\p{Script=Egyptian_Hieroglyphs}\p{Emoji_Presentation}`;
const CODE_IN_PATH_RE = new RegExp(String.raw`^\/(?:track\/)?([${CODE_CHARS}]+)(.*)$`, "u");
const CODE_START_RE = new RegExp(String.raw`^([${CODE_CHARS}]+)`, "u");
const PLAYLIST_LINK_RE = /^(?=[0-9a-hjkmnp-tv-z]{0,12}[0-9])([0-9a-hjkmnp-tv-z]{3,13})(?=$|-|[^\x00-\x7F])(.*)$/iu;

// GitHub Pages tells caches to keep the page for ten minutes, so a push can hide behind that
// cache for ten minutes. A throwaway query on the subrequest keeps it out of the cache; the
// browser never sees it.
const fresh = request => {
  const u = new URL(request.url);
  u.searchParams.set("_", Date.now().toString(36));
  return fetch(new Request(u.toString(), request));
};
// Every page is the one app page, so GitHub Pages is asked for it at "/" rather than at the page's
// own address. A folder of data files at that address would otherwise answer instead: charts/
// holds index.json, which GitHub Pages serves as the folder's page, and /charts redirects to it.
const appPage = request => fresh(new Request(new URL("/", request.url).toString(), request));

// ---- Party Mode's link preview ------------------------------------------------------------------------
// spotiky.com/party/<playlist ID>?n=150&c=22 shows "2,500 songs? Here's 58 minutes of the good parts."
// with a picture of that line (/party/<ID>/card.png), set by the Worker itself in Archivo: the letters
// the picture needs are drawn once, by dev/codedata/build_card_font.py, into CARD_FONT, and set here
// into a PNG of 16 shades between two colors of the room posters. It's 600×315, the size apps show
// large, because a bigger one takes more of the Worker's time than its plan gives a request. Only the
// numbers come from the address; the playlist's name and size are Spotify's.
const PARTY_CARD = { type: "website", title: "Party Mode: the good parts of a long playlist",
  description: "Paste a Spotify playlist. Spotiky makes a short mix of its best parts: shuffled, no song twice, ready for a party. No account needed." };
const PARTY_CLIPS = [15, 22, 30], PARTY_CLIPS_DEFAULT = 150, CLIP_GAP = 1.2;   // seconds between clips, as the room's player goes from one to the next
const CARD_FONT = /*CARD_FONT*/;
const POSTER_PAIRS = [["#1b3fa8", "#ffd9e8"], ["#f2b632", "#23160a"], ["#0e5c46", "#f7e3b1"], ["#b52a1a", "#ffe9cf"], ["#5a2a83", "#ffc94d"], ["#f4a3bd", "#4b0f2b"],
  ["#0b5f73", "#c9f5e4"], ["#2a2a72", "#ff9b71"], ["#9fd3c7", "#15323a"], ["#ff8a3c", "#2b1055"], ["#6e1626", "#f6c9b0"], ["#d6e264", "#1c3324"]];   // live.js's POSTERS
const posterOf = text => [...String(text)].reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)) >>> 0, 7) % POSTER_PAIRS.length;   // live.js's colorOf

const songCount = n => (n === 1 ? "1 song" : `${n.toLocaleString("en-US")} songs`);
// 58 minutes, 1 hour, 2½ hours
function partyLength(minutes) {
  if (minutes < 100) return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  const halves = Math.round(minutes / 30), whole = Math.floor(halves / 2), half = halves % 2 ? "½" : "";
  return `${whole}${half} ${whole === 1 && !half ? "hour" : "hours"}`;
}
function partyShape(n, c, total) {
  const clip = PARTY_CLIPS.includes(Number(c)) ? Number(c) : 22, asked = Number(n);
  const clips = Math.max(1, Math.min(Number.isInteger(asked) && asked > 0 ? asked : PARTY_CLIPS_DEFAULT, total || PARTY_CLIPS_DEFAULT, ROOM_SONGS));
  return { clips, clip, minutes: Math.max(1, Math.round(clips * (clip + CLIP_GAP) / 60)) };
}
const partyLine = (total, minutes) => `${songCount(total)}? Here’s ${partyLength(minutes)} of the good parts.`;

// The playlist's name, and as many of its songs as Party Mode can read without a paste: all of them
// (3,000 at most) when the Web API reads it, else the embed page's first 100. So the card never says
// more than the mix is made from.
async function partyFacts(id, env, request) {
  const kept = env.DB ? await env.DB.prepare("SELECT name, total FROM lists WHERE id = ?").bind(id).first().catch(() => null) : null;
  if (kept && kept.total) return { name: kept.name || "", total: Math.min(kept.total, API_MOST) };
  if (!apiOff(env) && env.DB && request) {
    const res = await apiPlaylist({ url: new URL(`${SITE}/spotify/playlist?id=${id}`), request, env }).catch(() => null);
    const d = res && res.ok ? await res.json() : null;
    if (d && d.total) return { name: d.name || "", total: Math.min(d.total, API_MOST) };
  }
  const e = await embedEntity("playlist", id);
  if (!e) return null;
  const list = spotifyListReply("playlist", id, e);
  return list.tracks.length ? { name: list.name, total: list.tracks.length } : null;
}
async function partyCard(route, env, request) {
  const facts = await partyFacts(route.id, env, request);
  if (!facts) return null;
  const { clips, clip, minutes } = partyShape(route.n, route.c, facts.total), line = partyLine(facts.total, minutes);
  return {
    type: "music.playlist",
    title: line,
    description: `${facts.name ? facts.name + ": " : ""}${clips} ${clips === 1 ? "clip" : "clips"} of ${clip} seconds, shuffled, no song twice. Play it at your party, or make your own mix.`,
    image: { url: `${SITE}/party/${route.id}/card.png?n=${clips}&c=${clip}`, width: CARD_W, height: CARD_H, alt: line },
    color: POSTER_PAIRS[posterOf(route.id)][0],
  };
}

// GET spotiky.com/party/<ID>/card.png?n=150&c=22
async function partyImage(id, url, env, ctx, request) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = new Request(`${SITE}/party/${id}/card.png?n=${Number(url.searchParams.get("n")) || 0}&c=${Number(url.searchParams.get("c")) || 0}`);
  const hit = cache && (await cache.match(key).catch(() => null));
  if (hit) return hit;
  const facts = await partyFacts(id, env, request);
  if (!facts) return new Response("There's no such playlist", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const { clips, clip, minutes } = partyShape(url.searchParams.get("n"), url.searchParams.get("c"), facts.total);
  const png = await partyPicture({ total: facts.total, minutes, clips, clip, name: facts.name, color: posterOf(id) });
  const res = new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" } });
  if (cache) {
    const put = cache.put(key, res.clone()).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(put);
  }
  return res;
}

// The picture: the question big, the answer under it, the playlist's name and the clips at the foot
const CARD_W = 600, CARD_H = 315, CARD_EDGE = 32;
let cardSizes = null;   // CARD_FONT's letters, each as its own 16 shades a pixel, unpacked once
async function cardLetters() {
  if (cardSizes) return cardSizes;
  const out = {};
  for (const [name, size] of Object.entries(CARD_FONT.sizes)) {
    const packed = await zlibThrough(Uint8Array.from(atob(size.alpha), c => c.charCodeAt(0)), new DecompressionStream("deflate"));
    const glyphs = {};
    for (const [c, g] of Object.entries(size.glyphs)) {
      const [, , , w, h, from] = g, ink = new Uint8Array(w * h);
      for (let i = 0; i < ink.length; i++) ink[i] = (packed[(from + i) >> 1] >> ((from + i) & 1 ? 0 : 4)) & 15;
      glyphs[c] = [...g.slice(0, 5), ink];
    }
    out[name] = { ...size, glyphs };
  }
  return (cardSizes = out);
}
const widthIn = (size, text) => [...text].reduce((w, c) => w + (size.glyphs[c] ? size.glyphs[c][0] : 0), 0);
const canSet = (size, text) => [...text].every(c => size.glyphs[c]);
function setLine(pixels, size, text, x, baseline) {
  for (const c of text) {
    const g = size.glyphs[c];
    if (!g) continue;
    const [advance, left, above, w, h, ink] = g;
    const x0 = Math.round(x + left), y0 = baseline - above, from = Math.max(0, -x0), to = Math.min(w, CARD_W - x0);
    for (let row = 0; row < h; row++) {
      const y = y0 + row;
      if (y < 0 || y >= CARD_H) continue;
      const line = y * CARD_W + x0, at = row * w;
      for (let col = from; col < to; col++) {
        const v = ink[at + col];
        if (v > pixels[line + col]) pixels[line + col] = v;
      }
    }
    x += advance;
  }
}
// Words into lines no wider than width
function wrapped(size, text, width) {
  const lines = [];
  for (const word of text.split(" ")) {
    const last = lines.length ? lines[lines.length - 1] : null;
    if (last !== null && widthIn(size, last + " " + word) <= width) lines[lines.length - 1] = last + " " + word;
    else lines.push(word);
  }
  return lines;
}
// …as even as the same number of lines allows, so a word isn't left alone on the last line
function balanced(size, text, width) {
  const lines = wrapped(size, text, width);
  if (lines.length < 2) return lines;
  let lo = widthIn(size, text) / lines.length, hi = width;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (wrapped(size, text, mid).length > lines.length) lo = mid; else hi = mid;
  }
  return wrapped(size, text, hi);
}
function cutTo(size, text, width) {   // with an ellipsis when it's too wide
  if (widthIn(size, text) <= width) return text;
  let t = text;
  while (t && widthIn(size, t + "…") > width) t = t.slice(0, -1);
  return t.trimEnd() + "…";
}

async function partyPicture({ total, minutes, clips, clip, name, color }) {
  const { xl, l, m } = await cardLetters(), room = CARD_W - 2 * CARD_EDGE;
  const pixels = new Uint8Array(CARD_W * CARD_H);
  const ask = `${songCount(total)}?`, big = widthIn(xl, ask) <= room ? xl : l;
  const y = CARD_EDGE + big.cap, under = y + big.descent + 6 + l.cap;
  setLine(pixels, big, ask, CARD_EDGE, y);
  balanced(l, `Here’s ${partyLength(minutes)} of the good parts.`, room).slice(0, 3).forEach((line, i) => setLine(pixels, l, line, CARD_EDGE, under + i * Math.round(l.px * 1.04)));
  const foot = `${clips.toLocaleString("en-US")} ${clips === 1 ? "clip" : "clips"} of ${clip} seconds · spotiky.com/party`;
  const footAt = CARD_H - CARD_EDGE;
  setLine(pixels, m, cutTo(m, foot, room), CARD_EDGE, footAt);
  if (name && canSet(m, name)) setLine(pixels, m, cutTo(m, name, room), CARD_EDGE, footAt - Math.round(m.px * 1.3));
  const [ground, ink] = POSTER_PAIRS[color].map(hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
  const palette = Array.from({ length: 16 }, (_, k) => ground.map((g, i) => Math.round(g + (ink[i] - g) * k / 15)));
  return png16(CARD_W, CARD_H, pixels, palette);
}

// A PNG of 16 colors, four bits a pixel
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) crc = CRC_TABLE[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return out;
}
const zlibThrough = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
async function png16(width, height, pixels, palette) {
  const rowBytes = Math.ceil(width / 2), raw = new Uint8Array((rowBytes + 1) * height);   // each row: filter type 0, then the pixels
  for (let y = 0; y < height; y++) {
    let o = y * (rowBytes + 1) + 1;
    const p = y * width;
    for (let x = 0; x < width; x += 2) raw[o++] = (pixels[p + x] << 4) | (x + 1 < width ? pixels[p + x + 1] : 0);
  }
  const head = new Uint8Array(13), view = new DataView(head.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  head[8] = 4;   // bits a pixel
  head[9] = 3;   // colors from the palette
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), pngChunk("IHDR", head), pngChunk("PLTE", Uint8Array.from(palette.flat())),
    pngChunk("IDAT", await zlibThrough(raw, new CompressionStream("deflate"))), pngChunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function site(request, env, ctx, url) {
  if (ctx && ctx.passThroughOnException) ctx.passThroughOnException();   // an error here still shows the page
  if (url.hostname !== "spotiky.com") return Response.redirect(SITE + url.pathname + url.search, 301);
  if (url.pathname === "/oembed") return oembedFor(url, env);
  if (url.pathname === "/spotify/callback") {   // back from linking a Spotify account
    return spotifyCallback(request, env, url).catch(() => Response.redirect(`${SITE}/account?spotify=failed#profile`, 302));
  }
  const art = (request.method === "GET" || request.method === "HEAD") && url.pathname.match(/^\/party\/([A-Za-z0-9]{22})\/card\.png$/);
  if (art) return partyImage(art[1], url, env, ctx, request);
  const route = (request.method === "GET" || request.method === "HEAD") && pageRoute(url);
  if (!route) return fresh(request);
  try {
    const bot = PREVIEW_BOTS.test(request.headers.get("User-Agent") || "");
    const card = previewFor(route, env, request).catch(() => undefined);
    if (ctx && ctx.waitUntil) ctx.waitUntil(card);   // it finishes, and fills the caches, after a timed-out page has gone out
    const [page, found] = await Promise.all([
      appPage(request.method === "HEAD" ? new Request(request, { method: "GET" }) : request),
      within(card, bot ? BOT_WAIT : PERSON_WAIT),
    ]);
    if (found && found.moved) return Response.redirect(`${SITE}/@${found.moved}`, 302);   // a profile's old handle
    return await withCard(page, found === undefined ? fallbackCard(route) : found, request, url);
  } catch (err) {
    return appPage(request);
  }
}

// Resolves to what the promise gives, or undefined once ms have gone by
const within = (promise, ms) => new Promise(resolve => {
  const timer = setTimeout(() => resolve(undefined), ms);
  promise.then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(undefined); });
});

// Which page an address is, read the way index.html reads it; null for everything else
function pageRoute(url) {
  const path = decodeSafe(url.pathname);
  const full = path + decodeSafe(url.search);   // a time can sit in the query: /track/ID?si=abc&t=1:23
  if (/^\/account\/?$/i.test(path)) return { kind: "page", card: ACCOUNT_CARD };
  const at = path.match(/^\/@([a-z0-9._]{3,20})\/?$/i);
  if (at) return { kind: "profile", handle: at[1].toLowerCase() };
  if (/^\/charts\/?$/i.test(path)) return { kind: "page", card: CHARTS_CARD };
  if (/^\/charts\/trending(\/|$)/i.test(path)) return { kind: "page", card: TRENDING_CARD };
  const genre = path.match(/^\/charts\/genre\/([a-z0-9-]{1,40})(?:\/(world|[a-z]{2})(?:\/([a-z0-9-]{2,30}))?)?\/?$/i);
  if (genre && genre[2] && GENRES.has(genre[1].toLowerCase())) {
    const g = GENRES.get(genre[1].toLowerCase()), place = genre[2].toLowerCase(), defs = genreDefs(place, g), def = defs.find(d => d.slug === (genre[3] || "").toLowerCase());
    if (defs.length) return genre[3] && !def ? null : { kind: "place", place, genre: g, def: def || null };
  }
  if (genre && itunesGenre(genre[1].toLowerCase())) return { kind: "genre", genre: itunesGenre(genre[1].toLowerCase()), country: (genre[2] || "").toLowerCase() };
  const tagged = path.match(/^\/charts\/(?:tag|genre)\/([^/]{1,120})\/?$/i);   // /charts/genre/<not an Apple genre> is a tag too
  if (tagged) {
    const tag = genreTag(tagged[1].replace(/\+/g, " "));
    return tag ? { kind: "tag", tag } : null;
  }
  const real = path.match(/^\/charts\/(world|[a-z]{2})(?:\/([a-z0-9-]{2,30}))?\/?$/i);
  if (real && CHART_PLACES.has(real[1].toLowerCase())) {
    const place = real[1].toLowerCase(), def = chartsOf(place).find(d => d.slug === (real[2] || "").toLowerCase());
    return real[2] && !def ? null : { kind: "place", place, def: def || null };
  }
  const chart = path.match(/^\/charts\/([a-z0-9-]{1,80})\/?$/);
  if (chart) return { kind: "chart", slug: chart[1] };
  if (/^\/live\/?$/i.test(path)) return { kind: "page", card: LIVE_CARD };
  if (/^\/party\/?$/i.test(path)) return { kind: "page", card: PARTY_CARD };
  const party = path.match(/^\/party\/([A-Za-z0-9]{22})\/?$/);
  if (party) return { kind: "party", id: party[1], n: url.searchParams.get("n"), c: url.searchParams.get("c") };
  const live = path.match(/^\/live\/([0-9a-z]{4,6})(?:\/screen)?\/?$/i);
  if (live) return { kind: "live", code: live[1].toLowerCase() };
  const album = path.match(/^\/(album|artist|show)\/([a-zA-Z0-9]{22})\/?$/);   // open.spotify.com/album/ID with f→k
  if (album) return { kind: "spotify", type: album[1], id: album[2] };
  const pl = path.match(/^\/playlist(?:\/(.*))?$/i);
  if (pl) {
    const list = (pl[1] || "").replace(/\/+$/, "");
    if (!list) return { kind: "page", card: MAKER_CARD };
    if (/^[a-zA-Z0-9]{22}$/.test(list)) return { kind: "spotify", type: "playlist", id: list };   // a Spotify playlist's own ID
    const link = list.match(PLAYLIST_LINK_RE);
    if (link) return { kind: "list", id: link[1].toLowerCase(), label: link[2] };
    const pieces = listPieces(list);
    return pieces.length ? { kind: "items", pieces } : null;
  }
  const coded = stripVS(full).match(CODE_IN_PATH_RE);
  if (coded) return { kind: "code", code: coded[1], ...codeRangeIn(coded[2]) };
  const track = full.match(/^\/(track|episode)\/([a-zA-Z0-9]{22})/);
  if (track) return { kind: "track", id: track[2], episode: track[1] === "episode", ...rangeIn(full.slice(track[0].length)) };
  // The oldest links: spotiky.com/?track=ID&t=83
  const old = path === "/" && url.searchParams.get("track");
  const oldId = old && (old.match(/(?:track[/:])([a-zA-Z0-9]{22})/) || old.match(/^([a-zA-Z0-9]{22})$/));
  if (oldId) return { kind: "track", id: oldId[1], ...rangeIn("&t=" + (url.searchParams.get("t") || "0")) };
  return null;
}

function rangeIn(rest) {
  const m = rest.match(RANGE_RE) || rest.match(TRAILING_RE);
  return m ? { start: m[1], end: m[2] || null } : { start: null, end: null };
}

function codeRangeIn(rest) {
  const m = String(rest).match(CODE_RANGE_RE);
  return m ? { start: m[1], end: m[2] || null } : { start: null, end: null };
}

// A playlist link's songs: ID1$83,夜光1:23-1:45,ID3. A piece that's only a time, like the
// "23" in 夜光1,23, is a decimal comma, not a new song.
function listPieces(list) {
  const out = [];
  for (const piece of list.split(",")) {
    if (!piece) continue;
    if (out.length && /^[\d.:,\-$]{1,12}$/.test(piece)) out[out.length - 1] += "," + piece;
    else out.push(piece);
  }
  return out;
}

// The card for a page: an object, null when there's no such code or playlist, or GONE
async function previewFor(route, env, request) {
  const db = env.DB;
  if (route.kind === "page") return route.card;
  if (route.kind === "track") return trackCard(route, null, db);
  if (route.kind === "spotify") return spotifyListCard(route);
  if (route.kind === "party") return partyCard(route, env, request);
  if (route.kind === "chart") return chartCard(route.slug);
  if (route.kind === "place") return placeCard(route, env.DB);
  if (route.kind === "genre" || route.kind === "tag") return genreCard(route, db);
  if (!db) throw new Error("No database");
  if (route.kind === "code") {
    const id = await trackForCode(db, route.code);
    return id ? trackCard({ ...route, id }, route.code, db) : null;
  }
  if (route.kind === "profile") return profileCard(db, route.handle);
  if (route.kind === "live") return liveCard(db, route.code);
  if (route.kind === "list") {
    const row = await db.prepare(`SELECT p.items AS items, p.labels AS labels, s.deleted AS deleted
      FROM playlists p LEFT JOIN shelf s ON s.id = p.id WHERE p.id = ?`).bind(route.id).first();
    if (!row) return null;
    if (row.deleted) return GONE;
    let stored = {};
    try { stored = JSON.parse(row.labels) || {}; } catch (err) { /* no labels to show */ }
    return playlistCard(row.items.split(","), db, listName(stored, route.label), hashOf(route.id));
  }
  return playlistCard(route.pieces, db, null, hashOf(route.pieces.join(",")));
}

async function trackCard({ id, start, end, episode }, linkCode, db) {
  const [song, codes] = await Promise.all([songDetails(id), db ? songCodesFor(db, id).catch(() => []) : []]);
  const shown = [];
  for (const c of [linkCode, ...codes]) if (c && !shown.some(s => canon(s) === canon(c))) shown.push(c);
  const description = [clipText(start, end), ...shown].join(" · ");
  if (!song) return { type: episode ? "website" : "music.song", title: `Play this ${episode ? "episode" : "song"} on Spotiky`, description, color: GREEN };
  return {
    type: song.kind === "episode" ? "website" : "music.song",
    title: song.title,
    description,
    author: song.artist ? { name: song.artist, url: song.artistUrl } : null,
    image: song.image ? { ...song.image, alt: `Cover art for ${song.title}` } : null,
    color: song.color || GREEN,
  };
}

// The first three songs by name, the first cover, and the sleeve color
async function playlistCard(pieces, db, name, seed) {
  const n = pieces.length;
  const songsWord = `${n} ${n === 1 ? "song" : "songs"}`;
  const ids = await Promise.all(pieces.slice(0, 3).map(p => trackOf(p, db).catch(() => null)));
  const named = (await Promise.all(ids.map(id => (id ? songDetails(id) : null)))).filter(Boolean);
  const cover = named.find(s => s.image);
  const more = n - named.length;
  return {
    type: "music.playlist",
    title: name || "A Spotiky playlist",
    description: named.length ? named.map(s => s.title).join(" · ") + (more > 0 ? ` + ${more} more` : "") : `${songsWord} that play one after another`,
    author: { name: `Playlist · ${songsWord}` },
    image: cover ? { ...cover.image, alt: `Cover art for ${cover.title}` } : null,
    color: brighten(SLEEVES[seed % SLEEVES.length]),
  };
}

// A public profile: its name and bio, how many playlists, and the cover of the first song on the
// first one. A private profile has no card (its page stays a 404, like no profile at all). A
// handle its owner moved away from sends people to the new one.
async function profileCard(db, handle) {
  const row = await db.prepare("SELECT owner, handle, name, bio, public, created FROM profiles WHERE handle = ?").bind(handle).first();
  if (!row) {
    const moved = await db.prepare(`SELECT p.handle AS handle FROM old_handles o JOIN profiles p ON p.owner = o.owner
      WHERE o.handle = ? AND o.until > ? AND p.public = 1`).bind(handle, Date.now()).first();
    return moved ? { moved: moved.handle } : null;
  }
  if (!row.public) return null;
  const lists = await profileLists(db, row.owner);
  const n = lists.length;
  const first = n ? await trackOf(lists[0].items.split(",")[0], db).catch(() => null) : null;
  const song = first ? await songDetails(first) : null;
  const count = `${n} ${n === 1 ? "playlist" : "playlists"}`;
  return {
    type: "profile",
    title: row.name ? `${row.name} (@${row.handle})` : `@${row.handle}`,
    description: row.bio || `${count} on Spotiky`,
    author: { name: `@${row.handle} · ${count}` },
    image: song && song.image ? { ...song.image, alt: `Cover art for ${song.title}` } : null,
    color: brighten(RECORD_LABELS[hashOf(row.created || row.handle) % RECORD_LABELS.length]),   // the label on their picture
  };
}

// While the song details are still on their way, a card that needs none of them
// spotiky.com/playlist/<Spotify ID> and /album/<ID>: a Spotify playlist or album, each song at its best part
async function spotifyListCard({ type, id }) {
  if (type === "show") {
    const show = await showEpisodes(id);
    return show && { type: "website", title: show.name || "A podcast", description: ["Its newest episodes, from any moment", show.episodes[0].title].join(" · "),
      image: show.image ? { ...show.image, alt: `Cover of ${show.name || "the podcast"}` } : null, color: GREEN };
  }
  const e = await embedEntity(type, id);
  if (!e) return null;
  const list = spotifyListReply(type, id, e);
  const n = list.tracks.length;
  const first = list.tracks.slice(0, 3).map(t => t.title).filter(Boolean).join(", ");
  return {
    type: { album: "music.album", artist: "profile" }[type] || "music.playlist",
    title: list.name ? `${list.name}, the best parts` : "The best parts of a Spotify " + type,
    description: [`${type === "artist" ? "Top " : ""}${n} ${n === 1 ? "song" : "songs"}, each at its best part`, first].filter(Boolean).join(" · "),
    image: list.image ? { ...list.image, alt: `${type === "artist" ? "Photo" : "Cover"} of ${list.name || "the " + type}` } : null,
    color: GREEN,
  };
}

// spotiky.com/charts/<country> and /charts/<country>/<chart>: the chart as last read, its top three named
async function placeCard({ place, def, genre = null }, db) {
  const where = CHART_PLACES.get(place), defs = genre ? genreDefs(place, genre) : chartsOf(place), show = def || defs[0];
  const kept = async d => (db ? db.prepare("SELECT * FROM charts WHERE key = ? AND items IS NOT NULL").bind(d.key || `${place}:${d.slug}`).first().catch(() => null) : null);
  let row = show.slice ? null : await kept(show);
  if (genre && !row && !def) for (const d of defs.filter(x => x.itunes || x.picks).slice(0, 2)) row = row || await kept(d);
  const top = row && row.items ? JSON.parse(row.items).slice(0, 3).map((s, i) => `${i + 1}. ${s.title} – ${s.artist}`).join("\n") : "";
  return {
    type: "music.playlist",
    title: genre ? `${genre.name}${def && !def.all ? `: ${def.name}` : ""}, ${place === "world" ? "worldwide" : where}` : def ? `${def.name}, ${place === "world" ? "worldwide" : where}` : place === "world" ? "The world’s charts" : `The charts in ${/^(United|Netherlands|Philippines|Czech R|Dominican R)/.test(where) ? "the " : ""}${where}`,
    description: text(top, 300) || defs.filter(d => !d.of && !d.all).map(d => d.name).join(" · "),
    image: row && row.cover ? { url: row.cover, alt: "Cover of the number one song" } : null,
    color: GREEN,
  };
}

// spotiky.com/charts/<slug>: the chart's own file, served with the site
async function chartCard(slug) {
  const res = await fetch(`${SITE}/charts/${slug}.json?_=${Date.now().toString(36)}`);
  if (!res.ok) return null;
  const chart = await res.json().catch(() => null);
  if (!chart || typeof chart.title !== "string") return null;
  const songs = Array.isArray(chart.items) ? chart.items : [];
  const top = songs.slice(0, 3).map(s => s && s.title).filter(Boolean).join(", ");
  const cover = songs[0] && ID_RE.test(songs[0].id || "") ? await songDetails(songs[0].id).catch(() => null) : null;
  return {
    type: "music.playlist",
    title: text(chart.title, 120),
    description: text(chart.blurb || "", 160) || [`${songs.length} songs, each at its best part`, top].filter(Boolean).join(" · "),
    image: cover && cover.image ? { ...cover.image, alt: `Cover art for ${cover.title}` } : null,
    color: GREEN,
  };
}

// spotiky.com/charts/genre/<genre>/<country> and /charts/tag/<tag>: the chart as it was last built
const countryName = code => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()); } catch (err) { return code.toUpperCase(); } };
function genreTitle(route) {
  if (route.kind === "tag") return `Top ${route.tag} songs`;
  return `Top ${route.genre[1]} songs` + (route.country ? ` in ${countryName(route.country)}` : "");
}
async function genreCard(route, db) {
  const key = route.kind === "tag" ? "tag:" + route.tag : route.country ? `itunes:${route.genre[0]}:${route.country}` : null;
  const row = key && db ? await db.prepare("SELECT * FROM genre_charts WHERE key = ?").bind(key).first() : null;
  if (!row) return fallbackCard(route);
  const items = JSON.parse(row.items);
  const cover = items[0] ? await songDetails(items[0].id).catch(() => null) : null;
  const what = route.kind === "tag" ? `${items.length} songs Last.fm listeners tag ${row.name}` : `${items.length} songs from today’s iTunes chart`;
  return {
    type: "music.playlist",
    title: `${route.kind === "tag" ? `Top ${row.name} songs` : genreTitle(route)}, the best parts`,
    description: [`${what}, each at its best part`, items.slice(0, 3).map(i => i.title).join(", ")].filter(Boolean).join(" · "),
    image: cover && cover.image ? { ...cover.image, alt: `Cover art for ${cover.title}` } : null,
    color: GREEN,
  };
}

function fallbackCard(route) {
  if (route.kind === "page") return route.card;
  if (route.kind === "tag") return { type: "music.playlist", title: `${genreTitle(route)}, the best parts`, description: "The songs Last.fm listeners tag this genre most, each at its best part.", color: GREEN };
  if (route.kind === "genre") return { type: "music.playlist", title: `${genreTitle(route)}, the best parts`, description: "Today’s iTunes chart for the genre, each song at its best part.", color: GREEN };
  if (route.kind === "spotify") return { type: "music.playlist", title: `The best parts of a Spotify ${route.type}`, description: "Each song plays from its best part.", color: GREEN };
  if (route.kind === "chart") return { type: "music.playlist", title: "A Spotiky chart", description: "The songs everyone's playing, each at its best part.", color: GREEN };
  if (route.kind === "live") return { type: "website", title: "Send a song", description: "Pick a song and the part you want to hear.", color: GREEN, hide: true };
  if (route.kind === "party") return { type: "music.playlist", title: "A long playlist? Here are the good parts.", description: "A short mix of a Spotify playlist's best parts: shuffled, no song twice.", color: GREEN };
  if (route.kind === "profile") return { type: "profile", title: `@${route.handle} on Spotiky`, description: "Playlists and clips on Spotiky.", color: GREEN };
  if (route.kind === "track" || route.kind === "code") {
    return { type: route.episode ? "website" : "music.song", title: `Play this ${route.episode ? "episode" : "song"} on Spotiky`, description: [clipText(route.start, route.end), route.code].filter(Boolean).join(" · "), color: GREEN };
  }
  return { type: "music.playlist", title: "A Spotiky playlist", description: "Songs and clips that play one after another.", color: GREEN };
}

// The playlist's name as its link shows it: the label of the link's kind, else the one its
// owner typed, else emoji, Chinese, English, hieroglyphs. Typed names keep their quotes.
function listName(stored, urlLabel) {
  const typed = Array.isArray(stored._typed) ? stored._typed : [];
  const has = k => k && stored[k] && typeof stored[k].code === "string" && stored[k].code;
  const kind = [labelKind(String(urlLabel || "").replace(/^-/, "")), ...typed, "em", "zh", "en", "eg"].find(has);
  if (!kind) return null;
  return typed.includes(kind) ? `“${stored[kind].code}”` : stored[kind].code;
}

function labelKind(s) {
  if (!s) return null;
  if (/\p{Script=Han}/u.test(s)) return "zh";
  if (/\p{Script=Egyptian_Hieroglyphs}/u.test(s)) return "eg";
  if (/\p{Emoji_Presentation}/u.test(s)) return "em";
  return /^[a-z]/i.test(s) ? "en" : null;
}

async function trackOf(piece, db) {
  const id = piece.match(/^[a-zA-Z0-9]{22}/);
  if (id) return id[0];
  const code = stripVS(piece).match(CODE_START_RE);
  return code && db ? trackForCode(db, code[1]) : null;
}

async function trackForCode(db, code) {
  const row = await db.prepare("SELECT track FROM song_codes WHERE code = ?").bind(canon(code)).first();
  return row ? row.track : null;
}

// A song's Chinese and emoji codes. Hieroglyphs are left out: many phones can't show them.
async function songCodesFor(db, id) {
  const { results } = await db.prepare("SELECT code, script FROM song_codes WHERE track = ? AND script IN ('zh', 'em')").bind(id).all();
  return ["zh", "em"].map(s => (results.find(r => r.script === s) || {}).code).filter(Boolean);
}

// "Clip 0:13–0:44", "Starts at 1:23" or "Full song"
function clipText(start, end) {
  const s = start ? parseTime(start) : 0;
  const e = end != null && end !== "" ? parseTime(end) : null;
  if (e != null && e > s) return `Clip ${formatTime(s)}–${formatTime(e)}`;
  return s > 0 ? `Starts at ${formatTime(s)}` : "Full song";
}

// The page's own time reading: 83, 1:23, 1.23, 1:02:03 -> seconds
function parseTime(t) {
  if (!t) return 0;
  t = String(t).trim().replace(",", ".").replace(/^(?:\$|[?&]?t=)/i, "");
  if (t.includes(":")) {
    const parts = t.split(":").map(p => parseFloat(p) || 0);
    if (parts.length === 2) return Math.floor(parts[0] * 60 + parts[1]);
    if (parts.length === 3) return Math.floor(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  if (t.includes(".")) {
    const [m, s] = t.split(".").map(p => parseFloat(p) || 0);
    return Math.floor(m * 60 + s);
  }
  return parseInt(t, 10) || 0;
}

function formatTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60;
  const s = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

function decodeSafe(s) {
  try { return decodeURIComponent(s); } catch (err) { return s; }
}

// Song details for previews, kept an hour in this Worker's memory and a week in Cloudflare's
// cache, so Discord's two fetches (the page, then its oEmbed) ask Spotify once
const songMemo = new Map();
function songDetails(id) {
  const hit = songMemo.get(id);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.value;
  const entry = { at: Date.now(), ttl: HOUR, value: cachedSong(id).catch(() => null) };
  entry.value.then(song => { if (!song) entry.ttl = MINUTE; });   // try Spotify again soon
  songMemo.set(id, entry);
  if (songMemo.size > 500) songMemo.delete(songMemo.keys().next().value);
  return entry.value;
}

async function cachedSong(id) {
  const cache = typeof caches !== "undefined" && caches.default;
  const key = `${SITE}/.song/${id}`;
  const kept = cache && (await cache.match(key).catch(() => null));
  if (kept) return kept.json();
  const song = await songFromSpotify(id);
  if (song && cache) {
    await cache.put(key, new Response(JSON.stringify(song), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=604800" },
    })).catch(() => {});
  }
  return song;
}

async function songFromSpotify(id) {
  const [oe, html] = await Promise.all([oembedData(id), embedPage(id)]), episode = episodeIn(html);
  if (episode && episode.title) {
    return { title: episode.title, artist: episode.artist, artistUrl: episode.show ? `https://open.spotify.com/show/${episode.show}` : null,
      image: episode.image ? { url: episode.image } : coverFrom(oe), color: colorIn(html) || null, kind: "episode" };
  }
  const title = (oe && typeof oe.title === "string" && oe.title.trim()) || (html && titleIn(html));
  if (!title) return null;
  return {
    title,
    artist: (html && artistsIn(html)) || null,
    artistUrl: (html && artistUrlIn(html)) || null,
    image: (html && coverIn(html)) || coverFrom(oe),
    color: (html && colorIn(html)) || null,
  };
}

// The largest cover on the embed page: its data lists 64, 300 and 640px sizes
function coverIn(html) {
  const at = html.indexOf('"coverArt"');
  const list = at >= 0 && html.slice(at, at + 3000).match(/"sources":\s*\[([^\]]*)\]/);
  if (!list) return null;
  let best = null;
  for (const item of list[1].split("}")) {
    const url = item.match(/"url":\s*"(https:[^"]+)"/);
    const width = Number((item.match(/"width":\s*(\d+)/) || [])[1]) || 0;
    const height = Number((item.match(/"height":\s*(\d+)/) || [])[1]) || 0;
    if (url && (!best || width > best.width)) best = { url: unjson(url[1]), width, height };
  }
  if (!best) return null;
  return best.width && best.height ? best : { url: best.url };
}

// oEmbed's 300px cover, swapped for the 640px one when it's a standard Spotify cover address
function coverFrom(oe) {
  const url = oe && typeof oe.thumbnail_url === "string" && /^https:\/\//.test(oe.thumbnail_url) ? oe.thumbnail_url : null;
  if (!url) return null;
  if (url.includes("ab67616d00001e02")) return { url: url.replace("ab67616d00001e02", "ab67616d0000b273"), width: 640, height: 640 };
  const width = Number(oe.thumbnail_width) || 0, height = Number(oe.thumbnail_height) || 0;
  return width && height ? { url, width, height } : { url };
}

function artistUrlIn(html) {
  const list = html.match(/"artists":\s*\[([^\]]*)\]/);
  const m = (list && list[1].match(/spotify:artist:([A-Za-z0-9]{22})/)) || html.match(/\/artist\/([A-Za-z0-9]{22})/);
  return m ? `https://open.spotify.com/artist/${m[1]}` : null;
}

// The color Spotify picked from the cover (not its grey stand-in), made light enough to see
function colorIn(html) {
  const m = html.match(/"colorDark":\s*\{\s*"hex":\s*"(#[0-9A-Fa-f]{6})"\s*(?:,\s*"isFallback":\s*(true|false))?/);
  return m && m[2] !== "true" ? brighten(m[1]) : null;
}

// The same hue, raised to half lightness when darker (and brought down to 0.65 when much lighter,
// like a profile's pale record label), so the stripe beside a preview shows on Discord's dark and
// light themes alike
function brighten(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (l >= 0.5 && l <= 0.65) return hex.toLowerCase();
  const goal = l < 0.5 ? 0.5 : 0.65;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  const c = (1 - Math.abs(2 * goal - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = goal - c / 2;
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = v => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${to(r1)}${to(g1)}${to(b1)}`;
}

// GitHub Pages' answer with the card in its <head> and status 200 (410 for a deleted playlist;
// a code or playlist that doesn't exist keeps its 404)
async function withCard(page, card, request, url) {
  const ours = (page.status === 404 || page.status === 200) && /text\/html/i.test(page.headers.get("Content-Type") || "");
  if (!ours) return page;
  if (card === null) {   // the address names nothing (a chart or profile that isn't there): the page, as a 404
    return new Response(request.method === "HEAD" ? null : page.body, { status: 404, headers: page.headers });
  }
  if (card === GONE) return new Response(page.body, { status: 410, headers: page.headers });
  const html = await page.text();
  const headers = new Headers(page.headers);
  for (const h of ["Content-Length", "Content-Encoding", "ETag", "Last-Modified"]) headers.delete(h);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-cache");
  const body = withHead(html, previewHead(card, SITE + url.pathname + url.search));
  return new Response(request.method === "HEAD" ? null : body, { status: 200, headers });
}

function previewHead(card, pageUrl) {
  const tags = [
    ["property", "og:site_name", "Spotiky"],
    ["property", "og:type", card.type || "website"],
    ["property", "og:url", pageUrl],
    ["property", "og:title", card.title],
    ["property", "og:description", card.description],
    ["name", "description", card.description],
  ];
  if (card.image) {
    tags.push(["property", "og:image", card.image.url]);
    if (card.image.width && card.image.height) tags.push(["property", "og:image:width", card.image.width], ["property", "og:image:height", card.image.height]);
    tags.push(["property", "og:image:alt", card.image.alt]);
  }
  if (card.hide) tags.push(["name", "robots", "noindex"]);   // for whoever has the link, not for search engines
  tags.push(["name", "twitter:card", card.image ? "summary_large_image" : "summary"]);
  tags.push(["name", "theme-color", card.color || GREEN]);
  const lines = tags.filter(t => t[2] != null && t[2] !== "").map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escAttr(value)}">`);
  // Discord takes the artist line and the linked site name from this
  lines.push(`<link rel="alternate" type="application/json+oembed" href="${escAttr(`${SITE}/oembed?url=${encodeURIComponent(pageUrl)}`)}">`);
  return { title: /Spotiky/.test(card.title) ? card.title : `${card.title} · Spotiky`, lines };
}

// Swaps the page's own preview tags (made for the home page) for the card's
function withHead(html, { title, lines }) {
  const end = html.search(/<\/head>/i);
  if (end < 0) return html;
  let top = html.slice(0, end)
    .replace(/[ \t]*<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*|theme-color|description)"[^>]*>[ \t]*(?:\r?\n)?/gi, "")
    .replace(/[ \t]*<link\b[^>]*application\/json\+oembed[^>]*>[ \t]*(?:\r?\n)?/gi, "");
  const block = lines.map(l => `  ${l}\n`).join("");
  const t = top.match(/<title>[\s\S]*?<\/title>[ \t]*(?:\r?\n)?/i);
  if (t) {
    top = top.slice(0, t.index) + `<title>${escText(title)}</title>\n` + block + top.slice(t.index + t[0].length);
  } else {
    const h = top.match(/<head\b[^>]*>(?:\r?\n)?/i);
    const at = h ? h.index + h[0].length : top.length;
    top = top.slice(0, at) + `  <title>${escText(title)}</title>\n` + block + top.slice(at);
  }
  return top + html.slice(end);
}

const escText = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const escAttr = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// GET spotiky.com/oembed?url=<a Spotiky page>: Discord reads the artist line and the linked
// site name from here; Slack takes the cover from it too
// A Spotify song link answers too: the page asks for a song's name this way
function spotifyRoute(page) {
  const m = page.hostname === "open.spotify.com" && page.pathname.match(/^\/track\/([a-zA-Z0-9]{22})\/?$/);
  return m ? { kind: "track", id: m[1], start: null, end: null } : null;
}

async function oembedFor(url, env) {
  let page = null;
  try { page = new URL(url.searchParams.get("url") || ""); } catch (err) { /* not an address */ }
  const route = page && (SITE_HOSTS.has(page.hostname) ? pageRoute(page) : spotifyRoute(page));
  const found = route ? await within(previewFor(route, env), BOT_WAIT) : null;
  const card = found === undefined ? fallbackCard(route) : found;
  if (!card || card === GONE || card.moved) return json({ error: "No preview for that address" }, 404);
  const out = { version: "1.0", type: "link", provider_name: "Spotiky", provider_url: SITE, title: card.title };
  if (card.author) {
    out.author_name = card.author.name;
    if (card.author.url) out.author_url = card.author.url;
  }
  if (card.image && card.image.width && card.image.height) {
    Object.assign(out, { thumbnail_url: card.image.url, thumbnail_width: card.image.width, thumbnail_height: card.image.height });
  }
  return json(out, 200, { "Cache-Control": "public, max-age=3600" });
}

// ---- Helpers -------------------------------------------------------------------------------

function text(value, max) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

const isConflict = err => /UNIQUE|constraint/i.test(String(err && err.message));

function base32(bytes) {
  let out = "", n = 0, bits = 0;
  for (const b of bytes) {
    n = (n << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ID_ALPHABET[(n >> bits) & 31];
    }
    n &= (1 << bits) - 1;
  }
  return bits ? out + ID_ALPHABET[(n << (5 - bits)) & 31] : out;
}

// A playlist's fingerprint: SHA-256 of its songs, written with the 32 ID characters
async function fingerprint(s) {
  return base32(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
}

async function sha256hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// HMAC with the PEPPER secret, so stored hashes are useless without it
let hmacKey = null, hmacFor = null;
async function keyed(env, s) {
  if (!env.PEPPER) return sha256hex(s);   // only rate-limit keys get here; accounts require the pepper
  if (hmacFor !== env.PEPPER) {
    hmacKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.PEPPER), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    hmacFor = env.PEPPER;
  }
  const sig = await crypto.subtle.sign("HMAC", hmacKey, new TextEncoder().encode(s));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomId(len) {
  return [...crypto.getRandomValues(new Uint8Array(len))].map(b => ID_ALPHABET[b & 31]).join("");
}

function sixDigits() {
  const limit = 4294000000;   // the largest multiple of a million below 2^32, so every code is equally likely
  let n;
  do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= limit);
  return String(n % 1000000).padStart(6, "0");
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      ...extraHeaders,
    },
  });
}
