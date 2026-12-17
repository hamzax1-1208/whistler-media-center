'use strict';
/* videos-screen.js — "My Videos" (Videolarım) ekranı.

   Kütüphane klasörlerindeki video dosyaları dizilere (series) ve filmlere gruplanır;
   bir diziye girilince bölüm listesi açılır. Gruplama dosya ve klasör adlarından yapılır
   (library.js'teki parseReleaseTitle ve parseEpisode). Üç görünüm vardır:
     - Series:          diziler ve filmler kutucuk olarak,
     - Folders:         dizi tanımadan, videoların bulunduğu klasörlere göre,
     - Recently added:  en yeni 60 video satır olarak.
   Bölüm satırlarındaki "izlendi / yarım" işaretleri localStorage'daki resume
   kayıtlarından okunur. */

/**
 * Bölüm değil ek içerik barındıran klasör adları: jeneriksiz açılış / kapanış (NCOP /
 * NCED), özel bölümler, OVA'lar, bonuslar, menüler ... Bu klasörlerdeki videolar dizinin
 * "ek"i sayılır ve bölüm numarası almaz. ^...$: adın tamamı eşleşmeli; i: harf duyarsız.
 */
const EXTRAS_FOLDER =
  /^(nc|ncop|nced|ncs|extras?|specials?|ovas?|bonus|ops?|eds?|menus?|creditless|sp)$/i;
// Sezon klasörü: "Season 2", "S2", "s02" ...; 1. grup sezon numarasıdır
const SEASON_FOLDER = /^(?:season|s)\s*(\d{1,2})$/i;

/**
 * Bir videonun hangi diziye ait olduğunu ve kaçıncı bölüm olduğunu, dosya adından ve
 * üstündeki klasörlerden çıkarır. Üç durum vardır:
 *   1. video doğrudan bir kütüphane klasöründe ve adında açık bölüm numarası var
 *      -> kendi klasörü olmayan bir bölüm; dizi adı dosya adından alınır,
 *   2. video doğrudan bir kütüphane klasöründe, bölüm numarası yok -> tek başına bir film,
 *   3. video bir alt klasörde -> dizi adı klasör adından alınır ("Extras" ve "Season 2"
 *      gibi ara klasörler atlanarak).
 * @param {object} file video dosyası kaydı
 * @param {(folder: string) => boolean} isLibraryRoot bir klasör kütüphane kökü mü?
 * @returns {{ seriesKey: string, seriesTitle: string, year: number|null, folder: string,
 *             season: number|null, episode: number|null, isExtra: boolean, isFilm: boolean,
 *             episodeTitle: string|null }} sınıflandırma sonucu
 */
function classifyVideo(file, isLibraryRoot) {
  const parsed = parseEpisode(file.name);
  let folder = file.dir;
  let seriesKey; // aynı diziye ait videoları bir araya toplayan anahtar
  let release; // parseReleaseTitle sonucu: { title, year, season }
  let isExtra = false;
  let isLoose = false; // doğrudan bir kütüphane klasöründe duran film ya da klip
  let folderSeason = null;

  if (isLibraryRoot(folder)) {
    if (parsed.episode !== null && hasExplicitEpisodeNumber(file.name)) {
      // Durum 1: kendi klasörü olmayan bir bölüm; dizinin adı dosya adında, numaranın önünde
      release = parseReleaseTitle(parsed.before || file.name);
      seriesKey = `title|${release.title.toLowerCase()}`;
    } else {
      // Durum 2: tek başına bir film; dosya adıyla anılan kendi kutucuğunu alır.
      // Anahtar dosyanın yoludur, böylece iki film asla aynı gruba düşmez
      isLoose = true;
      release = parseReleaseTitle(file.name);
      seriesKey = `file|${file.path.toLowerCase()}`;
    }
  } else {
    // Durum 3: dizi klasörüne ulaşmak için "Extras" ve "Season 2" klasörlerinden yukarı çık.
    // Ara klasör bir kütüphane kökünün hemen altındaysa atlanmaz (o zaman dizi klasörüdür)
    let folderName = baseName(folder);
    if (EXTRAS_FOLDER.test(folderName) && !isLibraryRoot(directoryName(folder))) {
      isExtra = true;
      folder = directoryName(folder);
      folderName = baseName(folder);
    }
    const seasonMatch = SEASON_FOLDER.exec(folderName);
    if (seasonMatch && !isLibraryRoot(directoryName(folder))) {
      folderSeason = Number(seasonMatch[1]);
      folder = directoryName(folder);
      folderName = baseName(folder);
    }
    release = parseReleaseTitle(folderName);
    seriesKey = `title|${release.title.toLowerCase()}`;
  }

  // Bölüm adı: filmde filmin adı, bölümde numaradan sonraki metin (varsa)
  let episodeTitle = '';
  if (isLoose) episodeTitle = release.title;
  else if (parsed.after) episodeTitle = parseReleaseTitle(parsed.after).title;
  // "v2" bir sürüm ekidir, bölüm adı değil
  if (!episodeTitle || /^v\d$/i.test(episodeTitle)) episodeTitle = null;

  // Sezon dosya adında, klasör adında ya da dizi adında olabilir. ?? (nullish coalescing)
  // işleci soldaki değer null / undefined ise sağdakine geçer; bu sırayla ilk bulunan alınır
  let season = null;
  if (!isLoose) {
    const seasonInName = parsed.before ? parseReleaseTitle(parsed.before).season : null;
    season = parsed.season ?? folderSeason ?? seasonInName ?? release.season ?? null;
  }

  return {
    seriesKey,
    seriesTitle: release.title,
    year: release.year,
    folder,
    season,
    // Ekler ve filmler numarasızdır
    episode: isExtra || isLoose ? null : parsed.episode,
    isExtra,
    isFilm: isLoose,
    episodeTitle,
  };
}

