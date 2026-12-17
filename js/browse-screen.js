'use strict';
/* browse-screen.js — ortak gezinme ekranı. My Videos, My Music, My Pictures, My Computer
   ve Settings ekranlarının hepsi bundan yapılır: bir sütunda komutlar ("modes"), diğer
   sütunda kutucuklar (tiles) ya da satırlar (rows); ok tuşlarının ikisi arasında taşıdığı
   tek bir vurgu (highlight).

   Bir ekran, "spec" (tanım) adlı düz bir nesneyle anlatılır. Ekranı oluşturan dosya
   yalnızca bu nesneyi doldurur; DOM'u kurmak, klavyeyle gezinmek, sayfalamak ve aramak
   buradaki ortak koddur. Spec alanları:
     watermark      içeriğin arkasındaki büyük soluk sözcük
     sectionLabel   komutların üstündeki küçük başlık
     title          [ana, alt] başlık; vurgu bir komuttayken gösterilir
     view           'tiles' (kutucuk) ya da 'rows' (satır)
     numbered       yalnızca satırlarda: sıralı liste için true (bölümler, parçalar)
     modes          [{ label, isOn, run }]            isOn: undefined = nokta yok
     items          [{ label, sub, value, meta, kind, number, mark, isPlaying,
                       thumb, mosaic, badge, progress, title, run }]
                    mark ('full', 'half' ya da null) ve isPlaying fonksiyon olabilir: o zaman
                    satır her çizildiğinde yeniden okunurlar, hiçbir zaman eskimezler
     loading        öğeler aranırken gösterilen metin
     empty          { title, hint } ya da metin; hiç öğe yokken gösterilir
     status         alttaki tek satırlık durum bilgisi
     extra          eklenecek bir öğeyi döndüren fonksiyon (About sayfası)
     searchable     true ise bir "Search…" komutu eklenir
     heroUrl        Netflix temasında başlığın arkasındaki resim                          */

/**
 * Bir gezinme ekranı oluşturur.
 * @param {object} initialSpec ekranın tanımı (yukarıdaki listeye bakınız)
 * @returns {object} ekran nesnesi: render, handleKey, updateSpec, repaintItems, paint ...
 */
