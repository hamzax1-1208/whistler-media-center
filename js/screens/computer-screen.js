'use strict';
/* computer-screen.js — "My Computer" (Bilgisayarım) ekranı ve klasör tarayıcısı.

   İki ekran üretir:
     - createComputerScreen: kullanıcının açtığı klasörler (yerel kip) ya da bilgisayarın
       sürücüleri (sunucu kipi) kutucuklar hâlinde,
     - createFolderScreen: herhangi bir klasörün içeriği (alt klasörler ve oynatılabilir
       dosyalar) satırlar hâlinde.
   Açılan bir klasör, içinde dosyası olduğu kütüphanelere kendiliğinden eklenir.
   Klasör tarayıcısındaki "Use as Videos / Music / Pictures folder" seçenekleri bunu elle
   değiştirir; açılan klasörün içindeki bir alt klasör için de kullanılabilir.
   Kütüphane kökleri (roots) localStorage'daki whistler.state içinde saklanır (saveRoots). */

/**
 * Kullanıcıdan bir klasör seçmesini ister; tarayıcı izni reddederse ya da seçim başarısız
 * olursa nedeni bir ileti kutusunda gösterir.
 * @returns {Promise<{ path: string, name: string }|null>} seçilen klasör; seçilmediyse null
 */
async function pickFolderWithFeedback() {
  try {
    // Yerel kipte File System Access API'nin klasör seçicisi açılır
    return await mediaSource.pickFolder();
  } catch (error) {
    reportProblem('Opening a folder', error);
    await showMessage(t('Folder access'), error.message);
    return null;
  }
}

/**
 * Kullanıcıdan bir klasör ister ve onu içinde dosyası olduğu kütüphanelere ekler; böylece
 * klasör başka bir adım gerekmeden My Videos, My Music ve My Pictures'ta görünür. Nereye
 * eklendiğini kısa bir bildirim (toast) söyler.
 * @param {string} [wantedKind] kullanıcı klasörü özellikle bir kütüphaneye ekliyorsa
 *   'videos', 'music' ya da 'pictures'
 * @returns {Promise<{ path: string, name: string }|null>} seçilen klasör; seçilmediyse null
 */
async function pickFolderIntoLibraries(wantedKind) {
  const folder = await pickFolderWithFeedback();
  if (!folder) return null;
  // Önbelleğe alınmış tarama sonuçlarını sil: kütüphaneler yeni klasörle yeniden taransın
  scanCache.clear();
  // addFolderToLibraries kökleri localStorage'a kaydeder ve bir özet metni döndürür
  showToast(await addFolderToLibraries(folder, wantedKind), 3500);
  return folder;
}

/**
 * "My Computer" ekranını oluşturur. Ekran önce "yükleniyor" iletisiyle açılır, yerler
 * (klasörler ya da sürücüler) arka planda okununca updateSpec ile doldurulur.
 * @returns {object} My Computer ekranı (browse-screen.js'in ekran nesnesi)
 */
