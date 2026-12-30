// Spotiky Live (spotiky.com/live): a crowd sends the songs, each with the part it wants to hear, and a
// host plays them. index.html loads this file for four pages, and shares its helpers with it
// (h, getWorker, postWorker, hookFor, songFacts, formatTime, parseItem, tr and the rest):
//   /live                what it is, and the form that opens a room
//   /live/<code>         the room, for the people sending songs. In the browser that opened it, or by way
//                        of the host link (#host=<key>), it's the host's controls instead; ?as=fan
//                        shows a host what everyone else sees
//   /live/<code>/screen  what's on and who asked for it, for a stage, a TV or a second monitor. ?obs is a
//                        small card on nothing, for OBS, and ?dark is on black, for LED walls
//   /party, /party/<ID>  Party Mode, drawn by party.js (with party-core.js), which gets these helpers as
//                        window.SpotikyLive. A party is a room whose list is the mix, played at the same
//                        length of each song, where guests can vote to skip one, and that can start at a time.
(() => {
  'use strict';

  const root = document.getElementById('liveView');
  root.setAttribute('role', 'main');
  const at = decodeSafe(location.pathname).match(/^\/live(?:\/([^/]+?)(\/screen)?)?\/?$/i) || (/^\/party(\/|$)/i.test(location.pathname) ? ['', ''] : ['', 'none']);
  const CODE = at[1] ? at[1].toLowerCase() : '';
  const query = new URLSearchParams(location.search);
  if (/^[0-9a-z]{4,6}$/.test(CODE)) roomQuery = '&room=' + CODE;   // see ROOM_FINDS_PER_HOUR in the Worker
  const POLL_MS = 4000;                       // how often the host's page and the screen ask for news
  const PARTY_CORE_JS = '/party-core.js?v=1', PARTY_JS = '/party.js?v=2';
  const PART_MAX = 90, PART_LEN = 22;         // seconds: the longest part, and one when nothing says how long
  const ID22 = /^[A-Za-z0-9]{22}$/;
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- Words -----------------------------------------------------------------------------------------
  // /live, the pages a crowd sees and the screen are in the visitor's language: these rows join
  // index.html's (English, es, pt, fr, de, it, tr, id, hi, ja, ko). The host's controls are in English for now.
  const LIVE_WORDS = [
    ["{0} more", "{0} más", "mais {0}", "{0} de plus", "{0} weitere", "{0} in più", "{0} kişi daha", "{0} lainnya", "{0} अन्य", "ほか{0}人", "{0}명 더"],
    ["1 person", "1 persona", "1 pessoa", "1 personne", "1 Person", "1 persona", "1 kişi", "1 orang", "1 व्यक्ति", "1人", "1명"],
    ["{0} people", "{0} personas", "{0} pessoas", "{0} personnes", "{0} Personen", "{0} persone", "{0} kişi", "{0} orang", "{0} लोग", "{0}人", "{0}명"],
    ["Asked for by {0}", "Pedida por {0}", "Pedida por {0}", "Demandé par {0}", "Gewünscht von {0}", "Richiesto da {0}", "İsteyen: {0}", "Diminta oleh {0}", "फ़रमाइश: {0}", "リクエスト: {0}", "신청: {0}"],
    ["Scan to send a song: {0}", "Escanea para mandar una canción: {0}", "Escaneie para mandar uma música: {0}", "Scannez pour envoyer un titre : {0}", "Scannen und einen Song schicken: {0}", "Scansiona per mandare un brano: {0}", "Şarkı göndermek için tara: {0}", "Pindai untuk mengirim lagu: {0}", "गाना भेजने के लिए स्कैन करें: {0}", "スキャンして曲を送る: {0}", "스캔해서 노래 보내기: {0}"],
    ["One song at a time here: paste a song’s link, or type its name.", "Aquí, una canción a la vez: pega su enlace o escribe su nombre.", "Aqui é uma música por vez: cole o link dela ou digite o nome.", "Ici, un titre à la fois : collez son lien ou tapez son nom.", "Hier geht nur ein Song auf einmal: Füge seinen Link ein oder tippe seinen Namen.", "Qui un brano alla volta: incolla il suo link o scrivi il titolo.", "Burada her seferinde bir şarkı: bağlantısını yapıştır ya da adını yaz.", "Di sini satu lagu setiap kali: tempel tautannya atau ketik judulnya.", "यहाँ एक बार में एक गाना: उसका लिंक पेस्ट करें या उसका नाम लिखें।", "ここでは1曲ずつです。曲のリンクを貼り付けるか、曲名を入力してください。", "여기서는 한 번에 한 곡입니다. 노래 링크를 붙여넣거나 제목을 입력하세요."],
    ["Songs found", "Canciones encontradas", "Músicas encontradas", "Titres trouvés", "Gefundene Songs", "Brani trovati", "Bulunan şarkılar", "Lagu yang ditemukan", "मिले हुए गाने", "見つかった曲", "찾은 노래"],
    ["There’s no room with the code {0}", "No hay ninguna sala con el código {0}", "Não há nenhuma sala com o código {0}", "Aucune salle n’a le code {0}", "Es gibt keinen Raum mit dem Code {0}", "Non c’è nessuna stanza con il codice {0}", "{0} kodlu bir oda yok", "Tidak ada ruang dengan kode {0}", "{0} कोड वाला कोई रूम नहीं है", "コード「{0}」のルームはありません", "코드가 {0}인 룸이 없습니다"],
    ["Check the code on the screen, or open a room of your own.", "Mira el código en la pantalla o abre tu propia sala.", "Confira o código na tela ou abra a sua própria sala.", "Vérifiez le code à l’écran, ou ouvrez votre propre salle.", "Sieh dir den Code auf dem Bildschirm noch mal an oder öffne einen eigenen Raum.", "Controlla il codice sullo schermo, o apri una stanza tua.", "Ekrandaki kodu kontrol et ya da kendi odanı aç.", "Cek kode di layar, atau buka ruangmu sendiri.", "स्क्रीन पर कोड देखें, या अपना रूम खोलें।", "画面のコードを確かめるか、自分のルームを開いてください。", "화면의 코드를 확인하거나 직접 룸을 여세요."],
    ["Open your own room", "Abre tu propia sala", "Abra a sua própria sala", "Ouvrir votre propre salle", "Eigenen Raum öffnen", "Apri una stanza tua", "Kendi odanı aç", "Buka ruangmu sendiri", "अपना रूम खोलें", "自分のルームを開く", "내 룸 열기"],
    ["Try again", "Reintentar", "Tentar de novo", "Réessayer", "Noch mal versuchen", "Riprova", "Tekrar dene", "Coba lagi", "फिर से कोशिश करें", "もう一度試す", "다시 시도"],
    ["Couldn’t reach Spotiky. Check your connection and try again.", "No se pudo conectar con Spotiky. Revisa tu conexión e inténtalo de nuevo.", "Não foi possível falar com o Spotiky. Verifique sua conexão e tente de novo.", "Impossible de joindre Spotiky. Vérifiez votre connexion et réessayez.", "Spotiky ist nicht erreichbar. Prüf deine Verbindung und versuch es noch mal.", "Impossibile raggiungere Spotiky. Controlla la connessione e riprova.", "Spotiky’ye ulaşılamadı. Bağlantını kontrol edip tekrar dene.", "Tidak bisa menghubungi Spotiky. Cek koneksimu lalu coba lagi.", "Spotiky तक नहीं पहुँच पाए। अपना कनेक्शन जाँचें और फिर से कोशिश करें।", "Spotikyに接続できませんでした。接続を確かめて、もう一度お試しください。", "Spotiky에 연결하지 못했습니다. 연결을 확인하고 다시 시도하세요."],
    ["Your song", "Tu canción", "Sua música", "Votre titre", "Dein Song", "Il tuo brano", "Senin şarkın", "Lagumu", "आपका गाना", "あなたの曲", "내 노래"],
    ["Asked for so far", "Pedidas hasta ahora", "Pedidas até agora", "Demandés jusqu’ici", "Bisher gewünscht", "Richiesti finora", "Şimdiye kadar istenenler", "Yang sudah diminta", "अब तक की फ़रमाइशें", "これまでのリクエスト", "지금까지 신청된 노래"],
    ["Pick a song", "Elige una canción", "Escolha uma música", "Choisissez un titre", "Wähle einen Song", "Scegli un brano", "Bir şarkı seç", "Pilih lagu", "एक गाना चुनें", "曲を選ぶ", "노래 고르기"],
    ["Find a song on this list", "Busca una canción en esta lista", "Busque uma música nesta lista", "Chercher un titre dans cette liste", "Song in dieser Liste suchen", "Cerca un brano in questa lista", "Bu listede şarkı ara", "Cari lagu di daftar ini", "इस सूची में गाना खोजें", "このリストから曲を探す", "이 목록에서 노래 찾기"],
    ["Song or artist name, or a Spotify link", "Canción, artista o enlace de Spotify", "Música, artista ou link do Spotify", "Titre, artiste ou lien Spotify", "Song, Interpret oder Spotify-Link", "Brano, artista o link Spotify", "Şarkı, sanatçı ya da Spotify bağlantısı", "Judul lagu, artis, atau tautan Spotify", "गाना, कलाकार या Spotify लिंक", "曲名、アーティスト名、Spotifyのリンク", "노래, 아티스트 또는 Spotify 링크"],
    ["Send a song", "Manda una canción", "Mande uma música", "Envoyez un titre", "Schick einen Song", "Manda un brano", "Şarkı gönder", "Kirim lagu", "गाना भेजें", "曲を送る", "노래 보내기"],
    ["Refresh", "Actualizar", "Atualizar", "Actualiser", "Aktualisieren", "Aggiorna", "Yenile", "Muat ulang", "रीफ़्रेश करें", "更新", "새로고침"],
    ["Change the part of {0}", "Cambiar la parte de {0}", "Mudar o trecho de {0}", "Changer le passage de {0}", "Stelle von {0} ändern", "Cambia la parte di {0}", "{0} şarkısının kısmını değiştir", "Ubah bagian {0}", "{0} का हिस्सा बदलें", "「{0}」の部分を変える", "{0}의 구간 바꾸기"],
    ["You asked for this", "La pediste tú", "Você pediu esta", "Demandé par vous", "Von dir gewünscht", "L’hai chiesto tu", "Bunu sen istedin", "Kamu yang minta", "आपकी फ़रमाइश", "リクエスト済み", "내가 신청함"],
    ["Me too", "Yo también", "Eu também", "Moi aussi", "Ich auch", "Anch’io", "Ben de", "Aku juga", "मैं भी", "私も", "나도"],
    ["Ask for it", "Pedir", "Pedir", "Demander", "Wünschen", "Chiedi", "İste", "Minta", "फ़रमाइश करें", "リクエスト", "신청"],
    ["On now: {0}", "Suena ahora: {0}", "Tocando agora: {0}", "En ce moment : {0}", "Läuft gerade: {0}", "Adesso: {0}", "Şimdi çalan: {0}", "Sekarang: {0}", "अभी चल रहा है: {0}", "再生中: {0}", "지금 나오는 노래: {0}"],
    ["This room isn’t taking songs right now.", "Esta sala no recibe canciones en este momento.", "Esta sala não está recebendo músicas agora.", "Cette salle ne prend pas de titres pour le moment.", "Dieser Raum nimmt gerade keine Songs an.", "Questa stanza adesso non accetta brani.", "Bu oda şu anda şarkı almıyor.", "Ruang ini sedang tidak menerima lagu.", "यह रूम अभी गाने नहीं ले रहा है।", "このルームは今、曲を受け付けていません。", "이 룸은 지금 노래를 받지 않습니다."],
    ["And {0} more songs in line.", "Y {0} canciones más en la fila.", "E mais {0} músicas na fila.", "Et {0} autres titres dans la file.", "Und {0} weitere Songs in der Schlange.", "E altri {0} brani in coda.", "Sırada {0} şarkı daha var.", "Dan {0} lagu lagi di antrean.", "और कतार में {0} गाने और हैं।", "ほかに{0}曲が待っています。", "대기 중인 노래가 {0}곡 더 있습니다."],
    ["Nobody has sent a song yet. Yours can be the first.", "Nadie ha mandado una canción todavía. La tuya puede ser la primera.", "Ninguém mandou uma música ainda. A sua pode ser a primeira.", "Personne n’a encore envoyé de titre. Le vôtre peut être le premier.", "Noch hat niemand einen Song geschickt. Deiner kann der erste sein.", "Nessuno ha ancora mandato un brano. Il tuo può essere il primo.", "Henüz kimse şarkı göndermedi. İlki seninki olabilir.", "Belum ada yang mengirim lagu. Lagumu bisa jadi yang pertama.", "अभी तक किसी ने गाना नहीं भेजा। पहला आपका हो सकता है।", "まだ誰も曲を送っていません。最初の1曲をどうぞ。", "아직 아무도 노래를 보내지 않았습니다. 첫 곡을 보내 보세요."],
    ["Played so far: {0}", "Ya sonaron: {0}", "Já tocaram: {0}", "Déjà passés : {0}", "Schon gespielt: {0}", "Già passati: {0}", "Şimdiye kadar çalan: {0}", "Sudah diputar: {0}", "अब तक बजे: {0}", "再生済み: {0}", "지금까지 나온 노래: {0}"],
    ["Up to date.", "Al día.", "Tudo atualizado.", "À jour.", "Alles aktuell.", "Aggiornato.", "Güncel.", "Sudah terbaru.", "सब अप टू डेट है।", "最新の状態です。", "최신 상태입니다."],
    ["Close", "Cerrar", "Fechar", "Fermer", "Schließen", "Chiudi", "Kapat", "Tutup", "बंद करें", "閉じる", "닫기"],
    ["Where it starts", "Dónde empieza", "Onde começa", "Où ça commence", "Wo es anfängt", "Dove inizia", "Nereden başlasın", "Mulai dari mana", "कहाँ से शुरू हो", "始まる位置", "시작 위치"],
    ["Listen", "Escuchar", "Ouvir", "Écouter", "Anhören", "Ascolta", "Dinle", "Dengarkan", "सुनें", "聴く", "듣기"],
    ["Start it here", "Empezar aquí", "Começar aqui", "Commencer ici", "Hier anfangen", "Inizia qui", "Buradan başlasın", "Mulai di sini", "यहाँ से शुरू करें", "ここから始める", "여기서 시작"],
    ["Starts", "Empieza", "Começa", "Début", "Start", "Inizio", "Başlangıç", "Mulai", "शुरू", "開始", "시작"],
    ["Ends", "Termina", "Termina", "Fin", "Ende", "Fine", "Bitiş", "Selesai", "ख़त्म", "終了", "끝"],
    ["Shown when your song is on", "Se ve cuando suena tu canción", "Aparece quando sua música toca", "S’affiche quand votre titre passe", "Zu sehen, wenn dein Song läuft", "Si vede quando passa il tuo brano", "Şarkın çalarken görünür", "Tampil saat lagumu diputar", "आपका गाना बजने पर दिखेगा", "曲が流れるときに表示されます", "내 노래가 나올 때 표시됩니다"],
    ["Your name (optional)", "Tu nombre (opcional)", "Seu nome (opcional)", "Votre nom (facultatif)", "Dein Name (optional)", "Il tuo nome (facoltativo)", "Adın (isteğe bağlı)", "Namamu (opsional)", "आपका नाम (वैकल्पिक)", "お名前（任意）", "이름 (선택)"],
    ["Change it", "Cambiar", "Mudar", "Modifier", "Ändern", "Cambia", "Değiştir", "Ubah", "बदलें", "変更する", "바꾸기"],
    ["Send", "Mandar", "Mandar", "Envoyer", "Schicken", "Manda", "Gönder", "Kirim", "भेजें", "送る", "보내기"],
    ["Finding its best part…", "Buscando su mejor parte…", "Procurando a melhor parte…", "Recherche de son meilleur moment…", "Suche die beste Stelle…", "Cerco la sua parte migliore…", "En iyi kısmı bulunuyor…", "Mencari bagian terbaiknya…", "सबसे अच्छा हिस्सा खोज रहे हैं…", "聴きどころを探しています…", "하이라이트를 찾는 중…"],
    ["This is its best part. Move it if you want another.", "Esta es su mejor parte. Muévela si quieres otra.", "Esta é a melhor parte. Mova se quiser outra.", "Voici son meilleur moment. Déplacez-le si vous en voulez un autre.", "Das ist die beste Stelle. Verschieb sie, wenn du eine andere willst.", "Questa è la sua parte migliore. Spostala se ne vuoi un’altra.", "En iyi kısmı burası. Başka bir yer istersen kaydır.", "Ini bagian terbaiknya. Geser kalau mau bagian lain.", "यह इसका सबसे अच्छा हिस्सा है। कोई और चाहिए तो इसे खिसकाएँ।", "ここが聴きどころです。ほかの部分がよければ動かしてください。", "여기가 하이라이트입니다. 다른 부분을 원하면 옮기세요."],
    ["Press play in the player to hear it.", "Pulsa reproducir en el reproductor para oírla.", "Aperte o play no player para ouvir.", "Appuyez sur lecture dans le lecteur pour l’entendre.", "Drück im Player auf Play, um sie zu hören.", "Premi play nel player per sentirlo.", "Duymak için oynatıcıda çal tuşuna bas.", "Tekan putar di pemutar untuk mendengarnya.", "सुनने के लिए प्लेयर में प्ले दबाएँ।", "プレーヤーの再生ボタンを押すと聴けます。", "플레이어에서 재생을 누르면 들을 수 있습니다."],
    ["Stop", "Parar", "Parar", "Arrêter", "Stopp", "Ferma", "Durdur", "Berhenti", "रोकें", "止める", "멈추기"],
    ["Without a Spotify login here you hear a preview, which may be another part. The times you send still count.", "Sin iniciar sesión en Spotify aquí, oyes un avance que puede ser de otra parte. Los tiempos que mandes cuentan igual.", "Sem login no Spotify aqui, você ouve uma prévia, que pode ser de outra parte. Os tempos que você mandar valem do mesmo jeito.", "Sans connexion à Spotify ici, vous entendez un extrait, peut-être d’un autre passage. Les temps que vous envoyez comptent quand même.", "Ohne Spotify-Anmeldung hörst du hier eine Vorschau, vielleicht von einer anderen Stelle. Deine Zeiten zählen trotzdem.", "Senza l’accesso a Spotify qui senti un’anteprima, forse di un’altra parte. I tempi che mandi valgono lo stesso.", "Burada Spotify’a giriş yapmadan bir önizleme duyarsın; başka bir kısım olabilir. Gönderdiğin süreler yine de geçerli.", "Tanpa masuk ke Spotify di sini, kamu mendengar pratinjau, mungkin dari bagian lain. Waktu yang kamu kirim tetap berlaku.", "यहाँ Spotify में लॉग इन किए बिना प्रीव्यू सुनाई देता है, जो किसी और हिस्से का हो सकता है। आपके भेजे समय फिर भी गिने जाएँगे।", "ここでSpotifyにログインしていないと、別の部分のプレビューが流れることがあります。送った時間はそのまま使われます。", "여기서 Spotify에 로그인하지 않으면 다른 부분의 미리듣기가 나올 수 있습니다. 보낸 시간은 그대로 반영됩니다."],
    ["Starting…", "Empezando…", "Começando…", "Lancement…", "Startet…", "Avvio…", "Başlıyor…", "Memulai…", "शुरू हो रहा है…", "再生を始めています…", "시작하는 중…"],
    ["Sending…", "Mandando…", "Mandando…", "Envoi…", "Wird geschickt…", "Invio…", "Gönderiliyor…", "Mengirim…", "भेज रहे हैं…", "送信中…", "보내는 중…"],
    ["You have all your songs in line. When one of them has played you can send another.", "Ya tienes todas tus canciones en la fila. Cuando suene una, puedes mandar otra.", "Todas as suas músicas já estão na fila. Quando uma tocar, você pode mandar outra.", "Tous vos titres sont déjà dans la file. Quand l’un d’eux sera passé, vous pourrez en envoyer un autre.", "Alle deine Songs sind schon in der Schlange. Wenn einer gelaufen ist, kannst du den nächsten schicken.", "Hai già tutti i tuoi brani in coda. Quando ne sarà passato uno, potrai mandarne un altro.", "Bütün şarkıların sırada. Biri çaldıktan sonra yenisini gönderebilirsin.", "Semua lagumu sudah di antrean. Setelah salah satunya diputar, kamu bisa mengirim lagi.", "आपके सारे गाने कतार में हैं। एक बज जाने के बाद आप दूसरा भेज सकते हैं।", "送れる曲はすべて順番を待っています。1曲流れたら、また送れます。", "보낼 수 있는 곡을 모두 보냈습니다. 한 곡이 나오면 또 보낼 수 있습니다."],
    ["That one has been played already.", "Esa ya sonó.", "Essa já tocou.", "Ce titre est déjà passé.", "Der lief schon.", "Questo è già passato.", "Bu şarkı zaten çaldı.", "Lagu itu sudah diputar.", "वह गाना पहले ही बज चुका है।", "その曲はもう流れました。", "그 노래는 이미 나왔습니다."],
    ["The host passed on that one.", "El anfitrión la descartó.", "O anfitrião descartou essa.", "L’hôte n’a pas retenu ce titre.", "Den hat der Host ausgelassen.", "L’host lo ha scartato.", "Oda sahibi bu şarkıyı geçti.", "Host melewatkan lagu itu.", "होस्ट ने वह गाना छोड़ दिया।", "その曲はホストに見送られました。", "호스트가 그 노래는 넘겼습니다."],
    ["The host isn’t taking songs from you in this room.", "El anfitrión no acepta tus canciones en esta sala.", "O anfitrião não está aceitando músicas suas nesta sala.", "L’hôte n’accepte pas vos titres dans cette salle.", "Der Host nimmt in diesem Raum keine Songs von dir an.", "L’host non accetta i tuoi brani in questa stanza.", "Oda sahibi bu odada senden şarkı almıyor.", "Host tidak menerima lagu darimu di ruang ini.", "होस्ट इस रूम में आपसे गाने नहीं ले रहा है।", "このルームのホストは、あなたからの曲を受け付けていません。", "호스트가 이 룸에서 내 노래를 받지 않습니다."],
    ["You can send {0} more.", "Puedes mandar {0} más.", "Você pode mandar mais {0}.", "Vous pouvez en envoyer encore {0}.", "Du kannst noch {0} schicken.", "Puoi mandarne ancora {0}.", "{0} tane daha gönderebilirsin.", "Kamu bisa kirim {0} lagi.", "आप {0} और भेज सकते हैं।", "あと{0}曲送れます。", "{0}곡 더 보낼 수 있습니다."],
    ["When one of yours has played you can send another.", "Cuando suene una de las tuyas, puedes mandar otra.", "Quando uma das suas tocar, você pode mandar outra.", "Quand l’un des vôtres sera passé, vous pourrez en envoyer un autre.", "Wenn einer von deinen gelaufen ist, kannst du den nächsten schicken.", "Quando uno dei tuoi sarà passato, potrai mandarne un altro.", "Seninkilerden biri çalınca yenisini gönderebilirsin.", "Setelah salah satu lagumu diputar, kamu bisa mengirim lagi.", "आपका एक गाना बज जाने के बाद आप दूसरा भेज सकते हैं।", "送った曲が流れたら、また送れます。", "보낸 노래가 나오면 또 보낼 수 있습니다."],
    ["Changed.", "Cambiada.", "Mudada.", "Modifié.", "Geändert.", "Cambiato.", "Değiştirildi.", "Diubah.", "बदल दिया।", "変更しました。", "바꿨습니다."],
    ["Sent. It’s number {0} in line.", "Enviada. Es la número {0} en la fila.", "Enviada. É a número {0} na fila.", "Envoyé. C’est le numéro {0} dans la file.", "Geschickt. Nummer {0} in der Schlange.", "Inviato. È il numero {0} in coda.", "Gönderildi. Sırası: {0}.", "Terkirim. Nomor {0} di antrean.", "भेज दिया। कतार में नंबर {0} पर है।", "送りました。{0}番目です。", "보냈습니다. {0}번째입니다."],
    ["Sent.", "Enviada.", "Enviada.", "Envoyé.", "Geschickt.", "Inviato.", "Gönderildi.", "Terkirim.", "भेज दिया।", "送りました。", "보냈습니다."],
    ["{0} asks for {1}", "{0} pide {1}", "{0} pede {1}", "{0} demande {1}", "{0} wünscht sich {1}", "{0} chiede {1}", "{0} istiyor: {1}", "{0} minta {1}", "{0} की फ़रमाइश: {1}", "{0}さんのリクエスト: {1}", "{0}님의 신청곡: {1}"],
    ["Someone asks for {0}", "Alguien pide {0}", "Alguém pede {0}", "Quelqu’un demande {0}", "Jemand wünscht sich {0}", "Qualcuno chiede {0}", "Biri istiyor: {0}", "Ada yang minta {0}", "किसी की फ़रमाइश: {0}", "リクエスト: {0}", "신청곡: {0}"],
    ["1 song in line", "1 canción en la fila", "1 música na fila", "1 titre dans la file", "1 Song in der Schlange", "1 brano in coda", "Sırada 1 şarkı", "1 lagu di antrean", "कतार में 1 गाना", "1曲待ち", "대기 중 1곡"],
    ["{0} songs in line", "{0} canciones en la fila", "{0} músicas na fila", "{0} titres dans la file", "{0} Songs in der Schlange", "{0} brani in coda", "Sırada {0} şarkı", "{0} lagu di antrean", "कतार में {0} गाने", "{0}曲待ち", "대기 중 {0}곡"],
    ["Next: {0}", "Sigue: {0}", "A seguir: {0}", "Ensuite : {0}", "Als Nächstes: {0}", "Poi: {0}", "Sıradaki: {0}", "Berikutnya: {0}", "अगला: {0}", "次: {0}", "다음: {0}"],
    ["Spotiky Live: your crowd sends the songs", "Spotiky Live: tu público manda las canciones", "Spotiky Live: seu público manda as músicas", "Spotiky Live : votre public envoie les titres", "Spotiky Live: Dein Publikum schickt die Songs", "Spotiky Live: il tuo pubblico manda i brani", "Spotiky Live: şarkıları kalabalık gönderir", "Spotiky Live: penontonmu yang mengirim lagu", "Spotiky Live: गाने आपकी भीड़ भेजती है", "Spotiky Live: 曲はみんなが送る", "Spotiky Live: 노래는 사람들이 보냅니다"],
    ["Your crowd sends the songs. You play the best part of each.", "Tu público manda las canciones. Tú pones la mejor parte de cada una.", "Seu público manda as músicas. Você toca a melhor parte de cada uma.", "Votre public envoie les titres. Vous jouez le meilleur moment de chacun.", "Dein Publikum schickt die Songs. Du spielst die beste Stelle von jedem.", "Il tuo pubblico manda i brani. Tu metti la parte migliore di ognuno.", "Şarkıları kalabalık gönderir. Sen her birinin en iyi kısmını çalarsın.", "Penontonmu mengirim lagunya. Kamu memutar bagian terbaiknya.", "गाने आपकी भीड़ भेजती है। आप हर गाने का सबसे अच्छा हिस्सा बजाते हैं।", "曲はみんなが送る。あなたは、それぞれの聴きどころを流す。", "노래는 사람들이 보내고, 당신은 그 하이라이트를 틉니다."],
    ["Open a room and put its code on a screen. People send songs, down to the seconds they want to hear, and what most of them ask for comes first.", "Abre una sala y pon su código en una pantalla. La gente manda canciones, con los segundos exactos que quiere oír, y lo más pedido va primero.", "Abra uma sala e coloque o código numa tela. As pessoas mandam músicas, com os segundos exatos que querem ouvir, e as mais pedidas vêm primeiro.", "Ouvrez une salle et affichez son code sur un écran. Les gens envoient des titres, à la seconde près, et les plus demandés passent en premier.", "Öffne einen Raum und zeig seinen Code auf einem Bildschirm. Die Leute schicken Songs, auf die Sekunde genau, und was sich die meisten wünschen, kommt zuerst.", "Apri una stanza e metti il suo codice su uno schermo. La gente manda i brani, con i secondi esatti che vuole sentire, e i più richiesti vengono per primi.", "Bir oda aç ve kodunu ekrana koy. İnsanlar, duymak istedikleri saniyelere kadar seçerek şarkı gönderir; en çok istenen öne geçer.", "Buka ruang dan tampilkan kodenya di layar. Orang mengirim lagu, sampai ke detik yang ingin mereka dengar, dan yang paling banyak diminta didahulukan.", "एक रूम खोलें और उसका कोड स्क्रीन पर दिखाएँ। लोग गाने भेजते हैं, उन सेकंडों के साथ जो वे सुनना चाहते हैं, और सबसे ज़्यादा माँगा गया गाना पहले आता है।", "ルームを開いて、コードを画面に映すだけ。みんなが聴きたい部分を秒単位で選んで曲を送り、リクエストの多い曲が先に並びます。", "룸을 열고 코드를 화면에 띄우세요. 사람들이 듣고 싶은 구간까지 골라 노래를 보내고, 가장 많이 신청된 곡이 앞에 옵니다."],
    ["What’s it for?", "¿Para qué es?", "Para que é?", "C’est pour quoi ?", "Wofür ist er?", "Per cosa ti serve?", "Ne için?", "Untuk apa?", "किसके लिए?", "何に使いますか？", "어디에 쓰나요?"],
    ["A show", "Un concierto", "Um show", "Un concert", "Ein Auftritt", "Un concerto", "Konser", "Konser", "शो", "ライブ", "공연"],
    ["A stream", "Un stream", "Uma live", "Un stream", "Ein Stream", "Una diretta", "Yayın", "Streaming", "स्ट्रीम", "配信", "방송"],
    ["New music", "Música nueva", "Música nova", "Nouveautés", "Neue Musik", "Nuova musica", "Yeni müzik", "Musik baru", "नया संगीत", "新しい音楽", "새 음악"],
    ["A party", "Una fiesta", "Uma festa", "Une fête", "Eine Party", "Una festa", "Parti", "Pesta", "पार्टी", "パーティー", "파티"],
    ["Pick the encore", "Elige el bis", "Escolha o bis", "Choisissez le rappel", "Wählt die Zugabe", "Scegli il bis", "Bisi sen seç", "Pilih lagu encore-nya", "एनकोर आप चुनें", "アンコールを選んで", "앙코르를 골라 주세요"],
    ["What should I play next?", "¿Qué pongo ahora?", "O que eu toco agora?", "Je joue quoi ensuite ?", "Was soll ich als Nächstes spielen?", "Cosa metto adesso?", "Sırada ne çalayım?", "Habis ini putar apa?", "अब क्या बजाऊँ?", "次は何を流す？", "다음엔 뭘 틀까요?"],
    ["Send me your best track", "Mándame tu mejor tema", "Me mande sua melhor música", "Envoyez-moi votre meilleur titre", "Schick mir deinen besten Track", "Mandami il tuo pezzo migliore", "Bana en iyi parçanı gönder", "Kirim lagu terbaikmu", "मुझे अपना सबसे अच्छा ट्रैक भेजें", "いちばんの自信作を送って", "가장 자신 있는 곡을 보내 주세요"],
    ["What should we play?", "¿Qué ponemos?", "O que a gente toca?", "On passe quoi ?", "Was sollen wir spielen?", "Cosa mettiamo?", "Ne çalalım?", "Putar lagu apa?", "क्या बजाएँ?", "何を流す？", "뭘 틀까요?"],
    ["Fans pick from your songs, before you go on or while you’re up there. The song that’s on, and who asked for it, fills the big screen.", "Los fans eligen entre tus canciones, antes de que salgas o mientras estás en el escenario. La que suena, y quién la pidió, llena la pantalla grande.", "Os fãs escolhem entre as suas músicas, antes de você entrar ou com você no palco. A que está tocando, e quem pediu, ocupa o telão.", "Les fans choisissent parmi vos titres, avant votre entrée ou pendant que vous êtes sur scène. Le titre en cours, et qui l’a demandé, remplit le grand écran.", "Fans wählen aus deinen Songs, bevor du auftrittst oder während du auf der Bühne stehst. Was läuft und wer es sich gewünscht hat, füllt die große Leinwand.", "I fan scelgono tra i tuoi brani, prima che tu salga sul palco o mentre ci sei. Quello in corso, e chi l’ha chiesto, riempie il grande schermo.", "Hayranlar, sen sahneye çıkmadan önce ya da sahnedeyken senin şarkılarından seçer. Çalan şarkı ve onu kimin istediği büyük ekranı doldurur.", "Penggemar memilih dari lagu-lagumu, sebelum kamu tampil atau saat kamu di panggung. Lagu yang sedang dimainkan, dan siapa yang memintanya, memenuhi layar besar.", "फ़ैन आपके गानों में से चुनते हैं, आपके मंच पर आने से पहले या जब आप मंच पर हों। जो गाना चल रहा है और किसने माँगा, वह बड़ी स्क्रीन पर छा जाता है।", "出番の前でも、ステージの上でも、ファンがあなたの曲から選びます。流れている曲と、リクエストした人の名前が大画面いっぱいに映ります。", "무대에 오르기 전이든 무대 위에서든, 팬들이 당신의 노래 중에서 고릅니다. 지금 나오는 노래와 신청한 사람이 큰 화면을 가득 채웁니다."],
    ["Viewers send songs from a link, or by typing !song in your Twitch chat, and vote W or L while each one is on. A card for OBS shows what’s playing.", "Los espectadores mandan canciones desde un enlace o escribiendo !song en tu chat de Twitch, y votan W o L mientras suena cada una. Una tarjeta para OBS muestra qué suena.", "Quem assiste manda músicas por um link ou digitando !song no seu chat da Twitch, e vota W ou L enquanto cada uma toca. Um cartão para o OBS mostra o que está tocando.", "Les spectateurs envoient des titres depuis un lien, ou en tapant !song dans votre chat Twitch, et votent W ou L pendant chacun. Une carte pour OBS montre ce qui passe.", "Zuschauer schicken Songs über einen Link oder mit !song in deinem Twitch-Chat und stimmen mit W oder L ab, während sie laufen. Eine Karte für OBS zeigt, was gerade läuft.", "Chi guarda manda i brani da un link, o scrivendo !song nella tua chat Twitch, e vota W o L mentre passano. Una scheda per OBS mostra cosa sta suonando.", "İzleyiciler bir bağlantıdan ya da Twitch sohbetine !song yazarak şarkı gönderir, her biri çalarken W ya da L ile oy verir. OBS için bir kart çalanı gösterir.", "Penonton mengirim lagu lewat tautan, atau dengan mengetik !song di chat Twitch-mu, lalu memilih W atau L saat lagunya diputar. Kartu untuk OBS menampilkan yang sedang diputar.", "दर्शक लिंक से या आपके Twitch चैट में !song लिखकर गाने भेजते हैं, और हर गाने के दौरान W या L वोट करते हैं। OBS के लिए एक कार्ड दिखाता है कि क्या बज रहा है।", "視聴者はリンクから、またはTwitchのチャットに !song と打って曲を送り、流れているあいだWかLで投票します。OBS用のカードには再生中の曲が表示されます。", "시청자가 링크나 Twitch 채팅의 !song으로 노래를 보내고, 노래가 나오는 동안 W나 L로 투표합니다. OBS용 카드에 지금 나오는 곡이 표시됩니다."],
    ["Artists send you a track and the seconds that sell it. You hear those seconds of each, one after another, and star the ones to come back to.", "Los artistas te mandan un tema y los segundos que mejor lo venden. Escuchas esos segundos de cada uno, uno tras otro, y marcas con estrella los que quieres volver a oír.", "Artistas mandam uma música e os segundos que a vendem. Você ouve esses segundos de cada uma, uma após a outra, e marca com estrela as que quer ouvir de novo.", "Les artistes vous envoient un titre et les secondes qui le vendent le mieux. Vous écoutez ces secondes l’une après l’autre, et marquez d’une étoile les titres à retenir.", "Künstler schicken dir einen Track und die Sekunden, die ihn verkaufen. Du hörst genau diese Sekunden, einen nach dem anderen, und gibst denen einen Stern, auf die du zurückkommen willst.", "Gli artisti ti mandano un pezzo e i secondi che lo vendono meglio. Ascolti quei secondi di ognuno, uno dopo l’altro, e metti una stella a quelli da risentire.", "Sanatçılar sana bir parça ve onu en iyi anlatan saniyeleri gönderir. Her birinin o saniyelerini art arda dinler, tekrar dönmek istediklerine yıldız koyarsın.", "Artis mengirim lagu beserta detik-detik terkuatnya. Kamu mendengar bagian itu satu per satu, lalu memberi bintang pada yang ingin kamu dengar lagi.", "कलाकार आपको एक ट्रैक और उसके सबसे दमदार सेकंड भेजते हैं। आप एक के बाद एक हर ट्रैक के वही सेकंड सुनते हैं, और जिन पर लौटना हो उन्हें स्टार देते हैं।", "アーティストが曲と、いちばん聴かせたい数秒を送ってきます。その数秒を次々に聴いて、また聴きたい曲に星を付けます。", "아티스트가 곡과 가장 들려주고 싶은 몇 초를 보냅니다. 그 부분만 차례로 듣고, 다시 듣고 싶은 곡에 별을 표시하세요."],
    ["Guests scan a code and line up songs. One plays after another by itself, the best part of each or the whole song.", "Los invitados escanean un código y ponen canciones en la fila. Suenan solas una tras otra: la mejor parte de cada una o la canción entera.", "Os convidados escaneiam um código e colocam músicas na fila. Elas tocam sozinhas, uma após a outra: a melhor parte de cada uma ou a música inteira.", "Les invités scannent un code et ajoutent des titres à la file. Ils s’enchaînent tout seuls : le meilleur moment de chacun, ou le titre entier.", "Gäste scannen einen Code und reihen Songs ein. Sie laufen von allein nacheinander: die beste Stelle von jedem oder der ganze Song.", "Gli invitati scansionano un codice e mettono in coda i brani. Passano da soli uno dopo l’altro: la parte migliore di ognuno, o il brano intero.", "Misafirler bir kodu tarayıp şarkıları sıraya dizer. Şarkılar kendiliğinden art arda çalar: her birinin en iyi kısmı ya da tamamı.", "Tamu memindai kode dan mengantrekan lagu. Lagu diputar sendiri satu per satu: bagian terbaiknya saja, atau lagu utuh.", "मेहमान एक कोड स्कैन करके गाने कतार में लगाते हैं। वे अपने आप एक के बाद एक बजते हैं: हर गाने का सबसे अच्छा हिस्सा, या पूरा गाना।", "ゲストがコードをスキャンして曲を並べます。あとは自動で次々に流れます。聴きどころだけでも、1曲まるごとでも。", "손님들이 코드를 스캔해 노래를 줄 세웁니다. 그다음은 저절로 한 곡씩 이어집니다. 하이라이트만, 또는 노래 전체로요."],
    ["The question on the screen", "La pregunta en la pantalla", "A pergunta na tela", "La question à l’écran", "Die Frage auf dem Bildschirm", "La domanda sullo schermo", "Ekrandaki soru", "Pertanyaan di layar", "स्क्रीन पर सवाल", "画面に出す問いかけ", "화면에 띄울 질문"],
    ["People pick from", "La gente elige entre", "As pessoas escolhem entre", "On choisit parmi", "Zur Auswahl", "Si sceglie tra", "Nereden seçilsin", "Orang memilih dari", "लोग यहाँ से चुनें", "選べる曲", "고를 수 있는 노래"],
    ["Any song on Spotify", "Cualquier canción de Spotify", "Qualquer música do Spotify", "Tout Spotify", "Jeder Song auf Spotify", "Qualsiasi brano su Spotify", "Spotify’daki her şarkı", "Semua lagu di Spotify", "Spotify का कोई भी गाना", "Spotifyのすべての曲", "Spotify의 모든 노래"],
    ["Only these songs", "Solo estas canciones", "Só estas músicas", "Seulement ces titres", "Nur diese Songs", "Solo questi brani", "Yalnızca bu şarkılar", "Hanya lagu-lagu ini", "सिर्फ़ ये गाने", "この中の曲だけ", "이 노래들만"],
    ["Songs each person can have in line", "Canciones que cada persona puede tener en la fila", "Músicas que cada pessoa pode ter na fila", "Titres que chacun peut avoir dans la file", "So viele Songs darf jeder in der Schlange haben", "Brani che ognuno può avere in coda", "Bir kişinin sıraya koyabileceği şarkı sayısı", "Jumlah lagu tiap orang di antrean", "कतार में हर व्यक्ति के गाने", "1人が並べられる曲数", "한 사람이 대기시킬 수 있는 곡 수"],
    ["Open the room", "Abrir la sala", "Abrir a sala", "Ouvrir la salle", "Raum öffnen", "Apri la stanza", "Odayı aç", "Buka ruangnya", "रूम खोलें", "ルームを開く", "룸 열기"],
    ["Opening…", "Abriendo…", "Abrindo…", "Ouverture…", "Wird geöffnet…", "Apertura…", "Açılıyor…", "Membuka…", "खुल रहा है…", "開いています…", "여는 중…"],
    ["No account needed, and free. A room is there until nobody has opened it for 60 days.", "Gratis y sin cuenta. La sala sigue ahí hasta que pasen 60 días sin que nadie la abra.", "Grátis e sem conta. A sala continua no ar até passar 60 dias sem ninguém abrir.", "Gratuit et sans compte. La salle disparaît quand personne ne l’a ouverte depuis 60 jours.", "Kostenlos und ohne Konto. Den Raum gibt es, bis ihn 60 Tage lang niemand geöffnet hat.", "Gratis e senza account. La stanza sparisce quando nessuno la apre per 60 giorni.", "Ücretsiz, hesap gerekmez. Oda, 60 gün boyunca kimse açmazsa silinir.", "Gratis dan tanpa akun. Ruang tetap ada sampai 60 hari tidak dibuka siapa pun.", "मुफ़्त, और अकाउंट की ज़रूरत नहीं। 60 दिन तक कोई न खोले, तो रूम हट जाता है।", "無料で、アカウントも不要です。ルームは、60日間だれも開かなければ消えます。", "무료이고 계정도 필요 없습니다. 60일 동안 아무도 열지 않으면 룸이 사라집니다."],
    ["Type your artist name and pick it, or paste a Spotify link to an artist, an album or a playlist.", "Escribe tu nombre de artista y elígelo, o pega un enlace de Spotify a un artista, un álbum o una playlist.", "Digite seu nome de artista e escolha, ou cole um link do Spotify de um artista, álbum ou playlist.", "Tapez votre nom d’artiste et choisissez-le, ou collez un lien Spotify vers un artiste, un album ou une playlist.", "Tippe deinen Künstlernamen und wähle ihn aus, oder füge einen Spotify-Link zu einem Künstler, einem Album oder einer Playlist ein.", "Scrivi il tuo nome d’arte e sceglilo, o incolla un link Spotify a un artista, un album o una playlist.", "Sanatçı adını yazıp seç ya da bir sanatçı, albüm veya çalma listesinin Spotify bağlantısını yapıştır.", "Ketik nama artismu lalu pilih, atau tempel tautan Spotify ke artis, album, atau playlist.", "अपना कलाकार नाम लिखकर चुनें, या किसी कलाकार, एल्बम या प्लेलिस्ट का Spotify लिंक पेस्ट करें।", "アーティスト名を入力して選ぶか、アーティスト、アルバム、プレイリストのSpotifyリンクを貼り付けてください。", "아티스트 이름을 입력해 고르거나, 아티스트, 앨범 또는 플레이리스트의 Spotify 링크를 붙여넣으세요."],
    ["Your rooms", "Tus salas", "Suas salas", "Vos salles", "Deine Räume", "Le tue stanze", "Odaların", "Ruang-ruangmu", "आपके रूम", "あなたのルーム", "내 룸"],
    ["Sending a song to someone else’s room?", "¿Vas a mandar una canción a la sala de otra persona?", "Vai mandar uma música para a sala de outra pessoa?", "Vous envoyez un titre dans la salle de quelqu’un d’autre ?", "Willst du einen Song in einen anderen Raum schicken?", "Vuoi mandare un brano nella stanza di qualcun altro?", "Başkasının odasına şarkı mı göndereceksin?", "Mau kirim lagu ke ruang orang lain?", "किसी और के रूम में गाना भेजना है?", "ほかの人のルームに曲を送りますか？", "다른 사람의 룸에 노래를 보내나요?"],
    ["Like s6zx", "Por ejemplo, s6zx", "Por exemplo, s6zx", "Par exemple s6zx", "Zum Beispiel s6zx", "Per esempio s6zx", "Örneğin s6zx", "Misalnya s6zx", "जैसे s6zx", "例: s6zx", "예: s6zx"],
    ["Join", "Entrar", "Entrar", "Rejoindre", "Beitreten", "Entra", "Katıl", "Gabung", "जुड़ें", "参加する", "참여"],
    ["A room’s code is four to six letters and numbers, under its question on the screen.", "El código de una sala tiene de cuatro a seis letras y números, y está debajo de la pregunta en la pantalla.", "O código de uma sala tem de quatro a seis letras e números e fica embaixo da pergunta na tela.", "Le code d’une salle fait quatre à six lettres et chiffres, sous la question à l’écran.", "Der Code eines Raums hat vier bis sechs Buchstaben und Ziffern und steht unter der Frage auf dem Bildschirm.", "Il codice di una stanza ha da quattro a sei lettere e numeri, sotto la domanda sullo schermo.", "Oda kodu dört ila altı harf ve rakamdan oluşur; ekrandaki sorunun altında yazar.", "Kode ruang terdiri dari empat sampai enam huruf dan angka, di bawah pertanyaan di layar.", "रूम का कोड चार से छह अक्षरों और अंकों का होता है, स्क्रीन पर सवाल के नीचे।", "ルームのコードは4〜6文字の英数字で、画面の問いかけの下にあります。", "룸 코드는 영문자와 숫자 4~6자이고, 화면의 질문 아래에 있습니다."],
    ["Where the sound comes from", "De dónde sale el sonido", "De onde vem o som", "D’où vient le son", "Woher der Ton kommt", "Da dove arriva l’audio", "Ses nereden geliyor", "Dari mana suaranya", "आवाज़ कहाँ से आती है", "音はどこから出るか", "소리는 어디서 나오나요"],
    ["A room can play songs through Spotify on your own device, or run the list and the screen while you play the sound yourself: your recordings, your band, your DJ software. You can switch in the room at any time.", "Una sala puede reproducir las canciones con Spotify en tu dispositivo, o llevar la lista y la pantalla mientras tú pones el sonido: tus grabaciones, tu banda, tu programa de DJ. Puedes cambiarlo en la sala cuando quieras.", "Uma sala pode tocar as músicas pelo Spotify no seu aparelho, ou cuidar da lista e da tela enquanto você cuida do som: suas gravações, sua banda, seu programa de DJ. Dá para trocar na sala a qualquer momento.", "Une salle peut lire les titres avec Spotify sur votre appareil, ou gérer la liste et l’écran pendant que vous vous occupez du son : vos enregistrements, votre groupe, votre logiciel de DJ. Vous pouvez changer à tout moment dans la salle.", "Ein Raum kann die Songs über Spotify auf deinem Gerät abspielen, oder er kümmert sich um Liste und Bildschirm, während der Ton von dir kommt: deine Aufnahmen, deine Band, deine DJ-Software. Im Raum kannst du jederzeit wechseln.", "Una stanza può riprodurre i brani con Spotify sul tuo dispositivo, oppure gestire la lista e lo schermo mentre l’audio lo metti tu: le tue registrazioni, la tua band, il tuo software da DJ. Nella stanza puoi cambiare quando vuoi.", "Bir oda şarkıları kendi cihazında Spotify ile çalabilir ya da sesi sen verirken listeyi ve ekranı yürütür: kayıtların, grubun, DJ yazılımın. Odadayken istediğin an değiştirebilirsin.", "Ruang bisa memutar lagu lewat Spotify di perangkatmu, atau mengurus daftar dan layarnya sementara suaranya darimu: rekamanmu, band-mu, software DJ-mu. Kamu bisa menggantinya kapan saja di dalam ruang.", "रूम आपके डिवाइस पर Spotify से गाने चला सकता है, या सूची और स्क्रीन सँभाल सकता है जबकि आवाज़ आप चलाएँ: आपकी रिकॉर्डिंग, आपका बैंड, आपका DJ सॉफ़्टवेयर। रूम में इसे कभी भी बदला जा सकता है।", "ルームは、あなたの端末のSpotifyで曲を流すことも、音は自分で出して（自分の音源、バンド、DJソフト）リストと画面だけを任せることもできます。ルームの中でいつでも切り替えられます。", "룸은 내 기기의 Spotify로 노래를 틀 수도 있고, 소리는 직접 내면서(내 음원, 밴드, DJ 소프트웨어) 목록과 화면만 맡길 수도 있습니다. 룸에서 언제든 바꿀 수 있습니다."],
    ["For a show or a stream, play it yourself. [Spotify is for personal use], not for a venue or a broadcast, and [Twitch] wants music you have the rights to.", "Para un concierto o un stream, pon tú el sonido. [Spotify es para uso personal], no para un local ni una emisión, y [Twitch] pide música de la que tengas los derechos.", "Para um show ou uma live, o som é com você. [O Spotify é para uso pessoal], não para um local ou uma transmissão, e a [Twitch] exige música da qual você tenha os direitos.", "Pour un concert ou un stream, occupez-vous du son. [Spotify est réservé à un usage personnel], pas à une salle ni à une diffusion, et [Twitch] demande de la musique dont vous avez les droits.", "Bei einem Auftritt oder Stream spiel den Ton selbst. [Spotify ist für den persönlichen Gebrauch], nicht für Veranstaltungsorte oder Übertragungen, und [Twitch] verlangt Musik, an der du die Rechte hast.", "Per un concerto o una diretta, l’audio mettilo tu. [Spotify è per uso personale], non per un locale o una trasmissione, e [Twitch] vuole musica di cui hai i diritti.", "Konserde ya da yayında sesi sen ver. [Spotify kişisel kullanım içindir], mekân ya da yayın için değil; [Twitch] de haklarına sahip olduğun müziği ister.", "Untuk konser atau streaming, putar suaranya sendiri. [Spotify hanya untuk penggunaan pribadi], bukan untuk tempat umum atau siaran, dan [Twitch] mengharuskan musik yang haknya kamu miliki.", "शो या स्ट्रीम के लिए आवाज़ ख़ुद चलाएँ। [Spotify निजी इस्तेमाल के लिए है], किसी वेन्यू या प्रसारण के लिए नहीं, और [Twitch] वही संगीत चाहता है जिसके अधिकार आपके पास हों।", "ライブや配信では、音は自分で出してください。[Spotifyは個人で楽しむためのもの]で、会場や配信では使えません。[Twitch]でも、権利を持っている音楽が必要です。", "공연이나 방송에서는 소리를 직접 내세요. [Spotify는 개인용]이라 공연장이나 방송에는 쓸 수 없고, [Twitch]도 권리를 가진 음악만 허용합니다."],
    ["Your artist name, or a Spotify link", "Tu nombre de artista o un enlace de Spotify", "Seu nome de artista ou um link do Spotify", "Votre nom d’artiste, ou un lien Spotify", "Dein Künstlername oder ein Spotify-Link", "Il tuo nome d’arte o un link Spotify", "Sanatçı adın ya da bir Spotify bağlantısı", "Nama artismu atau tautan Spotify", "आपका कलाकार नाम या Spotify लिंक", "アーティスト名、またはSpotifyのリンク", "아티스트 이름 또는 Spotify 링크"],
    ["Artists found", "Artistas encontrados", "Artistas encontrados", "Artistes trouvés", "Gefundene Künstler", "Artisti trovati", "Bulunan sanatçılar", "Artis yang ditemukan", "मिले हुए कलाकार", "見つかったアーティスト", "찾은 아티스트"],
    ["Reading it from Spotify…", "Leyendo de Spotify…", "Lendo do Spotify…", "Lecture depuis Spotify…", "Wird von Spotify gelesen…", "Lettura da Spotify…", "Spotify’dan okunuyor…", "Membaca dari Spotify…", "Spotify से पढ़ रहे हैं…", "Spotifyから読み込んでいます…", "Spotify에서 읽는 중…"],
    ["Their {0} most played songs on Spotify. For others, paste a link to an album or a playlist.", "Sus {0} canciones más escuchadas en Spotify. Para otras, pega el enlace de un álbum o una playlist.", "As {0} músicas mais tocadas no Spotify. Para outras, cole o link de um álbum ou playlist.", "Ses {0} titres les plus écoutés sur Spotify. Pour d’autres, collez le lien d’un album ou d’une playlist.", "Die {0} meistgehörten Songs auf Spotify. Für andere füge den Link zu einem Album oder einer Playlist ein.", "I {0} brani più ascoltati su Spotify. Per altri, incolla il link di un album o di una playlist.", "Spotify’da en çok dinlenen {0} şarkısı. Başkaları için bir albüm ya da çalma listesi bağlantısı yapıştır.", "{0} lagunya yang paling sering diputar di Spotify. Untuk lagu lain, tempel tautan album atau playlist.", "Spotify पर उनके सबसे ज़्यादा सुने गए {0} गाने। दूसरे गानों के लिए किसी एल्बम या प्लेलिस्ट का लिंक पेस्ट करें।", "Spotifyでよく聴かれている{0}曲です。ほかの曲にするなら、アルバムかプレイリストのリンクを貼り付けてください。", "Spotify에서 가장 많이 들은 {0}곡입니다. 다른 곡을 원하면 앨범이나 플레이리스트 링크를 붙여넣으세요."],
    ["1 song from {0}.", "1 canción de {0}.", "1 música de {0}.", "1 titre de {0}.", "1 Song aus {0}.", "1 brano da {0}.", "{0} içinden 1 şarkı.", "1 lagu dari {0}.", "{0} का 1 गाना।", "「{0}」の1曲。", "{0}의 1곡."],
    ["{0} songs from {1}.", "{0} canciones de {1}.", "{0} músicas de {1}.", "{0} titres de {1}.", "{0} Songs aus {1}.", "{0} brani da {1}.", "{1} içinden {0} şarkı.", "{0} lagu dari {1}.", "{1} के {0} गाने।", "「{1}」の{0}曲。", "{1}의 {0}곡."],
    ["Spotify shows the first 100.", "Spotify muestra las primeras 100.", "O Spotify mostra as primeiras 100.", "Spotify montre les 100 premiers.", "Spotify zeigt die ersten 100.", "Spotify mostra i primi 100.", "Spotify ilk 100’ünü gösteriyor.", "Spotify menampilkan 100 yang pertama.", "Spotify पहले 100 दिखाता है।", "Spotifyが見せるのは最初の100曲です。", "Spotify는 처음 100곡을 보여줍니다."],
    ["That isn’t a link to an artist, an album or a playlist.", "Ese enlace no es de un artista, un álbum ni una playlist.", "Esse link não é de um artista, álbum ou playlist.", "Ce lien ne mène ni à un artiste, ni à un album, ni à une playlist.", "Das ist kein Link zu einem Künstler, einem Album oder einer Playlist.", "Questo link non porta a un artista, un album o una playlist.", "Bu, bir sanatçı, albüm ya da çalma listesi bağlantısı değil.", "Itu bukan tautan ke artis, album, atau playlist.", "यह किसी कलाकार, एल्बम या प्लेलिस्ट का लिंक नहीं है।", "アーティスト、アルバム、プレイリストのリンクではありません。", "아티스트, 앨범 또는 플레이리스트 링크가 아닙니다."],
    ["No artist found by that name. Paste a Spotify link instead.", "No se encontró ningún artista con ese nombre. Pega un enlace de Spotify.", "Nenhum artista encontrado com esse nome. Cole um link do Spotify.", "Aucun artiste trouvé avec ce nom. Collez plutôt un lien Spotify.", "Kein Künstler mit diesem Namen gefunden. Füge stattdessen einen Spotify-Link ein.", "Nessun artista trovato con quel nome. Incolla invece un link Spotify.", "Bu adla sanatçı bulunamadı. Bunun yerine bir Spotify bağlantısı yapıştır.", "Tidak ada artis dengan nama itu. Tempel saja tautan Spotify.", "इस नाम का कोई कलाकार नहीं मिला। इसके बजाय Spotify लिंक पेस्ट करें।", "その名前のアーティストは見つかりません。Spotifyのリンクを貼り付けてください。", "그 이름의 아티스트를 찾지 못했습니다. Spotify 링크를 붙여넣으세요."],
    ["Search isn’t answering right now. Paste a Spotify link instead.", "La búsqueda no responde ahora mismo. Pega un enlace de Spotify.", "A busca não está respondendo agora. Cole um link do Spotify.", "La recherche ne répond pas pour le moment. Collez plutôt un lien Spotify.", "Die Suche antwortet gerade nicht. Füge stattdessen einen Spotify-Link ein.", "La ricerca non risponde in questo momento. Incolla invece un link Spotify.", "Arama şu anda yanıt vermiyor. Bunun yerine bir Spotify bağlantısı yapıştır.", "Pencarian sedang tidak merespons. Tempel saja tautan Spotify.", "खोज अभी जवाब नहीं दे रही। इसके बजाय Spotify लिंक पेस्ट करें।", "現在、検索が応答していません。Spotifyのリンクを貼り付けてください。", "지금 검색이 응답하지 않습니다. Spotify 링크를 붙여넣으세요."],
    ["Rooms play songs, not podcasts. Pick a song.", "En las salas suenan canciones, no pódcasts. Elige una canción.", "As salas tocam músicas, não podcasts. Escolha uma música.", "Les salles jouent des titres, pas des podcasts. Choisissez un titre.", "Räume spielen Songs, keine Podcasts. Such dir einen Song aus.", "Le stanze suonano brani, non podcast. Scegli un brano.", "Odalarda podcast değil şarkı çalar. Bir şarkı seç.", "Ruang memutar lagu, bukan podcast. Pilih lagu.", "रूम में गाने चलते हैं, पॉडकास्ट नहीं। कोई गाना चुनें।", "ルームで流せるのは曲だけで、ポッドキャストは流せません。曲を選んでください。", "룸에서는 팟캐스트가 아닌 곡만 재생돼요. 곡을 골라 주세요."],
    // at a party (Party Mode)
    ["Skip this one", "Saltar esta", "Pular esta", "Passer celui-ci", "Den hier überspringen", "Salta questo", "Bunu geç", "Lewati yang ini", "इसे छोड़ें", "この曲をスキップ", "이 곡 건너뛰기"],
    ["You asked to skip it", "Pediste saltarla", "Você pediu para pular", "Vous avez demandé à le passer", "Du willst ihn überspringen", "Hai chiesto di saltarlo", "Geçilmesini istedin", "Kamu minta dilewati", "आपने इसे छोड़ने को कहा", "スキップを希望しました", "건너뛰기를 요청했어요"],
    ["{0} of {1} want to skip it.", "{0} de {1} quieren saltarla.", "{0} de {1} querem pular.", "{0} sur {1} veulent le passer.", "{0} von {1} wollen ihn überspringen.", "{0} su {1} vogliono saltarlo.", "{1} kişiden {0} kişi geçmek istiyor.", "{0} dari {1} mau melewatinya.", "{1} में से {0} इसे छोड़ना चाहते हैं।", "{1}人中{0}人がスキップしたがっています。", "{1}명 중 {0}명이 건너뛰고 싶어 해요."],
    ["The host is keeping this one on.", "El anfitrión deja esta puesta.", "O anfitrião vai deixar esta tocando.", "L’hôte garde celui-ci.", "Der Gastgeber lässt den hier laufen.", "L’host tiene questo.", "Ev sahibi bunu çalmaya devam ediyor.", "Tuan rumah tetap memutar yang ini.", "होस्ट इसे चलने दे रहे हैं।", "ホストはこの曲を流し続けます。", "호스트가 이 곡은 계속 틀어요."],
    ["The party starts in {0}", "La fiesta empieza en {0}", "A festa começa em {0}", "La soirée commence dans {0}", "Die Party beginnt in {0}", "La festa inizia tra {0}", "Parti {0} sonra başlıyor", "Pesta dimulai dalam {0}", "पार्टी {0} में शुरू होगी", "パーティー開始まで{0}", "파티 시작까지 {0}"],
  ];
  if (lang !== 'en') for (const row of LIVE_WORDS) said.set(row[0], row[1 + LANG_CODES.indexOf(lang)]);
  let english = lang === 'en';
  const tt = (text, ...put) => (english ? text.replace(/\{(\d)\}/g, (m, i) => (put[i] == null ? '' : put[i])) : tr(text, ...put));
  const inEnglish = () => { english = true; root.lang = 'en'; };

  // ---- Kept in this browser --------------------------------------------------------------------------
  // spotiky-rooms: the rooms hosted here, { code: { key, title, at, sound, auto, whole } }. The key is
  // what makes someone the host. spotiky-live-me: a random text for each room, { code: { me, sent } },
  // so a person counts once for a song and can change what they sent.
  const ROOMS_KEY = 'spotiky-rooms', ME_KEY = 'spotiky-live-me', NAME_KEY = 'spotiky-live-name';
  function kept(key) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === 'object' ? v : {}; } catch (err) { return {}; }
  }
  function keepFor(key, room, change) {
    const all = kept(key);
    if (change) all[room] = { ...(all[room] || {}), ...change };
    else delete all[room];
    const names = Object.keys(all);
    if (names.length > 60) for (const n of names.sort((a, b) => (all[a].at || 0) - (all[b].at || 0)).slice(0, names.length - 60)) delete all[n];
    try { localStorage.setItem(key, JSON.stringify(all)); } catch (err) { /* it lasts as long as the page, then */ }
    return all[room];
  }
  function randomText() {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
  }

  // ---- Small pieces ----------------------------------------------------------------------------------
  // Runs fn a moment after the first of many calls, once for all of them
  function calmly(fn, ms = 150) {
    let timer = null;
    return () => { if (!timer) timer = setTimeout(() => { timer = null; fn(); }, ms); };
  }
  const roomLink = (code, rest = '') => `${SITE_BASE}/live/${code}${rest}`;
  const shown = link => link.replace(/^https?:\/\//, '');
  function button(text, cls, onClick, title) {
    const b = h('button', cls || '', text);
    b.type = 'button';
    if (title) { b.title = title; b.setAttribute('aria-label', title); }
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function anchor(text, href, cls) {
    const a = h('a', cls || '', text);
    a.href = href;
    return a;
  }
  function set(node, attrs) {
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  }
  function cover(song, cls = 'lv-cover') {
    const none = h('span', cls + ' none');
    if (!song.image) return none;
    const img = Object.assign(document.createElement('img'), { alt: '', className: cls, loading: 'lazy' });
    img.addEventListener('error', () => img.replaceWith(none));
    img.src = song.image;
    return img;
  }
  const span = (start, end) => `${formatTime(start)}–${formatTime(end)}`;
  // A button that copies something and says so
  function copier(text, cls, what) {
    const b = button(text, cls, async () => {
      const value = what(), ok = await (navigator.clipboard ? navigator.clipboard.writeText(value).then(() => true, () => false) : false);
      if (!ok) return prompt('Copy this:', value);
      b.textContent = tt('Copied');
      setTimeout(() => { b.textContent = text; }, 1600);
    });
    return b;
  }
  // A choice of a few, as buttons side by side: { value: label }
  function choice(label, options, value, onPick) {
    const box = set(h('div', 'lv-choice'), { role: 'radiogroup', 'aria-label': label });
    const put = v => { for (const b of box.children) { b.setAttribute('aria-checked', String(b.value === String(v))); b.tabIndex = b.value === String(v) ? 0 : -1; } };
    for (const [v, text] of options) {
      const b = set(button(text, '', () => { put(v); onPick(v); }), { role: 'radio' });
      b.value = String(v);
      box.append(b);
    }
    box.addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], i = [...box.children].indexOf(document.activeElement);
      if (!step || i < 0) return;
      e.preventDefault();
      const b = box.children[(i + step + box.children.length) % box.children.length];
      b.focus();
      b.click();
    });
    put(value);
    box.put = put;
    return box;
  }
  function names(list, fans) {   // "Ana, Ben and 10 more", in the visitor's language
    const more = Math.max(0, fans - list.length), parts = [...list, ...(list.length && more ? [tt('{0} more', more)] : [])];
    if (!list.length) return '';
    try { return new Intl.ListFormat(english ? 'en' : lang, { type: 'conjunction' }).format(parts).replace(/, and /, ' and '); } catch (err) { return parts.join(', '); }
  }
  const people = n => (n === 1 ? tt('1 person') : tt('{0} people', n));
  function askedBy(song) {
    if (!song.fans) return '';
    return tt('Asked for by {0}', (song.names || []).length ? names(song.names, song.fans) : people(song.fans));
  }
  // Keeps a phone or laptop from going to sleep while it runs a room or shows its screen
  function stayAwake() {
    if (!navigator.wakeLock) return;
    const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(() => {}); };
    document.addEventListener('visibilitychange', ask);
    ask();
  }

  // ---- Posters ---------------------------------------------------------------------------------------
  // A room and each song in it have a color of their own, like a printed sleeve: [ground, ink, ink on
  // black]. The room's is on the phones of the people sending songs and on the screen before the first
  // one plays, so the two look like the same thing.
  const POSTERS = [
    ['#1b3fa8', '#ffd9e8', '#ffd9e8'], ['#f2b632', '#23160a', '#f2b632'], ['#0e5c46', '#f7e3b1', '#f7e3b1'], ['#b52a1a', '#ffe9cf', '#ffe9cf'],
    ['#5a2a83', '#ffc94d', '#ffc94d'], ['#f4a3bd', '#4b0f2b', '#f4a3bd'], ['#0b5f73', '#c9f5e4', '#c9f5e4'], ['#2a2a72', '#ff9b71', '#ff9b71'],
    ['#9fd3c7', '#15323a', '#9fd3c7'], ['#ff8a3c', '#2b1055', '#ff8a3c'], ['#6e1626', '#f6c9b0', '#f6c9b0'], ['#d6e264', '#1c3324', '#d6e264'],
  ];
  const colorOf = text => [...text].reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)) >>> 0, 7) % POSTERS.length;
  function paint(node, which, dark = false) {   // a text to pick a color for, or the number of one
    const i = typeof which === 'number' ? which : colorOf(which), p = POSTERS[i];
    node.style.setProperty('--ground', dark ? '#000' : p[0]);
    node.style.setProperty('--ink', dark ? p[2] : p[1]);
    return i;
  }
  // Archivo, for its widths: one typeface from 62% to 125% as wide as normal
  const typeReady = (() => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&display=swap';
    const loaded = new Promise(done => { l.onload = done; l.onerror = done; });
    document.head.append(l);
    return Promise.race([loaded.then(() => (document.fonts ? document.fonts.load('800 80px Archivo', 'Song') : null)).catch(() => {}), wait(2500)]);
  })();
  // Where a line may break: at spaces, and in Japanese, Chinese, Thai and other writing without them
  // between words, with Japanese particles and endings kept with the word before → [{ t, gap }], gap
  // when a space comes before it
  const NO_SPACES = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;
  function wordsOf(text) {
    return text.split(/\s+/).flatMap(word => {
      if (!NO_SPACES.test(word) || [...word].length < 5) return [{ t: word, gap: true }];
      let parts;
      try { parts = [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(word)].map(x => x.segment); } catch (err) { parts = [...word]; }
      const out = [];
      for (const part of parts) {
        if (out.length && /^[\u3040-\u309f\u30fc\p{P}]+$/u.test(part)) out[out.length - 1] += part; else out.push(part);
      }
      return out.map((t, i) => ({ t, gap: !i }));
    });
  }
  // Sets a title the way a gig poster does: broken into lines that each fill the width, by making the
  // letters narrower or wider, as large as the space (wide × tall) allows. A typeface without widths
  // (other scripts fall back to one) gets the same line breaks at one size.
  const LINE = 0.94, TAIL = 0.12;   // line height, and room under the last line for the tails of g, p and y
  // letters of other scripts stand taller, or have marks above and below them
  const lineFor = text => (/[\u0590-\u109f\u1780-\u17ff]/.test(text) ? 1.24 : /[\u1100-\u11ff\u3040-\u9fff\uac00-\ud7af\uf900-\ufaff]/.test(text) ? 1.04 : LINE);
  function poster(node, text, tall, most = 5) {
    const wide = node.clientWidth - 1;
    text = String(text).trim() || ' ';
    node.poster = [text, tall, most];
    if (wide < 40 || tall < 20) { node.textContent = text; return; }
    const ruler = set(h('span', 'lv-ruler'), { 'aria-hidden': 'true' });
    node.replaceChildren(ruler);
    const seen = new Map();
    const size = (t, k) => {   // how wide a piece is at 100px, k% wide
      const key = k + t;
      if (!seen.has(key)) { ruler.style.fontStretch = k + '%'; ruler.textContent = t; seen.set(key, ruler.getBoundingClientRect().width || 1); }
      return seen.get(key);
    };
    const bits = wordsOf(text), high = lineFor(text);
    const piece = (i, j) => bits.slice(i, j).map((b, k) => (k && b.gap ? ' ' : '') + b.t).join('');
    const space = size('n n', 100) - size('nn', 100), sums = [0];
    for (const b of bits) sums.push(sums[sums.length - 1] + size(b.t, 100) + (b.gap ? space : 0));
    let best = null;
    // for each number of lines, the breaks that keep the widest line narrowest
    let row = Array.from({ length: bits.length + 1 }, (_, j) => (j ? { w: sums[j], cuts: [0, j] } : null));
    for (let n = 1; n <= Math.min(most, bits.length); n++) {
      if (n > 1) {
        const next = Array(bits.length + 1).fill(null);
        for (let j = n; j <= bits.length; j++) {
          for (let i = n - 1; i < j; i++) {
            if (!row[i]) continue;
            const w = Math.max(row[i].w, sums[j] - sums[i]);
            if (!next[j] || w < next[j].w) next[j] = { w, cuts: [...row[i].cuts, j] };
          }
        }
        row = next;
      }
      const cuts = row[bits.length].cuts, lines = cuts.slice(1).map((c, i) => piece(cuts[i], c));
      const px = Math.min(tall / (n * high + TAIL), ...lines.map(l => wide / size(l, 62) * 100));
      const inked = lines.reduce((sum, l) => sum + Math.min(wide, size(l, 125) * px / 100) * px, 0);
      if (!best || inked > best.inked * 1.02) best = { inked, px, lines, spaced: cuts.slice(0, -1).map(c => bits[c].gap) };
    }
    const px = Math.floor(best.px * 10) / 10;
    const rows = best.lines.map((l, i) => {
      // the widest letters with which this line still fits: halving what's left finds it to a pixel or so
      const fits = k => size(l, k) * px / 100 <= wide;
      let lo = 62, hi = 125;
      if (fits(hi)) lo = hi;
      while (hi - lo > 0.05) { const k = Math.round((lo + hi) * 50) / 100; if (fits(k)) lo = k; else hi = k; if (k !== lo && k !== hi) break; }
      const s = h('span', 'lv-row', l);
      s.style.fontStretch = lo + '%';
      return i && best.spaced[i] ? [document.createTextNode(' '), s] : [s];
    });
    node.style.fontSize = px + 'px';
    node.style.lineHeight = high;
    node.dir = 'auto';   // Arabic and Hebrew titles start at the right
    // with no tails on the last line, what follows can come closer
    node.style.marginBottom = /^[\x20-\x7e\u00a0-\u024f\u2018-\u201d]+$/.test(best.lines[best.lines.length - 1]) && !/[gjpqyQç,;()[\]{}|@]/.test(best.lines[best.lines.length - 1]) ? '-0.14em' : '';
    node.replaceChildren(...rows.flat());
  }
  // Song titles without what a poster leaves off: "(feat. …)", " - 2011 Remaster"
  const posterTitle = t => String(t).replace(/\s*[([](?:feat|ft|with)\.?\s[^)\]]*[)\]]/ig, '').replace(/\s+-\s+(?:.*\b(?:remaster(?:ed)?|version|mono|stereo|single|from)\b.*)$/i, '').trim() || String(t);

  // ---- QR codes --------------------------------------------------------------------------------------
  // A link as a square of true and false, versions 1 to 6. A room's link in capitals fits the smallest
  // that holds it (25 squares a side) with a quarter of it to spare, so it scans from across a room.
  // [data words, error correction words, blocks] by version, for levels M and Q
  const QR_M = [[16, 10, 1], [28, 16, 1], [44, 26, 1], [32, 18, 2], [43, 24, 2], [27, 16, 4]];
  const QR_Q = [[13, 13, 1], [22, 22, 1], [17, 18, 2], [24, 26, 2], null, [19, 24, 4]];
  const QR_LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  function qrCode(text) {
    const bits = [], put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
    if ([...text].every(c => QR_LETTERS.includes(c))) {
      put(2, 4); put(text.length, 9);
      for (let i = 0; i < text.length; i += 2) {
        const a = QR_LETTERS.indexOf(text[i]);
        if (i + 1 < text.length) put(a * 45 + QR_LETTERS.indexOf(text[i + 1]), 11); else put(a, 6);
      }
    } else {
      const bytes = new TextEncoder().encode(text);
      put(4, 4); put(bytes.length, 8);
      for (const b of bytes) put(b, 8);
    }
    const fits = s => !!s && bits.length <= s[0] * s[2] * 8;
    const v = QR_M.findIndex(fits);
    if (v < 0) return null;
    const strong = fits(QR_Q[v]), [data, extra, blocks] = strong ? QR_Q[v] : QR_M[v];
    put(0, Math.min(4, data * blocks * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const words = [];
    for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let pad = 0xec; words.length < data * blocks; pad ^= 0xec ^ 0x11) words.push(pad);
    // error correction words (Reed-Solomon over 256 values)
    const exp = [], log = [];
    for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
    const times = (a, b) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);
    let gen = [1];
    for (let i = 0; i < extra; i++) gen = [...gen, 0].map((g, k) => g ^ (k ? times(gen[k - 1], exp[i]) : 0));
    const parts = Array.from({ length: blocks }, (_, b) => words.slice(b * data, (b + 1) * data));
    const more = parts.map(part => {
      const left = [...part, ...Array(extra).fill(0)];
      for (let i = 0; i < data; i++) { const f = left[i]; if (f) gen.forEach((g, k) => { left[i + k] ^= times(g, f); }); }
      return left.slice(data);
    });
    const stream = [];
    for (let i = 0; i < data; i++) for (const p of parts) stream.push(p[i]);
    for (let i = 0; i < extra; i++) for (const p of more) stream.push(p[i]);
    // the square: the three corners, the small one, the dotted lines, then the words in a zigzag
    const n = 21 + v * 4, cell = Array.from({ length: n }, () => Array(n).fill(null)), fixed = cell.map(r => r.map(() => false));
    const mark = (y, x, on) => { if (y >= 0 && x >= 0 && y < n && x < n) { cell[y][x] = on; fixed[y][x] = true; } };
    for (const [cy, cx] of [[3, 3], [3, n - 4], [n - 4, 3]]) {
      for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(y), Math.abs(x)); mark(cy + y, cx + x, d !== 2 && d !== 4); }
    }
    if (v) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) mark(n - 7 + y, n - 7 + x, Math.max(Math.abs(y), Math.abs(x)) !== 1);
    for (let i = 8; i < n - 8; i++) { mark(6, i, i % 2 === 0); mark(i, 6, i % 2 === 0); }
    const spots = [];   // where the 15 bits that say the level and the mask go, twice
    for (let i = 0; i < 15; i++) {
      const a = i < 6 ? [8, i] : i < 8 ? [8, i + 1] : i === 8 ? [7, 8] : [14 - i, 8], b = i < 7 ? [n - 1 - i, 8] : [8, n - 15 + i];
      spots.push([a, b]);
      mark(...a, false); mark(...b, false);
    }
    mark(n - 8, 8, true);
    let k = 0;
    for (let x = n - 1, up = true; x > 0; x -= 2, up = !up) {
      if (x === 6) x--;
      for (let i = 0; i < n; i++) {
        const y = up ? n - 1 - i : i;
        for (const c of [x, x - 1]) if (!fixed[y][c]) { cell[y][c] = k < stream.length * 8 && !!((stream[k >> 3] >> (7 - (k & 7))) & 1); k++; }
      }
    }
    const masks = [(y, x) => (y + x) % 2, y => y % 2, (y, x) => x % 3, (y, x) => (y + x) % 3, (y, x) => ((y >> 1) + Math.floor(x / 3)) % 2,
      (y, x) => (y * x) % 2 + (y * x) % 3, (y, x) => ((y * x) % 2 + (y * x) % 3) % 2, (y, x) => ((y + x) % 2 + (y * x) % 3) % 2];
    let best = null;
    masks.forEach((mask, m) => {
      const out = cell.map((r, y) => r.map((on, x) => (fixed[y][x] ? on : on !== (mask(y, x) === 0))));
      let info = ((strong ? 3 : 0) << 3) | m, rest = info << 10;
      for (let i = 14; i >= 10; i--) if ((rest >> i) & 1) rest ^= 0x537 << (i - 10);
      info = ((info << 10) | rest) ^ 0x5412;
      spots.forEach((pair, i) => { for (const [y, x] of pair) out[y][x] = !!((info >> (14 - i)) & 1); });
      // the mask with the fewest runs, blocks and look-alike corners reads best
      let cost = 0, dark = 0;
      for (const grid of [out, out[0].map((_, x) => out.map(r => r[x]))]) {
        for (const r of grid) {
          let run = 1;
          for (let x = 1; x <= n; x++) { if (x < n && r[x] === r[x - 1]) run++; else { if (run >= 5) cost += run - 2; run = 1; } }
          const s = r.map(Number).join('');
          for (const look of ['10111010000', '00001011101']) for (let i = s.indexOf(look); i >= 0; i = s.indexOf(look, i + 1)) cost += 40;
        }
      }
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        if (out[y][x]) dark++;
        if (y && x && out[y][x] === out[y - 1][x] && out[y][x] === out[y][x - 1] && out[y][x] === out[y - 1][x - 1]) cost += 3;
      }
      cost += Math.floor(Math.abs(dark / (n * n) - 0.5) * 20) * 10;
      if (!best || cost < best.cost) best = { cost, out };
    });
    return best.out;
  }
  function qrPicture(link, label) {
    const grid = qrCode(link), box = h('div', 'lv-qr');
    if (!grid) return box;
    const n = grid.length + 8, NS = 'http://www.w3.org/2000/svg';
    const svg = set(document.createElementNS(NS, 'svg'), { viewBox: `0 0 ${n} ${n}`, role: 'img', 'aria-label': label, 'shape-rendering': 'crispEdges' });
    let d = '';
    grid.forEach((r, y) => { for (let x = 0; x < r.length; x++) { if (!r[x]) continue; let w = 1; while (r[x + w]) w++; d += `M${x + 4} ${y + 4}h${w}v1h-${w}z`; x += w; } });
    svg.append(set(document.createElementNS(NS, 'path'), { d, fill: '#000' }));
    box.append(svg);
    return box;
  }
  // In capitals a room's link takes fewer squares; the address works either way
  const roomQr = code => qrPicture(roomLink(code).toUpperCase(), tt('Scan to send a song: {0}', shown(roomLink(code))));

  // ---- Spotify's player ------------------------------------------------------------------------------
  const spotifyApi = new Promise(done => {
    if (window.spotifyIframeApi) done(window.spotifyIframeApi);
    else document.addEventListener('spotify-api', () => done(window.spotifyIframeApi), { once: true });
  });
  // One player. ready() loads a song at its start, so that play() starts it about a second sooner;
  // onChange runs with every report from it, and onEnd when the part is over.
  //   Where nobody is logged into Spotify it plays a preview, up to 30 seconds it picked itself. Asked
  // to start one later than that, it sits at the preview's end without a sound, so from the first
  // preview on, songs here are loaded from 0 and play for as long as the part.
  const LOAD_MS = 900;   // what Spotify's player needs between loading a song and playing it
  let previews = false;
  function player(place, { onChange = () => {}, onEnd = () => {} } = {}) {
    const p = { clip: null, pos: 0, dur: 0, playing: false, heard: 0, preview: false };
    let loaded = null, c = null;
    const made = spotifyApi.then(API => new Promise(done => API.createController(place, { width: '100%', height: 80, theme: 'dark' }, got => {
      c = got;
      c.addListener('playback_update', e => heard(e.data || {}));
      done(c);
    })));
    p.ready = async (id, start) => {
      await made;
      const from = previews ? 0 : start;
      if (loaded && !loaded.used && loaded.id === id && loaded.from === from) return;
      loaded = { id, from, at: performance.now(), used: false };
      p.cued = id;
      c.loadEntity(`spotify:track:${id}`, false, from);
    };
    // length is the song's own, in seconds, when it's known: it tells a preview from a short song
    p.play = async (id, start, end, length) => {
      p.cued = id;
      const clip = p.clip = { id, uri: `spotify:track:${id}`, start, end, length: length || 0, armed: false, started: false, done: false, prev: null, timer: null };
      p.preview = false;
      return begin(clip);
    };
    async function begin(clip) {
      clip.armed = clip.started = false;
      clip.prev = null;
      await p.ready(clip.id, clip.start);
      const load = loaded;
      await wait(Math.max(0, LOAD_MS - (performance.now() - load.at)));
      if (p.clip !== clip || loaded !== load) return;   // something newer was started meanwhile
      load.used = true;
      c.play();
      clip.armed = true;
      onChange(p);
    }
    p.pause = () => { if (loaded && loaded.used) c.pause(); };
    p.resume = () => { if (loaded && loaded.used) { if (c.resume) c.resume(); else c.togglePlay(); } };
    p.stop = () => { if (p.clip) { clearTimeout(p.clip.timer); p.clip = null; } p.pause(); };
    p.letPlay = () => { if (p.clip) { clearTimeout(p.clip.timer); p.clip.end = null; } };
    function over(clip) {
      if (p.clip !== clip || clip.done) return;
      clip.done = true;
      clearTimeout(clip.timer);
      c.pause();
      onEnd(clip);
    }
    function heard(d) {
      const now = performance.now(), pos = d.position || 0, dur = d.duration || 0, playing = !d.isPaused;
      const clip = p.clip;
      if (clip && d.playingURI && d.playingURI !== clip.uri) return;   // a late word about the song before
      Object.assign(p, { pos, dur, playing, heard: now });
      if (!clip || !clip.armed || clip.done || !dur) return onChange(p);   // its first word of a song comes without a length
      if (playing && !clip.started) {
        clip.started = true;
        p.preview = clip.preview = dur <= 30500 && (looksLikePreview(dur, clip.start) || clip.length > dur / 1000 + 5);
        if (clip.preview) {
          sawWall();
          previews = true;
          if (loaded.from) { begin(clip); return onChange(p); }   // it's at the preview's end: once more, from 0
        } else {
          previews = false;
          sawPlay(clip.id);
        }
      }
      clearTimeout(clip.timer);
      const end = clip.end == null ? dur : Math.min(dur, clip.preview ? (clip.end - clip.start) * 1000 : clip.end * 1000);
      const prev = clip.prev;
      clip.prev = { pos, at: now, playing };
      if (playing && !d.isBuffering) {
        const verdict = classifyProgress(prev, pos, now, end);
        if (verdict === 'end') over(clip);
        else if (verdict === 'seekedPast') clip.end = null;   // moved past the end by hand: it plays on
        else clip.timer = setTimeout(() => over(clip), Math.max(0, end - pos));
      } else if (!playing && prev && prev.playing && prev.pos + (now - prev.at) >= end - 1200) over(clip);   // the song ran out by itself
      onChange(p);
    }
    return p;
  }

  // ---- Finding songs ---------------------------------------------------------------------------------
  // What was typed, as songs: a link, an ID or a code is one song (with its times, when it has them),
  // and anything else is a name to search for
  async function songsFor(text) {
    const s = String(text).trim().replace(/\s+/g, ' ');
    if (!nameLike(s)) {
      const item = parseItem(s);
      if (item && item.list) return { error: tt('One song at a time here: paste a song’s link, or type its name.') };
      if (item && !item.error) {
        const id = item.id || ((await lookupCode(item.code).catch(() => null)) || {}).id;
        const m = id ? await trackMeta(id) : null;
        if (id && isEpisode(id)) return { error: tt('Rooms play songs, not podcasts. Pick a song.') };
        if (m) return { songs: [{ id, title: m.name, artist: m.artist, image: m.image, duration: m.duration, ...(item.start || item.end ? { start: item.start, end: item.end || item.start + PART_LEN, timed: true } : {}) }] };
      }
      if (!maybeName(s)) return { error: tt('No song found by that name. Add the artist, or paste the song’s Spotify link.') };
    }
    const key = s.toLowerCase();
    if (findCache.has(key)) return { songs: findCache.get(key) };
    let { ok, data } = await getWorker('/search?q=' + encodeURIComponent(s) + roomQuery);
    if (!ok && data.ask === 'apple') ({ ok, data } = await searchByBrowser(s, data));
    if (!ok || !Array.isArray(data.songs)) return { error: tt('Search isn’t answering right now. Paste the song’s Spotify link instead.') };
    const songs = data.songs.filter(x => x && ID22.test(x.id || '') && x.title);
    findCache.set(key, songs);
    return { songs };
  }
  // Where a song is best, or a guess when that takes longer than waitMs. clip: seconds of each song, in a
  // room that plays the same length of every one (a party), from where its best part starts
  async function bestPart(song, waitMs = 0, clip = 0) {
    if (song.start != null && song.end != null) return { start: song.start, end: clip ? Math.min(song.end, song.start + clip) : song.end };
    const found = hookFor(song.id).then(k => (k && !k.tooMany ? { start: k.start, end: clip ? k.start + clip : Math.min(k.end, k.start + PART_MAX) } : null)).catch(() => null);
    const k = await (waitMs ? Promise.race([found, wait(waitMs)]) : found);
    if (k) return k;
    const start = song.duration > 40 ? Math.round(song.duration * 0.3) : 0;   // where a first chorus usually is
    return { start, end: start + (clip || PART_LEN) };
  }
  // How long until a time: 4:32, or 1:04:32
  const untilText = ms => { const t = Math.max(0, Math.ceil(ms / 1000)); return t >= 3600 ? `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` : formatTime(t); };
  const plain = t => String(t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function among(songs, text) {   // songs whose title and artist have every word typed
    const words = plain(text).split(' ').filter(Boolean);
    return words.length ? songs.filter(x => { const t = ` ${plain(x.title)} ${plain(x.artist)}`; return words.every(w => t.includes(' ' + w)); }) : [];
  }

  // A box to type a song in, with what's found under it. The arrow keys move, Enter picks the marked
  // one (or the first, once the answer is in) and Shift+Enter picks it the second way, when there is
  // one: onPick(song, 'first' | 'second'). near() gives songs already in the room, found as you type.
  let boxes = 0;
  function songBox({ label, placeholder, near = () => [], second = '', onPick, onLook = () => {} }) {
    const box = h('div', 'lv-find'), list = h('ul', 'lv-found'), news = set(h('p', 'lv-news'), { role: 'status' });
    const input = set(document.createElement('input'), { type: 'text', placeholder, 'aria-label': label, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off',
      spellcheck: 'false', enterkeyhint: 'go', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': `lvFound${++boxes}` });
    set(list, { id: `lvFound${boxes}`, role: 'listbox', 'aria-label': tt('Songs found') });
    list.hidden = news.hidden = true;
    let songs = [], mark = 0, turn = 0, timer = null, pressed = null;
    const say = text => { news.textContent = text; news.hidden = !text; };
    const shut = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const pick = (song, how) => { input.value = ''; songs = []; turn++; clearTimeout(timer); shut(); say(''); onPick(song, how); };
    const point = i => {
      mark = i;
      [...list.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
      if (list.children[i]) { input.setAttribute('aria-activedescendant', list.children[i].id); list.children[i].scrollIntoView({ block: 'nearest' }); }
    };
    const show = found => {
      const marked = songs[mark] && mark ? songs[mark].id : null;   // more came in under someone moving through them
      songs = found;
      if (pressed && songs.length) { const how = pressed; pressed = null; return pick(songs[0], how); }
      list.replaceChildren(...songs.map((song, i) => {
        const li = set(h('li'), { id: `${list.id}-${i}`, role: 'option' }), words = h('span', 'lv-words');
        words.append(h('span', 'lv-t', song.title), h('span', 'lv-a', song.artist || ''));
        li.append(cover({ image: song.thumb || song.image }), words, h('span', 'lv-len', song.timed ? span(song.start, song.end) : song.duration ? formatTime(song.duration) : ''));
        li.addEventListener('click', () => pick(song, 'first'));
        if (second) {   // for a mouse or a finger; the keyboard has Shift+Enter
          const other = set(h('span', 'lv-second', second), { 'aria-hidden': 'true' });
          other.addEventListener('click', e => { e.stopPropagation(); pick(song, 'second'); });
          li.append(other);
        }
        return li;
      }));
      list.hidden = !songs.length;
      input.setAttribute('aria-expanded', String(!list.hidden));
      if (songs.length) { point(Math.max(0, songs.findIndex(x => x.id === marked))); onLook(songs[0]); }
    };
    const look = async () => {
      const text = input.value.trim(), mine = ++turn;
      const here = among(near(), text).slice(0, 5);
      const { songs: found, error } = await songsFor(text);
      if (mine !== turn) return;
      const all = [...here, ...(found || []).filter(x => !here.some(y => y.id === x.id))].slice(0, 8);
      say(all.length ? '' : error || tt('No song found by that name. Add the artist, or paste the song’s Spotify link.'));
      if (!all.length) pressed = null;
      show(all);
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      turn++;
      pressed = null;
      const text = input.value.trim();
      if ([...text].length < 2) { say(''); songs = []; return shut(); }
      const here = among(near(), text).slice(0, 5);
      if (here.length) { say(''); show(here); } else { shut(); songs = []; say(tt('Searching…')); }
      timer = setTimeout(look, 300);
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!songs.length) return;
        e.preventDefault();
        point((mark + (e.key === 'ArrowDown' ? 1 : -1) + songs.length) % songs.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const how = e.shiftKey && second ? 'second' : 'first';
        if (songs.length) return pick(songs[mark] || songs[0], how);
        if ([...input.value.trim()].length < 2) return;
        pressed = how;   // the first one found, as soon as the answer is in
        clearTimeout(timer);
        look();
      } else if (e.key === 'Escape') {
        if (!input.value) input.blur();
        input.value = ''; songs = []; turn++; clearTimeout(timer); shut(); say('');
      }
    });
    list.addEventListener('mousedown', e => e.preventDefault());   // the box keeps the cursor
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) shut(); }, 150));
    input.addEventListener('focus', () => { if (songs.length) { list.hidden = false; input.setAttribute('aria-expanded', 'true'); } });
    box.append(input, list, news);
    box.input = input;
    return box;
  }

  // ---- Twitch chat -----------------------------------------------------------------------------------
  // Reads a channel's chat the way any viewer's browser does: no sign-in, and nothing is sent to it.
  // onLine({ who, name, text }); onState('looking' | 'on' | 'silent' | 'off'), silent when no channel
  // by that name answers.
  const CHAT_LINE = /^(?:@(\S+) )?:([a-z0-9_]{1,25})!\S+ PRIVMSG #\S+ :(.*)$/i;
  function readChat(channel, onLine, onState) {
    let ws = null, ended = false, tries = 0, again = null, quiet = null;
    const open = () => {
      onState('looking');
      ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      ws.onopen = () => {
        ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
        ws.send('NICK justinfan' + (10000 + Math.floor(Math.random() * 80000)));
        ws.send('JOIN #' + channel);
        quiet = setTimeout(() => onState('silent'), 8000);
      };
      ws.onmessage = e => {
        for (const line of String(e.data).split('\r\n')) {
          if (line.startsWith('PING')) { ws.send('PONG :tmi.twitch.tv'); continue; }
          if (/^(?:@\S+ )?:\S+ ROOMSTATE /.test(line)) { tries = 0; clearTimeout(quiet); onState('on'); continue; }
          const m = line.match(CHAT_LINE);
          if (!m) continue;
          const name = (`;${m[1] || ''};`.match(/;display-name=([^;]*);/) || [])[1];
          onLine({ who: m[2].toLowerCase(), name: name || m[2], text: m[3].replace(/^\u0001ACTION |\u0001$/g, '').replace(/[\u{e0000}-\u{e007f}]/gu, '').trim() });
        }
      };
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        clearTimeout(quiet);
        if (ended) return;
        onState('off');
        again = setTimeout(open, Math.min(1000 * 2 ** tries++, 30000));
      };
    };
    open();
    return { stop() { ended = true; clearTimeout(again); clearTimeout(quiet); if (ws) ws.close(); } };
  }
  // W or L in the chat while a song is on, the last word of each person: → [w, l]
  function ballot() {
    let votes = new Map();
    return {
      hear({ who, text }) {
        const m = text.match(/^(w+|l+)(?=$|[\s!.])/i);
        if (!m) return false;
        votes.set(who, m[1][0].toLowerCase());
        return true;
      },
      count() { let w = 0; for (const v of votes.values()) if (v === 'w') w++; return [w, votes.size - w]; },
      clear() { votes = new Map(); },
    };
  }

  // ---- /live: what it is, and a room of your own -------------------------------------------------------
  const USES = [
    { id: 'show', name: 'A show', title: 'Pick the encore', from: 'list', per: 1, sound: 'away', auto: false,
      about: 'Fans pick from your songs, before you go on or while you’re up there. The song that’s on, and who asked for it, fills the big screen.' },
    { id: 'stream', name: 'A stream', title: 'What should I play next?', from: 'any', per: 3, sound: 'away', auto: false,
      about: 'Viewers send songs from a link, or by typing !song in your Twitch chat, and vote W or L while each one is on. A card for OBS shows what’s playing.' },
    { id: 'scout', name: 'New music', title: 'Send me your best track', from: 'any', per: 1, sound: 'here', auto: false,
      about: 'Artists send you a track and the seconds that sell it. You hear those seconds of each, one after another, and star the ones to come back to.' },
    { id: 'party', name: 'A party', title: 'What should we play?', from: 'any', per: 3, sound: 'here', auto: true,
      about: 'Guests scan a code and line up songs. One plays after another by itself, the best part of each or the whole song.' },
  ];

  function homePage() {
    liveKind = 'live';
    document.title = tt('Spotiky Live: your crowd sends the songs');
    root.className = 'lv lv-home';
    document.body.classList.add('lv-wide');
    const given = ['artist', 'album', 'playlist'].map(t => ({ type: t, id: query.get(t) || '' })).find(x => ID22.test(x.id)) || null;
    let use = USES.find(u => u.id === query.get('for')) || (given ? USES[0] : USES[1]);
    let from = given ? 'list' : use.from, per = use.per, list = null, titled = false;

    const head = h('div', 'lv-lead');
    head.append(h('h2', 'lv-headline', tt('Your crowd sends the songs. You play the best part of each.')),
      h('p', 'lv-lede', tt('Open a room and put its code on a screen. People send songs, down to the seconds they want to hear, and what most of them ask for comes first.')));

    // the room's screen as it will look, with the question being typed
    const stage = set(h('div', 'lv-stage'), { 'aria-hidden': 'true' }), stageTitle = h('p', 'lv-poster-title'), stageFoot = h('div', 'lv-stage-foot'), stageWords = h('div');
    stageWords.append(h('strong', '', tt('Send a song')), h('span', '', 'spotiky.com/live'));
    stageFoot.append(stageWords, qrPicture('HTTPS://SPOTIKY.COM/LIVE', ''));
    stage.append(stageTitle, stageFoot);
    const drawStage = () => {
      paint(stage, use.id);
      const pad = parseFloat(getComputedStyle(stage).paddingTop) * 2;
      poster(stageTitle, titleBox.value || titleBox.placeholder, stage.clientHeight - pad - stageFoot.offsetHeight - 14, 3);
    };

    const form = h('form', 'lv-form');
    form.noValidate = true;
    const about = h('p', 'lv-about');
    const usePick = choice(tt('What’s it for?'), USES.map(u => [u.id, tt(u.name)]), use.id, id => {
      use = USES.find(u => u.id === id);
      if (!titled) titleBox.value = tt(use.title);
      if (!list) { from = use.from; fromPick.put(from); }
      per = use.per; perPick.put(per);
      drawForm();
    });
    usePick.classList.add('uses');
    const titleBox = set(document.createElement('input'), { id: 'lvTitle', maxlength: '60', autocomplete: 'off', placeholder: tt('What should I play next?') });
    titleBox.value = tt(use.title);
    titleBox.addEventListener('input', () => { titled = !!titleBox.value.trim(); titleSays(''); drawStage(); });
    const says = after => { const p = set(h('p', 'lv-field-says'), { role: 'alert' }); p.hidden = true; after.after(p); return text => { p.textContent = text; p.hidden = !text; }; };
    const fromPick = choice(tt('People pick from'), [['any', tt('Any song on Spotify')], ['list', tt('Only these songs')]], from, v => { from = v; drawForm(); if (v === 'list') listBox.input.focus(); });
    const listBox = listPicker(given, got => { list = got; listSays(''); });
    const perPick = choice(tt('Songs each person can have in line'), [1, 3, 5, 10].map(n => [n, String(n)]), per, n => { per = n; });
    const open = button(tt('Open the room'), 'lv-go');
    open.type = 'submit';
    const field = (label, node, id) => { const box = h('div', 'lv-field'), l = h(id ? 'label' : 'span', 'lv-label', label); if (id) l.htmlFor = id; box.append(l, node); return box; };
    const useField = field(tt('What’s it for?'), usePick), titleField = field(tt('The question on the screen'), titleBox, 'lvTitle'), fromField = field(tt('People pick from'), fromPick);
    useField.append(about);
    fromField.append(listBox);
    form.append(useField, titleField, fromField, field(tt('Songs each person can have in line'), perPick), open);
    const titleSays = says(titleBox), listSays = says(listBox), openSays = says(open);
    form.append(h('p', 'lv-small', tt('No account needed, and free. A room is there until nobody has opened it for 60 days.')));
    const drawForm = () => { about.textContent = tt(use.about); listBox.hidden = from !== 'list'; drawStage(); };
    form.addEventListener('submit', async e => {
      e.preventDefault();
      titleSays(''); listSays(''); openSays('');
      if (from === 'list' && !list) return listSays(tt('Type your artist name and pick it, or paste a Spotify link to an artist, an album or a playlist.'));
      open.disabled = true;
      open.textContent = tt('Opening…');
      const { ok, data } = await postWorker('/live/open', { title: titleBox.value, from, list, per });
      if (ok && data.code && data.key) {
        keepFor(ROOMS_KEY, data.code, { key: data.key, title: data.room.title, at: Date.now(), sound: use.sound, auto: use.auto, whole: false });
        tell('did', { w: 'room' });
        // a browser that keeps nothing gets the key in the address, so the room still opens as its host
        location.assign(`/live/${data.code}${kept(ROOMS_KEY)[data.code] ? '' : '#host=' + data.key}`);
        return;
      }
      open.disabled = false;
      open.textContent = tt('Open the room');
      (data.field === 'title' ? titleSays : data.field === 'list' ? listSays : openSays)(data.error || tt(NO_NET));
    });

    const mine = Object.entries(kept(ROOMS_KEY)).filter(([, r]) => r && r.key).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
    const side = h('div', 'lv-side');
    const join = h('form', 'lv-join'), codeBox = set(document.createElement('input'), { id: 'lvCode', maxlength: '60', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: tt('Like s6zx') });
    const joinLabel = h('label', 'lv-label', tt('Sending a song to someone else’s room?'));
    joinLabel.htmlFor = 'lvCode';
    const go = button(tt('Join'), '');
    go.type = 'submit';
    const joinRow = h('div', 'lv-join-row');
    joinRow.append(codeBox, go);
    join.append(joinLabel, joinRow);
    const joinSays = says(joinRow);
    join.addEventListener('submit', e => {
      e.preventDefault();
      const m = codeBox.value.trim().toLowerCase().match(/(?:^|live\/)([0-9a-z]{4,6})\/?$/);
      if (m) location.assign('/live/' + m[1]); else joinSays(tt('A room’s code is four to six letters and numbers, under its question on the screen.'));
    });
    if (mine.length) {
      const box = h('div', 'lv-mine'), rows = h('ul');
      for (const [code, r] of mine.slice(0, 8)) {
        const li = h('li');
        li.append(anchor(r.title || code, '/live/' + code), h('span', '', code));
        rows.append(li);
      }
      box.append(h('h3', '', tt('Your rooms')), rows);
      side.append(box);
    }
    side.append(join);

    const sound = h('section', 'lv-note');
    sound.append(h('h3', '', tt('Where the sound comes from')));
    const p1 = h('p', '', tt('A room can play songs through Spotify on your own device, or run the list and the screen while you play the sound yourself: your recordings, your band, your DJ software. You can switch in the room at any time.'));
    const p2 = h('p'), links = ['https://support.spotify.com/us/article/use-spotify-in-my-bar-restaurant-store-school-etc/', 'https://legal.twitch.com/en/legal/music/'];
    p2.append(...tt('For a show or a stream, play it yourself. [Spotify is for personal use], not for a venue or a broadcast, and [Twitch] wants music you have the rights to.')
      .split(/\[([^\]]*)\]/).map((part, k) => (k % 2 ? anchor(part, links[(k - 1) / 2]) : part)));
    sound.append(p1, p2);
    side.append(sound);
    const cols = h('div', 'lv-cols');
    cols.append(head, stage, form, side);
    root.replaceChildren(cols);
    drawForm();
    typeReady.then(drawStage);
    let last = innerWidth;
    addEventListener('resize', () => { if (innerWidth !== last) { last = innerWidth; drawStage(); } });
  }

  // The host's own songs: an artist's name to pick from what's found, or a Spotify link to an artist,
  // an album or a playlist. onPick gets { type, id }, or null while there's none.
  function listPicker(given, onPick) {
    const box = h('div', 'lv-find lv-list'), found = h('ul', 'lv-found'), news = set(h('p', 'lv-news'), { role: 'status' });
    const input = set(document.createElement('input'), { type: 'text', placeholder: tt('Your artist name, or a Spotify link'), 'aria-label': tt('Your artist name, or a Spotify link'),
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': 'lvArtists' });
    set(found, { id: 'lvArtists', role: 'listbox', 'aria-label': tt('Artists found') });
    found.hidden = news.hidden = true;
    let turn = 0, timer = null, artists = [], mark = 0;
    const say = text => { news.textContent = text; news.hidden = !text; };
    const shut = () => { found.hidden = true; input.setAttribute('aria-expanded', 'false'); };
    const take = async (type, id, name) => {
      const mine = ++turn;
      shut();
      say(tt('Reading it from Spotify…'));
      const { ok, data } = await getWorker(`/spotify/list?type=${type}&id=${id}`);
      if (mine !== turn) return;
      if (!ok || !(data.tracks || []).length) { onPick(null); return say(data.error || tt(NO_NET)); }
      const n = data.tracks.length;
      input.value = data.name || name || '';
      say(type === 'artist' ? tt('Their {0} most played songs on Spotify. For others, paste a link to an album or a playlist.', n)
        : (n === 1 ? tt('1 song from {0}.', data.name || 'Spotify') : tt('{0} songs from {1}.', n, data.name || 'Spotify')) + (n >= 100 ? ' ' + tt('Spotify shows the first 100.') : ''));
      onPick({ type, id });
    };
    const point = i => { mark = i; [...found.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i))); };
    const look = async () => {
      const text = input.value.trim(), mine = ++turn;
      const link = spotifyListIn(text);
      if (link && link.type !== 'show') return take(link.type, link.id);
      if (/spotify\.|^https?:/i.test(text)) return say(tt('That isn’t a link to an artist, an album or a playlist.'));
      if ([...text].length < 2) return say('');
      const { ok, data } = await getWorker('/search?what=artist&q=' + encodeURIComponent(text));
      if (mine !== turn) return;
      artists = ok && Array.isArray(data.artists) ? data.artists.filter(a => a && ID22.test(a.id || '')).slice(0, 6) : [];
      say(artists.length ? '' : ok ? tt('No artist found by that name. Paste a Spotify link instead.') : data.error || tt('Search isn’t answering right now. Paste a Spotify link instead.'));
      found.replaceChildren(...artists.map((a, i) => {
        const li = set(h('li'), { role: 'option', id: 'lvArtist' + i });
        li.append(cover({ image: a.thumb || a.image }, 'lv-cover round'), h('span', 'lv-words', a.name));
        li.addEventListener('click', () => take('artist', a.id, a.name));
        return li;
      }));
      found.hidden = !artists.length;
      input.setAttribute('aria-expanded', String(!!artists.length));
      point(0);
    };
    input.addEventListener('input', () => { onPick(null); turn++; clearTimeout(timer); shut(); say(''); timer = setTimeout(look, 350); });
    input.addEventListener('keydown', e => {
      if (!found.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); point((mark + (e.key === 'ArrowDown' ? 1 : -1) + artists.length) % artists.length); }
      else if (e.key === 'Enter' && !found.hidden && artists[mark]) { e.preventDefault(); take('artist', artists[mark].id, artists[mark].name); }
      else if (e.key === 'Escape') shut();
    });
    found.addEventListener('mousedown', e => e.preventDefault());
    box.append(input, found, news);
    box.input = input;
    if (given) take(given.type, given.id);
    return box;
  }

  // ---- /live/<code>: sending songs -------------------------------------------------------------------
  function gonePage() {
    root.className = 'lv lv-gone';
    root.replaceChildren(h('h2', '', tt('There’s no room with the code {0}', CODE)), h('p', '', tt('Check the code on the screen, or open a room of your own.')), anchor(tt('Open your own room'), '/live', 'lv-go'));
  }
  const NO_NET = 'Couldn’t reach Spotiky. Check your connection and try again.';

  async function fanPage(preview) {
    liveKind = 'room';
    root.className = 'lv lv-fan';
    let me = kept(ME_KEY)[CODE] || {};
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(me.me || '')) me = keepFor(ME_KEY, CODE, { me: randomText(), sent: {}, at: Date.now() }) || { me: randomText(), sent: {} };
    const sent = me.sent = me.sent || {};       // what this person asked for: { id: [start, end, 1 when they picked the part] }
    const { ok, status, data } = await getWorker('/live/room?code=' + encodeURIComponent(CODE));
    if (status === 404) return gonePage();
    if (!ok) {
      root.replaceChildren(h('p', 'lv-alert', tt(NO_NET)), button(tt('Try again'), 'lv-go', () => location.reload()));
      return;
    }
    let room = data, asOf = Date.now(), chosen = null, ear = null, typedName = '';
    try { typedName = localStorage.getItem(NAME_KEY) || ''; } catch (err) { /* asked for again */ }

    const head = h('header', 'lv-ticket'), title = h('h2', 'lv-poster-title'), onNow = h('p', 'lv-on');
    head.append(title, onNow);
    const said1 = set(h('p', 'lv-done'), { role: 'status' }), shutNote = h('p', 'lv-alert'), send = h('section', 'lv-send'), card = set(h('section', 'lv-card'), { tabindex: '-1', 'aria-label': tt('Your song') });
    const askedHead = h('h3', '', tt('Asked for so far')), asked = h('ul', 'lv-songs'), moreNote = h('p', 'lv-small');
    const offerHead = h('h3', '', tt('Pick a song')), filter = set(document.createElement('input'), { type: 'text', placeholder: tt('Find a song on this list'), 'aria-label': tt('Find a song on this list'), autocomplete: 'off' }), offers = h('ul', 'lv-songs');
    const playedBox = h('details', 'lv-played'), playedSum = h('summary'), playedList = h('ul', 'lv-songs');
    playedBox.append(playedSum, playedList);
    const cardTop = h('div'), earBox = h('div', 'lv-ear'), cardEnd = h('div');   // the player keeps its place: moved, it would load again
    card.append(cardTop, earBox, cardEnd);
    said1.hidden = shutNote.hidden = card.hidden = earBox.hidden = true;
    const box = songBox({ label: tt('Song or artist name, or a Spotify link'), placeholder: tt('Song or artist name, or a Spotify link'), near: () => room.songs, onPick: song => choose(song) });
    send.append(h('h3', '', tt('Send a song')), box);
    filter.addEventListener('input', () => draw());
    const foot = h('p', 'lv-foot');
    foot.append(button(tt('Refresh'), 'lv-link', () => refresh(true)), anchor(tt('Open your own room'), '/live'));
    if (preview) {
      const bar = h('p', 'lv-preview');
      bar.append('This is what your crowd sees. ', anchor('Back to the controls', '/live/' + CODE));
      root.append(bar);
    }
    root.append(head, said1, shutNote, card, send, offerHead, filter, offers, askedHead, asked, moreNote, playedBox, foot);

    // what a song's row says, with its button
    function row(song) {
      const li = h('li'), words = h('div', 'lv-words'), mine = sent[song.id];
      const name = button('', 'lv-name', () => choose(song));
      name.title = tt('Change the part of {0}', song.title);
      name.append(h('span', 'lv-t', song.title), h('span', 'lv-a', song.artist || ''));
      words.append(name);
      const by = h('span', 'lv-by');
      if (song.asked) by.append(h('span', 'lv-time', mine ? span(mine[0], mine[1]) : span(song.start, song.end)), h('span', '', people(song.fans)));
      if (song.asked) words.append(by);
      li.append(cover(song), words);
      if (!room.open) return li;
      if (mine) li.append(h('span', 'lv-mine-mark', tt('You asked for this')));
      else li.append(button(song.asked ? tt('Me too') : tt('Ask for it'), 'lv-ask', e => (song.asked ? sendSong({ ...song, picked: false }, e.currentTarget) : choose(song))));
      return li;
    }
    function draw() {
      document.title = `${room.title} – Spotiky`;
      paint(head, room.color == null ? CODE : room.color);
      if (title.poster ? title.poster[0] !== room.title : true) poster(title, room.title, 170, 4);
      onNow.replaceChildren();
      onNow.hidden = !room.now;
      if (room.now) onNow.append(cover(room.now), h('span', '', tt('On now: {0}', [room.now.title, room.now.artist].filter(Boolean).join(', '))));
      drawSkip();
      drawStart();
      const waiting = room.songs.filter(s => s.asked), rest = room.songs.filter(s => !s.asked);
      for (const id of Object.keys(sent)) if (room.played.some(s => s.id === id) || (!room.more && !waiting.some(s => s.id === id))) delete sent[id];   // played, or taken off
      shutNote.hidden = room.open;
      shutNote.textContent = tt('This room isn’t taking songs right now.');
      send.hidden = !room.open || room.from === 'list';
      const words = filter.value.trim(), match = l => (words ? among(l, words) : l);
      offerHead.hidden = room.from !== 'list' || !rest.length;
      filter.hidden = room.from !== 'list' || room.songs.length < 13;
      offers.replaceChildren(...match(rest).map(row));
      askedHead.hidden = room.from === 'list' && !waiting.length;
      asked.replaceChildren(...match(waiting).map(row));
      moreNote.hidden = !room.more && !!waiting.length || room.from === 'list' && !waiting.length;
      moreNote.textContent = room.more ? tt('And {0} more songs in line.', room.more) : tt('Nobody has sent a song yet. Yours can be the first.');
      playedBox.hidden = !room.played.length;
      playedSum.textContent = tt('Played so far: {0}', room.playedAll);
      playedList.replaceChildren(...room.played.map(s => { const li = h('li'), w = h('div', 'lv-words'); w.append(h('span', 'lv-t', s.title), h('span', 'lv-a', s.artist || '')); li.append(cover(s), w); return li; }));
      lateCovers();
    }
    // covers of a list's songs the Worker knew nothing of when the room was opened
    const looked = new Set();
    function lateCovers() {
      for (const s of room.songs) {
        if (s.image || looked.has(s.id)) continue;
        looked.add(s.id);
        songFacts(s.id).then(f => { if (f && f.image) { late[s.id] = f.image; clearTimeout(lateTimer); lateTimer = setTimeout(() => { putCovers(); draw(); }, 60); } });
      }
    }
    const late = {};
    let lateTimer = null;
    const putCovers = () => { for (const s of room.songs) if (!s.image && late[s.id]) s.image = late[s.id]; };
    function setRoom(next) { room = next; asOf = Date.now(); putCovers(); draw(); }
    // At a party: a vote to skip the song that's on, and how long until it starts
    const skipBox = h('div', 'lv-skip'), skipSays = set(h('span', 'lv-small'), { role: 'status' }), startSays = h('p', 'lv-on lv-starts');
    let skipFor = null;   // the "at" of the song this person voted to skip
    const skipBtn = button(tt('Skip this one'), 'lv-ask', async () => {
      const on = room.now;
      if (!on) return;
      skipBtn.disabled = true;
      const r = await postWorker('/live/send', { code: CODE, me: me.me, skip: true });
      if (r.ok) { skipFor = on.at; room.now = { ...on, skips: r.data.skips, veto: r.data.kept }; } else say(r.data.error || tt(NO_NET), true);
      drawSkip();
    });
    skipBox.append(skipBtn, skipSays);
    function drawSkip() {
      const on = room.now;
      skipBox.hidden = !(on && room.skips);
      if (skipBox.hidden) return;
      if (skipBox.parentNode !== onNow) onNow.append(skipBox);
      const mine = skipFor === on.at;
      skipBtn.disabled = mine || !!on.veto;
      skipBtn.textContent = mine ? tt('You asked to skip it') : tt('Skip this one');
      skipSays.textContent = on.veto ? tt('The host is keeping this one on.') : on.skips ? tt('{0} of {1} want to skip it.', on.skips, room.skips) : '';
    }
    function drawStart() {
      if (startSays.parentNode !== head) head.append(startSays);
      const left = room.startAt ? room.startAt - (Date.now() + (room.time ? room.time - asOf : 0)) : 0;
      startSays.hidden = !(left > 0 && !room.now && !room.playedAll);
      if (!startSays.hidden) startSays.textContent = tt('The party starts in {0}', untilText(left));
    }
    setInterval(() => { if (room.startAt) drawStart(); }, 1000);
    setInterval(() => { if ((room.skips || room.startAt) && document.visibilityState === 'visible') refresh(); }, 10000);   // a party moves on by itself
    async function refresh(asked1) {
      const r = await getWorker(`/live/room?code=${CODE}&rev=${room.rev}`);
      if (r.status === 404) return gonePage();
      if (r.ok && !r.data.same) setRoom(r.data);
      else if (r.ok) asOf = Date.now();
      if (asked1) say(r.ok ? tt('Up to date.') : tt(NO_NET), !r.ok);
    }
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - asOf > 15000) refresh(); });
    function say(text, bad = false) { said1.textContent = text; said1.classList.toggle('bad', bad); said1.hidden = !text; }

    // ---- the song being sent: which part of it, and a name for the screen
    function choose(song) {
      const mine = sent[song.id];
      if (ear) ear.stop();
      earBox.hidden = true;
      const c = chosen = { ...song, start: null, end: null, touched: !!song.timed || !!(mine && mine[2]) };
      card.hidden = false;
      say('');
      const top = h('div', 'lv-card-top'), words = h('div', 'lv-words');
      words.append(h('h3', 'lv-t', song.title), h('p', 'lv-a', song.artist || ''));
      top.append(cover(song), words, button('✕', 'lv-x', shut, tt('Close')));
      const hint = h('p', 'lv-small');
      const slide = set(document.createElement('input'), { type: 'range', min: '0', step: '1', 'aria-label': tt('Where it starts') }), marks = set(h('div', 'lv-marks'), { 'aria-hidden': 'true' });
      const from = set(document.createElement('input'), { id: 'lvFrom', inputmode: 'text', autocomplete: 'off' }), to = set(document.createElement('input'), { id: 'lvTo', inputmode: 'text', autocomplete: 'off' });
      const label = (text, node) => { const l = h('label', 'lv-time-box', ''); l.append(h('span', '', text), node); return l; };
      const hear = button(tt('Listen'), 'lv-listen', () => listen()), here = button(tt('Start it here'), 'lv-link', () => { const s = Math.floor(ear.pos / 1000); put(s, s + (c.end - c.start), true); });
      here.hidden = true;
      const times = h('div', 'lv-times'), earNote = h('p', 'lv-small');
      earNote.hidden = true;
      times.append(label(tt('Starts'), from), label(tt('Ends'), to), hear, here);
      const name = set(document.createElement('input'), { id: 'lvName', maxlength: '24', autocomplete: 'nickname', placeholder: tt('Shown when your song is on') });
      name.value = typedName;
      const nameLabel = h('label', 'lv-label', tt('Your name (optional)'));
      nameLabel.htmlFor = 'lvName';
      const go = button(mine ? tt('Change it') : tt('Send'), 'lv-go', () => {
        read();
        typedName = name.value.trim();
        try { localStorage.setItem(NAME_KEY, typedName); } catch (err) { /* asked for again next time */ }
        sendSong({ ...c, picked: c.touched, name: typedName }, go);
      });
      const bad = set(h('p', 'lv-field-says'), { role: 'alert' });
      bad.hidden = true;
      cardTop.replaceChildren(top, hint, slide, marks, times);
      cardEnd.replaceChildren(earNote, nameLabel, name, bad, go);
      c.bad = text => { bad.textContent = text; bad.hidden = !text; };

      function put(start, end, touched) {
        const most = song.duration ? Math.max(0, song.duration - 1) : 36000;
        c.start = Math.max(0, Math.min(start, Math.max(0, most - 4)));
        c.end = Math.max(c.start + 1, Math.min(end, c.start + PART_MAX, song.duration || Infinity));
        if (touched) { c.touched = true; hint.hidden = true; }
        from.value = formatTime(c.start); to.value = formatTime(c.end);
        slide.max = String(song.duration ? Math.max(1, song.duration - 5) : Math.max(300, c.end));
        slide.value = String(c.start);
        slide.setAttribute('aria-valuetext', span(c.start, c.end));
        const full = song.duration || Number(slide.max);
        slide.style.setProperty('--a', c.start / full * 100 + '%');
        slide.style.setProperty('--b', c.end / full * 100 + '%');
      }
      function read() {   // the times as typed
        const s = parseTime(from.value), e = parseTime(to.value);
        if (s === c.start && e === c.end) return;
        put(s, e > s ? e : s + Math.max(5, c.end - c.start), true);
      }
      for (const b of [from, to]) { b.addEventListener('change', read); b.addEventListener('focus', () => b.select()); }
      slide.addEventListener('input', () => put(Number(slide.value), Number(slide.value) + (c.end - c.start), true));
      const known = room.songs.find(s => s.id === song.id);
      if (song.duration) for (const [a, b] of (known && known.parts) || []) { const i = h('i'); i.style.left = a / song.duration * 100 + '%'; i.style.width = Math.max(1, (b - a) / song.duration * 100) + '%'; marks.append(i); }
      marks.hidden = !marks.children.length;
      const wants = mine ? { start: mine[0], end: mine[1] } : song.timed || (song.asked && song.start != null) ? { start: song.start, end: song.end } : null;
      if (wants) { put(wants.start, wants.end); hint.hidden = true; }
      else {
        put(0, PART_LEN);
        hint.textContent = tt('Finding its best part…');
        go.disabled = true;
        bestPart({ id: song.id, duration: song.duration }, 7000).then(k => {
          if (chosen !== c) return;
          go.disabled = false;
          if (c.touched) return;
          put(k.start, k.end);
          hint.textContent = tt('This is its best part. Move it if you want another.');
        });
      }
      function listen() {
        if (ear && ear.playing && ear.clip) { ear.stop(); hear.textContent = tt('Listen'); here.hidden = true; return; }
        read();
        earBox.hidden = false;
        if (!ear) {   // made the first time it's needed
          const spot = h('div');
          earBox.append(spot);
          ear = player(spot, { onChange: p => ear.show(p), onEnd: () => ear.show(ear) });
        }
        const late = setTimeout(() => {   // a phone that doesn't let a page start a sound
          if (chosen !== c || ear.playing) return;
          hear.textContent = tt('Listen');
          earNote.hidden = false;
          earNote.textContent = tt('Press play in the player to hear it.');
        }, 6000);
        ear.show = p => {
          if (chosen !== c) return;
          if (p.playing) clearTimeout(late);
          const on = p.playing && p.clip && !p.clip.done;
          if (!on && p.clip && !p.clip.started) return;   // still loading
          hear.textContent = on ? tt('Stop') : tt('Listen');
          here.hidden = !(on && !p.preview && p.pos > 1500);
          earNote.hidden = !p.preview;
          earNote.textContent = tt('Without a Spotify login here you hear a preview, which may be another part. The times you send still count.');
        };
        hear.textContent = tt('Starting…');
        ear.play(song.id, c.start, c.end, song.duration);
      }
      card.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
      card.focus({ preventScroll: true });
    }
    function shut() {
      if (ear) ear.stop();
      chosen = null;
      card.hidden = true;
    }

    async function sendSong(song, pressed) {
      if (preview) return say('This is only a preview: songs you send here wouldn’t be in the room.', true);
      const text = pressed.textContent;
      pressed.disabled = true;
      pressed.textContent = tt('Sending…');
      const r = await postWorker('/live/send', { code: CODE, me: me.me, track: song.id, start: song.start, end: song.end, picked: !!song.picked, name: song.name || typedName });
      pressed.disabled = false;
      pressed.textContent = text;
      const d = r.data;
      if (!r.ok) {
        if (d.gone) return gonePage();
        const why = d.closed ? tt('This room isn’t taking songs right now.') : d.full && d.left === 0 ? tt('You have all your songs in line. When one of them has played you can send another.')
          : d.played ? tt('That one has been played already.') : d.passed ? tt('The host passed on that one.') : d.blocked ? tt('The host isn’t taking songs from you in this room.') : d.error || tt(NO_NET);
        if (chosen && chosen.id === song.id && chosen.bad && !d.closed) chosen.bad(why); else say(why, true);
        if (d.closed || d.played || d.passed) refresh();
        return;
      }
      sent[song.id] = [song.start, song.end, song.picked ? 1 : 0];
      keepFor(ME_KEY, CODE, { me: me.me, sent, at: Date.now() });
      tell('did', { w: 'send' });
      shut();
      setRoom(d.room);
      const left = d.left > 0 ? tt('You can send {0} more.', d.left) : tt('When one of yours has played you can send another.');
      say(`${d.again ? tt('Changed.') : d.place ? tt('Sent. It’s number {0} in line.', d.place) : tt('Sent.')} ${left}`);
      said1.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
    }

    draw();
    typeReady.then(() => poster(title, room.title, 170, 4));
    let last = innerWidth;
    addEventListener('resize', () => { if (innerWidth !== last) { last = innerWidth; poster(title, room.title, 170, 4); } });
  }

  // ---- /live/<code> for its host ---------------------------------------------------------------------
  // What the host does shows here at once and is sent in order. A connection that drops out is tried
  // again until it's back, so a show goes on without it. The sound comes from two of Spotify's players:
  // one has the song that's on, the other has the next one loaded, ready to start. Or from somewhere
  // else, and then the page only says what's on and keeps the time.
  async function hostPage(key) {
    liveKind = 'host';
    root.className = 'lv lv-host';
    document.body.classList.add('lv-wide');
    const first = await postWorker('/live/host', { code: CODE, key, do: 'hello' });
    if (first.status === 404) { keepFor(ROOMS_KEY, CODE, null); document.body.classList.remove('lv-wide'); return gonePage(); }
    if (first.status === 403) { keepFor(ROOMS_KEY, CODE, null); document.body.classList.remove('lv-wide'); return fanPage(); }
    inEnglish();
    if (!first.ok) return root.replaceChildren(h('p', 'lv-alert', first.data.error || NO_NET), button('Try again', 'lv-go', () => location.reload()));
    let room = first.data.room, lastAt = room.now ? room.now.at : 0, skew = room.time - Date.now();
    const settings = { sound: 'here', auto: false, whole: false, ...(kept(ROOMS_KEY)[CODE] || {}), key };
    keepFor(ROOMS_KEY, CODE, { key, title: room.title, at: Date.now() });
    const change = more => { Object.assign(settings, more); keepFor(ROOMS_KEY, CODE, more); };
    // what's on, as this page has it. After a reload the sound that came from here is gone (old); a song
    // that plays somewhere else is on until the host says otherwise: a band plays more than the part.
    let on = room.now ? { song: room.now, start: room.now.start, end: room.now.end, at: room.now.at - skew, old: settings.sound === 'here', over: settings.sound === 'here' } : null;
    let begun = false;            // the host has started a song from this page, so it may start others by itself
    let dry = false;              // the line ran out while songs play by themselves: the next one sent goes straight on
    let decks = null, front = 0;  // Spotify's players, and the one with the song that's on
    stayAwake();

    // ---- what's sent to the Worker
    const todo = [];
    let sending = false, offline = 0;
    function act(body, song) {
      if (body.do !== 'set' || body.chat === undefined) { applyHere(body, song); draw(); }
      return new Promise(done => { todo.push({ body, done }); flush(); });
    }
    async function flush() {
      if (sending) return;
      sending = true;
      let tries = 0, stale = false;
      while (todo.length) {
        const { body, done } = todo[0];
        const r = await postWorker('/live/host', { code: CODE, key, ...body });
        if (!r.ok && (r.status === 0 || r.status === 429 || (r.status >= 500 && ++tries < 4))) {
          offline++;
          drawNet();
          await wait(Math.min(1500 * offline, 12000));
          continue;
        }
        offline = tries = 0;
        todo.shift();
        done(r);
        if (r.data.ended) return;
        if (!r.ok) { stale = true; say(r.data.error || NO_NET, { bad: true }); continue; }
        if (body.do === 'play' && r.data.room.now) lastAt = r.data.room.now.at;   // this page's own doing
        if (!todo.length) setRoom(r.data.room);
      }
      sending = false;
      drawNet();
      if (stale) news(true);
    }
    function applyHere(b, song) {
      const here = room.songs.findIndex(s => s.id === b.track), was = room.played.findIndex(s => s.id === b.track);
      const take = () => (here >= 0 ? room.songs.splice(here, 1)[0] : was >= 0 ? room.played.splice(was, 1)[0] : null);
      const upNext = s => { const i = room.songs.findIndex(x => !x.pinned); room.songs.splice(i < 0 ? room.songs.length : i, 0, { ...s, asked: true, pinned: true }); };
      if (b.do === 'play') {
        const s = { fans: 0, names: [], ...song, ...take(), start: b.start, end: b.end, kept: false, votes: null };
        room.now = { ...s, at: Date.now() + skew };
        room.played.unshift(s);
        if (was < 0) room.playedAll++;
      } else if (b.do === 'stop') room.now = null;
      else if (b.do === 'add') upNext({ fans: 0, names: [], ...song, ...take(), start: b.start, end: b.end });
      else if (b.do === 'pin' && here >= 0) { if (b.on === false) room.songs[here].pinned = false; else upNext(take()); }
      else if (b.do === 'keep' && was >= 0) room.played[was].kept = b.on !== false;
      else if (b.do === 'drop') take();
      else if (b.do === 'back') { const s = take() || song; if (s) room.songs.push({ ...s, asked: s.fans > 0 || room.from !== 'list', pinned: false }); }
      else if (b.do === 'set') for (const k of ['title', 'open', 'per', 'order', 'names', 'next', 'votes', 'color', 'clip', 'skips', 'startAt']) if (b[k] !== undefined) room[k] = b[k];
      else if (b.do === 'veto' && room.now) room.now = { ...room.now, veto: b.on !== false };
    }

    // ---- what comes back
    let held = null;   // news kept back while the pointer is on the list, so a song doesn't move from under it
    function setRoom(next) {
      if (next.rev < room.rev) return;   // an answer that was overtaken
      room = next;
      skew = next.time - Date.now();
      putCovers();
      const now = room.now;
      if (now && now.at > lastAt) {   // started from the host's phone or another computer
        lastAt = now.at;
        on = { song: now, start: now.start, end: now.end, at: now.at - skew, over: false };
        votes.clear();
        if (settings.sound === 'here') {
          if (begun) sound(now, now);
          else { on.old = true; say('Another device started this song. Press Play it again to hear it from here.'); }   // a page can't start a sound before anyone has pressed something on it
        }
      } else if (!now && on && !on.over && !todo.length) { if (decks) decks[front].stop(); on = null; }
      draw();
      if (dry && settings.auto && upNow()) playNext();
      skipIfAsked();
    }
    // Enough guests asked to skip the song that's on, and the host isn't keeping it: the next one
    let skipped = 0;
    function skipIfAsked() {
      const n = room.now;
      if (!room.skips || !n || !on || on.over || on.old || n.id !== on.song.id || n.veto || (n.skips || 0) < room.skips || skipped === n.at) return;
      if (settings.sound !== 'here' || !begun) return;
      skipped = n.at;
      say(`Skipped: ${n.skips} ${n.skips === 1 ? 'person' : 'people'} asked.`);
      if (upNow()) playNext(); else stop();
    }
    // A party that starts at a time: this page starts it, once the host has pressed something on it
    // (a page can't start a sound before that)
    let armed = false;
    function startDue() {
      const left = room.startAt ? room.startAt - (Date.now() + skew) : 0;
      if (!room.startAt || on || room.playedAll || left > 0) return;
      if (settings.sound === 'here' && armed && upNow()) { act({ do: 'set', startAt: null }); playNext(); }
      else if (!startDue.told) { startDue.told = true; say('It’s time. Press Play it to start the party.'); }
    }
    setInterval(() => { if (room.startAt) { startDue(); if (!on) drawNow(); } }, 1000);
    let polls = null, quietFor = 0;
    async function news(now) {
      clearTimeout(polls);
      if (!sending && !todo.length) {
        const r = await getWorker(`/live/room?code=${CODE}&rev=${now ? 0 : room.rev}`);   // now: what's here may be wrong, so all of it
        offline = r.status === 0 ? offline + 1 : 0;
        if (r.status === 404) { keepFor(ROOMS_KEY, CODE, null); document.body.classList.remove('lv-wide'); return gonePage(); }
        if (r.ok && !sending && !todo.length) {
          if (r.data.same) quietFor += POLL_MS; else { quietFor = 0; if (!now && touchy()) held = r.data; else setRoom(r.data); }
        }
        drawNet();
      }
      polls = setTimeout(news, quietFor > 30 * 60000 ? 30000 : quietFor > 5 * 60000 ? 10000 : POLL_MS);   // less often once nothing has happened for a while
    }
    let moved = 0;
    const touchy = () => (line.matches(':hover') || lineBox.contains(document.activeElement)) && Date.now() - moved < 2500;
    setInterval(() => { if (held && !touchy()) { const r = held; held = null; if (r.rev >= room.rev && !todo.length) setRoom(r); } }, 500);
    for (const e of ['visibilitychange', 'online']) (e === 'online' ? window : document).addEventListener(e, () => { if (document.visibilityState === 'visible') { quietFor = 0; news(); } });

    // ---- playing
    const upNow = () => room.songs[0] || null;
    let turn = 0;
    async function play(song, given) {
      begun = true;
      dry = false;
      const mine = ++turn, score = tally();
      if (!given && song.start == null) nowState.textContent = 'Finding its best part…';
      const part = given || await bestPart(song, 2500, room.clip || 0);
      if (mine !== turn) return;   // another one was started meanwhile
      on = { song, ...part, at: Date.now(), over: false };
      if (settings.sound === 'here') sound(song, part);
      act({ do: 'play', track: song.id, start: part.start, end: part.end, ...(score ? { score } : {}) }, song);
      votes.clear();
      if (song.asked) tell('did', { w: 'live' });
    }
    function sound(song, part) {
      makeDecks();
      decks[front].stop();
      front = 1 - front;
      decks[front].play(song.id, settings.whole ? 0 : part.start, settings.whole ? null : part.end, song.duration);
      drawDecks();
      clearTimeout(cueing);
      cueing = setTimeout(cue, 3500);
    }
    async function putNext(s) {
      if (room.songs.some(x => x.id === s.id && x.asked)) return act({ do: 'pin', track: s.id });
      const part = await bestPart(s, 2500, room.clip || 0);
      return act({ do: 'add', track: s.id, start: part.start, end: part.end }, s);
    }
    function over() {   // the part has played
      on.over = true;
      if (settings.auto && upNow()) return playNext();
      dry = settings.auto;
      drawNow();
    }
    function playNext() { const s = upNow(); if (s) play(s); else say('Nobody is in line. Type a song’s name to play it.'); }
    function stop() {
      const score = tally();
      dry = false;
      turn++;
      if (decks) decks[front].stop();
      on = null;
      act({ do: 'stop', ...(score ? { score } : {}) });
      votes.clear();
    }
    function pauseOrGo() {
      if (!on) return playNext();
      if (settings.sound !== 'here') return;
      const p = decks && decks[front];
      if (!p || !p.clip || p.clip.done || on.old) return play(on.song, { start: on.start, end: on.end });
      if (p.playing) p.pause(); else p.resume();
    }
    function makeDecks() {
      if (decks) return;
      decks = ears.map((ear, i) => {
        const spot = h('div');
        ear.replaceChildren(spot);
        return player(spot, {
          onChange: p => { if (ears[i].classList.contains('is-empty') && p.cued) drawDecks(); if (i === front) { drawNow(); if (p.preview) preview.hidden = false; } },
          onEnd: () => { if (i === front && on) over(); },
        });
      });
      drawDecks();
    }
    // The next song is loaded in the player that isn't playing, a moment after it's known to be next
    let cueing = null;
    function cue(song) {
      clearTimeout(cueing);
      if (settings.sound !== 'here' || !decks) return;
      const starting = decks[front].clip;
      if (starting && !starting.started && !starting.done && on && !on.old) { cueing = setTimeout(() => cue(song), 1000); return; }   // one thing at a time
      const s = song && song.id ? song : upNow();
      if (!s) return;
      bestPart(s, 0, room.clip || 0).then(part => {
        const still = song && song.id ? true : upNow() && upNow().id === s.id;
        if (still) decks[1 - front].ready(s.id, settings.whole ? 0 : part.start);
      });
    }

    // ---- the page
    const head = h('div', 'lv-bar'), title = h('h2', 'lv-room-title'), net = set(h('span', 'lv-net'), { role: 'status' });
    const takes = button('', 'lv-switch', () => act({ do: 'set', open: !room.open }));
    const gear = set(button('Settings', '', () => { panel.hidden = !panel.hidden; gear.setAttribute('aria-expanded', String(!panel.hidden)); if (!panel.hidden) panel.scrollIntoView({ block: 'nearest' }); }), { 'aria-expanded': 'false' });
    const wall = anchor('Open the screen', `/live/${CODE}/screen`, 'lv-btn');
    wall.target = '_blank';
    const does = h('div', 'lv-does');
    does.append(takes, wall, gear);
    head.append(title, net, does);
    const panel = h('section', 'lv-panel');
    panel.hidden = true;
    const preview = h('p', 'lv-alert');
    preview.append('Spotify is playing 30-second previews, because nobody is logged into it in this browser. ', anchor('Log into Spotify', 'https://accounts.spotify.com/login'), ', then reload this page, to hear the exact parts.');
    preview.hidden = true;

    const deckBox = h('div', 'lv-decks'), nowBox = h('section', 'lv-deck now'), nextBox = h('section', 'lv-deck next'), ears = [h('div', 'lv-ear'), h('div', 'lv-ear')];
    const nowState = h('p', 'lv-state'), nowArt = h('div', 'lv-art'), nowTitle = h('h3'), nowArtist = h('p', 'lv-a'), nowBy = h('p', 'lv-by'), clock = h('div', 'lv-clock');
    const clockFrom = h('span'), clockBar = h('i'), clockTo = h('span'), nowVotes = h('p', 'lv-votes'), barBox = h('div', 'lv-clock-bar');
    barBox.append(clockBar);
    clock.append(clockFrom, barBox, clockTo);
    const pauseBtn = button('Pause', '', pauseOrGo), keepOn = button('Let it play on', '', () => { if (decks) decks[front].letPlay(); on.end = null; drawNow(); });
    const nowSkips = h('p', 'lv-votes'), vetoBtn = button('Keep it on', '', () => act({ do: 'veto', on: !(room.now && room.now.veto) }));
    const armBtn = button('Start by itself then', 'lv-go', () => { armed = true; makeDecks(); drawNow(); }), startNow = button('Start now', '', () => { act({ do: 'set', startAt: null }); playNext(); });
    const starBtn = button('Keep', 'lv-star', () => { if (on) star(on.song.id); }), stopBtn = button('Stop', '', stop);
    const nowKeys = h('div', 'lv-keys');
    nowKeys.append(armBtn, startNow, pauseBtn, keepOn, vetoBtn, starBtn, stopBtn);
    const nowWords = h('div', 'lv-deck-words');
    nowWords.append(nowTitle, nowArtist, nowBy);
    const nowRow = h('div', 'lv-deck-row');
    nowRow.append(nowArt, nowWords);
    nowBox.append(nowState, nowRow, clock, nowVotes, nowSkips, nowKeys);
    const nextState = h('p', 'lv-state'), nextArt = h('div', 'lv-art'), nextTitle = h('h3'), nextArtist = h('p', 'lv-a'), nextBy = h('p', 'lv-by'), nextBtn = button('Play the next one', 'lv-go', playNext), skipBtn = button('Skip it', '', () => { const s = upNow(); if (s) drop(s); });
    const nextKeys = h('div', 'lv-keys'), nextWords = h('div', 'lv-deck-words'), nextRow = h('div', 'lv-deck-row');
    nextKeys.append(nextBtn, skipBtn);
    nextWords.append(nextTitle, nextArtist, nextBy);
    nextRow.append(nextArt, nextWords);
    nextBox.append(nextState, nextRow, nextKeys);
    deckBox.append(nowBox, nextBox, ...ears);

    const quick = songBox({ label: 'Play a song now', placeholder: 'Type a song to play it now', near: () => [...room.songs, ...room.played], second: 'Put next',
      onLook: s => cue(s),
      onPick: (s, how) => (how === 'first' ? play(s) : putNext(s)) });
    quick.classList.add('lv-quick');
    quick.input.addEventListener('blur', () => { clearTimeout(cueing); cueing = setTimeout(cue, 600); });

    const lineBox = h('section', 'lv-line'), lineHead = h('div', 'lv-line-head'), lineTitle = h('h3'), notes = set(h('p', 'lv-notes'), { role: 'status' }), line = h('ol', 'lv-queue'), lineMore = h('p', 'lv-small');
    const orderPick = choice('What comes first', [['asked', 'Most asked for'], ['first', 'First come']], room.order, v => act({ do: 'set', order: v }));
    lineHead.append(lineTitle, orderPick);
    lineBox.append(lineHead, notes, line, lineMore);
    notes.hidden = true;
    for (const e of ['pointermove', 'touchstart', 'keydown']) lineBox.addEventListener(e, () => { moved = Date.now(); }, { passive: true });

    const sideBox = h('div', 'lv-side'), share = h('section', 'lv-share'), playedBox = h('section', 'lv-played-box');
    sideBox.append(share, playedBox);
    const cols = h('div', 'lv-cols');
    cols.append(lineBox, sideBox);
    root.replaceChildren(head, panel, preview, deckBox, quick, cols);
    if (matchMedia('(min-width: 900px)').matches) root.append(h('p', 'lv-small lv-hints', 'Keys: Space pauses, N plays the next one, 1 to 9 play from the line, S keeps the song that’s on, and / goes to the song box, where Enter plays a song and Shift+Enter puts it next.'));

    // ---- sharing
    const card = (name, text) => { const d = h('details'), s = h('summary', '', name); d.append(s, h('p', 'lv-small', text)); return d; };
    share.append(h('h3', '', 'Get songs in'), roomQr(CODE), h('p', 'lv-link-text', shown(roomLink(CODE))));
    const shareKeys = h('div', 'lv-keys'), seeIt = anchor('See what they see', `/live/${CODE}?as=fan`, 'lv-btn');
    shareKeys.append(copier('Copy the link', '', () => roomLink(CODE)), seeIt);
    const obs = card('For a stream (OBS)', 'In OBS, add a Browser source with this link, 800 wide and 260 high. It shows what’s on and who asked for it, on a clear background.');
    obs.append(copier('Copy the OBS link', '', () => roomLink(CODE, '/screen?obs')));
    const led = card('For a stage or a TV', 'The screen fills whatever it’s on, wide or tall, and follows this page by itself. On an LED wall, the black version is easier on the room.');
    const ledKeys = h('div', 'lv-keys'), blackWall = anchor('Open it on black', `/live/${CODE}/screen?dark`, 'lv-btn');
    blackWall.target = '_blank';
    ledKeys.append(copier('Copy the screen link', '', () => roomLink(CODE, '/screen')), blackWall);
    led.append(ledKeys);
    const hostLink = () => roomLink(CODE, '#host=' + key);
    const remote = card('Run it from your phone too', 'Scan this with your phone, or open the link on another computer. Anyone who has it can run the room, so keep it to yourself.');
    remote.addEventListener('toggle', () => { if (remote.open && !remote.querySelector('.lv-qr')) remote.querySelector('p').after(qrPicture(hostLink(), 'The host link of this room')); });
    remote.append(copier('Copy the host link', '', hostLink));
    share.append(shareKeys, obs, led, remote);

    // ---- settings
    const setRow = (label, node, note) => { const box = h('div', 'lv-field'); box.append(h('span', 'lv-label', label), node); if (note) box.append(h('p', 'lv-small', note)); return box; };
    const yesNo = (label, get, put) => { const b = set(button('', 'lv-check', () => { put(!get()); show(); }), { role: 'switch' }); const show = () => b.setAttribute('aria-checked', String(!!get())); b.append(h('i'), h('span', '', label)); b.show = show; show(); return b; };
    const nameBox = set(document.createElement('input'), { maxlength: '60', 'aria-label': 'The question on the screen', autocomplete: 'off' });
    nameBox.value = room.title;
    const nameSays = set(h('p', 'lv-field-says'), { role: 'alert' });
    nameSays.hidden = true;
    nameBox.addEventListener('change', async () => {
      const text = nameBox.value.trim();
      nameSays.hidden = true;
      if (!text || text === room.title) { nameBox.value = room.title; return; }
      const r = await act({ do: 'set', title: text });
      if (r.ok) return keepFor(ROOMS_KEY, CODE, { title: r.data.room.title });
      nameSays.textContent = r.data.error || NO_NET;
      nameSays.hidden = false;
    });
    const titleRow = setRow('The question on the screen', nameBox);
    titleRow.append(nameSays);
    const soundPick = choice('Where the sound comes from', [['here', 'Spotify, on this device'], ['away', 'Somewhere else']], settings.sound, v => {
      if (v === 'away' && decks) for (const d of decks) d.stop();
      change({ sound: v });
      if (v === 'here' && on && !on.over) on.old = true;
      draw();
    });
    const soundNote = h('p', 'lv-small');
    soundNote.append('Somewhere else is your own files, your band, your DJ software, or another device with this page open. Pick it for a show or a stream: ',
      anchor('Spotify is for personal use', 'https://support.spotify.com/us/article/use-spotify-in-my-bar-restaurant-store-school-etc/'), ' only, and ', anchor('Twitch', 'https://legal.twitch.com/en/legal/music/'), ' wants music you have the rights to.');
    const soundRow = setRow('Where the sound comes from', soundPick);
    soundRow.append(soundNote);
    const lengthPick = choice('What plays', [['part', 'The part people picked'], ['whole', 'The whole song']], settings.whole ? 'whole' : 'part', v => { change({ whole: v === 'whole' }); cue(); draw(); });
    const lengthRow = setRow('What plays', lengthPick);
    const autoBox = yesNo('Play the next one by itself', () => settings.auto, v => { change({ auto: v }); if (v && begun && on && on.over) over(); });
    const clipPick = choice('How long each song plays', [['', 'The part people picked'], [15, '15 seconds'], [22, '22 seconds'], [30, '30 seconds']], room.clip || '',
      v => { act({ do: 'set', clip: v === '' ? null : Number(v) }); cue(); });
    const skipPick = choice('Skip votes', [[0, 'Off'], [2, '2'], [3, '3'], [5, '5'], [10, '10']], room.skips || 0, v => act({ do: 'set', skips: Number(v) }));
    const startBox = set(document.createElement('input'), { type: 'time', 'aria-label': 'Start at' });
    const startSet = button('Set', '', () => {
      if (!startBox.value) return act({ do: 'set', startAt: null });
      const [hh, mm] = startBox.value.split(':').map(Number), d = new Date();
      d.setHours(hh, mm, 0, 0);
      if (d.getTime() < Date.now() + 30000) d.setDate(d.getDate() + 1);
      act({ do: 'set', startAt: d.getTime() + skew });   // in the Worker's time
    });
    const startRow = h('div', 'lv-start-row');
    startRow.append(startBox, startSet, button('No start time', '', () => { startBox.value = ''; act({ do: 'set', startAt: null }); }));
    const perPick = choice('Songs each person can have in line', [1, 3, 5, 10].map(n => [n, String(n)]), room.per, n => act({ do: 'set', per: n }));
    const showNames = yesNo('Show who asked for a song', () => room.names, v => act({ do: 'set', names: v })), showNext = yesNo('Show the next song', () => room.next, v => act({ do: 'set', next: v }));
    const inks = h('div', 'lv-inks');
    set(inks, { role: 'radiogroup', 'aria-label': 'Color' });
    const inkOf = v => { const b = set(button('', v == null ? 'mixed' : '', () => { act({ do: 'set', color: v }); showInk(); }), { role: 'radio', 'aria-label': v == null ? 'A new color for every song' : `Color ${v + 1}` }); if (v != null) { b.style.background = POSTERS[v][0]; b.style.color = POSTERS[v][1]; b.textContent = 'A'; } else b.textContent = 'Each song its own'; b.ink = v; return b; };
    inks.append(inkOf(null), ...POSTERS.map((_, i) => inkOf(i)));
    const showInk = () => { for (const b of inks.children) b.setAttribute('aria-checked', String(b.ink === (room.color == null ? null : room.color))); };
    const screenRow = setRow('On the screen', showNames);
    screenRow.append(showNext, h('p', 'lv-small', 'Color'), inks);

    // Twitch: !song in the chat sends a song, W and L vote on the one that's on
    const votes = ballot(), chatLog = [];
    const voted = calmly(() => drawNow());
    let chat = null, chatState = '', chatTodo = [], chatBusy = false;
    const chatBox = set(document.createElement('input'), { placeholder: 'Your channel’s name', 'aria-label': 'Your Twitch channel’s name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: '60' });
    const chatBtn = button('Connect', '', () => join()), chatSays = set(h('p', 'lv-small'), { role: 'status' }), chatList = h('ul', 'lv-chat-log');
    chatBox.value = room.chat || '';
    chatBox.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); join(); } });
    const votesBox = yesNo('Count W and L in the chat as votes on the song that’s on', () => room.votes, v => { votes.clear(); act({ do: 'set', votes: v }); });
    const chatRow = h('div', 'lv-join-row'), twitch = setRow('Twitch chat', chatRow);
    chatRow.append(chatBox, chatBtn);
    twitch.append(chatSays, votesBox, chatList);
    async function join() {
      if (room.chat) { await act({ do: 'set', chat: '', votes: false }); chatBox.value = ''; return listen(); }
      const name = chatBox.value.trim().toLowerCase().replace(/^(?:https?:\/\/)?(?:www\.)?twitch\.tv\//, '').replace(/[/?].*$/, '').replace(/^@/, '');
      if (!name) return chatBox.focus();
      const r = await act({ do: 'set', chat: name });
      if (!r.ok) { chatSays.textContent = r.data.error || NO_NET; return; }
      listen();
    }
    let reading = '';
    function listen() {   // reads the channel the room says, and no other
      if (reading === (room.chat || '')) return drawChat();
      if (chat) chat.stop();
      reading = room.chat || '';
      chatState = '';
      chat = reading ? readChat(reading, heard, state => { chatState = state; drawChat(); }) : null;
      drawChat();
    }
    function drawChat() {
      const c = room.chat;
      chatBtn.textContent = c ? 'Disconnect' : 'Connect';
      chatBox.readOnly = !!c;
      if (c && document.activeElement !== chatBox) chatBox.value = c;
      chatSays.textContent = !c ? 'Viewers can then type !song and a song’s name, with a time if they like: !song blinding lights 1:12' : chatState === 'on' ? `Reading ${c}’s chat. !song and a song’s name puts it in line.`
        : chatState === 'silent' ? `No channel called ${c} answered. Check its name.` : chatState === 'off' ? 'Twitch isn’t answering. Trying again…' : 'Connecting…';
      votesBox.hidden = !c;
      chatList.replaceChildren(...chatLog.slice(-5).reverse().map(t => h('li', '', t)));
      drawNow();
    }
    function heard(m) {
      if (room.votes && on && !on.over && votes.hear(m)) return voted();
      const ask = m.text.match(/^!(?:song|sr)\s+(.{2,200})$/i);
      if (!ask || !room.open) return;
      if (chatTodo.length < 60) chatTodo.push({ ...m, text: ask[1].trim() });
      fromChat();
    }
    async function fromChat() {   // one at a time, so a busy chat doesn't flood the search
      if (chatBusy) return;
      chatBusy = true;
      while (chatTodo.length) {
        const m = chatTodo.shift();
        const log = text => { chatLog.push(`${m.name}: ${text}`); chatLog.splice(0, chatLog.length - 20); drawChat(); };
        const when = m.text.match(/\s+(\d{1,2}:\d{2})(?:\s*[-–]\s*(\d{1,2}:\d{2}))?$/), words = when ? m.text.slice(0, when.index) : m.text;
        const { songs, error } = room.from === 'list' ? { songs: among([...room.songs, ...room.played], words) } : await songsFor(words);
        const song = (songs || [])[0];
        if (!song) { log(error ? 'the search isn’t answering' : `no song found for “${words.slice(0, 40)}”`); continue; }
        const from = when ? parseTime(when[1]) : null, to = when && when[2] ? parseTime(when[2]) : null;
        const part = from != null ? { start: from, end: to > from ? to : from + PART_LEN } : await bestPart(song.timed ? song : { id: song.id, duration: song.duration }, 4000);
        const r = await postWorker('/live/send', { code: CODE, key, chat: m.who, name: m.name.slice(0, 24), track: song.id, start: part.start, end: part.end, picked: from != null });
        const d = r.data;
        log(r.ok ? song.title : d.full ? `has ${room.per === 1 ? 'a song' : room.per + ' songs'} in line already` : d.played ? `${song.title} has been played already` : d.passed ? `you passed on ${song.title}`
          : d.blocked ? 'you turned them away' : d.error || 'couldn’t send it');
        if (r.ok && !todo.length && !sending) { if (touchy()) held = r.data.room; else setRoom(r.data.room); }
      }
      chatBusy = false;
    }
    const tally = () => { const [yes, no] = votes.count(); return room.votes && on && yes + no ? { track: on.song.id, yes, no } : null; };

    const ends = h('div', 'lv-keys');
    const sure = (text, again, go) => { let armed = null; const b = button(text, 'lv-risky', () => { if (armed) { clearTimeout(armed); armed = null; b.textContent = text; go(); } else { b.textContent = again; armed = setTimeout(() => { armed = null; b.textContent = text; }, 4000); } }); return b; };
    ends.append(sure('Clear the line', 'Press again to clear the line', () => act({ do: 'clear', what: 'waiting' })),
      sure('Start over', 'Press again to clear everything', () => { if (decks) decks[front].stop(); on = null; act({ do: 'clear', what: 'all' }); }),
      sure('End the room', 'Press again to delete the room', async () => { if (decks) for (const d of decks) d.stop(); if (chat) chat.stop(); clearTimeout(polls); await act({ do: 'end' }); keepFor(ROOMS_KEY, CODE, null); location.assign('/live'); }));
    const panelCols = h('div', 'lv-panel-cols'), left = h('div'), right = h('div');
    left.append(titleRow, soundRow, lengthRow, setRow('After each song', autoBox), setRow('Songs each person can have in line', perPick),
      setRow('How long each song plays', clipPick, 'From where its best part starts. The part people picked plays as they picked it, up to this.'),
      setRow('Skip votes', skipPick, 'Guests press Skip on their phones. This many, and the song that’s on goes, unless you press Keep it on.'),
      setRow('Start at', startRow, 'Guests see how long until it starts. Press Start by itself then, and this page starts it.'));
    right.append(screenRow, twitch, setRow('Clean up', ends, 'Starting over keeps the link and your list, and takes out everything people sent.'));
    panelCols.append(left, right);
    panel.append(panelCols);

    // ---- drawing
    function say(text, { bad = false, keys = [] } = {}) {
      notes.replaceChildren(text, ...keys.flatMap(k => [' ', k]));
      notes.classList.toggle('bad', bad);
      notes.hidden = !text;
      clearTimeout(say.t);
      if (text) say.t = setTimeout(() => { notes.hidden = true; }, 9000);
    }
    function star(id) { const s = room.played.find(x => x.id === id); if (s) act({ do: 'keep', track: id, on: !s.kept }); }
    function drop(s) {
      act({ do: 'drop', track: s.id });
      const keys = [button('Undo', 'lv-link', () => { act({ do: 'back', track: s.id }, s); say(''); })];
      if (s.fans === 1) keys.push(button('Turn away who sent it', 'lv-link', () => { act({ do: 'drop', track: s.id, block: true }); say('They can’t send songs to this room any more.'); }));
      say(`Took off ${s.title}.`, { keys });
    }
    const late = {}, looked = new Set();
    const putCovers = () => { for (const s of [...room.songs, ...room.played, ...(room.now ? [room.now] : [])]) if (!s.image && late[s.id]) s.image = late[s.id]; };
    // The songs of the host's list are looked up from here, a few at a time: the Worker then knows their
    // covers and best parts, and a crowd opening the room gets them with it
    async function warm() {
      const list = room.songs.filter(x => !x.asked).slice(0, 100);
      await Promise.all(list.map(s => songFacts(s.id)));   // what's known already comes in one answer or two
      for (const s of list) {
        if (looked.has(s.id)) continue;
        looked.add(s.id);
        const [m] = await Promise.all([s.image ? null : trackMeta(s.id), hookFor(s.id).catch(() => null)]);
        if (m && m.image) { late[s.id] = m.image; if (!touchy()) { putCovers(); drawLine(); drawNext(); } }
      }
    }
    function drawNet() { net.textContent = offline > 1 ? 'No connection. This page keeps going and catches up when it’s back.' : ''; net.hidden = offline < 2; }
    function drawDecks() {
      const here = settings.sound === 'here' && !!decks;
      ears.forEach((ear, i) => {
        ear.hidden = !here;
        ear.className = `lv-ear ${i === front ? 'is-now' : 'is-next'}${here && !decks[i].cued ? ' is-empty' : ''}`;   // nothing in it yet: folded away
      });
      deckBox.classList.toggle('with-ears', here);
    }
    const setArt = (box, song) => { const src = song && song.image; if (box.dataset.src !== String(src)) { box.dataset.src = String(src); box.replaceChildren(cover(song || {})); } };
    function drawNow() {
      const p = decks && decks[front], here = settings.sound === 'here', playing = on && !on.over && !on.old, live = here && p && p.clip && !p.clip.done;
      nowBox.classList.toggle('idle', !on);
      nowState.textContent = !on ? 'Nothing is on' : on.old ? 'Was on' : on.over ? 'Just played' : here && live && p.clip.started && !p.playing ? 'Paused' : 'On now';
      const until = !on && room.startAt ? room.startAt - (Date.now() + skew) : 0;
      nowTitle.textContent = on ? on.song.title : until > 0 ? `Starts in ${untilText(until)}` : room.songs.length ? 'Play the first one when you’re ready' : 'Share the code to get songs in';
      armBtn.hidden = !(until > 0) || armed || settings.sound !== 'here';
      startNow.hidden = !(until > 0);
      if (until > 0) nowState.textContent = armed ? `It starts by itself at ${new Date(room.startAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Leave this page open.` : 'Press Start by itself then, and leave this page open.';
      nowArtist.textContent = on ? on.song.artist || '' : '';
      nowBy.textContent = on ? askedBy(on.song) : '';
      setArt(nowArt, on && on.song);
      nowArt.hidden = !on;
      clock.hidden = !on || on.old;
      pauseBtn.hidden = !on || !here;
      pauseBtn.textContent = !live || on.old ? 'Play it again' : p.playing || !p.clip.started ? 'Pause' : 'Go on';
      keepOn.hidden = !playing || !here || settings.whole || on.end == null;
      const s = on && room.played.find(x => x.id === on.song.id);
      starBtn.hidden = !on;
      starBtn.textContent = s && s.kept ? 'Kept' : 'Keep';
      starBtn.setAttribute('aria-pressed', String(!!(s && s.kept)));
      stopBtn.hidden = !on;
      stopBtn.textContent = on && (on.over || on.old) ? 'Clear the screen' : 'Stop';
      const [w, l] = votes.count();
      nowVotes.hidden = !(on && room.votes && room.chat) || (on.over && !(w + l));
      nowVotes.textContent = w + l ? `${Math.round(w / (w + l) * 100)}% W from ${w + l} ${w + l === 1 ? 'vote' : 'votes'} in the chat` : 'Waiting for W or L in the chat';
      const sk = on && room.now && room.now.id === on.song.id ? room.now : null;
      nowSkips.hidden = vetoBtn.hidden = !(room.skips && sk && playing);
      nowSkips.textContent = !sk ? '' : sk.veto ? `You’re keeping it on. ${sk.skips || 0} of ${room.skips} asked to skip it.` : `${sk.skips || 0} of ${room.skips} skip votes`;
      vetoBtn.textContent = sk && sk.veto ? 'Let the votes skip it' : 'Keep it on';
      tick();
    }
    function tick() {
      if (!on || on.old || clock.hidden) return;
      const p = settings.sound === 'here' && decks ? decks[front] : null, whole = p && settings.whole;
      const from = whole ? 0 : on.start, to = whole || on.end == null ? (p && p.dur ? p.dur / 1000 : on.song.duration) : on.end;
      let t;
      if (p) {
        const pos = (p.pos + (p.playing ? performance.now() - p.heard : 0)) / 1000;
        t = !p.clip || !p.clip.started ? 0 : p.preview ? pos : pos - from;
      } else t = (Date.now() - on.at) / 1000;
      if (on.over) t = to - from;
      const len = Math.max(1, (to || from + PART_LEN) - from);
      t = Math.max(0, Math.min(t, len));
      clockFrom.textContent = formatTime(Math.floor(from + t));
      clockTo.textContent = formatTime(from + len);
      clockBar.style.width = `${t / len * 100}%`;
      if (!p && !on.over && settings.auto && t >= len) over();
    }
    setInterval(tick, 250);
    function drawNext() {
      const s = upNow();
      nextBox.classList.toggle('idle', !s);
      nextState.textContent = 'Next';
      nextTitle.textContent = s ? s.title : 'Nobody is in line yet';
      nextArtist.textContent = s ? s.artist || '' : '';
      nextBy.textContent = !s ? '' : [s.start != null ? span(s.start, s.end) : '', s.asked ? askedBy(s) || 'Your pick' : 'From your list'].filter(Boolean).join('. ');
      setArt(nextArt, s);
      nextArt.hidden = !s;
      nextBtn.disabled = skipBtn.hidden = !s;
      nextBtn.textContent = on ? 'Play the next one' : 'Play it';
    }
    function strip(s) {   // where in the song people want it to start, when some picked a part themselves
      if (!s.duration || !(s.parts || []).length) return null;
      const box = h('div', 'lv-strip'), most = Math.max(...s.parts.map(x => x[2]));
      for (const [a, b, n] of s.parts) {
        const bit = button('', '', () => play(s, { start: a, end: b }), `Play ${span(a, b)}, picked by ${n}`);
        bit.style.left = `${a / s.duration * 100}%`;
        bit.style.width = `${Math.max(1.5, (b - a) / s.duration * 100)}%`;
        bit.style.opacity = String(0.45 + 0.55 * n / most);
        box.append(bit);
      }
      return box;
    }
    function lineRow(s, i) {
      const li = h('li', s.pinned ? 'pinned' : ''), words = h('div', 'lv-words'), keys = h('div', 'lv-row-keys');
      words.append(h('span', 'lv-t', s.title), h('span', 'lv-a', s.artist || ''));
      const by = h('span', 'lv-by');
      if (s.asked && s.fans) by.append(h('strong', '', people(s.fans)), h('span', '', names(s.names || [], s.fans)));
      else if (s.asked) by.append(h('span', '', 'Your pick'));
      if (s.start != null) by.append(h('span', 'lv-time', span(s.start, s.end)));
      if (by.childNodes.length) words.append(by);
      const st = strip(s);
      if (st) words.append(st);
      const key1 = (b, k) => { b.dataset.k = `${k}:${s.id}`; return b; };
      keys.append(key1(button('Play', 'lv-play', () => play(s), `Play ${s.title}`), 'play'));
      if (i) keys.append(key1(button('Next', '', () => putNext(s), `Put ${s.title} next`), 'pin'));
      keys.append(key1(button('✕', 'lv-x', () => drop(s), `Take ${s.title} off`), 'drop'));
      li.append(h('span', 'lv-n', String(i + 1)), cover(s), words, keys);
      return li;
    }
    function drawLine() {
      const was = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k : null;
      const waiting = room.songs.filter(s => s.asked).length + room.more;
      lineTitle.textContent = waiting ? `In line: ${waiting}` : room.from === 'list' && room.songs.length ? 'Your list' : 'In line';
      orderPick.hidden = waiting < 2;
      orderPick.put(room.order);
      line.replaceChildren(...room.songs.slice(0, 200).map(lineRow));
      if (was) { const b = [...line.querySelectorAll('[data-k]')].find(x => x.dataset.k === was); if (b) b.focus({ preventScroll: true }); }
      lineMore.hidden = !room.more && !!room.songs.length;
      lineMore.textContent = room.more ? `And ${room.more} more behind them.` : 'Songs show up here as people send them.';
    }
    function drawPlayed() {
      const songs = room.played;
      playedBox.hidden = !songs.length;
      if (!songs.length) return;
      const kept1 = songs.filter(s => s.kept), pick = kept1.length ? kept1 : songs, list = h('ul', 'lv-songs');
      const made = anchor(kept1.length ? `Make a playlist of the ${kept1.length} you kept` : 'Make a playlist of these', '/playlist/' + pick.slice().reverse().map(s => `${s.id}$${s.start || 0}${s.end ? '-' + s.end : ''}`).join(','), 'lv-btn');
      made.target = '_blank';
      for (const s of songs) {
        const li = h('li'), words = h('div', 'lv-words'), by = h('span', 'lv-by');
        words.append(h('span', 'lv-t', s.title), h('span', 'lv-a', s.artist || ''));
        if (s.votes && s.votes[0] + s.votes[1]) by.append(h('strong', '', `${Math.round(s.votes[0] / (s.votes[0] + s.votes[1]) * 100)}% W`), h('span', '', `${s.votes[0] + s.votes[1]} votes`));
        else if (s.fans) by.append(h('span', '', people(s.fans)));
        if (by.childNodes.length) words.append(by);
        const starred = set(button(s.kept ? '★' : '☆', 'lv-star', () => star(s.id), s.kept ? `Don’t keep ${s.title}` : `Keep ${s.title}`), { 'aria-pressed': String(s.kept) });
        li.append(starred, words, button('Put back', 'lv-link', () => act({ do: 'back', track: s.id })));
        list.append(li);
      }
      const keys = h('div', 'lv-keys');
      keys.append(made, copier('Copy as a table', '', table));
      playedBox.replaceChildren(h('h3', '', `Played: ${room.playedAll}`), keys, list);
    }
    // For a spreadsheet: every song, how many people asked, the part most of them picked, how it went
    function table() {
      const rows = [['Song', 'Artist', 'People', 'Starts', 'Ends', 'Asked for by', 'Played', 'Kept', 'W', 'L', 'Link']];
      const cell = v => String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' ').replace(/^(?=[=+\-@])/, "'");
      for (const [list, played] of [[room.played.slice().reverse(), 'yes'], [room.songs, '']]) {
        for (const s of list) rows.push([s.title, s.artist, s.fans, s.start == null ? '' : formatTime(s.start), s.end == null ? '' : formatTime(s.end), names(s.names || [], s.fans), played, s.kept ? 'yes' : '',
          s.votes ? s.votes[0] : '', s.votes ? s.votes[1] : '', `https://open.spotify.com/track/${s.id}`]);
      }
      return rows.map(r => r.map(cell).join('\t')).join('\n');
    }
    function draw() {
      document.title = `${room.title} – Spotiky Live`;
      title.textContent = room.title;
      if (document.activeElement !== nameBox) nameBox.value = room.title;
      takes.textContent = room.open ? 'Taking songs' : 'Closed';
      set(takes, { role: 'switch', 'aria-checked': String(!!room.open), title: room.open ? 'Press to stop taking songs' : 'Press to take songs again', 'aria-label': 'Taking songs' });
      root.classList.toggle('empty', !room.songs.length && !room.played.length);
      soundPick.put(settings.sound);
      perPick.put(room.per);
      clipPick.put(room.clip || '');
      skipPick.put(room.skips || 0);
      lengthRow.hidden = settings.sound !== 'here';
      for (const b of [autoBox, showNames, showNext, votesBox]) b.show();
      showInk();
      drawNow(); drawNext(); drawLine(); drawPlayed(); drawDecks(); drawNet();
      listen();
      clearTimeout(cueing);
      cueing = setTimeout(cue, 1200);
    }
    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target, typing = t && (t.matches('input, textarea, select') || t.isContentEditable), k = e.key;
      if (typing) return;
      if (k === '/' || k === 'k' || k === 'K') { e.preventDefault(); quick.input.focus(); }
      else if (k === ' ' && !(t && t.closest('button, a, summary'))) { e.preventDefault(); pauseOrGo(); }
      else if (k === 'n' || k === 'N' || k === 'ArrowRight' && !(t && t.closest('[role="radiogroup"]'))) { e.preventDefault(); playNext(); }
      else if ((k === 's' || k === 'S') && on) star(on.song.id);
      else if (/^[1-9]$/.test(k) && room.songs[k - 1]) play(room.songs[k - 1]);
    });
    if (settings.sound === 'here') makeDecks();
    putCovers();
    draw();
    warm();
    polls = setTimeout(news, POLL_MS);
    // Opened in one tap from a list (?start=1): the first song starts by itself. A browser that wants a
    // tap on this page first leaves it to Play it, which is right there.
    if (query.get('start') === '1') {
      history.replaceState(null, '', location.pathname + location.hash);
      if (settings.sound === 'here' && !on && upNow()) playNext();
    }
  }

  // ---- /live/<code>/screen: what's on, for a stage, a TV or OBS ------------------------------------------
  // Each song gets a poster: its title as large as it goes, in that song's color. The next one slides
  // over it. Before the first song, and when nothing is on, the room's own poster asks for songs.
  async function screenPage() {
    liveKind = 'screen';
    const obs = query.has('obs'), dark = query.has('dark');
    document.body.className = obs ? 'lv-obs-body' : 'lv-screen-body';
    root.className = obs ? 'lv-obs' : 'lv-screen';
    let room = null, asked = '', sheet = null, news = '', newsTimer = null, chat = null, reading = '', fans = null, gone = false;
    const votes = ballot(), voted = calmly(() => drawVotes());
    stayAwake();

    let seenAt = Date.now();
    setInterval(() => { if (room && room.startAt && !room.now) words(); }, 1000);
    function put(next) {
      const before = room, on = next.now ? `${next.now.id}@${next.now.at}` : '';
      room = next;
      seenAt = Date.now();
      document.title = room.title;
      // who just asked for something, for a few seconds: people see their name go up
      const count = new Map(room.songs.filter(s => s.asked).map(s => [s.id, s]));
      if (before && fans) {
        const fresh = [...count.values()].filter(s => s.fans > (fans.get(s.id) || 0)).pop();
        if (fresh) tellNews(fresh);
      }
      fans = new Map([...count].map(([id, s]) => [id, s.fans]));
      if ((room.chat && room.votes ? room.chat : '') !== reading) {
        if (chat) chat.stop();
        reading = room.chat && room.votes ? room.chat : '';
        chat = reading ? readChat(reading, m => { if (room.now && votes.hear(m)) voted(); }, () => {}) : null;
      }
      const key = `${on}|${room.title}|${room.color}`;
      if (key !== asked) {
        if (!before || on !== (before.now ? `${before.now.id}@${before.now.at}` : '')) votes.clear();
        asked = key;
        show();
      } else words();
    }
    function tellNews(song) {
      const who = room.names && (song.names || []).length ? song.names[song.names.length - 1] : '';
      news = who ? tt('{0} asks for {1}', who, song.title) : tt('Someone asks for {0}', song.title);
      clearTimeout(newsTimer);
      newsTimer = setTimeout(() => { news = ''; words(); }, 7000);
      words();
    }
    // A new poster over the one that's up
    function show() {
      const was = sheet, on = room.now;
      const node = h('section', 'lv-sheet' + (on ? '' : ' idle')), big = h('div', 'lv-big'), foot = h('div', 'lv-sheet-foot'), text = h('div', 'lv-sheet-words'), link = h('p', 'lv-sheet-link');
      sheet = { node, big, title: h('h1', 'lv-poster-title'), artist: on ? h('p', 'lv-sheet-artist', on.artist || '') : null, by: h('p', 'lv-sheet-by'), more: h('p', 'lv-sheet-more'),
        votes: h('div', 'lv-sheet-votes'), send: h('div', 'lv-sheet-send'), text: on ? posterTitle(on.title) : room.title };
      let color = room.color == null ? colorOf(on ? on.id : CODE) : room.color;
      if (room.color == null && was && was.color === color) color = (color + 5) % POSTERS.length;   // a new song is a new color
      sheet.color = paint(node, color, dark && !obs);
      link.append(h('strong', '', tt('Send a song')), ' ', h('span', '', shown(roomLink(CODE))));
      if (!obs) sheet.send.append(roomQr(CODE));
      sheet.send.append(link);
      big.append(sheet.title);
      if (on) {
        big.append(sheet.artist);
        text.append(sheet.votes, sheet.by, sheet.more);
        foot.append(cover(on, 'lv-sheet-cover'), text, sheet.send);
      } else {
        text.append(sheet.by, sheet.more);
        foot.append(sheet.send, text);
      }
      node.append(big, foot);
      root.append(node);
      words();
      fit();
      if (!was) return;
      if (calm || obs) was.node.remove();
      else node.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.16, 1, .3, 1)' }).finished.finally(() => was.node.remove());
    }
    function fit() {
      if (!sheet) return;
      if (obs) { sheet.title.textContent = sheet.text; return; }
      sheet.title.style.fontSize = '10px';
      poster(sheet.title, sheet.text, Math.max(60, sheet.big.clientHeight - (sheet.artist ? sheet.artist.offsetHeight + 8 : 0)), innerWidth > innerHeight ? 4 : 6);
    }
    function words() {
      if (!sheet) return;
      const on = room.now, next = room.songs[0];
      const count = room.songs.filter(s => s.asked).length + room.more;
      const left = !on && room.startAt && !room.playedAll ? room.startAt - (Date.now() + (room.time ? room.time - seenAt : 0)) : 0;
      sheet.by.textContent = on ? askedBy(room.names ? on : { fans: on.fans }) : left > 0 ? tt('The party starts in {0}', untilText(left))
        : !room.open ? tt('This room isn’t taking songs right now.') : count ? (count === 1 ? tt('1 song in line') : tt('{0} songs in line', count)) : '';
      sheet.more.textContent = news || (on && room.skips && on.skips && !on.veto ? tt('{0} of {1} want to skip it.', on.skips, room.skips) : '')
        || (on && room.next && next ? tt('Next: {0}', [posterTitle(next.title), next.artist].filter(Boolean).join(', ')) : '');
      sheet.send.hidden = !room.open;
      drawVotes();
    }
    function drawVotes() {
      if (!sheet) return;
      const [w, l] = votes.count(), some = w + l >= 3 && room.votes;
      sheet.votes.hidden = !some;
      if (!some) return;
      const share = Math.round(w / (w + l) * 100);
      if (!sheet.votes.firstChild) { const bar = h('div', 'lv-sheet-bar'); bar.append(h('i')); sheet.votes.append(h('strong'), bar); }
      sheet.votes.firstChild.textContent = share >= 50 ? `${share}% W` : `${100 - share}% L`;
      sheet.votes.querySelector('i').style.width = share + '%';
    }

    // asks every few seconds; a connection that drops leaves the last poster up
    let quietFor = 0, timer = null;
    async function look() {
      clearTimeout(timer);
      const r = await getWorker(`/live/room?code=${encodeURIComponent(CODE)}${room ? '&rev=' + room.rev : ''}`);
      if (r.status === 404) {
        gone = true;
        document.body.className = '';
        if (chat) chat.stop();
        return gonePage();
      }
      if (r.ok && !r.data.same) { quietFor = 0; put(r.data); } else quietFor += POLL_MS;
      timer = setTimeout(look, !room ? 2000 : quietFor > 30 * 60000 ? 30000 : quietFor > 5 * 60000 ? 10000 : POLL_MS);
    }
    for (const e of ['visibilitychange', 'online']) (e === 'online' ? window : document).addEventListener(e, () => { if (!gone && document.visibilityState === 'visible') look(); });
    let sizing = null;
    addEventListener('resize', () => { clearTimeout(sizing); sizing = setTimeout(fit, 80); });
    await typeReady;
    await look();
    // a click makes it fill the display, for a TV or a projector
    if (!obs && root.requestFullscreen) root.addEventListener('dblclick', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); });
  }

  // ---- How it looks --------------------------------------------------------------------------------------
  // The posters are the loud part. Everything around them stays as plain as the rest of the site.
  const CSS = `
  body.lv-wide { max-width: 1120px; }
  .lv { --line: #2c2c2c; --panel: #1b1b1b; --soft: #b3b3b3; margin-top: 10px; }
  .lv h2, .lv h3, .lv p, .lv ul, .lv ol { margin: 0; }
  .lv ul, .lv ol { list-style: none; padding: 0; }
  .lv button, .lv .lv-btn { width: auto; margin: 0; padding: 9px 14px; border-radius: 8px; background: #2a2a2a; color: #fff; font-family: inherit; font-size: 0.9rem; font-weight: 600; line-height: 1.2; text-decoration: none; display: inline-block; }
  .lv button:hover, .lv .lv-btn:hover { background: #3a3a3a; }
  .lv button:disabled { opacity: 0.45; cursor: default; }
  .lv button:focus-visible, .lv a:focus-visible, .lv summary:focus-visible, .lv input:focus-visible { outline: 2px solid #1DB954; outline-offset: 2px; }
  .lv input { margin: 0; }
  .lv .lv-go { background: #1DB954; color: #06140b; padding: 13px 20px; font-size: 1rem; font-weight: 700; }
  .lv .lv-go:hover { background: #1ed760; }
  .lv .lv-link { background: none; padding: 6px 4px; color: #1DB954; }
  .lv .lv-link:hover { background: none; color: #1ed760; text-decoration: underline; }
  .lv a { color: #1DB954; }
  .lv-label { display: block; margin: 0 0 7px; color: #fff; font-size: 0.95rem; font-weight: 600; }
  .lv-small { color: var(--soft); font-size: 0.87rem; line-height: 1.5; }
  .lv-alert { background: #33240c; color: #ffdf9e; border-radius: 8px; padding: 11px 14px; margin: 14px 0 !important; font-size: 0.92rem; }
  .lv-field-says { color: #ff9d8a; font-size: 0.88rem; margin: 7px 0 0 !important; }
  .lv-poster-title, .lv-headline { font-family: Archivo, system-ui, sans-serif; font-weight: 800; letter-spacing: -0.02em; line-height: ${LINE}; }
  .lv-poster-title { position: relative; overflow: hidden; padding-bottom: ${TAIL}em; }
  .lv-row { display: block; white-space: nowrap; }
  .lv-ruler { position: absolute; left: 0; top: 0; visibility: hidden; white-space: pre; font-size: 100px; letter-spacing: -0.02em; }
  .lv-choice { display: flex; flex-wrap: wrap; gap: 3px; width: fit-content; max-width: 100%; padding: 3px; border-radius: 10px; background: #242424; }
  .lv .lv-choice button { flex: 0 1 auto; padding: 9px 13px; border-radius: 7px; background: none; color: #d0d0d0; }
  .lv .lv-choice button:hover { color: #fff; }
  .lv .lv-choice button[aria-checked="true"] { background: #fff; color: #121212; }
  .lv-cover { flex: none; width: 44px; height: 44px; border-radius: 4px; background: #2c2c2c; object-fit: contain; }
  .lv-cover.round { border-radius: 50%; object-fit: cover; }
  .lv-words { flex: 1; min-width: 0; }
  .lv-t, .lv-a { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lv-t { color: #fff; font-size: 0.98rem; font-weight: 600; line-height: 1.35; }
  .lv-a { color: var(--soft); font-size: 0.87rem; line-height: 1.35; font-weight: 400; }
  .lv-by { display: flex; flex-wrap: wrap; gap: 0 10px; color: var(--soft); font-size: 0.84rem; line-height: 1.45; }
  .lv-by strong { color: #fff; font-weight: 600; }
  .lv-time, .lv-len, .lv-clock { font-variant-numeric: tabular-nums; }
  .lv-ear { min-height: 80px; border-radius: 12px; overflow: hidden; background: #181818; }
  .lv-ear.is-empty { min-height: 0; height: 0; margin: 0 !important; }
  .lv-ear iframe { display: block; }

  /* a box to type a song in, and what it finds */
  .lv-find { position: relative; }
  .lv-find input { width: 100%; padding: 13px 14px; }
  .lv-found { position: absolute; z-index: 20; left: 0; right: 0; top: calc(100% + 4px); max-height: min(60vh, 430px); overflow-y: auto; padding: 5px !important; border-radius: 10px; background: #2a2a2a; box-shadow: 0 14px 40px rgba(0, 0, 0, 0.6); }
  .lv-find > input + .lv-found { top: 52px; }
  .lv-found li { display: flex; align-items: center; gap: 11px; padding: 7px 8px; border-radius: 7px; cursor: pointer; }
  .lv-found li:hover { background: #333; }
  .lv-found li[aria-selected="true"] { background: #3d3d3d; }
  .lv-found .lv-len { color: var(--soft); font-size: 0.84rem; }
  .lv-found .lv-second { flex: none; padding: 7px 11px; border-radius: 8px; background: #4a4a4a; font-size: 0.82rem; font-weight: 600; }
  .lv-found .lv-second:hover { background: #5a5a5a; }
  .lv-news { padding: 8px 2px 0; color: var(--soft); font-size: 0.9rem; }

  /* /live */
  .lv-home { margin-top: 22px; }
  .lv-headline { font-size: clamp(2.2rem, 9.6vw, 3.5rem); font-stretch: 86%; line-height: 0.98; }
  .lv-lede { max-width: 58ch; margin: 16px 0 0 !important; color: #d6d6d6; font-size: 1.05rem; }
  .lv-home .lv-cols { display: grid; grid-template-columns: minmax(0, 1fr); gap: 30px; margin: 0 0 44px; }
  .lv-field { margin: 0 0 22px; }
  .lv-about { max-width: 54ch; margin: 11px 0 0 !important; color: #d6d6d6; font-size: 0.95rem; }
  .lv-home .lv-list { margin-top: 10px; }
  .lv-form .lv-go { width: 100%; }
  .lv-form > .lv-small { margin-top: 12px; }
  .lv-stage { display: flex; flex-direction: column; justify-content: space-between; aspect-ratio: 16 / 10; padding: 5%; border-radius: 10px; background: var(--ground); color: var(--ink); overflow: hidden; }
  .lv-stage-foot { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; }
  .lv-stage-foot strong, .lv-stage-foot span { display: block; font-family: Archivo, system-ui, sans-serif; font-size: 1.05rem; line-height: 1.3; }
  .lv-stage-foot span { font-weight: 500; }
  .lv-stage-foot .lv-qr { width: 24%; }
  .lv-qr { flex: none; background: #fff; border-radius: 6px; overflow: hidden; line-height: 0; }
  .lv-qr svg { display: block; width: 100%; height: auto; }
  .lv-home .lv-side > * + * { margin-top: 30px; }
  .lv-home h3 { font-size: 1.05rem; margin: 0 0 8px; }
  .lv-mine li { display: flex; justify-content: space-between; gap: 14px; padding: 9px 0; border-top: 1px solid var(--line); }
  .lv-mine a { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; text-decoration: none; }
  .lv-mine span { color: var(--soft); font-variant-numeric: tabular-nums; }
  .lv-join-row { display: flex; gap: 8px; }
  .lv-join-row input { flex: 1; min-width: 0; }
  .lv-note { color: #d6d6d6; font-size: 0.95rem; }
  .lv-note p + p { margin-top: 10px !important; }

  /* sending a song */
  .lv-ticket { padding: 18px 18px 16px; border-radius: 10px; background: var(--ground); color: var(--ink); }
  .lv-on { display: flex; align-items: center; gap: 11px; margin: 14px 0 0 !important; font-weight: 600; font-size: 0.95rem; line-height: 1.35; }
  .lv-on .lv-cover { width: 40px; height: 40px; }
  .lv-on { flex-wrap: wrap; }
  .lv-skip { flex-basis: 100%; display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
  .lv-skip[hidden] { display: none; }
  .lv .lv-skip button { background: var(--ink); color: var(--ground); border: 0; padding: 10px 16px; }
  .lv .lv-skip button:hover { background: var(--ink); filter: brightness(1.08); }
  .lv-skip .lv-small { color: inherit; opacity: 0.88; }
  .lv-starts { font-size: 1.15rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .lv-done { margin: 14px 0 0 !important; padding: 11px 14px; border-radius: 8px; background: #12331f; color: #bdf5cf; font-size: 0.95rem; }
  .lv-done.bad { background: #3a1d18; color: #ffc4b8; }
  .lv-preview { margin: 0 0 12px !important; color: var(--soft); font-size: 0.9rem; }
  .lv-fan h3 { margin: 24px 0 9px; font-size: 1.05rem; }
  .lv-fan > input { width: 100%; margin-bottom: 8px; }
  .lv-songs li { display: flex; align-items: center; gap: 11px; padding: 9px 0; border-top: 1px solid var(--line); }
  .lv-songs li:first-child { border-top: 0; }
  .lv .lv-name { display: block; width: 100%; padding: 0; background: none; text-align: left; font-weight: 400; }
  .lv .lv-name:hover { background: none; }
  @media (hover: hover) { .lv .lv-name:hover .lv-t { text-decoration: underline; } }
  .lv .lv-ask { flex: none; border: 1px solid #1DB954; background: none; color: #1DB954; }
  .lv .lv-ask:hover { background: #1DB954; color: #06140b; }
  .lv-mine-mark { flex: none; max-width: 92px; color: #8fe0a9; font-size: 0.82rem; line-height: 1.3; text-align: right; }
  .lv-card { margin: 16px 0 0; padding: 14px; border-radius: 10px; background: #1f1f1f; outline: none; }
  .lv-card-top { display: flex; align-items: center; gap: 12px; }
  .lv-card-top .lv-cover { width: 56px; height: 56px; }
  .lv-card-top h3 { margin: 0; font-size: 1.1rem; }
  .lv .lv-x { padding: 8px 11px; background: none; color: var(--soft); }
  .lv .lv-x:hover { background: #333; color: #fff; }
  .lv-card .lv-small { margin: 12px 0 0; }
  .lv-card input[type="range"] { -webkit-appearance: none; appearance: none; display: block; width: 100%; height: 34px; margin: 10px 0 0; padding: 0; background: none; cursor: pointer; }
  .lv-card input[type="range"]::-webkit-slider-runnable-track { height: 14px; border-radius: 7px; background: linear-gradient(90deg, #3a3a3a var(--a), #1DB954 var(--a), #1DB954 var(--b), #3a3a3a var(--b)); }
  .lv-card input[type="range"]::-moz-range-track { height: 14px; border-radius: 7px; background: linear-gradient(90deg, #3a3a3a var(--a), #1DB954 var(--a), #1DB954 var(--b), #3a3a3a var(--b)); }
  .lv-card input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; width: 26px; height: 26px; margin-top: -6px; border: 0; border-radius: 50%; background: #fff; box-shadow: 0 1px 6px rgba(0, 0, 0, 0.5); }
  .lv-card input[type="range"]::-moz-range-thumb { width: 26px; height: 26px; border: 0; border-radius: 50%; background: #fff; box-shadow: 0 1px 6px rgba(0, 0, 0, 0.5); }
  .lv-marks { position: relative; height: 5px; margin: 0 0 4px; }
  .lv-marks i { position: absolute; top: 0; height: 5px; border-radius: 3px; background: #f2b632; }
  .lv-times { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; margin: 10px 0 0; }
  .lv-time-box { margin: 0; color: var(--soft); }
  .lv-time-box span { display: block; margin-bottom: 4px; font-size: 0.85rem; }
  .lv .lv-time-box input { width: 80px; padding: 10px; text-align: center; font-variant-numeric: tabular-nums; }
  .lv .lv-listen { padding: 12px 16px; }
  .lv-card .lv-ear { margin: 12px 0 0; }
  .lv-card .lv-label { margin-top: 18px; }
  .lv-card .lv-label + input { width: 100%; }
  .lv-card .lv-go { width: 100%; margin-top: 14px; }
  .lv-played { margin-top: 24px; }
  .lv-played summary, .lv-share summary { cursor: pointer; font-weight: 600; font-size: 0.95rem; padding: 6px 0; }
  .lv-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 20px; margin: 26px 0 0 !important; padding-top: 14px; border-top: 1px solid var(--line); font-size: 0.9rem; font-weight: 600; }
  .lv-foot a { text-decoration: none; }
  .lv-gone { padding: 30px 0; }
  .lv-gone p { margin: 10px 0 20px !important; color: var(--soft); }

  /* the host's controls */
  .lv-host h3 { font-size: 1.05rem; }
  .lv-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
  .lv-room-title { flex: 1 1 260px; min-width: 0; font-family: Archivo, system-ui, sans-serif; font-weight: 800; font-stretch: 88%; font-size: 1.6rem; line-height: 1.15; }
  .lv-does { display: flex; flex-wrap: wrap; gap: 8px; }
  .lv .lv-switch::before { content: ""; display: inline-block; width: 9px; height: 9px; margin-right: 8px; border-radius: 50%; background: #8a8a8a; }
  .lv .lv-switch[aria-checked="true"]::before { background: #1DB954; }
  .lv-net { order: 9; flex: 1 1 100%; color: #ffdf9e; font-size: 0.9rem; }
  .lv-panel { margin: 14px 0 0; padding: 20px; border-radius: 12px; background: var(--panel); }
  .lv-panel-cols { display: grid; gap: 0 40px; }
  .lv-panel input:not([type]), .lv-panel input[type="text"] { width: 100%; }
  .lv-panel .lv-field > .lv-small { margin-top: 9px; }
  .lv-panel .lv-field:last-child { margin-bottom: 0; }
  .lv .lv-check { display: flex; align-items: center; gap: 11px; padding: 7px 0; background: none; font-weight: 500; font-size: 0.95rem; text-align: left; }
  .lv .lv-check:hover { background: none; }
  .lv-check i { flex: none; position: relative; width: 38px; height: 22px; border-radius: 11px; background: #4a4a4a; transition: background 0.15s; }
  .lv-check i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform 0.15s; }
  .lv-check[aria-checked="true"] i { background: #1DB954; }
  .lv-check[aria-checked="true"] i::after { transform: translateX(16px); }
  .lv-inks { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .lv .lv-inks button { min-width: 36px; height: 36px; padding: 0; font-family: Archivo, system-ui, sans-serif; font-weight: 800; }
  .lv .lv-inks .mixed { padding: 0 13px; font-family: inherit; font-size: 0.88rem; font-weight: 600; }
  .lv-inks button[aria-checked="true"] { box-shadow: 0 0 0 2px #121212, 0 0 0 4px #fff; }
  .lv-chat-log { margin-top: 8px !important; color: var(--soft); font-size: 0.87rem; }
  .lv-decks { display: grid; gap: 12px; margin: 16px 0 0; }
  .lv-deck { padding: 16px; border-radius: 12px; background: var(--panel); min-width: 0; }
  .lv-deck.now { background: #143420; }
  .lv-deck.now.idle, .lv-deck.next.idle { background: var(--panel); }
  .lv-state { color: var(--soft); font-size: 0.88rem; font-weight: 600; }
  .lv-deck.now:not(.idle) .lv-state { color: #8fe0a9; }
  .lv-deck-row { display: flex; gap: 14px; align-items: center; margin: 8px 0 12px; min-height: 64px; }
  .lv-art .lv-cover { display: block; width: 72px; height: 72px; }
  .lv-deck-words { min-width: 0; flex: 1; }
  .lv-deck h3 { font-family: Archivo, system-ui, sans-serif; font-stretch: 92%; font-weight: 800; font-size: 1.45rem; line-height: 1.12; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .lv-deck.next h3 { font-size: 1.15rem; }
  .lv-deck .lv-by { display: block; margin-top: 3px; }
  .lv-clock { display: flex; align-items: center; gap: 10px; margin: 0 0 12px; font-size: 0.88rem; }
  .lv-clock-bar { flex: 1; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.16); overflow: hidden; }
  .lv-clock-bar i { display: block; height: 100%; width: 0; background: #1DB954; }
  .lv-votes { margin: 0 0 12px !important; font-weight: 600; font-size: 0.95rem; }
  .lv-keys { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .lv-star[aria-pressed="true"] { color: #f2c14e !important; }
  .lv-quick { margin: 14px 0 0; }
  .lv-quick input { padding: 15px 16px; font-size: 1.05rem; }
  .lv-quick > input + .lv-found { top: 58px; }
  .lv-host .lv-cols { display: grid; gap: 30px; margin: 24px 0 0; }
  .lv-host .lv-side { min-width: 0; }
  .lv-line { min-width: 0; }
  .lv-line-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; min-height: 42px; }
  .lv-line-head .lv-choice button { padding: 6px 11px; font-size: 0.84rem; }
  .lv-notes { padding: 9px 13px; margin: 8px 0 !important; border-radius: 8px; background: #262626; font-size: 0.92rem; }
  .lv-notes button { margin-left: 6px !important; }
  .lv-notes.bad { background: #3a1d18; color: #ffc4b8; }
  .lv-queue li { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--line); }
  .lv-queue li:first-child { border-top: 0; }
  .lv-n { flex: none; width: 1.6em; color: var(--soft); font-size: 0.9rem; font-variant-numeric: tabular-nums; text-align: right; }
  .lv-queue .pinned .lv-n { color: #1DB954; font-weight: 700; }
  .lv-row-keys { flex: none; display: flex; gap: 6px; }
  .lv .lv-row-keys button { padding: 9px 12px; font-size: 0.86rem; }
  .lv .lv-play { color: #1ed760; }
  .lv-strip { position: relative; height: 12px; margin: 6px 0 2px; border-radius: 3px; background: #2a2a2a; }
  .lv .lv-strip button { position: absolute; top: 0; height: 12px; min-width: 6px; padding: 0; border-radius: 3px; background: #f2b632; }
  .lv-share { padding: 16px; border-radius: 12px; background: var(--panel); }
  .lv-share > .lv-qr { width: min(100%, 210px); margin: 12px 0; }
  .lv-share .lv-link-text { margin: 0 0 12px !important; font-size: 1.1rem; font-weight: 700; overflow-wrap: anywhere; }
  .lv-share details { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--line); }
  .lv-share details > * + * { margin-top: 8px; }
  .lv-share details .lv-qr { width: 190px; margin-top: 10px; }
  .lv-share details button { margin-top: 10px; }
  .lv-played-box { margin-top: 24px; }
  .lv-played-box .lv-keys { margin: 10px 0 4px; }
  .lv .lv-songs .lv-star { padding: 4px 8px; background: none; font-size: 1.15rem; line-height: 1; color: var(--soft); }
  .lv-hints { margin: 26px 0 0 !important; }
  @media (max-width: 559px) {
    .lv-queue li { flex-wrap: wrap; row-gap: 8px; }
    .lv-queue .lv-n { width: auto; min-width: 1em; }
    .lv-queue .lv-words { flex-basis: calc(100% - 100px); }
    .lv-row-keys { width: 100%; padding-left: 1.6em; }
    .lv .lv-row-keys .lv-play { flex: 1; }
    .lv-form .lv-choice { width: 100%; }
    .lv-form .lv-choice button { flex: 1 1 auto; }
    .lv-form .lv-choice.uses { display: grid; grid-template-columns: 1fr 1fr; }
    .lv-host.empty .lv-side { order: -1; }
  }
  @media (min-width: 700px) {
    .lv-decks { grid-template-columns: 1.35fr 1fr; align-items: stretch; }
    .lv-ear.is-now { order: 3; } .lv-ear.is-next { order: 4; }
    .lv-panel-cols { grid-template-columns: 1fr 1fr; }
  }
  @media (max-width: 699px) {
    .lv-deck.now { order: 1; } .lv-ear.is-now { order: 2; } .lv-deck.next { order: 3; } .lv-ear.is-next { order: 4; }
  }
  @media (min-width: 860px) {
    .lv-home .lv-cols { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 40px 56px; }
    .lv-home .lv-stage { align-self: start; }
    .lv-host .lv-cols { grid-template-columns: minmax(0, 1fr) 300px; gap: 40px; }
  }

  /* the big screen */
  .lv-screen-body { max-width: none; padding: 0; margin: 0; overflow: hidden; background: #000; }
  .lv-screen-body > *:not(#liveView), .lv-obs-body > *:not(#liveView) { display: none !important; }
  .lv-screen { position: fixed; inset: 0; margin: 0; overflow: hidden; background: #000; }
  .lv-screen h1, .lv-screen p, .lv-obs h1, .lv-obs p { margin: 0; }
  .lv-sheet { position: absolute; inset: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: 3vmin; padding: 4.5vmin 5vmin; background: var(--ground); color: var(--ink); font-family: Archivo, system-ui, sans-serif; }
  .lv-big { min-height: 0; min-width: 0; }
  .lv-sheet-artist { margin-top: 8px !important; font-weight: 600; font-size: 5.4vmin; line-height: 1.15; }
  .lv-sheet-foot { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 4vmin; align-items: end; }
  .lv-sheet-cover { display: block; width: 22vmin; height: 22vmin; border-radius: 1vmin; object-fit: contain; }
  .lv-sheet-cover.none { display: none; }
  .lv-sheet-words p { font-size: 3.5vmin; line-height: 1.3; }
  .lv-sheet-by { font-weight: 700; }
  .lv-sheet-more { font-weight: 500; }
  .lv-sheet-send { display: flex; flex-direction: row-reverse; align-items: flex-end; gap: 2.4vmin; }
  .lv-sheet-send .lv-qr { width: 22vmin; border-radius: 1vmin; }
  .lv-sheet-link { display: flex; flex-direction: column; font-size: 3.5vmin; line-height: 1.3; text-align: right; }
  .lv-sheet-link span { font-weight: 500; }
  .lv-sheet.idle .lv-sheet-foot { grid-template-columns: auto minmax(0, 1fr); align-items: end; gap: 5vmin; }
  .lv-sheet.idle .lv-sheet-send { flex-direction: row; align-items: flex-end; gap: 3vmin; }
  .lv-sheet.idle .lv-qr { width: 34vmin; }
  .lv-sheet.idle .lv-sheet-link { font-size: 5.4vmin; text-align: left; }
  .lv-sheet.idle .lv-sheet-words { text-align: right; }
  .lv-sheet-votes { display: flex; align-items: center; gap: 2.4vmin; margin: 0 0 1.6vmin; font-size: 5vmin; font-weight: 800; line-height: 1; }
  .lv-sheet-bar { flex: 1; max-width: 50vmin; height: 2vmin; border: 0.35vmin solid var(--ink); border-radius: 1vmin; overflow: hidden; }
  .lv-sheet-bar i { display: block; height: 100%; background: var(--ink); transition: width 0.4s; }
  @media (max-aspect-ratio: 3 / 2) {
    .lv-sheet-send { flex-direction: column; align-items: flex-end; }
    .lv-sheet-link { font-size: 2.6vmin; }
  }
  @media (orientation: portrait) {
    .lv-sheet { padding: 7vmin 6vmin; }
    .lv-sheet-foot { grid-template-columns: auto minmax(0, 1fr); }
    .lv-sheet-words { grid-row: 1; grid-column: 1 / -1; }
    .lv-sheet-words p { font-size: 4.6vmin; }
    .lv-sheet-cover { width: 30vmin; height: 30vmin; }
    .lv-sheet-send .lv-qr { width: 30vmin; }
    .lv-sheet-artist { font-size: 7vmin; }
    .lv-sheet-link { font-size: 3.6vmin; }
    .lv-sheet.idle .lv-sheet-foot { grid-template-columns: 1fr; }
    .lv-sheet.idle .lv-sheet-words { grid-row: auto; text-align: left; }
    .lv-sheet.idle .lv-sheet-send { flex-direction: column; align-items: flex-start; }
    .lv-sheet.idle .lv-qr { width: 46vmin; }
  }

  /* for OBS: a card on nothing */
  .lv-obs-body { max-width: none; padding: 0; background: transparent; overflow: hidden; }
  html:has(.lv-obs-body) { background: transparent; }
  .lv-obs { position: fixed; left: 0; right: 0; bottom: 0; margin: 0; padding: 14px; font-family: Archivo, system-ui, sans-serif; }
  .lv-obs .lv-sheet { position: static; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; max-width: 760px; padding: 16px 18px; border-radius: 12px; }
  .lv-obs .lv-sheet h1 { font-size: 34px; line-height: 1.05; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .lv-obs .lv-sheet-artist { margin-top: 2px !important; font-size: 20px; }
  .lv-obs .lv-sheet:not(.idle) { grid-template-columns: 132px minmax(0, 1fr); column-gap: 18px; }
  .lv-obs .lv-sheet:not(.idle) .lv-big { grid-column: 2; }
  .lv-obs .lv-sheet-foot, .lv-obs .lv-sheet.idle .lv-sheet-foot { display: contents; }
  .lv-obs .lv-sheet-cover { grid-column: 1; grid-row: 1 / span 3; width: 132px; height: 132px; border-radius: 6px; }
  .lv-obs .lv-sheet:not(.idle):has(.lv-sheet-cover.none) { grid-template-columns: minmax(0, 1fr); }
  .lv-obs .lv-sheet:not(.idle):has(.lv-sheet-cover.none) .lv-big { grid-column: 1; }
  .lv-obs .lv-sheet-words p { font-size: 17px; }
  .lv-obs .lv-sheet.idle .lv-sheet-words { text-align: left; }
  .lv-obs .lv-sheet-send { display: block; }
  .lv-obs .lv-sheet-link, .lv-obs .lv-sheet.idle .lv-sheet-link { display: block; font-size: 17px; text-align: left; }
  .lv-obs .lv-sheet-link strong { margin-right: 8px; }
  .lv-obs .lv-sheet-votes { margin: 0 0 4px; font-size: 22px; gap: 12px; }
  .lv-obs .lv-sheet-bar { max-width: 260px; height: 10px; border-width: 2px; border-radius: 5px; }
  @media (prefers-reduced-motion: reduce) { .lv-check i, .lv-check i::after, .lv-sheet-bar i { transition: none; } }
  `;

  // ---- Which page this is ------------------------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const onParty = /^\/party(\/|$)/i.test(location.pathname), liveLink = document.querySelector(onParty ? '.top-party' : '.top-live');
  if (liveLink && !CODE) liveLink.setAttribute('aria-current', 'page');
  const handed = location.hash.match(/^#host=([A-Za-z0-9_-]{20,100})$/);
  if (onParty) {
    liveKind = 'party';
    window.SpotikyLive = { root, tt, button, anchor, set, cover, choice, poster, paint, colorOf, POSTERS, qrPicture, player, bestPart, keepFor, kept, ROOMS_KEY, wait, NO_NET, typeReady, calm, untilText };
    const add = src => new Promise((done, failed) => { const sc = document.createElement('script'); sc.src = src; sc.onload = done; sc.onerror = failed; document.head.append(sc); });
    add(PARTY_CORE_JS).then(() => add(PARTY_JS)).catch(() => { root.textContent = "Couldn't load this page. Check your connection and reload."; });
  } else if (at[1] === 'none') { root.className = 'lv'; gonePage(); }
  else if (!CODE) homePage();
  else if (at[2]) screenPage();
  else {
    if (handed) {   // the host link: this browser runs the room from now on, and the key leaves the address
      const had = kept(ROOMS_KEY)[CODE];
      keepFor(ROOMS_KEY, CODE, { key: handed[1], at: Date.now(), ...(had ? {} : { sound: 'away' }) });
      history.replaceState(null, '', location.pathname + location.search);
    }
    const key = handed ? handed[1] : (kept(ROOMS_KEY)[CODE] || {}).key;
    if (key && query.get('as') !== 'fan') hostPage(key); else fanPage(!!key);
  }
})();