function createBrowseScreen(initialSpec) {
  // Ekranın bütün durumu. spec yayma (...) ile kopyalanır: çağıranın nesnesi değişmez
  const screen = {
    spec: { ...initialSpec },
    focusColumn: 'items', // vurgunun olduğu taraf: 'items' (öğeler) ya da 'modes' (komutlar)
    itemIndex: 0, // vurgulu öğenin sırası
    modeIndex: 0, // vurgulu komutun sırası
    searchQuery: '', // etkin arama metni (küçük harf); arama yoksa boş
    element: null, // ekranın kök DOM öğesi (render kurar)
    itemHost: null, // öğelerin konduğu kapsayıcı (<section>, <ul> ya da <ol>)
    renderedPage: -1, // şu an çizili olan sayfa; -1 = henüz çizilmedi
    modesFocusedBecauseEmpty: false, // vurgu, öğe olmadığı için mi komutlara geçti?
  };

  // ---------------------------------------------------------------- ekranda ne var

  const isTileView = () => screen.spec.view === 'tiles';
  // Bir sayfadaki öğe sayısı o anki düzene (layout) göre değişir (bkz. navigation.js)
  const pageSize = () =>
    isTileView() ? currentLayout().tilesPerPage : currentLayout().rowsPerPage;
  // Vurgulu öğenin bulunduğu sayfa (0'dan başlar)
  const currentPage = () => Math.floor(screen.itemIndex / pageSize());

  /**
   * Bir öğenin yazılarından herhangi biri arama metnini içeriyor mu?
   * @param {object} item öğe
   * @param {string} query küçük harfli arama metni
   * @returns {boolean} içeriyorsa true
   */
  function itemMatchesQuery(item, query) {
    // Ad, alt yazı ve başlığın iki satırı aranır; metin olmayanlar atlanır
    const texts = [item.label, item.sub, ...(item.title || [])];
    return texts.some((text) => typeof text === 'string' && text.toLowerCase().includes(query));
  }

  // Son süzme sonucu: öğeler ve arama değişmediyse aynı süzme baştan yapılmaz
  // (paint her tuşta çağrılır, binlerce şarkıyı her seferinde süzmek yavaş olurdu)
  let filterCache = { items: null, query: '', matches: [] };

  /**
   * Gösterilecek öğeler: arama yoksa hepsi, varsa aramaya uyanlar.
   * @returns {object[]} öğeler
   */
  function visibleItems() {
    const items = screen.spec.items || [];
    if (!screen.searchQuery) return items;
    // Öğe dizisi (nesne olarak) ya da arama metni değiştiyse yeniden süz
    if (filterCache.items !== items || filterCache.query !== screen.searchQuery) {
      filterCache = {
        items,
        query: screen.searchQuery,
        matches: items.filter((item) => itemMatchesQuery(item, screen.searchQuery)),
      };
    }
    return filterCache.matches;
  }

  /**
   * Gösterilecek komutlar: ekranın kendi komutları, artı uygun yerde arama komutu.
   * Arama etkinse en üstte "Clear search"; değilse ve ekran aranabilirse en altta "Search…".
   * @returns {object[]} komutlar
   */
  function visibleModes() {
    const modes = [...(screen.spec.modes || [])];
    if (screen.searchQuery) {
      modes.unshift({ label: t('Clear search'), run: clearSearch });
    } else if (screen.spec.searchable && (screen.spec.items || []).length > 0) {
      modes.push({ label: t('Search…'), run: openSearch });
    }
    return modes;
  }

  /**
   * Yan yana kaç kutucuk durduğunu verir. Sayı CSS'in kurduğu ızgaradan ölçülür: CSS Grid
   * ekran genişliğine göre sütun sayısını kendisi seçer (ör. telefonda 2, masaüstünde 4),
   * JavaScript de yukarı / aşağı oklarının kaç öğe atlayacağını buradan öğrenir.
   * @returns {number} sütun sayısı; satır görünümünde 1
   */
  function columnCount() {
    if (!isTileView()) return 1;
    if (screen.itemHost && screen.itemHost.isConnected) {
      // Hesaplanmış değer "180px 180px 180px" gibidir; boşluktan bölünüp sayılır
      const tracks = getComputedStyle(screen.itemHost).gridTemplateColumns;
      const measuredColumns = tracks === 'none' ? 0 : tracks.split(' ').filter(Boolean).length;
      if (measuredColumns > 0) return measuredColumns;
    }
    // Ölçülemiyorsa (ekran henüz sayfada değil) düzenin varsayılan sütun sayısı
    return currentLayout().columns;
  }

  // ---------------------------------------------------------------- search (arama)

  /**
   * Arama formunu açar (forms.js). Bir metin girilirse öğeler süzülür, vurgu ilk sonuca
   * gider ve kaç sonuç bulunduğu bildirimle söylenir. İptal edilirse hiçbir şey değişmez.
   */
  async function openSearch() {
    const result = await formPanel.openSearch(screen.searchQuery);
    if (!result) return;
    // Arama harf duyarsızdır: metin küçük harfe çevrilip saklanır
    screen.searchQuery = result.query.toLowerCase();
    screen.itemIndex = 0;
    screen.focusColumn = 'items';
    screen.render();
    const matchCount = visibleItems().length;
    showToast(
      matchCount > 0
        ? t('{count} found for "{query}"', { count: matchCount, query: result.query })
        : t('Nothing matches "{query}"', { query: result.query }),
    );
  }

  /** Aramayı kaldırır ve bütün öğeleri yeniden gösterir. */
  function clearSearch() {
    screen.searchQuery = '';
    screen.itemIndex = 0;
    screen.modeIndex = 0;
    screen.render();
  }

  // ---------------------------------------------------------------- parçaları kurmak

  /**
   * Vurguyu bir öğeye taşır (fare üzerine gelince ya da tıklayınca).
   * @param {number} index öğenin sırası
   */
  function focusItem(index) {
    screen.focusColumn = 'items';
    screen.itemIndex = index;
    paint();
  }

  /**
   * Vurguyu bir komuta taşır (fare üzerine gelince ya da tıklayınca).
   * @param {number} index komutun sırası
   */
  function focusMode(index) {
    screen.focusColumn = 'modes';
    screen.modeIndex = index;
    paint();
  }

  /**
   * Komut listesini çizer: her komut için index.html'deki "mode-template" şablonu
   * kopyalanır, yazısı ve (varsa) açık / kapalı noktası doldurulur. data-index niteliği,
   * olay yetkilendirmede tıklanan komutun sırasını bulmak için kullanılır.
   */
  function renderModes() {
    const modeList = selectElement('.mode-list', screen.element);
    modeList.replaceChildren();
    visibleModes().forEach((mode, index) => {
      const modeItem = cloneTemplate('mode-template');
      selectElement('.mode-label', modeItem).textContent = mode.label;
      if (mode.isOn !== undefined) {
        const dot = selectElement('.mode-dot', modeItem);
        dot.hidden = false;
        dot.classList.toggle('is-on', Boolean(mode.isOn));
      }
      modeItem.dataset.index = String(index);
      modeList.appendChild(modeItem);
    });
  }

  /**
   * Bir kutucuk resminin alternatif metni (alt niteliği): ekran okuyucular bunu okur,
   * resim yüklenemezse de yerine bu yazı görünür.
   * @param {object} item öğe
   * @returns {string} alternatif metin
   */
  function describeThumbnail(item) {
    switch (item.kind) {
      case 'video':
        return t('Frame from {name}', { name: item.label });
      case 'album':
        return t('Cover of {name}', { name: item.label });
      default:
        return item.label;
    }
  }

  /**
   * En çok dört resmi 2x2'lik bir ızgarada gösteren mozaik kurar (resim klasörlerinin
   * kutucukları için).
   * @param {object} item öğe; item.mosaic resim adreslerinin dizisidir
   * @param {HTMLImageElement} imageTemplate kopyalanacak <img> öğesi (şablondaki)
   * @returns {HTMLDivElement} mozaik öğesi
   */
  function createMosaic(item, imageTemplate) {
    const mosaic = createElement('div', 'tile-mosaic');
    const pictureUrls = item.mosaic.slice(0, 4);
    pictureUrls.forEach((url, index) => {
      // cloneNode(false): yalnızca öğenin kendisi kopyalanır (çocukları değil)
      const image = imageTemplate.cloneNode(false);
      image.alt = t('{name}, picture {number}', { name: item.label, number: index + 1 });
      image.hidden = false;
      // Yüklenemeyen resim mozaikten çıkarılır, boş bir kare kalmaz
      image.addEventListener('error', () => image.remove());
      image.src = url;
      mosaic.appendChild(image);
    });
    // Tek resim varsa ızgara 1x1 olur ve resim bütün kutucuğu kaplar
    if (pictureUrls.length === 1) {
      mosaic.style.gridTemplateColumns = '1fr';
      mosaic.style.gridTemplateRows = '1fr';
    }
    return mosaic;
  }

  /**
   * Bir öğe için kutucuk öğesi kurar ("tile-template" şablonundan). Resim dört yoldan
   * gelebilir: mozaik, hazır bir adres (metin), arka planda üretilen bir resim (fonksiyon)
   * ya da hiçbiri (o zaman türüne uygun bir simge gösterilir).
   * @param {object} item öğe
   * @returns {DocumentFragment} kutucuk
   */
  function createTile(item) {
    const tile = cloneTemplate('tile-template');
    const thumb = selectElement('.tile-thumb', tile);
    const image = selectElement('.tile-image', tile);
    const glyph = selectElement('.tile-glyph', tile);
    // Başlangıçta simge görünür; resim gelince simge gizlenir
    setIcon(glyph, iconNameForKind(item.kind));

    // Resmi gösterir ve adresi öğeye kaydeder (heroUrl: Netflix temasındaki büyük resim,
    // ayrıca sayfa değişip kutucuk yeniden kurulunca resmin yeniden üretilmemesi için)
    const showImage = (url) => {
      image.alt = describeThumbnail(item);
      image.src = url;
      image.hidden = false;
      glyph.hidden = true;
      item.heroUrl = url;
    };
    // Yüklenemeyen resmin yerine simge geri gelir
    image.addEventListener('error', () => {
      image.hidden = true;
      glyph.hidden = false;
    });

    if (Array.isArray(item.mosaic) && item.mosaic.length > 0) {
      thumb.insertBefore(createMosaic(item, image), image);
      glyph.hidden = true;
      item.heroUrl = item.mosaic[0];
    } else if (typeof item.thumb === 'string') {
      showImage(item.thumb);
    } else if (typeof item.thumb === 'function') {
      if (item.heroUrl) {
        showImage(item.heroUrl);
      } else {
        // Resim arka planda üretilir (bir video karesi ya da gömülü bir kapak).
        // Promise.resolve: fonksiyon Promise de döndürse düz değer de döndürse aynı işlenir
        Promise.resolve(item.thumb())
          .then((url) => {
            if (!url) return;
            item.heroUrl = url;
            // Bu arada sayfa değiştiyse kutucuk artık DOM'da değildir: çizmeye gerek yok
            if (!tile.isConnected) return;
            showImage(url);
            // Vurgulu öğenin resmi geldiyse arka plandaki büyük resmi de güncelle
            if (screen.focusColumn === 'items' && visibleItems()[screen.itemIndex] === item)
              paintHero();
          })
          .catch((error) => reportProblem(`Loading the picture of ${item.label}`, error));
      }
    }

    // Rozet (ör. bölüm sayısı) ve ilerleme çubuğu yalnızca değer varsa görünür
    setOptionalText(selectElement('.tile-badge', tile), item.badge);
    if (item.progress) {
      selectElement('.tile-progress', tile).hidden = false;
      selectElement('.tile-progress-fill', tile).style.width = `${item.progress * 100}%`;
    }
    selectElement('.tile-caption', tile).textContent = item.label;
    return tile;
  }

  /**
   * Doğrudan ya da onu döndüren bir fonksiyon olarak verilmiş bir değeri okur.
   * @param {*} valueOrFunction değer ya da fonksiyon
   * @returns {*} değer
   */
  const currentValue = (valueOrFunction) =>
    typeof valueOrFunction === 'function' ? valueOrFunction() : valueOrFunction;

  /**
   * Bir öğe için satır öğesi kurar ("row-template" şablonundan): izlendi işareti, numara
   * ya da simge, ad, alt yazı, değer ve sağdaki bilgi. Çalan parça "is-playing" sınıfı alır.
   * @param {object} item öğe
   * @returns {DocumentFragment} satır
   */
  function createRow(item) {
    const row = cloneTemplate('row-template');
    // İzlendi işareti: 'full' dolu nokta, 'half' yarım nokta (is-partial sınıfı)
    const mark = currentValue(item.mark);
    if (mark) {
      const markDot = selectElement('.row-mark-dot', row);
      markDot.hidden = false;
      markDot.classList.toggle('is-partial', mark === 'half');
    }
    // Numarası olan satırda simge yerine numara yazılır
    const icon = selectElement('.row-icon', row);
    if (item.number !== null && item.number !== undefined) {
      icon.appendChild(createElement('span', 'row-number', item.number));
    } else {
      setIcon(icon, iconNameForKind(item.kind));
    }
    selectElement('.row-text', row).textContent = item.label;
    setOptionalText(selectElement('.row-sub', row), item.sub);
    setOptionalText(selectElement('.row-value', row), item.value);
    setOptionalText(selectElement('.row-meta', row), item.meta);
    row.classList.toggle('is-playing', Boolean(currentValue(item.isPlaying)));
    return row;
  }

  /**
   * Yalnızca o anki sayfanın öğelerini çizer ve sayfa oklarını günceller. Binlerce öğe
   * olsa bile DOM'da yalnızca bir sayfalık öğe bulunur; bu, ekranı hızlı tutar.
   */
  function renderItems() {
    const items = visibleItems();
    const itemsPerPage = pageSize();
    const page = currentPage();
    const firstIndex = page * itemsPerPage;
    const host = screen.itemHost;
    screen.renderedPage = page;

    // Eski öğeleri sil. Sıralı listede (<ol>) start niteliği numaralamanın sayfanın ilk
    // öğesinden başlamasını sağlar (2. sayfa 1'den değil, ör. 13'ten başlar)
    host.replaceChildren();
    if (host instanceof HTMLOListElement) host.start = firstIndex + 1;
    // slice: bu sayfaya düşen öğeler; data-index her öğenin listedeki gerçek sırasıdır
    items.slice(firstIndex, firstIndex + itemsPerPage).forEach((item, offset) => {
      const index = firstIndex + offset;
      const itemElement = isTileView() ? createTile(item) : createRow(item);
      itemElement.dataset.index = String(index);
      host.appendChild(itemElement);
    });

    // Sayfa okları: ilk sayfada "yukarı", son sayfada "aşağı" devre dışı
    const pageCount = Math.max(1, Math.ceil(items.length / itemsPerPage));
    selectElement('.paging', screen.element).hidden = items.length === 0;
    selectElement('.paging-up', screen.element).disabled = page === 0;
    selectElement('.paging-down', screen.element).disabled = page >= pageCount - 1;
  }

  /**
   * Duruma uyan "burada bir şey yok" metnini gösterir: arama etkinse "eşleşme yok",
   * değilse ekranın kendi metni. Metin düz yazı olarak da verilebilir; o zaman yalnızca
   * başlık olarak kullanılır.
   */
  function renderEmptyNote() {
    let note = screen.spec.empty;
    if (screen.searchQuery) {
      note = {
        title: t('Nothing matches "{query}".', { query: screen.searchQuery }),
        hint: t('Choose Clear search to see everything again.'),
      };
    }
    if (!note) return;
    if (typeof note === 'string') note = { title: note, hint: '' };
    selectElement('.empty-note', screen.element).hidden = false;
    selectElement('.empty-title', screen.element).textContent = note.title;
    setOptionalText(selectElement('.empty-hint', screen.element), note.hint);
  }

  /**
   * Vurgulu kutucuğun resmini, Netflix temasının başlığın arkasına koyduğu bir CSS
   * değişkeni (--hero) olarak ayarlar. Diğer temalar bu değişkeni kullanmaz.
   */
  function paintHero() {
    if (!screen.element) return;
    const focusedItem = screen.focusColumn === 'items' ? visibleItems()[screen.itemIndex] : null;
    const heroUrl = (focusedItem && focusedItem.heroUrl) || screen.spec.heroUrl;
    screen.element.style.setProperty('--hero', heroUrl ? `url("${heroUrl}")` : 'none');
  }

  /**
   * Vurguyu, başlık bloğunu ve "3 of 12" sayacını günceller. Ucuz bir işlemdir: öğeleri
   * yalnızca vurgu başka bir sayfaya geçtiyse yeniden çizer; aksi hâlde sadece sınıfları
   * (is-focused) değiştirir. Her tuş basışında çağrılır.
   * @param {object} [options] seçenekler
   * @param {boolean} [options.reveal] vurgulu parçayı görünür alana kaydır (klavye hareketi)
   */
  function paint({ reveal = false } = {}) {
    if (!screen.element) return;
    if (currentPage() !== screen.renderedPage) renderItems();
    const items = visibleItems();
    const firstIndex = currentPage() * pageSize();
    // Sabit tuval (canvas) düzenlerinde sayfa kaymaz; akışkan (mobil) düzende kaydırılır
    const scrollsFreely = reveal && !currentLayout().fixedCanvas;

    [...screen.itemHost.children].forEach((itemElement, offset) => {
      const isFocused = screen.focusColumn === 'items' && firstIndex + offset === screen.itemIndex;
      itemElement.classList.toggle('is-focused', isFocused);
      if (isFocused && scrollsFreely) itemElement.scrollIntoView({ block: 'nearest' });
    });

    const modeList = selectElement('.mode-list', screen.element);
    [...modeList.children].forEach((modeItem, index) => {
      const isFocused = screen.focusColumn === 'modes' && index === screen.modeIndex;
      modeItem.classList.toggle('is-focused', isFocused);
      if (isFocused && scrollsFreely)
        modeItem.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    // Vurgu öğelerdeyken komut sütunu bir ton koyulaşır (hangi tarafta olunduğu belli olsun)
    modeList.classList.toggle('is-dormant', screen.focusColumn !== 'modes');

    // Başlık: vurgulu öğenin başlığı; vurgu komutlardaysa ekranın başlığı; arama varsa
    // "Results for ..." ve sonuç sayısı
    const focusedItem = screen.focusColumn === 'items' ? items[screen.itemIndex] : null;
    let titleLines = screen.spec.title || ['', ''];
    if (focusedItem) titleLines = focusedItem.title || [focusedItem.label, focusedItem.sub || ''];
    else if (screen.searchQuery)
      titleLines = [
        t('Results for "{query}"', { query: screen.searchQuery }),
        t('{count} found', { count: items.length }),
      ];
    // Büyük harfle gösterilir: İngilizce bir ad Türkçe arayüzde de 'I' ile yazılsın (i18n.js)
    setCasedText(selectElement('.title-main', screen.element), titleLines[0] || '');
    selectElement('.title-sub', screen.element).textContent = titleLines[1] || '';

    const position =
      items.length > 0
        ? t('{number} of {total}', { number: screen.itemIndex + 1, total: items.length })
        : '';
    selectElement('.paging-count', screen.element).textContent = position;
    paintHero();
  }

  // ---------------------------------------------------------------- ekranın fonksiyonları

  /**
   * Bütün ekranı index.html'deki "browse-screen-template" şablonundan kurar ve sahneye
   * yerleştirir (mountScreen). Spec her değiştiğinde (updateSpec) yeniden çağrılır.
   */
  screen.render = () => {
    const spec = screen.spec;
    const element = cloneTemplate('browse-screen-template');
    screen.element = element;
    // Filigran her zaman koddaki sabit bir sözcüktür (ör. 'music'), kullanıcı verisi değil;
    // bu yüzden burada çevrilebilir
    selectElement('.watermark', element).textContent = t(spec.watermark || '');
    setCasedText(selectElement('.section-label', element), spec.sectionLabel || '');
    renderModes();

    // Kutucuklar <section>'a, satırlar <ul>'a, numaralı satırlar <ol>'a konur (anlamsal
    // HTML: sıralı liste gerçekten <ol> olarak işaretlenir)
    let hostSelector = 'ul.row-list';
    if (isTileView()) hostSelector = '.tile-grid';
    else if (spec.numbered) hostSelector = 'ol.row-list';
    screen.itemHost = selectElement(hostSelector, element);
    screen.itemHost.hidden = false;

    // Olay yetkilendirme: her kutucuğa ya da satıra değil, listeye bir dinleyici. renderItems()
    // her sayfa değişiminde öğeleri yeniler; listedeki dinleyiciler yeni öğeler için de
    // çalışmaya devam eder (olaylar çocuk öğelerden listeye kabarcıklanır)
    delegateItemEvents(screen.itemHost, {
      onHover: (index) => {
        if (screen.focusColumn !== 'items' || screen.itemIndex !== index) focusItem(index);
      },
      onClick: (index) => {
        focusItem(index);
        screen.activate();
      },
    });
    delegateItemEvents(selectElement('.mode-list', element), {
      onHover: (index) => {
        if (screen.focusColumn !== 'modes' || screen.modeIndex !== index) focusMode(index);
      },
      onClick: (index) => {
        focusMode(index);
        screen.activate();
      },
    });

    // Öğe sayısı değişmiş olabilir (ör. arama): vurgu sıraları geçerli aralığa çekilir
    const items = visibleItems();
    const modeCount = visibleModes().length;
    screen.itemIndex = clamp(screen.itemIndex, 0, Math.max(0, items.length - 1));
    screen.modeIndex = clamp(screen.modeIndex, 0, Math.max(0, modeCount - 1));
    // Yükleniyorsa yükleme metni, yüklendi ama öğe yoksa "boş" metni gösterilir
    if (spec.loading) setOptionalText(selectElement('.loading-note', element), spec.loading);
    else if (items.length === 0) renderEmptyNote();
    if (spec.extra) element.insertBefore(spec.extra(), selectElement('.screen-footer', element));

    let statusText = spec.status || '';
    if (screen.searchQuery) {
      statusText = t('Search: "{query}" · {count} of {total}', {
        query: screen.searchQuery,
        count: items.length,
        total: (spec.items || []).length,
      });
    }
    selectElement('.status-line', element).textContent = statusText;

    // Sağda seçilecek bir şey yoksa vurgu komutlarda başlar; öğeler sonradan gelirse
    // (yükleme bitince) ve vurgu bu yüzden komutlardaysa öğelere geri döner
    if (items.length === 0 && modeCount > 0) {
      screen.focusColumn = 'modes';
      screen.modesFocusedBecauseEmpty = true;
    } else if (items.length > 0 && screen.modesFocusedBecauseEmpty) {
      screen.focusColumn = 'items';
      screen.modesFocusedBecauseEmpty = false;
    }

    // Sayfa oklarına fare / dokunma ile tıklama
    selectElement('.paging-up', element).addEventListener('click', () => movePage('pgup'));
    selectElement('.paging-down', element).addEventListener('click', () => movePage('pgdn'));

    // Sahneye yerleştir, ardından öğeleri ve vurguyu çiz
    mountScreen(element);
    renderItems();
    paint();
  };

  /**
   * Spec'in bazı alanlarını değiştirir. Ekran yalnızca o an gösterilen ekransa yeniden
   * çizilir: arka planda hâlâ yüklenen bir ekran (kullanıcı başka ekrana geçtiyse) kendini
   * diğerinin üstüne çizmemelidir. Değişiklik yine de saklanır; geri dönülünce görünür.
   * @param {object} changes değişen alanlar, ör. { items, modes }
   */
  screen.updateSpec = (changes) => {
    Object.assign(screen.spec, changes);
    if (currentScreen === screen) screen.render();
  };

  /**
   * Ekranın geri kalanını yeniden kurmadan yalnızca öğeleri yeniden çizer (ör. bir satır
   * çalmaya başladı ya da durdu).
   */
  screen.repaintItems = () => {
    if (!screen.element) return;
    renderItems();
    paint();
  };

  screen.paint = paint;

  /**
   * Sayfa okları (fare ve dokunma): vurguyu öğelere alıp PageUp / PageDown gibi davranır.
   * @param {string} keyName 'pgup' ya da 'pgdn'
   */
  function movePage(keyName) {
    screen.focusColumn = 'items';
    move(keyName);
  }

  /**
   * Vurguyu öğeler arasında taşır. Kutucuk ızgarasında yukarı / aşağı bir sütun sayısı
   * kadar, sol / sağ bir öğe atlar; satır görünümünde sütun sayısı 1'dir.
   * Satırın başı / sonu "index % columns" (bölümden kalan) ile anlaşılır.
   * @param {string} keyName tuşun kısa adı
   * @param {number} itemCount görünen öğe sayısı
   * @param {number} modeCount görünen komut sayısı
   * @returns {boolean} tuş burada bir şey yapmıyorsa false
   */
  function moveAmongItems(keyName, itemCount, modeCount) {
    if (itemCount === 0) return false;
    const columns = columnCount();
    const itemsPerPage = pageSize();
    const index = screen.itemIndex;
    const fixedCanvas = currentLayout().fixedCanvas;
    switch (keyName) {
      case 'up':
        // Bir üst satır varsa oraya; yoksa (akışkan düzende) üstteki komut çubuğuna
        if (index - columns >= 0) screen.itemIndex -= columns;
        else if (!fixedCanvas && modeCount > 0)
          screen.focusColumn = 'modes'; // komutlar üstte bir çubuktur
        else if (columns > 1 && index > 0) screen.itemIndex = 0;
        else return false;
        return true;
      case 'down':
        // Bir alt satır varsa oraya; son satır eksikse son öğeye
        if (index + columns < itemCount) screen.itemIndex += columns;
        else if (index < itemCount - 1) screen.itemIndex = itemCount - 1;
        else return false;
        return true;
      case 'left':
        // Satırın başında değilse bir sola; başındaysa (tuval düzeninde) soldaki komutlara
        if (columns > 1 && index % columns !== 0) screen.itemIndex--;
        else if (fixedCanvas && modeCount > 0)
          screen.focusColumn = 'modes'; // komutlar solda bir sütundur
        else return false;
        return true;
      case 'right':
        // Satırın sonunda değilse ve sonraki öğe varsa bir sağa
        if (columns > 1 && index % columns !== columns - 1 && index < itemCount - 1)
          screen.itemIndex++;
        else return false;
        return true;
      // PageDown: bir sonraki sayfanın ilk öğesine (son öğeyi aşmadan)
      case 'pgdn':
        screen.itemIndex = Math.min(
          itemCount - 1,
          (Math.floor(index / itemsPerPage) + 1) * itemsPerPage,
        );
        return true;
      // PageUp: bir önceki sayfanın ilk öğesine (0'ın altına inmeden)
      case 'pgup':
        screen.itemIndex = Math.max(0, (Math.floor(index / itemsPerPage) - 1) * itemsPerPage);
        return true;
      case 'end':
        screen.itemIndex = itemCount - 1;
        return true;
      default:
        return false;
    }
  }

  /**
   * Vurguyu komutlar arasında taşır. Komutlar tuval (canvas) temalarında bir sütun,
   * akışkan (mobil) düzenlerde üstte bir çubuk oluşturur; bu yüzden ok tuşlarının görevleri
   * yer değiştirir: sütunda yukarı / aşağı gezilir ve sağ ok öğelere geçer, çubukta
   * sol / sağ gezilir ve aşağı ok öğelere geçer.
   * @param {string} keyName tuşun kısa adı
   * @param {number} itemCount görünen öğe sayısı
   * @param {number} modeCount görünen komut sayısı
   * @returns {boolean} tuş burada bir şey yapmıyorsa false
   */
  function moveAmongModes(keyName, itemCount, modeCount) {
    const isBar = !currentLayout().fixedCanvas;
    const previousKey = isBar ? 'left' : 'up';
    const nextKey = isBar ? 'right' : 'down';
    const toItemsKey = isBar ? 'down' : 'right';
    if (keyName === previousKey) screen.modeIndex = Math.max(0, screen.modeIndex - 1);
    else if (keyName === nextKey) screen.modeIndex = Math.min(modeCount - 1, screen.modeIndex + 1);
    else if (keyName === toItemsKey && itemCount > 0) screen.focusColumn = 'items';
    else return false;
    return true;
  }

  /**
   * Bir yön tuşunu vurgunun bulunduğu tarafa iletir; vurgu hareket ettiyse yeniden boyar.
   * @param {string} keyName tuşun kısa adı
   * @returns {boolean} vurgu hareket ettiyse true
   */
  function move(keyName) {
    const itemCount = visibleItems().length;
    const modeCount = visibleModes().length;
    const moved =
      screen.focusColumn === 'modes'
        ? moveAmongModes(keyName, itemCount, modeCount)
        : moveAmongItems(keyName, itemCount, modeCount);
    if (moved) paint({ reveal: true });
    return moved;
  }

  /**
   * Vurgulu komutu ya da öğeyi çalıştırır (Enter, boşluk ya da tıklama). Her komut ve
   * öğenin run fonksiyonu kendi işini yapar (ekran aç, oynat, ayarı değiştir ...).
   * @returns {boolean} her zaman true (tuş kullanıldı)
   */
  screen.activate = () => {
    if (screen.focusColumn === 'modes') {
      const mode = visibleModes()[screen.modeIndex];
      if (mode && mode.run) mode.run(screen, mode);
      return true;
    }
    const item = visibleItems()[screen.itemIndex];
    if (item && item.run) item.run(item, screen, screen.itemIndex);
    return true;
  };

  /**
   * Bu ekranın tuşları: Enter / boşluk çalıştırır, Geri önce aramadan sonra ekrandan
   * çıkar, "/" arama formunu açar; diğer tuşlar vurguyu taşımayı dener.
   * @param {string} keyName tuşun kısa adı
   * @returns {boolean} tuş kullanıldıysa true
   */
  screen.handleKey = (keyName) => {
    switch (keyName) {
      case 'enter':
      case 'space':
        return screen.activate();
      case 'back':
        // Geri tuşu, ekrandan çıkmadan önce aramadan çıkar
        if (screen.searchQuery) clearSearch();
        else goBack();
        return true;
      case '/':
        openSearch();
        return true;
      default:
        return move(keyName);
    }
  };

  return screen;
}
