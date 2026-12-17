'use strict';
/* library.js — klasörleri bir kütüphaneye dönüştüren ortak işlemler. js/screens/ altındaki
   ekranlar (Videos, Music, Pictures, My Computer) bunları kullanır.

   Bölümler:
     - scanning:         kütüphane klasörlerini tarayıp medya dosyalarını listeleme
                         (2 dakikalık önbellekle),
     - library folders:  açılan bir klasörü uygun kütüphanelere ekleme (kökler localStorage'a
                         whistler.state içinde kaydedilir),
     - reading file names: "[Grup] Dizi Adı S01 - 03 [1080p].mkv" gibi dosya adlarından
                         başlık, yıl, sezon ve bölüm numarasını düzenli ifadelerle çıkarma,
     - video thumbnails: videolardan küçük resim yakalama (IndexedDB'de saklanır),
     - music:            bir müzik dosyasını ve etiketlerini parça nesnesine dönüştürme. */

// ---------------------------------------------------------------- scanning (tarama)

// Bir tarama sonucunun geçerli sayıldığı süre: 120 000 ms = 2 dakika
const SCAN_CACHE_LIFETIME_MS = 120000;

/**
 * Son taramaların sonuçları. Ekranlar arasında ileri geri gidildiğinde aynı klasörler
 * yeniden taranmaz. Anahtar: türler + kök yolları; değer: { scannedAt, files }.
 * Klasör eklenince ya da kaldırılınca scanCache.clear() ile boşaltılır.
 */
const scanCache = new Map();

/**
 * Bir dizi kütüphane klasörünün altındaki, verilen türlerden bütün medya dosyalarını
 * listeler. Aynı dosya iki kökte birden görünürse (iç içe klasörler) bir kez alınır.
 * @param {string[]} roots kütüphane klasörlerinin yolları
 * @param {string[]} kinds 'video', 'audio' ve / veya 'image'
 * @returns {Promise<object[]>} dosya kayıtları, tekrarsız
 */
async function scanRoots(roots, kinds) {
  // Önbellekte taze bir sonuç varsa onu döndür
  const cacheKey = `${kinds}|${roots.join('|')}`;
  const cached = scanCache.get(cacheKey);
  if (cached && Date.now() - cached.scannedAt < SCAN_CACHE_LIFETIME_MS) return cached.files;

  // Görülen yollar bir Set'te tutulur: "daha önce eklendi mi?" sorusu hızlı yanıtlanır
  const seenPaths = new Set();
  const files = [];
  for (const root of roots) {
    try {
      for (const file of await mediaSource.scanFolder(root, kinds)) {
        if (seenPaths.has(file.path)) continue;
        seenPaths.add(file.path);
        files.push(file);
      }
    } catch (error) {
      // Okunamayan bir klasör (silinmiş, izni düşmüş) diğerlerini gizlememeli:
      // hata konsola not edilir, döngü sonraki kökle devam eder
      reportProblem(`Scanning ${root}`, error);
    }
  }
  scanCache.set(cacheKey, { scannedAt: Date.now(), files });
  return files;
}

/**
 * Henüz hiç klasörü olmayan bir kütüphane ekranının göstereceği metni hazırlar. Metin
 * kipe göre değişir: sunucu kipinde My Computer'a yönlendirir, yerel kipte "klasör ekle"ye;
 * tarayıcı klasör iznini hatırlayabiliyorsa bunu da söyler.
 * @param {string} libraryName 'Videos', 'Music' ya da 'Pictures'
 * @returns {{ title: string, hint: string }} başlık ve yol gösteren açıklama
 */
function describeMissingRoots(libraryName) {
  // libraryName yalnızca üç değerden biri olabildiği için her cümle, kütüphane adı içine
  // yerleşmiş hâliyle sözlükte ayrı ayrı durur (Türkçede ad, cümlenin içinde ek alır)
  const title = t(`No ${libraryName} folders yet.`);
  if (!mediaSource.local) {
    return {
      title,
      hint: t(
        `Go to My Computer, open a folder, and choose "Use as ${libraryName} folder" from the left column. Or import Kiyora's folders from Settings.`,
      ),
    };
  }
  const memoryNote = t(
    mediaSource.canRememberFolders
      ? 'The browser remembers it; nothing gets installed.'
      : 'This browser forgets folders between sessions, so you pick again next time.',
  );
  return {
    title,
    hint: t(
      `Choose Add a folder… and pick the folder your ${libraryName.toLowerCase()} are in, or drop it onto this page. {note}`,
      { note: memoryNote },
    ),
  };
}

