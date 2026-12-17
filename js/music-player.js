'use strict';
/* music-player.js — müzik çalma.

   İçerik:
     - çalma kuyruğu (queue), karışık çalma (shuffle) ve tekrar (repeat: off / all / one),
     - görselleştirici için frekans (spektrum) verisi (Web Audio API, AnalyserNode),
     - işletim sistemine "şu an çalan" bilgisini veren Media Session,
     - gezinirken ekranda kalan iki denetim: taşıma hapı (transport pill: önceki, oynat,
       sonraki, durdur, ses) ve sayfa altlığındaki küçük "şu an çalıyor" kutusu (inset).
   Müzik ekranları çalmayı buradaki musicPlayer nesnesi üzerinden yönetir. */

/**
 * Çalan parça değiştiğinde ya da çalma durduğunda document üzerinde tetiklenen özel olayın
 * adı. Ekranlar bu olayı dinleyerek kendilerini günceller (ör. "şu an çalıyor" ekranı);
 * böylece musicPlayer hangi ekranların açık olduğunu bilmek zorunda kalmaz.
 */
const TRACK_CHANGE_EVENT = 'music:track';

// Müzik çalar modülü: iç durum IIFE içinde gizlidir, dışarıya "player" nesnesi verilir
const musicPlayer = (() => {
  // index.html'deki gizli <audio> öğesi; bütün müzik bunun üzerinden çalar
  const audio = selectElement('#music-audio');

  // Çalmanın bütün durumu tek nesnede toplanır
  const playback = {
    queue: [], // çalınmak üzere sıraya konan parçalar
    index: -1, // kuyruktaki konum; hiçbir şey çalmıyorsa -1
    shuffle: false, // karışık çalma açık mı
    repeat: 'off', // tekrar kipi: 'off' (yok), 'all' (kuyruğu), 'one' (tek parçayı)
    shuffleOrder: [], // karışık çalmada kuyruk konumlarının çalınma sırası
    audioContext: null, // Web Audio bağlamı (ilk çalışta oluşturulur)
    analyser: null, // frekans çözümleyici düğüm
    frequencyData: null, // çözümleyicinin her karede doldurduğu bayt dizisi
  };

  // Çalan parça; kuyruk boşsa ya da index -1 ise null
  const currentTrack = () => playback.queue[playback.index] || null;
  // Parça değişikliğini TRACK_CHANGE_EVENT olayıyla duyurur
  const announceTrackChange = () => document.dispatchEvent(new CustomEvent(TRACK_CHANGE_EVENT));
  // Kuyruk konumlarının [0, 1, 2, ...] listesini karıştırır (shuffle, utils.js'tedir)
  const newShuffleOrder = () => shuffle(playback.queue.map((_, index) => index));

  /**
   * Müzik ilk kez çaldığında <audio> öğesini bir frekans çözümleyiciye bağlar; böylece
   * görselleştiricinin çizecek verisi olur. Bağlantı zinciri:
   *   <audio> -> MediaElementSource -> AnalyserNode -> hoparlör (destination)
   * Çözümleyici sesi değiştirmez, yalnızca ölçer. Tarayıcıda Web Audio yoksa ya da kurulum
   * başarısız olursa müzik yine çalar; yalnızca görselleştirici boş kalır.
   */
  function ensureAudioGraph() {
    // Zaten kuruluysa: tarayıcı bağlamı askıya aldıysa (autoplay kuralı) yeniden başlat
    if (playback.audioContext) {
      if (playback.audioContext.state === 'suspended') playback.audioContext.resume();
      return;
    }
    try {
      // Eski Safari sürümleri bağlamı webkit önekiyle sunar
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      playback.audioContext = new AudioContextClass();
      const sourceNode = playback.audioContext.createMediaElementSource(audio);
      playback.analyser = playback.audioContext.createAnalyser();
      // fftSize 256 -> 128 frekans kutusu (bin): görselleştirici için yeterli, hafif
      playback.analyser.fftSize = 256;
      // 0-1 arası yumuşatma: çubuklar titremeden, akıcı biçimde inip çıkar
      playback.analyser.smoothingTimeConstant = 0.78;
      sourceNode.connect(playback.analyser);
      playback.analyser.connect(playback.audioContext.destination);
      playback.frequencyData = new Uint8Array(playback.analyser.frequencyBinCount);
    } catch (error) {
      reportProblem('Setting up the visualizer', error);
    }
  }

  /**
   * Kuyruktaki bir konumdaki parçayı çalmaya başlar. Konum uçlardan taşarsa başa / sona
   * sarılır (mod işlemi; eksi değerler için önce kuyruk uzunluğu eklenir).
   * @param {number} queueIndex kuyruk konumu
   */
  function playAt(queueIndex) {
    if (playback.queue.length === 0) return;
    playback.index = (queueIndex + playback.queue.length) % playback.queue.length;
    const track = currentTrack();
    ensureAudioGraph();
    // Kaynak, dosyanın adresi: sunucu kipinde /media/... yolu, yerel kipte blob: adresi
    audio.src = mediaSource.urlFor(track.file);
    playMedia(audio, track.title);

    // Kapak resmi parça başına bir kez, arka planda aranır. undefined = hiç aranmadı;
    // null = aranıyor ya da bulunamadı. Arama bitince parça hâlâ çalıyorsa ekranlar
    // ve Media Session kapakla güncellenir.
    if (track.coverUrl === undefined) {
      track.coverUrl = null;
      mediaSource
        .coverUrl(track.file)
        .then((coverUrl) => {
          track.coverUrl = coverUrl;
          if (currentTrack() === track) {
            updateMediaSession();
            announceTrackChange();
          }
        })
        .catch((error) => reportProblem(`Reading the cover of ${track.title}`, error));
    }
    updateMediaSession();
    announceTrackChange();
  }

  /**
   * Sıradaki kuyruk konumunu hesaplar. Karar sırası:
   *   1. tek parça tekrarı açıksa aynı parça,
   *   2. karışık çalmada karışık sıradaki bir sonraki / önceki konum; sıra bittiyse ve
   *      kuyruk tekrarı açıksa yeni bir karışık sıra oluşturulup baştan başlanır,
   *   3. normal sırada bir sonraki / önceki konum; uçtan taşarsa kuyruk tekrarı açıksa
   *      başa / sona sarılır, değilse çalma durur.
   * @param {number} direction sonraki parça için 1, önceki için -1
   * @returns {number} kuyruk konumu; çalma durmalıysa -1
   */
  function nextIndex(direction) {
    const queueLength = playback.queue.length;
    if (playback.repeat === 'one') return playback.index;
    if (playback.shuffle) {
      // Çalan parçanın karışık sıradaki yerini bul ve bir adım ilerle / geri git
      const nextPosition = playback.shuffleOrder.indexOf(playback.index) + direction;
      if (nextPosition >= 0 && nextPosition < playback.shuffleOrder.length) {
        return playback.shuffleOrder[nextPosition];
      }
      if (playback.repeat !== 'all') return -1;
      playback.shuffleOrder = newShuffleOrder();
      return playback.shuffleOrder[0];
    }
    const candidate = playback.index + direction;
    if (candidate >= 0 && candidate < queueLength) return candidate;
    return playback.repeat === 'all' ? (candidate + queueLength) % queueLength : -1;
  }

  /**
   * İşletim sistemine ne çaldığını bildirir (Media Session API): klavyedeki medya tuşları,
   * Windows ses kutusu ve telefon kilit ekranı parça adını, sanatçıyı ve kapağı gösterir;
   * oradaki düğmeler de buradaki fonksiyonları çağırır.
   */
  function updateMediaSession() {
    const track = currentTrack();
    // API'yi desteklemeyen tarayıcılarda ya da çalan parça yokken hiçbir şey yapılmaz
    if (!('mediaSession' in navigator) || !track) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: track.coverUrl ? [{ src: track.coverUrl }] : [],
    });
    navigator.mediaSession.setActionHandler('play', () => playMedia(audio));
    navigator.mediaSession.setActionHandler('pause', () => audio.pause());
    navigator.mediaSession.setActionHandler('nexttrack', () => player.next());
    navigator.mediaSession.setActionHandler('previoustrack', () => player.previous());
  }

  // Parça bitince sıradakine geç; sıradaki yoksa (-1) çalma durur ve ekranlara duyurulur
  audio.addEventListener('ended', () => {
    const followingIndex = nextIndex(1);
    if (followingIndex >= 0) {
      playAt(followingIndex);
    } else {
      playback.index = -1;
      announceTrackChange();
    }
  });
  // Oynat / duraklat değişince taşıma hapındaki düğme simgesi güncellenir
  audio.addEventListener('play', () => updateNowPlayingBar());
  audio.addEventListener('pause', () => updateNowPlayingBar());
  audio.addEventListener('error', () => {
    // Durdur'dan sonra src boşaltıldığında da "error" olayı gelir; yalnızca gerçekten bir
    // parça çalarken oluşan hata (ör. bozuk ya da desteklenmeyen dosya) bildirilir
    if (currentTrack()) showToast(t("Can't play this file"));
  });

  // Dışarıya açılan arayüz
  const player = {
    audio,
    playback,
    currentTrack,

    /**
     * Kuyruğu verilen parçalarla değiştirir ve çalmaya başlar.
     * @param {object[]} tracks parça nesneleri ({ title, artist, album, file, ... })
     * @param {number} [startIndex] hangi parçayla başlanacağı
     * @param {boolean} [shuffled] karışık sırayla çal; o zaman startIndex yok sayılır
     */
    playQueue(tracks, startIndex = 0, shuffled = false) {
      // Parametre denetimi: dizi değilse ya da boşsa hiçbir şey yapılmaz
      if (!Array.isArray(tracks) || tracks.length === 0) return;
      playback.queue = tracks;
      playback.shuffle = shuffled;
      playback.shuffleOrder = newShuffleOrder();
      playAt(shuffled ? playback.shuffleOrder[0] : startIndex);
    },

    /**
     * Parçaları, çalanı kesmeden kuyruğun sonuna ekler. Karışık sıra yeni uzunluğa göre
     * yeniden oluşturulur.
     * @param {object[]} tracks eklenecek parçalar
     */
    addToQueue(tracks) {
      playback.queue.push(...tracks);
      playback.shuffleOrder = newShuffleOrder();
    },

    /** Oynat / duraklat. Çalan parça yoksa hiçbir şey yapmaz. */
    togglePlayback() {
      if (!currentTrack()) return;
      if (audio.paused) {
        ensureAudioGraph();
        playMedia(audio);
      } else {
        audio.pause();
      }
    },

    /**
     * Çalmayı tamamen durdurur ve kuyruğu boşaltır. src niteliği kaldırılıp load()
     * çağrılır: tarayıcı dosyayı bırakır (yerel kipte blob belleği de serbest kalabilir).
     */
    stop() {
      playback.index = -1;
      playback.queue = [];
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      announceTrackChange();
    },

    /** Sıradaki parçaya geçer; sıradaki yoksa hiçbir şey yapmaz. */
    next() {
      const followingIndex = nextIndex(1);
      if (followingIndex >= 0) playAt(followingIndex);
    },

    /**
     * Parça 4 saniyeden fazla çaldıysa başa sarar; parçanın başındaysa önceki parçaya geçer
     * (CD çalarlardaki alışılmış davranış).
     */
    previous() {
      if (audio.currentTime > 4) {
        audio.currentTime = 0;
        return;
      }
      const precedingIndex = nextIndex(-1);
      if (precedingIndex >= 0) playAt(precedingIndex);
      else audio.currentTime = 0;
    },

    /**
     * Karışık çalmayı açar ya da kapatır.
     * @param {boolean} enabled açık mı
     */
    setShuffle(enabled) {
      playback.shuffle = Boolean(enabled);
      playback.shuffleOrder = newShuffleOrder();
    },

    /**
     * Tekrar kipini döngüsel değiştirir: off -> all -> one -> off.
     * @returns {string} yeni tekrar kipi
     */
    cycleRepeat() {
      const order = ['off', 'all', 'one'];
      playback.repeat = order[(order.indexOf(playback.repeat) + 1) % order.length];
      return playback.repeat;
    },

    /**
     * Müziğin o anki ses gücünü, görselleştirici için çubuklara bölünmüş olarak verir.
     * @param {number} barCount çubuk sayısı
     * @returns {Float32Array|null} her çubuk için 0-1 arası bir değer; çalmıyorsa null
     */
    readSpectrum(barCount) {
      if (!playback.analyser || audio.paused) return null;
      // Her frekans kutusuna 0-255 arası bir güç değeri yazılır
      playback.analyser.getByteFrequencyData(playback.frequencyData);
      const bars = new Float32Array(barCount);
      // Spektrumun üst %30'u müzikte neredeyse boştur; çubuklar ona ayrılmaz
      const usableBins = Math.floor(playback.frequencyData.length * 0.7);
      for (let bar = 0; bar < barCount; bar++) {
        // Çubuklar tize doğru genişler (1.6 üssü), tıpkı insan kulağının frekansları
        // algılayışı gibi: bas notalar dar, tiz notalar geniş aralıklarla temsil edilir.
        // Her çubuk en az bir kutu içerir (Math.max ile firstBin + 1).
        const firstBin = Math.floor(Math.pow(bar / barCount, 1.6) * usableBins);
        const lastBin = Math.max(
          firstBin + 1,
          Math.floor(Math.pow((bar + 1) / barCount, 1.6) * usableBins),
        );
        // Çubuğun değeri, kapsadığı kutuların en yükseğidir; 255'e bölünerek 0-1 yapılır
        let peak = 0;
        for (let bin = firstBin; bin < lastBin; bin++)
          peak = Math.max(peak, playback.frequencyData[bin]);
        bars[bar] = peak / 255;
      }
      return bars;
    },
  };
  return player;
})();