/**
 * Bölümleri önce sezona, sonra numaraya, sonra dosya adına göre sıralar; numarasızlar
 * (ekler) en sona gider (numarası yoksa Infinity, yani sonsuz büyük sayılır).
 * || zinciri: ilk karşılaştırma eşitse (0) bir sonrakine geçilir.
 * @param {object} first birinci bölüm
 * @param {object} second ikinci bölüm
 * @returns {number} Array.sort için karşılaştırma sonucu
 */
function compareEpisodes(first, second) {
  return (
    (first.season || 0) - (second.season || 0) ||
    (first.episode ?? Infinity) - (second.episode ?? Infinity) ||
    naturalCompare(first.name, second.name)
  );
}

/**
 * Video dosyalarını dizilere gruplar. Her dosya sınıflandırılır; aynı seriesKey'e sahip
 * dosyalar aynı grubun bölümleri olur. Grubun tarihi (mtime) en yeni bölümün tarihidir.
 * @param {object[]} files video dosyası kayıtları; her birine season, episode, isExtra
 *   ve episodeTitle alanları eklenir
 * @param {string[]} roots video kütüphanesi klasörleri
 * @returns {Array<{ title: string, year: number|null, dir: string, isFilm: boolean,
 *                   episodes: object[], mtime: number }>} diziler ve filmler
 */
function groupIntoSeries(files, roots) {
  // Yolları karşılaştırılabilir yap: sondaki / ya da \ işaretlerini sil, küçük harfe çevir
  const normalize = (folder) => folder.replace(/[\\/]+$/, '').toLowerCase();
  const normalizedRoots = roots.map(normalize);
  const isLibraryRoot = (folder) => normalizedRoots.includes(normalize(folder));

  // Map: anahtar -> dizi; ekleme sırası korunur
  const seriesByKey = new Map();
  for (const file of files) {
    const details = classifyVideo(file, isLibraryRoot);
    // Bu anahtarla ilk kez karşılaşılıyorsa yeni bir dizi oluştur
    if (!seriesByKey.has(details.seriesKey)) {
      seriesByKey.set(details.seriesKey, {
        title: details.seriesTitle,
        year: details.year,
        dir: details.folder,
        isFilm: details.isFilm, // dizi değil, tek bir film
        episodes: [],
        mtime: 0,
      });
    }
    const series = seriesByKey.get(details.seriesKey);
    // Object.assign: sınıflandırma bilgilerini dosya kaydının üzerine kopyalar
    Object.assign(file, {
      season: details.season,
      episode: details.episode,
      isExtra: details.isExtra,
      episodeTitle: details.episodeTitle,
    });
    series.episodes.push(file);
    series.mtime = Math.max(series.mtime, file.mtime);
  }

  // Map'in değerlerini diziye çevir ve her dizinin bölümlerini sırala
  const allSeries = [...seriesByKey.values()];
  for (const series of allSeries) series.episodes.sort(compareEpisodes);
  return allSeries;
}

/**
 * Bir bölümün listelerde ve oynatıcıda görünen adı: bölüm adı varsa o, yoksa
 * "Episode 3", o da yoksa dosya adından temizlenmiş başlık.
 * @param {object} file bölümün dosya kaydı
 * @returns {string} gösterilecek ad
 */
function episodeLabel(file) {
  if (file.episodeTitle) return file.episodeTitle;
  if (file.episode !== null && file.episode !== undefined) {
    return t('Episode {number}', { number: file.episode });
  }
  return parseReleaseTitle(file.name).title;
}

