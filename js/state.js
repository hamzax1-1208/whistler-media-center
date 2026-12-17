'use strict';
/* state.js — uygulamanın ziyaretler arasında hatırladığı her şey (uygulama durumu).

   Üç tür kalıcı veri vardır ve hepsi tek bir nesnede (appState) tutulur:
     roots     her kütüphanenin (Videolarım, Müziğim, Resimlerim) klasör listesi
     resume    her videonun kaldığı saniye ve sonuna kadar izlenip izlenmediği
     settings  kullanıcının tercihleri (tema, saat biçimi, ses düzeyi, görünen ad ...)

   Bu dosya verinin KENDİSİNİ yazmaz; değişikliği mediaSource.saveState()'e verir. Tarayıcı
   kaynağında saveState, nesnenin tamamını JSON'a çevirip localStorage'a yazar (source.js).
   Buradaki saveSettings / saveRoots / saveResumePoint / clearResumePoint fonksiyonları,
   ekranların veri değiştirmek için kullandığı TEK yoldur: önce bellekteki appState'i
   günceller, sonra kalıcı kaydı yaptırır. Böylece ekran ve localStorage hep aynı veriyi taşır.

   Dosyanın ikinci yarısında temalar ve her temanın sayfa düzeni sayıları bulunur. */

/** Medyanın okunduğu kaynak (js/source.js). Açılışta js/main.js içinde bir kez seçilir. */
let mediaSource = null;

/**
 * Kaydedilen her şey. Başlangıç değeri boş bir yapıdır; açılışta kaynağın sakladığı
 * veriyle (localStorage'daki 'whistler.state') değiştirilir.
 */
let appState = {
  roots: { videos: [], music: [], pictures: [] },
  resume: {},
  settings: {},
};

// Varsayılan ayarlar. localStorage'da yalnızca kullanıcının DEĞİŞTİRDİĞİ ayarlar saklanır;
// saklanmayan her ayar buradaki değeri alır (getSetting). Böylece yeni bir ayar eklendiğinde
// eski kayıtlar bozulmaz, yeni ayar kendiliğinden varsayılanla başlar.
const DEFAULT_SETTINGS = {
  displayName: 'Whistler',
  clock24: false,
  slideshowSeconds: 5,
  kenBurns: true,
  visualizer: true,
  autoplayNext: true,
  roast: true,
  theme: '2002',
  subtitles: 'auto',
  subtitleLang: 'eng',
  subtitleSize: 'normal',
  sounds: true,
  volume: 100,
  // Arayüz dili: kullanıcı seçmediyse tarayıcının dili (i18n.js -> browserLanguage)
  language: browserLanguage(),
};

/**
 * Bir ayarı okur; kayıtlı değer yoksa varsayılanını döndürür.
 * "undefined" denetimi bilinçlidir: false ya da 0 gibi geçerli kayıtlı değerler de
 * varsayılanla ezilmesin diye "||" yerine açık karşılaştırma kullanılır.
 * @param {keyof typeof DEFAULT_SETTINGS} name ayarın adı, ör. 'theme' ya da 'clock24'
 * @returns {*} kayıtlı değer ya da varsayılan değer
 */
function getSetting(name) {
  const storedValue = appState.settings[name];
  return storedValue === undefined ? DEFAULT_SETTINGS[name] : storedValue;
}

/**
 * Bir değişikliği kaynağın kalıcı deposuna gönderir; kayıt başarısız olursa kullanıcıya söyler.
 * Kaydetme işinin hata yönetimi tek yerde toplanmıştır: localStorage dolu ya da tarayıcı
 * tarafından engellenmişse saveState hata fırlatır, bu hata burada try / catch ile yakalanır.
 * Uygulama çökmez; kullanıcı ne olduğunu anlatan kısa bir bildirim görür.
 * @param {object} change mediaSource.saveState'in anladığı değişiklik ("yama") nesnesi,
 *   ör. { settings: { theme: 'netflix' } } ya da { clearResume: 'klasör/video.mkv' }
 * @param {string} failureMessage kayıt başarısız olursa ekranda gösterilecek ileti
 * @returns {Promise<boolean>} değişiklik kaydedildiyse true, kaydedilemediyse false
 */
