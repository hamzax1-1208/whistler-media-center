'use strict';
/* i18n.js — arayüz dili (İngilizce / Türkçe).

   Uygulamanın bütün metinleri İngilizce yazılmıştır; Türkçe, bu dosyadaki sözlükle (TURKISH)
   sağlanır. Sözlüğün anahtarı metnin İngilizce hâlidir, değeri Türkçe karşılığıdır:
     t('My Music')                      -> 'Müziğim'
     t('{count} seconds', { count: 5 }) -> '5 saniye'
   Dil İngilizceyse ya da sözlükte karşılık yoksa t() metni olduğu gibi döndürür; böylece
   çevrilmemiş bir metin hiçbir zaman boş kalmaz, en kötü İngilizce görünür.

   Metinler üç yoldan çevrilir:
     1. JavaScript'te ekrana yazılan her metin t() ile yazılır (ekranlar, bildirimler, sorular).
     2. index.html'deki şablonlar (<template>) kopyalanırken translateElement() kopyadaki yazıları
        ve title / aria-label / placeholder / alt özniteliklerini çevirir (cloneTemplate, utils.js).
        Şablonlarda kullanıcı verisi yoktur; yalnızca arayüz metni vardır, bu yüzden güvenlidir.
     3. Sayfanın sabit kısımları (oynatma düğmeleri, formlar, tuş açıklaması) açılışta bir kez
        kaydedilir ve dil her değiştiğinde yeniden yazılır (applyLanguage).
   Kullanıcı verisi (dosya, klasör, albüm adları) hiçbir zaman t()'den geçirilmez: "Music" adlı
   bir klasör, Türkçe arayüzde de "Music" olarak kalmalıdır.

   Dil seçimi ayarlarda (Settings › Look › Language) yapılır ve diğer ayarlar gibi localStorage'a
   kaydedilir. Hiç seçim yapılmamışsa tarayıcının dili Türkçeyse Türkçe, değilse İngilizce
   kullanılır (browserLanguage). */

/**
 * Desteklenen diller. locale, tarih ve sayıların biçimi (toLocaleDateString) ve büyük harfe
 * çevirme (toLocaleUpperCase: Türkçede "i" -> "İ") için kullanılır.
 */
const LANGUAGES = {
  en: { name: 'English', locale: 'en-US' },
  tr: { name: 'Türkçe', locale: 'tr-TR' },
};

/** Kullanılan dilin kodu ('en' ya da 'tr'); applyLanguage() ayarlar. */
let currentLanguage = 'en';

/**
 * Tarayıcının dil tercihlerine bakar: listede önce Türkçe geliyorsa 'tr', değilse 'en'.
 * navigator.languages kullanıcının sıralı dil listesidir (ör. ['tr-TR', 'en-US']).
 * @returns {'en'|'tr'} ilk ziyarette kullanılacak dil
 */
