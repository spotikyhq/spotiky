// Party Mode (spotiky.com/party): a long playlist in, a short mix of its best parts out. live.js loads
// this file (with party-core.js, which does the mixing) for two pages, and shares its helpers:
//   /party                 a box for a playlist's link, or for song links pasted from Spotify
//   /party/<playlist ID>   the mix. ?s=<seed>&n=<clips>&c=<seconds> make it again exactly, with
//                          &flat=1 (no energy curve), &clean=1, &a=<songs an artist>, &b=<songs an album>
// The songs come from Spotify's Web API by way of the Worker (the whole list), else the playlist's
// embed page (its first 100), else a paste. The page always says which it has, and how many of the
// list's songs that is. Starting the party opens a Spotiky Live room with the mix as its list.
(() => {
  'use strict';
  const L = window.SpotikyLive, P = window.PartyCore;
  const { root, tt, button, anchor, set, cover, choice, poster, paint, colorOf, qrPicture, player, bestPart, keepFor, kept, ROOMS_KEY, wait, NO_NET, typeReady, calm } = L;
  const at = decodeSafe(location.pathname).match(/^\/party(?:\/([A-Za-z0-9]{22}))?\/?$/i) || [];
  const LIST = at[1] || null;
  const query = new URLSearchParams(location.search);
  const ID22 = /^[A-Za-z0-9]{22}$/;
  const CLIPS = [15, 22, 30], MOST = 500, FIRST = 150;   // clips in a mix at most (a room's songs), and to start with
  const int = (v, lo, hi) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
  const nf = n => Number(n || 0).toLocaleString(lang);

  // ---- Words ----------------------------------------------------------------------------------------
  // In the visitor's language, joining index.html's (English, es, pt, fr, de, it, tr, id, hi, ja, ko)
  const PARTY_WORDS = [
    ["Party Mode", "Modo fiesta", "Modo festa", "Mode soirée", "Partymodus", "Modalità festa", "Parti modu", "Mode pesta", "पार्टी मोड", "パーティーモード", "파티 모드"],
    ["Paste a playlist. Get the good parts.", "Pega una playlist. Llévate lo mejor.", "Cole uma playlist. Fique com as melhores partes.", "Collez une playlist. Gardez le meilleur.", "Playlist einfügen. Die besten Stellen kriegen.", "Incolla una playlist. Tieni il meglio.", "Bir çalma listesi yapıştır. En güzel yerlerini al.", "Tempel playlist. Dapatkan bagian terbaiknya.", "प्लेलिस्ट चिपकाएँ। बेहतरीन हिस्से पाएँ।", "プレイリストを貼るだけ。いいところだけが残る。", "플레이리스트를 붙여 넣으면 좋은 부분만 남아요."],
    ["A long playlist in, a short mix of its best parts out: shuffled, no song twice, from all over the list. Play it at the party, and guests ask for songs or vote to skip one from their phones.",
      "Entra una playlist larga y sale una mezcla corta con sus mejores partes: aleatoria, sin canciones repetidas y de toda la lista. Ponla en la fiesta y los invitados piden canciones o votan para saltar una desde el móvil.",
      "Entra uma playlist longa e sai uma mistura curta com as melhores partes: embaralhada, sem música repetida, de todo canto da lista. Toque na festa, e os convidados pedem músicas ou votam para pular uma pelo celular.",
      "Une longue playlist en entrée, un mix court de ses meilleurs passages en sortie : mélangé, sans doublon, pris dans toute la liste. Lancez-le à la soirée : les invités demandent des titres ou votent pour en passer un depuis leur téléphone.",
      "Rein kommt eine lange Playlist, raus ein kurzer Mix ihrer besten Stellen: gemischt, kein Song doppelt, aus der ganzen Liste. Spiel ihn auf der Party ab, und die Gäste wünschen sich Songs oder stimmen am Handy fürs Überspringen.",
      "Entra una playlist lunga, esce un mix breve delle sue parti migliori: mescolato, nessun brano due volte, preso da tutta la lista. Mettilo alla festa: gli ospiti chiedono brani o votano per saltarne uno dal telefono.",
      "Uzun bir çalma listesi girer, en güzel yerlerinden kısa bir karışım çıkar: karışık, hiçbir şarkı iki kez yok, listenin her yerinden. Partide çal; misafirler telefonlarından şarkı ister ya da geçmek için oy verir.",
      "Masukkan playlist panjang, keluar campuran singkat dari bagian terbaiknya: diacak, tanpa lagu dobel, dari seluruh daftar. Putar di pesta, dan tamu bisa minta lagu atau memilih untuk melewati lagu dari ponsel mereka.",
      "लंबी प्लेलिस्ट डालिए, उसके बेहतरीन हिस्सों का छोटा मिक्स पाइए: शफ़ल किया हुआ, कोई गाना दो बार नहीं, पूरी सूची में से। पार्टी में चलाइए, और मेहमान अपने फ़ोन से गाने माँग सकते हैं या किसी गाने को छोड़ने के लिए वोट कर सकते हैं।",
      "長いプレイリストから、いいところだけの短いミックスを作ります。シャッフルして、同じ曲は二度なし、リスト全体から選びます。パーティーで流せば、ゲストはスマホから曲をリクエストしたり、スキップに投票したりできます。",
      "긴 플레이리스트를 넣으면 좋은 부분만 담은 짧은 믹스가 나와요. 셔플하고, 같은 곡은 두 번 없이, 목록 전체에서 골라요. 파티에서 틀면 손님들이 폰으로 곡을 신청하거나 건너뛰기에 투표할 수 있어요."],
    ["A Spotify playlist link", "Un enlace de una playlist de Spotify", "Um link de playlist do Spotify", "Un lien de playlist Spotify", "Ein Spotify-Playlist-Link", "Un link a una playlist di Spotify", "Bir Spotify çalma listesi bağlantısı", "Tautan playlist Spotify", "Spotify प्लेलिस्ट का लिंक", "Spotifyのプレイリストのリンク", "Spotify 플레이리스트 링크"],
    ["Make the mix", "Hacer la mezcla", "Fazer a mistura", "Faire le mix", "Mix machen", "Fai il mix", "Karışımı yap", "Buat campurannya", "मिक्स बनाएँ", "ミックスを作る", "믹스 만들기"],
    ["In Spotify, open the playlist, tap ⋯ or Share, then Copy link.", "En Spotify, abre la playlist, toca ⋯ o Compartir y luego Copiar enlace.", "No Spotify, abra a playlist, toque em ⋯ ou Compartilhar e depois em Copiar link.", "Dans Spotify, ouvrez la playlist, touchez ⋯ ou Partager, puis Copier le lien.", "Öffne die Playlist in Spotify, tippe auf ⋯ oder Teilen und dann auf Link kopieren.", "In Spotify apri la playlist, tocca ⋯ o Condividi, poi Copia link.", "Spotify’da çalma listesini aç, ⋯ veya Paylaş’a, sonra Bağlantıyı kopyala’ya dokun.", "Di Spotify, buka playlist-nya, ketuk ⋯ atau Bagikan, lalu Salin link.", "Spotify में प्लेलिस्ट खोलें, ⋯ या शेयर पर टैप करें, फिर लिंक कॉपी करें।", "Spotifyでプレイリストを開き、⋯ か共有をタップして、リンクをコピー。", "Spotify에서 플레이리스트를 열고 ⋯ 또는 공유를 누른 뒤 링크 복사를 누르세요."],
    ["No account needed, and free.", "Gratis y sin cuenta.", "Grátis e sem conta.", "Gratuit, sans compte.", "Kostenlos, ohne Konto.", "Gratis e senza account.", "Ücretsiz, hesap gerekmez.", "Gratis, tanpa akun.", "मुफ़्त, बिना अकाउंट के।", "無料、アカウント不要。", "무료이고 계정이 필요 없어요."],
    ["Paste song links instead", "Mejor pega enlaces de canciones", "Prefiro colar links de músicas", "Coller plutôt des liens de titres", "Lieber Song-Links einfügen", "Incolla invece link di brani", "Onun yerine şarkı bağlantıları yapıştır", "Tempel tautan lagu saja", "इसके बजाय गानों के लिंक चिपकाएँ", "曲のリンクを貼る", "대신 곡 링크 붙여넣기"],
    ["Song links, as many as you like", "Enlaces de canciones, todos los que quieras", "Links de músicas, quantos quiser", "Des liens de titres, autant que vous voulez", "Song-Links, so viele du willst", "Link di brani, quanti ne vuoi", "Şarkı bağlantıları, istediğin kadar", "Tautan lagu, sebanyak yang kamu mau", "गानों के लिंक, जितने चाहें", "曲のリンク、いくつでも", "곡 링크, 원하는 만큼"],
    ["Mix these songs", "Mezclar estas canciones", "Misturar estas músicas", "Mixer ces titres", "Diese Songs mixen", "Mescola questi brani", "Bu şarkıları karıştır", "Campur lagu-lagu ini", "इन गानों का मिक्स बनाएँ", "この曲でミックスを作る", "이 곡들로 믹스 만들기"],
    ["That isn’t a link to a Spotify playlist.", "Ese enlace no es de una playlist de Spotify.", "Esse link não é de uma playlist do Spotify.", "Ce lien ne mène pas à une playlist Spotify.", "Das ist kein Link zu einer Spotify-Playlist.", "Questo non è il link di una playlist di Spotify.", "Bu bir Spotify çalma listesi bağlantısı değil.", "Itu bukan tautan playlist Spotify.", "यह Spotify प्लेलिस्ट का लिंक नहीं है।", "Spotifyのプレイリストのリンクではありません。", "Spotify 플레이리스트 링크가 아니에요."],
    ["No song links in that.", "Ahí no hay enlaces de canciones.", "Não tem links de músicas aí.", "Aucun lien de titre là-dedans.", "Da sind keine Song-Links drin.", "Lì non ci sono link di brani.", "Bunda şarkı bağlantısı yok.", "Tidak ada tautan lagu di situ.", "इसमें गानों के लिंक नहीं हैं।", "曲のリンクが見つかりません。", "곡 링크가 없어요."],
    ["Reading the playlist…", "Leyendo la playlist…", "Lendo a playlist…", "Lecture de la playlist…", "Playlist wird gelesen…", "Lettura della playlist…", "Çalma listesi okunuyor…", "Membaca playlist…", "प्लेलिस्ट पढ़ रहे हैं…", "プレイリストを読み込み中…", "플레이리스트를 읽는 중…"],
    ["Spotify doesn’t show this playlist. Is it public?", "Spotify no muestra esta playlist. ¿Es pública?", "O Spotify não mostra esta playlist. Ela é pública?", "Spotify ne montre pas cette playlist. Est-elle publique ?", "Spotify zeigt diese Playlist nicht. Ist sie öffentlich?", "Spotify non mostra questa playlist. È pubblica?", "Spotify bu çalma listesini göstermiyor. Herkese açık mı?", "Spotify tidak menampilkan playlist ini. Apakah publik?", "Spotify यह प्लेलिस्ट नहीं दिखा रहा। क्या यह पब्लिक है?", "Spotifyにこのプレイリストが表示されません。公開になっていますか？", "Spotify에서 이 플레이리스트가 보이지 않아요. 공개 상태인가요?"],
    ["{0} songs?", "¿{0} canciones?", "{0} músicas?", "{0} titres ?", "{0} Songs?", "{0} brani?", "{0} şarkı mı?", "{0} lagu?", "{0} गाने?", "{0}曲？", "{0}곡?"],
    ["Here’s {0} of the good parts.", "Aquí tienes {0} de lo mejor.", "Aqui estão {0} com as melhores partes.", "Voici {0} des meilleurs moments.", "Hier sind {0} mit den besten Stellen.", "Ecco {0} delle parti migliori.", "İşte en güzel yerlerinden {0}.", "Ini {0} bagian terbaiknya.", "ये रहे सबसे अच्छे हिस्सों के {0}।", "いいところだけ、{0}。", "좋은 부분만 {0}."],
    ["{0} minutes", "{0} minutos", "{0} minutos", "{0} minutes", "{0} Minuten", "{0} minuti", "{0} dakika", "{0} menit", "{0} मिनट", "{0}分", "{0}분"],
    ["1 minute", "1 minuto", "1 minuto", "1 minute", "1 Minute", "1 minuto", "1 dakika", "1 menit", "1 मिनट", "1分", "1분"],
    ["1 hour", "1 hora", "1 hora", "1 heure", "1 Stunde", "1 ora", "1 saat", "1 jam", "1 घंटा", "1時間", "1시간"],
    ["{0} hours", "{0} horas", "{0} horas", "{0} heures", "{0} Stunden", "{0} ore", "{0} saat", "{0} jam", "{0} घंटे", "{0}時間", "{0}시간"],
    ["1½ hours", "1 hora y media", "1 hora e meia", "1 heure et demie", "1½ Stunden", "1 ora e mezza", "1,5 saat", "1,5 jam", "डेढ़ घंटा", "1時間半", "1시간 반"],
    ["{0}½ hours", "{0} horas y media", "{0} horas e meia", "{0} heures et demie", "{0}½ Stunden", "{0} ore e mezza", "{0},5 saat", "{0},5 jam", "{0}½ घंटे", "{0}時間半", "{0}시간 반"],
    ["From Spotify: all {0} songs", "De Spotify: las {0} canciones", "Do Spotify: todas as {0} músicas", "Depuis Spotify : les {0} titres", "Von Spotify: alle {0} Songs", "Da Spotify: tutti i {0} brani", "Spotify’dan: {0} şarkının hepsi", "Dari Spotify: semua {0} lagu", "Spotify से: सभी {0} गाने", "Spotifyから：全{0}曲", "Spotify에서: {0}곡 전부"],
    ["Reading it from Spotify: {0} of {1} songs", "Leyendo de Spotify: {0} de {1} canciones", "Lendo do Spotify: {0} de {1} músicas", "Lecture depuis Spotify : {0} titres sur {1}", "Wird von Spotify gelesen: {0} von {1} Songs", "Lettura da Spotify: {0} brani su {1}", "Spotify’dan okunuyor: {1} şarkının {0} tanesi", "Membaca dari Spotify: {0} dari {1} lagu", "Spotify से पढ़ रहे हैं: {1} में से {0} गाने", "Spotifyから読み込み中：{1}曲中{0}曲", "Spotify에서 읽는 중: {1}곡 중 {0}곡"],
    ["From Spotify: the first {0} of {1} songs", "De Spotify: las primeras {0} de {1} canciones", "Do Spotify: as primeiras {0} de {1} músicas", "Depuis Spotify : les {0} premiers titres sur {1}", "Von Spotify: die ersten {0} von {1} Songs", "Da Spotify: i primi {0} brani su {1}", "Spotify’dan: {1} şarkının ilk {0} tanesi", "Dari Spotify: {0} lagu pertama dari {1}", "Spotify से: {1} में से पहले {0} गाने", "Spotifyから：{1}曲中の最初の{0}曲", "Spotify에서: {1}곡 중 처음 {0}곡"],
    ["Shuffling as we learn the list", "Mezclando a medida que llega la lista", "Embaralhando conforme a lista chega", "Mélange au fur et à mesure que la liste arrive", "Wird gemischt, während die Liste ankommt", "Mescolo man mano che arriva la lista", "Liste geldikçe karıştırılıyor", "Diacak sambil daftarnya dibaca", "सूची आते-आते मिलाई जा रही है", "リストを読みながらシャッフル中", "목록을 읽으면서 섞는 중"],
    ["From Spotify: {0} of {1} songs. Spotify stopped answering.", "De Spotify: {0} de {1} canciones. Spotify dejó de responder.", "Do Spotify: {0} de {1} músicas. O Spotify parou de responder.", "Depuis Spotify : {0} titres sur {1}. Spotify ne répond plus.", "Von Spotify: {0} von {1} Songs. Spotify antwortet nicht mehr.", "Da Spotify: {0} brani su {1}. Spotify ha smesso di rispondere.", "Spotify’dan: {1} şarkının {0} tanesi. Spotify yanıt vermeyi bıraktı.", "Dari Spotify: {0} dari {1} lagu. Spotify berhenti menjawab.", "Spotify से: {1} में से {0} गाने। Spotify ने जवाब देना बंद कर दिया।", "Spotifyから：{1}曲中{0}曲。Spotifyからの応答が止まりました。", "Spotify에서: {1}곡 중 {0}곡. Spotify가 응답을 멈췄어요."],
    ["Try the rest again", "Intentar otra vez con el resto", "Tentar o resto de novo", "Réessayer pour le reste", "Den Rest noch mal versuchen", "Riprova con il resto", "Kalanı yeniden dene", "Coba sisanya lagi", "बाकी फिर से आज़माएँ", "残りをもう一度読む", "나머지 다시 시도"],
    ["From Spotify’s player: the first {0} of {1} songs", "Del reproductor de Spotify: las primeras {0} de {1} canciones", "Do player do Spotify: as primeiras {0} de {1} músicas", "Du lecteur Spotify : les {0} premiers titres sur {1}", "Aus dem Spotify-Player: die ersten {0} von {1} Songs", "Dal player di Spotify: i primi {0} brani su {1}", "Spotify oynatıcısından: {1} şarkının ilk {0} tanesi", "Dari pemutar Spotify: {0} lagu pertama dari {1}", "Spotify प्लेयर से: {1} में से पहले {0} गाने", "Spotifyのプレーヤーから：{1}曲中の最初の{0}曲", "Spotify 플레이어에서: {1}곡 중 처음 {0}곡"],
    ["From Spotify’s player: all {0} songs", "Del reproductor de Spotify: las {0} canciones", "Do player do Spotify: todas as {0} músicas", "Du lecteur Spotify : les {0} titres", "Aus dem Spotify-Player: alle {0} Songs", "Dal player di Spotify: tutti i {0} brani", "Spotify oynatıcısından: {0} şarkının hepsi", "Dari pemutar Spotify: semua {0} lagu", "Spotify प्लेयर से: सभी {0} गाने", "Spotifyのプレーヤーから：全{0}曲", "Spotify 플레이어에서: {0}곡 전부"],
    ["Pasted: {0} songs", "Pegadas: {0} canciones", "Coladas: {0} músicas", "Collés : {0} titres", "Eingefügt: {0} Songs", "Incollati: {0} brani", "Yapıştırılan: {0} şarkı", "Ditempel: {0} lagu", "चिपकाए गए: {0} गाने", "貼り付け：{0}曲", "붙여넣음: {0}곡"],
    ["Pasted: {0} of the playlist’s {1} songs", "Pegadas: {0} de las {1} canciones de la playlist", "Coladas: {0} das {1} músicas da playlist", "Collés : {0} des {1} titres de la playlist", "Eingefügt: {0} der {1} Songs der Playlist", "Incollati: {0} dei {1} brani della playlist", "Yapıştırılan: çalma listesindeki {1} şarkının {0} tanesi", "Ditempel: {0} dari {1} lagu di playlist", "चिपकाए गए: प्लेलिस्ट के {1} में से {0} गाने", "貼り付け：プレイリスト{1}曲中{0}曲", "붙여넣음: 플레이리스트 {1}곡 중 {0}곡"],
    ["Looking up the songs: {0} of {1}", "Buscando las canciones: {0} de {1}", "Buscando as músicas: {0} de {1}", "Recherche des titres : {0} sur {1}", "Songs werden nachgeschlagen: {0} von {1}", "Cerco i brani: {0} su {1}", "Şarkılara bakılıyor: {1} şarkının {0} tanesi", "Mencari lagunya: {0} dari {1}", "गाने ढूँढ रहे हैं: {1} में से {0}", "曲を調べています：{1}曲中{0}曲", "곡 정보를 찾는 중: {1}곡 중 {0}곡"],
    ["Paste the rest", "Pega el resto", "Cole o resto", "Collez le reste", "Füge den Rest ein", "Incolla il resto", "Kalanını yapıştır", "Tempel sisanya", "बाकी चिपकाएँ", "残りを貼り付ける", "나머지 붙여넣기"],
    ["Spotify shows apps only the first 100 songs of its own playlists.", "De sus propias playlists, Spotify solo muestra a las apps las primeras 100 canciones.", "Das playlists dele, o Spotify só mostra para apps as primeiras 100 músicas.", "Pour ses propres playlists, Spotify ne montre aux applis que les 100 premiers titres.", "Von seinen eigenen Playlists zeigt Spotify Apps nur die ersten 100 Songs.", "Delle sue playlist, Spotify mostra alle app solo i primi 100 brani.", "Spotify kendi çalma listelerinin yalnızca ilk 100 şarkısını uygulamalara gösteriyor.", "Untuk playlist buatannya sendiri, Spotify hanya menunjukkan 100 lagu pertama ke aplikasi.", "अपनी प्लेलिस्ट के लिए Spotify ऐप्स को सिर्फ़ पहले 100 गाने दिखाता है।", "Spotify自身のプレイリストは、アプリには最初の100曲しか見せてくれません。", "Spotify는 자체 플레이리스트의 처음 100곡만 앱에 보여 줘요."],
    ["{0} in", "{0} entran", "{0} entram", "{0} en entrée", "{0} rein", "{0} in entrata", "{0} giriyor", "{0} masuk", "{0} अंदर", "{0}曲から", "{0}곡에서"],
    ["{0} out", "{0} salen", "{0} saem", "{0} en sortie", "{0} raus", "{0} in uscita", "{0} çıkıyor", "{0} keluar", "{0} बाहर", "{0}曲へ", "{0}곡으로"],
    ["{0} repeats taken out", "{0} repetidas fuera", "{0} repetidas tiradas", "{0} doublons retirés", "{0} doppelte rausgenommen", "{0} doppioni tolti", "{0} tekrar çıkarıldı", "{0} lagu dobel dibuang", "{0} दोहराए गाने हटाए", "重複{0}曲を除外", "중복 {0}곡 제외"],
    ["{0} artists", "{0} artistas", "{0} artistas", "{0} artistes", "{0} Künstler", "{0} artisti", "{0} sanatçı", "{0} artis", "{0} कलाकार", "{0}アーティスト", "아티스트 {0}명"],
    ["How long", "Cuánto dura", "Quanto tempo", "Durée", "Wie lange", "Quanto dura", "Ne kadar sürsün", "Berapa lama", "कितनी देर", "長さ", "길이"],
    ["{0} clips, about {1}", "{0} fragmentos, unos {1}", "{0} trechos, uns {1}", "{0} extraits, environ {1}", "{0} Ausschnitte, etwa {1}", "{0} spezzoni, circa {1}", "{0} parça, yaklaşık {1}", "{0} klip, sekitar {1}", "{0} क्लिप, लगभग {1}", "{0}クリップ、約{1}", "{0}개 클립, 약 {1}"],
    ["Clips in the mix", "Fragmentos en la mezcla", "Trechos na mistura", "Extraits dans le mix", "Ausschnitte im Mix", "Spezzoni nel mix", "Karışımdaki parçalar", "Klip dalam campuran", "मिक्स में क्लिप", "ミックスのクリップ数", "믹스의 클립 수"],
    ["Each clip", "Cada fragmento", "Cada trecho", "Chaque extrait", "Jeder Ausschnitt", "Ogni spezzone", "Her parça", "Setiap klip", "हर क्लिप", "1クリップの長さ", "클립 길이"],
    ["{0} seconds", "{0} segundos", "{0} segundos", "{0} secondes", "{0} Sekunden", "{0} secondi", "{0} saniye", "{0} detik", "{0} सेकंड", "{0}秒", "{0}초"],
    ["Each clip starts at the song’s best part: where people who share it on Spotiky start it, else its chorus.", "Cada fragmento empieza en la mejor parte de la canción: donde la empieza la gente que la comparte en Spotiky o, si no, en el estribillo.", "Cada trecho começa na melhor parte da música: onde quem compartilha no Spotiky começa, ou então no refrão.", "Chaque extrait commence au meilleur moment du titre : là où le lancent ceux qui le partagent sur Spotiky, sinon au refrain.", "Jeder Ausschnitt beginnt an der besten Stelle: dort, wo Leute ihn auf Spotiky beim Teilen starten, sonst am Refrain.", "Ogni spezzone parte dalla parte migliore del brano: dove la fa partire chi lo condivide su Spotiky, altrimenti dal ritornello.", "Her parça şarkının en güzel yerinden başlar: Spotiky’de paylaşanların başlattığı yerden, yoksa nakaratından.", "Setiap klip dimulai dari bagian terbaik lagu: tempat orang memulainya saat membagikannya di Spotiky, atau dari reff-nya.", "हर क्लिप गाने के सबसे अच्छे हिस्से से शुरू होती है: जहाँ से लोग Spotiky पर शेयर करते हुए शुरू करते हैं, नहीं तो कोरस से।", "各クリップは曲のいちばんいいところから始まります。Spotikyで共有する人が始める位置、なければサビから。", "클립마다 곡의 가장 좋은 부분에서 시작해요. Spotiky에서 공유하는 사람들이 시작하는 지점, 없으면 후렴에서요."],
    ["Order", "Orden", "Ordem", "Ordre", "Reihenfolge", "Ordine", "Sıra", "Urutan", "क्रम", "曲順", "순서"],
    ["Warm up, peak, cool down", "Calentar, subir, bajar", "Aquecer, pico, desacelerar", "Montée, sommet, descente", "Anheizen, Höhepunkt, Ausklang", "Riscaldamento, picco, chiusura", "Isınma, zirve, sakinleşme", "Pemanasan, puncak, pendinginan", "शुरुआत, चरम, ठहराव", "ウォームアップ・ピーク・クールダウン", "워밍업, 절정, 마무리"],
    ["Plain shuffle", "Aleatorio sin más", "Só embaralhar", "Mélange simple", "Einfach gemischt", "Solo mescolato", "Düz karıştırma", "Acak biasa", "सिर्फ़ शफ़ल", "ただのシャッフル", "그냥 셔플"],
    ["The biggest songs go in the middle. Ranked by Spotify’s popularity.", "Las canciones más grandes van en el medio. Según la popularidad en Spotify.", "As maiores músicas ficam no meio. Pela popularidade no Spotify.", "Les plus gros titres vont au milieu. Classés selon leur popularité sur Spotify.", "Die größten Songs kommen in die Mitte. Nach ihrer Beliebtheit auf Spotify.", "I brani più grandi vanno nel mezzo. In base alla popolarità su Spotify.", "En büyük şarkılar ortaya gelir. Spotify’daki popülerliğe göre.", "Lagu-lagu terbesar ditaruh di tengah. Menurut popularitasnya di Spotify.", "सबसे बड़े गाने बीच में आते हैं। Spotify पर लोकप्रियता के हिसाब से।", "一番の人気曲が真ん中に来ます。Spotifyでの人気順。", "가장 큰 곡들이 가운데로 와요. Spotify 인기 순이에요."],
    ["The biggest songs go in the middle: those among their artist’s most played on Spotify.", "Las canciones más grandes van en el medio: las que están entre las más escuchadas de su artista en Spotify.", "As maiores músicas ficam no meio: as que estão entre as mais tocadas do artista no Spotify.", "Les plus gros titres vont au milieu : ceux qui comptent parmi les plus écoutés de leur artiste sur Spotify.", "Die größten Songs kommen in die Mitte: die, die bei ihrem Künstler auf Spotify am meisten gespielt werden.", "I brani più grandi vanno nel mezzo: quelli tra i più ascoltati del loro artista su Spotify.", "En büyük şarkılar ortaya gelir: sanatçısının Spotify’da en çok dinlenenleri arasında olanlar.", "Lagu-lagu terbesar ditaruh di tengah: yang termasuk paling sering diputar dari artisnya di Spotify.", "सबसे बड़े गाने बीच में आते हैं: वे जो Spotify पर अपने कलाकार के सबसे ज़्यादा सुने गए गानों में हैं।", "一番の人気曲が真ん中に来ます。Spotifyでそのアーティストの再生数上位の曲です。", "가장 큰 곡들이 가운데로 와요. Spotify에서 그 아티스트의 가장 많이 들은 곡들이에요."],
    ["Finding the biggest songs: {0} of {1} artists", "Buscando las canciones más grandes: {0} de {1} artistas", "Procurando as maiores músicas: {0} de {1} artistas", "Recherche des plus gros titres : {0} artistes sur {1}", "Die größten Songs werden gesucht: {0} von {1} Künstlern", "Cerco i brani più grandi: {0} artisti su {1}", "En büyük şarkılar bulunuyor: {1} sanatçının {0} tanesi", "Mencari lagu-lagu terbesar: {0} dari {1} artis", "सबसे बड़े गाने ढूँढ रहे हैं: {1} में से {0} कलाकार", "人気曲を調べています：{1}組中{0}組", "가장 큰 곡을 찾는 중: 아티스트 {1}명 중 {0}명"],
    ["Nothing says which songs are the biggest here, so it’s a plain shuffle.", "Aquí nada dice cuáles son las canciones más grandes, así que es aleatorio sin más.", "Nada diz quais são as maiores músicas aqui, então é só embaralhado.", "Rien n’indique ici quels titres sont les plus gros, alors c’est un mélange simple.", "Hier sagt nichts, welche Songs die größten sind, also wird einfach gemischt.", "Qui niente dice quali sono i brani più grandi, quindi è solo mescolato.", "Burada hangi şarkıların en büyük olduğunu gösteren bir şey yok, bu yüzden düz karıştırma.", "Tidak ada yang menunjukkan lagu mana yang terbesar di sini, jadi diacak biasa.", "यहाँ कुछ नहीं बताता कि कौन-से गाने सबसे बड़े हैं, इसलिए सिर्फ़ शफ़ल है।", "どれが人気曲かわからないので、ただのシャッフルです。", "어떤 곡이 가장 큰지 알 수 없어서 그냥 셔플이에요."],
    ["Clean versions only", "Solo versiones sin palabrotas", "Só versões sem palavrão", "Versions sans gros mots uniquement", "Nur Versionen ohne Kraftausdrücke", "Solo versioni senza parolacce", "Yalnızca küfürsüz sürümler", "Hanya versi bersih", "सिर्फ़ साफ़ वर्ज़न", "クリーン版だけ", "클린 버전만"],
    ["Songs Spotify marks explicit are swapped for their clean versions, or left out when there isn’t one.", "Las canciones que Spotify marca como explícitas se cambian por su versión limpia, o se quitan si no la hay.", "As músicas que o Spotify marca como explícitas são trocadas pela versão limpa, ou saem quando não tem uma.", "Les titres que Spotify marque comme explicites sont remplacés par leur version censurée, ou retirés s’il n’y en a pas.", "Songs, die Spotify als explizit markiert, werden gegen ihre Clean-Version getauscht oder fallen weg, wenn es keine gibt.", "I brani che Spotify segna come espliciti vengono sostituiti dalla versione pulita, o tolti se non c’è.", "Spotify’ın müstehcen diye işaretlediği şarkılar temiz sürümleriyle değiştirilir, yoksa çıkarılır.", "Lagu yang ditandai eksplisit oleh Spotify diganti versi bersihnya, atau dibuang kalau tidak ada.", "जिन गानों को Spotify एक्सप्लिसिट बताता है, उन्हें उनके साफ़ वर्ज़न से बदला जाता है, और न हो तो हटा दिया जाता है।", "Spotifyで露骨な表現ありの曲はクリーン版に差し替え、なければ外します。", "Spotify에서 청소년 유해로 표시된 곡은 클린 버전으로 바꾸고, 없으면 빼요."],
    ["{0} swapped for clean versions, {1} left out", "{0} cambiadas por versiones limpias, {1} fuera", "{0} trocadas por versões limpas, {1} tiradas", "{0} remplacés par des versions censurées, {1} retirés", "{0} gegen Clean-Versionen getauscht, {1} weggelassen", "{0} sostituiti con versioni pulite, {1} tolti", "{0} temiz sürümle değiştirildi, {1} çıkarıldı", "{0} diganti versi bersih, {1} dibuang", "{0} साफ़ वर्ज़न से बदले, {1} हटाए", "{0}曲をクリーン版に差し替え、{1}曲を除外", "{0}곡은 클린 버전으로 바꾸고 {1}곡은 뺐어요"],
    ["Spotify doesn’t say for {0} songs, so they’re left out.", "Spotify no lo dice de {0} canciones, así que quedan fuera.", "O Spotify não diz isso de {0} músicas, então elas ficam de fora.", "Spotify ne le précise pas pour {0} titres, donc ils sont retirés.", "Bei {0} Songs sagt Spotify es nicht, deshalb fallen sie weg.", "Spotify non lo dice per {0} brani, quindi restano fuori.", "Spotify {0} şarkı için bunu belirtmiyor, bu yüzden çıkarıldılar.", "Spotify tidak menyebutkannya untuk {0} lagu, jadi lagu itu dibuang.", "{0} गानों के बारे में Spotify नहीं बताता, इसलिए वे हटा दिए गए।", "{0}曲はSpotifyに情報がないので外しました。", "{0}곡은 Spotify에 정보가 없어서 뺐어요."],
    ["Checking for clean versions…", "Buscando versiones limpias…", "Procurando versões limpas…", "Recherche des versions censurées…", "Clean-Versionen werden gesucht…", "Cerco le versioni pulite…", "Temiz sürümler aranıyor…", "Mencari versi bersih…", "साफ़ वर्ज़न ढूँढ रहे हैं…", "クリーン版を探しています…", "클린 버전을 찾는 중…"],
    ["Songs by one artist, at most", "Canciones de un mismo artista, como mucho", "Músicas do mesmo artista, no máximo", "Titres d’un même artiste, au plus", "Songs von einem Künstler, höchstens", "Brani dello stesso artista, al massimo", "Bir sanatçıdan en fazla", "Lagu dari satu artis, paling banyak", "एक कलाकार के ज़्यादा से ज़्यादा गाने", "同じアーティストの曲は最大", "한 아티스트의 곡은 최대"],
    ["Songs from one album, at most", "Canciones de un mismo álbum, como mucho", "Músicas do mesmo álbum, no máximo", "Titres d’un même album, au plus", "Songs von einem Album, höchstens", "Brani dello stesso album, al massimo", "Bir albümden en fazla", "Lagu dari satu album, paling banyak", "एक एल्बम के ज़्यादा से ज़्यादा गाने", "同じアルバムの曲は最大", "한 앨범의 곡은 최대"],
    ["Any number", "Sin límite", "Sem limite", "Sans limite", "Beliebig viele", "Senza limite", "Sınırsız", "Berapa saja", "कोई सीमा नहीं", "制限なし", "제한 없음"],
    ["These limits leave {0} clips. Raise them for more.", "Estos límites dejan {0} fragmentos. Súbelos para tener más.", "Esses limites deixam {0} trechos. Aumente para ter mais.", "Ces limites laissent {0} extraits. Augmentez-les pour en avoir plus.", "Mit diesen Grenzen bleiben {0} Ausschnitte. Für mehr die Grenzen erhöhen.", "Questi limiti lasciano {0} spezzoni. Alzali per averne di più.", "Bu sınırlarla {0} parça kalıyor. Daha fazlası için sınırları artır.", "Batas ini menyisakan {0} klip. Naikkan untuk dapat lebih banyak.", "इन सीमाओं से {0} क्लिप बचती हैं। ज़्यादा के लिए सीमा बढ़ाएँ।", "この制限だと{0}クリップです。増やすには制限を上げてください。", "이 제한으로는 클립이 {0}개예요. 더 원하면 제한을 올리세요."],
    ["Shuffle again", "Mezclar otra vez", "Embaralhar de novo", "Remélanger", "Neu mischen", "Rimescola", "Yeniden karıştır", "Acak lagi", "फिर से शफ़ल करें", "もう一度シャッフル", "다시 섞기"],
    ["Mix {0}", "Mezcla {0}", "Mistura {0}", "Mix {0}", "Mix {0}", "Mix {0}", "Karışım {0}", "Campuran {0}", "मिक्स {0}", "ミックス {0}", "믹스 {0}"],
    ["The first 10", "Las primeras 10", "As primeiras 10", "Les 10 premiers", "Die ersten 10", "I primi 10", "İlk 10", "10 pertama", "पहले 10", "最初の10曲", "처음 10곡"],
    ["Play the first 10", "Escuchar las primeras 10", "Ouvir as primeiras 10", "Écouter les 10 premiers", "Die ersten 10 anhören", "Ascolta i primi 10", "İlk 10’u dinle", "Dengarkan 10 pertama", "पहले 10 सुनें", "最初の10曲を聴く", "처음 10곡 듣기"],
    ["Warm-up", "Calentamiento", "Aquecimento", "Montée", "Anheizen", "Riscaldamento", "Isınma", "Pemanasan", "शुरुआत", "ウォームアップ", "워밍업"],
    ["Peak", "Subidón", "Pico", "Sommet", "Höhepunkt", "Picco", "Zirve", "Puncak", "चरम", "ピーク", "절정"],
    ["Cool-down", "Bajada", "Desaceleração", "Descente", "Ausklang", "Chiusura", "Sakinleşme", "Pendinginan", "ठहराव", "クールダウン", "마무리"],
    ["No. {0} on the list", "N.º {0} de la lista", "Nº {0} da lista", "N° {0} de la liste", "Nr. {0} der Liste", "N. {0} della lista", "Listede {0}. sırada", "No. {0} di daftar", "सूची में नंबर {0}", "リストの{0}曲目", "목록의 {0}번째"],
    ["Start the party", "Empezar la fiesta", "Começar a festa", "Lancer la soirée", "Party starten", "Inizia la festa", "Partiyi başlat", "Mulai pestanya", "पार्टी शुरू करें", "パーティーを始める", "파티 시작"],
    ["Start at a set time", "Empezar a una hora", "Começar num horário", "Lancer à une heure précise", "Zu einer bestimmten Uhrzeit starten", "Inizia a un’ora precisa", "Belirli bir saatte başlat", "Mulai di jam tertentu", "तय समय पर शुरू करें", "時間を決めて始める", "정한 시간에 시작"],
    ["Starts at", "Empieza a las", "Começa às", "Commence à", "Beginnt um", "Inizia alle", "Başlangıç saati", "Mulai jam", "शुरू होगी", "開始時刻", "시작 시간"],
    ["Starting opens a room on this device: Spotify plays the mix here, and guests scan its code to ask for songs or vote to skip one. Leave the page open.", "Al empezar se abre una sala en este dispositivo: Spotify pone la mezcla aquí y los invitados escanean su código para pedir canciones o votar para saltar una. Deja la página abierta.", "Ao começar, abre uma sala neste aparelho: o Spotify toca a mistura aqui, e os convidados escaneiam o código para pedir músicas ou votar para pular uma. Deixe a página aberta.", "Lancer ouvre une salle sur cet appareil : Spotify joue le mix ici, et les invités scannent son code pour demander des titres ou voter pour en passer un. Laissez la page ouverte.", "Beim Starten öffnet sich ein Raum auf diesem Gerät: Spotify spielt den Mix hier, und die Gäste scannen den Code, um sich Songs zu wünschen oder fürs Überspringen zu stimmen. Lass die Seite offen.", "Iniziando si apre una stanza su questo dispositivo: Spotify suona il mix qui e gli ospiti scansionano il codice per chiedere brani o votare per saltarne uno. Lascia la pagina aperta.", "Başlatınca bu cihazda bir oda açılır: Spotify karışımı burada çalar, misafirler kodu tarayıp şarkı ister ya da geçmek için oy verir. Sayfayı açık bırak.", "Memulai akan membuka ruang di perangkat ini: Spotify memutar campurannya di sini, dan tamu memindai kodenya untuk minta lagu atau memilih untuk melewati lagu. Biarkan halamannya terbuka.", "शुरू करने पर इस डिवाइस पर एक रूम खुलता है: Spotify मिक्स यहीं चलाता है, और मेहमान उसका कोड स्कैन करके गाने माँगते हैं या किसी गाने को छोड़ने के लिए वोट करते हैं। पेज खुला रखें।", "始めるとこの端末でルームが開きます。ミックスはここでSpotifyが流し、ゲストはコードを読み取って曲をリクエストしたり、スキップに投票したりできます。ページは開いたままにしてください。", "시작하면 이 기기에서 방이 열려요. Spotify가 여기서 믹스를 틀고, 손님들은 코드를 스캔해 곡을 신청하거나 건너뛰기에 투표해요. 페이지를 열어 두세요."],
    ["Share this mix", "Compartir esta mezcla", "Compartilhar esta mistura", "Partager ce mix", "Diesen Mix teilen", "Condividi questo mix", "Bu karışımı paylaş", "Bagikan campuran ini", "यह मिक्स शेयर करें", "このミックスを共有", "이 믹스 공유"],
    ["The link makes this same mix again, in the same order, for anyone.", "El enlace vuelve a hacer esta misma mezcla, en el mismo orden, para cualquiera.", "O link refaz esta mesma mistura, na mesma ordem, para qualquer pessoa.", "Le lien refait ce même mix, dans le même ordre, pour n’importe qui.", "Der Link macht genau diesen Mix noch mal, in derselben Reihenfolge, für alle.", "Il link rifà lo stesso mix, nello stesso ordine, per chiunque.", "Bağlantı bu karışımı aynı sırayla herkes için yeniden yapar.", "Tautannya membuat campuran yang sama, dengan urutan yang sama, untuk siapa pun.", "यह लिंक किसी के लिए भी यही मिक्स, इसी क्रम में, दोबारा बनाता है।", "このリンクを開けば、誰でも同じ順番の同じミックスになります。", "이 링크로 누구나 같은 순서의 같은 믹스를 다시 만들 수 있어요."],
    ["A pasted list has no link of its own. Start the party to get one for your guests.", "Una lista pegada no tiene enlace propio. Empieza la fiesta para tener uno para tus invitados.", "Uma lista colada não tem link próprio. Comece a festa para ter um para os convidados.", "Une liste collée n’a pas de lien à elle. Lancez la soirée pour en avoir un pour vos invités.", "Eine eingefügte Liste hat keinen eigenen Link. Starte die Party, dann gibt es einen für deine Gäste.", "Una lista incollata non ha un link suo. Inizia la festa per averne uno per gli ospiti.", "Yapıştırılan bir listenin kendi bağlantısı yok. Misafirlerin için bir tane almak üzere partiyi başlat.", "Daftar yang ditempel tidak punya tautan sendiri. Mulai pestanya untuk dapat tautan bagi tamu.", "चिपकाई गई सूची का अपना लिंक नहीं होता। मेहमानों के लिए लिंक पाने को पार्टी शुरू करें।", "貼り付けたリストには専用のリンクがありません。パーティーを始めると、ゲスト用のリンクができます。", "붙여 넣은 목록에는 자체 링크가 없어요. 파티를 시작하면 손님용 링크가 생겨요."],
    ["Link copied", "Enlace copiado", "Link copiado", "Lien copié", "Link kopiert", "Link copiato", "Bağlantı kopyalandı", "Tautan disalin", "लिंक कॉपी हो गया", "リンクをコピーしました", "링크를 복사했어요"],
    ["The mix’s link", "El enlace de la mezcla", "O link da mistura", "Le lien du mix", "Link zum Mix", "Il link del mix", "Karışımın bağlantısı", "Tautan campuran", "मिक्स का लिंक", "ミックスのリンク", "믹스 링크"],
    ["Make a mix of another playlist", "Hacer una mezcla de otra playlist", "Fazer a mistura de outra playlist", "Faire le mix d’une autre playlist", "Mix aus einer anderen Playlist machen", "Fai il mix di un’altra playlist", "Başka bir çalma listesinden karışım yap", "Buat campuran dari playlist lain", "दूसरी प्लेलिस्ट का मिक्स बनाएँ", "別のプレイリストでミックスを作る", "다른 플레이리스트로 믹스 만들기"],
    ["Too few songs for a mix yet.", "Todavía hay muy pocas canciones para una mezcla.", "Ainda tem poucas músicas para uma mistura.", "Encore trop peu de titres pour un mix.", "Noch zu wenige Songs für einen Mix.", "Ancora troppo pochi brani per un mix.", "Karışım için henüz çok az şarkı var.", "Lagunya masih terlalu sedikit untuk campuran.", "मिक्स के लिए अभी बहुत कम गाने हैं।", "ミックスにはまだ曲が少なすぎます。", "믹스를 만들기엔 아직 곡이 너무 적어요."],
  ];
  if (lang !== 'en') for (const row of PARTY_WORDS) said.set(row[0], row[1 + LANG_CODES.indexOf(lang)]);

  // ---- How it looks: the room posters' two colors for the question, the live pages' quiet controls for the rest
  const style = document.createElement('style');
  style.textContent = `
  .pm-sheet { padding: 20px 20px 18px; border-radius: 12px; background: var(--ground); color: var(--ink); }
  .pm-sheet .lv-poster-title { color: var(--ink); }
  .pm-answer { margin: 6px 0 0 !important; font-family: Archivo, system-ui, sans-serif; font-weight: 750; font-stretch: 82%; font-size: clamp(1.45rem, 6.2vw, 2.3rem); line-height: 1.04; letter-spacing: -0.01em; text-wrap: balance; }
  .pm-lede { margin: 12px 0 0 !important; font-size: 1rem; line-height: 1.5; max-width: 34em; }
  .pm-who { margin: 12px 0 0 !important; font-size: 0.9rem; opacity: 0.82; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pm-who:empty { display: none; }
  .pm-from { margin: 16px 0 0 !important; color: #fff; font-weight: 650; font-size: 0.98rem; line-height: 1.4; }
  .pm-from-more { margin: 6px 0 0; }
  .pm-from-more:empty { display: none; }
  .pm-learning { display: flex; align-items: center; gap: 8px; color: var(--soft); font-size: 0.88rem; }
  .pm-learning::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: #1DB954; animation: pm-beat 1.1s ease-in-out infinite; }
  @keyframes pm-beat { 50% { transform: scale(0.55); opacity: 0.5; } }
  .pm-shape, .pm-preview, .pm-go { margin: 26px 0 0; padding: 22px 0 0; border-top: 1px solid var(--line); }
  .pm-counts { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 14px; margin: 0 0 4px !important; font-family: Archivo, system-ui, sans-serif; font-stretch: 88%; }
  .pm-counts strong { color: #fff; font-size: clamp(1.7rem, 8vw, 2.6rem); font-weight: 800; line-height: 1; letter-spacing: -0.01em; }
  .pm-arrow { color: #1DB954; font-size: 1.6rem; font-weight: 700; }
  .pm-counts-more { margin: 0 0 22px !important; }
  .pm-mix input[type=range] { width: 100%; margin: 6px 0 0; accent-color: #1DB954; height: 34px; }
  .pm-len { margin: 2px 0 10px !important; color: #fff; font-weight: 600; font-variant-numeric: tabular-nums; }
  .pm-presets { display: flex; flex-wrap: wrap; gap: 6px; }
  .lv .pm-preset { padding: 8px 11px; font-size: 0.86rem; }
  .lv .pm-preset[aria-pressed="true"] { background: #fff; color: #121212; }
  .pm-check { display: flex; align-items: center; gap: 10px; margin: 0 0 7px; color: #fff; font-size: 0.95rem; font-weight: 600; cursor: pointer; }
  .pm-check input { width: 22px; height: 22px; accent-color: #1DB954; }
  .pm-seed-row { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
  .pm-seed { color: var(--soft); font-size: 0.85rem; font-variant-numeric: tabular-nums; }
  .pm-first-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0 0 8px; }
  .pm-first-top h3 { font-size: 1.05rem; }
  .pm-first li { display: flex; align-items: center; gap: 11px; padding: 8px 0; border-top: 1px solid var(--line); }
  .pm-first li:first-child { border-top: 0; }
  .pm-first li.on .lv-t { color: #1DB954; }
  .pm-phase { flex: none; font-size: 0.78rem; font-weight: 650; color: var(--soft); }
  .pm-phase.peak { color: #ffd36e; }
  .pm-ear { height: 0; overflow: hidden; }
  .pm-ear:has(iframe) { height: auto; margin: 10px 0 0; }
  .pm-go .lv-go { width: 100%; }
  .pm-go > .lv-small { margin: 10px 0 18px !important; }
  .pm-later { margin: 12px 0 0; }
  .pm-later summary, .pm-paste summary { cursor: pointer; color: #1DB954; font-weight: 600; padding: 6px 0; }
  .pm-later input[type=time] { display: block; margin: 0 0 12px; padding: 11px 12px; font-size: 1rem; }
  .pm-qr { width: 156px; margin: 14px 0 0; }
  .pm-qr:empty { display: none; }
  .pm-another { display: inline-block; margin: 30px 0 10px; }
  .pm-small-btn { margin-top: 8px !important; }
  .pm-home .pm-sheet { padding-bottom: 22px; }
  .pm-form { margin: 22px 0 0; }
  .pm-form > .lv-small { margin-top: 12px !important; }
  .pm-row { display: flex; gap: 8px; }
  .pm-row input { flex: 1; min-width: 0; padding: 13px 14px; font-size: 1rem; }
  .pm-paste { margin: 18px 0 0; }
  .pm-paste textarea, .pm-paste input { display: block; width: 100%; box-sizing: border-box; margin: 8px 0 10px; padding: 12px; font: inherit; }
  @media (max-width: 430px) { .pm-row { flex-direction: column; } .pm-row .lv-go { width: 100%; } }
  @media (prefers-reduced-motion: reduce) { .pm-learning::before { animation: none; } }
  `;
  document.head.append(style);

  const lengthIn = minutes => {
    if (minutes < 100) return minutes === 1 ? tt('1 minute') : tt('{0} minutes', nf(minutes));
    const halves = Math.round(minutes / 30), whole = Math.floor(halves / 2);
    if (halves % 2) return whole === 1 ? tt('1½ hours') : tt('{0}½ hours', nf(whole));
    return whole === 1 ? tt('1 hour') : tt('{0} hours', nf(whole));
  };

  // ---- /party: a playlist's link, or songs ------------------------------------------------------------
  function homePage(note) {
    document.title = `${tt('Party Mode')} – Spotiky`;
    root.className = 'lv pm pm-home';
    paint(root, 'party');
    const sheet = h('section', 'pm-sheet'), ask = h('h2', 'lv-poster-title');
    sheet.append(ask, h('p', 'pm-lede', tt('A long playlist in, a short mix of its best parts out: shuffled, no song twice, from all over the list. Play it at the party, and guests ask for songs or vote to skip one from their phones.')));
    const form = h('form', 'pm-form');
    form.noValidate = true;
    const input = set(document.createElement('input'), { id: 'pmLink', type: 'url', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go',
      placeholder: 'https://open.spotify.com/playlist/…' });
    const label = set(h('label', 'lv-label', tt('A Spotify playlist link')), { for: 'pmLink' });
    const go = button(tt('Make the mix'), 'lv-go');
    go.type = 'submit';
    const says = set(h('p', 'lv-field-says'), { role: 'alert' });
    says.hidden = !note;
    says.textContent = note || '';
    const row = h('div', 'pm-row');
    row.append(input, go);
    form.append(label, row, says, h('p', 'lv-small', tt('In Spotify, open the playlist, tap ⋯ or Share, then Copy link.') + ' ' + tt('No account needed, and free.')));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const text = input.value.trim();
      let list = spotifyListIn(text) || (ID22.test(text) ? { type: 'playlist', id: text } : null);
      if (!list && /^https:\/\/(?:spotify\.link|spoti\.fi)\//i.test(text)) {
        go.disabled = true;
        const r = await getWorker('/spotify/resolve?url=' + encodeURIComponent(text));
        go.disabled = false;
        if (r.ok) list = r.data;
      }
      if (!list || list.type !== 'playlist') { says.textContent = tt('That isn’t a link to a Spotify playlist.'); says.hidden = false; return; }
      location.assign(`/party/${list.id}`);
    });
    // songs pasted from Spotify's player instead
    const more = h('details', 'pm-paste'), sum = h('summary', '', tt('Paste song links instead'));
    const box = set(document.createElement('textarea'), { rows: '4', 'aria-label': tt('Song links, as many as you like'), placeholder: 'https://open.spotify.com/track/…', spellcheck: 'false' });
    const use = button(tt('Mix these songs'), 'lv-go'), useSays = set(h('p', 'lv-field-says'), { role: 'alert' });
    useSays.hidden = true;
    use.addEventListener('click', () => {
      const ids = songIdsIn(box.value);
      if (!ids.length) { useSays.textContent = tt('No song links in that.'); useSays.hidden = false; return; }
      mixPage({ pasted: ids });
    });
    more.append(sum, box, use, useSays);
    if (!onPhone) more.append(h('p', 'lv-small', tt('To add the rest: open it in Spotify on a computer (the app or open.spotify.com), click a song, press {0} then {1}, and paste here.', onMac ? '⌘A' : 'Ctrl+A', onMac ? '⌘C' : 'Ctrl+C')));
    root.replaceChildren(sheet, form, more);
    const fit = () => poster(ask, tt('Paste a playlist. Get the good parts.'), Math.min(260, innerHeight * 0.34), 4);
    fit();
    typeReady.then(fit);
  }
  function songIdsIn(text) {
    const pieces = (typeof manyLinks === 'function' && manyLinks(text)) || splitLinks(text);
    const ids = [];
    for (const piece of pieces) {
      const it = parseItem(String(piece));
      if (it && !it.error && it.id && ID22.test(it.id) && !isEpisode(it.id)) ids.push(it.id);   // a mix is of songs
    }
    return ids;
  }

  // ---- /party/<ID>: the mix ------------------------------------------------------------------------------
  function mixPage({ pasted = null } = {}) {
    document.title = `${tt('Party Mode')} – Spotiky`;
    root.className = 'lv pm pm-mix';
    const mix = {
      seed: P.isSeed((query.get('s') || '').toLowerCase()) ? query.get('s').toLowerCase() : P.newSeed(),
      count: int(query.get('n'), 1, MOST),
      clip: CLIPS.includes(Number(query.get('c'))) ? Number(query.get('c')) : 22,
      curve: query.get('flat') !== '1',
      clean: query.get('clean') === '1',
      perArtist: int(query.get('a'), 1, 10) || 2,
      perAlbum: query.get('b') === '0' ? 0 : int(query.get('b'), 1, 10) || 1,
    };
    // where the songs came from: kind api (the whole list, page by page), embed (its first 100) or paste
    // got: the songs read, the same song twice counted twice (twice: how many came again)
    const src = { kind: null, id: pasted ? null : LIST, name: '', by: '', total: null, snapshot: null, reading: false, stopped: false, got: 0, twice: 0, why: '' };
    const songs = new Map();            // id → song, as the list has it (at: its place in the list)
    const facts = new Map();            // id → what a look-up added (artistId, explicit, image)
    const hits = new Map();             // artist ID → their ten most played (song IDs)
    const clean = new Map();            // id of an explicit song → its clean version, or false
    let heard = [];                     // songs the preview played: they stay at the front, and don't play again
    let lookups = { done: 0, of: 0 };   // songs being looked up, for a pasted list
    let state = { picked: null, ordered: null, pool: 0, cleanSwapped: 0, cleanOut: 0, cleanUnknown: 0 };

    // the page
    const sheet = h('section', 'pm-sheet'), ask = h('h2', 'lv-poster-title'), answer = h('p', 'pm-answer'), who = h('p', 'pm-who'), from = set(h('p', 'pm-from'), { role: 'status' });
    const fromMore = h('div', 'pm-from-more');
    sheet.append(ask, answer, who);
    const counts = h('p', 'pm-counts'), countsMore = h('p', 'lv-small pm-counts-more');
    const lenLabel = set(h('label', 'lv-label', tt('Clips in the mix')), { for: 'pmCount' });
    const slider = set(document.createElement('input'), { id: 'pmCount', type: 'range', min: '1', max: '150', step: '1' });
    const sliderSays = h('p', 'pm-len');
    const presets = h('div', 'pm-presets');
    const PRESETS = [30, 60, 120, 180];
    const presetText = m => (m % 60 ? tt('{0} minutes', nf(m)) : m === 60 ? tt('1 hour') : tt('{0} hours', nf(m / 60)));
    const presetBtns = PRESETS.map(m => button(presetText(m), 'pm-preset', () => { mix.count = P.countFor(m, mix.clip); remix(); }));
    presets.append(...presetBtns);
    const clipPick = choice(tt('Each clip'), CLIPS.map(c => [c, tt('{0} seconds', c)]), mix.clip, c => { const minutes = P.minutesFor(count(), mix.clip); mix.clip = Number(c); mix.count = P.countFor(minutes, mix.clip); remix(); });
    const orderPick = choice(tt('Order'), [['curve', tt('Warm up, peak, cool down')], ['flat', tt('Plain shuffle')]], mix.curve ? 'curve' : 'flat', v => { mix.curve = v === 'curve'; remix(); });
    const orderSays = h('p', 'lv-small');
    const cleanBox = set(document.createElement('input'), { type: 'checkbox', id: 'pmClean' });
    cleanBox.checked = mix.clean;
    cleanBox.addEventListener('change', () => { mix.clean = cleanBox.checked; remix(); });
    const cleanLabel = set(h('label', 'pm-check'), { for: 'pmClean' });
    cleanLabel.append(cleanBox, h('span', '', tt('Clean versions only')));
    const cleanSays = h('p', 'lv-small');
    const artistPick = choice(tt('Songs by one artist, at most'), [1, 2, 3, 5].map(n => [n, String(n)]), mix.perArtist, n => { mix.perArtist = Number(n); remix(); });
    const albumPick = choice(tt('Songs from one album, at most'), [[1, '1'], [2, '2'], [0, tt('Any number')]], mix.perAlbum, n => { mix.perAlbum = Number(n); remix(); });
    const shortSays = h('p', 'lv-small');
    const again = button(tt('Shuffle again'), 'pm-again', () => { mix.seed = P.newSeed(); heard = []; remix(); });
    const seedSays = h('span', 'pm-seed');
    const firstHead = h('h3', '', tt('The first 10')), firstList = h('ol', 'pm-first'), listen = button(tt('Play the first 10'), 'pm-listen', () => (preview.on ? stopPreview() : playPreview()));
    const ear = h('div', 'pm-ear');
    const startBtn = button(tt('Start the party'), 'lv-go pm-start', () => start(null));
    const later = h('details', 'pm-later'), laterSum = h('summary', '', tt('Start at a set time'));
    const timeBox = set(document.createElement('input'), { type: 'time', id: 'pmTime', required: 'required' });
    const timeLabel = set(h('label', 'lv-label', tt('Starts at')), { for: 'pmTime' });
    const laterGo = button(tt('Start the party'), 'lv-go', () => start(timeBox.value));
    later.append(laterSum, timeLabel, timeBox, laterGo);
    const startSays = set(h('p', 'lv-field-says'), { role: 'alert' });
    startSays.hidden = true;
    const shareBtn = button(tt('Share this mix'), 'pm-share', share), shareSays = set(h('p', 'lv-small'), { role: 'status' }), qr = h('div', 'pm-qr');
    const field = (label, ...nodes) => { const b = h('div', 'lv-field'); b.append(typeof label === 'string' ? h('span', 'lv-label', label) : label, ...nodes); return b; };
    const shape = h('section', 'pm-shape'), first = h('section', 'pm-preview'), go = h('section', 'pm-go');
    const seedRow = h('div', 'pm-seed-row');
    seedRow.append(again, seedSays);
    shape.append(counts, countsMore, field(lenLabel, slider, sliderSays, presets), field(tt('Each clip'), clipPick, h('p', 'lv-small', tt('Each clip starts at the song’s best part: where people who share it on Spotiky start it, else its chorus.'))),
      field(tt('Order'), orderPick, orderSays), field(cleanLabel, cleanSays), field(tt('Songs by one artist, at most'), artistPick), field(tt('Songs from one album, at most'), albumPick, shortSays), seedRow);
    const firstTop = h('div', 'pm-first-top');
    firstTop.append(firstHead, listen);
    first.append(firstTop, firstList, ear);
    go.append(startBtn, later, startSays, h('p', 'lv-small', tt('Starting opens a room on this device: Spotify plays the mix here, and guests scan its code to ask for songs or vote to skip one. Leave the page open.')), shareBtn, shareSays, qr);
    const another = anchor(tt('Make a mix of another playlist'), '/party', 'pm-another');
    root.replaceChildren(sheet, from, fromMore, shape, first, go, another);
    paint(sheet, LIST || 'party');
    headline(tt('Reading the playlist…'), 120, 3);
    slider.addEventListener('input', () => { mix.count = Number(slider.value); remix(true); });
    slider.addEventListener('change', () => remix());

    // ---- the songs
    const known = s => ({ ...s, ...(facts.get(s.id) || {}) });
    const isExplicit = s => known(s).explicit;
    function pool() {
      const out = [];
      let swapped = 0, outs = 0, unknown = 0;
      for (const s0 of songs.values()) {
        const s = known(s0);
        if (s.unplayable) continue;
        if (mix.clean && s.explicit !== false) {
          if (s.explicit == null && facts.has(s.id)) { unknown++; continue; }   // looked up, and Spotify doesn't say
          if (s.explicit == null) { out.push({ ...s, score: scoreOf(s), dirty: true, unsure: true }); continue; }
          const c = clean.get(s.id);
          if (c) { out.push({ ...c, at: s.at, score: scoreOf(s) }); swapped++; continue; }
          if (c === false) { outs++; continue; }
          out.push({ ...s, score: scoreOf(s), dirty: true });   // being checked
          continue;
        }
        out.push({ ...s, score: scoreOf(s) });
      }
      state.cleanSwapped = swapped;
      state.cleanOut = outs;
      state.cleanUnknown = unknown;
      return out;
    }
    function scoreOf(s) {
      if (Number.isFinite(s.popularity)) return s.popularity;
      const top = s.artistId && hits.get(s.artistId);
      if (!top || !top.length) return null;   // not known, or Spotify didn't show the artist
      const i = top.indexOf(s.id);
      return i < 0 ? 20 : 100 - i * 5;
    }
    const count = () => Math.max(1, Math.min(mix.count || FIRST, MOST, state.pool || FIRST));
    const haveCount = () => Math.max(0, src.got - [...songs.values()].filter(s => s.unplayable).length);   // songs on the list Spotiky can play
    let drawTimer = null, lastDraw = 0;
    function remix(fast) {
      const list = pool();
      state.pool = P.unique(list).songs.length;
      const n = count();
      const picked = P.pick(list, { count: n, seed: mix.seed, perArtist: mix.perArtist, perAlbum: mix.perAlbum, played: heard });
      const ordered = P.order([...heard, ...picked.songs], { seed: mix.seed, curve: mix.curve, played: heard, total: n });
      state.picked = picked;
      state.ordered = ordered;
      if (fast && performance.now() - lastDraw < 120) { clearTimeout(drawTimer); drawTimer = setTimeout(draw, 120); } else draw();
      if (!fast) { keepAddress(); needed(); }
    }

    // ---- what the songs still need: names (a pasted list), whether they're explicit, their artists' hits
    let needing = false, needAgain = false;
    async function needed() {
      if (needing) { needAgain = true; return; }
      needing = true;
      try {
        do {
          needAgain = false;
          const list = state.ordered ? state.ordered.songs : [];
          const missing = list.filter(s => !s.title || s.unsure || (!s.artistId && src.kind !== 'api')).map(s => s.id).filter(id => !facts.has(id)).slice(0, 120);
          if (missing.length) await lookUp(missing);
          if (mix.curve) await findHits();
          if (mix.clean) await findClean();
        } while (needAgain);
      } finally { needing = false; }
    }
    // Names and facts for songs the list didn't come with: the Web API when it answers, else what
    // Spotiky has kept, else each song's own page
    let apiTracks = true;
    async function lookUp(ids) {
      const add = (id, f) => { if (f) facts.set(id, f); else facts.set(id, facts.get(id) || {}); };
      if (apiTracks) {
        for (let i = 0; i < ids.length; i += 50) {
          const part = ids.slice(i, i + 50), r = await getWorker('/spotify/tracks?ids=' + part.join(','));
          if (r.status === 503 || r.status === 404) { apiTracks = false; lookups = { done: 0, of: 0 }; break; }
          if (r.status === 429) { await wait(((r.data && r.data.wait) || 5) * 1000); i -= 50; continue; }
          if (!r.ok) break;
          for (const id of part) if (r.data.songs[id]) add(id, r.data.songs[id]);
          lookups.done += part.length;
          remix();
        }
      }
      const left = ids.filter(id => !facts.has(id));
      await Promise.all(left.map(id => songFacts(id).then(f => { if (f) add(id, { title: f.name, artist: f.artist, image: f.image, duration: f.duration, explicit: f.explicit ?? null, artistId: f.artistId || null }); })));
      const still = ids.filter(id => !facts.has(id) || !facts.get(id).title);
      for (let i = 0; i < still.length; i += 4) {
        await Promise.all(still.slice(i, i + 4).map(async id => {
          const r = await getWorker('/?id=' + id);
          add(id, r.ok && r.data.name ? { title: r.data.name, artist: r.data.artist, image: r.data.image, duration: r.data.duration, explicit: r.data.explicit ?? null, artistId: r.data.artistId || null } : { gone: true });
        }));
        lookups.done += Math.min(4, still.length - i);
        draw();
      }
      for (const id of ids) {   // a song nobody could name can't be in the mix
        const f = facts.get(id);
        if (f && f.gone && songs.has(id)) songs.set(id, { ...songs.get(id), unplayable: true });
        else if (f && f.title && songs.has(id)) songs.set(id, { ...songs.get(id), title: f.title, artist: f.artist });
      }
      remix();
    }
    const mixed = () => (state.ordered ? state.ordered.songs : []);   // what's in the mix now: it changes as answers come
    async function findHits() {
      const want = new Set();
      for (;;) {
        for (const s of mixed()) { const a = known(s).artistId; if (a) want.add(a); }
        const part = [...want].filter(a => !hits.has(a)).slice(0, 20);
        if (!part.length) break;
        const r = await getWorker('/spotify/hits?artists=' + part.join(','));
        if (!r.ok) break;
        const before = hits.size;
        for (const [a, top] of Object.entries(r.data.hits || {})) hits.set(a, top);
        for (const a of r.data.failed || []) hits.set(a, []);
        if (hits.size === before) break;
        state.hitsDone = [...want].filter(a => hits.has(a)).length;
        state.hitsOf = want.size;
        remix(true);
      }
      state.hitsOf = 0;
      remix(true);
    }
    async function findClean() {
      for (;;) {
        const want = mixed().filter(s => s.dirty && !s.unsure && !clean.has(s.id)).slice(0, 3);
        if (!want.length) break;
        await Promise.all(want.map(async s => {
          const r = await getWorker('/search?q=' + encodeURIComponent(`${s.title} ${s.artist || ''}`.trim()));
          const found = r.ok && Array.isArray(r.data.songs) ? r.data.songs.find(x => x.explicit === false && P.plainTitle(x.title) === P.plainTitle(s.title) && P.firstArtist(x.artist) === P.firstArtist(s.artist)) : null;
          clean.set(s.id, found ? { id: found.id, title: found.title, artist: found.artist, image: found.image, duration: found.duration, explicit: false, artistId: found.artistId || s.artistId, album: null, cleanOf: s.id } : false);
        }));
        remix(true);
      }
      remix(true);
    }

    // ---- drawing
    function draw() {
      lastDraw = performance.now();
      const o = state.ordered, picked = state.picked, n = o ? o.songs.length : 0, total = src.total || songs.size;
      const minutes = P.minutesFor(n, mix.clip);
      const have = haveCount();
      if (have >= 2 && n) {
        headline(tt('{0} songs?', nf(have)), Math.min(200, innerHeight * 0.26), 2);
        answer.textContent = tt('Here’s {0} of the good parts.', lengthIn(minutes));
        document.title = `${tt('{0} songs?', nf(have))} ${answer.textContent} – Spotiky`;
      } else if (!src.reading && src.kind) {
        headline(tt('Too few songs for a mix yet.'), 120, 3);
        answer.textContent = '';
      }
      who.textContent = [src.name, src.by].filter(Boolean).join(' · ');
      drawFrom();
      counts.replaceChildren(h('strong', '', tt('{0} in', nf(have))), h('span', 'pm-arrow', '→'), h('strong', '', tt('{0} out', nf(n))));
      const bits = [], repeats = src.twice + (picked ? picked.stats.repeats : 0);
      if (repeats) bits.push(tt('{0} repeats taken out', nf(repeats)));
      if (picked) bits.push(tt('{0} artists', nf(picked.stats.artists)));
      countsMore.textContent = bits.join(' · ');
      const most = Math.max(1, Math.min(MOST, state.pool || 1));
      set(slider, { max: String(most), min: String(Math.min(most, 5)), 'aria-valuetext': tt('{0} clips, about {1}', nf(n), lengthIn(minutes)) });
      if (document.activeElement !== slider) slider.value = String(count());
      sliderSays.textContent = tt('{0} clips, about {1}', nf(n), lengthIn(minutes));
      presetBtns.forEach((b, i) => { b.disabled = P.countFor(PRESETS[i], mix.clip) > most; b.setAttribute('aria-pressed', String(Math.abs(minutes - PRESETS[i]) <= 1)); });
      clipPick.put(mix.clip);
      orderPick.put(mix.curve ? 'curve' : 'flat');
      orderSays.textContent = !mix.curve ? '' : state.hitsOf ? tt('Finding the biggest songs: {0} of {1} artists', nf(state.hitsDone || 0), nf(state.hitsOf))
        : !o || !o.ranked ? tt('Nothing says which songs are the biggest here, so it’s a plain shuffle.')
        : o.songs.some(s => Number.isFinite(known(s).popularity)) ? tt('The biggest songs go in the middle. Ranked by Spotify’s popularity.') : tt('The biggest songs go in the middle: those among their artist’s most played on Spotify.');
      cleanSays.textContent = !mix.clean ? tt('Songs Spotify marks explicit are swapped for their clean versions, or left out when there isn’t one.')
        : [o && o.songs.some(s => s.dirty) ? tt('Checking for clean versions…') : tt('{0} swapped for clean versions, {1} left out', nf(state.cleanSwapped), nf(state.cleanOut)),
          state.cleanUnknown ? tt('Spotify doesn’t say for {0} songs, so they’re left out.', nf(state.cleanUnknown)) : ''].filter(Boolean).join(' ');
      artistPick.put(mix.perArtist);
      albumPick.put(mix.perAlbum);
      shortSays.hidden = !(picked && picked.stats.short);
      shortSays.textContent = picked && picked.stats.short ? tt('These limits leave {0} clips. Raise them for more.', nf(n)) : '';
      seedSays.textContent = tt('Mix {0}', mix.seed);
      drawFirst();
      startBtn.disabled = laterGo.disabled = n < 2 || starting;
      shareBtn.hidden = !src.id;
      if (!src.id) shareSays.textContent = tt('A pasted list has no link of its own. Start the party to get one for your guests.');
      drawQr();
    }
    function headline(text, tall, most) {
      const key = `${text}|${innerWidth}|${tall}`;
      if (ask.dataset.key === key) return;
      ask.dataset.key = key;
      poster(ask, text, tall, most);
    }
    function drawFrom() {
      const got = src.got, total = src.total || got;
      let text = '';
      if (src.kind === 'api') {
        const most = Math.min(total, src.most || total);
        text = src.reading ? tt('Reading it from Spotify: {0} of {1} songs', nf(got), nf(most))
          : src.stopped ? tt('From Spotify: {0} of {1} songs. Spotify stopped answering.', nf(got), nf(total))
          : most < total ? tt('From Spotify: the first {0} of {1} songs', nf(got), nf(total)) : tt('From Spotify: all {0} songs', nf(total));
      } else if (src.kind === 'embed') {
        text = total > got ? tt('From Spotify’s player: the first {0} of {1} songs', nf(got), nf(total)) : tt('From Spotify’s player: all {0} songs', nf(got));
      } else if (src.kind === 'paste') {
        text = lookups.of && lookups.done < lookups.of ? tt('Looking up the songs: {0} of {1}', nf(lookups.done), nf(lookups.of))
          : src.total && src.total > got ? tt('Pasted: {0} of the playlist’s {1} songs', nf(got), nf(src.total)) : tt('Pasted: {0} songs', nf(got));
      } else text = tt('Reading the playlist…');
      from.textContent = text;
      fromMore.replaceChildren();
      if (src.reading) fromMore.append(h('p', 'pm-learning', tt('Shuffling as we learn the list')));
      if (src.kind === 'api' && src.stopped) fromMore.append(button(tt('Try the rest again'), 'pm-small-btn', () => readPages()));
      if ((src.kind === 'embed' || (src.kind === 'paste' && src.total > got)) && total > got) {
        if (src.why) fromMore.append(h('p', 'lv-small', src.why));
        fromMore.append(pasteRest());
      }
    }
    let pasteBox = null;
    function pasteRest() {
      if (pasteBox) return pasteBox;
      pasteBox = h('details', 'pm-paste');
      pasteBox.append(h('summary', '', tt('Paste the rest')));
      if (onPhone) {
        pasteBox.append(h('p', 'lv-small', tt('A phone can’t copy a whole playlist: Spotify’s app copies one song at a time. Open this page on a computer to add the rest there.')),
          button(tt('Send this page to your computer'), 'pm-small-btn', share));
        return pasteBox;
      }
      const input = set(document.createElement('input'), { autocomplete: 'off', spellcheck: 'false', placeholder: tt('Paste the songs here'), 'aria-label': tt('Paste the songs here') });
      const take = text => {
        const ids = songIdsIn(text);
        input.value = '';
        if (!ids.length) return;
        takePaste(ids);
      };
      input.addEventListener('paste', e => { e.preventDefault(); take((e.clipboardData || window.clipboardData).getData('text')); });
      input.addEventListener('input', e => { if (/^insertFrom/.test(e.inputType || '')) take(input.value); });
      const links = h('p', 'lv-small');
      links.append(anchor(tt('Open in the Spotify app'), `spotify:playlist:${src.id}`), ' · ', set(anchor(tt('Open at open.spotify.com'), `https://open.spotify.com/playlist/${src.id}`), { target: '_blank', rel: 'noopener' }));
      pasteBox.append(h('p', 'lv-small', tt('To add the rest: open it in Spotify on a computer (the app or open.spotify.com), click a song, press {0} then {1}, and paste here.', onMac ? '⌘A' : 'Ctrl+A', onMac ? '⌘C' : 'Ctrl+C')), input, links);
      return pasteBox;
    }
    const PHASES = { warm: 'Warm-up', peak: 'Peak', cool: 'Cool-down' };
    function drawFirst() {
      const o = state.ordered;
      firstList.replaceChildren();
      if (!o) return;
      const total = src.total || songs.size;
      o.songs.slice(0, 10).forEach((s0, i) => {
        const s = known(s0), li = h('li', preview.on && preview.at === i ? 'on' : ''), words = h('div', 'lv-words');
        words.append(h('span', 'lv-t', s.title || '…'), h('span', 'lv-a', [s.artist, Number.isInteger(s.at) && total > 1 ? tt('No. {0} on the list', nf(s.at + 1)) : ''].filter(Boolean).join(' · ')));
        const phase = PHASES[o.phases[i]];
        li.append(cover(s), words, h('span', 'pm-phase ' + (o.phases[i] || ''), phase ? tt(phase) : ''));
        firstList.append(li);
      });
      listen.textContent = preview.on ? tt('Stop') : tt('Play the first 10');
      listen.disabled = !o.songs.length;
    }
    function recipe() {
      const u = new URL(`${SITE_BASE}/party/${src.id}`);
      u.searchParams.set('s', mix.seed);
      u.searchParams.set('n', String(state.ordered ? state.ordered.songs.length : count()));
      u.searchParams.set('c', String(mix.clip));
      if (!mix.curve) u.searchParams.set('flat', '1');
      if (mix.clean) u.searchParams.set('clean', '1');
      if (mix.perArtist !== 2) u.searchParams.set('a', String(mix.perArtist));
      if (mix.perAlbum !== 1) u.searchParams.set('b', String(mix.perAlbum));
      return u.toString();
    }
    function keepAddress() {
      if (!src.id || !state.ordered) return;
      const u = new URL(recipe());
      history.replaceState(null, '', u.pathname + u.search);
    }
    let qrFor = '';
    function drawQr() {
      if (!src.id || !state.ordered) { qr.replaceChildren(); qrFor = ''; return; }
      const link = recipe();
      if (link === qrFor) return;
      clearTimeout(drawQr.t);
      drawQr.t = setTimeout(() => { qrFor = link; qr.replaceChildren(qrPicture(link, tt('The mix’s link'))); }, 400);
    }
    async function share() {
      const url = src.id ? recipe() : location.href;
      const title = answer.textContent ? `${tt('{0} songs?', nf(haveCount()))} ${answer.textContent}` : 'Spotiky';
      if (navigator.share) {
        try { await navigator.share({ title, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
      }
      const ok = navigator.clipboard ? await navigator.clipboard.writeText(url).then(() => true, () => false) : false;
      shareSays.textContent = ok ? tt('Link copied') : url;
    }

    // ---- the first 10, one after another, at their best parts
    const preview = { on: false, at: -1, deck: null, turn: 0 };
    function playPreview() {
      if (!state.ordered || !state.ordered.songs.length) return;
      if (!preview.deck) preview.deck = player(ear, { onEnd: () => nextPreview(preview.turn) });
      preview.on = true;
      preview.at = -1;
      nextPreview(preview.turn);
    }
    async function nextPreview(turn) {
      if (!preview.on || turn !== preview.turn) return;
      const list = state.ordered.songs;
      preview.at++;
      if (preview.at >= Math.min(10, list.length)) return stopPreview();
      const s = known(list[preview.at]), mine = ++preview.turn;
      drawFirst();
      const part = await bestPart({ id: s.id, duration: s.duration }, 2500, mix.clip);
      if (mine !== preview.turn || !preview.on) return;
      if (!heard.some(x => x.id === s.id)) heard = [...heard, list[preview.at]];
      preview.deck.play(s.id, part.start, part.end, s.duration);
    }
    function stopPreview() {
      preview.on = false;
      preview.turn++;
      if (preview.deck) preview.deck.stop();
      drawFirst();
    }

    // ---- starting the party: a room with the mix as its list
    let starting = false;
    async function start(time) {
      const o = state.ordered;
      if (!o || o.songs.length < 2) return;
      let startAt = null;
      if (time) {
        const [hh, mm] = time.split(':').map(Number), d = new Date();
        d.setHours(hh, mm, 0, 0);
        if (d.getTime() < Date.now() + 30000) d.setDate(d.getDate() + 1);   // a time that has gone by today is tomorrow's
        startAt = d.getTime();
      }
      stopPreview();
      starting = true;
      startBtn.textContent = laterGo.textContent = tt('Opening…');
      draw();
      const ids = o.songs.map(s => s.id).slice(0, MOST);
      const { ok, data } = await postWorker('/live/open', {
        title: tt('What should we play?'), from: 'any', per: 3, clip: mix.clip, skips: 3, ...(startAt ? { startAt } : {}),
        list: { type: 'party', id: src.id, snapshot: src.kind === 'api' ? src.snapshot : null, name: src.name, source: src.kind, total: src.total || songs.size, seed: mix.seed }, songs: ids,
      });
      starting = false;
      startBtn.textContent = laterGo.textContent = tt('Start the party');
      if (ok && data.code && data.key) {
        keepFor(ROOMS_KEY, data.code, { key: data.key, title: data.room.title, at: Date.now(), sound: 'here', auto: true, whole: false });
        tell('did', { w: 'party' });
        location.assign(`/live/${data.code}${kept(ROOMS_KEY)[data.code] ? '' : '#host=' + data.key}`);
        return;
      }
      startSays.textContent = (data && data.error) || tt(NO_NET);
      startSays.hidden = false;
      draw();
    }

    // ---- reading the list
    function take(list, kind) {
      for (const t of list) {
        if (!t || !ID22.test(t.id || '') || t.kind === 'episode') continue;
        src.got++;
        if (songs.has(t.id)) src.twice++; else songs.set(t.id, { ...t });
      }
      src.kind = kind;
      remix(src.reading);
    }
    async function readPages() {
      src.reading = true;
      src.stopped = false;
      draw();
      const pages = Math.ceil(Math.min(src.total, src.most || 3000) / 100), todo = [];
      for (let p = 0; p < pages; p++) if (!src.pages.has(p)) todo.push(p);
      let failed = false;
      const worker = async () => {
        while (todo.length && !failed) {
          const p = todo.shift();
          for (let tries = 0; ; tries++) {
            const r = await getWorker(`/spotify/playlist/page?id=${src.id}&snapshot=${encodeURIComponent(src.snapshot)}&page=${p}`);
            if (r.ok) { src.pages.add(p); take(r.data.tracks, 'api'); break; }
            if (r.status === 429 && tries < 6) { await wait(((r.data && r.data.wait) || 2 ** tries) * 1000); continue; }
            if ((r.status === 0 || r.status >= 500) && r.status !== 503 && tries < 4) { await wait(1000 * 2 ** tries); continue; }
            failed = true;
            break;
          }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      src.reading = false;
      src.stopped = failed;
      remix();
    }
    async function fromEmbed(why) {
      const r = await getWorker(`/spotify/list?type=playlist&id=${src.id}`);
      if (!r.ok || !Array.isArray(r.data.tracks) || !r.data.tracks.length) return homePage(tt('Spotify doesn’t show this playlist. Is it public?'));
      src.name = r.data.name || '';
      src.by = r.data.by || '';
      src.total = Math.max(r.data.total || 0, r.data.tracks.length);
      src.why = why || '';
      take(r.data.tracks.map((t, i) => ({ ...t, at: i })), 'embed');
    }
    function takePaste(ids) {
      const before = new Map(songs);
      songs.clear();
      src.got = ids.length;
      src.twice = 0;
      ids.forEach((id, i) => { if (songs.has(id)) src.twice++; else songs.set(id, { ...(before.get(id) || { id }), at: i }); });
      src.kind = 'paste';
      lookups = { done: 0, of: [...songs.values()].filter(s => !s.title).length };
      heard = heard.filter(s => songs.has(s.id));
      remix();
      const unnamed = [...songs.values()].filter(s => !s.title).map(s => s.id);
      if (unnamed.length) nameAll(unnamed);
    }
    // A pasted list: with the Web API, every song is looked up, 50 at a time. Without it, only the songs
    // the mix takes, a few at a time, as it takes them.
    async function nameAll(ids) {
      if (apiTracks) await lookUp(ids.slice(0, 50));
      if (apiTracks) return lookUp(ids.slice(50));
      lookups = { done: 0, of: 0 };
      needed();
    }
    async function begin() {
      if (pasted) { src.kind = 'paste'; takePaste(pasted); return; }
      const r = await getWorker('/spotify/playlist?id=' + LIST);
      if (r.ok && r.data.via === 'api') {
        Object.assign(src, { name: r.data.name, by: r.data.by, total: r.data.total, snapshot: r.data.snapshot, most: r.data.most, pages: new Set() });
        src.kind = 'api';
        draw();
        return readPages().then(() => { if (!songs.size) fromEmbed(); });
      }
      return fromEmbed(r.data && r.data.missing ? tt('Spotify shows apps only the first 100 songs of its own playlists.') : '');
    }
    let width = innerWidth;
    addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; draw(); } });
    typeReady.then(draw);
    begin().catch(() => homePage(tt(NO_NET)));
  }

  if (LIST) mixPage(); else homePage();
})();