// ---------------------------------------------------------------- library folders (kökler)

/**
 * Bir klasörün kullanıcının bildiği adı. Tarayıcıda açılan klasör bir kimlik (id) altında
 * saklanır, bu yüzden iç yolu klasörün adını söylemez; gösterim yolu (display path) söyler.
 * Gösterim yolu " › " ile bölünür ve son parça alınır (pop).
 * @param {string} folderPath klasörün iç yolu
 * @returns {string} ör. "Photos › 2024 › Holiday" için "Holiday"
 */
function folderDisplayName(folderPath) {
  return baseName(mediaSource.displayPath(folderPath).split(' › ').pop());
}

/**
 * Üç kütüphane:
 *   kind:      appState.roots içindeki anahtar (localStorage'daki JSON'da da bu ad geçer),
 *   name:      ekranda görünen ad,
 *   mediaKind: kütüphanenin içerdiği dosya türü.
 */
const LIBRARIES = [
  { kind: 'videos', name: 'Videos', mediaKind: 'video' },
  { kind: 'music', name: 'Music', mediaKind: 'audio' },
  { kind: 'pictures', name: 'Pictures', mediaKind: 'image' },
];

/**
 * Bir kütüphane bir klasörü zaten gösteriyor mu? Üç durumda "evet":
 *   1. klasörün kendisi kök olarak ekli,
 *   2. klasörü içeren bir üst klasör ekli (klasör zaten taranıyor),
 *   3. klasörün içindeki bir ya da daha çok alt klasör ekli (kullanıcı elle ayarlamış).
 * Karşılaştırma küçük harfle yapılır (Windows yolları harf duyarsızdır). Sondaki "/"
 * eklenir ki "Film" ile "Filmler" yanlışlıkla eşleşmesin.
 * @param {string} libraryKind 'videos', 'music' ya da 'pictures'
 * @param {string} folderPath denetlenen klasörün yolu
 * @returns {boolean} kütüphane klasörü zaten kapsıyorsa true
 */
function isFolderInLibrary(libraryKind, folderPath) {
  const wanted = folderPath.toLowerCase();
  return appState.roots[libraryKind].some((root) => {
    const existing = root.toLowerCase();
    return (
      existing === wanted || existing.startsWith(`${wanted}/`) || wanted.startsWith(`${existing}/`)
    );
  });
}

/**
 * Bir kütüphane ekranının sol sütununa "Add a folder…" seçeneğini ekler: normalde sona,
 * ama kütüphane boşken en başa, çünkü o zaman yapılacak tek şey odur. Yayma (...)
 * sözdizimiyle yeni bir dizi oluşturulur; özgün dizi değişmez.
 * @param {object[]} modes ekranın kendi seçenekleri
 * @param {Function} addFolder seçeneğin çalıştıracağı fonksiyon
 * @param {boolean} isLibraryEmpty kütüphanede hiç klasör yoksa true
 * @returns {object[]} yeni seçenek listesi
 */
function withAddFolderMode(modes, addFolder, isLibraryEmpty) {
  const addFolderMode = { label: t('Add a folder…'), run: addFolder };
  return isLibraryEmpty ? [addFolderMode, ...modes] : [...modes, addFolderMode];
}

/**
 * Bir klasör açıldığında hangi klasörlerin kütüphane klasörü olacağına karar verir.
 * Tek türde medya içeren klasör bütün olarak eklenir. Türleri karıştıran bir klasör (içinde
 * Videos, Music ve Pictures olan bir "Media" klasörü gibi) bölünür: her kütüphane kendi
 * türünü içeren alt klasörleri alır. Böylece My Pictures albüm kapaklarıyla dolmaz ve tek
 * tük filmler "Videos" adlı bir diziymiş gibi listelenmez.
 * @param {string} folderPath açılan klasör
 * @param {string[]} subfolders bu türü içeren alt klasörler; '' klasörün kendisi demektir
 * @param {boolean} isMixed klasör birden çok türde medya içeriyorsa true
 * @returns {string[]} kütüphaneye eklenecek yollar
 */
