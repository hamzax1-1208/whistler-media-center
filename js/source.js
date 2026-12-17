'use strict';
/* source.js — medyanın nereden geldiği ve kalıcı verilerin (localStorage) okunup yazılması.

   Aynı fonksiyonlara sahip iki kaynak vardır; böylece ekranlar hangisiyle konuştuklarını
   hiçbir zaman bilmek zorunda kalmaz (ikisi de aynı "arayüzü" sunar):

   Yerel kaynak    Sayfa klasörleri kendisi okur. Chrome ve Edge'de File System Access API
   (local)         bir klasörü sayfaya verir ve tarayıcı onu hatırlar; Firefox ve Safari'de
                   klasör her oturumda yeniden seçilir (ya da sürüklenip bırakılır). Bütün
                   dosya çözümleyiciler (parsers.js) sayfanın içinde çalışır. Hiçbir şey
                   kurulmaz, arka planda hiçbir şey çalışmaz. GitHub Pages'teki canlı site
                   bu kaynağı kullanır.
   Sunucu kaynağı  İsteğe bağlı server.js bilgisayarı okur, sayfa ona HTTP ile sorar. Ağdaki
   (server)        başka bir cihazdan (telefon, TV) izlemek içindir.

   Yollar: yerel kaynağın gerçek disk yolları yoktur. Açılan her klasör bir kimlik (id) alır
   ve içindeki her şey "id/alt/klasör/dosya.mkv" biçiminde adreslenir.

   Kalıcı veriler iki yerde tutulur:
     - localStorage 'whistler.state': kütüphane kökleri, kaldığı yer kayıtları, ayarlar
       (küçük, JSON'a çevrilebilir veriler; loadState / saveState),
     - localStorage 'whistler.mode': yerel / sunucu kipi seçimi,
     - IndexedDB 'whistler': küçük resimler, okunmuş etiketler, ayıklanmış altyazılar ve
       klasör tanıtıcıları (büyük ya da JSON'a çevrilemeyen veriler).               */