function browserLanguage() {
  const preferred = (navigator.languages && navigator.languages[0]) || navigator.language || '';
  return preferred.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

/** @returns {string} kullanılan dilin yerel ayar kodu, ör. 'tr-TR' */
function currentLocale() {
  return LANGUAGES[currentLanguage].locale;
}

/**
 * Bir metni kullanılan dile çevirir ve içindeki {ad} yer tutucularını values'taki değerlerle
 * doldurur. Yer tutucular çeviriden SONRA doldurulur; böylece sözlük anahtarı her zaman
 * sabittir ve Türkçe cümle, değişkenin yerini dilin kurallarına göre değiştirebilir:
 *   '{count} found for "{query}"'  ->  '"{query}" için {count} sonuç'
 * @param {string} text İngilizce metin (sözlük anahtarı)
 * @param {Object<string, *>} [values] yer tutucuların değerleri
 * @returns {string} çevrilmiş ve doldurulmuş metin
 */
function t(text, values) {
  const translated =
    currentLanguage === 'tr' && Object.hasOwn(TURKISH, text) ? TURKISH[text] : text;
  if (!values) return translated;
  // {ad} biçimindeki her yer tutucu, values içinde aynı adlı değer varsa onunla değişir
  return translated.replace(/\{(\w+)\}/g, (placeholder, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  );
}

// Yalnızca Türkçede bulunan harfler; bunlardan biri geçen metin Türkçe kabul edilir
const TURKISH_LETTERS = /[çğıöşüÇĞİÖŞÜ]/;
// Sözlükteki bütün Türkçe metinler (ilk gerektiğinde bir kez kurulur)
let turkishTexts = null;

/**
 * Bir metnin büyük harfe hangi dilin kuralıyla çevrileceğini seçer. Sorun yalnızca "i"
 * harfindedir: Türkçede i -> İ, İngilizcede i -> I. Arayüz Türkçeyken bile ekranda İngilizce
 * adlar olabilir (dosya, dizi, albüm adları: kullanıcı verisi); "Big Movie" Türkçe kuralla
 * "BİG MOVİE" olurdu. Bu yüzden metnin kendisine bakılır:
 *   - Türkçeye özgü bir harf içeriyorsa (ç, ğ, ı, ö, ş, ü, İ) ya da sözlükteki bir Türkçe
 *     arayüz metniyse ("Dil", "Saat") Türkçe kural,
 *   - değilse İngilizce kural.
 * Türkçe harf içermeyen Türkçe bir ad ("Sinema") İngilizce kuralla "SINEMA" olur; bir
 * kelimenin dili harflerinden her zaman kesin olarak anlaşılamaz.
 * @param {string} text metin
 * @returns {'tr'|'en'} büyük harf kuralının dili
 */
function caseLanguage(text) {
  if (currentLanguage !== 'tr') return 'en';
  if (TURKISH_LETTERS.test(text)) return 'tr';
  if (!turkishTexts) turkishTexts = new Set(Object.values(TURKISH));
  return turkishTexts.has(text) ? 'tr' : 'en';
}

/**
 * Metni doğru dilin kuralıyla büyük harfe çevirir (bkz. caseLanguage). toUpperCase() Türkçe
 * metinde yanlış sonuç verir ("Resimler" -> "RESIMLER"); toLocaleUpperCase('tr-TR') doğrusunu
 * verir ("RESİMLER").
 * @param {string} text metin
 * @returns {string} büyük harfli metin
 */
function upper(text) {
  return text.toLocaleUpperCase(LANGUAGES[caseLanguage(text)].locale);
}

/**
 * CSS ile büyük harfe çevrilen bir öğeye (text-transform: uppercase) metin yazar ve öğenin
 * lang özniteliğini metnin diline göre ayarlar. Tarayıcı büyük harf kuralını lang'den alır:
 * <html lang="tr"> altında "Big Movie" -> "BİG MOVİE" olurdu; öğeye lang="en" yazılınca
 * "BIG MOVIE" olur. İngilizce arayüzde öznitelik kaldırılır (sayfanın dilini izler).
 * @param {Element} element büyük harfle gösterilen öğe
 * @param {string} text yazılacak metin (kullanıcı verisi ya da arayüz metni)
 */
function setCasedText(element, text) {
  element.textContent = text;
  if (currentLanguage === 'tr') element.lang = caseLanguage(text);
  else element.removeAttribute('lang');
}

// ---------------------------------------------------------------- HTML içindeki metinler

// Çevrilen öznitelikler: ekran okuyucu etiketleri, ipuçları, yer tutucular, resim açıklamaları
const TRANSLATED_ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'alt'];

/**
 * HTML'deki bir metni çevirir. HTML'de metinler satır sonları ve girintilerle yazıldığı için
 * sözlükte aranmadan önce boşluklar tek boşluğa indirilir; baştaki ve sondaki boşluk ise
 * çeviriye geri eklenir (yanındaki <strong> gibi öğelerle arası açık kalsın).
 * @param {string} raw HTML'deki metin
 * @returns {string} çevrilmiş metin; sözlükte yoksa raw'ın kendisi
 */
function translateMarkupText(raw) {
  const key = raw.replace(/\s+/g, ' ').trim();
  if (!key) return raw;
  const translated = t(key);
  if (translated === key) return raw;
  const leading = raw.match(/^\s*/)[0] ? ' ' : '';
  const trailing = raw.match(/\s*$/)[0] ? ' ' : '';
  return leading + translated + trailing;
}

/**
 * Bir öğenin ve bütün alt öğelerinin metinlerini ve çevrilen özniteliklerini kullanılan dile
 * çevirir. Şablondan yeni kopyalanmış öğeler için kullanılır (cloneTemplate). TreeWalker,
 * DOM ağacını sırayla dolaşan yerleşik bir yardımcıdır; SHOW_TEXT yalnızca metin düğümlerini,
 * SHOW_ELEMENT yalnızca öğeleri verir.
 * @param {Element} root çevrilecek öğe
 * @returns {Element} aynı öğe
 */
function translateElement(root) {
  if (currentLanguage === 'en') return root;
  const textWalker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = textWalker.nextNode(); node; node = textWalker.nextNode()) {
    node.data = translateMarkupText(node.data);
  }
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const name of TRANSLATED_ATTRIBUTES) {
      if (element.hasAttribute(name)) {
        element.setAttribute(name, translateMarkupText(element.getAttribute(name)));
      }
    }
  }
  return root;
}

/**
 * Sayfanın sabit kısımlarındaki çevrilebilir metinlerin kaydı. Her kayıt bir metin düğümü ya
 * da bir öznitelik için { node, attribute, english, written } tutar: english özgün metin,
 * written en son bizim yazdığımız metindir. Dil değişince yalnızca hâlâ "written" değerini
 * taşıyan yerler yeniden yazılır; JavaScript'in sonradan kendisi değiştirdiği bir metin
 * (ör. oynatılan videonun adı) böylece bozulmaz.
 */
const staticTexts = [];

/**
 * Açılışta bir kez çağrılır: <body> içinde (şablonlar ve betikler hariç) sözlükte karşılığı
 * olan her metni ve özniteliği staticTexts'e kaydeder. <template> içeriği belge ağacında
 * değil, ayrı bir parçada (template.content) durduğu için TreeWalker şablonlara girmez.
 */
function collectStaticTexts() {
  const textWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = textWalker.nextNode(); node; node = textWalker.nextNode()) {
    if (node.parentElement.closest('script, svg')) continue;
    const key = node.data.replace(/\s+/g, ' ').trim();
    if (Object.hasOwn(TURKISH, key)) {
      staticTexts.push({ node, attribute: null, english: node.data, written: node.data });
    }
  }
  for (const element of document.body.querySelectorAll('*')) {
    for (const attribute of TRANSLATED_ATTRIBUTES) {
      const value = element.getAttribute(attribute);
      if (value && Object.hasOwn(TURKISH, value.replace(/\s+/g, ' ').trim())) {
        staticTexts.push({ node: element, attribute, english: value, written: value });
      }
    }
  }
}

/** Kayıtlı sabit metinleri kullanılan dilde yeniden yazar (İngilizceye dönüşte özgün metin). */
function translateStaticTexts() {
  for (const entry of staticTexts) {
    const current = entry.attribute ? entry.node.getAttribute(entry.attribute) : entry.node.data;
    // JavaScript bu metni sonradan değiştirdiyse ona dokunma
    if (current !== entry.written) continue;
    const next = translateMarkupText(entry.english);
    if (entry.attribute) entry.node.setAttribute(entry.attribute, next);
    else entry.node.data = next;
    entry.written = next;
  }
}

/**
 * Kayıtlı dil ayarını uygular: currentLanguage'ı ayarlar, <html lang="..."> özniteliğini
 * günceller (ekran okuyucuların doğru telaffuzu ve CSS'in Türkçe büyük harf dönüşümü için)
 * ve sayfanın sabit metinlerini yeniden yazar. Ekranlar ayrıca yeniden kurulur (bkz.
 * restartScreens, navigation.js); bu fonksiyon yalnızca ekranların dışını çevirir.
 */
