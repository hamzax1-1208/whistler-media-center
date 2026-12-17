'use strict';
/* settings-screen.js — Ayarlar ekranı.

   Dört sayfadan oluşur: General (genel), Look (görünüm), Library folders (kütüphane
   klasörleri) ve About (hakkında). Sayfalardaki her satırın sağında bir değer yazar;
   satır seçilip Enter'a basılınca değer bir sonrakine geçer (ör. Off -> On) ve hemen
   localStorage'a kaydedilir (saveSettings / saveRoots). Ayrıca "Profile and preferences"
   formu buradan açılır (forms.js).
   Bu ekran CRUD işlemlerinin çoğunun görüldüğü yerdir:
     Read   = satır değerleri getSetting ve appState'ten okunur,
     Update = Enter ile değer değişir ya da profil formu kaydedilir,
     Delete = kütüphane klasörü kaldırılır ya da kaldığı yer bilgileri unutulur,
     Create = yeni klasör eklenir ya da Kiyora'dan klasörler aktarılır. */

/**
 * Ayarlar ekranını oluşturur.
 * @returns {object} Ayarlar ekranı (browse-screen.js'in ekran nesnesi)
 */
function createSettingsScreen() {
  let page = 'general'; // gösterilen sayfa: 'general', 'look', 'library' ya da 'about'
  // Kiyora masaüstü uygulamasının kütüphane klasörleri (sunucu bulursa); bulunamazsa null
  let kiyoraFolders = null;
  let serverIsRunning = false; // yerel kipteyken arkada server.js de çalışıyor mu

  // Ortak gezinme ekranı: soldaki seçenekler sayfaları değiştirir, sağda satırlar
  const screen = createBrowseScreen({
    watermark: 'settings',
    sectionLabel: 'SETTINGS',
    title: ['Settings', ''],
    view: 'rows',
    modes: [],
  });

  // Mantıksal değeri satırda gösterilecek "On" / "Off" yazısına çevirir
  const onOff = (enabled) => (enabled ? 'On' : 'Off');

  /**
   * Sabit bir değer listesinde döngüsel ilerleyen bir satırın eylemini üretir. Dönen
   * fonksiyon her çalıştığında: o anki değerin listedeki yerini bulur, bir sonrakine geçer
   * (sondan sonra başa döner), yeni değeri localStorage'a kaydeder ve sayfayı yeniden
   * çizer; böylece DOM ile depolama her zaman aynı değeri gösterir.
   * [settingName] "hesaplanan özellik adı"dır: { clock24: true } gibi bir nesne oluşturur.
   * @param {string} settingName ayarın adı (ör. 'clock24')
   * @param {Array} values Enter'a her basışta sırayla geçilecek değerler
   * @returns {function(): Promise<void>} satır seçilince çalışacak fonksiyon
   */
  const cycleSetting = (settingName, values) => async () => {
    const nextIndex = (values.indexOf(getSetting(settingName)) + 1) % values.length;
    await saveSettings({ [settingName]: values[nextIndex] });
    showPage();
  };

  /**
   * Bir ayar satırının tanımını kısa yoldan üretir.
   * @param {string} label satırın adı
   * @param {string} value sağda gösterilen değer
   * @param {string[]} title satır seçiliyken üst başlıkta görünen [başlık, açıklama]
   * @param {Function} run satır seçilince çalışacak fonksiyon
   * @param {string} [kind] satırın simgesi; varsayılan dişli çark ('gear')
   * @returns {object} satır tanımı
   */
  const settingRow = (label, value, title, run, kind = 'gear') => ({
    label,
    value,
    kind,
    title,
    run,
  });

  // ---------------------------------------------------------------- profil formu

  /**
   * Profil formunu açar; kaydedilirse değerleri localStorage'a yazar (Update), yeni ses
   * düzeyini hemen uygular, kullanıcıyı adıyla selamlar ve sayfayı yeniden çizer.
   */
  async function editProfile() {
    // Form kapanana kadar bekle; iptal edilirse null döner
    const profile = await formPanel.openProfile();
    if (!profile) return; // iptal edildi
    await saveSettings(profile);
    // save: false -> ses düzeyi zaten profille birlikte kaydedildi, ikinci kez yazılmaz
    setVolume(profile.volume, { announce: false, save: false });
    showToast(`Saved. Hello, ${profile.displayName}.`);
    showPage();
  }

  // ---------------------------------------------------------------- General (genel)

  /**
   * Bütün videoların kaldığı yer bilgilerini siler (Delete). Önce onay istenir; sonra
   * resume nesnesindeki her anahtar (video yolu) için clearResumePoint çağrılır, o da
   * kaydı silip localStorage'ı günceller. Kaç kayıt silindiği bildirimle söylenir.
   */
  async function forgetResumePoints() {
    const question = 'Forget where every video was stopped, and which ones were watched?';
    if (!(await confirmAction('FORGET RESUME POINTS', question))) return;
    // Object.keys: nesnenin anahtarlarını (burada video yollarını) dizi olarak verir
    const count = Object.keys(appState.resume).length;
    for (const path of Object.keys(appState.resume)) await clearResumePoint(path);
    showToast(
      count > 0 ? `Forgot ${pluralize(count, 'resume point')}` : 'There were no resume points',
    );
    showPage();
  }

  /**
   * General sayfasının satırlarını kurar. Her satırın değeri o anki ayardan okunur (Read).
   * @returns {object[]} satır tanımları
   */
  function buildGeneralRows() {
    // Altyazı dili satırı forms.js'teki dil listesinde döner
    const languageCodes = SUBTITLE_LANGUAGES.map((language) => language.code);
    // Kayıtlı dil listede yoksa (eski bir kayıt) ilk dil gösterilir
    const preferredLanguage =
      SUBTITLE_LANGUAGES.find((language) => language.code === getSetting('subtitleLang')) ||
      SUBTITLE_LANGUAGES[0];
    // Sesler açık ama hiçbir ses dosyası bulunamadıysa bunu açıkça yaz
    let soundsValue = onOff(getSetting('sounds'));
    if (getSetting('sounds') && !uiSounds.isAvailable()) soundsValue = 'On (no files)';

    return [
      settingRow(
        'Clock',
        getSetting('clock24') ? '24-hour' : '12-hour',
        ['Clock', 'How the start screen shows the time'],
        cycleSetting('clock24', [false, true]),
      ),
      settingRow(
        'Slide show interval',
        `${getSetting('slideshowSeconds')} seconds`,
        ['Slide show', 'Seconds each picture stays up'],
        cycleSetting('slideshowSeconds', [3, 5, 8, 12, 20]),
      ),
      settingRow(
        'Pan and zoom pictures',
        onOff(getSetting('kenBurns')),
        ['Pan and zoom', 'Ken Burns drift during slide shows'],
        cycleSetting('kenBurns', [true, false]),
      ),
      settingRow(
        'Music visualizer',
        onOff(getSetting('visualizer')),
        ['Visualizer', 'Spectrum bars on the now-playing screen'],
        cycleSetting('visualizer', [true, false]),
      ),
      settingRow(
        'Play next episode automatically',
        onOff(getSetting('autoplayNext')),
        ['Autoplay', 'Continue to the next video when one ends'],
        cycleSetting('autoplayNext', [true, false]),
      ),
      settingRow(
        'Subtitles',
        getSetting('subtitles') === 'off' ? 'Off' : 'Automatic',
        ['Subtitles', 'Pick a track automatically when a video starts, or start with them off'],
        cycleSetting('subtitles', ['auto', 'off']),
      ),
      settingRow(
        'Preferred subtitle language',
        preferredLanguage.name,
        ['Subtitle language', 'Embedded track to prefer; the player menu can override per video'],
        cycleSetting('subtitleLang', languageCodes),
      ),
      settingRow(
        'Subtitle size',
        getSetting('subtitleSize') === 'large' ? 'Large' : 'Normal',
        ['Subtitle size', 'Cue text size in the video player'],
        cycleSetting('subtitleSize', ['normal', 'large']),
      ),
      settingRow(
        'The roast',
        onOff(getSetting('roast')),
        ['The roast', 'Declines reaction videos on principle, like Neptune does'],
        cycleSetting('roast', [true, false]),
      ),
      settingRow(
        'Sounds',
        soundsValue,
        [
          'Sounds',
          'Navigation tick, select note, error buzz and startup sting (assets/sounds/, replaceable)',
        ],
        cycleSetting('sounds', [true, false]),
      ),
      settingRow(
        'Forget resume points',
        String(Object.keys(appState.resume).length),
        ['Resume points', 'Where each video was stopped'],
        forgetResumePoints,
      ),
    ];
  }

  // ---------------------------------------------------------------- Look (görünüm)

  /**
   * Look sayfasının satırlarını kurar: her tema için bir satır (seçili olanın yanında ●),
   * tam ekran satırı ve duruma göre kaynak (Source) satırı.
   * @returns {object[]} satır tanımları
   */
  function buildLookRows() {
    // THEMES nesnesindeki her tema için bir satır; seçilince tema kaydedilir ve hemen
    // uygulanır (body'nin data-theme niteliği değişir, CSS yeni temaya geçer)
    const rows = Object.entries(THEMES).map(([themeId, theme]) =>
      settingRow(
        theme.name,
        currentThemeId() === themeId ? '●' : '',
        [theme.name, theme.description],
        async () => {
          await saveSettings({ theme: themeId });
          applyTheme();
          showPage();
          showToast(`Theme: ${theme.name}`, 1200);
        },
      ),
    );
    rows.push(
      settingRow(
        'Full screen',
        onOff(Boolean(document.fullscreenElement)),
        ['Full screen', 'F toggles this anywhere'],
        () => {
          toggleFullscreen();
          // Tarayıcının tam ekrana geçmesi biraz sürer; değer ondan sonra yeniden okunur
          setTimeout(showPage, 300);
        },
      ),
    );
    // "Source" satırı, klasörleri tarayıcının içinden okumak ile bilgisayarı server.js
    // üzerinden okumak arasında geçiş yapar. Seçim localStorage'daki ayrı bir anahtarda
    // ('whistler.mode') tutulur, çünkü sayfa daha açılırken, durum yüklenmeden önce okunur.
    // Geçişten sonra sayfa yeniden yüklenir (location.reload): kaynak baştan kurulur.
    if (mediaSource.local && serverIsRunning) {
      rows.push(
        settingRow(
          'Source',
          'Browser folders',
          ['Source', 'A server.js is running here too; switch to read the whole PC through it'],
          () => {
            // Anahtarı silmek (Delete) = varsayılana, yani sunucu kipine dön
            localStorage.removeItem('whistler.mode');
            location.reload();
          },
          'drive',
        ),
      );
    }
    if (!mediaSource.local) {
      rows.push(
        settingRow(
          'Source',
          'This PC (server)',
          ['Source', 'Switch to folders you open in the browser; nothing installed'],
          () => {
            // Anahtarı yazmak = bundan sonra her açılışta tarayıcı içi (yerel) kip
            localStorage.setItem('whistler.mode', 'local');
            location.reload();
          },
          'drive',
        ),
      );
    }
    return rows;
  }

  // -------------------------------------------------------- Library folders (kütüphane klasörleri)

  /**
   * Bir klasörü kütüphaneden kaldırır (Delete). Onaydan sonra kök, filter ile listeden
   * çıkarılır (yeni bir dizi oluşur), saveRoots durumu localStorage'a yazar, tarama
   * önbelleği temizlenir ve sayfa yeniden çizilir. Diskteki dosyalara dokunulmaz.
   * @param {object} library kütüphane ({ kind, name, mediaKind })
   * @param {string} root kaldırılacak klasörün yolu
   */
  async function removeLibraryFolder(library, root) {
    const question = `Stop showing "${mediaSource.displayPath(root)}" in My ${library.name}? Nothing on disk is touched.`;
    if (!(await confirmAction('REMOVE FOLDER', question))) return;
    appState.roots[library.kind] = appState.roots[library.kind].filter(
      (candidate) => candidate !== root,
    );
    await saveRoots();
    scanCache.clear();
    showToast(`Removed "${folderDisplayName(root)}" from My ${library.name}`);
    showPage();
  }

  /**
   * Kütüphaneye klasör ekler (Create). Sunucu kipinde klasör seçici olmadığı için
   * My Computer ekranı açılır; kullanıcı orada bir klasöre gidip "Use as … folder" seçer.
   */
  async function addLibraryFolder() {
    if (!mediaSource.local) {
      openScreen(createComputerScreen());
      return;
    }
    if (await pickFolderIntoLibraries()) showPage();
  }

  /**
   * Kiyora masaüstü uygulamasının kütüphane klasörlerini aktarır. Toplam klasör sayısı
   * reduce ile hesaplanır ve onay sorusunda gösterilir. Birleştirmede new Set kullanılır:
   * Set aynı yolu iki kez tutmaz, böylece zaten ekli olan klasörler çoğalmaz.
   */
  async function importKiyoraFolders() {
    const folderCount = LIBRARIES.reduce(
      (count, library) => count + kiyoraFolders[library.kind].length,
      0,
    );
    if (
      !(await confirmAction('IMPORT FROM KIYORA', `Add Kiyora's ${folderCount} library folders?`))
    )
      return;
    for (const { kind } of LIBRARIES) {
      appState.roots[kind] = [...new Set(appState.roots[kind].concat(kiyoraFolders[kind]))];
    }
    await saveRoots();
    scanCache.clear();
    showToast('Imported');
    showPage();
  }

  /**
   * Library folders sayfasının satırlarını kurar: her kütüphanenin her kökü için bir satır
   * (seçilince kaldırma sorusu), ardından "klasör ekle" ve varsa "Kiyora'dan aktar".
   * @returns {object[]} satır tanımları
   */
  function buildLibraryRows() {
    const rows = [];
    for (const library of LIBRARIES) {
      for (const root of appState.roots[library.kind]) {
        const displayPath = mediaSource.displayPath(root);
        rows.push({
          label: displayPath,
          sub: library.name.toUpperCase(),
          kind: library.mediaKind,
          title: [folderDisplayName(root), `${library.name.toUpperCase()} · ${displayPath}`],
          run: () => removeLibraryFolder(library, root),
        });
      }
    }
    rows.push({
      label: mediaSource.local ? 'Open a folder…' : 'Add a folder…',
      kind: 'plus',
      title: [
        'Add a folder',
        mediaSource.local
          ? 'Pick a folder; it goes into the libraries it has videos, music or pictures for'
          : 'Opens My Computer; pick a folder and choose "Use as … folder"',
      ],
      run: addLibraryFolder,
    });
    if (kiyoraFolders) {
      rows.push({
        label: 'Import folders from Kiyora',
        kind: 'up',
        title: ['Kiyora', 'Use the same library folders as the PC app'],
        run: importKiyoraFolders,
      });
    }
    return rows;
  }

  // ---------------------------------------------------------------- About (hakkında)

  /**
   * About sayfasını oluşturur. Metni ve tuş tablosu index.html'deki "about-template"
   * şablonunda yazılıdır; burada şablon kopyalanır ve yalnızca kaynak açıklaması o anki
   * kipe göre (sunucu / klasörleri hatırlayabilen tarayıcı / hatırlayamayan) doldurulur.
   * @returns {DocumentFragment} sayfanın içeriği
   */
  function createAboutPage() {
    const aboutPage = cloneTemplate('about-template');
    let sourceNote =
      'It is reading this PC through the optional server.js. The page also works with no server at all.';
    if (mediaSource.local && mediaSource.canRememberFolders) {
      sourceNote =
        'It reads your folders through the browser. Nothing is installed and nothing runs in the background; you opened the folders once and the browser remembers.';
    } else if (mediaSource.local) {
      sourceNote =
        'It reads your folders through the browser. Nothing is installed. This browser cannot remember folder access between sessions, so you pick the folder again (or drop it onto the page) each time; your library and resume points are kept.';
    }
    selectElement('.about-source', aboutPage).textContent =
      `${sourceNote} Plain HTML, CSS and JavaScript.`;
    return aboutPage;
  }

  // ---------------------------------------------------------------- sayfalar

  // Sayfa seçeneği için fonksiyon üreten fonksiyon (closure): seçilince sayfayı değiştirir
  const selectPage = (newPage) => () => {
    page = newPage;
    showPage();
  };
  // Soldaki seçenekler: dört sayfa (seçili olan işaretli) ve profil formu
  const buildModes = () => [
    { label: 'General', isOn: page === 'general', run: selectPage('general') },
    { label: 'Look', isOn: page === 'look', run: selectPage('look') },
    { label: 'Library folders', isOn: page === 'library', run: selectPage('library') },
    { label: 'About Whistler', isOn: page === 'about', run: selectPage('about') },
    { label: 'Edit profile…', run: editProfile },
  ];

  /**
   * Seçili sayfayı ekrana çizer. Ayar her değiştiğinde yeniden çağrılır; satırlar her
   * seferinde güncel durumdan baştan kurulduğu için ekran ile localStorage hep uyumludur.
   * About sayfası satır değil, "extra" olarak bir şablon içeriği gösterir.
   */
  function showPage() {
    let items = [];
    let extra = null;
    switch (page) {
      case 'look':
        items = buildLookRows();
        break;
      case 'library':
        items = buildLibraryRows();
        break;
      case 'about':
        extra = createAboutPage;
        break;
      default:
        items = buildGeneralRows();
        break;
    }
    screen.updateSpec({
      modes: buildModes(),
      items,
      extra,
      empty: page === 'about' ? null : 'Nothing here.',
    });
  }

  // İki bilgi sonradan gelir ve satır ekler: Kiyora'nın klasörleri ve server.js'in çalışıp
  // çalışmadığı. İkisi de beklenmeden (Promise .then ile) istenir; ekran önce bunlarsız
  // çizilir, bilgi gelince yeniden çizilir. Böylece ekran açılırken gecikme olmaz.
  mediaSource
    .loadKiyoraFolders()
    .then((folders) => {
      kiyoraFolders = folders;
      showPage();
    })
    .catch((error) => reportProblem('Looking for Kiyora', error));
  // Yalnızca yerel kipte sorulur: sunucu kipinde sunucunun çalıştığı zaten bellidir
  if (mediaSource.local) {
    Source.isServerAvailable().then((available) => {
      serverIsRunning = available;
      showPage();
    });
  }

  // İlk çizim
  showPage();
  return screen;
}