// Kaynak modülü: iki kaynağı da üreten fabrika fonksiyonlarını içerir
const Source = (() => {
  // IndexedDB veritabanının adı, sürümü ve nesne depoları (store)
  const DATABASE_NAME = 'whistler';
  const DATABASE_VERSION = 2;
  const STORE_NAMES = ['thumbs', 'handles', 'tags', 'subs'];
  // localStorage anahtarları
  const STATE_KEY = 'whistler.state';
  const MODE_KEY = 'whistler.mode';
  // Sunucunun çalışıp çalışmadığını sorarken en çok bu kadar beklenir (ms)
  const SERVER_PROBE_TIMEOUT_MS = 1500;

  /**
   * Taranmaya hiç değmeyecek klasörler: gizli klasörler (. ile başlayan), sistem klasörleri
   * ($ ile başlayan, Windows, Program Files, AppData, Geri Dönüşüm Kutusu), node_modules.
   */
  const SKIPPED_FOLDERS =
    /^(\.|\$|node_modules$|System Volume Information$|Windows$|Program Files|AppData$|\$RECYCLE)/i;

  // ---------------------------------------------------------------- IndexedDB
  // Küçük resimler, okunmuş etiketler, ayıklanmış altyazılar ve klasör tanıtıcıları burada
  // tutulur. Her fonksiyon hata vermek yerine "hiçbir şey" (null / boş liste) ile sonuçlanır:
  // bu önbellekler isteğe bağlıdır; tarayıcı IndexedDB'yi engellese de uygulama çalışır.

  // Veritabanı bir kez açılır; sonraki çağrılar aynı Promise'i kullanır
  let databasePromise = null;

  /**
   * Veritabanını açar (gerekirse oluşturur).
   * @returns {Promise<IDBDatabase|null>} veritabanı; tarayıcı izin vermezse null
   */
  function openDatabase() {
    if (!databasePromise) {
      databasePromise = new Promise((resolve) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
        // Veritabanı ilk kez oluşturuluyor ya da sürümü yükseldi: eksik depoları ekle
        request.onupgradeneeded = () => {
          for (const storeName of STORE_NAMES) {
            if (!request.result.objectStoreNames.contains(storeName))
              request.result.createObjectStore(storeName);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(null);
      });
    }
    return databasePromise;
  }

  /**
   * Bir yazma işlemi (put ya da delete) çalıştırır; işlem (transaction) bitince sonuçlanır.
   * @param {string} storeName depo adı
   * @param {(store: IDBObjectStore) => void} write depoya yazan fonksiyon
   * @returns {Promise<void>} işlem bitince (başarılı ya da başarısız) tamamlanır
   */
  async function writeToStore(storeName, write) {
    const db = await openDatabase();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const transaction = db.transaction(storeName, 'readwrite');
        write(transaction.objectStore(storeName));
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => resolve();
      } catch (error) {
        reportProblem(`Writing to the "${storeName}" cache`, error);
        resolve();
      }
    });
  }

  // Küçük, Promise tabanlı bir IndexedDB sarmalayıcısı (IndexedDB'nin kendisi olay tabanlıdır)
  const database = {
    /**
     * Bir değeri anahtarıyla okur.
     * @param {string} storeName depo adı
     * @param {*} key anahtar
     * @returns {Promise<*>} saklanan değer; yoksa null
     */
    async get(storeName, key) {
      const db = await openDatabase();
      if (!db) return null;
      return new Promise((resolve) => {
        const request = db.transaction(storeName).objectStore(storeName).get(key);
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => resolve(null);
      });
    },
    // Bir değeri yazar (varsa üzerine yazar)
    put(storeName, key, value) {
      return writeToStore(storeName, (store) => store.put(value, key));
    },
    // Bir değeri siler
    remove(storeName, key) {
      return writeToStore(storeName, (store) => store.delete(key));
    },
    /**
     * Bir depodaki her şeyi okur. İmleç (cursor) kayıtları tek tek dolaşır; her kayıttan
     * sonra cursor.continue() bir sonrakini ister, kayıt kalmayınca cursor null olur.
     * @param {string} storeName depo adı
     * @returns {Promise<Array<{ key: *, value: * }>>} bütün kayıtlar
     */
    async all(storeName) {
      const db = await openDatabase();
      if (!db) return [];
      return new Promise((resolve) => {
        const rows = [];
        const request = db.transaction(storeName).objectStore(storeName).openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) {
            resolve(rows);
            return;
          }
          rows.push({ key: cursor.key, value: cursor.value });
          cursor.continue();
        };
        request.onerror = () => resolve(rows);
      });
    },
  };

  /** Video küçük resimleri iki kaynakta da aynı biçimde önbelleğe alınır ('thumbs' deposu). */
  const thumbCache = {
    get: (key) => database.get('thumbs', key),
    put: (key, value) => database.put('thumbs', key, value),
  };

  // ---------------------------------------------------------------- iki kaynağın ortak kodu

  /**
   * Boş (ilk ziyaret) durum nesnesi. localStorage'daki 'whistler.state' anahtarının
   * JSON yapısı budur:
   *   roots:    her kütüphanenin klasör yolları ({ videos: [], music: [], pictures: [] }),
   *   resume:   video yolu -> { t: kalınan saniye, done: izlendi mi },
   *   settings: ayar adı -> değer (yalnızca varsayılandan farklı olanlar).
   * Her çağrıda yeni bir nesne döner (paylaşılan bir nesne yanlışlıkla değişmesin).
   */
  const createEmptyState = () => ({
    roots: { videos: [], music: [], pictures: [] },
    resume: {},
    settings: {},
  });

  /**
   * Kayıtlı duruma bir değişiklik (yama / patch) uygular. Tek fonksiyon bütün CRUD
   * işlemlerini karşılar:
   *   roots:       kök listesinin tamamı yenisiyle değiştirilir (ekleme ve silme),
   *   settings:    verilen ayarlar mevcutların üzerine yazılır (güncelleme),
   *   resume:      verilen kaldığı yer kayıtları eklenir / güncellenir,
   *   clearResume: verilen yolun kaydı silinir (delete işleci).
   * @param {object} state değiştirilecek durum nesnesi
   * @param {{ roots?: object, settings?: object, resume?: object, clearResume?: string }} patch
   *   uygulanacak değişiklik
   */
  function applyStatePatch(state, patch) {
    if (patch.roots) state.roots = patch.roots;
    if (patch.settings) Object.assign(state.settings, patch.settings);
    if (patch.resume) Object.assign(state.resume, patch.resume);
    if (patch.clearResume) delete state.resume[patch.clearResume];
  }

  /**
   * Matroska (MKV) çözümleyicisinin okuduklarından altyazı parçalarını, ses parçalarını ve
   * bölümleri ayıklayıp oynatıcının beklediği biçime getirir.
   * @param {object} matroskaInfo parsers.js'in döndürdüğü { tracks, chapters }
   * @returns {{pictureSubtitleCount: number, subs: object[], audio: object[],
   *   chapters: object[]}} oynatıcı için parça bilgisi
   */
  function describeMatroskaTracks(matroskaInfo) {
    // Matroska standardındaki parça türü numaraları
    const TRACK_TYPE_AUDIO = 2;
    const TRACK_TYPE_SUBTITLE = 17;
    const isSubtitle = (track) => track.type === TRACK_TYPE_SUBTITLE;
    // Metin altyazıların codec kimlikleri: S_TEXT/UTF8 (SRT), S_TEXT/ASS, S_TEXT/SSA
    const isTextSubtitle = (track) =>
      isSubtitle(track) && /S_TEXT\/(UTF8|ASS|SSA)/i.test(track.codec);
    return {
      // Resim olarak saklanan altyazılar (Blu-ray PGS, DVD VobSub) tarayıcıda gösterilemez;
      // yalnızca sayıları menüde açıklama için tutulur
      pictureSubtitleCount: matroskaInfo.tracks.filter(
        (track) => isSubtitle(track) && !isTextSubtitle(track),
      ).length,
      subs: matroskaInfo.tracks.filter(isTextSubtitle).map((track) => ({
        n: track.n,
        lang: track.lang,
        langIETF: track.langIETF,
        name: track.name,
        default: track.default,
        forced: track.forced,
        kind: /ASS|SSA/i.test(track.codec) ? 'ass' : 'srt',
      })),
      audio: matroskaInfo.tracks
        .filter((track) => track.type === TRACK_TYPE_AUDIO)
        .map((track) => ({
          n: track.n,
          lang: track.lang,
          name: track.name,
          default: track.default,
          // "A_AAC" -> "AAC": codec kimliğinin baştaki "A_" (audio) öneki atılır
          codec: track.codec.replace(/^A_/, ''),
        })),
      chapters: matroskaInfo.chapters,
    };
  }

  // ---------------------------------------------------------------- yerel kaynak (local)

  /**
   * Yerel kaynağı oluşturur: klasörleri tarayıcının içinden okuyan kaynak.
   * @returns {object} kaynak nesnesi (sunucu kaynağıyla aynı fonksiyonlara sahip)
   */
  function createLocalSource() {
    const source = { local: true, state: createEmptyState(), needsReconnect: false, thumbCache };
    // klasör kimliği -> { id, name, handle }; tarayıcı tanıtıcıyı unuttuysa handle yoktur
    const folders = new Map();
    const directoryCache = new Map(); // yol -> klasör tanıtıcısı (tekrar tekrar aranmasın)
    const recordCache = new Map(); // yol -> dosya kaydı
    const coverByFolder = new Map(); // klasör yolu -> o klasördeki kapak resminin kaydı
    const objectUrls = new Map(); // dosya yolu -> blob: adresi
    const coverUrls = new Map(); // dosya yolu -> gömülü kapak resminin blob: adresi

    // Yol yardımcıları: "id/alt/klasör" <-> ["id", "alt", "klasör"]
    const splitPath = (path) => path.split('/').filter(Boolean);
    const joinPath = (...parts) => parts.filter(Boolean).join('/');
    // Yolun ilk parçası, açılan klasörün kimliğidir
    const folderIdOf = (path) => splitPath(path)[0];
    // Doğal sıralama: numeric: true ile "2" < "10"; sensitivity: 'base' harf duyarsız
    const naturalPathOrder = (first, second) =>
      first.path.localeCompare(second.path, undefined, { numeric: true, sensitivity: 'base' });

    // ------------------------------------------------ kayıtlı durum (localStorage)

    /**
     * Sayfa bir klasörü şu anda okuyabilir mi? Tarayıcı yeniden açıldığında izinler düşer;
     * kullanıcı yeniden onaylayana kadar 'prompt' döner.
     * @param {object} folder klasör kaydı
     * @returns {Promise<boolean>} okuma izni varsa true
     */
    async function hasReadPermission(folder) {
      if (!folder.handle) return false; // tarayıcı bu tanıtıcıyı saklayamadı
      try {
        return (await folder.handle.queryPermission({ mode: 'read' })) === 'granted';
      } catch {
        return false; // klasör taşınmış ya da silinmiş
      }
    }

    /**
     * Önceki ziyaretlerde kaydedilenleri okur (CRUD: Read). localStorage, 'whistler.state'
     * anahtarı altında tek bir JSON metni tutar:
     *   { roots: { videos, music, pictures }, resume: { yol: { t, done } },
     *     settings: { ad: değer } }
     * Klasör tanıtıcılarının kendileri JSON'a çevrilemez; bu yüzden IndexedDB'de ('handles'
     * deposu) dururlar ve köklerle klasör kimliği üzerinden eşleştirilirler.
     * @returns {Promise<object>} yüklenen durum
     */
    source.loadState = async () => {
      try {
        // getItem ilk ziyarette (ya da site verileri silinince) null döner; o zaman '{}'
        // kullanılır ve createEmptyState() eksik her parçayı doldurur
        const saved = JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
        source.state = Object.assign(createEmptyState(), saved);
      } catch (error) {
        // Metin geçerli JSON değil (elle değiştirilmiş, yarım kalmış): çökme, temiz başla
        reportProblem('Reading the saved state', error);
        source.state = createEmptyState();
      }
      // Saklanan klasör tanıtıcılarını IndexedDB'den yükle
      for (const row of await database.all('handles')) folders.set(row.key, row.value);
      // Artık var olmayan bir açılmış klasörün içindeki kütüphane klasörü listeden çıkarılır
      for (const kind of Object.keys(source.state.roots)) {
        source.state.roots[kind] = source.state.roots[kind].filter((root) =>
          folders.has(folderIdOf(root)),
        );
      }
      // İzni düşmüş klasör varsa başlat ekranı "yeniden bağlan" seçeneği gösterir
      source.needsReconnect = false;
      for (const folder of folders.values()) {
        if (!(await hasReadPermission(folder))) source.needsReconnect = true;
      }
      return source.state;
    };

    /**
     * Bir değişikliği (ekleme / güncelleme / silme) bellekteki duruma uygular ve durumun
     * tamamını tek seferde localStorage'a geri yazar (CRUD: Create, Update, Delete).
     * Çağıranlar (js/state.js'teki saveSettings / saveRoots / saveResumePoint; onları da
     * ekranlar kullanır) sayfayı aynı adımda günceller; böylece ekran ve depolama hep uyumlu.
     * @param {object} patch uygulanacak değişiklik (bkz. applyStatePatch)
     * @returns {Promise<object>} güncel durum
     * @throws {Error} depolama dolu ya da engelli ise (asıl hata cause içinde)
     */
    source.saveState = async (patch) => {
      applyStatePatch(source.state, patch);
      try {
        // Depolama kotası dolunca ya da tarayıcı depolamayı engellerse setItem hata fırlatır
        localStorage.setItem(STATE_KEY, JSON.stringify(source.state));
      } catch (error) {
        throw new Error('The browser storage is full or blocked', { cause: error });
      }
      return source.state;
    };

    // ------------------------------------------------ klasör açmak
    // İki yol var. Chrome ve Edge: showDirectoryPicker; tanıtıcı (handle) saklanabilir.
    // Diğer tarayıcılar: klasör seçen bir <input> ya da bırakılan bir klasör. Bunlar düz bir
    // dosya listesi verir; liste, gerçek bir tanıtıcıyla aynı fonksiyonlara sahip bir ağaca
    // dönüştürülür (createVirtualDirectory). Böylece kodun geri kalanı farkı bilmez.

    // Tarayıcı klasörleri oturumlar arasında hatırlayabiliyor mu? (özellik denetimi)
    source.canRememberFolders = typeof window.showDirectoryPicker === 'function';
    // En azından klasör seçen <input webkitdirectory> destekleniyor mu?
    source.isSupported = () =>
      source.canRememberFolders || 'webkitdirectory' in document.createElement('input');

    /**
     * Sayfanın elindeki dosyalardan kurulan, FileSystemDirectoryHandle yerine geçen sanal
     * bir klasör nesnesi. Gerçek tanıtıcının kullanılan fonksiyonlarını taklit eder:
     * entries (async generator), getDirectoryHandle, queryPermission, isSameEntry ...
     * @param {string} name klasörün adı
     * @returns {object} sanal klasör
     */
    function createVirtualDirectory(name) {
      return {
        kind: 'directory',
        name,
        isVirtual: true,
        directories: new Map(),
        files: new Map(),
        // async *: asenkron üreteç (generator); for await ile [ad, öğe] çiftleri dolaşılır.
        // yield* önce alt klasörleri, sonra dosyaları tek tek verir
        async *entries() {
          yield* this.directories;
          yield* this.files;
        },
        async getDirectoryHandle(childName) {
          const child = this.directories.get(childName);
          if (!child) throw new Error('No such folder');
          return child;
        },
        // Sanal klasör sayfanın elindeki dosyalardır; izin her zaman vardır
        async queryPermission() {
          return 'granted';
        },
        async requestPermission() {
          return 'granted';
        },
        async isSameEntry(other) {
          return Boolean(other) && other.isVirtual === true && other.name === this.name;
        },
      };
    }

    /**
     * Düz bir dosya listesinden sanal bir klasör ağacı kurar. Her dosyanın yolu parçalara
     * bölünür; son parça dosya adıdır, öncekiler klasörlerdir. Eksik klasörler yol boyunca
     * oluşturulur ve dosya en içteki klasöre konur.
     * @param {string} rootName kök klasörün adı
     * @param {Array<{ relativePath: string, file: File }>} entries köke göre göreli yollar
     * @returns {object} kök sanal klasör
     */
    function buildVirtualTree(rootName, entries) {
      const root = createVirtualDirectory(rootName);
      for (const { relativePath, file } of entries) {
        const parts = relativePath.split('/').filter(Boolean);
        if (parts.length === 0) continue;
        const fileName = parts.pop();
        let directory = root;
        // Yol boyunca in; olmayan klasörü oluştur
        for (const part of parts) {
          if (!directory.directories.has(part))
            directory.directories.set(part, createVirtualDirectory(part));
          directory = directory.directories.get(part);
        }
        // Dosya, gerçek tanıtıcıdaki gibi getFile() ile File nesnesini veren bir kayıttır
        directory.files.set(fileName, { kind: 'file', name: fileName, getFile: async () => file });
      }
      return root;
    }

    /**
     * Bir FileList'ten ağaç kurar. Klasör seçen <input>, her dosyayı webkitRelativePath
     * içinde "Kök/alt/dosya" diye bildirir; ilk parça kök klasörün adıdır ve atılır.
     * @param {FileList} fileList seçilen ya da bırakılan dosyalar
     * @returns {object|null} kök sanal klasör; dosya yoksa null
     */
    function treeFromFileList(fileList) {
      const files = [...fileList];
      if (files.length === 0) return null;
      const partsOf = (file) => (file.webkitRelativePath || file.name).split('/');
      const firstParts = partsOf(files[0]);
      const rootName = firstParts.length > 1 ? firstParts[0] : t('Dropped files');
      const entries = files.map((file) => {
        const parts = partsOf(file);
        return { relativePath: (parts.length > 1 ? parts.slice(1) : parts).join('/'), file };
      });
      return buildVirtualTree(rootName, entries);
    }

    /**
     * Gizli bir <input type="file" webkitdirectory> ile klasör ister (Firefox, Safari).
     * @returns {Promise<object|null>} sanal klasör ağacı; iptal edilirse null
     */
    function pickWithFileInput() {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.webkitdirectory = true; // tek tek dosya değil, klasör seçtirir
        input.multiple = true;
        input.hidden = true;
        document.body.appendChild(input);
        // Promise yalnızca bir kez sonuçlanmalı (change, cancel ve focus üçü de gelebilir)
        let isSettled = false;
        const settle = (tree) => {
          if (isSettled) return;
          isSettled = true;
          input.remove();
          resolve(tree);
        };
        input.addEventListener('change', () => settle(treeFromFileList(input.files)));
        input.addEventListener('cancel', () => settle(null));
        // "cancel" olayı olmayan tarayıcılar: pencere odağı geri alır ve hiçbir şey
        // seçilmemiştir. 1,5 saniye beklenir, çünkü "change" odaktan biraz sonra gelebilir
        window.addEventListener('focus', () => setTimeout(() => settle(null), 1500), {
          once: true,
        });
        input.click();
      });
    }

    /**
     * Açılan bir klasörü listeye ekler; aynı klasör zaten listedeyse onu döndürür.
     * @param {object} handle klasör tanıtıcısı ya da sanal klasör
     * @returns {Promise<{ path: string, name: string }>} klasörün yolu (kimliği) ve adı
     */
    async function registerFolder(handle) {
      for (const folder of folders.values()) {
        try {
          if (folder.handle && (await folder.handle.isSameEntry(handle)))
            return { path: folder.id, name: folder.name };
        } catch {
          // Bayatlamış bir tanıtıcı karşılaştırılamaz; farklı bir klasör sayılır
        }
      }
      // Benzersiz kimlik: "f" + zamanın 36 tabanında yazımı + 4 rastgele karakter
      const id = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const folder = { id, name: handle.name, handle };
      folders.set(id, folder);
      directoryCache.clear();
      // Gerçek tanıtıcı IndexedDB'de saklanabilir; sanal ağaç saklanamaz, bu yüzden onun
      // yalnızca var olduğuna dair bir not (transient: true) tutulur
      const stored = handle.isVirtual ? { id, name: handle.name, transient: true } : folder;
      await database.put('handles', id, stored);
      return { path: id, name: handle.name };
    }

    /**
     * Kullanıcıdan bir klasör seçmesini ister; tarayıcıya göre klasör seçiciyi ya da
     * klasör seçen <input>'u kullanır.
     * @returns {Promise<{ path: string, name: string }|null>} klasör; iptal edilirse null
     * @throws {Error} tarayıcıda hiçbir klasör erişimi yoksa
     */
    source.pickFolder = async () => {
      if (!source.isSupported()) {
        throw new Error(
          t(
            'This browser has no folder access at all. Use Chrome, Edge, Firefox or Safari, or run the optional server.js.',
          ),
        );
      }
      let handle = null;
      if (source.canRememberFolders) {
        try {
          // Yalnızca okuma izni istenir: sayfa diske hiçbir zaman yazmaz
          handle = await window.showDirectoryPicker({ mode: 'read' });
        } catch {
          return null; // kullanıcı seçiciyi kapattı
        }
      } else {
        handle = await pickWithFileInput();
      }
      return handle ? registerFolder(handle) : null;
    };

    /**
     * Sayfaya bırakılanları açar. Bırakılan klasörler kendi ağaçlarını, tek tek bırakılan
     * dosyalar birlikte "Dropped files" adlı bir ağaç oluşturur.
     * @param {DataTransfer} dataTransfer bırakma olayının veri nesnesi
     * @returns {Promise<Array<{ path: string, name: string }>>} açılan klasörler
     */
    source.fromDrop = async (dataTransfer) => {
      // webkitGetAsEntry: bırakılan öğeyi klasör / dosya girdisine çevirir (klasörlerin
      // içine inebilmek için gereklidir)
      const droppedEntries = [...(dataTransfer.items || [])]
        .map((item) => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null))
        .filter(Boolean);

      // Klasör okuyucusu girdilerini parça parça verir; boş parça gelene kadar okunur
      const readDirectory = (directoryEntry) =>
        new Promise((resolve) => {
          const reader = directoryEntry.createReader();
          const children = [];
          const readBatch = () => {
            reader.readEntries(
              (batch) => {
                if (batch.length === 0) {
                  resolve(children);
                  return;
                }
                children.push(...batch);
                readBatch();
              },
              () => resolve(children),
            );
          };
          readBatch();
        });
      // Bir dosya girdisini File nesnesine çevirir (geri çağırmalı API'yi Promise'e sarar)
      const fileOf = (fileEntry) =>
        new Promise((resolve) => fileEntry.file(resolve, () => resolve(null)));

      // Bir klasörün bütün dosyalarını özyinelemeli (recursive) olarak toplar; prefix,
      // köke göre göreli yolu taşır
      async function collectFiles(directoryEntry, prefix, entries) {
        for (const child of await readDirectory(directoryEntry)) {
          if (child.isDirectory) {
            await collectFiles(child, `${prefix}${child.name}/`, entries);
          } else {
            const file = await fileOf(child);
            if (file) entries.push({ relativePath: prefix + child.name, file });
          }
        }
      }

      const openedFolders = [];
      const looseFiles = [];
      for (const entry of droppedEntries) {
        if (entry.isDirectory) {
          const entries = [];
          await collectFiles(entry, '', entries);
          openedFolders.push(await registerFolder(buildVirtualTree(entry.name, entries)));
        } else {
          const file = await fileOf(entry);
          if (file) looseFiles.push({ relativePath: file.name, file });
        }
      }
      // Girdi API'si olmayan tarayıcılar: yalnızca düz dosya listesi kullanılabilir
      if (droppedEntries.length === 0 && dataTransfer.files && dataTransfer.files.length > 0) {
        const tree = treeFromFileList(dataTransfer.files);
        if (tree) openedFolders.push(await registerFolder(tree));
      } else if (looseFiles.length > 0) {
        openedFolders.push(await registerFolder(buildVirtualTree(t('Dropped files'), looseFiles)));
      }
      return openedFolders;
    };

    // ------------------------------------------------ yeni oturumda yeniden bağlanmak

    /**
     * Chrome ve Edge: hatırlanan klasörleri yeniden okumak için izin ister. requestPermission
     * yalnızca bir kullanıcı etkileşimi (tıklama, tuş) sırasında çağrılabilir.
     * @returns {Promise<boolean>} bütün izinler verildiyse true
     */
    source.reconnect = async () => {
      let allGranted = true;
      for (const folder of folders.values()) {
        if (!folder.handle) {
          allGranted = false; // reconnectMissing ile tek tek yeniden seçilir
          continue;
        }
        try {
          // Önce sor (sessiz), izin yoksa iste (tarayıcı kullanıcıya bir onay kutusu gösterir)
          let permission = await folder.handle.queryPermission({ mode: 'read' });
          if (permission !== 'granted')
            permission = await folder.handle.requestPermission({ mode: 'read' });
          if (permission !== 'granted') allGranted = false;
        } catch {
          allGranted = false;
        }
      }
      source.needsReconnect = !allGranted;
      directoryCache.clear();
      return allGranted;
    };

    /**
     * Tarayıcının unuttuğu (tanıtıcısı olmayan) klasörlerin adları.
     * @returns {string[]} klasör adları
     */
    source.missingFolders = () =>
      [...folders.values()].filter((folder) => !folder.handle).map((folder) => folder.name);

    /**
     * Firefox ve Safari: unutulan bir klasörü yeniden ister. Klasör kimliğini korur; böylece
     * onun içini gösteren kütüphane klasörleri ve kaldığı yer kayıtları (localStorage'da
     * "id/..." yollarıyla saklı) çalışmaya devam eder.
     * @param {string} folderName yeniden istenen klasörün adı
     * @returns {Promise<boolean>} klasör yeniden açıldıysa true
     */
    source.reconnectMissing = async (folderName) => {
      const folder = [...folders.values()].find(
        (candidate) => !candidate.handle && candidate.name === folderName,
      );
      if (!folder) return false;
      const tree = await pickWithFileInput();
      if (!tree) return false;
      folder.handle = tree;
      folder.name = tree.name;
      directoryCache.clear();
      source.needsReconnect = source.missingFolders().length > 0;
      return true;
    };

    /**
     * Bir klasörü unutur (CRUD: Delete): tanıtıcıyı IndexedDB'den siler, o klasörün içini
     * gösteren bütün kütüphane köklerini listeden çıkarır ve durumu localStorage'a yazar
     * (saveState({}) boş bir yamayla yalnızca mevcut durumu kaydeder).
     * @param {string} folderId klasörün kimliği
     */
    source.forgetFolder = async (folderId) => {
      folders.delete(folderId);
      await database.remove('handles', folderId);
      for (const kind of Object.keys(source.state.roots)) {
        source.state.roots[kind] = source.state.roots[kind].filter(
          (root) => folderIdOf(root) !== folderId,
        );
      }
      await source.saveState({});
    };

    /**
     * İç yolu kullanıcının okuyabileceği biçime çevirir:
     * "f8k2x/Shows/Season 1" -> "My Folder › Shows › Season 1" (kimlik yerine klasör adı).
     * @param {string} path iç yol
     * @returns {string} gösterim yolu
     */
    source.rootLabel = (path) => {
      const parts = splitPath(path);
      const folder = folders.get(parts[0]);
      if (!folder) return path;
      return [folder.name, ...parts.slice(1)].join(' › ');
    };
    source.displayPath = source.rootLabel;

    // ------------------------------------------------ klasörleri okumak

    /**
     * Bir iç yolun klasör tanıtıcısını bulur: açılan klasörün tanıtıcısından başlayıp yol
     * parçaları boyunca getDirectoryHandle ile iner. Sonuç önbelleğe alınır.
     * @param {string} path iç yol ("id/alt/klasör")
     * @returns {Promise<object>} klasör tanıtıcısı
     * @throws {Error} klasör artık erişilebilir değilse
     */
    async function directoryHandleFor(path) {
      if (directoryCache.has(path)) return directoryCache.get(path);
      const parts = splitPath(path);
      const folder = folders.get(parts[0]);
      if (!folder || !folder.handle) throw new Error(t('Folder is no longer available'));
      let directory = folder.handle;
      for (const part of parts.slice(1)) directory = await directory.getDirectoryHandle(part);
      directoryCache.set(path, directory);
      return directory;
    }

    /**
     * Ekranların kullandığı dosya kaydını oluşturur: ad, yol, tür, boyut, tarih ve File
     * nesnesinin kendisi. Klasör kapağı adındaki resimler (ör. cover.jpg) klasörün kapağı
     * olarak not edilir (albümler için).
     * @param {string} folderPath dosyanın bulunduğu klasörün yolu
     * @param {string} name dosya adı
     * @param {object} fileHandle dosya tanıtıcısı
     * @returns {Promise<object>} dosya kaydı
     */
    async function createFileRecord(folderPath, name, fileHandle) {
      const file = await fileHandle.getFile();
      const record = {
        name,
        path: joinPath(folderPath, name),
        dir: folderPath,
        kind: Parsers.kindOf(name),
        size: file.size,
        mtime: file.lastModified,
        file,
      };
      recordCache.set(record.path, record);
      if (record.kind === 'image' && Parsers.COVER_NAMES.includes(name.toLowerCase())) {
        coverByFolder.set(folderPath, record);
      }
      return record;
    }

    /**
     * Tek bir klasörü listeler: alt klasörler ve medya dosyaları; gizli ve sistem girdileri
     * yok. My Computer'daki klasör tarayıcısı kullanır.
     * @param {string} path klasörün iç yolu
     * @returns {Promise<{path: string, name: string, parent: string|null, entries: object[]}>}
     *   klasörün adı, üst klasörü ve girdileri
     */
    source.listFolder = async (path) => {
      const directory = await directoryHandleFor(path);
      const entries = [];
      // for await: entries() asenkron bir üreteçtir, her adımda [ad, girdi] verir
      for await (const [name, entry] of directory.entries()) {
        // $ ya da . ile başlayan adlar sistem / gizli girdilerdir
        if (/^(\$|\.)/.test(name)) continue;
        if (entry.kind === 'directory') {
          const childPath = joinPath(path, name);
          directoryCache.set(childPath, entry);
          entries.push({ name, path: childPath, kind: 'dir' });
          continue;
        }
        const kind = Parsers.kindOf(name);
        if (kind === 'file') continue; // medya dosyası değil
        try {
          const record = await createFileRecord(path, name, entry);
          // Altyazı dosyaları listelenmez, yalnızca hatırlanır (video açılınca bulunsunlar)
          if (kind !== 'subs') entries.push(record);
        } catch (error) {
          reportProblem(`Reading ${name}`, error);
        }
      }
      // Klasörün adı: alt klasörse yolun son parçası, kökse açılan klasörün adı.
      // Üst klasör: kökün üstü yoktur (null)
      const parts = splitPath(path);
      const openedFolder = folders.get(parts[0]);
      const name =
        parts.length > 1 ? parts[parts.length - 1] : (openedFolder && openedFolder.name) || path;
      const parent = parts.length > 1 ? parts.slice(0, -1).join('/') : null;
      return { path, name, parent, entries };
    };

    /**
     * Bir klasörü ve altındaki her şeyi dolaşır (genişlik öncelikli arama: bekleyen klasörler
     * bir kuyrukta tutulur, shift ile baştan alınır, alt klasörler sona eklenir). Çok büyük
     * diskler sayfayı kilitlemesin diye üç sınır vardır: en çok 40 000 dosya, en çok 8 kat
     * derinlik ve bir zaman bütçesi (varsayılan 60 saniye).
     * @param {string} rootPath taranacak klasör
     * @param {string[]} kinds döndürülecek dosya türleri ('video', 'audio', 'image')
     * @param {{ budgetMs?: number }} [options] dolaşmanın sürebileceği en uzun süre
     * @returns {Promise<object[]>} yola göre sıralı dosya kayıtları
     */
    source.scanFolder = async (rootPath, kinds, options = {}) => {
      const MAX_FILES = 40000;
      const MAX_DEPTH = 8;
      const deadline = Date.now() + (options.budgetMs || 60000);
      // Altyazı dosyaları ve kapak resimleri yol üstünde kaydedilir: yanlarındaki videolar
      // ve albümler için (ama sonuç listesine konmazlar)
      const recordedKinds = new Set([...kinds, 'subs']);
      const files = [];
      const pending = [{ path: rootPath, depth: 0 }];

      while (pending.length > 0 && files.length < MAX_FILES && Date.now() < deadline) {
        const { path, depth } = pending.shift();
        let directory;
        try {
          directory = await directoryHandleFor(path);
        } catch {
          continue; // bu dal artık yok; geri kalanı yine de okunabilir
        }
        try {
          for await (const [name, entry] of directory.entries()) {
            if (entry.kind === 'directory') {
              if (depth < MAX_DEPTH && !SKIPPED_FOLDERS.test(name)) {
                const childPath = joinPath(path, name);
                directoryCache.set(childPath, entry);
                pending.push({ path: childPath, depth: depth + 1 });
              }
              continue;
            }
            const kind = Parsers.kindOf(name);
            const isCoverPicture =
              kind === 'image' && Parsers.COVER_NAMES.includes(name.toLowerCase());
            if (!recordedKinds.has(kind) && !isCoverPicture) continue;
            try {
              const record = await createFileRecord(path, name, entry);
              record.root = rootPath;
              if (kinds.includes(kind)) files.push(record);
            } catch {
              // Okunamayan tek bir dosya taramayı durdurmaz
            }
          }
        } catch (error) {
          // Tarama sırasında izin düştü ya da klasör silindi
          reportProblem(`Scanning ${path}`, error);
        }
      }
      return files.sort(naturalPathOrder);
    };

    /**
     * Bir klasörde medyanın nerede durduğuna bakar; yalnızca dosya adlarıyla (hiçbir dosya
     * açılmaz, bu yüzden hızlıdır). Her tür için, klasörün hemen içindeki, o türden dosya
     * barındıran alt klasörleri listeler; '' klasörün kendisi demektir. Müzik ya da videoların
     * yanında duran resimler kapak ve afiştir, fotoğraf koleksiyonu değil; sayılmazlar.
     * library.js'teki addFolderToLibraries bu sonuçla klasörü kütüphanelere dağıtır.
     * @param {string} rootPath bakılacak klasör
     * @param {{ budgetMs?: number }} [options] bakmanın sürebileceği en uzun süre
     * @returns {Promise<{ video: string[], audio: string[], image: string[] }>} türe göre
     *   alt klasör adları
     */
    source.findMediaFolders = async (rootPath, options = {}) => {
      const MAX_DEPTH = 8;
      const deadline = Date.now() + (options.budgetMs || 5000);
      // Set: aynı alt klasör bir kez sayılır
      const found = { video: new Set(), audio: new Set(), image: new Set() };
      // topFolder: bu dalın içinde bulunduğu, rootPath'in doğrudan alt klasörü
      // (rootPath'in kendisi için '')
      const pending = [{ path: rootPath, depth: 0, topFolder: '' }];

      while (pending.length > 0 && Date.now() < deadline) {
        const { path, depth, topFolder } = pending.shift();
        let hasPictures = false;
        let hasOtherMedia = false;
        try {
          const directory = await directoryHandleFor(path);
          for await (const [name, entry] of directory.entries()) {
            if (entry.kind === 'directory') {
              if (depth < MAX_DEPTH && !SKIPPED_FOLDERS.test(name)) {
                const childPath = joinPath(path, name);
                directoryCache.set(childPath, entry);
                pending.push({ path: childPath, depth: depth + 1, topFolder: topFolder || name });
              }
              continue;
            }
            const kind = Parsers.kindOf(name);
            if (kind === 'video' || kind === 'audio') {
              found[kind].add(topFolder);
              hasOtherMedia = true;
            } else if (kind === 'image') {
              hasPictures = true;
            }
          }
        } catch (error) {
          reportProblem(`Looking through ${path}`, error); // okunamayan klasör: devam et
        }
        // Resimler yalnızca yanlarında müzik / video yoksa fotoğraf sayılır
        if (hasPictures && !hasOtherMedia) found.image.add(topFolder);
      }
      return { video: [...found.video], audio: [...found.audio], image: [...found.image] };
    };

    // ------------------------------------------------ dosyalar

    /**
     * Bir dosya için <video>, <audio> ya da <img> öğesinin oynatabileceği bir blob: adresi
     * verir. Adres dosya başına bir kez oluşturulur ve saklanır (URL.createObjectURL her
     * çağrıda yeni bir adres ve bellek kaydı üretirdi).
     * @param {object|string} fileOrPath dosya kaydı ya da yolu
     * @returns {string} blob: adresi; dosya bilinmiyorsa boş metin
     */
    source.urlFor = (fileOrPath) => {
      const record = typeof fileOrPath === 'string' ? recordCache.get(fileOrPath) : fileOrPath;
      if (!record || !record.file) return '';
      if (!objectUrls.has(record.path))
        objectUrls.set(record.path, URL.createObjectURL(record.file));
      return objectUrls.get(record.path);
    };

    /**
     * Çözümleyiciler (parsers.js) için bir File üzerinde bayt okuyucu. Dosyanın tamamı
     * belleğe alınmaz: file.slice ile yalnızca istenen aralık okunur (gigabaytlık videolarda
     * önemlidir).
     */
    const readerFor = (file) =>
      new Parsers.Reader(async (position, length) => {
        return new Uint8Array(await file.slice(position, position + length).arrayBuffer());
      }, file.size);

    /**
     * Henüz etiketi olmayan her dosyanın etiketlerini, aynı anda dört dosya olacak biçimde
     * okur ve kayda file.tags olarak yazar. Okunan etiketler IndexedDB'de ('tags' deposu)
     * saklanır; anahtar yol + boyut + tarih olduğundan dosya değişince yeniden okunur.
     * @param {object[]} files dosya kayıtları
     * @param {(done: number, total: number) => void} [onProgress] ilerleme bildirimi
     * @returns {Promise<object[]>} aynı dosyalar, etiketleriyle
     */
    source.loadTags = async (files, onProgress) => {
      const WORKER_COUNT = 4;
      const untagged = files.filter((file) => !file.tags);
      let nextIndex = 0;
      let doneCount = 0;

      // Dört "işçi" aynı listeden sırayla dosya alır (nextIndex++ paylaşılan sayaçtır).
      // JavaScript tek iş parçacıklıdır; işçiler await noktalarında sırayla çalışır, böylece
      // bir dosyanın okunmasını beklerken diğerlerininki ilerler
      async function worker() {
        while (nextIndex < untagged.length) {
          const file = untagged[nextIndex++];
          const cacheKey = `${file.path}|${file.size}|${file.mtime}`;
          let tags = await database.get('tags', cacheKey);
          // Önbellekte yoksa dosyadan oku; okunamazsa boş etiket (bir daha denenmesin)
          if (!tags) {
            try {
              tags = await Parsers.readTags(readerFor(file.file), file.name, false);
            } catch (error) {
              reportProblem(`Reading the tags of ${file.name}`, error);
              tags = {};
            }
            await database.put('tags', cacheKey, tags);
          }
          file.tags = { ...tags };
          // Gömülü kapak yoksa klasördeki kapak resmi kullanılır
          if (!file.tags.cover && coverByFolder.has(file.dir)) {
            file.tags.folderCover = coverByFolder.get(file.dir).path;
          }
          doneCount++;
          // İlerleme her 25 dosyada bir ve sonda bildirilir (her dosyada DOM'a yazmak yavaş)
          if (onProgress && (doneCount % 25 === 0 || doneCount === untagged.length)) {
            onProgress(doneCount, untagged.length);
          }
        }
      }
      // Dört işçiyi başlat ve hepsinin bitmesini bekle
      await Promise.all(Array.from({ length: WORKER_COUNT }, worker));
      return files;
    };

    /**
     * Bir dosyanın kapak resmi için adres verir: dosyaya gömülü kapak, yoksa klasördeki
     * kapak resmi. Gömülü kapak için dosya yeniden okunur (bu kez resim verisiyle birlikte,
     * üçüncü parametre true) ve resimden bir blob: adresi oluşturulur.
     * @param {object} record dosya kaydı (etiketleri okunmuş)
     * @returns {Promise<string|null>} kapak adresi; kapak yoksa null
     */
    source.coverUrl = async (record) => {
      if (!record || !record.tags) return null;
      if (record.tags.cover) {
        if (coverUrls.has(record.path)) return coverUrls.get(record.path);
        try {
          const tags = await Parsers.readTags(readerFor(record.file), record.name, true);
          if (tags.coverData) {
            const url = URL.createObjectURL(new Blob([tags.coverData], { type: tags.cover }));
            coverUrls.set(record.path, url);
            return url;
          }
        } catch (error) {
          reportProblem(`Reading the cover of ${record.name}`, error);
        }
      }
      return record.tags.folderCover ? source.urlFor(record.tags.folderCover) : null;
    };

    /**
     * Bir videonun yanındaki altyazı dosyaları: "Film.srt", "Film.tr.srt", "Film.en.ass"…
     * Ad, video adından sonra bir noktayla devam etmelidir; böylece "Show - 1.mkv",
     * "Show - 10.srt" dosyasını kendisininki sanmaz. En sade ad (en kısa) önce gelir.
     * @param {object} videoRecord video dosyası kaydı
     * @returns {object[]} altyazı dosyası kayıtları
     */
    function findSidecars(videoRecord) {
      const namePrefix = `${videoRecord.name.replace(/\.[^.]+$/, '').toLowerCase()}.`;
      return [...recordCache.values()]
        .filter(
          (record) =>
            record.kind === 'subs' &&
            record.dir === videoRecord.dir &&
            record.name.toLowerCase().startsWith(namePrefix),
        )
        .sort(
          (first, second) =>
            first.name.length - second.name.length || first.name.localeCompare(second.name),
        );
    }

    /**
     * Bir videonun altyazı parçalarını, ses parçalarını, bölümlerini ve yanındaki altyazı
     * dosyalarını bulur. Parçalar yalnızca MKV / WebM dosyalarından okunur (Matroska).
     * @param {object} record video dosyası kaydı
     * @returns {Promise<{ subs: object[], audio: object[], chapters: object[],
     *   sidecars: Array<{ name: string }>, pictureSubtitleCount: number }>} parça bilgisi
     */
    source.loadTracks = async (record) => {
      const tracks = {
        subs: [],
        audio: [],
        chapters: [],
        sidecars: findSidecars(record).map((sidecar) => ({ name: sidecar.name })),
        pictureSubtitleCount: 0,
      };
      if (!/\.(mkv|webm)$/i.test(record.name)) return tracks;
      try {
        const matroskaInfo = await Parsers.mkvInfo(readerFor(record.file));
        if (matroskaInfo) Object.assign(tracks, describeMatroskaTracks(matroskaInfo));
      } catch (error) {
        reportProblem(`Reading the tracks of ${record.name}`, error);
      }
      return tracks;
    };

    /**
     * Seçilen altyazıyı WebVTT'ye çevirip bir blob: adresi olarak verir.
     * @param {object} record video dosyası kaydı
     * @param {number|string} choice altyazı parçası numarası ya da videonun yanındaki bir
     *   altyazı dosyası için 'file:<ad>'
     * @param {Function} [onProgress] ayıklama ilerlemesi bildirimi
     * @returns {Promise<string|null>} WebVTT altyazının blob: adresi; bulunamazsa null
     */
    source.subtitleUrl = async (record, choice, onProgress) => {
      let webVtt = null;
      // Metin seçim: yandaki dosya; baytlarını oku, kodlamasını çöz, WebVTT'ye çevir
      if (typeof choice === 'string') {
        const sidecar = findSidecars(record).find(
          (candidate) => `file:${candidate.name}` === choice,
        );
        if (!sidecar) return null;
        const bytes = new Uint8Array(await sidecar.file.arrayBuffer());
        webVtt = Parsers.srtToVtt(Parsers.decodeSubtitleBytes(bytes));
      } else {
        // Büyük bir dosyadan parça ayıklamak zaman alır; sonuç IndexedDB'de ('subs') saklanır
        const cacheKey = `${record.path}|${choice}|${record.size}|${record.mtime}`;
        webVtt = await database.get('subs', cacheKey);
        if (!webVtt) {
          webVtt = await Parsers.mkvExtractSubs(readerFor(record.file), choice, onProgress);
          if (webVtt) await database.put('subs', cacheKey, webVtt);
        }
      }
      return webVtt ? URL.createObjectURL(new Blob([webVtt], { type: 'text/vtt' })) : null;
    };

    // ------------------------------------------------ My Computer

    /**
     * My Computer ekranının yerleri: açılan her klasör bir kutucuk (tarayıcının unuttukları
     * "yeniden seçilmeli" notuyla) ve sonda "Open a folder…" kutucuğu.
     * @returns {Promise<{items: object[], status: string}>} kutucuklar ve durum satırı
     */
    source.listComputer = async () => {
      const items = [...folders.values()].map((folder) => ({
        label: folder.name,
        kind: 'drive',
        path: folder.id,
        missing: !folder.handle,
        title: [
          folder.name,
          t(folder.handle ? 'Folder you opened' : 'Needs to be picked again this session'),
        ],
      }));
      const memoryNote = t(
        source.canRememberFolders
          ? 'The browser remembers it.'
          : 'This browser forgets it when the tab closes, so you pick again next time.',
      );
      items.push({
        label: t('Open a folder…'),
        kind: 'up',
        action: 'pick',
        title: [t('Open a folder'), t('Pick any folder on this PC. {note}', { note: memoryNote })],
      });
      const count = folders.size;
      const countNote =
        count > 0
          ? t(
              count === 1
                ? '{count} folder opened in this browser'
                : '{count} folders opened in this browser',
              { count },
            )
          : t('Nothing opened yet');
      return {
        items,
        status: t('{note} · you can also drop a folder onto this page', { note: countNote }),
      };
    };

    /** Kiyora'nın klasörlerini yalnızca sunucu okuyabilir; yerel kaynakta her zaman null. */
    source.loadKiyoraFolders = async () => null;

    return source;
  }

  // ---------------------------------------------------------------- sunucu kaynağı (server)

  /**
   * Sunucu kaynağını oluşturur: her şeyi server.js'e HTTP ile soran kaynak. Durum
   * (whistler.state) bu kipte tarayıcıda değil, sunucunun diskinde bir JSON dosyasında tutulur.
   * @returns {object} kaynak nesnesi (yerel kaynakla aynı fonksiyonlara sahip)
   */
  function createServerSource() {
    const source = { local: false, state: createEmptyState(), needsReconnect: false, thumbCache };
    // Dosya adresi: yol sorgu parametresi olarak, encodeURIComponent ile kodlanarak verilir
    // (boşluk, Türkçe karakter, & gibi işaretler adresi bozmasın)
    const mediaUrl = (path) => `/media?path=${encodeURIComponent(path)}`;
    // API adresi: /api/<yol>?<parametreler>; URLSearchParams parametreleri kodlar
    const apiUrl = (route, parameters) =>
      `/api/${route}${parameters ? `?${new URLSearchParams(parameters)}` : ''}`;

    /**
     * GET /api/<route> isteği gönderir ve JSON yanıtı döndürür.
     * @param {string} route API yolu (ör. 'ls', 'scan')
     * @param {object} [parameters] sorgu parametreleri
     * @returns {Promise<*>} çözülmüş JSON
     * @throws {Error} yanıt bir hataysa, sunucunun iletisiyle
     */
    async function getJson(route, parameters) {
      const response = await fetch(apiUrl(route, parameters));
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || response.statusText);
      }
      return response.json();
    }

    /**
     * POST /api/<route> isteğini JSON gövdeyle gönderir.
     * @param {string} route API yolu
     * @param {object} body gövde (JSON.stringify ile metne çevrilir)
     * @returns {Promise<*>} çözülmüş JSON yanıt
     */
    async function postJson(route, body) {
      const response = await fetch(apiUrl(route), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(response.statusText);
      return response.json();
    }

    // Durum sunucudan okunur; değişiklikler (yama) sunucuya gönderilir, o da kendi
    // dosyasına uygular. Bellekteki kopya aynı yamayla güncellenir (ekran hemen değişsin)
    source.loadState = async () => {
      source.state = Object.assign(createEmptyState(), await getJson('state'));
      return source.state;
    };
    source.saveState = async (patch) => {
      applyStatePatch(source.state, patch);
      await postJson('state', patch);
      return source.state;
    };

    // Sunucu diski doğrudan okur; seçilecek ya da yeniden bağlanacak bir şey yoktur.
    // Bu fonksiyonlar yalnızca iki kaynağın aynı arayüze sahip olması için vardır
    source.canRememberFolders = true;
    source.isSupported = () => true;
    source.reconnect = async () => true;
    source.pickFolder = async () => null;
    source.findMediaFolders = async () => ({ video: [], audio: [], image: [] });
    source.missingFolders = () => [];
    source.reconnectMissing = async () => false;
    source.rootLabel = (path) => path;
    source.displayPath = (path) => path;

    // Klasör listeleme ve tarama sunucuda yapılır
    source.listFolder = (path) => getJson('ls', { path });
    source.scanFolder = async (rootPath, kinds) => {
      const result = await getJson('scan', { path: rootPath, kinds: kinds.join(',') });
      for (const file of result.files) file.root = rootPath;
      return result.files;
    };
    source.urlFor = (fileOrPath) =>
      mediaUrl(typeof fileOrPath === 'string' ? fileOrPath : fileOrPath.path);

    /**
     * Etiketi olmayan dosyaların etiketlerini sunucudan, 300'lük gruplar hâlinde ister
     * (binlerce dosya için binlerce istek yerine birkaç istek).
     * @param {object[]} files dosya kayıtları
     * @param {(done: number, total: number) => void} [onProgress] ilerleme bildirimi
     * @returns {Promise<object[]>} aynı dosyalar, etiketleriyle
     */
    source.loadTags = async (files, onProgress) => {
      const BATCH_SIZE = 300;
      const untagged = files.filter((file) => !file.tags);
      for (let start = 0; start < untagged.length; start += BATCH_SIZE) {
        const batch = untagged.slice(start, start + BATCH_SIZE);
        try {
          const tagsByPath = await postJson('tags', { paths: batch.map((file) => file.path) });
          for (const file of batch) file.tags = tagsByPath[file.path] || {};
        } catch (error) {
          reportProblem('Reading tags from the server', error);
          for (const file of batch) file.tags = {};
        }
        if (onProgress) onProgress(Math.min(untagged.length, start + BATCH_SIZE), untagged.length);
      }
      return files;
    };

    // Kapak, parça bilgisi ve altyazılar sunucunun ilgili API yollarından gelir
    source.coverUrl = async (record) => {
      const hasCover = record && record.tags && (record.tags.cover || record.tags.folderCover);
      return hasCover ? apiUrl('cover', { path: record.path }) : null;
    };
    source.loadTracks = async (record) => {
      const response = await fetch(apiUrl('tracks', { path: record.path }));
      if (response.ok) return response.json();
      return { subs: [], audio: [], chapters: [], sidecars: [], pictureSubtitleCount: 0 };
    };
    source.subtitleUrl = async (record, choice) => {
      // 'file:<ad>' videonun yanındaki bir altyazı dosyasıdır; sayı ise içindeki bir parça
      const parameters =
        typeof choice === 'string'
          ? { path: record.path, file: choice.slice('file:'.length) }
          : { path: record.path, track: choice };
      const url = apiUrl('subs', parameters);
      const response = await fetch(url);
      return response.ok ? url : null;
    };

    /**
     * Sunucu kipinde My Computer: sürücüler (doluluk yüzdesi rozetiyle), kullanıcının özel
     * klasörleri (Videolar, Müzik, Resimler ...) ve varsa OneDrive.
     * Promise.all iki isteği aynı anda gönderir ve ikisini birlikte bekler.
     * @returns {Promise<{items: object[], status: string}>} kutucuklar ve durum satırı
     */
    source.listComputer = async () => {
      const [drives, home] = await Promise.all([getJson('drives'), getJson('home')]);
      const items = drives.map((drive) => {
        const label = t('Local Disk ({drive})', { drive: drive.name });
        const usedPercent = drive.total ? Math.round((1 - drive.free / drive.total) * 100) : null;
        const spaceNote = drive.total
          ? t('{free} free of {total}', {
              free: formatBytes(drive.free),
              total: formatBytes(drive.total),
            })
          : '';
        return {
          label,
          kind: 'drive',
          path: drive.path,
          title: [label, spaceNote],
          badge: usedPercent === null ? null : `${usedPercent}%`,
        };
      });
      for (const folder of home.special) {
        items.push({
          label: folder.name,
          kind: 'dir',
          path: folder.path,
          title: [folder.name, folder.path],
        });
      }
      if (home.onedrive) {
        items.push({
          label: 'OneDrive',
          kind: 'dir',
          path: home.onedrive,
          title: ['OneDrive', home.onedrive],
        });
      }
      return { items, status: t('{user} on {host}', { user: home.user, host: home.host }) };
    };

    /**
     * Kiyora masaüstü uygulamasının kütüphane klasörleri.
     * @returns {Promise<object|null>} klasörler; uygulama kurulu değilse null
     */
    source.loadKiyoraFolders = async () => {
      try {
        return await getJson('kiyora');
      } catch {
        return null;
      }
    };

    return source;
  }

  // ---------------------------------------------------------------- kaynağı seçmek

  /**
   * Sayfanın kendi adresini yeniden ister (HEAD: gövdesiz, yalnızca başlıklar) ve
   * server.js'in eklediği "X-Whistler-Server: 1" başlığını arar. GitHub Pages gibi düz bir
   * web sunucusu bu başlık olmadan 200 yanıtı verir; böylece denetim konsolda hiçbir zaman
   * başarısız bir istek (kırmızı 404) bırakmaz. Diskten açılan sayfa hiç denetlenmez.
   * @returns {Promise<boolean>} sayfayı server.js sunuyorsa true
   */
  async function isServerAvailable() {
    // file:// adresinin arkasında sunucu yoktur
    if (!location.protocol.startsWith('http')) return false;
    // AbortController: istek 1,5 saniyede yanıt vermezse iptal edilir (sayfa beklemesin)
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), SERVER_PROBE_TIMEOUT_MS);
    try {
      const response = await fetch(location.href, {
        method: 'HEAD',
        cache: 'no-store',
        signal: abortController.signal,
      });
      return response.ok && response.headers.get('x-whistler-server') === '1';
    } catch {
      return false; // ağ hatası ya da zaman aşımı: sunucu yok
    } finally {
      // Her durumda zamanlayıcıyı temizle
      clearTimeout(timeout);
    }
  }

  /**
   * Kaynağı seçer: sayfa server.js'ten geliyorsa sunucu kaynağı (kullanıcı Ayarlar'da
   * tarayıcı klasörlerini seçmediyse); aksi hâlde yerel kaynak. Kullanıcının seçimi
   * localStorage'daki 'whistler.mode' anahtarından okunur.
   * @returns {Promise<object>} seçilen kaynak
   */
  async function detect() {
    const prefersLocal = localStorage.getItem(MODE_KEY) === 'local';
    if (!prefersLocal && (await isServerAvailable())) return createServerSource();
    return createLocalSource();
  }

  // Dışarıya açılan arayüz
  return { detect, isServerAvailable };
})();
