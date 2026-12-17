'use strict';
/* start-screen.js — ilk ekran: başlat menüsü.

   Ekranda beş giriş (Videolarım, Müziğim, Resimlerim, Bilgisayarım, Ayarlar), tarih ve saat
   ve Whistler temasında Luna tarzı kullanıcı şeridi (profil formundaki görünen ad) bulunur.
   Ekranın HTML yapısı index.html'deki <template id="start-screen-template"> içindedir; bu
   dosya şablonu kopyalar, içini doldurur ve klavye / fare olaylarını yönetir. */

/**
 * Başlat ekranı nesnesini oluşturur. Her ekran nesnesi gibi render(), handleKey() ve leave()
 * fonksiyonlarını taşır (ekran sözleşmesi için bkz. navigation.js).
 * @returns {object} başlat ekranı
 */
function createStartScreen() {
  // Menü girişleri: görünen ad, simge adı (index.html'deki SVG setinden) ve seçilince
  // açılacak ekran. Her giriş açılacak ekranı o anda oluşturur, böylece ekran her açılışta
  // güncel veriyle başlar.
  const entries = [
    { label: 'My Videos', icon: 'film', open: () => openScreen(createVideosScreen()) },
    { label: 'My Music', icon: 'note', open: () => openScreen(createMusicScreen()) },
    { label: 'My Pictures', icon: 'picture', open: () => openScreen(createPicturesScreen()) },
    { label: 'My Computer', icon: 'drive', open: () => openScreen(createComputerScreen()) },
    { label: 'Settings', icon: 'gear', open: () => openScreen(createSettingsScreen()) },
  ];
  // Ekranın kendi durumu: vurgulu giriş, saat zamanlayıcısı ve çizilmiş DOM öğesi
  const screen = { focusedIndex: 0, clockTimer: 0, element: null };

  /**
   * Tarihi ve saati yazar. Ekran görünürken setInterval ile saniyede bir çalışır.
   * Tarih ve saat biçimi arayüzün diline göre (currentLocale, i18n.js) seçilir;
   * 12 / 24 saat tercihi Ayarlar'daki "clock24" ayarından gelir.
   */
  function updateClock() {
    // Ekran kapatılmış ya da başka bir ekran gelmişse (öğe artık sayfada değilse) hiçbir şey yapma
    if (!screen.element || !screen.element.isConnected) return;
    const now = new Date();
    const dateElement = selectElement('.clock-date', screen.element);
    const timeElement = selectElement('.clock-time', screen.element);
    dateElement.textContent = now.toLocaleDateString(currentLocale(), {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
    // <time datetime="..."> niteliği makinece okunabilir tarihi taşır (YYYY-AA-GG)
    dateElement.dateTime = now.toISOString().slice(0, 10);
    timeElement.textContent = now.toLocaleTimeString(currentLocale(), {
      hour: 'numeric',
      minute: '2-digit',
      hour12: !getSetting('clock24'),
    });
  }

  /**
   * Vurguyu (odağı) günceller: odaktaki girişe "is-focused" sınıfını ekler, diğerlerinden
   * kaldırır. Menünün arkasındaki büyük, soluk simgeyi de odaktaki girişin simgesiyle değiştirir.
   * Yalnızca sınıf değiştirilir; görünümün kendisi CSS'tedir (her tema kendine göre çizer).
   */
  function paint() {
    const entryElements = screen.element.querySelectorAll('.start-entry');
    // classList.toggle(sınıf, koşul): koşul doğruysa sınıfı ekler, yanlışsa kaldırır
    entryElements.forEach((entryElement, index) => {
      entryElement.classList.toggle('is-focused', index === screen.focusedIndex);
    });
    setIcon(selectElement('.home-ghost', screen.element), entries[screen.focusedIndex].icon);
  }

  /**
   * Ekranı çizer: şablonu kopyalar, metinleri yazar, menü girişlerini oluşturup ekler ve
   * ekranı sahneye yerleştirir. Tema değiştiğinde ya da geri dönüldüğünde yeniden çağrılır.
   */
  screen.render = () => {
    // <template> içeriğinin bir kopyası: sayfadaki asıl şablon hiç değişmez
    const element = cloneTemplate('start-screen-template');
    screen.element = element;
    // Kullanıcı metni her zaman textContent ile yazılır (innerHTML değil): böylece adın içinde
    // HTML olsa bile çalıştırılmaz, düz metin olarak görünür.
    selectElement('.user-name', element).textContent = getSetting('displayName');
    // Alt satırdaki durum yazısı: medyanın nereden okunduğunu söyler
    const sourceNote = t(mediaSource.local ? 'reading your folders in the browser' : 'server mode');
    selectElement('.status-line', element).textContent = t(
      'Whistler Media Center · {source} · T switches theme',
      { source: sourceNote },
    );

    // Her giriş için <li> şablonunu kopyala, simgesini ve adını yaz, sırasını data-index
    // niteliğine koy (olay yönetiminde hangi girişe tıklandığı buradan anlaşılır) ve menüye ekle.
    const menu = selectElement('.start-menu', element);
    entries.forEach((entry, index) => {
      const entryElement = cloneTemplate('start-entry-template');
      setIcon(selectElement('.start-entry-icon', entryElement), entry.icon);
      selectElement('.start-entry-label', entryElement).textContent = t(entry.label);
      entryElement.dataset.index = String(index);
      menu.appendChild(entryElement);
    });
    // Olay yetkilendirme (event delegation): beş girişin her birine ayrı dinleyici eklemek
    // yerine menünün kendisine tek bir dinleyici eklenir. Tıklanan ya da üzerine gelinen
    // giriş, data-index niteliğinden bulunur (ayrıntı: utils.js -> delegateItemEvents).
    delegateItemEvents(menu, {
      // Fare girişin üzerine gelince vurguyu oraya taşı (aynı girişse boşuna yeniden çizme)
      onHover: (index) => {
        if (screen.focusedIndex === index) return;
        screen.focusedIndex = index;
        paint();
      },
      // Tıklanınca vurguyu oraya taşı ve girişin ekranını aç
      onClick: (index) => {
        screen.focusedIndex = index;
        paint();
        entries[index].open();
      },
    });

    // Hazırlanan öğeyi sahneye koy, vurguyu ve saati hemen çiz
    mountScreen(element);
    paint();
    updateClock();
    // Önceki zamanlayıcı kaldıysa durdur (render birden çok kez çağrılabilir), yenisini başlat
    clearInterval(screen.clockTimer);
    screen.clockTimer = setInterval(updateClock, 1000);
  };

  /**
   * Klavye ve kumanda tuşlarını işler.
   * Menü, sabit tuvalli temalarda (2002, Whistler) dikey bir sütundur; akışkan düzende
   * (Netflix teması) ise yatay bir satırdır. Bu yüzden "önceki / sonraki / aç" anlamına gelen
   * ok tuşları düzene göre değişir.
   * @param {string} keyName input.js'in verdiği tuş adı ('up', 'down', 'enter' ...)
   * @returns {boolean} tuş bu ekranda kullanıldıysa true (input.js başka işlem yapmaz)
   */
  screen.handleKey = (keyName) => {
    // Satır düzeni: sabit tuval değilse ve telefon (dar ekran) düzeni de değilse
    const isRow = !currentLayout().fixedCanvas && !isCompactLayout();
    const previousKey = isRow ? 'left' : 'up';
    const nextKey = isRow ? 'right' : 'down';
    const openKey = isRow ? 'down' : 'right';
    switch (keyName) {
      case previousKey:
        screen.focusedIndex = Math.max(0, screen.focusedIndex - 1);
        break;
      case nextKey:
        screen.focusedIndex = Math.min(entries.length - 1, screen.focusedIndex + 1);
        break;
      case 'enter':
      case 'space':
      case openKey:
        entries[screen.focusedIndex].open();
        return true;
      default:
        return false;
    }
    paint();
    return true;
  };

  // Başka bir ekran açılınca saat zamanlayıcısını durdur: görünmeyen ekran boşuna çalışmasın
  screen.leave = () => clearInterval(screen.clockTimer);

  return screen;
}