function chooseLibraryRoots(folderPath, subfolders, isMixed) {
  const MAX_SEPARATE_SUBFOLDERS = 4; // bundan fazlaysa bütün klasörü eklemek daha sade
  // Bu türden hiç dosya yoksa bu kütüphaneye bir şey eklenmez
  if (subfolders.length === 0) return [];
  // Bütün klasör şu durumlarda eklenir: karışık değilse, dosyalar doğrudan klasörün
  // kendisindeyse ('' listede) ya da çok fazla ayrı alt klasör varsa
  const mustTakeWhole =
    !isMixed || subfolders.includes('') || subfolders.length > MAX_SEPARATE_SUBFOLDERS;
  if (mustTakeWhole) return [folderPath];
  return subfolders.map((subfolder) => `${folderPath}/${subfolder}`);
}

/**
 * Kullanıcının az önce açtığı bir klasörü, içinde dosyası olduğu kütüphanelere ekler
 * (CRUD'un Create adımı): videoları hemen My Videos'ta, şarkıları My Music'te, fotoğrafları
 * My Pictures'ta görünür. Yeni kökler appState.roots dizilerine eklenir ve saveRoots()
 * ile localStorage'daki whistler.state anahtarına JSON olarak yazılır.
 * @param {{ path: string, name: string }} folder pickFolder ya da fromDrop'un döndürdüğü klasör
 * @param {string} [wantedKind] 'videos', 'music' ya da 'pictures': kullanıcının ekleme
 *   yaptığı kütüphane; klasör içeriği ne olursa olsun oraya da eklenir
 * @returns {Promise<string>} klasörün nereye eklendiğini söyleyen cümle (bildirim için)
 * @throws {TypeError} geçerli bir klasör nesnesi verilmezse
 */
async function addFolderToLibraries(folder, wantedKind) {
  // Parametre denetimi: yanlış kullanım sessizce geçmesin, anlaşılır bir hata fırlatılsın
  if (!folder || typeof folder.path !== 'string') {
    throw new TypeError('addFolderToLibraries needs the folder that was opened');
  }
  // Klasörde hangi türün hangi alt klasörlerde olduğunu bul; bulunamazsa boş kabul et
  let found = { video: [], audio: [], image: [] };
  try {
    found = await mediaSource.findMediaFolders(folder.path);
  } catch (error) {
    reportProblem(`Looking through ${folder.name}`, error);
  }
  // Klasörde kaç farklı tür var? 1'den fazlaysa klasör "karışık" sayılır
  const kindCount = LIBRARIES.filter((library) => found[library.mediaKind].length > 0).length;

  const fitting = []; // bu klasörün ait olduğu kütüphaneler
  const added = []; // bunlardan klasörü henüz içermeyenler (gerçekten eklenenler)
  for (const library of LIBRARIES) {
    let roots = chooseLibraryRoots(folder.path, found[library.mediaKind], kindCount > 1);
    if (roots.length === 0 && library.kind === wantedKind) roots = [folder.path];
    if (roots.length === 0) continue;
    fitting.push(library);
    // Zaten kapsanan yolları ele: aynı klasör iki kez eklenmesin
    const newRoots = roots.filter((root) => !isFolderInLibrary(library.kind, root));
    if (newRoots.length === 0) continue;
    appState.roots[library.kind].push(...newRoots);
    added.push(library);
  }
  // Yalnızca bir şey değiştiyse depolamaya yaz ve tarama önbelleğini temizle
  if (added.length > 0) {
    await saveRoots();
    scanCache.clear();
  }

  // Kütüphane adlarını okunur bir listeye çevirir: "My Videos, My Music and My Pictures".
  // Düzenli ifade son virgülü (ardından başka virgül gelmeyen) " and " ile değiştirir
  // (Türkçede " ve "). $1, düzenli ifadedeki ilk parantez grubunun (son adın) yerini tutar.
  const listNames = (libraries) =>
    libraries
      .map((library) => t(`My ${library.name}`))
      .join(', ')
      .replace(/, ([^,]*)$/, `${t(' and ')}$1`);
  if (added.length > 0) {
    return t('{folder} is now in {libraries}', {
      folder: folder.name,
      libraries: listNames(added),
    });
  }
  if (fitting.length > 0) {
    return t('{folder} is already in {libraries}', {
      folder: folder.name,
      libraries: listNames(fitting),
    });
  }
  return t('Opened {folder}, but found no videos, music or pictures in it', {
    folder: folder.name,
  });
}