// ------------------------------------------------- taşıma hapı ve "şu an çalıyor" kutusu

// index.html'deki taşıma hapı, altlıktaki küçük kutu ve kutunun içindeki <canvas>
const transportElement = selectElement('#transport');
const insetElement = selectElement('#now-playing-inset');
const insetSpectrum = selectElement('#inset-spectrum');
// Çizim döngüsünün kimliği; 0 = döngü çalışmıyor
let insetAnimationFrame = 0;

/**
 * Kutudaki sekiz küçük çubuğu çizer; kutu görünür olduğu sürece her ekran karesinde
 * yeniden çağrılır (requestAnimationFrame). Kutu gizlenince döngü kendiliğinden durur,
 * böylece görünmeyen bir şey için işlemci harcanmaz.
 */
function drawInsetSpectrum() {
  if (insetElement.hidden) {
    insetAnimationFrame = 0;
    return;
  }
  const BAR_COUNT = 8;
  // Canvas 2D çizim bağlamı
  const context = insetSpectrum.getContext('2d');
  const levels = musicPlayer.readSpectrum(BAR_COUNT);
  context.clearRect(0, 0, insetSpectrum.width, insetSpectrum.height);
  context.fillStyle = '#B6EE6C';
  for (let bar = 0; bar < BAR_COUNT; bar++) {
    // Duraklatılmışken (levels null) 2 piksellik düz bir çizgi kalır; en fazla 28 piksel
    const barHeight = levels ? levels[bar] * 28 : 2;
    // Canvas'ta y aşağı doğru artar: çubuk alttan yukarı çizilsin diye y = yükseklik - boy
    context.fillRect(bar * 5, insetSpectrum.height - barHeight, 4, barHeight);
  }
  insetAnimationFrame = requestAnimationFrame(drawInsetSpectrum);
}