async function persistState(change, failureMessage) {
  try {
    await mediaSource.saveState(change);
    return true;
  } catch (error) {
    // teknik ayrıntı geliştirici için konsola, anlaşılır ileti kullanıcı için ekrana
    reportProblem('Saving state', error);
    showToast(failureMessage, 2500);
    return false;
  }
}

/**
 * Bir ya da birkaç ayarı değiştirir ve kaydeder (veri GÜNCELLEME işlemi).
 * Önce bellekteki appState.settings güncellenir (ekran bir sonraki çizimde yeni değeri
 * okur), sonra yalnızca değişen ayarlar saveState'e gönderilir; saveState de durumun
 * tamamını localStorage'a yazar.
 * @param {object} changes değişen ayarlar, ör. { theme: 'netflix' }
 * @returns {Promise<boolean>} kaydedildiyse true
 */
function saveSettings(changes) {
  // Object.assign: changes içindeki her alanı settings nesnesine kopyalar (üzerine yazar)
  Object.assign(appState.settings, changes);
  return persistState({ settings: changes }, t('Your settings could not be saved'));
}

/**
 * Kütüphane klasör listelerini kaydeder (klasör EKLEME ve SİLME işlemlerinden sonra).
 * Çağıran kod appState.roots'u önceden değiştirmiş olur; burada listelerin tamamı kaydedilir.
 * @returns {Promise<boolean>} kaydedildiyse true
 */
function saveRoots() {
  return persistState({ roots: appState.roots }, t('Your library folders could not be saved'));
}

/**
 * Bir videonun nerede durdurulduğunu ya da sonuna kadar izlendiğini hatırlar (EKLEME /
 * GÜNCELLEME). Kayıt, videonun yoluyla anahtarlanır: aynı video için yeni kayıt eskisinin
 * yerine geçer. Karoların altındaki ilerleme çubuğu ve "kaldığın yerden devam et" sorusu
 * bu kayıttan beslenir.
 * @param {string} path videonun yolu, ör. 'f1ab2/Videos/Dizi - 01.mkv'
 * @param {{ t: number, done: boolean }} record oynatılan saniye (t) ve izlendi bilgisi (done)
 * @returns {Promise<boolean>} kaydedildiyse true
 */
function saveResumePoint(path, record) {
  appState.resume[path] = record;
  return persistState({ resume: { [path]: record } }, t('The resume point could not be saved'));
}

/**
 * Bir videonun kaldığı yer kaydını unutur (veri SİLME işlemi).
 * delete işleci kaydı bellekteki nesneden kaldırır; { clearResume: path } yaması da
 * source.js'te aynı kaydı localStorage'daki kopyadan siler.
 * @param {string} path kaydı silinecek videonun yolu
 * @returns {Promise<boolean>} kaydedildiyse true
 */
function clearResumePoint(path) {
  delete appState.resume[path];
  return persistState({ clearResume: path }, t('The resume point could not be cleared'));
}