// ---------------------------------------------------------------- dosya adlarını okuma
// İnternetten gelen dosya adları çoğunlukla "[Grup] Dizi Adı S01 - 03 [1080p][HEVC].mkv"
// biçimindedir. Aşağıdaki iki fonksiyon (parseReleaseTitle ve parseEpisode) bu adlardan
// okunabilir parçaları (başlık, yıl, sezon, bölüm) düzenli ifadelerle (RegExp) ayıklar.

/**
 * Başlığı değil, kodlamayı anlatan sözcükler (çözünürlük, kaynak, codec, ses, altyazı ...).
 * Başlıktan atılırlar. Set kullanılır: "bu sözcük listede mi?" sorusu çok hızlı yanıtlanır.
 * Liste tek bir metin olarak yazılıp boşluklardan bölünür (split), okunması kolay olsun diye.
 */
const RELEASE_NOISE_WORDS = new Set(
  (
    '2160p 1440p 1080p 1080o 720p 480p 360p 4k uhd bluray blu-ray bdrip bdmv brrip bd webrip web-dl webdl web hdtv dvdrip dvd remux cr adn funi amzn nf ' +
    'x264 x265 h264 h265 hevc avc av1 xvid divx hi10p hi10 8bit 10bit 10bits aac ac3 eac3 dd+ ddp dts flac opus mp3 dual audio dualaudio multi multisub multisubs subs sub subbed dubbed ' +
    'eng engsub english tr turkce türkçe dublaj altyazili altyazılı vostfr jpn jap msubs softsubs subtitle subtitles multiple repack proper uncensored uncut complete batch nced ncop v0 v1 v2 v3'
  ).split(' '),
);

/**
 * Bir dosya / klasör adını sade bir başlığa indirir; varsa yılı ve sezonu da ayıklar.
 * Örnek: "[Grup] Kimi no Na wa (2016) [1080p].mkv" -> { title: "Kimi no Na wa", year: 2016 }
 * Adımlar:
 *   1. uzantıyı, baştaki [Grup] etiketini, diğer [etiket] ve (etiket)leri sil,
 *      nokta ve alt çizgileri boşluğa çevir ("Film.Adi" -> "Film Adi"),
 *   2. birden çok sözcükten oluşan kodlama ifadelerini sil ("10 bit", "dual audio" ...),
 *   3. sözcüklere böl; kodlama sözcüklerini, çözünürlükleri, CRC'leri ve yılı ayıkla,
 *   4. kalan metinden sezon bilgisini ("S02", "Season 2") ayır.
 * @param {string} rawName dosya ya da klasör adı
 * @returns {{ title: string, year: number|null, season: number|null }} başlık, yıl, sezon
 */
