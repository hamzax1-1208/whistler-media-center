# Whistler Media Center

## Ders projesi bilgileri (OYG103 JavaScript Uygulamaları)

|                  |                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| Öğrenci          | Burak Hamza Öztürk                                                                              |
| Öğrenci numarası | 250184023                                                                                       |
| Okul / Program   | İstanbul Gelişim Meslek Yüksekokulu, Bilgisayar Teknolojileri Bölümü, Ön Yüz Yazılım Geliştirme |
| Ders             | OYG103 JavaScript Uygulamaları, 4. Aşama (localStorage, canlı yayın, rapor)                     |
| Dil              | HTML, CSS ve saf JavaScript (çerçeve yok, derleme adımı yok)                                    |
| Canlı site       | **https://hamzax1-1208.github.io/whistler-media-center/** (GitHub Pages)                        |
| Depo             | https://github.com/hamzax1-1208/whistler-media-center                                           |

> **Canlı site (Live URL):** https://hamzax1-1208.github.io/whistler-media-center/
> Chrome veya Edge ile açın, Videolarım / Müziğim / Resimlerim ekranında "Add a folder…" ile
> kendi bilgisayarınızdan bir klasör seçin. Dosyalar hiçbir yere yüklenmez; sayfa onları
> tarayıcının içinde okur.

**Amaç.** Kişisel video, müzik ve fotoğraf arşivini hiçbir program kurmadan, hiçbir sunucu
çalıştırmadan, yalnızca bir tarayıcı sekmesinde ve Windows XP Media Center Edition 2002'nin
uzaktan kumanda arayüzüyle izlemek. Sayfa, kullanıcının seçtiği klasörü File System Access API
ile doğrudan okur; bütün dosya çözümleyicileri (ID3, FLAC, MP4, Matroska altyazı çıkarma)
tarayıcının içinde çalışır.

**Neden?** Whistler Media Center, Windows 10 ile kaldırılan Windows Media Center'ın bir nevi
halefidir. Netflix ve benzeri servisler izlemeyi kolaylaştırdı, ama yalnızca kendi kataloglarını
oynatırlar. Bu proje aynı rahatlığı kullanıcının kendi dosyalarına getirir: abonelik, hesap ya da
kurulum olmadan, dosyalar yerelden oynatılır.

