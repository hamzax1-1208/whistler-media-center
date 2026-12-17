'use strict';
/* ui.js — bütün ekranların ortak kullandığı küçük arayüz parçaları.

   Bölümler (her biri aşağıda çizgili bir başlıkla ayrılır):
     - toast:        ekranın altında birkaç saniye görünüp kaybolan kısa bildirim,
     - message box:  Evet / Hayır gibi düğmeli ileti kutusu (Promise ile yanıt bekler),
     - navigation sounds: imleç tıkı, seçim notası, hata vızıltısı ve açılış sesi,
     - starting playback: video / ses oynatmayı güvenle başlatan yardımcı,
     - volume:       müzik ve videonun ortak ses düzeyi (ayarlara kaydedilir),
     - full screen:  tam ekrana girip çıkma.
   Buradaki fonksiyonlar global'dir; diğer dosyalar doğrudan showToast(...) gibi çağırır. */

// ---------------------------------------------------------------- toast (kısa bildirim)

// index.html'deki bildirim kutusu ve onu gizleyecek zamanlayıcının kimliği
const toastElement = selectElement('#toast');
let toastTimer = 0;

/**
 * Ekranın altına yakın kısa bir ileti gösterir ve bir süre sonra gizler.
 * Arka arkaya çağrılırsa önceki zamanlayıcı iptal edilir (clearTimeout); böylece yeni ileti
 * kendi süresinin tamamı boyunca görünür, eskisinin zamanlayıcısı onu erken kapatmaz.
 * @param {string} message gösterilecek metin; boş ya da metin değilse hiçbir şey yapılmaz
 * @param {number} [durationMs] iletinin ekranda kalacağı süre (milisaniye)
 */
function showToast(message, durationMs = 1800) {
  // Parametre denetimi: yalnızca boş olmayan metinler gösterilir
  if (typeof message !== 'string' || message === '') return;
  // textContent kullanılır (innerHTML değil): metin HTML olarak yorumlanmaz, güvenlidir
  toastElement.textContent = message;
  toastElement.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastElement.hidden = true;
  }, durationMs);
}

// ---------------------------------------------------------------- message box (ileti kutusu)

// İleti kutusunun parçaları: karartılmış arka plan, başlık, metin ve düğme satırı
const dialogOverlay = selectElement('#dialog-overlay');
const dialogTitle = selectElement('#dialog-title');
const dialogText = selectElement('#dialog-text');
const dialogButtons = selectElement('#dialog-buttons');

/**
 * Ekrandaki ileti kutusunun durumu; açık kutu yoksa null.
 *   focusedIndex: klavyeyle üzerinde durulan düğmenin sırası,
 *   buttonCount:  düğme sayısı,
 *   finish:       kutuyu kapatıp seçilen düğmenin sırasını geri veren fonksiyon.
 */
let activeDialog = null;

/**
 * Vurguyu klavyenin üzerinde durduğu düğmeye taşır: her düğmeye "is-focused" sınıfı,
 * yalnızca sırası focusedIndex'e eşitse verilir (classList.toggle'ın ikinci parametresi).
 */
function paintDialogFocus() {
  [...dialogButtons.children].forEach((button, index) => {
    button.classList.toggle('is-focused', index === activeDialog.focusedIndex);
  });
}

// Olay yetkilendirme (event delegation): her ileti kutusu yeni düğmeler oluşturur, ama
// dinleyiciler düğmelere tek tek değil, düğme satırına bir kez eklenir. Tıklanan düğmenin
// sırası data-index niteliğinden okunur ve onHover / onClick'e verilir.
delegateItemEvents(dialogButtons, {
  // Fare bir düğmenin üzerine gelince klavye vurgusu da oraya taşınır
  onHover: (index) => {
    if (!activeDialog || activeDialog.focusedIndex === index) return;
    activeDialog.focusedIndex = index;
    paintDialogFocus();
  },
  // Tıklama, o düğmeyi seçer ve kutuyu kapatır
  onClick: (index) => {
    if (activeDialog) activeDialog.finish(index);
  },
});