/**
 * Bir video dosyasını video oynatıcının kuyruğundaki bir öğeye çevirir.
 * @param {object} file video dosyası kaydı
 * @returns {{file: object, path: string, label: string, series: string}} oynatıcı öğesi
 */
function toPlayerItem(file) {
  return {
    file,
    path: file.path,
    label: episodeLabel(file),
    series: file.seriesTitle || folderDisplayName(file.dir),
  };
}

/**
 * Bir bölümün satır tanımını kurar.
 * @param {object} file bölümün dosya kaydı
 * @param {object[]} queue bölümün içinde oynatılacağı liste; oynatıcıda "sonraki" bir
 *   sonraki bölüme gider
 * @returns {object} satır tanımı
 */
function createEpisodeRow(file, queue) {
  const tags = file.tags || {};
  const label = episodeLabel(file);

  // Numara sütunu: "03" ya da sezonla birlikte "2×03"; padStart iki haneye tamamlar
  let number = null;
  if (file.episode !== null && file.episode !== undefined) {
    const paddedEpisode = String(file.episode).padStart(2, '0');
    number = file.season ? `${file.season}×${paddedEpisode}` : paddedEpisode;
  }
  // Üst başlığın ikinci satırı: dizi adı · çözünürlük · codec (bilinenler)
  const details = [file.seriesTitle || folderDisplayName(file.dir)];
  if (tags.width) details.push(`${tags.width}×${tags.height}`);
  if (tags.codec) details.push(tags.codec);

  return {
    label,
    number,
    kind: 'video',
    // Satırın önündeki nokta; fonksiyon olduğu için her çizimde localStorage'daki güncel
    // değer okunur (video izlendikten sonra geri dönülünce işaret hemen değişir)
    mark: () => resumeMark(file.path),
    // Sağdaki bilgi: süre biliniyorsa süre, değilse dosyanın tarihi
    meta: tags.duration ? formatTime(tags.duration) : formatDate(file.mtime),
    title: [label, details.join(' · ')],
    run: () => videoPlayer.open(queue.map(toPlayerItem), queue.indexOf(file)),
  };
}

/**
 * "My Videos" ekranını oluşturur. Ekran önce "yükleniyor" iletisiyle açılır; klasörler
 * taranıp videolar gruplanınca doldurulur.
 * @returns {object} My Videos ekranı
 */