/**
 * Taşıma hapını ve kutuyu duruma göre gösterir ya da gizler:
 *   - ikisi de çalan bir parça ister,
 *   - ikisi de video oynatıcı ve fotoğraf görüntüleyici açıkken gizlenir,
 *   - kutu ayrıca "şu an çalıyor" ekranında gizlenir (o ekran aynı bilgiyi büyük gösterir).
 * Görünürse kapak, parça adı ve sanatçı DOM'a yazılır, çubuk döngüsü başlatılır.
 */
function updateNowPlayingBar() {
  const track = musicPlayer.currentTrack();
  const coveredByViewer = videoPlayer.isOpen() || photoViewer.isOpen();
  const onNowPlayingScreen = Boolean(currentScreen && currentScreen.isNowPlaying);

  transportElement.hidden = !track || coveredByViewer;
  // Oynat düğmesinin simgesi, çalma durumunun tersini gösterir (çalıyorsa "duraklat")
  setIcon(selectElement('#transport-play'), musicPlayer.audio.paused ? 'play' : 'pause');

  insetElement.hidden = !track || coveredByViewer || onNowPlayingScreen;
  if (insetElement.hidden) return;
  // Kapak yoksa <img> gizlenir (boş resim çerçevesi görünmesin)
  const cover = selectElement('#inset-cover');
  cover.hidden = !track.coverUrl;
  if (track.coverUrl) {
    cover.src = track.coverUrl;
    cover.alt = t('Cover of {name}', { name: track.album });
  }
  selectElement('#inset-title').textContent = track.title;
  selectElement('#inset-artist').textContent = track.artist;
  // Döngü zaten çalışıyorsa ikinci bir döngü başlatılmaz
  if (!insetAnimationFrame) drawInsetSpectrum();
}

