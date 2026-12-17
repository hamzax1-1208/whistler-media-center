'use strict';
/* navigation.js — sahne ve ekran yığını (gezinme yönetimi).

   Uygulama tek bir HTML sayfasıdır; "ekran değiştirmek" yeni bir sayfa açmak değil, sahnedeki
   (<main id="screen-host">) içeriği başka bir ekranın öğesiyle değiştirmektir.

   Bir "ekran", aşağıdaki fonksiyonları taşıyan düz bir JavaScript nesnesidir:
     render()                    ekranı <main id="screen-host"> içine çizer (zorunlu)
     handleKey(keyName, event)   isteğe bağlı; tuşu kullandıysa true döndürür
     leave()                     isteğe bağlı; başka bir ekran üstüne açılınca ya da ekran
                                 kapanınca çağrılır (zamanlayıcıları durdurmak için)
     onTrackChange()             isteğe bağlı; müzik başka parçaya geçince çağrılır

   Ekranlar bir yığında (stack) tutulur: bir ekran açmak yığına ekler (push), Geri en üsttekini
   çıkarır (pop), Ana sayfa (Home) yığının en altındaki başlat ekranına döner. Tarayıcının
   "geri" düğmesi gibi düşünülebilir, ama tamamen sayfa içinde çalışır. */

// Ekranların çizildiği <main> öğesi ve açık ekranların yığını
const screenHost = selectElement('#screen-host');
const screenStack = [];

/** Yığının en üstündeki ekran: kullanıcının o anda baktığı ekran. */
let currentScreen = null;

/**
 * Sabit 1024x768 sahneyi, oranını bozmadan pencereyi dolduracak biçimde ölçekler.
 * Ölçek, genişlik ve yükseklik oranlarından küçük olanıdır; böylece sahne pencereden taşmaz.
 * Değer CSS'e --stage-scale değişkeniyle verilir, ölçeklemeyi CSS (transform) yapar.
 * Akışkan düzenler (Netflix teması, telefon ekranı) ölçeklenmez, ölçek 1 kalır.
 */
function fitStage() {
  const scale = currentLayout().fixedCanvas
    ? Math.min(window.innerWidth / 1024, window.innerHeight / 768)
    : 1;
  document.documentElement.style.setProperty('--stage-scale', String(scale));
}

/**
 * Bir ekranın öğesini, öncekinin yerine sahneye koyar. replaceChildren eski içeriği tek
 * adımda kaldırır ve yenisini ekler (önceki ekranın DOM'u tamamen sayfadan çıkar).
 * @param {HTMLElement} screenElement sahneye konacak ekran öğesi
 * @returns {HTMLElement} aynı öğe (zincirleme kullanım için)
 */
function mountScreen(screenElement) {
  screenHost.replaceChildren(screenElement);
  return screenElement;
}

/**
 * Ekranın dışında kalan ama hangi ekranın açık olduğuna bağlı parçaları günceller:
 * alttaki "şimdi çalan" şeridi ve üst başlıktaki geri düğmesi (başlat ekranında geri
 * gidilecek yer olmadığından düğme pasif yapılır).
 */
function refreshChrome() {
  updateNowPlayingBar();
  const isOnStartScreen = screenStack.length <= 1;
  selectElement('#back-button').disabled = isOnStartScreen;
  // Çıkış düğmesi yalnızca başlangıç ekranının dışında görünür
  selectElement('#exit-button').hidden = isOnStartScreen;
}

/**
 * Yeni bir ekranı, açık olanın üstüne açar.
 * Parametre denetlenir: render() fonksiyonu olmayan bir nesne ekran olamaz; bu durumda
 * anlaşılır bir TypeError fırlatılır (hata erken ve açık biçimde görünsün diye).
 * @param {{ render: Function }} screen açılacak ekran nesnesi
 */
function openScreen(screen) {
  if (!screen || typeof screen.render !== 'function') {
    throw new TypeError('openScreen needs a screen object with a render() function');
  }
  // Altta kalacak ekrana haber ver (saat gibi zamanlayıcılarını durdurabilsin)
  if (currentScreen && currentScreen.leave) currentScreen.leave();
  // Yığına ekle, geçerli ekran yap ve çiz
  screenStack.push(screen);
  currentScreen = screen;
  screen.render();
  refreshChrome();
}

/**
 * Açık ekranı kapatır ve altındakini gösterir (Geri tuşu / Backspace).
 * @returns {boolean} geri gidildiyse true; başlat ekranındaysa (gidilecek yer yoksa) false
 */
