'use strict';
/* input.js — kullanıcının ekrana tıklamak dışında yaptığı her şey: klavye, oyun kumandası
   ve sayfanın üzerine sürüklenip bırakılan klasörler.

   Temel fikir: tuşlar ve kumanda düğmeleri kısa adlara çevrilir ('up', 'enter', 'back' ...).
   Böylece ekranlar "ArrowUp mu, kumandanın 12 numaralı düğmesi mi?" diye ayrı ayrı
   düşünmez; yalnızca 'up' adını bilir. Ad, en üstte olana sırayla sunulur:
     1. ileti kutusu (açıksa),
     2. video oynatıcı (açıksa),
     3. fotoğraf görüntüleyici (açıksa),
     4. o anki ekran (currentScreen.handleKey).
   Tuşu ilk kullanan "aldım" (true) der ve tuş daha aşağıya iletilmez. */

// ---------------------------------------------------------------- keyboard (klavye)

/**
 * Tarayıcının tuş değerleri (KeyboardEvent.key) -> ekranların anladığı adlar.
 * Escape ve Backspace ikisi de "geri" demektir. Bu tabloda olmayan tek karakterli tuşlar
 * (harfler, rakamlar) küçük harfe çevrilerek olduğu gibi geçer (ör. 'F' -> 'f').
 */
const KEY_NAMES = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'enter',
  ' ': 'space',
  Backspace: 'back',
  Escape: 'back',
  BrowserBack: 'back',
  PageUp: 'pgup',
  PageDown: 'pgdn',
  Home: 'home',
  End: 'end',
  Tab: 'tab',
  MediaPlayPause: 'playpause',
  MediaTrackNext: 'next',
  MediaTrackPrevious: 'prev',
  MediaStop: 'stop',
};
// İmleci hareket ettiren tuşlar; bunlar "focus" tık sesini çalar
const MOVE_KEYS = ['up', 'down', 'left', 'right', 'pgup', 'pgdn'];

/**
 * Uygulamanın kullandığı bir tuşa uygun gezinme sesini çalar: Enter / boşluk için seçim
 * notası, hareket ve geri tuşları için tık sesi. Diğer tuşlar sessizdir.
 * @param {string} keyName tuşun kısa adı
 */
function playKeySound(keyName) {
  if (keyName === 'enter' || keyName === 'space') uiSounds.play('select');
  else if (MOVE_KEYS.includes(keyName) || keyName === 'back') uiSounds.play('focus');
}

/**
 * Her ekranda çalışan tuşlar. Sıralama bilinçlidir:
 *   - Home ve medya tuşları (oynat/duraklat, sonraki, önceki, durdur) ekranın kendi
 *     tuşlarından ÖNCE denenir: her yerde aynı işi yapmaları gerekir.
 *   - F (tam ekran) ve T (tema değiştir) ise SONRA denenir: bir ekran bu harfleri kendi
 *     işi için kullanmak isterse (ör. arama kutusu) önceliği o alır.
 * @param {string} keyName tuşun kısa adı
 * @param {KeyboardEvent|{repeat: boolean}} [event] özgün olay (basılı tutma bilgisi için)
 * @returns {boolean} tuş kullanıldıysa true
 */
function handleScreenKey(keyName, event) {
  // 1. adım: her zaman geçerli olan genel tuşlar
  switch (keyName) {
    case 'home':
      goHome();
      return true;
    case 'playpause':
      musicPlayer.togglePlayback();
      return true;
    case 'next':
      musicPlayer.next();
      return true;
    case 'prev':
      musicPlayer.previous();
      return true;
    case 'stop':
      musicPlayer.stop();
      return true;
    default:
      break;
  }
  // 2. adım: o anki ekran tuşu isterse alır (ekranın handleKey fonksiyonu true döndürür)
  if (currentScreen && currentScreen.handleKey && currentScreen.handleKey(keyName, event))
    return true;
  // 3. adım: ekranın kullanmadığı F ve T harfleri
  switch (keyName) {
    case 'f':
      toggleFullscreen();
      return true;
    case 't':
      cycleTheme();
      return true;
    default:
      return false;
  }
}

