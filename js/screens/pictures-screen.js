'use strict';
/* pictures-screen.js — Resimlerim ekranı.

   İki ekran tanımlar:
     createPicturesScreen     resim içeren her klasör için bir karo (2x2 kontak baskı görünümü)
     createPhotoFolderScreen  tek bir klasörün resimleri
   Bir resim açıldığında tam ekran fotoğraf görüntüleyici başlar (js/photo-viewer.js).
   İki ekran da ortak gözatma bileşenini (createBrowseScreen, browse-screen.js) kullanır;
   bu dosya yalnızca hangi öğelerin ve komutların gösterileceğini söyler. */

/**
 * Resimlerim ekranını oluşturur ve kütüphanedeki resim klasörlerini taramaya başlar.
 * @returns {object} Resimlerim ekranı
 */
function createPicturesScreen() {
  // Resimlerim kütüphanesine eklenmiş klasörler (localStorage'daki roots.pictures listesi)
  const roots = appState.roots.pictures || [];
  let folders = []; // taramadan sonra resim klasörleri burada toplanır
  let sortBy = 'name'; // sıralama ölçütü: 'name' (ada göre) ya da 'date' (tarihe göre)

  // Ortak gözatma ekranı: filigran yazısı, başlık, karo görünümü, aranabilir liste ve
  // tarama sürerken gösterilecek bekleme metni
  const screen = createBrowseScreen({
    watermark: 'pictures',
    sectionLabel: t('MY PICTURES'),
    title: [t('My Pictures'), ''],
    view: 'tiles',
    modes: [],
    searchable: true,
    loading: t('Looking through your picture folders'),
  });

  // Sıralama komutu üretir: komut seçilince ölçütü değiştirip listeyi yeniden çizer.
  // İki ok (() => () =>) bir "fonksiyon döndüren fonksiyon"dur: her komuta kendi ölçütü bağlanır.
  const selectSort = (newSort) => () => {
    sortBy = newSort;
    showFolders();
  };
  // Sol sütundaki komutlar: slayt gösterisi, iki sıralama seçeneği ve "Add a folder…".
  // isOn, seçili sıralamanın yanında işaret görünmesini sağlar. Kütüphane boşsa
  // withAddFolderMode klasör ekleme komutunu listenin başına alır.
  const buildModes = () =>
    withAddFolderMode(
      [
        {
          label: t('Play slide show'),
          // bütün klasörlerin resimleri tek listede (flatMap) baştan itibaren gösterilir
          run: () =>
            photoViewer.open(
              folders.flatMap((folder) => folder.files),
              0,
              true,
            ),
        },
        { label: t('Sort by name'), isOn: sortBy === 'name', run: selectSort('name') },
        { label: t('Sort by date'), isOn: sortBy === 'date', run: selectSort('date') },
      ],
      addFolder,
      roots.length === 0,
    );

  /**
   * Bir klasör için karo tanımı üretir. Karonun resmi, klasörün ilk dört resminden oluşan
   * bir kontak baskıdır (mosaic). Karo seçilince o klasörün resim ekranı açılır.
   * @param {object} folder groupByFolder'ın ürettiği klasör kaydı
   * @returns {object} browse-screen'in çizeceği karo tanımı
   */
  const createFolderTile = (folder) => ({
    label: folder.name,
    kind: 'image',
    mosaic: folder.files.slice(0, 4).map((file) => mediaSource.urlFor(file)),
    title: [
      folder.name,
      `${pluralize(folder.files.length, 'picture')} · ${formatDate(folder.mtime)}`,
    ],
    run: () => openScreen(createPhotoFolderScreen(folder)),
  });

  /**
   * Resim dosyalarını bulundukları klasöre göre gruplar.
   * Map kullanılır: anahtar klasör yolu (file.dir), değer o klasörün kaydıdır. Her dosya kendi
   * klasörünün listesine eklenir; klasörün tarihi, içindeki en yeni dosyanın tarihi olur.
   * @param {object[]} files resim dosyası kayıtları (scanRoots'tan gelir)
   * @returns {object[]} klasör kayıtları: { name, dir, files, mtime }
   */
  function groupByFolder(files) {
    const foldersByPath = new Map();
    for (const file of files) {
      // Klasör ilk kez görülüyorsa boş bir kayıt oluştur
      if (!foldersByPath.has(file.dir)) {
        foldersByPath.set(file.dir, {
          name: folderDisplayName(file.dir),
          dir: file.dir,
          files: [],
          mtime: 0,
        });
      }
      const folder = foldersByPath.get(file.dir);
      folder.files.push(file);
      folder.mtime = Math.max(folder.mtime, file.mtime);
    }
    // Map'in değerlerini diziye çevir (yayma işleci ...)
    return [...foldersByPath.values()];
  }

  /**
   * Klasör karolarını seçili ölçüte göre sıralayıp ekrana verir. slice() ile kopya alınır ki
   * asıl dizi bozulmasın. Tarihe göre en yeni başta; ada göre "doğal" sıra (Klasör 2,
   * Klasör 10'dan önce gelir; naturalCompare, utils.js).
   */
  function showFolders() {
    if (roots.length === 0) return;
    const sorted = folders
      .slice()
      .sort((first, second) =>
        sortBy === 'date' ? second.mtime - first.mtime : naturalCompare(first.name, second.name),
      );
    screen.updateSpec({
      modes: buildModes(),
      view: 'tiles',
      items: sorted.map(createFolderTile),
      empty: t('No pictures found in your folders.'),
    });
  }

  /**
   * Kütüphaneyi yükler: klasör yoksa "klasör ekleyin" açıklamasını gösterir; varsa bütün
   * kütüphane klasörlerini yalnızca resim türü için tarar, klasörlere göre gruplar ve
   * durum satırına "N picture in M folder" özetini yazar.
   */
  async function loadLibrary() {
    if (roots.length === 0) {
      screen.updateSpec({
        loading: null,
        empty: describeMissingRoots('Pictures'),
        modes: buildModes(),
      });
      return;
    }
    const files = await scanRoots(roots, ['image']);
    folders = groupByFolder(files);
    screen.updateSpec({
      loading: null,
      status: t('{pictures} in {folders}', {
        pictures: pluralize(files.length, 'picture'),
        folders: pluralize(folders.length, 'folder'),
      }),
    });
    showFolders();
  }

  /**
   * Tarama başarısız olursa (ör. klasör silinmiş ya da izin geri alınmış) ekranı boş bırakmak
   * yerine anlaşılır bir ileti gösterir; teknik ayrıntı konsola yazılır.
   * @param {Error} error yakalanan hata
   */
  function showLoadProblem(error) {
    reportProblem('Loading My Pictures', error);
    screen.updateSpec({
      loading: null,
      empty: { title: t('Your pictures could not be read.'), hint: error.message },
    });
  }

  /**
   * "Add a folder…" komutu: kullanıcıdan bir klasör seçmesini ister, klasör kütüphanelere
   * yerleştirilince (localStorage'a da yazılır) kütüphaneyi yeniden okur (veri EKLEME).
   */
  async function addFolder() {
    if (!mediaSource.local) {
      // sunucu kipinde klasör, Bilgisayarım ekranındaki sürücülerden seçilir
      openScreen(createComputerScreen());
      return;
    }
    // Kullanıcı seçimi iptal ettiyse (false) hiçbir şey yapma
    if (!(await pickFolderIntoLibraries('pictures'))) return;
    screen.updateSpec({ loading: t('Looking through your picture folders'), items: [] });
    await loadLibrary().catch(showLoadProblem);
  }

  // Ekran oluşturulur oluşturulmaz taramayı başlat; ekran tarama bitmeden döndürülür ve
  // tarama sürerken "Looking through…" bekleme metnini gösterir
  loadLibrary().catch(showLoadProblem);
  return screen;
}