**Çalıştırma.** `index.html` dosyasını Chrome veya Edge ile açmak yeterlidir. Bilgisayarım
ekranında "Open a folder…" ile (ya da Videolarım / Müziğim / Resimlerim ekranındaki "Add a
folder…" ile) bir klasör seçilir veya klasör sayfaya sürüklenir. Uygulama klasörün içine bakar
ve onu içindeki dosya türüne göre kendiliğinden doğru kütüphaneye ekler; ayrıca bir adım gerekmez.

**Anahtar özellikler**

- Kurulumsuz: klasör bir kez seçilir, tarayıcı hatırlar.
- Üç tema: Media Center 2002 (gerçek kabuğun ölçülerinden), Whistler Beta 2 (Luna 2462) ve Netflix; **T** tuşuyla geçiş.
- Videolarım: dosya adlarından dizi ve bölüm gruplama, tek başına duran filmler için kendi adıyla ayrı karo, kaldığı yerden devam, kare küçük resimleri, gömülü (MKV, SRT/ASS) ve yan altyazılar, bölüm listesi, otomatik sonraki bölüm.
- Müziğim: etiketlerden albüm / sanatçı / şarkı / tür, kapak resmi, çalma kuyruğu, karıştır, tekrar, Web Audio görselleştirici.
- Resimlerim: klasör karoları, Ken Burns efektli slayt gösterisi.
- Bilgisayarım ve Ayarlar: klasör bağlama, saat, altyazı dili, tema, ses efektleri, kaynak seçimi.
- Formlar: "Profil ve tercihler" formu (Ayarlar › Edit profile…) ve liste içinde arama formu (**/** tuşu).
- Klavye, fare, dokunmatik ekran ve oyun kumandası ile gezinme; telefon ekranında tek sütunlu düzen.
- İsteğe bağlı, sıfır bağımlılıklı Node sunucusu (`server.js`) ile ağ üzerinden izleme.

### Ekran görüntüleri

| Media Center 2002 teması                                                                                                            | Whistler Beta 2 teması                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| ![Media Center 2002 temasında başlat ekranı](assets/images/screenshots/theme-2002-start.jpg)                                        | ![Whistler Beta 2 temasında şarkı listesi ve şimdi çalan şeridi](assets/images/screenshots/theme-whistler-music.jpg)     |
| **Netflix teması**                                                                                                                  | **Videolarım (2002)**                                                                                                    |
| ![Netflix temasında başlat ekranı](assets/images/screenshots/theme-netflix-start.jpg)                                               | ![Media Center 2002 temasında dizi karoları](assets/images/screenshots/theme-2002-videos.jpg)                            |
| **Profil formu ve doğrulama iletileri**                                                                                             | **Telefon düzeni (üç tema)**                                                                                             |
| ![Profil ve tercihler formunda iki alanın altında hata iletisi](assets/images/screenshots/profile-form.jpg)                         | ![390 piksel genişlikte üç tema: karolar, bölüm listesi, şimdi çalan ekranı](assets/images/screenshots/phone-layout.jpg) |
| **Türkçe arayüz ve Çıkış düğmesi**                                                                                                  |                                                                                                                          |
| ![Türkçe arayüzde Ayarlar › Görünüm sayfası: Dil satırı seçili, sağ üstte Çıkış düğmesi](assets/images/screenshots/language-tr.jpg) |                                                                                                                          |

### Kullanılan teknolojiler

| Teknoloji                                  | Nerede, ne için                                                                                                       |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| HTML5                                      | `index.html`: semantik iskelet, iki form, SVG simge seti, her ekran için `<template>`                                 |
| CSS3                                       | `css/`: cascade layers (`@layer`), CSS değişkenleri, grid / flexbox, medya sorguları (telefon düzeni)                 |
| JavaScript (ES2022, saf)                   | `js/`: 21 betik, çerçeve ve derleme adımı yok; `const` / `let`, `async` / `await`, sınıfsız modül desenleri           |
| localStorage                               | Ayarlar, kütüphane klasörleri ve kaldığı yer kayıtları (aşağıda ayrıntılı)                                            |
| Arayüz dili (i18n)                         | `js/i18n.js`: İngilizce / Türkçe sözlük, `t()` çevirisi, `Intl` ile Türkçe tarih ve büyük harf (İ)                    |
| IndexedDB                                  | JSON'a çevrilemeyen klasör erişim anahtarları (`FileSystemDirectoryHandle`), küçük resim / etiket / altyazı önbelleği |
| File System Access API                     | Kullanıcının seçtiği klasörü sunucusuz okumak (Chrome, Edge); diğer tarayıcılarda `<input webkitdirectory>`           |
| HTML5 `<video>` / `<audio>`, Web Audio API | Oynatma, WebVTT altyazılar, müzik görselleştiricisi, arayüz sesleri                                                   |
| Gamepad API, Pointer / Touch               | Oyun kumandası, fare ve dokunmatik ekranla gezinme                                                                    |
| Git, GitHub, GitHub Pages                  | Sürüm kontrolü ve canlı yayın                                                                                         |
| Node.js (isteğe bağlı)                     | `server.js`: ağdaki başka bir cihazdan izlemek için sıfır bağımlılıklı sunucu; canlı site bunu kullanmaz              |

### localStorage veri yapısı

Uygulama localStorage'da iki anahtar kullanır:

| Anahtar          | Değer                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| `whistler.state` | Bütün kalıcı veri, tek bir JSON nesnesi olarak (`JSON.stringify` ile yazılır, `JSON.parse` ile okunur)    |
| `whistler.mode`  | Yalnızca `'local'`: sayfa `server.js` tarafından sunulsa bile tarayıcı klasörlerinin kullanılmasını ister |

`whistler.state` içeriğine bir örnek:

```json
{
  "roots": {
    "videos": ["fmj3k2a9x/Videos"],
    "music": ["fmj3k2a9x/Music"],
    "pictures": []
  },
  "resume": {
    "fmj3k2a9x/Videos/Shrek (2001).mkv": { "t": 1312.4, "done": false },
    "fmj3k2a9x/Videos/Test Show/Test Show - 01.mkv": { "t": 0, "done": true }
  },
  "settings": { "theme": "netflix", "language": "tr", "displayName": "Hamza", "clock24": true }
}
```

- `roots`: her kütüphanenin klasörleri. İlk parça (`fmj3k2a9x`) açılan klasörün kimliğidir;
  klasörün kendisine erişim anahtarı JSON'a çevrilemediği için IndexedDB'de bu kimlikle durur.
- `resume`: video yoluna göre kaldığı saniye (`t`) ve sonuna kadar izlendi mi (`done`).
- `settings`: yalnızca kullanıcının değiştirdiği ayarlar; hiç değiştirilmemiş her ayar
  `DEFAULT_SETTINGS` değerine düşer (`getSetting`, `js/state.js`). `language` (`'en'` / `'tr'`)
  hiç seçilmemişse tarayıcının diline göre belirlenir.

**Okuma, boş durum ve hata.** `loadState` (`js/source.js`) `localStorage.getItem` sonucu
`null` ise (ilk ziyaret) `'{}'` kullanır ve eksik parçaları `createEmptyState()` ile tamamlar;
bozuk JSON `try / catch` ile yakalanır ve uygulama boş durumla açılır. `saveState` her
değişikliği bellekteki duruma uygular ve durumun tamamını `localStorage.setItem` ile geri yazar;
depolama dolu veya kapalıysa kullanıcı "could not be saved" iletisi görür (`persistState`,
`js/state.js`).

**Arayüzdeki veri işlemleri (DOM ve localStorage birlikte güncellenir):**

| İşlem      | Kullanıcı ne yapar                                                        | Kod                                                                                                                                    |
| ---------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Ekleme     | "Add a folder…" ile klasör ekler; klasör kendi kütüphanesine yerleşir     | `addFolderToLibraries` (`js/library.js`) → `saveRoots`                                                                                 |
| Listeleme  | Açılışta kayıtlı klasörler karolar halinde, Ayarlar'da liste olarak gelir | `loadState` → Videolarım / Müziğim / Resimlerim, Ayarlar                                                                               |
| Güncelleme | Profil formunu kaydeder, temayı değiştirir, videoyu yarıda bırakır        | `saveSettings`, `saveResumePoint` (`js/state.js`)                                                                                      |
| Silme      | Kütüphaneden klasör kaldırır, kaldığı yer kayıtlarını unutturur           | `removeLibraryFolder`, `forgetResumePoints` (`js/screens/settings-screen.js`), `toggleLibraryFolder` (`js/screens/computer-screen.js`) |

Her işlemden sonra ekran hemen yenilenir ve kısa bir ileti çıkar (`Added to My Videos`,
`Removed "Holiday" from My Pictures`, `Forgot 3 resume points`). Sayfa yenilendiğinde veya
tarayıcı kapatılıp açıldığında hepsi yerinde kalır.

### 4. Aşama kontrol listesi: hangi madde nerede?

| Madde                              | Projede karşılığı                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Veri kaydetme ve okuma**         | `setItem` / `getItem` + `JSON.stringify` / `JSON.parse`: `saveState` / `loadState` (`js/source.js`), anahtar `whistler.state`                                                                                                                                                                                                          |
| **Veri güncelleme ve silme**       | Yukarıdaki tablo: ekleme, listeleme, güncelleme, silme; her biri hem ekranı hem localStorage'ı değiştirir                                                                                                                                                                                                                              |
| **Veri yapısı ve hata yönetimi**   | Tek nesne `{ roots, resume, settings }`; `null` için `'{}'` ve `createEmptyState()`, bozuk JSON ve dolu depolama için `try / catch`                                                                                                                                                                                                    |
| **Canlı yayın**                    | https://hamzax1-1208.github.io/whistler-media-center/ (GitHub Pages, `main` dalı, kök klasör)                                                                                                                                                                                                                                          |
| **Konsol kontrolü**                | Canlı sitede bütün ekranlar gezildi: kırmızı hata, uyarı veya yüklenemeyen kaynak yok. Arayüz sesleri artık depoda; sunucu denetimi 404 üretmiyor                                                                                                                                                                                      |
| **Dosya yolu ve büyük/küçük harf** | `index.html` içindeki bütün `src` / `href` yolları depodaki dosya adlarıyla harfi harfine karşılaştırıldı; hepsi göreli (`css/…`, `js/…`, `assets/…`)                                                                                                                                                                                  |
| **README ve commit geçmişi**       | Bu dosya: proje adı, özet, ekran görüntüleri, teknolojiler, localStorage yapısı, canlı link; her aşama ayrı ve anlamlı commit'lerle                                                                                                                                                                                                    |
| **Yorum satırları**                | Bütün JavaScript, CSS ve HTML dosyalarında Türkçe ve ayrıntılı: her dosyanın başında görevini anlatan bir blok, fonksiyonların üstünde JSDoc (`@param`, `@returns`), karmaşık satırların yanında "neden" notları. localStorage okuma / yazma (`loadState`, `saveState`) ve DOM işlemleri (`cloneTemplate`, `delegateItemEvents`) dahil |
| **Türkçe arayüz**                  | Ayarlar › Look › Language (Görünüm › Dil): English / Türkçe. Menüler, düğmeler, iletiler, formlar ve Hakkında sayfası anında değişir, sayfa yenilenmez (klasör izinleri kaybolmaz); seçim localStorage'a kaydedilir, ilk ziyarette tarayıcı Türkçeyse Türkçe açılır. Kullanıcı verisi (dosya, klasör, albüm adları) çevrilmez          |

### 2. Aşama kontrol listesi: hangi madde nerede?

| Madde                           | Projede karşılığı                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Semantik etiketler**          | `index.html`: sayfa iskeleti `<header id="site-header">`, `<main id="screen-host">`, `<footer id="site-footer">`; her ekran bir `<section>` ve içinde `<header>`, `<nav>`, `<footer>`; karolar `<article>`, kapak ve fotoğraflar `<figure>` / `<figcaption>`, şimdi çalan kutusu `<aside>`, saat ve süreler `<time>`. Ekran yapıları JavaScript içinde değil, `index.html` sonundaki `<template>` bloklarında yazılıdır. |
| **Form ve input yapıları**      | `index.html` içinde `#profile-form` (`type="text"`: `required`, `minlength`, `maxlength`, `placeholder`; `type="number"`: `required`, `min`, `max`, `step`; `type="range"`; `<select required>`; `type="checkbox"`) ve `#search-form` (`type="search"`). Kurallar HTML niteliklerinden okunur, ileti alanın altında gösterilir: `js/forms.js`.                                                                           |
| **Veri gösterim elemanları**    | Başlat menüsü ve komut sütunu `<ul>`; satır listeleri `<ul>`, numaralı listeler (bölümler, albüm parçaları, kuyruk) `<ol>`; tuş rehberi (`#key-legend`) ve Hakkında sayfasındaki tuş / kumanda tablosu `<table>` (`<caption>`, `<thead>`, `scope`).                                                                                                                                                                      |
| **Responsive arayüz ve medya**  | Masaüstünde 1024×768 sahne pencereye oranlı ölçeklenir; 760 pikselden dar (veya 480 pikselden kısa) ekranlarda `css/responsive.css` bütün temaları tek sütunlu, kaydırılabilir düzene çevirir. Görsellerde `alt`, `width`, `height`, `loading="lazy"`; video küçük resimleri 192×108 JPEG olarak üretilip önbelleğe alınır.                                                                                              |
| **Temiz kod ve girinti**        | Bütün HTML, CSS ve JavaScript dosyaları Prettier ile aynı kurallarla biçimlendirilmiştir (`.prettierrc.json`, `.editorconfig`: 2 boşluk girinti).                                                                                                                                                                                                                                                                        |
| **İsimlendirme**                | `class` ve `id` adlarının tamamı kebab-case: `site-header`, `mode-list`, `tile-grid`, `profile-form`, `display-name-error`. Durum sınıfları `is-` ile başlar: `is-focused`, `is-playing`.                                                                                                                                                                                                                                |
| **Dosya ve klasör hiyerarşisi** | `/index.html`, `/css/` (`style.css`, `responsive.css`, `themes/`), `/js/` (`main.js`, ortak modüller, `screens/`), `/assets/` (`images/`, `sounds/`). Ayrıntı aşağıda.                                                                                                                                                                                                                                                   |
| **Açıklama satırları**          | `index.html` içinde her bölümün ve her şablonun üstünde; CSS dosyalarında her bölümün başında; JavaScript'te her dosyanın başında ve fonksiyonların üstünde (JSDoc biçiminde).                                                                                                                                                                                                                                           |
| **ES6+ değişken yönetimi**      | `var` hiç kullanılmamıştır; yalnızca `const` ve `let`. Adlar camelCase ve anlamlıdır: `currentScreen`, `scanRoots`, `formatTime`, `subtitleChoice`. Sabitler `UPPER_SNAKE_CASE`: `DEFAULT_SETTINGS`, `SEEK_STEP_SECONDS`.                                                                                                                                                                                                |
| **Karar yapıları**              | `switch`: tuş yönetimi (`js/input.js`, `js/browse-screen.js`, `js/video-player.js`, `js/photo-viewer.js`, `js/ui.js`), görünüm seçimi (`js/screens/`). `if / else if / else`: alan doğrulama (`findFieldError`, `js/forms.js`), dosya adı çözümleme (`js/library.js`).                                                                                                                                                   |
| **Döngü yapıları**              | `for...of` (klasör tarama, gruplama), klasik `for` (spektrum çubukları, küçük resim parlaklığı, karıştırma), `while` (tarama kuyruğu, birim dönüşümü), `forEach` / `map` / `filter` (liste çizimi).                                                                                                                                                                                                                      |
| **Modüler fonksiyon tasarımı**  | Eski tek dosyalık `app.js` 18 dosyaya bölündü (`parsers.js` ve `source.js` ile toplam 20 betik); her dosya tek bir işi yapar. Ortak ekran `createBrowseScreen` beş ekranda yeniden kullanılır.                                                                                                                                                                                                                           |
| **Parametre ve return**         | Fonksiyonlar girdilerini denetler ve tutarlı tür döndürür: `formatTime` ve `formatBytes` (sayı değilse güvenli değer), `openScreen` (ekran nesnesi değilse `TypeError`), `setVolume` (0-100 arasına sıkıştırır), `parseWholeNumber` (tam sayı değilse `TypeError`), `cloneTemplate` (şablon yoksa `Error`).                                                                                                              |
| **Hata yakalama**               | `try / catch` ve kullanıcıya anlaşılır ileti: ayar kaydı (`persistState`, `js/state.js`), klasör açma (`pickFolderWithFeedback`), altyazı dosyası okuma (`pickSubtitleFile`), form değeri dönüştürme (`js/forms.js`), kayıtlı durumun okunması ve açılış (`js/main.js`), kütüphane tarama (`js/screens/`). Teknik ayrıntı `reportProblem` ile konsola yazılır.                                                           |

### 3. Aşama kontrol listesi: hangi madde nerede?

| Madde                          | Projede karşılığı                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Elemanı bulma**              | `querySelector` (`selectElement` yardımcısı, `js/utils.js`; bütün ekranlar), `querySelectorAll` (başlat menüsü vurgusu, `js/screens/start-screen.js`), `getElementById` (şablonlar `cloneTemplate`, form hata satırları `errorLineOf`, `js/forms.js`).                                                                                                                                               |
| **Eleman oluşturma**           | Karolar, satırlar, menü maddeleri ve ileti kutusu düğmeleri HTML'e elle yazılmaz: her biri JavaScript'te oluşturulup `appendChild` ile eklenir. `document.createElement` için `createElement` yardımcısı (`js/utils.js`): ileti kutusu düğmeleri (`showDialog`, `js/ui.js`), parça numaraları ve kapak mozaiği (`js/browse-screen.js`), altyazı `<track>` öğesi (`js/video-player.js`).              |
| **İçerik ve stil değiştirme**  | Kullanıcı metni her yerde `textContent` ile yazılır, `innerHTML` hiç kullanılmaz. `classList.add / remove / toggle`: odak (`is-focused`), çalan satır (`is-playing`), hatalı alan (`is-invalid`), sürükle-bırak (`is-dropping`). `style`: izleme ilerleme çubuğu (`.tile-progress-fill`), Netflix kahraman görseli (`--hero`).                                                                       |
| **Olayları dinleme**           | `addEventListener` ile `click`, `submit` ve `input` (`js/forms.js`), `change` (klasör seçme girdisi `js/source.js`, ekran boyutu sorgusu `js/navigation.js`), `wheel` (ses düzeyi), `dragover` / `drop` (klasör bırakma, `js/input.js`).                                                                                                                                                             |
| **Form gönderme**              | Profil ve Arama formlarında `submit` olayı `event.preventDefault()` ile durdurulur, sayfa yenilenmez; değerler doğrulanıp okunur (`handleSubmit`, `js/forms.js`).                                                                                                                                                                                                                                    |
| **Klavye ve fare**             | `keydown` / `keyup` (`js/input.js`): ok tuşları, Enter açar, Backspace geri gider, `/` aramayı açar, T temayı değiştirir. Fare: `mouseover` (fareyle üzerine gelinen madde vurgulanır), `dblclick` (videoda tam ekran), `wheel` (ses).                                                                                                                                                               |
| **Event delegation**           | `delegateItemEvents` (`js/utils.js`): listeye tek `click` + tek `mouseover` dinleyicisi eklenir; `event.target.closest('[data-index]')` tıklanan maddeyi, `event.currentTarget` dinleyicinin bağlı olduğu listeyi verir. Kullanıldığı yerler: karo ızgarası ve satır listeleri, komut sütunu (`js/browse-screen.js`), başlat menüsü, şimdi çalan komutları, oynatıcı menüsü, ileti kutusu düğmeleri. |
| **RegExp kullanımı**           | Görünen ad alanı kendi desenimizle denetlenir: `DISPLAY_NAME_PATTERN = /^\p{L}(?:[\p{L}\p{N}._'-]\| (?! ))*$/u` ve `pattern.test(value)` (`findFieldError`, `js/forms.js`). Harfle başlamalı, yalnızca harf (Türkçe harfler dahil), rakam, tek boşluk ve `. - _ '` içerebilir.                                                                                                                       |
| **Metin temizleme**            | Form değerleri `trim()` ile okunur; `length` ile en az / en çok karakter denetlenir (`js/forms.js`); arama `toLowerCase()` + `includes()` ile büyük-küçük harf duyarsız yapılır (`js/browse-screen.js`).                                                                                                                                                                                             |
| **Kullanıcıya mesaj gösterme** | Hata: alanın altında (`Display name cannot be empty.`, desen iletisi, sayı sınırları). Başarı: `Saved. Hello, Hamza.`, `Added to My Videos`, `Removed "Holiday" from My Pictures`, `Forgot 3 resume points`, `Forgot "Downloads"`. Silmeden önce Evet / Hayır sorusu gelir.                                                                                                                          |
| **Git commit**                 | 3. aşama değişiklikleri anlamlı bir commit mesajıyla GitHub'daki `main` dalına gönderilmiştir.                                                                                                                                                                                                                                                                                                       |

### Dosya yapısı

```
index.html                  sayfa: iskelet, formlar, simge seti, ekran şablonları
css/
  style.css                 temel görünüm (Media Center 2002) ve ortak bileşenler
  themes/whistler.css       Whistler Beta 2 (Luna) teması
  themes/netflix.css        Netflix teması
  responsive.css            küçük ekran düzeni
js/
  main.js                   giriş noktası: uygulamayı başlatır
  utils.js                  yardımcılar: DOM, biçimlendirme, yol, sıralama
  i18n.js                   arayüz dili: İngilizce / Türkçe sözlük ve t()
  state.js                  ayarlar, kütüphane klasörleri, temalar
  ui.js                     bildirim, ileti kutusu, sesler, ses düzeyi, tam ekran
  forms.js                  form doğrulama ve değer dönüştürme
  navigation.js             sahne ve ekran yığını
  input.js                  klavye, oyun kumandası, sürükle-bırak
  library.js                klasör tarama, dosya adı çözümleme, küçük resimler
  browse-screen.js          ortak gözatma ekranı (karolar / satırlar)
  music-player.js           müzik çalar, kuyruk, şimdi çalan şeridi
  video-player.js           video oynatıcı, altyazılar, bölümler
  photo-viewer.js           fotoğraf görüntüleyici ve slayt gösterisi
  source.js                 medya kaynağı: tarayıcı klasörleri veya sunucu
  parsers.js                ID3 / FLAC / MP4 / Matroska okuyucuları
  screens/                  start, videos, music, pictures, computer, settings
assets/
  images/icon.svg           uygulama simgesi
  images/screenshots/       bu sayfadaki ekran görüntüleri
  sounds/                   arayüz sesleri (kendi sentezimiz, değiştirilebilir)
server.js                   isteğe bağlı Node sunucusu (sayfa onsuz da çalışır)
```

---

Windows XP Media Center Edition 2002 in a browser tab, reading your own folders. Nothing to
install, nothing running in the background: open the page, point it at a folder once, watch.

It is the third member of a small family. **Neptune Media Center** is the PSP one, **Kiyora**
is the Windows one, and this is the web one. Neptune and Odyssey were Microsoft's codenames
for the consumer and business Windows that never shipped; they were merged into **Whistler**,
which became XP, and XP's Media Center Edition is the default look here. The naming, in
other words, is load-bearing.

## Run it

Try it live at **https://hamzax1-1208.github.io/whistler-media-center/**, open `index.html`
in **Chrome or Edge**, or host the folder anywhere static (GitHub Pages, a NAS, a USB stick). First visit: My Videos (or My Music, My Pictures), _Add a folder…_, pick the
folder. The browser remembers the folder between sessions and asks for a one-key nod before
reading it again.

**A folder sorts itself into the libraries.** When a folder is opened (picked from any screen,
or dropped on the page) the page looks through it by file name and adds it to the libraries it
has files for: videos to My Videos, songs to My Music, photos to My Pictures. A folder that
mixes kinds (a "Media" folder with Videos, Music and Pictures inside) is split, so each
library gets the subfolders that hold its kind. Pictures lying next to music or videos are
covers and posters and do not make a folder a photo folder. _Use as Videos / Music / Pictures
folder_ in My Computer changes any of this by hand.

Every parser (ID3, FLAC, MP4, Matroska subtitles) runs in the page. How the page gets at the
folder depends on the browser:

| Browser         | Opening folders                                                         | Between sessions                                                                                                         |
| --------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Chrome, Edge    | _Open a folder…_ (File System Access API), or drop a folder on the page | Remembered; one keypress to reconnect                                                                                    |
| Firefox, Safari | _Open a folder…_ (a folder picker), or drop a folder on the page        | Forgotten by the browser; the page asks you to pick the same folder again, and your library and resume points carry over |

Playback is whatever the browser decodes. Tested here on Firefox 160 and Edge: H.264 in MKV
and MP4 plays in both, and every screen, form, subtitle and folder check passes in both. AV1
and HEVC were last tried on Firefox 156: AV1 in MKV played, HEVC did not. Chromium plays HEVC
when the HEVC Video Extension is installed.

There is also an **optional** `server.js` (Node, zero dependencies) for two cases: watching
from another device on the LAN, and browsers without folder access. `node server.js --open`
or `start.cmd`. Same page, same code; Settings › Look › Source switches between the two.

## Three themes

Settings › Look, or press **T** anywhere.

| Theme             | What it is                                                                                                                                                                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Media Center 2002 | The original. Measured from the real shell's resource DLL (build 5.1.2600.1106): its palette, Trebuchet, 239x55 start entries, 251x51 buttons, 212x196 tiles, the 150px watermark at 12.5%, the translucent blue slabs and the soft green focus gloss, and the painted light-curtain backdrop rebuilt as gradients |
| Whistler Beta 2   | Luna as it stood in build 2462: blue title bar, Explorer task pane on the left, white content, Tahoma, Bliss behind the window, and the "Evaluation copy" stamp on the desktop                                                                                                                                     |
| Netflix           | Black and red, "Who's watching?" on the start screen, a hero that shows whatever you have focused, rows of 16:9 cards                                                                                                                                                                                              |

The 2002 and Whistler themes lay out on a fixed 1024x768 canvas scaled to the window,
because the proportions are the design. Netflix goes fluid. On a phone, or in a window
narrower than 760px, every theme becomes one scrolling column with an app bar and a back
button; the colours stay with the theme.

## Two languages

Settings › Look › Language switches between English and Türkçe. Every menu, button, message,
form and the About page changes at once, without a reload, so folders you opened stay open.
The choice is saved; on a first visit a Turkish browser gets Türkçe. File, folder, album and
artist names are your data and are never translated. All strings live in `js/i18n.js`, keyed
by their English text.

## What's in it

| Start menu  | What it does                                                                                                                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| My Videos   | Groups scene-release names into series, gives a film on its own a tile under its own name, episode lists with resume marks, frame thumbnails, embedded and sidecar subtitles, chapters, hold-to-scan, autoplay next |
| My Music    | Albums / Artists / Songs / Genres from real tags, embedded or folder cover art, now-playing with a Web Audio spectrum, queue, shuffle, repeat, keeps playing while you browse                                       |
| My Pictures | Folder tiles as 2x2 contact sheets, slide show with Ken Burns drift                                                                                                                                                 |
| My Computer | The folders you opened (or, in server mode, every drive). Any media file plays from here; any folder can be made a library folder from its left column                                                              |
| Settings    | Clock, slide show, subtitles, theme, language, library folders, source, and the profile form                                                                                                                        |

My TV and Play DVD are omitted rather than faked, same reasoning as Kiyora.

**Search.** Press **/** on any list (or choose _Search…_ in My Videos, My Music and My
Pictures) and type part of a title, an artist or a file name. Backspace clears the search.

**Exit.** Every screen but the start screen has an Exit button that goes straight back to the
start screen, the mouse and touch version of the Home key. It sits top right in the 2002 and
Netflix themes, on the title bar in the Whistler theme, and in the app bar on a phone.

**Profile and preferences.** Settings › _Edit profile…_ opens a form for the display name
(shown in the Whistler theme's start menu), the slide show interval, the starting volume, the
preferred subtitle language and the clock format. Each field says what is wrong with it
before anything is saved.

## The video player

Press **Up** (or click OPTIONS) for the options menu:

| Option                                                                                                    | What it does                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Subtitles                                                                                                 | Every subtitle track embedded in the MKV (SRT and ASS), plus every subtitle file next to the video. Listed by language and name, so "Full Subtitles" and "Signs & Songs" are told apart |
| Audio                                                                                                     | Lists the audio tracks. A browser cannot switch between them; the file's default plays                                                                                                  |
| Chapters                                                                                                  | The MKV's chapter list to jump to. `,` and `.` step through them, or skip 90 s without chapters                                                                                         |
| Speed, Picture (fit/fill), Subtitle size, Full screen, Restart, Next episode, Mark as watched, Key legend |                                                                                                                                                                                         |

Other keys: Enter pauses, Left/Right tap seeks 10 s and holding scans at 2/4/8x, N/P skip
episodes, S toggles subtitles, + and − (or the wheel) change volume, M mutes, F full screen,
H shows the key legend. Gamepads work: A opens, B goes back, Y opens options, X toggles
subtitles. With a mouse or a finger: CC, OPTIONS and STOP sit on the picture.

Subtitles are picked automatically: a subtitle file marked with the preferred language from
Settings (`Film.tr.srt`), then a track in that language ("Full" or "Dialogue" before signs),
then any subtitle file next to the video, then anything. A choice made by hand, including
"Off", carries over to the next episodes of the same series.

**Subtitle files next to a video** (`Film.srt`, `Film.tr.srt`, `Film.en.ass`, `.vtt`, `.ssa`)
are all listed in the menu, by the language in their name. They are read as UTF-8, UTF-16 or
Windows-1254, the usual encoding of older Turkish subtitle files. Sloppy `.srt` files are
accepted: one-digit hours, a dot instead of a comma, missing counters, `{\an8}` for the top of
the picture.

**Embedded subtitles without ffmpeg:** the page walks the Matroska file cluster by cluster and
pulls out only the blocks of the chosen track, converting ASS dialogue to WebVTT. Blocks that
the muxer zlib-compressed (mkvmerge does this to text tracks; Crunchyroll-sourced releases
are full of it) are inflated with the browser's built-in DecompressionStream. The ASS style
table is read too, so top-aligned and italic styles come through. Positioned typesetting and
sign/song styles are dropped. The result is cached in the browser so the second time is instant.

**A file with no subtitle track** (a dubbed movie, say): Subtitles › _Open a subtitle file…_
takes an .srt, .vtt, .ass or .ssa from anywhere on disk, in the same encodings. Subtitles
stored as pictures (Blu-ray PGS, DVD VobSub) cannot be drawn by a browser; the menu says so.

Partially synced cloud files read as zeros past a point; the walker resyncs to the next
cluster and returns what it can.

## How the code is laid out

The file tree is in the Turkish section above. Three things worth knowing:

- **The structure is in the HTML.** `index.html` holds the page skeleton, both forms, the icon
  sprite and a `<template>` for every screen. The scripts clone a template and fill in the text;
  they do not build markup out of strings.
- **Classic scripts, one global scope.** The page has to work when `index.html` is opened
  straight from disk, and browsers refuse ES modules over `file://`. So the scripts are loaded
  in dependency order by plain `<script>` tags, and `js/main.js`, the last one, starts the app.
- **Cascade layers.** `css/style.css` is the `base` layer, the themes are the `themes` layer
  and `css/responsive.css` is the `responsive` layer. A later layer always wins, so a theme can
  restyle the base, and the phone layout can rearrange any theme, without selector-weight fights.

`data/` appears in server mode only: library folders, resume points, tag cache.

## What plays

Whatever your browser decodes. Chromium and Edge handle **H.264** and **AV1**, and **HEVC**
when the HEVC Video Extension is installed. 10-bit HEVC depends on the GPU; older codecs in
AVI generally do not play. The player says so instead of showing a black screen.

## Sounds

The shell had four: a tick on every cursor move, a note on select, a buzz on error and a
startup sting. Whistler ships its own, synthesised from sine tones (`assets/sounds/focus.wav`,
`select.wav`, `error.wav`, `intro.wav`, about 100 KB together), with an on/off row in
Settings. Replace them with files of the same names to change them; the originals are
Microsoft's, so do not publish those.