function createVideosScreen() {
  // Video kütüphanesinin kökleri (localStorage'dan yüklenen durumdan); yoksa boş dizi
  const roots = appState.roots.videos || [];
  const NOTHING_FOUND = t('No videos found in your folders.');
  let files = []; // taranan bütün video dosyaları
  let allSeries = []; // gruplanmış diziler ve filmler
  let view = 'series'; // görünüm: 'series', 'folders' ya da 'recent'
  let sortBy = 'name'; // sıralama: 'name' ya da 'date'

  // searchable: true -> bu ekranda arama formu açılabilir
  const screen = createBrowseScreen({
    watermark: 'videos',
    sectionLabel: t('MY VIDEOS'),
    title: [t('My Videos'), ''],
    view: 'tiles',
    modes: [],
    searchable: true,
    loading: t('Looking through your video folders'),
  });

  // Görünüm ve sıralama seçenekleri için fonksiyon üreten fonksiyonlar (closure)
  const selectView = (newView) => () => {
    view = newView;
    showItems();
  };
  const selectSort = (newSort) => () => {
    sortBy = newSort;
    showItems();
  };
  // Soldaki seçenekler: üç görünüm, iki sıralama ve "Add a folder…"
  const buildModes = () =>
    withAddFolderMode(
      [
        { label: t('Series'), isOn: view === 'series', run: selectView('series') },
        { label: t('Folders'), isOn: view === 'folders', run: selectView('folders') },
        { label: t('Recently added'), isOn: view === 'recent', run: selectView('recent') },
        { label: t('Sort by name'), isOn: sortBy === 'name', run: selectSort('name') },
        { label: t('Sort by date'), isOn: sortBy === 'date', run: selectSort('date') },
      ],
      addFolder,
      roots.length === 0,
    );

  // Grupları karşılaştırır: tarihe göre en yeni önce, ada göre doğal sıralama
  const compareGroups = (first, second) =>
    sortBy === 'date' ? second.mtime - first.mtime : naturalCompare(first.title, second.title);

  /**
   * Bir film, dizi ya da klasör için kutucuk tanımı kurar; resmi ilk videodan yakalanan
   * bir karedir. thumb bir fonksiyondur: resim yalnızca kutucuk ekranda görününce istenir.
   * @param {object} group grup (dizi, film ya da klasör)
   * @returns {object} kutucuk tanımı
   */
  const createGroupTile = (group) => {
    if (group.isFilm) {
      // Filmin listelenecek bölümü yoktur: kutucuğu seçmek filmi doğrudan oynatır
      const film = group.episodes[0];
      return {
        label: group.title,
        kind: 'video',
        title: [group.title, group.year ? `${t('Film')} · ${group.year}` : t('Film')],
        thumb: () => videoThumbnails.forVideo(film),
        run: () => videoPlayer.open([toPlayerItem(film)], 0),
      };
    }
    const episodeCount = group.episodes.length;
    const yearNote = group.year ? ` · ${group.year}` : '';
    return {
      label: group.title,
      kind: 'video',
      title: [group.title, `${pluralize(episodeCount, 'episode')}${yearNote}`],
      thumb: () => videoThumbnails.forVideo(group.episodes[0]),
      badge: String(episodeCount),
      run: () => openScreen(createEpisodesScreen(group)),
    };
  };

  /**
   * Ekranın altındaki durum satırı: kaç video var ve bunlar kaç dizi, kaç film ediyor.
   * @returns {string} ör. "42 videos · 3 series · 5 films"
   */
  function describeLibrary() {
    const filmCount = allSeries.filter((group) => group.isFilm).length;
    const seriesCount = allSeries.length - filmCount;
    const parts = [pluralize(files.length, 'video')];
    if (seriesCount > 0) parts.push(t('{count} series', { count: seriesCount }));
    if (filmCount > 0) parts.push(pluralize(filmCount, 'film'));
    return parts.join(' · ');
  }

  /**
   * Videoları, dizi tanımayı yok sayarak bulundukları klasöre göre gruplar ("Folders"
   * görünümü). Dizi adı yanlış tanındığında kullanıcıya bir yedek yol sunar.
   * @returns {object[]} klasör grupları
   */
  function groupByFolder() {
    const folders = new Map();
    for (const file of files) {
      if (!folders.has(file.dir)) {
        folders.set(file.dir, {
          title: folderDisplayName(file.dir),
          dir: file.dir,
          episodes: [],
          mtime: 0,
        });
      }
      const folder = folders.get(file.dir);
      folder.episodes.push(file);
      folder.mtime = Math.max(folder.mtime, file.mtime);
    }
    return [...folders.values()];
  }

  /**
   * Seçili görünüme göre öğeleri kurar ve ekranı tek bir updateSpec çağrısıyla günceller.
   * Kütüphanenin hiç klasörü yoksa bir şey yapılmaz (o durumu loadLibrary gösterir).
   */
  function showItems() {
    if (roots.length === 0) return;
    const changes = { modes: buildModes(), empty: NOTHING_FOUND };
    switch (view) {
      // Son eklenenler: tarihe göre sırala, ilk 60'ı satır olarak göster. slice() ile
      // kopya sıralanır, files dizisinin sırası bozulmaz
      case 'recent': {
        const RECENT_LIMIT = 60;
        const recentFiles = files
          .slice()
          .sort((first, second) => second.mtime - first.mtime)
          .slice(0, RECENT_LIMIT);
        changes.view = 'rows';
        changes.items = recentFiles.map((file) => createEpisodeRow(file, recentFiles));
        break;
      }
      case 'folders':
        changes.view = 'tiles';
        changes.items = groupByFolder().sort(compareGroups).map(createGroupTile);
        break;
      default:
        changes.view = 'tiles';
        changes.items = allSeries.slice().sort(compareGroups).map(createGroupTile);
        break;
    }
    screen.updateSpec(changes);
  }

  /**
   * Kütüphaneyi yükler: klasörleri tarar (scanRoots, önbellekli), videoları dizilere
   * gruplar, durum satırını yazar ve öğeleri gösterir. Hiç klasör yoksa yol gösteren bir
   * ileti çıkar.
   */
  async function loadLibrary() {
    if (roots.length === 0) {
      screen.updateSpec({
        loading: null,
        empty: describeMissingRoots('Videos'),
        modes: buildModes(),
      });
      return;
    }
    files = await scanRoots(roots, ['video']);
    allSeries = groupIntoSeries(files, roots);
    screen.updateSpec({
      loading: null,
      status: describeLibrary(),
    });
    showItems();
  }

  /**
   * Yükleme başarısız olursa boş ekran yerine anlaşılır bir hata iletisi gösterir.
   * @param {Error} error oluşan hata
   */
  function showLoadProblem(error) {
    reportProblem('Loading My Videos', error);
    screen.updateSpec({
      loading: null,
      empty: { title: t('Your videos could not be read.'), hint: error.message },
    });
  }

  /**
   * Bu kütüphane için yeni bir klasör ister (Create) ve kütüphaneyi yeniden okur.
   */
  async function addFolder() {
    if (!mediaSource.local) {
      openScreen(createComputerScreen()); // sunucu kipinde klasör sürücülerden seçilir
      return;
    }
    if (!(await pickFolderIntoLibraries('videos'))) return;
    screen.updateSpec({ loading: t('Looking through your video folders'), items: [] });
    await loadLibrary().catch(showLoadProblem);
  }

  // Ekran hemen döndürülür, kütüphane arka planda yüklenir
  loadLibrary().catch(showLoadProblem);
  return screen;
}