function goBack() {
  // Başlat ekranı yığından hiç çıkarılmaz
  if (screenStack.length <= 1) return false;
  const closedScreen = screenStack.pop();
  if (closedScreen.leave) closedScreen.leave();
  // Yeni en üstteki ekran yeniden çizilir: kapalıyken değişen veriler (ör. kaldığı yerler) görünsün
  currentScreen = screenStack[screenStack.length - 1];
  currentScreen.render();
  refreshChrome();
  return true;
}

/** Başlat ekranının üstündeki bütün ekranları kapatır (Home tuşu). */
function goHome() {
  // while döngüsü: yığında yalnızca başlat ekranı kalana kadar ekran çıkar
  while (screenStack.length > 1) {
    const closedScreen = screenStack.pop();
    if (closedScreen.leave) closedScreen.leave();
  }
  currentScreen = screenStack[0];
  currentScreen.render();
  refreshChrome();
}

/**
 * Ekran yığınını baştan kurar: açık bütün ekranlar kapatılır, verilen fonksiyonlar sırayla
 * çağrılıp yeni ekranlar yığına konur ve yalnızca en üstteki çizilir. Dil değiştiğinde
 * kullanılır: ekranlar başlıklarını oluşturuldukları anda yazdığı için eski dildeki ekranlar
 * yeniden kullanılamaz (settings-screen.js -> Language).
 * @param {Array<function(): object>} screenFactories ekran oluşturan fonksiyonlar; ilki
 *   yığının en altına (başlat ekranı), sonuncusu en üste
 */
function restartScreens(screenFactories) {
  while (screenStack.length > 0) {
    const closedScreen = screenStack.pop();
    if (closedScreen.leave) closedScreen.leave();
  }
  for (const createScreen of screenFactories) screenStack.push(createScreen());
  currentScreen = screenStack[screenStack.length - 1];
  currentScreen.render();
  refreshChrome();
}

/** Açık ekranı yeniden çizer; örneğin tema, ayar ya da kütüphane değiştikten sonra. */
function rerenderCurrentScreen() {
  if (currentScreen) currentScreen.render();
  refreshChrome();
}

/**
 * Kullanıcı neredeyse oradan bir adım geri gider. Öncelik sırası önemlidir: en üstte duran
 * katman önce kapanır (açık form, sonra video oynatıcı, sonra fotoğraf görüntüleyici, en son
 * ekranın kendisi). Ekrandaki geri düğmeleri (telefon uygulama çubuğu, başlık çubuğu) kullanır.
 */
function stepBack() {
  if (formPanel.isOpen()) formPanel.close();
  else if (videoPlayer.isOpen()) videoPlayer.close();
  else if (photoViewer.isOpen()) photoViewer.close();
  else goBack();
}

// ---------------------------------------------------------------- site başlığı düğmeleri
// Sayfa başlığı (<header id="site-header">), Whistler temasında pencere başlık çubuğu,
// telefonda ise uygulama çubuğu olarak görünür. Düğmelerine burada tıklama dinleyicisi eklenir.

selectElement('#back-button').addEventListener('click', stepBack);
// Çıkış: açık bütün ekranları kapatıp başlangıç ekranına döner (Home tuşuyla aynı iş)
selectElement('#exit-button').addEventListener('click', () => {
  uiSounds.play('select');
  goHome();
});
// Simge durumuna küçültme: tarayıcıda görev çubuğu olmadığından yalnızca şakacı bir bildirim
selectElement('#minimize-button').addEventListener('click', () => {
  showToast(t('There is no taskbar to minimise to.'), 1200);
});
// Ekranı kaplama: tarayıcının tam ekran kipini açar / kapatır (ui.js)
selectElement('#maximize-button').addEventListener('click', toggleFullscreen);
// Kapat: bir ekran geri gider; başlat ekranındaysa sekmeyi kapatamayacağımızı söyler
selectElement('#close-button').addEventListener('click', () => {
  if (!goBack()) showToast(t('This is the start screen. Close the tab if you must.'), 1500);
});

// ---------------------------------------------------------------- pencere boyutu

// Açılışta bir kez ölçekle, sonra pencere her boyut değiştirdiğinde yeniden ölçekle
fitStage();
window.addEventListener('resize', fitStage);
// Telefon düzeninin sınırı (760 piksel) geçildiğinde listelerin sayfa başına öğe sayısı
// değişir; bu yüzden yalnızca ölçeklemek yetmez, ekran yeniden çizilir. compactLayoutQuery bir
// MediaQueryList'tir (state.js) ve sınır geçildiğinde "change" olayı verir.
compactLayoutQuery.addEventListener('change', () => {
  fitStage();
  rerenderCurrentScreen();
});
