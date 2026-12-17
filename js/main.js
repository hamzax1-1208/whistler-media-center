'use strict';
/* main.js — uygulamanın giriş noktası (başlatıcı dosya).

   Diğer bütün betikler yalnızca fonksiyon, sabit ve nesne TANIMLAR; hiçbiri kendi başına
   uygulamayı çalıştırmaz. Bu dosya ise en son yüklenir ve uygulamayı ayağa kaldırır:
     1. Medyanın nereden okunacağını seçer (tarayıcı klasörleri ya da isteğe bağlı server.js).
     2. Daha önceki ziyaretlerde kaydedilen durumu (localStorage) yükler.
     3. Kayıtlı temayı ve ses düzeyini uygular.
     4. Başlat ekranını açar ve sayfa genelindeki olay dinleyicilerini bağlar.

   Yükleme sırası önemlidir, çünkü betikler ES modülü değil, klasik <script> etiketleridir
   (modüller file:// üzerinden açılan sayfada tarayıcı tarafından engellenir). Bir dosya,
   kendinden ÖNCE yüklenen dosyaların global tanımlarını kullanabilir. Sıra, index.html'in
   sonundaki <script> etiketlerinde görülür:
     utils -> parsers -> source -> state -> ui -> forms -> navigation -> library ->
     browse-screen -> üç oynatıcı -> ekranlar -> input -> main                            */

/**
 * Hatırlanan klasörlere yeni oturumda yeniden erişim izni ister.
 *
 * Tarayıcılar güvenlik gereği, bir sayfanın diskteki klasörü okumasına her oturumda yeniden
 * kullanıcı onayıyla izin verir. İki durum vardır:
 *  - Chrome ve Edge: Klasörün kendisini (FileSystemDirectoryHandle) IndexedDB'de saklayabilir.
 *    Kullanıcıya tek bir soru sorulur, "Reconnect" denince bütün klasörlerin izni yenilenir.
 *  - Firefox ve Safari: Klasör erişimini oturumlar arasında hiç saklayamaz. Bu yüzden her
 *    klasör için "aynı klasörü yeniden seçin" denir. Klasörün kimliği (id) localStorage'daki
 *    kayıtta durduğundan, yeniden seçilen klasör aynı kimliği alır; kütüphane ve kaldığı yer
 *    kayıtları böylece kaldığı yerden eşleşir.
 * İşlem bitince tarama önbelleği temizlenir ve ekran yeniden çizilir ki yeni erişilebilen
 * dosyalar listede görünsün.
 */
async function reconnectFolders() {
  // canRememberFolders: tarayıcı klasör erişimini saklayabiliyor mu (Chrome/Edge: evet)
  if (mediaSource.canRememberFolders) {
    const answer = await showDialog({
      title: t('Reconnect folders'),
      text: t(
        'The browser remembers your folders but needs your OK before reading them again this session.',
      ),
      buttons: ['Reconnect', 'Later'],
    });
    // showDialog basılan düğmenin sırasını döndürür: 0 = "Reconnect", 1 = "Later"
    if (answer !== 0) return;
    const reconnected = await mediaSource.reconnect();
    showToast(t(reconnected ? 'Folders reconnected' : 'Some folders were not reconnected'), 1600);
  } else {
    // Firefox / Safari: erişimi kaybolan her klasör için kullanıcıdan sırayla yeniden seçim iste
    for (const folderName of mediaSource.missingFolders()) {
      const answer = await showDialog({
        title: t('Pick the folder again'),
        text: t(
          'This browser doesn\'t keep folder access between sessions. Pick "{name}" again to carry on where you left off, or drop it onto the page.',
          { name: folderName },
        ),
        buttons: ['Pick folder', 'Later'],
      });
      // "Later" denirse kalan klasörleri de sormadan döngüden çık; kullanıcı sonra seçebilir
      if (answer !== 0) break;
      const reconnected = await mediaSource.reconnectMissing(folderName);
      showToast(
        t(reconnected ? '{name} reconnected' : '{name} not reconnected', { name: folderName }),
        1500,
      );
    }
  }
  // eski tarama sonuçları erişimsiz klasörlere göre üretilmişti: temizle ve ekranı yeniden çiz
  scanCache.clear();
  rerenderCurrentScreen();
}