/**
 * Bir tuşu en üstte olana gönderir (dosyanın başındaki sıraya göre). Klavye ve oyun
 * kumandası aynı fonksiyonu kullanır.
 * @param {string} keyName KEY_NAMES'teki bir ad ya da tek bir karakter
 * @param {KeyboardEvent|{repeat: boolean}} [event] özgün olay; kumandada sahte bir nesne
 * @returns {boolean} bir şey tuşu kullandıysa true
 */
function dispatchKey(keyName, event) {
  // İleti kutusu açıksa tuş yalnızca ona gider (Geri tuşu sessiz kapatır)
  if (isDialogOpen()) {
    const handled = handleDialogKey(keyName);
    if (handled && keyName !== 'back') playKeySound(keyName);
    return handled;
  }
  // Oynatıcı ve görüntüleyici kendi seslerini kendileri yönetir
  if (videoPlayer.isOpen()) return videoPlayer.handleKey(keyName, event);
  if (photoViewer.isOpen()) return photoViewer.handleKey(keyName);
  const handled = handleScreenKey(keyName, event);
  if (handled) playKeySound(keyName);
  return handled;
}

// Bütün klavye girişi tek bir "keydown" dinleyicisinden geçer
window.addEventListener('keydown', (event) => {
  // Ctrl / Cmd / Alt ile yapılan tarayıcı kısayollarına (Ctrl+R, Alt+Sol ...) dokunma
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  // Bir form açıkken tuşlar onun alanlarına aittir (kullanıcı metin yazıyor);
  // yalnızca Escape bizimdir ve formu iptal ederek kapatır
  if (formPanel.isOpen()) {
    if (event.key === 'Escape') {
      formPanel.close();
      event.preventDefault();
    }
    return;
  }
  // Tablodaki ad; yoksa tek karakterli tuşun küçük harfi; ikisi de değilse (F5, Shift ...) null
  const keyName = KEY_NAMES[event.key] || (event.key.length === 1 ? event.key.toLowerCase() : null);
  // Tuş kullanıldıysa tarayıcının varsayılan davranışını durdur (ör. ok tuşuyla sayfa
  // kaydırma, boşlukla sayfa aşağı, Backspace ile önceki sayfaya dönme)
  if (keyName && dispatchKey(keyName, event)) event.preventDefault();
});

// Tuş bırakma: video oynatıcı, basılı tutulan sol / sağ okla ileri-geri sarmayı burada bitirir
window.addEventListener('keyup', (event) => {
  const keyName = KEY_NAMES[event.key];
  if (keyName && videoPlayer.isOpen()) videoPlayer.handleKeyUp(keyName);
});

// Formların dışındaki düğmeler tıklandıktan sonra klavye odağını üzerinde tutmamalı:
// uygulama kendi vurgusunu ok tuşlarıyla taşır; odakta kalan bir düğme ise Enter ve boşluğa
// da tepki verir ve aynı işi iki kez yaptırırdı. mousedown'da preventDefault, tarayıcının
// düğmeye odak vermesini engeller (tıklama olayı yine de gerçekleşir).
// closest('button'): tıklanan öğe düğmenin içindeki bir <span> olsa bile düğmeyi bulur.
document.addEventListener('mousedown', (event) => {
  const button = event.target instanceof Element ? event.target.closest('button') : null;
  if (button && !button.closest('form')) event.preventDefault();
});

// ---------------------------------------------------------------- game controller (kumanda)
// Gamepad API'nin "standart" düğme düzeni kullanılır: A açar, B geri gider, X altyazıyı
// açıp kapatır, Y oynatıcı seçeneklerini açar, yön tuşları ve sol çubuk imleci taşır,
// omuz düğmeleri önceki / sonraki parçaya atlar. Her düğme bir klavye adına çevrilir,
// böylece kumanda için ayrı bir ekran kodu gerekmez.