function parseReleaseTitle(rawName) {
  let text = stripExtension(rawName)
    .replace(/^\s*\[[^\]]+\]\s*/, '') // baştaki [Grup]
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // diğer her [etiket] ya da (etiket)
    .replace(/[._]/g, ' '); // nokta ve alt çizgi -> boşluk
  // Birden çok sözcüklü kodlama ifadeleri: "10 bit(s)", "dual audio", "multi-subs",
  // "aac 2.0", "h.264 / h 265", "web-dl", "5.1 / 2.0" (ses kanalları). /gi: hepsi, harf duyarsız
  text = text.replace(
    /\b10\s*bits?\b|\bdual\s*audio\b|\bmulti[\s-]*subs?\b|\baac\s*2\s*[.]?\s*0\b|\bh\s*[.]?\s*26[45]\b|\bweb\s*-\s*dl\b|\b[25]\s*[.]\s*[01]\b/gi,
    ' ',
  );
  // Sondaki bölüm aralığı: "- 01 ~ 12" (toplu paketlerde)
  text = text.replace(/\s[-–]\s*\d{1,3}\s*[~\-–]\s*\d{1,3}\s*$/, '');

  // "Film (2001)": yıl çoğunlukla parantez içindedir; parantezler yukarıda diğer
  // etiketlerle birlikte silindiği için yıl özgün addan (rawName) aranır.
  // (?:19|20)\d{2}: 1900-2099 arası dört haneli bir yıl
  const bracketYear = /[([]((?:19|20)\d{2})[)\]]/.exec(rawName);
  let year = bracketYear ? Number(bracketYear[1]) : null;
  // Metni boşluklardan sözcüklere böl, boş parçaları at (filter(Boolean)) ve süz
  const words = text
    .split(/\s+/)
    .filter(Boolean)
    .filter((word) => {
      const lowerWord = word.toLowerCase();
      // "WEB-DL" gibi tireli sözcüklerin ilk parçası da denetlenir
      const firstPart = lowerWord.split('-')[0];
      if (RELEASE_NOISE_WORDS.has(lowerWord) || RELEASE_NOISE_WORDS.has(firstPart)) return false;
      if (word.startsWith('-')) return false;
      if (/^[a-z]*\d{3,4}[pi]$/i.test(word)) return false; // 1080p gibi bir çözünürlük
      if (/^[0-9A-F]{8}$/i.test(word)) return false; // 8 haneli onaltılık CRC sağlama değeri
      if (/^(19|20)\d{2}$/.test(word)) {
        // Yıl parantez içinde verildiyse bu sayı başlığın parçasıdır
        // (ör. "2001 A Space Odyssey (1968)" adındaki 2001)
        if (bracketYear) return true;
        // Değilse ilk görülen yıl alınır ve sözcük başlıktan atılır
        year = year || Number(word);
        return false;
      }
      return true;
    });

  // Kalan sözcükleri birleştir; baştaki ve sondaki tire ve boşlukları temizle
  let title = words
    .join(' ')
    .replace(/[-\s]+$/, '')
    .replace(/^[-\s]+/, '')
    .trim();
  // Sezon: "S2", "S02", "Season 2" ...; eşleşmeden sonraki her şey (.*$) başlıktan atılır.
  // Sezon kesilince başlık boş kalırsa (|| title) özgün başlık korunur.
  let season = null;
  const seasonMatch = /\bS(?:eason)?s?\s*(\d{1,2})\b.*$/i.exec(title);
  if (seasonMatch) {
    season = Number(seasonMatch[1]);
    title =
      title
        .slice(0, seasonMatch.index)
        .replace(/[-\s]+$/, '')
        .trim() || title;
  }
  // Hiç sözcük kalmadıysa (ad yalnızca etiketlerden oluşuyorsa) temizlenmiş metin kullanılır
  return { title: title || stripExtension(text).trim(), year, season };
}

/**
 * Bölüm numarasının yazılış biçimleri, en güvenilirden en az güvenilire doğru. Sıra
 * önemlidir: ilk eşleşen desen kullanılır. hasSeason, desenin sezonu da yakalayıp
 * yakalamadığını söyler (o zaman 1. grup sezon, 2. grup bölümdür).
 */
const EPISODE_PATTERNS = [
  { pattern: /\bS(\d{1,2})\s*E(\d{1,3})\b/i, hasSeason: true }, // S01E03
  { pattern: /\b(\d{1,2})x(\d{1,3})\b/i, hasSeason: true }, // 1x03
  // " - 03" (v2 gibi sürüm eki olabilir); (?!\s*[pi]\b): ardından p / i gelmesin (720p değil)
  { pattern: /\s[-–]\s*(\d{1,3})(?:v\d)?\b(?!\s*[pi]\b)/, hasSeason: false }, // " - 03"
  { pattern: /\b(?:E|Ep|Episode)\s*(\d{1,3})\b/i, hasSeason: false }, // Episode 3
  { pattern: /\b(\d{1,3})\s*$/, hasSeason: false }, // adın en sonundaki bir sayı
];