/**
 * Kaydedilmiş durumu (kütüphane klasörleri, kaldığı yerler, ayarlar) yükler.
 *
 * Asıl okuma mediaSource.loadState() içinde yapılır (tarayıcı kaynağında localStorage'dan,
 * sunucu kaynağında server.js'ten). Burada ikinci bir güvenlik katmanı vardır: okuma tamamen
 * başarısız olursa kullanıcıya kısa bir bildirim gösterilir ve uygulama boş bir kütüphaneyle
 * açılmaya devam eder. Ardından üç ana parçanın (roots, resume, settings) her biri ayrı ayrı
 * denetlenir; eksik olan parça boş bir değerle doldurulur. Böylece kodun geri kalanı
 * "appState.roots tanımsız" gibi hatalarla hiç karşılaşmaz.
 */
async function loadSavedState() {
  try {
    appState = await mediaSource.loadState();
  } catch (error) {
    // teknik ayrıntı konsola, anlaşılır ileti ekrana
    reportProblem('Loading the saved state', error);
    showToast(t('Your saved settings could not be read; starting fresh'), 3000);
  }
  // null / undefined koruması: eksik parça varsa boş yapıyla tamamla
  appState.roots = appState.roots || { videos: [], music: [], pictures: [] };
  appState.resume = appState.resume || {};
  appState.settings = appState.settings || {};
}

/**
 * Uygulamayı başlatır. Adımlar sırayla ve bekleyerek (await) yapılır, çünkü her adım bir
 * öncekinin sonucuna dayanır: tema ve ses düzeyi ayarlardan okunur, ayarlar da kaynaktan
 * yüklenir.
 */
async function startApp() {
  // 0. Dil: kayıtlı durum henüz yokken tarayıcının diline göre (erken bir hata iletisi de
  //    doğru dilde çıksın); durum yüklenince kayıtlı dil seçimiyle yeniden uygulanır
  applyLanguage();
  // 1. Kaynak seçimi: sayfa server.js tarafından mı sunuluyor, yoksa tarayıcı klasörleri mi?
  mediaSource = await Source.detect();
  // 2. localStorage'daki kayıtlı durumu belleğe (appState) al
  await loadSavedState();
  // 3. Görünüm: kayıtlı dili ve temayı uygula, kayıtlı ses düzeyini sessizce ayarla
  applyLanguage();
  applyTheme();
  setVolume(getSetting('volume'), { announce: false, save: false });
  // 4. İlk ekran: başlat menüsü. Ekran yığınının en altında hep bu ekran durur.
  openScreen(createStartScreen());

  // Arayüz seslerinin dosyaları yüklenmeye başlasın (hangisinin var olduğu da böylece anlaşılır)
  uiSounds.probe();
  // Tarayıcılar, kullanıcı bir tuşa basmadan ses çalınmasına izin vermez. Bu yüzden açılış
  // sesi ilk tuş basışını bekler; { once: true } dinleyicinin yalnızca bir kez çalışmasını sağlar.
  window.addEventListener('keydown', () => uiSounds.play('intro'), { once: true });
  // Müzik başka bir parçaya geçtiğinde: alt şeritteki "şimdi çalan" bilgisini ve (isteyen)
  // açık ekranı güncelle. Olay, music-player.js tarafından document üzerinde yayınlanır.
  document.addEventListener(TRACK_CHANGE_EVENT, () => {
    updateNowPlayingBar();
    if (currentScreen && currentScreen.onTrackChange) currentScreen.onTrackChange();
  });
  // Sekme bir videonun ortasında kapatılsa bile kaldığı yer kaydedilsin: oynatıcıyı kapatmak
  // kaldığı saniyeyi localStorage'a yazar (video-player.js -> saveResumePoint).
  window.addEventListener('beforeunload', () => {
    if (videoPlayer.isOpen()) videoPlayer.close();
  });
  // Sayfanın tamamını klasör bırakma alanı yap (sürükle-bırak ile klasör açma, input.js)
  installDropTarget();

  // Tarayıcının klasör erişimi hiç yoksa kullanıcıya açıkça söyle; varsa ama izin
  // yenilenmesi gerekiyorsa yeniden bağlanma sorusunu sor.
  if (mediaSource.local && !mediaSource.isSupported()) {
    await showMessage(
      t('Folder access'),
      t(
        'This browser cannot open folders at all. Use Chrome, Edge, Firefox or Safari, or run the optional server.js.',
      ),
    );
  } else if (mediaSource.local && mediaSource.needsReconnect) {
    await reconnectFolders();
  }
}

// Başlatma sırasında yakalanmamış bir hata olursa sayfa boş kalmasın: hatayı konsola yaz ve
// kullanıcıya sayfayı yenilemesini söyleyen bir ileti kutusu göster.
startApp().catch((error) => {
  reportProblem('Starting Whistler', error);
  showMessage(
    t('Whistler could not start'),
    t('{reason}\nReload the page to try again.', { reason: error.message }),
  );
});