// IIFE: kumanda kodu kendi kapsamında çalışır, değişkenleri global alanı kirletmez
(() => {
  // Standart düzendeki düğme sırası -> klavye adı
  const BUTTON_KEYS = {
    0: 'enter', // A
    1: 'back', // B
    2: 's', // X (altyazı)
    3: 'o', // Y (seçenekler)
    4: 'prev', // sol omuz
    5: 'next', // sağ omuz
    6: ',', // sol tetik (geri sar)
    7: '.', // sağ tetik (ileri sar)
    8: 'home', // select
    9: 'f', // start (tam ekran)
    12: 'up', // yön tuşları
    13: 'down',
    14: 'left',
    15: 'right',
  };
  const DIRECTION_KEYS = ['left', 'right', 'up', 'down'];
  // Bir yön tuşu bu kadar süre basılı kalınca "basılı tutuluyor" sayılır (ms)
  const HOLD_DELAY_MS = 450;
  // Menülerde otomatik tekrarın başladığı süre (ms)
  const REPEAT_START_MS = 600;
  // Çubuğun eğilme eşiği (0 = ortada, 1 = sonuna kadar); küçük titreşimler yok sayılır
  const STICK_THRESHOLD = 0.55;
  // Çubuk ile iki hareket arasındaki en kısa süre (ms)
  const STICK_REPEAT_MS = 220;

  const pressedSince = {}; // "kumanda:düğme" -> basıldığı an (ms); düğme bırakılınca 0
  let lastStickMove = 0; // çubuğun son hareket ettirdiği an

  /**
   * Bir kumandanın bir düğmesini denetler: basıldığı anda tuşu gönderir, basılı tutulursa
   * tekrarlar, bırakılınca video oynatıcıya haber verir.
   * @param {Gamepad} gamepad kumanda
   * @param {GamepadButton} button düğmenin anlık durumu (pressed: basılı mı)
   * @param {number} buttonIndex düğmenin standart düzendeki sırası
   */
  function pollButton(gamepad, button, buttonIndex) {
    const keyName = BUTTON_KEYS[buttonIndex];
    // Tabloda olmayan düğmeler (ör. çubuklara basma) kullanılmaz
    if (!keyName) return;
    // Birden çok kumanda bağlı olabilir; anahtar kumanda sırasını da içerir
    const buttonId = `${gamepad.index}:${buttonIndex}`;
    const downSince = pressedSince[buttonId];
    const now = Date.now();

    // Durum 1: düğme şimdi basıldı (önceki karede basılı değildi) -> tuşu bir kez gönder
    if (button.pressed && !downSince) {
      dispatchKey(keyName, { repeat: false });
      pressedSince[buttonId] = now;
      // Durum 2: bir yön tuşu bir süredir basılı tutuluyor -> tekrar
    } else if (
      button.pressed &&
      now - downSince > HOLD_DELAY_MS &&
      DIRECTION_KEYS.includes(keyName)
    ) {
      if (videoPlayer.isOpen()) {
        // Oynatıcı, basılı tutulan yönü hızlı ileri / geri sarmaya çevirir (her karede)
        dispatchKey(keyName, { repeat: true });
      } else if (now - downSince > REPEAT_START_MS) {
        dispatchKey(keyName, { repeat: true });
        // Basış anını 500 ms geriye al: bir sonraki tekrar 100 ms sonra gelir
        // (600 - 500 = 100), yani bundan sonra saniyede yaklaşık 10 adım
        pressedSince[buttonId] = now - 500;
      }
      // Durum 3: düğme bırakıldı -> durumu sıfırla, oynatıcının sarmayı bitirmesini sağla
    } else if (!button.pressed && downSince) {
      pressedSince[buttonId] = 0;
      if (videoPlayer.isOpen()) videoPlayer.handleKeyUp(keyName);
    }
  }

  /**
   * Sol çubuk, yavaş tekrarlayan bir yön tuşu gibi davranır. Dikey hareket önceliklidir
   * (listelerde en çok yukarı / aşağı gezilir).
   * @param {Gamepad} gamepad kumanda
   */
  function pollStick(gamepad) {
    // Son hareketten bu yana yeterli süre geçmediyse bekle
    if (Date.now() - lastStickMove <= STICK_REPEAT_MS) return;
    // axes[0]: yatay (-1 sol, +1 sağ), axes[1]: dikey (-1 yukarı, +1 aşağı)
    const horizontal = gamepad.axes[0] || 0;
    const vertical = gamepad.axes[1] || 0;
    let keyName = null;
    if (vertical < -STICK_THRESHOLD) keyName = 'up';
    else if (vertical > STICK_THRESHOLD) keyName = 'down';
    else if (horizontal < -STICK_THRESHOLD) keyName = 'left';
    else if (horizontal > STICK_THRESHOLD) keyName = 'right';
    if (!keyName) return;
    dispatchKey(keyName, {});
    lastStickMove = Date.now();
  }

  /**
   * Kumandaların düğmeleri için tarayıcı olay göndermez; bu yüzden durumları her ekran
   * karesinde (saniyede ~60 kez) okunur. requestAnimationFrame fonksiyonu bir sonraki
   * karede yeniden çağırır; sekme arka plandayken tarayıcı bu döngüyü kendiliğinden durdurur.
   */
  function pollGamepads() {
    // Eski tarayıcılarda getGamepads olmayabilir; o zaman boş liste kullanılır
    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gamepad of gamepads) {
      // Listede boş yuvalar (null) bulunabilir
      if (!gamepad) continue;
      gamepad.buttons.forEach((button, buttonIndex) => pollButton(gamepad, button, buttonIndex));
      pollStick(gamepad);
    }
    requestAnimationFrame(pollGamepads);
  }

  // Kumanda bağlanınca adını gösteren bir bildirim: kimlik metninin parantezden önceki kısmı
  // (ör. "Xbox Wireless Controller (STANDARD GAMEPAD ...)" -> "Xbox Wireless Controller")
  window.addEventListener('gamepadconnected', (event) => {
    const controllerName = event.gamepad.id.split('(')[0].trim();
    showToast(t('Controller connected: {name}', { name: controllerName }), 2000);
  });
  requestAnimationFrame(pollGamepads);
})();