// ---------------------------------------------------------------- temalar ve düzen
// Her tema aynı HTML'i kullanır; görünümü CSS dosyaları değiştirir (css/themes/). Burada
// yalnızca JavaScript'in bilmesi gereken düzen sayıları durur:
//   tilesPerPage / rowsPerPage: gözatma ekranında bir sayfaya sığan karo / satır sayısı
//   columns: bir satırdaki karo sayısı (ızgara henüz ekranda değilken ölçülemediğinde kullanılır)
//   fixedCanvas: true ise 1024x768'lik sahne pencereye ölçeklenir; false ise sayfa akışkandır
// Nesnenin anahtarları ('2002', 'whistler', 'netflix') <body data-theme="..."> değeri olur.
const THEMES = {
  2002: {
    name: 'Media Center 2002',
    description: 'Windows XP Media Center Edition 2002, the original',
    tilesPerPage: 9,
    rowsPerPage: 11,
    columns: 3,
    fixedCanvas: true,
  },
  whistler: {
    name: 'Whistler Beta 2',
    description: 'Luna as it stood in Whistler Beta 2, build 2462',
    tilesPerPage: 16,
    rowsPerPage: 22,
    columns: 4,
    fixedCanvas: true,
  },
  netflix: {
    name: 'Netflix',
    description: 'Rows of cards, black and red',
    tilesPerPage: 12,
    rowsPerPage: 6,
    columns: 6,
    fixedCanvas: false,
  },
};

// Telefonlar ve küçük pencereler: her tema tek sütunlu, kaydırılan bir düzene geçer
// (css/responsive.css). Buradaki medya sorgusu o dosyadakiyle AYNI kalmalıdır; aksi halde
// CSS telefon düzenini gösterirken JavaScript masaüstü sayfa boyutlarını kullanır.
const COMPACT_LAYOUT = { tilesPerPage: 12, rowsPerPage: 24, columns: 2, fixedCanvas: false };
// matchMedia, CSS medya sorgusunu JavaScript'ten izlemeyi sağlar (.matches ve "change" olayı)
const compactLayoutQuery = window.matchMedia('(max-width: 760px), (max-height: 480px)');

/** @returns {boolean} küçük ekran (telefon) düzeni kullanılıyorsa true */
function isCompactLayout() {
  return compactLayoutQuery.matches;
}

/**
 * Kullanılan temanın kimliğini verir. Kayıtlı değer bilinmeyen bir temaysa (ör. elle
 * değiştirilmiş bir kayıt) güvenli varsayılan olarak "2002" döner.
 * @returns {string} tema kimliği: '2002', 'whistler' ya da 'netflix'
 */
function currentThemeId() {
  const savedTheme = getSetting('theme');
  return THEMES[savedTheme] ? savedTheme : '2002';
}

/** @returns {object} kullanılan temanın THEMES içindeki tanımı (ad, açıklama, düzen sayıları) */
function currentTheme() {
  return THEMES[currentThemeId()];
}

/**
 * O anki tema ve pencere boyutu için sayfa boyutlarını ve tuval kipini verir:
 * telefon düzenindeyse COMPACT_LAYOUT, değilse temanın kendi sayıları.
 * @returns {object} { tilesPerPage, rowsPerPage, columns, fixedCanvas }
 */
function currentLayout() {
  return isCompactLayout() ? COMPACT_LAYOUT : currentTheme();
}

/**
 * Temayı <body> öğesine uygular ve sahneyi yeniden ölçekler.
 * dataset.theme, HTML'de data-theme="..." niteliğini yazar; tema CSS dosyaları
 * body[data-theme='netflix'] gibi seçicilerle bu niteliğe göre devreye girer.
 */
function applyTheme() {
  document.body.dataset.theme = currentThemeId();
  fitStage();
}

/**
 * Sıradaki temaya geçer (T tuşu). Tema listesi THEMES nesnesinin anahtarlarından alınır;
 * sonuncudan sonra % (mod) işleciyle başa dönülür. Seçim kaydedilir, uygulanır, ekran
 * yeniden çizilir ve yeni temanın adı kısa bir bildirimle gösterilir.
 */
async function cycleTheme() {
  const themeIds = Object.keys(THEMES);
  const nextIndex = (themeIds.indexOf(currentThemeId()) + 1) % themeIds.length;
  await saveSettings({ theme: themeIds[nextIndex] });
  applyTheme();
  rerenderCurrentScreen();
  showToast(t('Theme: {name}', { name: currentTheme().name }), 1200);
}