/**
 * Bir soru sorar ve yanıtı bekler. Promise döndürdüğü için çağıran kod
 * "const index = await showDialog({...})" diye yazabilir; kullanıcı bir düğme seçene kadar
 * o kod bekler, uygulamanın geri kalanı çalışmaya devam eder.
 * @param {object} options seçenekler (nesne yıkımı / destructuring ile alınır)
 * @param {string} options.title kutunun başlığı
 * @param {string} options.text sorunun metni
 * @param {string[]} [options.buttons] düğme yazıları, soldan sağa; varsayılan Yes / No
 * @param {number} [options.defaultIndex] başlangıçta vurgulu olan düğmenin sırası
 * @returns {Promise<number>} seçilen düğmenin sırası; Geri (Back) tuşu sonuncuyu seçer
 */
function showDialog({ title, text, buttons = ['Yes', 'No'], defaultIndex = 0 }) {
  return new Promise((resolve) => {
    // Kutuyu gizleyip durumu sıfırlayan ve Promise'i seçilen sırayla tamamlayan fonksiyon
    const finish = (chosenIndex) => {
      dialogOverlay.hidden = true;
      activeDialog = null;
      resolve(chosenIndex);
    };
    dialogTitle.textContent = title;
    dialogText.textContent = text;
    // Önceki kutunun düğmelerini sil, her yazı için yeni bir <button> oluştur. Düğme yazıları
    // her zaman koddaki sabit sözcüklerdir (Yes, Later ...); bu yüzden burada çevrilir
    dialogButtons.replaceChildren();
    buttons.forEach((label, index) => {
      const button = createElement('button', 'slab dialog-button', t(label));
      button.type = 'button';
      button.dataset.index = String(index);
      dialogButtons.appendChild(button);
    });
    activeDialog = {
      // clamp: geçersiz bir defaultIndex verilse bile sıra 0 ile son düğme arasında kalır
      focusedIndex: clamp(defaultIndex, 0, buttons.length - 1),
      buttonCount: buttons.length,
      finish,
    };
    dialogOverlay.hidden = false;
    paintDialogFocus();
  });
}

/**
 * Ekranda bir ileti kutusu açık mı?
 * @returns {boolean} açık kutu varsa true
 */
function isDialogOpen() {
  return activeDialog !== null;
}

/**
 * İleti kutusu açıkken klavye tuşlarını işler. input.js her tuşu önce buraya sorar; kutu
 * açıksa tuş arkadaki ekrana hiç ulaşmaz.
 * Ok tuşları vurguyu döngüsel taşır: % (mod) işlemi sayesinde son düğmeden sonra ilkine,
 * ilkinden önce sonuncuya geçilir (+ buttonCount, sonucun eksiye düşmemesi içindir).
 * @param {string} keyName input.js'in tuşa verdiği ad ('left', 'enter', 'back' ...)
 * @returns {boolean} bir ileti kutusu açıksa ve tuşu aldıysa true
 */
function handleDialogKey(keyName) {
  if (!activeDialog) return false;
  const { buttonCount } = activeDialog;
  switch (keyName) {
    // Sol / yukarı: bir önceki düğme
    case 'left':
    case 'up':
      activeDialog.focusedIndex = (activeDialog.focusedIndex + buttonCount - 1) % buttonCount;
      break;
    // Sağ / aşağı / Tab: bir sonraki düğme
    case 'right':
    case 'down':
    case 'tab':
      activeDialog.focusedIndex = (activeDialog.focusedIndex + 1) % buttonCount;
      break;
    // Enter / boşluk: vurgulu düğmeyi seç
    case 'enter':
    case 'space':
      activeDialog.finish(activeDialog.focusedIndex);
      return true;
    // Geri: son düğmeyi seç (genellikle "No" ya da "Cancel", yani güvenli seçenek)
    case 'back':
      activeDialog.finish(buttonCount - 1);
      return true;
    // Diğer tuşlar yutulur: kutu açıkken arkadaki ekran tepki vermemeli
    default:
      break;
  }
  paintDialogFocus();
  return true;
}

/**
 * Evet / Hayır sorusu sorar (ör. "Bu klasörü kaldırmak istiyor musunuz?").
 * @param {string} title kutunun başlığı
 * @param {string} text sorunun metni
 * @returns {Promise<boolean>} Yes seçildiyse true, No ya da Geri ise false
 */
async function confirmAction(title, text) {
  const chosenIndex = await showDialog({ title, text });
  return chosenIndex === 0;
}