/**
 * Bir dosya adındaki sezon ve bölüm numarasını bulur.
 * Örnek: "Dizi S01E03 Pilot.mkv" -> { season: 1, episode: 3, before: "Dizi ", after: "Pilot" }
 * @param {string} fileName dosya adı
 * @returns {{ season: number|null, episode: number|null, before: string, after: string }}
 *   before / after: sayının iki yanındaki metin (dizinin adı ve bölümün adı)
 */
function parseEpisode(fileName) {
  // Uzantıyı, baştaki [Grup] etiketini ve diğer [etiket]leri sil; nokta / alt çizgi -> boşluk
  const text = stripExtension(fileName)
    .replace(/^\s*\[[^\]]+\]\s*/, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[._]/g, ' ');
  // Desenleri sırayla dene; ilk eşleşen kazanır
  for (const { pattern, hasSeason } of EPISODE_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    // Bölüm adı: eşleşmeden sonraki metin; baştaki ayraçlar (boşluk, tire, iki nokta) ve
    // sondaki parantez içi ek atılır
    const after = text
      .slice(match.index + match[0].length)
      .replace(/^[\s\-–:]+/, '')
      .replace(/\s*\(.*\)\s*$/, '')
      .trim();
    return {
      season: hasSeason ? Number(match[1]) : null,
      episode: Number(hasSeason ? match[2] : match[1]),
      before: text.slice(0, match.index),
      after,
    };
  }
  // Hiçbir desen tutmadı: bölüm numarası yok
  return { season: null, episode: null, before: text, after: '' };
}

/**
 * Dosya adı bölüm numarasını açıkça belirtiyor mu? (Yalnızca sondaki bir sayı yetmez:
 * "Film 2" bir devam filmi de olabilir.) EPISODE_PATTERNS'taki ilk dört desenin birleşimidir.
 * @param {string} fileName dosya adı
 * @returns {boolean} açık bir bölüm numarası varsa true
 */
function hasExplicitEpisodeNumber(fileName) {
  return /\bS\d{1,2}\s*E\d{1,3}\b|\b\d{1,2}x\d{1,3}\b|\s[-–]\s*\d{1,3}(?:v\d)?\b|\b(?:E|Ep|Episode)\s*\d{1,3}\b/i.test(
    fileName,
  );
}

/**
 * Bir videonun listede alacağı işaret: sonuna kadar izlendi, yarıda bırakıldı ya da
 * hiçbiri. Bilgi localStorage'dan yüklenen resume nesnesinden okunur (Read):
 *   resume[path] = { t: kalınan saniye, done: sonuna kadar izlendi mi }
 * @param {string} path videonun yolu (resume nesnesinin anahtarı)
 * @returns {'full'|'half'|null} dolu daire, yarım daire ya da işaret yok
 */
function resumeMark(path) {
  const resumePoint = appState.resume[path];
  // Kayıt yoksa (null kontrolü) video hiç açılmamıştır
  if (!resumePoint) return null;
  return resumePoint.done ? 'full' : 'half';
}

// ---------------------------------------------------------------- video küçük resimleri
// Her videodan, gizli bir <video> öğesi ve bir <canvas> yardımıyla bir kare yakalanır.
// Kare IndexedDB'de saklanır (localStorage değil: resimler büyüktür ve localStorage'ın
// ~5 MB sınırını hızla doldururdu); böylece her video için yalnızca bir kez üretilir.