/**
 * Tek bir klasörün resimlerini gösteren ekran.
 * @param {{ name: string, files: object[] }} folder gösterilecek klasör kaydı
 * @returns {object} ekran nesnesi
 */
function createPhotoFolderScreen(folder) {
  let sortBy = 'name'; // sıralama ölçütü: 'name' ya da 'date'

  const screen = createBrowseScreen({
    watermark: 'pictures',
    sectionLabel: folder.name,
    title: [folder.name, pluralize(folder.files.length, 'picture')],
    view: 'tiles',
    modes: [],
  });

  // Resimlerin sıralı bir kopyası: tarihe göre eskiden yeniye, ada göre doğal sırayla
  const sortedFiles = () =>
    folder.files
      .slice()
      .sort((first, second) =>
        sortBy === 'date' ? first.mtime - second.mtime : naturalCompare(first.name, second.name),
      );
  const selectSort = (newSort) => () => {
    sortBy = newSort;
    showPictures();
  };
  const buildModes = () => [
    {
      label: t('Play slide show'),
      // vurgu bir resmin üzerindeyse gösteri o resimden başlar, değilse ilk resimden
      run: () =>
        photoViewer.open(
          sortedFiles(),
          screen.focusColumn === 'items' ? screen.itemIndex : 0,
          true,
        ),
    },
    { label: t('Sort by name'), isOn: sortBy === 'name', run: selectSort('name') },
    { label: t('Sort by date'), isOn: sortBy === 'date', run: selectSort('date') },
  ];

  /**
   * Resimleri karo olarak çizer. Her karonun küçük resmi dosyanın kendisidir (thumb);
   * karo seçilince görüntüleyici o resimden, slayt gösterisi olmadan açılır.
   */
  function showPictures() {
    const files = sortedFiles();
    screen.updateSpec({
      modes: buildModes(),
      items: files.map((file, index) => ({
        label: stripExtension(file.name),
        kind: 'image',
        thumb: mediaSource.urlFor(file),
        title: [stripExtension(file.name), formatDate(file.mtime)],
        run: () => photoViewer.open(files, index, false),
      })),
    });
  }

  showPictures();
  return screen;
}