/**
 * Tek "OK" düğmeli bilgi iletisi gösterir.
 * @param {string} title kutunun başlığı
 * @param {string} text iletinin metni
 * @returns {Promise<number>} kutu kapanınca tamamlanır (her zaman 0)
 */
function showMessage(title, text) {
  return showDialog({ title, text, buttons: ['OK'] });
}

// ---------------------------------------------------------------- navigation sounds (sesler)
// Örnek alınan arayüzde dört ses vardı: her imleç hareketinde bir tık, seçimde bir nota,
// hatada bir vızıltı ve açılışta kısa bir müzik. Whistler bunların kendi ürettiği küçük
// sentezlenmiş sürümleriyle gelir: assets/sounds/ içinde focus.wav, select.wav, error.wav,
// intro.wav. Sesleri değiştirmek için aynı adlı başka dosyalar oraya konabilir.
// Yüklenemeyen bir dosya hatırlanır ve bir daha istenmez (konsolda tekrar tekrar hata çıkmaz).

// Ses modülü: IIFE (hemen çalışan fonksiyon) ile iç değişkenler dışarıdan gizlenir
const uiSounds = (() => {
  const SOUND_NAMES = ['focus', 'select', 'error', 'intro'];
  // Ses adı -> <audio> nesnesi; her dosya bir kez yüklenir, sonra yeniden kullanılır
  const clips = new Map();
  // Dosyası bulunamayan seslerin adları (Set: her ad en çok bir kez bulunur)
  const missingSounds = new Set();

  /**
   * Bir sesin <audio> nesnesini verir; ilk istekte oluşturur ve yüklemeye başlar.
   * Yükleme hatası olursa ("error" olayı, { once: true } ile yalnızca bir kez dinlenir)
   * ses eksikler listesine eklenir.
   * @param {string} soundName ses adı ('focus', 'select', 'error' ya da 'intro')
   * @returns {HTMLAudioElement|null} ses nesnesi; dosyanın olmadığı biliniyorsa null
   */
  function loadClip(soundName) {
    if (missingSounds.has(soundName)) return null;
    if (!clips.has(soundName)) {
      const clip = new Audio(`assets/sounds/${soundName}.wav`);
      // preload 'auto': tarayıcı dosyayı hemen indirsin, ilk çalışta gecikme olmasın
      clip.preload = 'auto';
      clip.addEventListener('error', () => missingSounds.add(soundName), { once: true });
      clips.set(soundName, clip);
    }
    return clips.get(soundName);
  }

  // Dışarıya açılan arayüz
  return {
    /**
     * Dört sesten birini çalar; "Sounds" ayarı kapalıysa ya da dosya yoksa sessiz kalır.
     * @param {string} soundName ses adı
     */
    play(soundName) {
      // Ayar localStorage'daki whistler.state içinden okunur (settings.sounds)
      if (!getSetting('sounds')) return;
      const clip = loadClip(soundName);
      if (!clip) return;
      try {
        // Başa sar: hızlı ardışık tıklarda ses yarıda kalsa bile yeniden baştan çalar
        clip.currentTime = 0;
        // Açılış sesi biraz daha yüksek, gezinme sesleri kısık
        clip.volume = soundName === 'intro' ? 0.6 : 0.35;
        // Tarayıcılar, kullanıcı bir tuşa basana kadar sesli oynatmayı reddeder (autoplay
        // kuralı); play() bu durumda reddedilen bir Promise döndürür. Bir tık sesi için bu
        // önemsizdir, bu yüzden hata sessizce yutulur (boş catch)
        clip.play().catch(() => {});
      } catch (error) {
        reportProblem(`Playing the "${soundName}" sound`, error);
      }
    },
    /**
     * Ayarlar ekranı "Sounds" satırının açıklamasını buna göre yazar.
     * @returns {boolean} en az bir ses dosyası bulunduysa true
     */
    isAvailable() {
      return [...clips.keys()].some((soundName) => !missingSounds.has(soundName));
    },
    /** Dört sesin de yüklenmesini başlatır; böylece hangilerinin var olduğu da anlaşılır. */
    probe() {
      SOUND_NAMES.forEach(loadClip);
    },
  };
})();