/**
 * Bir dizinin (ya da bir klasörün) bölüm listesi ekranı.
 * @param {{ title: string, episodes: object[] }} series dizi
 * @returns {object} ekran nesnesi
 */
function createEpisodesScreen(series) {
  const episodes = series.episodes;
  let sortBy = 'episode'; // sıralama: 'episode', 'name' ya da 'date'
  // Her bölüme dizi adını yaz: oynatıcı ve satırlar bu adı gösterir
  for (const episode of episodes) episode.seriesTitle = series.title;

  // numbered: true -> satırların solunda bölüm numarası sütunu bulunur
  const screen = createBrowseScreen({
    watermark: 'videos',
    sectionLabel: series.title,
    title: [series.title, pluralize(episodes.length, 'episode')],
    view: 'rows',
    numbered: true,
    modes: [],
  });

  // Bölüm izlendi mi? resume kaydı var ve done: true ise evet (localStorage'dan okunur)
  const isWatched = (episode) =>
    Boolean(appState.resume[episode.path] && appState.resume[episode.path].done);
  const selectSort = (newSort) => () => {
    sortBy = newSort;
    showEpisodes();
  };

  /**
   * Dizinin bütün bölümlerini izlendi olarak işaretler (Update). Onaydan sonra her bölüm
   * için { t: 0, done: true } kaydı saveResumePoint ile localStorage'a yazılır ve liste
   * yeniden çizilir; satırlardaki işaretler hemen dolu daireye döner.
   */
  async function markAllWatched() {
    const question = t('Mark all {count} episodes of {series} as watched?', {
      count: episodes.length,
      series: series.title,
    });
    if (!(await confirmAction(t('MARK AS WATCHED'), question))) return;
    for (const episode of episodes) await saveResumePoint(episode.path, { t: 0, done: true });
    showEpisodes();
  }

  // Soldaki seçenekler: oynat, baştan oynat, üç sıralama ve hepsini izlendi işaretle
  const buildModes = () => [
    {
      label: t('Play'),
      run: () => {
        // İzlenmemiş ilk bölümden devam et; hepsi izlendiyse ilk bölümden başla
        const nextEpisode = episodes.find((episode) => !isWatched(episode)) || episodes[0];
        videoPlayer.open(episodes.map(toPlayerItem), episodes.indexOf(nextEpisode));
      },
    },
    { label: t('Play from start'), run: () => videoPlayer.open(episodes.map(toPlayerItem), 0) },
    { label: t('Sort by episode'), isOn: sortBy === 'episode', run: selectSort('episode') },
    { label: t('Sort by name'), isOn: sortBy === 'name', run: selectSort('name') },
    { label: t('Sort by date'), isOn: sortBy === 'date', run: selectSort('date') },
    { label: t('Mark all as watched'), run: markAllWatched },
  ];

  /** Bölümleri seçili sıralamayla ekrana çizer. */
  function showEpisodes() {
    const sorted = episodes.slice(); // kopya; zaten bölüm sırasındadır
    if (sortBy === 'name') {
      sorted.sort((first, second) =>
        naturalCompare(first.episodeTitle || first.name, second.episodeTitle || second.name),
      );
    } else if (sortBy === 'date') {
      sorted.sort((first, second) => first.mtime - second.mtime);
    }
    screen.updateSpec({
      modes: buildModes(),
      items: sorted.map((file) => createEpisodeRow(file, sorted)),
    });
  }

  showEpisodes();
  // Süreler ve çözünürlükler, dosyaların başlık bilgileri okununca görünür: liste önce
  // bunlarsız çizilir, etiketler (IndexedDB önbellekli) okununca yeniden çizilir
  mediaSource
    .loadTags(episodes)
    .then(showEpisodes)
    .catch((error) => reportProblem(`Reading the details of ${series.title}`, error));
  return screen;
}