function createComputerScreen() {
  // Ortak gezinme ekranı şablonu: soldaki seçenekler (modes) + sağdaki kutucuklar (tiles)
  const screen = createBrowseScreen({
    watermark: 'computer',
    sectionLabel: t('MY COMPUTER'),
    title: [t('My Computer'), ''],
    view: 'tiles',
    modes: [],
    loading: t(mediaSource.local ? 'Looking at the folders you opened' : 'Looking for drives'),
  });

  /** Klasör seçiciyi açar; bir klasör seçilirse yer listesini yeniler. */
  async function openFolderPicker() {
    if (await pickFolderIntoLibraries()) await loadPlaces();
  }

  // Soldaki seçenek listesi: her zaman "Refresh"; yerel kipte en üstte "Open a folder…"
  // (unshift dizinin başına ekler). Sunucu kipinde klasör seçici yoktur, sürücüler listelenir.
  const buildModes = () => {
    const modes = [{ label: t('Refresh'), run: loadPlaces }];
    if (mediaSource.local) modes.unshift({ label: t('Open a folder…'), run: openFolderPicker });
    return modes;
  };

  /**
   * Bir kutucuk seçildiğinde ne olacağını belirler:
   *   - "seç" kutucuğuysa klasör seçiciyi açar,
   *   - erişimi kaybolmuş bir klasörse (tarayıcı yeniden açıldıktan sonra izin ister)
   *     yeniden bağlanmayı dener,
   *   - aksi hâlde klasörün içeriğini gösteren ekranı açar.
   * @param {object} place kutucuğun yer bilgisi ({ path, label, action, missing, ... })
   */
  async function openPlace(place) {
    if (place.action === 'pick') {
      await openFolderPicker();
      return;
    }
    // Klasör tanıtıcısı IndexedDB'de saklıdır ama izni düşmüş olabilir
    if (place.missing) {
      const reconnected = await mediaSource.reconnectMissing(place.label);
      if (!reconnected) {
        showToast(t('Not reconnected'), 1200);
        return;
      }
      scanCache.clear();
    }
    openScreen(createFolderScreen(place.path));
  }

  /**
   * Yerleri okur ve ekranı doldurur. Okuma başarısız olursa ekranda boş liste yerine
   * anlaşılır bir hata iletisi gösterilir (hata ayrıca konsola not edilir).
   */
  async function loadPlaces() {
    try {
      const computer = await mediaSource.listComputer();
      // Her yeri kutucuk nesnesine çevir: yayma (...place) ile özellikleri kopyala, erişimi
      // kaybolmuş olanlara "?" rozeti koy ve seçilince çalışacak fonksiyonu ekle
      const items = computer.items.map((place) => ({
        ...place,
        badge: place.missing ? '?' : place.badge,
        run: () => openPlace(place),
      }));
      screen.updateSpec({
        loading: null,
        modes: buildModes(),
        items,
        status: computer.status,
        empty: t(
          mediaSource.local
            ? 'Nothing opened yet. Choose Open a folder… on the left, or drop a folder onto this page.'
            : 'No drives found.',
        ),
      });
    } catch (error) {
      reportProblem('Loading My Computer', error);
      screen.updateSpec({
        loading: null,
        modes: buildModes(),
        empty: { title: t('This PC could not be read.'), hint: error.message },
      });
    }
  }

  // Ekran hemen döndürülür; yerler arka planda yüklenir (await edilmez)
  loadPlaces();
  return screen;
}

/**
 * Bir klasörün içeriğini gösteren ekranı oluşturur: önce alt klasörler, sonra oynatılabilir
 * dosyalar (video, müzik, resim). Klasör dışı dosyalar (ör. .txt) gösterilmez.
 * @param {string} folderPath klasörün iç yolu (yerel kipte "KlasörAdı/alt/klasör")
 * @returns {object} ekran nesnesi
 */