// ---------------------------------------------------------------- starting playback (oynatma)

/**
 * Bir video ya da ses öğesini oynatmaya başlar. play() bir Promise döndürür; oynatma
 * başlamadan istek geçersiz kalırsa (kullanıcı duraklatır, atlar ya da durdurursa) bu
 * Promise "AbortError" ile reddedilir. Bu olağan bir durumdur ve bildirilmez. Başka bir
 * hata (ör. desteklenmeyen biçim) ise reportProblem ile konsola not edilir.
 * @param {HTMLMediaElement} mediaElement oynatılacak <video> ya da <audio> öğesi
 * @param {string} [description] oynatılan şeyin tanımı, hata iletisinde kullanılır
 */
function playMedia(mediaElement, description = 'media') {
  mediaElement.play().catch((error) => {
    if (error.name !== 'AbortError') reportProblem(`Playing ${description}`, error);
  });
}

// ---------------------------------------------------------------- volume (ses düzeyi)
// Müzik ve video tek bir ses düzeyini paylaşır; düzey "volume" ayarı (0-100) olarak
// localStorage'a kaydedilir ve uygulama yeniden açıldığında aynı düzeyle başlar.

// Kaydı geciktiren zamanlayıcının kimliği (aşağıdaki setVolume'a bakınız)
let volumeSaveTimer = 0;

/**
 * Kullanılmakta olan ses düzeyini verir. Tarayıcı düzeyi 0-1 arası tutar; 100 ile çarpılıp
 * yuvarlanarak yüzdeye çevrilir.
 * @returns {number} ses düzeyi, 0-100
 */
function currentVolume() {
  return Math.round(selectElement('#video').volume * 100);
}

/**
 * İki oynatıcının (müzik ve video) ses düzeyini ayarlar.
 * @param {number} percent 0-100; dışındaki değerler sınıra çekilir (clamp)
 * @param {object} [options] seçenekler
 * @param {boolean} [options.announce] yeni düzeyi bir bildirimle (toast) göster
 * @param {boolean} [options.save] düzeyi bir sonraki açılış için kaydet
 * @returns {number} uygulanan düzey
 */
function setVolume(percent, { announce = true, save = true } = {}) {
  // Number(...) || 0: sayıya çevrilemeyen değer (NaN) 0 kabul edilir
  const level = clamp(Math.round(Number(percent) || 0), 0, 100);
  for (const mediaElement of [selectElement('#music-audio'), selectElement('#video')]) {
    mediaElement.volume = level / 100;
  }
  if (announce) showToast(t('Volume {level}%', { level }), 900);
  if (save) {
    // Kullanıcı tuşa basılı tutarken her adımda localStorage'a yazılmaz: kayıt 600 ms
    // ertelenir ve her yeni basışta zamanlayıcı baştan kurulur ("debounce"). Böylece
    // yalnızca son düzey, tuş bırakıldıktan sonra bir kez kaydedilir.
    clearTimeout(volumeSaveTimer);
    volumeSaveTimer = setTimeout(() => {
      if (level !== getSetting('volume')) saveSettings({ volume: level });
    }, 600);
  }
  return level;
}

/**
 * Ses düzeyini verilen yüzde kadar artırır ya da azaltır (+/- tuşları).
 * @param {number} deltaPercent değişim; artı ise yükseltir, eksi ise kısar
 * @returns {number} uygulanan yeni düzey
 */
function changeVolume(deltaPercent) {
  return setVolume(currentVolume() + deltaPercent);
}

// ---------------------------------------------------------------- full screen (tam ekran)

/**
 * Tam ekrana girer; zaten tam ekrandaysa çıkar. requestFullscreen bir Promise döndürür;
 * tarayıcı izin vermezse (ör. kullanıcı etkileşimi olmadan çağrıldıysa) kullanıcıya
 * bildirim gösterilir ve sorun konsola not edilir.
 */
function toggleFullscreen() {
  // fullscreenElement: tam ekranda gösterilen öğe; tam ekran değilse null
  if (document.fullscreenElement) {
    document.exitFullscreen();
    return;
  }
  document.documentElement.requestFullscreen().catch((error) => {
    reportProblem('Entering full screen', error);
    showToast(t('This browser did not allow full screen'));
  });
}