// Düğmeler index.html'de yazılıdır; burada her birine bir kez tıklama dinleyicisi bağlanır.
selectElement('#transport-previous').addEventListener('click', () => musicPlayer.previous());
selectElement('#transport-next').addEventListener('click', () => musicPlayer.next());
selectElement('#transport-play').addEventListener('click', () => musicPlayer.togglePlayback());
selectElement('#transport-stop').addEventListener('click', () => musicPlayer.stop());
// Kayıt düğmesi örnek alınan arayüzden kalmadır; TV alıcısı olmadığı için şaka bir ileti
selectElement('#transport-record').addEventListener('click', () =>
  showToast(t('No tuner. This is a web page.')),
);
// Sessize al: yalnızca müzik öğesini etkiler, kayıtlı ses düzeyi değişmez
selectElement('#transport-mute').addEventListener('click', () => {
  musicPlayer.audio.muted = !musicPlayer.audio.muted;
  showToast(t(musicPlayer.audio.muted ? 'Muted' : 'Sound on'), 800);
});
selectElement('#transport-volume-down').addEventListener('click', () => changeVolume(-10));
selectElement('#transport-volume-up').addEventListener('click', () => changeVolume(10));
// Kutuya tıklamak "şu an çalıyor" ekranını açar
insetElement.addEventListener('click', () => openScreen(createNowPlayingScreen()));