function createFolderScreen(folderPath) {
  // Kullanıcıya gösterilecek yol ve klasörün adı
  const displayPath = mediaSource.displayPath(folderPath);
  const folderName = folderDisplayName(folderPath);
  // Kütüphane kökleri: localStorage'dan yüklenen uygulama durumunun bir parçası
  const roots = appState.roots;
  let sortBy = 'name'; // sıralama: 'name' (ada göre) ya da 'date' (tarihe göre)
  let listing = null; // klasör okununca { parent, entries }; okunana kadar null

  const screen = createBrowseScreen({
    watermark: 'computer',
    // upper(): dilin kurallarıyla büyük harf (Türkçede "i" -> "İ")
    sectionLabel: upper(folderName),
    title: [folderName, displayPath],
    view: 'rows',
    modes: [],
    loading: t('Reading folder'),
  });

  // Windows'ta yollar büyük / küçük harf duyarsızdır: karşılaştırma küçük harfle yapılır
  const samePath = (first, second) => first.toLowerCase() === second.toLowerCase();
  // Bu klasör verilen kütüphanenin kökleri arasında mı?
  const isLibraryFolder = (kind) => roots[kind].some((root) => samePath(root, folderPath));
  // Klasördeki belirli türden girdiler ('video', 'audio', 'image', 'dir'); okunmadıysa boş
  const entriesOfKind = (kind) =>
    listing ? listing.entries.filter((entry) => entry.kind === kind) : [];

  /**
   * Bu klasörü bir kütüphaneye ekler ya da kütüphaneden çıkarır; iki durumda da önce onay
   * ister. Değişiklik localStorage'a kaydedilir (CRUD'un Create ve Delete adımları):
   *   - ekleme:  roots[kind].push(folderPath)
   *   - silme:   roots[kind] = roots[kind].filter(...)
   * ardından saveRoots() durumu JSON olarak yazar ve ekran (DOM) yeni seçeneklerle güncellenir.
   * Diskteki dosyalara hiçbir zaman dokunulmaz.
   * @param {{kind: string, name: string}} library kütüphane ({ kind: 'music', name: 'Music' })
   */
  async function toggleLibraryFolder({ kind, name }) {
    // Kütüphane adı (name) yalnızca Videos, Music ya da Pictures olabilir; bu yüzden her
    // cümle kütüphane adıyla birlikte sözlükte ayrı durur, yalnızca klasör yolu {path} olarak
    // sonradan doldurulur
    if (isLibraryFolder(kind)) {
      const question = t(`Stop showing "{path}" in My ${name}? Nothing on disk is touched.`, {
        path: displayPath,
      });
      if (!(await confirmAction(t(`REMOVE ${name.toUpperCase()} FOLDER`), question))) return;
      roots[kind] = roots[kind].filter((root) => !samePath(root, folderPath));
      showToast(t(`Removed from My ${name}`));
    } else {
      const question = t(
        `Add "{path}" to your ${name} library? Everything inside it, including subfolders, will show up in My ${name}.`,
        { path: displayPath },
      );
      if (!(await confirmAction(t(`USE AS ${name.toUpperCase()} FOLDER`), question))) return;
      roots[kind].push(folderPath);
      showToast(t(`Added to My ${name}`));
    }
    // Önce kalıcı depolamaya yaz, sonra önbelleği temizle ve seçenekleri yeniden çiz
    // ("Use as ... folder" satırının işareti açık / kapalı olarak güncellenir)
    await saveRoots();
    scanCache.clear();
    screen.updateSpec({ modes: buildModes() });
  }

  /**
   * Bu klasörü unutur: tarayıcı klasöre erişim iznini bırakır, saklanan tanıtıcı silinir.
   * Diskteki hiçbir şey değişmez. Onaydan sonra bir önceki ekrana dönülür.
   */
  async function forgetThisFolder() {
    const question = t(
      'Forget "{path}"? The browser drops its access; nothing on disk is touched.',
      { path: displayPath },
    );
    if (!(await confirmAction(t('FORGET FOLDER'), question))) return;
    await mediaSource.forgetFolder(folderPath);
    scanCache.clear();
    showToast(t('Forgot "{path}"', { path: displayPath }));
    goBack();
  }

  // Bir video dosyasını video oynatıcının beklediği öğe biçimine çevirir; başlık dosya
  // adından ayıklanır (ör. "Film.2019.1080p.mkv" -> "Film"), dizi adı olarak klasör adı
  const toFolderPlayerItem = (entry) => ({
    file: entry,
    path: entry.path,
    label: parseReleaseTitle(entry.name).title,
    series: folderName,
  });

  /**
   * Klasördeki müziği bir dosyadan başlayarak çalar. Parça adları ve sanatçılar için önce
   * dosyaların etiketleri (ID3 vb.) okunur.
   * @param {object[]} audioEntries klasördeki ses dosyaları
   * @param {number} startIndex ilk çalınacak dosyanın sırası
   */
  async function playFolderMusic(audioEntries, startIndex) {
    await mediaSource.loadTags(audioEntries);
    playTracks(audioEntries.map(trackFromFile), startIndex);
  }

  // Sıralama seçeneği için fonksiyon üreten fonksiyon: selectSort('date') çağrısı, seçilince
  // sıralamayı 'date' yapıp listeyi yeniden çizen bir fonksiyon döndürür (closure)
  const selectSort = (newSort) => () => {
    sortBy = newSort;
    showEntries();
  };

  /**
   * Soldaki seçenek listesini klasörün içeriğine göre kurar. Yalnızca anlamlı seçenekler
   * eklenir: video yoksa "Play all videos" görünmez, sayılar parantez içinde yazılır.
   * isOn, seçeneğin yanında açık / kapalı işaretini gösterir.
   * @returns {object[]} seçenekler ({ label, run, isOn })
   */
  function buildModes() {
    const videos = entriesOfKind('video');
    const songs = entriesOfKind('audio');
    const pictures = entriesOfKind('image');
    const modes = [];
    if (listing && listing.parent) modes.push({ label: t('Up one level'), run: () => goBack() });
    modes.push(
      { label: t('Sort by name'), isOn: sortBy === 'name', run: selectSort('name') },
      { label: t('Sort by date'), isOn: sortBy === 'date', run: selectSort('date') },
    );
    if (videos.length > 0) {
      modes.push({
        label: t('Play all videos ({count})', { count: videos.length }),
        run: () => videoPlayer.open(videos.map(toFolderPlayerItem), 0),
      });
    }
    if (songs.length > 0) {
      modes.push({
        label: t('Play all music ({count})', { count: songs.length }),
        run: () => playFolderMusic(songs, 0),
      });
    }
    if (pictures.length > 0) {
      modes.push({
        label: t('Slide show ({count})', { count: pictures.length }),
        run: () => photoViewer.open(pictures, 0, true),
      });
    }
    for (const library of LIBRARIES) {
      modes.push({
        label: t(`Use as ${library.name} folder`),
        isOn: isLibraryFolder(library.kind),
        run: () => toggleLibraryFolder(library),
      });
    }
    // Yalnızca kullanıcının doğrudan açtığı klasör (içindeki bir alt klasör değil)
    // unutulabilir; yolda "/" yoksa bu klasör bir köktür
    if (mediaSource.local && !folderPath.includes('/')) {
      modes.push({ label: t('Forget this folder'), run: forgetThisFolder });
    }
    return modes;
  }

  /**
   * Array.sort için karşılaştırma fonksiyonu: önce klasörler, sonra dosyalar; her grubun
   * içinde ada göre (doğal sıralama: "2" < "10") ya da en yeni önce.
   * Eksi değer "first önce gelir", artı değer "second önce gelir" demektir.
   * @param {object} first birinci girdi
   * @param {object} second ikinci girdi
   * @returns {number} karşılaştırma sonucu
   */
  function compareEntries(first, second) {
    const firstIsFolder = first.kind === 'dir';
    const secondIsFolder = second.kind === 'dir';
    if (firstIsFolder !== secondIsFolder) return firstIsFolder ? -1 : 1;
    // Tarihe göre: değişiklik zamanı (mtime) büyük olan, yani daha yeni olan önce
    if (sortBy === 'date') return (second.mtime || 0) - (first.mtime || 0);
    return naturalCompare(first.name, second.name);
  }

  /**
   * Seçilen girdiyi türüne göre açar. Video, müzik ve resimlerde aynı türdeki bütün
   * dosyalar bir liste olarak verilir; böylece oynatıcıda "sonraki" ile klasörde ilerlenir.
   * @param {object} entry seçilen girdi
   * @param {object[]} sortedEntries ekrandaki sırayla bütün girdiler
   */
  function openEntry(entry, sortedEntries) {
    const ofSameKind = sortedEntries.filter((candidate) => candidate.kind === entry.kind);
    const position = ofSameKind.indexOf(entry);
    switch (entry.kind) {
      case 'dir':
        openScreen(createFolderScreen(entry.path));
        break;
      case 'video':
        videoPlayer.open(ofSameKind.map(toFolderPlayerItem), position);
        break;
      case 'audio':
        playFolderMusic(ofSameKind, position);
        break;
      case 'image':
        photoViewer.open(ofSameKind, position, false);
        break;
      default:
        break;
    }
  }

  /**
   * Bir girdiyi ekrandaki bir satırın tanımına çevirir.
   * @param {object} entry girdi
   * @param {object[]} sortedEntries bütün girdiler (openEntry'ye aktarılır)
   * @returns {object} satır tanımı ({ label, kind, meta, mark, title, run })
   */
  function createEntryRow(entry, sortedEntries) {
    const isFolder = entry.kind === 'dir';
    return {
      label: entry.name,
      kind: entry.kind,
      // Sağdaki küçük bilgi: dosyalarda boyut (ör. "4.2 MB"), klasörlerde boş
      meta: isFolder ? '' : formatBytes(entry.size),
      // Videolarda localStorage'daki kaldığı yer bilgisinden "izlendi / yarım" işareti
      mark: entry.kind === 'video' ? () => resumeMark(entry.path) : null,
      // Satır seçiliyken üst başlıkta görünen iki satır (ad + yol ya da tarih · boyut)
      title: isFolder
        ? [entry.name, mediaSource.displayPath(entry.path)]
        : [stripExtension(entry.name), `${formatDate(entry.mtime)} · ${formatBytes(entry.size)}`],
      run: () => openEntry(entry, sortedEntries),
    };
  }

  /**
   * Girdileri sıralayıp ekrana basar. slice() ile kopya sıralanır: özgün liste
   * (listing.entries) değişmez, sıralama değiştirildiğinde baştan sıralanabilir.
   */
  function showEntries() {
    const sortedEntries = listing.entries.slice().sort(compareEntries);
    screen.updateSpec({
      loading: null,
      modes: buildModes(),
      items: sortedEntries.map((entry) => createEntryRow(entry, sortedEntries)),
      empty: t('Nothing playable in this folder. Only folders and media files are shown.'),
    });
  }

  // Klasörü arka planda oku; okununca göster. Hata olursa (klasör silinmiş, izin yok ...)
  // yalnızca "Up one level" seçeneği ve hatanın açıklaması gösterilir.
  mediaSource
    .listFolder(folderPath)
    .then((folderListing) => {
      listing = folderListing;
      showEntries();
    })
    .catch((error) => {
      reportProblem(`Opening ${displayPath}`, error);
      screen.updateSpec({
        loading: null,
        modes: [{ label: t('Up one level'), run: () => goBack() }],
        empty: { title: t("Can't open this folder."), hint: error.message },
      });
    });
  return screen;
}
