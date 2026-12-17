'use strict';
/* photo-viewer.js — tam ekran fotoğraf görüntüleyici ve slayt gösterisi.

   Üst üste duran iki <img> katmanı sırayla çalışır: sıradaki resim gizli katmana yüklenir,
   sonra görünür olur ve diğerinin üzerinde yumuşakça belirir (CSS geçişi). Böylece resimler
   arasında boş ekran ya da ani geçiş olmaz.

   Modül deseni: kod hemen çalışan bir fonksiyonun (IIFE) içindedir. İç durum (state) dışarıdan
   görünmez; dışarıya yalnızca sonda döndürülen fonksiyonlar (open, close, handleKey, isOpen)
   açılır. Diğer dosyalar görüntüleyiciyi "photoViewer" global nesnesiyle kullanır. */

const photoViewer = (() => {
  // index.html'deki görüntüleyici katmanı ve içindeki iki resim katmanı
  const viewerElement = selectElement('#photo-viewer');
  const layers = [selectElement('#photo-layer-a'), selectElement('#photo-layer-b')];

  // Görüntüleyicinin iç durumu
  const state = {
    isOpen: false, // görüntüleyici açık mı
    files: [], // gösterilen resimlerin dosya kayıtları
    index: 0, // şu an gösterilen resmin sırası
    isSlideshow: false, // slayt gösterisi kendiliğinden ilerliyor mu
    slideTimer: 0, // sıradaki resme geçiş zamanlayıcısının kimliği (setTimeout)
    visibleLayer: 0, // iki katmandan hangisinin üstte (görünür) olduğu: 0 ya da 1
  };

  /**
   * Bir katmana, resmi ekranda kaldığı süre boyunca yavaş bir kayma ve yakınlaşma verir
   * ("Ken Burns" efekti). Animasyonun kendisi CSS'tedir (.ken-burns); burada yalnızca süre ve
   * rastgele kayma yönü CSS değişkenleriyle (--kb-dur, --kb-x, --kb-y) verilir.
   * @param {HTMLImageElement} layer efektin uygulanacağı resim katmanı
   */
  function startKenBurns(layer) {
    // -2% ile +2% arasında rastgele bir kayma: her resim farklı yöne süzülsün
    const randomShift = () => `${(Math.random() * 4 - 2).toFixed(1)}%`;
    // Süre, slayt süresinden biraz uzun: hareket geçiş bitene kadar durmasın
    layer.style.setProperty('--kb-dur', `${getSetting('slideshowSeconds') + 1.5}s`);
    layer.style.setProperty('--kb-x', randomShift());
    layer.style.setProperty('--kb-y', randomShift());
    // offsetWidth'i okumak tarayıcıyı yerleşimi hesaplamaya zorlar; böylece sınıf yeniden
    // eklendiğinde animasyon kaldığı yerden değil baştan başlar
    void layer.offsetWidth;
    layer.classList.add('ken-burns');
  }

  /**
   * Slayt gösterisi çalışırken sıradaki resme geçişin geri sayımını (yeniden) başlatır.
   * Önceki zamanlayıcı her durumda iptal edilir; gösteri duraklatıldıysa yenisi kurulmaz.
   */
  function armSlideTimer() {
    clearTimeout(state.slideTimer);
    if (!state.isSlideshow) return;
    state.slideTimer = setTimeout(
      () => showPicture(state.index + 1),
      getSetting('slideshowSeconds') * 1000,
    );
  }

  /**
   * Verilen sıradaki resmi gösterir. Listenin iki ucunda başa / sona sarar: sonuncudan sonra
   * ilk resim, ilkinden önce son resim gelir.
   * @param {number} index gösterilecek resmin sırası (listenin dışında olabilir, sarılır)
   */
  function showPicture(index) {
    const count = state.files.length;
    // (index + count) % count: -1 gibi negatif sıraları da listenin sonuna çevirir
    state.index = (index + count) % count;
    const file = state.files[state.index];

    // Katmanları değiştir: yeni resim şu an gizli olan katmana yüklenir
    state.visibleLayer = state.visibleLayer === 0 ? 1 : 0;
    const incomingLayer = layers[state.visibleLayer];
    const outgoingLayer = layers[state.visibleLayer === 0 ? 1 : 0];
    // Sınıfları sıfırla (önceki Ken Burns animasyonu kalmasın), resmin adresini ve
    // erişilebilirlik için alt metnini (uzantısız dosya adı) yaz
    incomingLayer.className = 'photo-layer';
    incomingLayer.src = mediaSource.urlFor(file);
    incomingLayer.alt = stripExtension(file.name);
    if (getSetting('kenBurns') && state.isSlideshow) startKenBurns(incomingLayer);
    // Yeni katman görünür olur, eski katman CSS geçişiyle kaybolur (çapraz geçiş)
    incomingLayer.classList.add('is-visible');
    outgoingLayer.classList.remove('is-visible');

    // Alt şeritteki ad ve bilgi satırı: "3 of 12 · tarih"
    setCasedText(selectElement('#photo-name'), stripExtension(file.name));
    selectElement('#photo-meta').textContent =
      `${t('{number} of {total}', { number: state.index + 1, total: count })} · ${formatDate(file.mtime)}`;

    // Sıradaki resmi önceden yükle (new Image() ile görünmeden): bir sonraki geçiş beklemeden
    // başlasın. Tarayıcı resmi önbelleğe alır, katmana konunca hemen görünür.
    const followingFile = state.files[(state.index + 1) % count];
    if (followingFile) new Image().src = mediaSource.urlFor(followingFile);
    armSlideTimer();
  }

  /**
   * Görüntüleyiciyi açar.
   * Parametre denetimi: dizi değilse ya da boşsa hiçbir şey yapılmaz (gösterilecek resim yok).
   * @param {object[]} files resim dosyası kayıtları
   * @param {number} startIndex ilk gösterilecek resmin sırası
   * @param {boolean} asSlideshow true ise resimler kendiliğinden ilerler
   */
  function open(files, startIndex, asSlideshow) {
    if (!Array.isArray(files) || files.length === 0) return;
    state.files = files;
    state.isSlideshow = Boolean(asSlideshow);
    state.isOpen = true;
    // hidden niteliğini kaldırmak katmanı görünür yapar; altyazı şeridi her açılışta görünür başlar
    viewerElement.hidden = false;
    viewerElement.classList.remove('caption-hidden');
    showPicture(startIndex);
    updateNowPlayingBar();
    if (asSlideshow) showToast(t('Slide show — Enter to pause, Backspace to stop'), 2200);
  }

  /**
   * Görüntüleyiciyi kapatır: zamanlayıcıyı durdurur, katmanı gizler ve iki resim katmanını da
   * boşaltır (src kaldırılınca tarayıcı resmi bellekten bırakabilir).
   */
  function close() {
    clearTimeout(state.slideTimer);
    state.isOpen = false;
    viewerElement.hidden = true;
    for (const layer of layers) {
      layer.className = 'photo-layer';
      layer.removeAttribute('src');
      layer.alt = '';
    }
    updateNowPlayingBar();
  }

  /**
   * Görüntüleyici açıkken tuşları işler. switch yapısı her tuş adını bir işe bağlar:
   * Geri kapatır, sağ / aşağı sonraki, sol / yukarı önceki resme geçer, Enter / Boşluk
   * gösteriyi duraklatır ya da sürdürür, C ad şeridini gizler, F tam ekran yapar.
   * @param {string} keyName input.js'in verdiği tuş adı
   * @returns {boolean} tuş kullanıldıysa true
   */
  function handleKey(keyName) {
    switch (keyName) {
      case 'back':
        close();
        return true;
      case 'right':
      case 'down':
      case 'pgdn':
        showPicture(state.index + 1);
        return true;
      case 'left':
      case 'up':
      case 'pgup':
        showPicture(state.index - 1);
        return true;
      case 'enter':
      case 'space':
      case 'playpause':
        // gösteriyi aç / kapat ve durumu kısa bir bildirimle söyle
        state.isSlideshow = !state.isSlideshow;
        showToast(t(state.isSlideshow ? 'Slide show' : 'Paused'), 800);
        armSlideTimer();
        return true;
      case 'c':
        viewerElement.classList.toggle('caption-hidden');
        return true;
      case 'f':
        toggleFullscreen();
        return true;
      default:
        return false;
    }
  }

  // Fare ve dokunmatik ekran: resmin sol üçte biri önceki, sağ üçte biri sonraki resme geçer,
  // ortası duraklatır. Tıklanan yer, pencere genişliğine oranlanarak (0 - 1 arası) bulunur.
  viewerElement.addEventListener('click', (event) => {
    const horizontalPosition = event.clientX / window.innerWidth;
    if (horizontalPosition < 0.3) handleKey('left');
    else if (horizontalPosition > 0.7) handleKey('right');
    else handleKey('enter');
  });
  // Kapat düğmesi: stopPropagation, tıklamanın üstteki görüntüleyiciye ulaşıp bir de
  // "ortaya tıklandı, duraklat" olarak işlenmesini engeller
  selectElement('#photo-close-button').addEventListener('click', (event) => {
    event.stopPropagation();
    close();
  });

  // Dışarıya açılan arayüz: yalnızca bu fonksiyonlar başka dosyalardan kullanılabilir
  return { isOpen: () => state.isOpen, open, close, handleKey };
})();