// Küçük resim modülü (IIFE): kuyruk ve önbellek dışarıdan görünmez
const videoThumbnails = (() => {
  // 192 x 108 = 16:9 en-boy oranı
  const THUMBNAIL_WIDTH = 192;
  const THUMBNAIL_HEIGHT = 108;
  // Bir video 9 saniyede kare vermezse vazgeçilir (bozuk ya da desteklenmeyen dosya)
  const CAPTURE_TIMEOUT_MS = 9000;
  // Aynı anda en çok iki video çözülür: daha fazlası tarayıcıyı yavaşlatır
  const MAX_PARALLEL_CAPTURES = 2;

  const memoryCache = new Map(); // bu oturumda üretilen / okunan resimler (anahtar -> data URL)
  const waitingJobs = []; // sırada bekleyen işler: { file, resolve }
  let runningCaptures = 0; // şu an çalışan yakalama sayısı

  /**
   * Bekleyen yakalamaları başlatır, aynı anda en çok iki tane. Her iş bitince (başarılı ya
   * da başarısız: finally) sayaç azaltılır ve sıradaki iş başlatılır.
   */
  function runNextJobs() {
    while (runningCaptures < MAX_PARALLEL_CAPTURES && waitingJobs.length > 0) {
      // shift: kuyruğun başındaki işi al (ilk giren ilk çıkar)
      const job = waitingJobs.shift();
      runningCaptures++;
      // Başarısız yakalama null ile sonuçlanır: ekran o zaman genel bir simge gösterir
      captureFrame(job.file)
        .then(job.resolve, () => job.resolve(null))
        .finally(() => {
          runningCaptures--;
          runNextJobs();
        });
    }
  }

  /**
   * Kare (neredeyse) tamamen siyah mı? Siyah kare, tarayıcının videoyu çözemediği anlamına
   * gelir (ör. desteklenmeyen codec). Piksel verisi [R, G, B, A, R, G, B, A, ...] düzenindedir;
   * her pikselin parlaklığı R + G + B toplamıyla kabaca ölçülür.
   * @param {CanvasRenderingContext2D} context karenin çizildiği bağlam
   * @returns {boolean} ortalama parlaklık çok düşükse true
   */
  function isBlankFrame(context) {
    const pixels = context.getImageData(0, 0, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT).data;
    const SAMPLE_STEP = 64; // 64 bayt = 16 piksel: her 16. piksel yeterli bir örnektir
    let brightnessSum = 0;
    for (let i = 0; i < pixels.length; i += SAMPLE_STEP) {
      brightnessSum += pixels[i] + pixels[i + 1] + pixels[i + 2];
    }
    return brightnessSum / (pixels.length / SAMPLE_STEP) < 12;
  }

  /**
   * Bir videoyu ekran dışında yükler, biraz ileri sarar ve o kareyi çizer.
   * Olay sırası: loadedmetadata (süre belli oldu) -> currentTime ayarlanır -> seeked
   * (kare hazır) -> canvas'a çizilir -> JPEG'e çevrilir.
   * @param {object} file video dosyası kaydı
   * @returns {Promise<string>} JPEG data URL; kare çizilemezse reddedilir
   */
  function captureFrame(file) {
    return new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.muted = true;
      // Yalnızca üst veri (süre, boyut) önceden yüklenir, bütün video indirilmez
      video.preload = 'metadata';
      // Her durumda (başarı, hata, zaman aşımı) bir kez çağrılan bitiş fonksiyonu:
      // zamanlayıcıyı iptal eder, videoyu bırakır ve Promise'i sonuçlandırır
      const finish = (dataUrl) => {
        clearTimeout(timeout);
        video.removeAttribute('src');
        video.load();
        if (dataUrl) resolve(dataUrl);
        else reject(new Error('No frame'));
      };
      const timeout = setTimeout(() => finish(null), CAPTURE_TIMEOUT_MS);

      // Videonun %15'ine git (jenerik ve siyah açılışı atlamak için), ama en az 3 saniye,
      // en çok 10 dakika ileri
      video.addEventListener('loadedmetadata', () => {
        video.currentTime = clamp(video.duration * 0.15, 3, 600);
      });
      video.addEventListener('seeked', () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = THUMBNAIL_WIDTH;
          canvas.height = THUMBNAIL_HEIGHT;
          const context = canvas.getContext('2d');
          // Kareyi merkezinden 16:9 olacak biçimde kırp: video daha genişse yanlardan,
          // daha uzunsa (ör. 4:3) üstten ve alttan eşit pay kesilir
          const targetRatio = THUMBNAIL_WIDTH / THUMBNAIL_HEIGHT;
          const videoRatio = video.videoWidth / video.videoHeight || targetRatio;
          let sourceWidth = video.videoWidth;
          let sourceHeight = video.videoHeight;
          let sourceX = 0;
          let sourceY = 0;
          if (videoRatio > targetRatio) {
            sourceWidth = sourceHeight * targetRatio;
            sourceX = (video.videoWidth - sourceWidth) / 2;
          } else {
            sourceHeight = sourceWidth / targetRatio;
            sourceY = (video.videoHeight - sourceHeight) / 2;
          }
          context.drawImage(
            video,
            sourceX,
            sourceY,
            sourceWidth,
            sourceHeight,
            0,
            0,
            THUMBNAIL_WIDTH,
            THUMBNAIL_HEIGHT,
          );
          // JPEG kalitesi 0.72: küçük resim için yeterli, IndexedDB'de az yer kaplar
          finish(isBlankFrame(context) ? null : canvas.toDataURL('image/jpeg', 0.72));
        } catch (error) {
          reportProblem(`Drawing a thumbnail for ${file.name}`, error);
          finish(null);
        }
      });
      video.addEventListener('error', () => finish(null));
      video.src = mediaSource.urlFor(file);
    });
  }

  // Dışarıya açılan arayüz
  return {
    /**
     * Bir videonun küçük resmini verir. Üç katmanlı arama yapılır:
     *   1. bellekteki önbellek (en hızlı),
     *   2. IndexedDB'deki kalıcı önbellek (önceki oturumlardan),
     *   3. ikisinde de yoksa kuyruğa alınıp yeni yakalanır ve iki önbelleğe de yazılır.
     * Anahtar, yol ile değişiklik zamanını (mtime) içerir: dosya değişirse resim yenilenir.
     * @param {object} file video dosyası kaydı
     * @returns {Promise<string|null>} küçük bir JPEG data URL; video çözülemiyorsa null
     */
    async forVideo(file) {
      const cacheKey = `${file.path}|${Math.floor(file.mtime || 0)}`;
      if (memoryCache.has(cacheKey)) return memoryCache.get(cacheKey);
      const stored = await mediaSource.thumbCache.get(cacheKey);
      if (stored) {
        memoryCache.set(cacheKey, stored);
        return stored;
      }
      // Kuyruğa ekle ve sırası gelip yakalanana kadar bekle
      const dataUrl = await new Promise((resolve) => {
        waitingJobs.push({ file, resolve });
        runNextJobs();
      });
      if (dataUrl) {
        memoryCache.set(cacheKey, dataUrl);
        mediaSource.thumbCache.put(cacheKey, dataUrl);
      }
      return dataUrl;
    },
  };
})();