// ---------------------------------------------------------------- drag and drop (sürükle-bırak)

/**
 * Kullanıcının sayfaya bir klasör (ya da dosyalar) bırakmasını sağlar; bırakılan klasör
 * seçilmiş bir klasör gibi açılır ve içinde dosyası olduğu kütüphanelere (Videos, Music,
 * Pictures) eklenir. main.js açılışta bu fonksiyonu bir kez çağırır.
 */
function installDropTarget() {
  // "dragover" olayında preventDefault çağrılmazsa tarayıcı bırakmaya izin vermez (ve
  // dosyayı yeni sekmede açar). is-dropping sınıfı sayfaya bir "buraya bırak" görünümü verir.
  window.addEventListener('dragover', (event) => {
    event.preventDefault();
    document.body.classList.add('is-dropping');
  });
  // relatedTarget null ise sürükleme pencerenin dışına çıkmıştır (iç öğeler arası değil)
  window.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) document.body.classList.remove('is-dropping');
  });
  // async: klasörü okumak zaman alır; await ile sonucu beklerken arayüz donmaz
  window.addEventListener('drop', async (event) => {
    event.preventDefault();
    document.body.classList.remove('is-dropping');
    // Bırakma yalnızca tarayıcı içi (yerel) kaynak kipinde çalışır; sunucu kipinde
    // klasörler sunucunun diskinden okunur, bırakılan dosyalar oraya ulaşamaz
    if (!mediaSource.local || !mediaSource.fromDrop) {
      showToast(
        t('Drop works when the page reads your folders itself (Settings › Look › Source)'),
        2500,
      );
      return;
    }
    showToast(t('Reading the dropped folder…'), 2000);
    let openedFolders = [];
    try {
      // dataTransfer: bırakılan öğelerin listesi; source.js bunları klasör nesnelerine çevirir
      openedFolders = await mediaSource.fromDrop(event.dataTransfer);
    } catch (error) {
      // Okuma hatası: konsola not et ve kullanıcıya kısa bir açıklama göster
      reportProblem('Reading a dropped folder', error);
      showToast(t('Could not read that: {reason}', { reason: error.message }), 2500);
      return;
    }
    if (openedFolders.length === 0) {
      showToast(t('Nothing usable was dropped'), 1500);
      return;
    }
    // Eski tarama sonuçlarını unut: kütüphaneler yeni klasörle baştan taransın
    scanCache.clear();
    // Her klasörü kütüphanelere ekle (kökler localStorage'a kaydedilir) ve sonucu
    // ("Added to Music" gibi) tek bir bildirimde " · " ile birleştirerek göster
    const notes = [];
    for (const folder of openedFolders) notes.push(await addFolderToLibraries(folder));
    showToast(notes.join(' · '), 3500);
    // Başlangıç ekranından yeniden aç: kütüphane ekranları yeni klasörle yeniden kurulsun,
    // ardından bırakılan ilk klasörün içeriğini göster
    goHome();
    openScreen(createFolderScreen(openedFolders[0].path));
  });
}