function applyLanguage() {
  const saved = getSetting('language');
  currentLanguage = Object.hasOwn(LANGUAGES, saved) ? saved : 'en';
  document.documentElement.lang = currentLanguage;
  if (staticTexts.length === 0) collectStaticTexts();
  translateStaticTexts();
}

// ---------------------------------------------------------------- Türkçe sözlük
// Anahtar: İngilizce metin (koddaki ya da index.html'deki hâliyle). Değer: Türkçesi.
// {ad} yer tutucuları Türkçede de aynı adla geçmelidir. Kütüphane adlarına ek getiren
// cümleler (ör. "Müziğim'e eklendi") her kütüphane için ayrı yazılmıştır; böylece Türkçe ek
// kuralları (ünlü uyumu) doğru kalır.
const TURKISH = {
  'Clear search': 'Aramayı temizle',
  'Search…': 'Ara…',
  '{count} found for "{query}"': '"{query}" için {count} sonuç',
  'Nothing matches "{query}"': '"{query}" ile eşleşen bir şey yok',
  'Frame from {name}': '{name} videosundan bir kare',
  'Cover of {name}': '{name} kapağı',
  '{name}, picture {number}': '{name}, resim {number}',
  'Nothing matches "{query}".': '"{query}" ile eşleşen bir şey yok.',
  'Choose Clear search to see everything again.':
    'Hepsini yeniden görmek için Aramayı temizle’yi seçin.',
  'Results for "{query}"': '"{query}" için sonuçlar',
  '{count} found': '{count} sonuç',
  '{number} of {total}': '{number} / {total}',
  'Search: "{query}" · {count} of {total}': 'Arama: "{query}" · {count} / {total}',
  'This field': 'Bu alan',
  '{label} must be a number.': '{label} bir sayı olmalı.',
  '{label} cannot be empty.': '{label} boş bırakılamaz.',
  '{label} needs at least {count} characters.': '{label} en az {count} karakter olmalı.',
  '{label} can be at most {count} characters long.': '{label} en fazla {count} karakter olabilir.',
  '{label} must be a whole number.': '{label} tam sayı olmalı.',
  '{label} cannot be less than {limit}.': '{label} {limit} değerinden küçük olamaz.',
  '{label} cannot be more than {limit}.': '{label} {limit} değerinden büyük olamaz.',
  'Slide show interval': 'Slayt gösterisi aralığı',
  'Starting volume': 'Başlangıç ses düzeyi',
  'That could not be saved. Check the fields.': 'Kaydedilemedi. Alanları kontrol edin.',
  "Display name must start with a letter and may only use letters, digits, single spaces and . - _ '":
    "Görünen ad bir harfle başlamalı; yalnızca harf, rakam, tek boşluk ve . - _ ' içerebilir",
  'Controller connected: {name}': 'Oyun kumandası bağlandı: {name}',
  'Drop works when the page reads your folders itself (Settings › Look › Source)':
    'Bırakma, sayfa klasörlerinizi kendisi okurken çalışır (Ayarlar › Görünüm › Kaynak)',
  'Reading the dropped folder…': 'Bırakılan klasör okunuyor…',
  'Could not read that: {reason}': 'Okunamadı: {reason}',
  'Nothing usable was dropped': 'Bırakılanlarda kullanılabilir bir şey yok',
  'The browser remembers it; nothing gets installed.':
    'Tarayıcı onu hatırlar; hiçbir şey kurulmaz.',
  'This browser forgets folders between sessions, so you pick again next time.':
    'Bu tarayıcı klasörleri oturumlar arasında unutur; bir dahaki sefere yeniden seçersiniz.',
  'Add a folder…': 'Klasör ekle…',
  ' and ': ' ve ',
  '{folder} is now in {libraries}': '{folder} artık şurada: {libraries}',
  '{folder} is already in {libraries}': '{folder} zaten şurada: {libraries}',
  'Opened {folder}, but found no videos, music or pictures in it':
    '{folder} açıldı ama içinde video, müzik ya da resim bulunamadı',
  'Unknown artist': 'Bilinmeyen sanatçı',
  'Unknown genre': 'Bilinmeyen tür',
  'Reconnect folders': 'Klasörlere yeniden bağlan',
  'The browser remembers your folders but needs your OK before reading them again this session.':
    'Tarayıcı klasörlerinizi hatırlıyor ama bu oturumda onları yeniden okumak için onayınızı bekliyor.',
  'Folders reconnected': 'Klasörlere yeniden bağlanıldı',
  'Some folders were not reconnected': 'Bazı klasörlere yeniden bağlanılamadı',
  'Pick the folder again': 'Klasörü yeniden seçin',
  'This browser doesn\'t keep folder access between sessions. Pick "{name}" again to carry on where you left off, or drop it onto the page.':
    'Bu tarayıcı klasör erişimini oturumlar arasında saklamaz. Kaldığınız yerden devam etmek için "{name}" klasörünü yeniden seçin ya da sayfaya bırakın.',
  '{name} reconnected': '{name} yeniden bağlandı',
  '{name} not reconnected': '{name} yeniden bağlanamadı',
  'Your saved settings could not be read; starting fresh':
    'Kayıtlı ayarlarınız okunamadı; sıfırdan başlanıyor',
  'Folder access': 'Klasör erişimi',
  'This browser cannot open folders at all. Use Chrome, Edge, Firefox or Safari, or run the optional server.js.':
    'Bu tarayıcı klasör açamıyor. Chrome, Edge, Firefox ya da Safari kullanın veya isteğe bağlı server.js’i çalıştırın.',
  'Whistler could not start': 'Whistler başlatılamadı',
  '{reason}\nReload the page to try again.': '{reason}\nYeniden denemek için sayfayı yenileyin.',
  "Can't play this file": 'Bu dosya oynatılamıyor',
  'No tuner. This is a web page.': 'TV alıcısı yok. Bu bir web sayfası.',
  Muted: 'Ses kapalı',
  'Sound on': 'Ses açık',
  'There is no taskbar to minimise to.': 'Simge durumuna küçültülecek bir görev çubuğu yok.',
  'This is the start screen. Close the tab if you must.':
    'Burası başlangıç ekranı. Gerekiyorsa sekmeyi kapatın.',
  'Slide show — Enter to pause, Backspace to stop':
    'Slayt gösterisi — duraklatmak için Enter, durdurmak için Backspace',
  'Slide show': 'Slayt gösterisi',
  Paused: 'Duraklatıldı',
  'Volume {level}%': 'Ses düzeyi %{level}',
  'This browser did not allow full screen': 'Bu tarayıcı tam ekrana izin vermedi',
  'Dropped files': 'Bırakılan dosyalar',
  'This browser has no folder access at all. Use Chrome, Edge, Firefox or Safari, or run the optional server.js.':
    'Bu tarayıcının hiç klasör erişimi yok. Chrome, Edge, Firefox ya da Safari kullanın veya isteğe bağlı server.js’i çalıştırın.',
  'Folder is no longer available': 'Klasör artık kullanılamıyor',
  'Folder you opened': 'Açtığınız klasör',
  'Needs to be picked again this session': 'Bu oturumda yeniden seçilmesi gerekiyor',
  'The browser remembers it.': 'Tarayıcı onu hatırlar.',
  'This browser forgets it when the tab closes, so you pick again next time.':
    'Bu tarayıcı sekme kapanınca onu unutur; bir dahaki sefere yeniden seçersiniz.',
  'Open a folder…': 'Klasör aç…',
  'Open a folder': 'Klasör aç',
  'Pick any folder on this PC. {note}': 'Bu bilgisayardaki herhangi bir klasörü seçin. {note}',
  '{count} folder opened in this browser': 'Bu tarayıcıda {count} klasör açık',
  '{count} folders opened in this browser': 'Bu tarayıcıda {count} klasör açık',
  'Nothing opened yet': 'Henüz bir şey açılmadı',
  '{note} · you can also drop a folder onto this page':
    '{note} · bu sayfaya klasör de bırakabilirsiniz',
  'Local Disk ({drive})': 'Yerel Disk ({drive})',
  '{free} free of {total}': '{total} alanın {free} kadarı boş',
  '{user} on {host}': '{host} üzerinde {user}',
  'Your settings could not be saved': 'Ayarlarınız kaydedilemedi',
  'Your library folders could not be saved': 'Kitaplık klasörleriniz kaydedilemedi',
  'The resume point could not be saved': 'Kaldığınız yer kaydedilemedi',
  'The resume point could not be cleared': 'Kaldığınız yer silinemedi',
  'Theme: {name}': 'Tema: {name}',
  'Windows XP Media Center Edition 2002, the original':
    'Windows XP Media Center Edition 2002, aslının kendisi',
  'Luna as it stood in Whistler Beta 2, build 2462':
    'Whistler Beta 2’deki (yapı 2462) hâliyle Luna',
  'Rows of cards, black and red': 'Sıra sıra kartlar, siyah ve kırmızı',
  ' (forced)': ' (zorunlu)',
  'Subtitle file next to the video': 'Videonun yanındaki altyazı dosyası',
  Off: 'Kapalı',
  '{name} (file)': '{name} (dosya)',
  'Subtitle file': 'Altyazı dosyası',
  PAUSED: 'DURAKLATILDI',
  'Subtitles off': 'Altyazı kapalı',
  'Reading subtitles from the file…': 'Altyazılar dosyadan okunuyor…',
  'No usable subtitles in that track': 'O parçada kullanılabilir altyazı yok',
  'Subtitles: {name}': 'Altyazı: {name}',
  '"{name}" could not be read as a subtitle file': '"{name}" altyazı dosyası olarak okunamadı',
  'Still reading the file…': 'Dosya hâlâ okunuyor…',
  'No subtitles in this file': 'Bu dosyada altyazı yok',
  'Skip +90 s': '+90 sn atla',
  'Skip −90 s': '−90 sn atla',
  'Chapter {number}': 'Bölüm {number}',
  Play: 'Oynat',
  Pause: 'Duraklat',
  Subtitles: 'Altyazılar',
  Audio: 'Ses',
  "A browser can't switch audio tracks. It plays the file's default; remux with the track you want first.":
    'Tarayıcı ses parçaları arasında geçiş yapamaz; dosyanın varsayılan parçasını çalar. Önce istediğiniz parçayla yeniden paketleyin (remux).',
  Chapters: 'Bölümler',
  Speed: 'Hız',
  Picture: 'Görüntü',
  'Fit to screen': 'Ekrana sığdır',
  'Fill screen': 'Ekranı doldur',
  'Subtitle size': 'Altyazı boyutu',
  Large: 'Büyük',
  Normal: 'Normal',
  'Full screen': 'Tam ekran',
  'Restart from beginning': 'Baştan başlat',
  'Next episode': 'Sonraki bölüm',
  'Mark as watched and stop': 'İzlendi olarak işaretle ve durdur',
  'Key legend': 'Tuş açıklaması',
  Options: 'Seçenekler',
  '{type} FILE': '{type} DOSYASI',
  FILE: 'DOSYA',
  'Open a subtitle file…': 'Altyazı dosyası aç…',
  "A browser can't show subtitles stored as pictures. Open a subtitle file instead.":
    'Tarayıcı resim olarak saklanan altyazıları gösteremez. Bunun yerine bir altyazı dosyası açın.',
  "CAN'T SHOW": 'GÖSTERİLEMEZ',
  'No subtitle tracks in this file': 'Bu dosyada altyazı parçası yok',
  'Resume playback': 'Kaldığın yerden devam et',
  'You stopped at {time}.': '{time} noktasında durdurmuştunuz.',
  'Whistler declines': 'Whistler reddediyor',
  '"{name}" looks like a reaction video, an unboxing, or a top-ten. Neptune won\'t play those on principle and Whistler inherited the principle.\nPlay it anyway?':
    '"{name}" bir tepki videosuna, kutu açılışına ya da "ilk on" listesine benziyor. Neptune bunları prensip gereği oynatmaz, Whistler da bu prensibi ondan devraldı.\nYine de oynatılsın mı?',
  'The browser has no decoder for it. H.264 and AV1 play everywhere; HEVC needs the HEVC Video Extension on Windows; 10-bit or older codecs may not play.':
    'Tarayıcıda bunun için kod çözücü yok. H.264 ve AV1 her yerde oynar; HEVC için Windows’ta HEVC Video Uzantısı gerekir; 10 bit ya da eski codec’ler oynamayabilir.',
  Resume: 'Devam et',
  'Start over': 'Baştan başla',
  'Play it': 'Oynat',
  'Fair enough': 'Haklısın',
  OK: 'Tamam',
  Yes: 'Evet',
  No: 'Hayır',
  Reconnect: 'Yeniden bağlan',
  Later: 'Sonra',
  'Pick folder': 'Klasör seç',
  Exit: 'Çıkış',
  Cancel: 'İptal',
  'MY COMPUTER': 'BİLGİSAYARIM',
  'My Computer': 'Bilgisayarım',
  'Looking at the folders you opened': 'Açtığınız klasörlere bakılıyor',
  'Looking for drives': 'Sürücüler aranıyor',
  Refresh: 'Yenile',
  'Not reconnected': 'Yeniden bağlanmadı',
  'Nothing opened yet. Choose Open a folder… on the left, or drop a folder onto this page.':
    'Henüz bir şey açılmadı. Soldan Klasör aç…’ı seçin ya da bu sayfaya bir klasör bırakın.',
  'No drives found.': 'Sürücü bulunamadı.',
  'This PC could not be read.': 'Bu bilgisayar okunamadı.',
  'Reading folder': 'Klasör okunuyor',
  'Forget "{path}"? The browser drops its access; nothing on disk is touched.':
    '"{path}" unutulsun mu? Tarayıcı erişimini bırakır; diskteki hiçbir şeye dokunulmaz.',
  'FORGET FOLDER': 'KLASÖRÜ UNUT',
  'Forgot "{path}"': '"{path}" unutuldu',
  'Up one level': 'Bir üst düzey',
  'Sort by name': 'Ada göre sırala',
  'Sort by date': 'Tarihe göre sırala',
  'Play all videos ({count})': 'Tüm videoları oynat ({count})',
  'Play all music ({count})': 'Tüm müziği çal ({count})',
  'Slide show ({count})': 'Slayt gösterisi ({count})',
  'Forget this folder': 'Bu klasörü unut',
  'Nothing playable in this folder. Only folders and media files are shown.':
    'Bu klasörde oynatılabilecek bir şey yok. Yalnızca klasörler ve medya dosyaları gösterilir.',
  "Can't open this folder.": 'Bu klasör açılamıyor.',
  'Unable to view your music. Either the folders contain no audio files, or they could not be read.':
    'Müziğiniz görüntülenemiyor. Klasörlerde ses dosyası yok ya da klasörler okunamadı.',
  'MY MUSIC': 'MÜZİĞİM',
  'Looking through your music folders': 'Müzik klasörleriniz taranıyor',
  Albums: 'Albümler',
  Artists: 'Sanatçılar',
  Songs: 'Şarkılar',
  Genres: 'Türler',
  'Shuffle all': 'Tümünü karıştır',
  'Reading tags — {done} of {total}': 'Etiketler okunuyor — {done} / {total}',
  'Your music could not be read.': 'Müziğiniz okunamadı.',
  'Play album': 'Albümü çal',
  'Shuffle album': 'Albümü karıştır',
  'Add to queue': 'Sıraya ekle',
  'Queued {songs}': '{songs} sıraya eklendi',
  ARTISTS: 'SANATÇILAR',
  'Play all': 'Tümünü çal',
  GENRES: 'TÜRLER',
  Shuffle: 'Karıştır',
  'NOW PLAYING': 'ŞİMDİ ÇALIYOR',
  Queue: 'Sıra',
  'Clear queue': 'Sırayı temizle',
  'View queue': 'Sırayı göster',
  Visualizer: 'Görselleştirme',
  Stop: 'Durdur',
  'Nothing playing': 'Çalan bir şey yok',
  Repeat: 'Tekrarla',
  'Repeat all': 'Tümünü tekrarla',
  'Repeat one': 'Birini tekrarla',
  'MY PICTURES': 'RESİMLERİM',
  'Looking through your picture folders': 'Resim klasörleriniz taranıyor',
  'Play slide show': 'Slayt gösterisini başlat',
  'No pictures found in your folders.': 'Klasörlerinizde resim bulunamadı.',
  '{pictures} in {folders}': '{folders} içinde {pictures}',
  'Your pictures could not be read.': 'Resimleriniz okunamadı.',
  SETTINGS: 'AYARLAR',
  Settings: 'Ayarlar',
  On: 'Açık',
  'Saved. Hello, {name}.': 'Kaydedildi. Merhaba, {name}.',
  'Forget where every video was stopped, and which ones were watched?':
    'Her videonun nerede durdurulduğu ve hangilerinin izlendiği unutulsun mu?',
  'FORGET RESUME POINTS': 'KALDIĞIN YERLERİ UNUT',
  'Forgot {points}': '{points} unutuldu',
  'There were no resume points': 'Kayıtlı bir devam noktası yoktu',
  'On (no files)': 'Açık (dosya yok)',
  Clock: 'Saat',
  '24-hour': '24 saat',
  '12-hour': '12 saat',
  'How the start screen shows the time': 'Başlangıç ekranının saati gösterme biçimi',
  '{count} seconds': '{count} saniye',
  'Seconds each picture stays up': 'Her resmin ekranda kaldığı saniye',
  'Pan and zoom pictures': 'Resimlerde kaydırma ve yakınlaştırma',
  'Pan and zoom': 'Kaydır ve yakınlaştır',
  'Ken Burns drift during slide shows': 'Slayt gösterisinde Ken Burns kayması',
  'Music visualizer': 'Müzik görselleştirmesi',
  'Spectrum bars on the now-playing screen': 'Şimdi çalıyor ekranında spektrum çubukları',
  'Play next episode automatically': 'Sonraki bölümü otomatik oynat',
  Autoplay: 'Otomatik oynatma',
  'Continue to the next video when one ends': 'Bir video bitince sonrakine geç',
  Automatic: 'Otomatik',
  'Pick a track automatically when a video starts, or start with them off':
    'Video başlarken parçayı otomatik seç ya da altyazısız başla',
  'Preferred subtitle language': 'Tercih edilen altyazı dili',
  'Subtitle language': 'Altyazı dili',
  'Embedded track to prefer; the player menu can override per video':
    'Tercih edilecek gömülü parça; oynatıcı menüsü her videoda bunu değiştirebilir',
  'Cue text size in the video player': 'Video oynatıcıda altyazı metninin boyutu',
  'The roast': 'Laf sokma',
  'Declines reaction videos on principle, like Neptune does':
    'Neptune gibi, tepki videolarını prensip gereği reddeder',
  Sounds: 'Sesler',
  'Navigation tick, select note, error buzz and startup sting (assets/sounds/, replaceable)':
    'Gezinme tıkı, seçme notası, hata vızıltısı ve açılış müziği (assets/sounds/, değiştirilebilir)',
  'Forget resume points': 'Kaldığın yerleri unut',
  'Resume points': 'Kaldığın yerler',
  'Where each video was stopped': 'Her videonun durdurulduğu yer',
  Language: 'Dil',
  'English or Türkçe; menus, messages and forms switch at once':
    'English ya da Türkçe; menüler, iletiler ve formlar hemen değişir',
  'Language: {name}': 'Dil: {name}',
  'F toggles this anywhere': 'F tuşu bunu her yerde açıp kapatır',
  Source: 'Kaynak',
  'Browser folders': 'Tarayıcı klasörleri',
  'A server.js is running here too; switch to read the whole PC through it':
    'Burada bir server.js de çalışıyor; bütün bilgisayarı onun üzerinden okumak için geçin',
  'This PC (server)': 'Bu bilgisayar (sunucu)',
  'Switch to folders you open in the browser; nothing installed':
    'Tarayıcıda açtığınız klasörlere geçin; hiçbir şey kurulmaz',
  'REMOVE FOLDER': 'KLASÖRÜ KALDIR',
  'IMPORT FROM KIYORA': "KIYORA'DAN AKTAR",
  "Add Kiyora's {count} library folders?": "Kiyora'nın {count} kitaplık klasörü eklensin mi?",
  Imported: 'Aktarıldı',
  'Add a folder': 'Klasör ekle',
  'Pick a folder; it goes into the libraries it has videos, music or pictures for':
    'Bir klasör seçin; içindeki video, müzik ya da resimlere göre ilgili kitaplıklara eklenir',
  'Opens My Computer; pick a folder and choose "Use as … folder"':
    'Bilgisayarım’ı açar; bir klasör seçip "… klasörü olarak kullan"ı seçin',
  'Import folders from Kiyora': "Klasörleri Kiyora'dan aktar",
  'Use the same library folders as the PC app':
    'Bilgisayar uygulamasıyla aynı kitaplık klasörlerini kullan',
  '{note} Plain HTML, CSS and JavaScript.': '{note} Yalnızca HTML, CSS ve JavaScript.',
  'It is reading this PC through the optional server.js. The page also works with no server at all.':
    'Bu bilgisayarı isteğe bağlı server.js üzerinden okuyor. Sayfa hiç sunucu olmadan da çalışır.',
  'It reads your folders through the browser. Nothing is installed and nothing runs in the background; you opened the folders once and the browser remembers.':
    'Klasörlerinizi tarayıcı üzerinden okur. Hiçbir şey kurulmaz ve arka planda hiçbir şey çalışmaz; klasörleri bir kez açtınız, tarayıcı hatırlıyor.',
  'It reads your folders through the browser. Nothing is installed. This browser cannot remember folder access between sessions, so you pick the folder again (or drop it onto the page) each time; your library and resume points are kept.':
    'Klasörlerinizi tarayıcı üzerinden okur. Hiçbir şey kurulmaz. Bu tarayıcı klasör erişimini oturumlar arasında hatırlayamaz; bu yüzden klasörü her seferinde yeniden seçersiniz (ya da sayfaya bırakırsınız). Kitaplığınız ve kaldığınız yerler saklanır.',
  General: 'Genel',
  Look: 'Görünüm',
  'Library folders': 'Kitaplık klasörleri',
  'About Whistler': 'Whistler hakkında',
  'Edit profile…': 'Profili düzenle…',
  'Nothing here.': 'Burada bir şey yok.',
  'reading your folders in the browser': 'klasörleriniz tarayıcıda okunuyor',
  'server mode': 'sunucu kipi',
  'Whistler Media Center · {source} · T switches theme':
    'Whistler Media Center · {source} · T temayı değiştirir',
  'My Videos': 'Videolarım',
  'My Music': 'Müziğim',
  'My Pictures': 'Resimlerim',
  'Episode {number}': '{number}. bölüm',
  'No videos found in your folders.': 'Klasörlerinizde video bulunamadı.',
  'MY VIDEOS': 'VİDEOLARIM',
  'Looking through your video folders': 'Video klasörleriniz taranıyor',
  Series: 'Diziler',
  Folders: 'Klasörler',
  'Recently added': 'Son eklenenler',
  Film: 'Film',
  '{count} series': '{count} dizi',
  'Your videos could not be read.': 'Videolarınız okunamadı.',
  'Mark all {count} episodes of {series} as watched?':
    '{series} dizisinin {count} bölümünün hepsi izlendi olarak işaretlensin mi?',
  'MARK AS WATCHED': 'İZLENDİ OLARAK İŞARETLE',
  'Play from start': 'Baştan oynat',
  'Sort by episode': 'Bölüme göre sırala',
  'Mark all as watched': 'Hepsi izlendi',
  videos: 'videolar',
  music: 'müzik',
  pictures: 'resimler',
  computer: 'bilgisayar',
  settings: 'ayarlar',
  start: 'başlat',
  song: 'şarkı',
  album: 'albüm',
  picture: 'resim',
  folder: 'klasör',
  episode: 'bölüm',
  video: 'video',
  film: 'film',
  'resume point': 'devam noktası',
  'picture subtitle track': 'resim altyazı parçası',
  Videos: 'Videolar',
  Music: 'Müzik',
  Pictures: 'Resimler',
  English: 'İngilizce',
  Japanese: 'Japonca',
  Turkish: 'Türkçe',
  Spanish: 'İspanyolca',
  German: 'Almanca',
  French: 'Fransızca',
  Portuguese: 'Portekizce',
  Italian: 'İtalyanca',
  Russian: 'Rusça',
  Arabic: 'Arapça',
  Korean: 'Korece',
  Chinese: 'Çince',
  Polish: 'Lehçe',
  Dutch: 'Felemenkçe',
  Czech: 'Çekçe',
  Danish: 'Danca',
  Greek: 'Yunanca',
  Finnish: 'Fince',
  Hebrew: 'İbranice',
  Hungarian: 'Macarca',
  Norwegian: 'Norveççe',
  Romanian: 'Rumence',
  Swedish: 'İsveççe',
  Ukrainian: 'Ukraynaca',
  Bulgarian: 'Bulgarca',
  Croatian: 'Hırvatça',
  Serbian: 'Sırpça',
  Bosnian: 'Boşnakça',
  Macedonian: 'Makedonca',
  Albanian: 'Arnavutça',
  Slovak: 'Slovakça',
  Slovenian: 'Slovence',
  Lithuanian: 'Litvanca',
  Latvian: 'Letonca',
  Estonian: 'Estonca',
  Icelandic: 'İzlandaca',
  Catalan: 'Katalanca',
  Persian: 'Farsça',
  Kurdish: 'Kürtçe',
  Azerbaijani: 'Azerbaycan Türkçesi',
  Georgian: 'Gürcüce',
  Hindi: 'Hintçe',
  Bengali: 'Bengalce',
  Tamil: 'Tamilce',
  Urdu: 'Urduca',
  Thai: 'Tayca',
  Vietnamese: 'Vietnamca',
  Indonesian: 'Endonezce',
  Malay: 'Malayca',
  Filipino: 'Filipince',
  Unknown: 'Bilinmiyor',
  'Whistler Media Center needs JavaScript to read your folders and play your files.':
    'Whistler Media Center, klasörlerinizi okumak ve dosyalarınızı oynatmak için JavaScript’e ihtiyaç duyar.',
  'Evaluation copy. Build 2462': 'Değerlendirme kopyası. Yapı 2462',
  OPTIONS: 'SEÇENEKLER',
  STOP: 'DURDUR',
  'Player keys': 'Oynatıcı tuşları',
  Key: 'Tuş',
  'What it does': 'Ne yapar',
  'options menu': 'seçenekler menüsü',
  pause: 'duraklat',
  '10 s · hold to scan': '10 sn · basılı tutunca sarar',
  'chapter / 90 s': 'bölüm / 90 sn',
  'next / previous': 'sonraki / önceki',
  'subtitles on / off': 'altyazı aç / kapat',
  'volume · wheel too': 'ses düzeyi · tekerlek de olur',
  mute: 'sesi kapat',
  'full screen': 'tam ekran',
  stop: 'durdur',
  'Profile and preferences': 'Profil ve tercihler',
  'Display name': 'Görünen ad',
  'Slide show interval (seconds)': 'Slayt gösterisi aralığı (saniye)',
  'Use the 24-hour clock': '24 saat biçimini kullan',
  Save: 'Kaydet',
  Search: 'Ara',
  'Find in this list': 'Bu listede bul',
  'Log Off': 'Oturumu Kapat',
  'Turn Off Computer': 'Bilgisayarı Kapat',
  'TRACK TIME': 'PARÇA SÜRESİ',
  'The web member of a small family:': 'Küçük bir ailenin web üyesi:',
  'on the PSP,': 'PSP’de,',
  "on Windows, and this one in a browser tab. Neptune and Odyssey were Microsoft's codenames for the consumer and business Windows that never shipped; they were merged into":
    'Windows’ta, bu da bir tarayıcı sekmesinde. Neptune ve Odyssey, Microsoft’un hiç piyasaya çıkmayan ev ve iş Windows’larının kod adlarıydı; ikisi birleşip',
  ', which became XP.': ' oldu, o da sonradan XP adını aldı.',
  'Keys and controller buttons': 'Tuşlar ve oyun kumandası düğmeleri',
  Controller: 'Kumanda',
  'Arrow keys': 'Ok tuşları',
  'D-pad or stick': 'Yön tuşları ya da çubuk',
  'Move the highlight': 'Vurguyu taşı',
  Open: 'Aç',
  'Go back': 'Geri dön',
  'Return to the start screen': 'Başlangıç ekranına dön',
  'Search the list on screen': 'Ekrandaki listede ara',
  'Switch theme': 'Temayı değiştir',
  Back: 'Geri',
  'Whistler Media Center logo': 'Whistler Media Center logosu',
  Minimize: 'Simge durumuna küçült',
  Close: 'Kapat',
  'Music controls': 'Müzik denetimleri',
  Previous: 'Önceki',
  'Previous track': 'Önceki parça',
  Next: 'Sonraki',
  'Next track': 'Sonraki parça',
  'Play / pause': 'Oynat / duraklat',
  'Play or pause': 'Oynat ya da duraklat',
  'Record (there is nothing to record)': 'Kaydet (kaydedilecek bir şey yok)',
  Record: 'Kayıt',
  Mute: 'Sesi kapat',
  'Volume down': 'Sesi azalt',
  'Volume up': 'Sesi artır',
  'Now playing': 'Şimdi çalıyor',
  'Video player': 'Video oynatıcı',
  'Subtitles (S)': 'Altyazılar (S)',
  'Options (Up)': 'Seçenekler (Yukarı)',
  'Stop (Backspace)': 'Durdur (Backspace)',
  'Playback position': 'Oynatma konumu',
  'Player options': 'Oynatıcı seçenekleri',
  'Photo viewer': 'Resim görüntüleyici',
  'Close the photo viewer': 'Resim görüntüleyiciyi kapat',
  'e.g. Hamza': 'ör. Hamza',
  'Part of a title, an artist or a file name':
    'Bir başlığın, sanatçının ya da dosya adının bir kısmı',
  'Start screen': 'Başlangıç ekranı',
  'Start menu': 'Başlat menüsü',
  'Views and commands': 'Görünümler ve komutlar',
  Items: 'Öğeler',
  'Previous page': 'Önceki sayfa',
  'Next page': 'Sonraki sayfa',
  'Playback commands': 'Oynatma komutları',
  'No Videos folders yet.': 'Henüz video klasörü yok.',
  'Go to My Computer, open a folder, and choose "Use as Videos folder" from the left column. Or import Kiyora\'s folders from Settings.':
    'Bilgisayarım’a gidin, bir klasör açın ve sol sütundan "Video klasörü olarak kullan"ı seçin. Ya da Kiyora\'nın klasörlerini Ayarlar’dan aktarın.',
  'Choose Add a folder… and pick the folder your videos are in, or drop it onto this page. {note}':
    'Klasör ekle…’yi seçip videolarınızın bulunduğu klasörü seçin ya da klasörü bu sayfaya bırakın. {note}',
  'Stop showing "{path}" in My Videos? Nothing on disk is touched.':
    '"{path}" artık Videolarım\'da gösterilmesin mi? Diskteki hiçbir şeye dokunulmaz.',
  'REMOVE VIDEOS FOLDER': 'VİDEO KLASÖRÜNÜ KALDIR',
  'Removed from My Videos': "Videolarım'dan kaldırıldı",
  'Add "{path}" to your Videos library? Everything inside it, including subfolders, will show up in My Videos.':
    '"{path}" video kitaplığınıza eklensin mi? Alt klasörler dahil içindeki her şey Videolarım\'da görünür.',
  'USE AS VIDEOS FOLDER': 'VİDEO KLASÖRÜ OLARAK KULLAN',
  'Added to My Videos': "Videolarım'a eklendi",
  'Use as Videos folder': 'Video klasörü olarak kullan',
  'Removed "{name}" from My Videos': '"{name}", Videolarım\'dan kaldırıldı',
  'No Music folders yet.': 'Henüz müzik klasörü yok.',
  'Go to My Computer, open a folder, and choose "Use as Music folder" from the left column. Or import Kiyora\'s folders from Settings.':
    'Bilgisayarım’a gidin, bir klasör açın ve sol sütundan "Müzik klasörü olarak kullan"ı seçin. Ya da Kiyora\'nın klasörlerini Ayarlar’dan aktarın.',
  'Choose Add a folder… and pick the folder your music are in, or drop it onto this page. {note}':
    'Klasör ekle…’yi seçip müziklerinizin bulunduğu klasörü seçin ya da klasörü bu sayfaya bırakın. {note}',
  'Stop showing "{path}" in My Music? Nothing on disk is touched.':
    '"{path}" artık Müziğim\'de gösterilmesin mi? Diskteki hiçbir şeye dokunulmaz.',
  'REMOVE MUSIC FOLDER': 'MÜZİK KLASÖRÜNÜ KALDIR',
  'Removed from My Music': "Müziğim'den kaldırıldı",
  'Add "{path}" to your Music library? Everything inside it, including subfolders, will show up in My Music.':
    '"{path}" müzik kitaplığınıza eklensin mi? Alt klasörler dahil içindeki her şey Müziğim\'de görünür.',
  'USE AS MUSIC FOLDER': 'MÜZİK KLASÖRÜ OLARAK KULLAN',
  'Added to My Music': "Müziğim'e eklendi",
  'Use as Music folder': 'Müzik klasörü olarak kullan',
  'Removed "{name}" from My Music': '"{name}", Müziğim\'den kaldırıldı',
  'No Pictures folders yet.': 'Henüz resim klasörü yok.',
  'Go to My Computer, open a folder, and choose "Use as Pictures folder" from the left column. Or import Kiyora\'s folders from Settings.':
    'Bilgisayarım’a gidin, bir klasör açın ve sol sütundan "Resim klasörü olarak kullan"ı seçin. Ya da Kiyora\'nın klasörlerini Ayarlar’dan aktarın.',
  'Choose Add a folder… and pick the folder your pictures are in, or drop it onto this page. {note}':
    'Klasör ekle…’yi seçip resimlerinizin bulunduğu klasörü seçin ya da klasörü bu sayfaya bırakın. {note}',
  'Stop showing "{path}" in My Pictures? Nothing on disk is touched.':
    '"{path}" artık Resimlerim\'de gösterilmesin mi? Diskteki hiçbir şeye dokunulmaz.',
  'REMOVE PICTURES FOLDER': 'RESİM KLASÖRÜNÜ KALDIR',
  'Removed from My Pictures': "Resimlerim'den kaldırıldı",
  'Add "{path}" to your Pictures library? Everything inside it, including subfolders, will show up in My Pictures.':
    '"{path}" resim kitaplığınıza eklensin mi? Alt klasörler dahil içindeki her şey Resimlerim\'de görünür.',
  'USE AS PICTURES FOLDER': 'RESİM KLASÖRÜ OLARAK KULLAN',
  'Added to My Pictures': "Resimlerim'e eklendi",
  'Use as Pictures folder': 'Resim klasörü olarak kullan',
  'Removed "{name}" from My Pictures': '"{name}", Resimlerim\'den kaldırıldı',
};
