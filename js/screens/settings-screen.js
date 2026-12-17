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
 * @param {string} [initialPage] ilk gösterilecek sayfa; dil değişince ekran yeniden
 *   kurulurken kullanıcı bulunduğu sayfada (Look) kalsın diye verilir
 * @returns {object} Ayarlar ekranı (browse-screen.js'in ekran nesnesi)
 */
function createSettingsScreen(initialPage = 'general') {
  let page = initialPage; // gösterilen sayfa: 'general', 'look', 'library' ya da 'about'
  // Kiyora masaüstü uygulamasının kütüphane klasörleri (sunucu bulursa); bulunamazsa null
  let kiyoraFolders = null;
  let serverIsRunning = false; // yerel kipteyken arkada server.js de çalışıyor mu

  // Ortak gezinme ekranı: soldaki seçenekler sayfaları değiştirir, sağda satırlar
  const screen = createBrowseScreen({
    watermark: 'settings',
    sectionLabel: t('SETTINGS'),
    title: [t('Settings'), ''],
    view: 'rows',
    modes: [],
  });

  // Mantıksal değeri satırda gösterilecek "On" / "Off" yazısına çevirir
  const onOff = (enabled) => t(enabled ? 'On' : 'Off');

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
    showToast(t('Saved. Hello, {name}.', { name: profile.displayName }));
    showPage();
  }

  // ---------------------------------------------------------------- General (genel)

  /**
   * Bütün videoların kaldığı yer bilgilerini siler (Delete). Önce onay istenir; sonra
   * resume nesnesindeki her anahtar (video yolu) için clearResumePoint çağrılır, o da
   * kaydı silip localStorage'ı günceller. Kaç kayıt silindiği bildirimle söylenir.
   */
  async function forgetResumePoints() {
    const question = t('Forget where every video was stopped, and which ones were watched?');
    if (!(await confirmAction(t('FORGET RESUME POINTS'), question))) return;
    // Object.keys: nesnenin anahtarlarını (burada video yollarını) dizi olarak verir
    const count = Object.keys(appState.resume).length;
    for (const path of Object.keys(appState.resume)) await clearResumePoint(path);
    showToast(
      count > 0
        ? t('Forgot {points}', { points: pluralize(count, 'resume point') })
        : t('There were no resume points'),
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
    if (getSetting('sounds') && !uiSounds.isAvailable()) soundsValue = t('On (no files)');

    return [
      settingRow(
        t('Clock'),
        t(getSetting('clock24') ? '24-hour' : '12-hour'),
        [t('Clock'), t('How the start screen shows the time')],
        cycleSetting('clock24', [false, true]),
      ),
      settingRow(
        t('Slide show interval'),
        t('{count} seconds', { count: getSetting('slideshowSeconds') }),
        [t('Slide show'), t('Seconds each picture stays up')],
        cycleSetting('slideshowSeconds', [3, 5, 8, 12, 20]),
      ),
      settingRow(
        t('Pan and zoom pictures'),
        onOff(getSetting('kenBurns')),
        [t('Pan and zoom'), t('Ken Burns drift during slide shows')],
        cycleSetting('kenBurns', [true, false]),
      ),
      settingRow(
        t('Music visualizer'),
        onOff(getSetting('visualizer')),
        [t('Visualizer'), t('Spectrum bars on the now-playing screen')],
        cycleSetting('visualizer', [true, false]),
      ),
      settingRow(
        t('Play next episode automatically'),
        onOff(getSetting('autoplayNext')),
        [t('Autoplay'), t('Continue to the next video when one ends')],
        cycleSetting('autoplayNext', [true, false]),
      ),
      settingRow(
        t('Subtitles'),
        t(getSetting('subtitles') === 'off' ? 'Off' : 'Automatic'),
        [
          t('Subtitles'),
          t('Pick a track automatically when a video starts, or start with them off'),
        ],
        cycleSetting('subtitles', ['auto', 'off']),
      ),
      settingRow(
        t('Preferred subtitle language'),
        t(preferredLanguage.name),
        [
          t('Subtitle language'),
          t('Embedded track to prefer; the player menu can override per video'),
        ],
        cycleSetting('subtitleLang', languageCodes),
      ),
      settingRow(
        t('Subtitle size'),
        t(getSetting('subtitleSize') === 'large' ? 'Large' : 'Normal'),
        [t('Subtitle size'), t('Cue text size in the video player')],
        cycleSetting('subtitleSize', ['normal', 'large']),
      ),
      settingRow(
        t('The roast'),
        onOff(getSetting('roast')),
        [t('The roast'), t('Declines reaction videos on principle, like Neptune does')],
        cycleSetting('roast', [true, false]),
      ),
      settingRow(
        t('Sounds'),
        soundsValue,
        [
          t('Sounds'),
          t(
            'Navigation tick, select note, error buzz and startup sting (assets/sounds/, replaceable)',
          ),
        ],
        cycleSetting('sounds', [true, false]),
      ),
      settingRow(
        t('Forget resume points'),
        String(Object.keys(appState.resume).length),
        [t('Resume points'), t('Where each video was stopped')],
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
    // uygulanır (body'nin data-theme niteliği değişir, CSS yeni temaya geçer). Tema adları
    // özel ad olduğu için çevrilmez, yalnızca açıklamaları çevrilir.
    const rows = Object.entries(THEMES).map(([themeId, theme]) =>
      settingRow(
        theme.name,
        currentThemeId() === themeId ? '●' : '',
        [theme.name, t(theme.description)],
        async () => {
          await saveSettings({ theme: themeId });
          applyTheme();
          showPage();
          showToast(t('Theme: {name}', { name: theme.name }), 1200);
        },
      ),
    );
    // Arayüz dili: İngilizce ve Türkçe arasında geçiş yapar. Seçim localStorage'a kaydedilir
    // (settings.language). Ekranlar oluşturulurken metinleri o anki dilde yazdığı için dil
    // değişince ekran yığını yeniden kurulur: başlat ekranı ve üstünde bu ekranın Look sayfası.
    // Sayfa yeniden yüklenmez; böylece tarayıcının klasör izinleri ve çalan müzik korunur.
    rows.push(
      settingRow(
        t('Language'),
        LANGUAGES[currentLanguage].name,
        [t('Language'), t('English or Türkçe; menus, messages and forms switch at once')],
        async () => {
          const languageCodes = Object.keys(LANGUAGES);
          const nextIndex = (languageCodes.indexOf(currentLanguage) + 1) % languageCodes.length;
          await saveSettings({ language: languageCodes[nextIndex] });
          applyLanguage();
          restartScreens([createStartScreen, () => createSettingsScreen('look')]);
          showToast(t('Language: {name}', { name: LANGUAGES[currentLanguage].name }), 1200);
        },
        'gear',
      ),
    );
    rows.push(
      settingRow(
        t('Full screen'),
        onOff(Boolean(document.fullscreenElement)),
        [t('Full screen'), t('F toggles this anywhere')],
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
          t('Source'),
          t('Browser folders'),
          [
            t('Source'),
            t('A server.js is running here too; switch to read the whole PC through it'),
          ],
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
          t('Source'),
          t('This PC (server)'),
          [t('Source'), t('Switch to folders you open in the browser; nothing installed')],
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
    const question = t(`Stop showing "{path}" in My ${library.name}? Nothing on disk is touched.`, {
      path: mediaSource.displayPath(root),
    });
    if (!(await confirmAction(t('REMOVE FOLDER'), question))) return;
    appState.roots[library.kind] = appState.roots[library.kind].filter(
      (candidate) => candidate !== root,
    );
    await saveRoots();
    scanCache.clear();
    showToast(t(`Removed "{name}" from My ${library.name}`, { name: folderDisplayName(root) }));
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
      !(await confirmAction(
        t('IMPORT FROM KIYORA'),
        t("Add Kiyora's {count} library folders?", { count: folderCount }),
      ))
    )
      return;
    for (const { kind } of LIBRARIES) {
      appState.roots[kind] = [...new Set(appState.roots[kind].concat(kiyoraFolders[kind]))];
    }
    await saveRoots();
    scanCache.clear();
    showToast(t('Imported'));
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
          sub: upper(t(library.name)),
          kind: library.mediaKind,
          title: [folderDisplayName(root), `${upper(t(library.name))} · ${displayPath}`],
          run: () => removeLibraryFolder(library, root),
        });
      }
    }
    rows.push({
      label: t(mediaSource.local ? 'Open a folder…' : 'Add a folder…'),
      kind: 'plus',
      title: [
        t('Add a folder'),
        t(
          mediaSource.local
            ? 'Pick a folder; it goes into the libraries it has videos, music or pictures for'
            : 'Opens My Computer; pick a folder and choose "Use as … folder"',
        ),
      ],
      run: addLibraryFolder,
    });
    if (kiyoraFolders) {
      rows.push({
        label: t('Import folders from Kiyora'),
        kind: 'up',
        title: ['Kiyora', t('Use the same library folders as the PC app')],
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
    selectElement('.about-source', aboutPage).textContent = t(
      '{note} Plain HTML, CSS and JavaScript.',
      { note: t(sourceNote) },
    );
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
    { label: t('General'), isOn: page === 'general', run: selectPage('general') },
    { label: t('Look'), isOn: page === 'look', run: selectPage('look') },
    { label: t('Library folders'), isOn: page === 'library', run: selectPage('library') },
    { label: t('About Whistler'), isOn: page === 'about', run: selectPage('about') },
    { label: t('Edit profile…'), run: editProfile },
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
      empty: page === 'about' ? null : t('Nothing here.'),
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