// ---------------------------------------------------------------- music (müzik)

/**
 * Bir müzik dosyasını ve etiketlerini (ID3 / Vorbis / MP4) kütüphanenin ve çaların
 * kullandığı parça nesnesine dönüştürür. Eksik etiketler için mantıklı yedekler kullanılır
 * (|| işleci): başlık yoksa dosya adı, albüm yoksa klasör adı, sanatçı yoksa
 * "Unknown artist".
 * @param {object} file etiketleri okunmuş bir ses dosyası kaydı
 * @returns {object} parça nesnesi
 */
function trackFromFile(file) {
  // Etiketler hiç okunamadıysa boş nesne: aşağıdaki erişimler hata vermesin
  const tags = file.tags || {};
  const folder = file.dir || directoryName(file.path);
  return {
    file,
    path: file.path,
    name: file.name,
    title: tags.title || stripExtension(file.name),
    artist: tags.artist || tags.albumArtist || t('Unknown artist'),
    album: tags.album || folderDisplayName(folder),
    albumArtist: tags.albumArtist || tags.artist || t('Unknown artist'),
    year: tags.year,
    trackNumber: tags.track,
    discNumber: tags.disc || 1,
    genre: tags.genre || t('Unknown genre'),
    duration: tags.duration,
    // Kapak: dosyaya gömülü resim ya da aynı klasördeki ayrı bir kapak resmi dosyası
    hasCover: Boolean(tags.cover || tags.folderCover),
    coverUrl: undefined, // undefined: henüz istenmedi; null: istendi, bulunamadı
    mtime: file.mtime,
  };
}
