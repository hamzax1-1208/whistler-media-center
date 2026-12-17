'use strict';
/* video-player.js — tam ekran video oynatıcı.

   İçerik:
     - ekran üstü gösterge (OSD: on-screen display): süre, ilerleme çubuğu, arabellek,
       sarma / duraklatma göstergesi; birkaç saniye hareketsizlikte kendiliğinden gizlenir,
     - seçenekler menüsü: altyazılar, bölümler (chapters), hız, görüntü (sığdır / doldur),
     - altyazılar: videonun içindeki parçalar (MKV), yanındaki dosyalar ("Film.tr.srt") ve
       elle açılan dosyalar; seçim aynı kuyruğun sonraki bölümlerinde hatırlanır,
     - kaldığı yer (resume) kayıtları: localStorage'a 5 saniyede bir yazılır,
     - basılı tutarak ileri / geri sarma (hold-to-scan) ve oynatıcının bütün tuşları.
   HTML yapısı index.html'deki <section id="player"> öğesidir. */

// Oynatıcı modülü: bütün iç durum bu IIFE'nin içinde gizlidir; sonda dışarıya küçük bir
// arayüz (open, close, isOpen, handleKey, handleKeyUp ...) döndürülür
const videoPlayer = (() => {
  // index.html'deki oynatıcı parçaları
  const playerElement = selectElement('#player');
  const video = selectElement('#video');
  const menuElement = selectElement('#player-menu');
  const menuList = selectElement('#player-menu-list');
  const keyLegend = selectElement('#key-legend');

  const SEEK_STEP_SECONDS = 10; // sol / sağ okun bir basışta atladığı süre
  const CHAPTERLESS_SKIP_SECONDS = 90; // bölümü olmayan videoda "sonraki bölüm" atlaması
  const HOLD_TO_SCAN_MS = 450; // bir ok bu kadar basılı kalınca sarma başlar
  const OSD_HIDE_DELAY_MS = 3000; // göstergenin gizlenmeden önce kaldığı süre
  // Altyazının yükseltileceği satır: alttan 5 satır yukarı, yani göstergenin üstü
  const LIFTED_SUBTITLE_LINE = -5;
  const RESUME_SAVE_INTERVAL_MS = 5000; // kaldığı yerin localStorage'a yazılma aralığı
  const SPEEDS = [0.75, 1, 1.25, 1.5, 2]; // seçilebilen oynatma hızları

  // Oynatıcının bütün durumu tek nesnede
  const state = {
    isOpen: false,
    queue: [], // oynatma kuyruğu: { file, path, label, series } öğeleri
    index: -1, // kuyruktaki konum
    trackInfo: null, // o anki dosyanın altyazı parçaları, ses parçaları ve bölümleri
    // Altyazı seçimi: 'off' (kapalı), 'file:<ad>' (videonun yanındaki bir altyazı dosyası),
    // 'loaded' (elle açılan dosya) ya da videonun içindeki bir parçanın numarası
    subtitleChoice: 'off',
    lastSubtitleChoice: null, // en son açık olan seçim (S tuşu yeniden açarken kullanır)
    // İzleyicinin elle seçtiği, aynı kuyruğun sonraki bölümleri için saklanan tercih:
    // { kind: 'off' }, { kind: 'track', language, name } ya da { kind: 'file', tag }
    rememberedSubtitle: null,
    subtitleUrl: null, // gösterilen WebVTT'nin adresi (blob: ise iş bitince serbest bırakılır)
    loadedSubtitle: null, // elle açılan altyazı dosyası: { name, url, forPath }
    speed: 1, // oynatma hızı
    zoom: 'fit', // görüntü: 'fit' (sığdır) ya da 'fill' (doldur, kenarlar kırpılır)
    menu: null, // seçenekler menüsü açıkken { kind, title, items, focusedIndex }
    hasEnded: false, // video sonuna kadar oynadı mı
    lastSavedAt: 0, // kaldığı yerin en son kaydedildiği an
    hideOsdTimer: 0, // göstergeyi gizleyecek zamanlayıcı
    // Sol / sağ oku basılı tutarak sarma
    heldKey: null,
    heldSince: 0,
    scanSpeed: 0,
    scanDirection: 0,
    scanStartedAt: 0,
    scanTimer: 0,
    wasPlayingBeforeScan: false,
  };

  // Kuyrukta oynayan öğe
  const currentItem = () => state.queue[state.index];

  // ---------------------------------------------------------------- diller ve etiketler

  // Matroska (MKV) dosyalarında geçtikleri biçimiyle ISO 639 dil kodları (iki ve üç harfli)
  // -> menüde gösterilecek İngilizce dil adı
  const LANGUAGE_NAMES = {
    eng: 'English',
    en: 'English',
    jpn: 'Japanese',
    ja: 'Japanese',
    tur: 'Turkish',
    tr: 'Turkish',
    spa: 'Spanish',
    es: 'Spanish',
    ger: 'German',
    deu: 'German',
    de: 'German',
    fre: 'French',
    fra: 'French',
    fr: 'French',
    por: 'Portuguese',
    pt: 'Portuguese',
    ita: 'Italian',
    it: 'Italian',
    rus: 'Russian',
    ru: 'Russian',
    ara: 'Arabic',
    ar: 'Arabic',
    kor: 'Korean',
    ko: 'Korean',
    chi: 'Chinese',
    zho: 'Chinese',
    zh: 'Chinese',
    pol: 'Polish',
    pl: 'Polish',
    dut: 'Dutch',
    nld: 'Dutch',
    nl: 'Dutch',
    // Basitleştirilmiş / Geleneksel Çince ve Brezilya Portekizcesi: altyazı sitelerinin kullandığı ekler
    chs: 'Chinese',
    cht: 'Chinese',
    pob: 'Portuguese',
    // Hintçe için "hi" yok: altyazı dosyası adında neredeyse her zaman "işitme engelli" (hearing impaired) demektir
    cs: 'Czech',
    cze: 'Czech',
    ces: 'Czech',
    da: 'Danish',
    dan: 'Danish',
    el: 'Greek',
    gre: 'Greek',
    ell: 'Greek',
    fi: 'Finnish',
    fin: 'Finnish',
    he: 'Hebrew',
    iw: 'Hebrew',
    heb: 'Hebrew',
    hu: 'Hungarian',
    hun: 'Hungarian',
    no: 'Norwegian',
    nb: 'Norwegian',
    nn: 'Norwegian',
    nor: 'Norwegian',
    nob: 'Norwegian',
    nno: 'Norwegian',
    ro: 'Romanian',
    rum: 'Romanian',
    ron: 'Romanian',
    sv: 'Swedish',
    swe: 'Swedish',
    uk: 'Ukrainian',
    ukr: 'Ukrainian',
    bg: 'Bulgarian',
    bul: 'Bulgarian',
    hr: 'Croatian',
    hrv: 'Croatian',
    sr: 'Serbian',
    srp: 'Serbian',
    bs: 'Bosnian',
    bos: 'Bosnian',
    mk: 'Macedonian',
    mac: 'Macedonian',
    mkd: 'Macedonian',
    sq: 'Albanian',
    alb: 'Albanian',
    sqi: 'Albanian',
    sk: 'Slovak',
    slo: 'Slovak',
    slk: 'Slovak',
    sl: 'Slovenian',
    slv: 'Slovenian',
    lt: 'Lithuanian',
    lit: 'Lithuanian',
    lv: 'Latvian',
    lav: 'Latvian',
    et: 'Estonian',
    est: 'Estonian',
    is: 'Icelandic',
    ice: 'Icelandic',
    isl: 'Icelandic',
    ca: 'Catalan',
    cat: 'Catalan',
    fa: 'Persian',
    per: 'Persian',
    fas: 'Persian',
    ku: 'Kurdish',
    kur: 'Kurdish',
    az: 'Azerbaijani',
    aze: 'Azerbaijani',
    ka: 'Georgian',
    geo: 'Georgian',
    kat: 'Georgian',
    hin: 'Hindi',
    bn: 'Bengali',
    ben: 'Bengali',
    ta: 'Tamil',
    tam: 'Tamil',
    ur: 'Urdu',
    urd: 'Urdu',
    th: 'Thai',
    tha: 'Thai',
    vi: 'Vietnamese',
    vie: 'Vietnamese',
    id: 'Indonesian',
    ind: 'Indonesian',
    ms: 'Malay',
    may: 'Malay',
    msa: 'Malay',
    fil: 'Filipino',
    tl: 'Filipino',
    tgl: 'Filipino',
    und: 'Unknown',
  };

  /**
   * Tarayıcının kendi dil adları listesi (Intl.DisplayNames); yukarıdaki tabloda olmayan
   * kodlar için. Eski tarayıcılarda yoksa null.
   */
  const browserLanguageNames =
    typeof Intl !== 'undefined' && Intl.DisplayNames
      ? new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' })
      : null;

  /**
   * Dil kodunu dil adına çevirir: "eng" ya da "en-US" -> "English". Bilinmeyen kod olduğu
   * gibi döndürülür. Önce bölge eki atılır ("en-US" -> "en").
   * @param {string} code dil kodu
   * @returns {string} dil adı
   */
  function languageName(code) {
    const baseCode = (code || 'und').toLowerCase().split('-')[0];
    if (LANGUAGE_NAMES[baseCode]) return LANGUAGE_NAMES[baseCode];
    try {
      return (browserLanguageNames && browserLanguageNames.of(baseCode)) || code;
    } catch {
      return code; // hiç dil kodu değil (Intl hata fırlatır)
    }
  }

  /**
   * Bir altyazı parçasının dili: önce parçanın dil etiketinden; etiket yoksa ("und")
   * parçanın adından ("English Subs" gibi bir adda geçen dil adı aranır).
   * @param {object} track altyazı parçası
   * @returns {string} dil adı ya da 'Unknown'
   */
  function trackLanguage(track) {
    const tagged = languageName(track.langIETF || track.lang);
    if (tagged !== 'Unknown') return tagged;
    // \b sözcük sınırı: "English" adın içinde bir sözcük olarak geçmeli
    const namedLanguage = Object.values(LANGUAGE_NAMES).find(
      (name) => name !== 'Unknown' && new RegExp(`\\b${name}`, 'i').test(track.name || ''),
    );
    return namedLanguage || 'Unknown';
  }

  /**
   * Menünün bir altyazı parçasına verdiği ad, ör. "English – Full Subtitles". Zorunlu
   * (forced) parçalar "(forced)" eki alır.
   * @param {object} track altyazı parçası
   * @returns {string} menü yazısı
   */
  function subtitleLabel(track) {
    const language = trackLanguage(track);
    const trackName = (track.name || '').trim();
    let label;
    // Dili zaten söyleyen bir ad ("Spanish (Latin America)") tek başına yeterlidir;
    // "Spanish – Spanish (Latin America)" gibi bir tekrar yazılmaz
    // (iki dilde de bakılır: Türkçe arayüzde "Türkçe" adlı parça "Türkçe – Türkçe" olmasın)
    const lowerName = trackName.toLocaleLowerCase(currentLocale());
    const nameSaysLanguage =
      lowerName.includes(language.toLowerCase()) ||
      lowerName.includes(t(language).toLocaleLowerCase(currentLocale()));
    if (trackName && (language === 'Unknown' || nameSaysLanguage)) label = trackName;
    else if (trackName) label = `${t(language)} – ${trackName}`;
    else label = t(language);
    return label + (track.forced ? t(' (forced)') : '');
  }

  // ---- videonun yanındaki altyazı dosyaları ("Film.tr.srt"), yani "sidecar" dosyalar

  // O anki videonun yanındaki altyazı dosyaları (source.js bulur)
  const sidecars = () => (state.trackInfo && state.trackInfo.sidecars) || [];
  // Bir dosyanın seçim değeri: "file:" + dosya adı
  const sidecarChoice = (sidecar) => `file:${sidecar.name}`;
  const isSidecarChoice = (choice) => typeof choice === 'string' && choice.startsWith('file:');

  /**
   * Altyazı dosyasının adındaki, video adından sonraki ek: "Film.mkv" yanında
   * "Film.tr.srt" -> "tr"; "Film.srt" -> "". Video adı kadar karakter baştan kesilir.
   * @param {object} sidecar altyazı dosyası
   * @returns {string} küçük harfli ek
   */
  function sidecarTag(sidecar) {
    const item = currentItem();
    const videoBaseName = item ? stripExtension(item.file.name) : '';
    return stripExtension(sidecar.name)
      .slice(videoBaseName.length)
      .replace(/^\./, '')
      .toLowerCase();
  }

  /**
   * Altyazı dosyasının adında belirtilen dil. Ek, ayraçlardan (. - _ boşluk) bölünür ve
   * her parça hem kod ("tr", "eng") hem de açık ad ("turkish") olarak denenir.
   * @param {object} sidecar altyazı dosyası
   * @returns {string|null} dil adı; belirtilmemişse null
   */
  function sidecarLanguage(sidecar) {
    const knownNames = Object.values(LANGUAGE_NAMES).filter((name) => name !== 'Unknown');
    for (const word of sidecarTag(sidecar).split(/[.\-_ ]+/)) {
      if (word !== 'und' && LANGUAGE_NAMES[word]) return LANGUAGE_NAMES[word];
      const spelledOut = knownNames.find((name) => name.toLowerCase() === word);
      if (spelledOut) return spelledOut;
    }
    return null;
  }

  /**
   * Menünün bir altyazı dosyasına verdiği ad: dili; dil yoksa eki; o da yoksa genel bir ad.
   * @param {object} sidecar altyazı dosyası
   * @returns {string} menü yazısı
   */
  function sidecarLabel(sidecar) {
    const language = sidecarLanguage(sidecar);
    return (language && t(language)) || sidecarTag(sidecar) || t('Subtitle file next to the video');
  }

  /**
   * Gösterilmekte olan altyazının adı (menü ve bildirim için). Seçimin türüne göre:
   * kapalı, elle açılan dosya, yandaki dosya ya da videonun içindeki parça.
   * @returns {string} altyazının adı ya da 'Off'
   */
  function currentSubtitleName() {
    const choice = state.subtitleChoice;
    if (choice === 'off') return t('Off');
    if (choice === 'loaded') return state.loadedSubtitle ? state.loadedSubtitle.name : t('Off');
    if (isSidecarChoice(choice)) {
      const sidecar = sidecars().find((candidate) => sidecarChoice(candidate) === choice);
      if (!sidecar) return t('Off');
      return sidecarLanguage(sidecar)
        ? t('{name} (file)', { name: sidecarLabel(sidecar) })
        : t('Subtitle file');
    }
    const tracks = state.trackInfo ? state.trackInfo.subs : [];
    const track = tracks.find((candidate) => candidate.n === choice);
    return track ? subtitleLabel(track) : t('Off');
  }

  // ---------------------------------------------------------------- ekran üstü gösterge (OSD)

  /**
   * Göstergeyi gösterir ve oynatma sürerken birkaç saniye sonra yeniden gizler. Her tuş
   * basışında çağrılır; zamanlayıcı her seferinde baştan kurulur.
   */
  function showOsd() {
    playerElement.classList.remove('osd-hidden');
    liftSubtitles();
    clearTimeout(state.hideOsdTimer);
    state.hideOsdTimer = setTimeout(() => {
      // Duraklatılmışken, sararken ya da menü açıkken gösterge açık kalır
      if (video.paused || state.scanSpeed || state.menu) return;
      playerElement.classList.add('osd-hidden');
      liftSubtitles();
    }, OSD_HIDE_DELAY_MS);
  }

  /**
   * Altyazıları okunur tutar: gösterge açıkken resmin altındaki altyazı satırları onun
   * üstüne çıkar, gösterge gizlenince yerine iner. Kendi konumu olan satırlara (ör. resmin
   * üstünde duranlara) dokunulmaz.
   * WebVTT'de her altyazı bir "cue"dur; cue.line satır konumudur ('auto' = en alt,
   * eksi sayı = alttan o kadar satır yukarı).
   */
  function liftSubtitles() {
    const isOsdShowing = !playerElement.classList.contains('osd-hidden');
    const wantedLine = isOsdShowing ? LIFTED_SUBTITLE_LINE : 'auto';
    for (const track of video.textTracks) {
      let hasMoved = false;
      for (const cue of track.cues || []) {
        // Alt satırdaki cue: satıra göre yerleşen ve konumu 'auto' ya da bizim verdiğimiz
        // yükseltilmiş satır olan cue
        const isBottomCue =
          cue.snapToLines && (cue.line === 'auto' || cue.line === LIFTED_SUBTITLE_LINE);
        if (!isBottomCue || cue.line === wantedLine) continue;
        cue.line = wantedLine;
        hasMoved = true;
      }
      // Ekranda zaten görünen bir satır, parça yeniden çizilene kadar eski yerinde kalır;
      // kipi gizli -> gösterilen yapmak tarayıcıyı yeniden çizmeye zorlar
      if (hasMoved && track.mode === 'showing') {
        track.mode = 'hidden';
        track.mode = 'showing';
      }
    }
  }

  /**
   * Dosyanın, o anki konumdan itibaren nereye kadar yüklendiği (saniye). video.buffered
   * birden çok aralık içerebilir (atlayınca); konumu içeren aralığın sonu alınır.
   * @param {number} position o anki konum (saniye)
   * @returns {number} yüklü kısmın sonu; konum yüklü değilse 0
   */
  function bufferedEnd(position) {
    for (let i = 0; i < video.buffered.length; i++) {
      if (video.buffered.start(i) <= position && video.buffered.end(i) >= position)
        return video.buffered.end(i);
    }
    return 0;
  }

  /**
   * Göstergedeki süreleri, ilerleme ve arabellek çubuklarını ve sarma / duraklatma
   * göstergesini günceller. aria-valuenow, ekran okuyucular için ilerleme yüzdesidir.
   */
  function paintOsd() {
    if (!state.isOpen) return;
    const duration = video.duration || 0;
    const position = video.currentTime || 0;
    const percent = duration ? (position / duration) * 100 : 0;
    selectElement('#osd-position').textContent = formatTime(position);
    selectElement('#osd-duration').textContent = formatTime(duration);
    selectElement('#osd-fill').style.width = `${percent}%`;
    selectElement('#osd-knob').style.left = `${percent}%`;
    selectElement('.osd-bar').setAttribute('aria-valuenow', String(Math.round(percent)));
    selectElement('#osd-buffer').style.width =
      `${duration ? (bufferedEnd(position) / duration) * 100 : 0}%`;

    let indicator = '';
    if (state.scanSpeed) indicator = `${state.scanDirection > 0 ? '▶▶' : '◀◀'} ${state.scanSpeed}×`;
    else if (video.paused) indicator = `‖ ${t('PAUSED')}`;
    selectElement('#osd-scan').textContent = indicator;
  }

  // ---------------------------------------------------------------- kaldığı yer (resume)

  /**
   * Videonun nerede olduğunu localStorage'a kaydeder (CRUD: Create / Update); son dakikaya
   * gelindiyse videoyu "izlendi" olarak işaretler. Kayıt biçimi:
   *   resume[path] = { t: saniye, done: false }   yarıda bırakıldı
   *   resume[path] = { t: 0, done: true }         izlendi
   * saveResumePoint (state.js) kaydı appState'e yazar ve JSON.stringify ile saklar.
   */
  async function saveResume() {
    const item = currentItem();
    // Süre henüz bilinmiyorsa (üst veri yüklenmedi) kaydedecek anlamlı bir şey yok
    if (!item || !video.duration) return;
    state.lastSavedAt = Date.now();
    const position = video.currentTime;
    // Jenerik genellikle son dakikadadır: oraya gelen videoyu izlenmiş saymak doğaldır
    const isWatched = state.hasEnded || position > video.duration - 60;
    if (position < 20 && !isWatched) return; // ancak başlamış: devam edilecek bir şey yok
    await saveResumePoint(
      item.path,
      isWatched ? { t: 0, done: true } : { t: position, done: false },
    );
  }

  // ---------------------------------------------------------------- altyazılar

  /**
   * Altyazı parçasını videodan kaldırır.
   * blob: adresleri bellekte duran verilere işaret eder; URL.revokeObjectURL ile serbest
   * bırakılmazlarsa sayfa kapanana kadar bellek tutarlar (bellek sızıntısı).
   * @param {boolean} [dropLoaded] başka bir videoya ait, elle açılmış dosyayı da unut
   */
  function clearSubtitleTracks(dropLoaded = true) {
    for (const trackElement of video.querySelectorAll('track')) trackElement.remove();
    if (state.subtitleUrl && state.subtitleUrl.startsWith('blob:'))
      URL.revokeObjectURL(state.subtitleUrl);
    state.subtitleUrl = null;
    // Elle açılan dosya yalnızca açıldığı videoya aittir (forPath); başka bir videodaysak at
    const item = currentItem();
    if (
      dropLoaded &&
      state.loadedSubtitle &&
      state.loadedSubtitle.forPath !== (item && item.path)
    ) {
      URL.revokeObjectURL(state.loadedSubtitle.url);
      state.loadedSubtitle = null;
    }
  }

  /**
   * Videoya bir WebVTT dosyası ekler ve gösterir. Tarayıcı yalnızca WebVTT biçimini
   * gösterebildiği için SRT / ASS dosyaları önce parsers.js'te WebVTT'ye çevrilir.
   * @param {string} url WebVTT dosyasının adresi
   * @param {string} label parçanın adı
   */
  function addSubtitleTrack(url, label) {
    // <track> öğesi: <video>'nun içine konan altyazı kaynağı
    const trackElement = document.createElement('track');
    trackElement.kind = 'subtitles';
    trackElement.label = label;
    trackElement.srclang = 'en';
    trackElement.src = url;
    trackElement.default = true;
    video.appendChild(trackElement);
    trackElement.track.mode = 'showing';
    // Cue'lar bir an sonra (dosya yüklenince) gelir; geldiklerinde yerlerine konurlar
    trackElement.addEventListener('load', liftSubtitles);
  }

  /** Altyazı boyutu ayarını uygular: "large" ise videoya large-cues sınıfı eklenir (CSS). */
  function applySubtitleSize() {
    video.classList.toggle('large-cues', getSetting('subtitleSize') === 'large');
  }

  /**
   * İzleyicinin elle yaptığı seçimi not eder; böylece sonraki bölüm aynı biçimde başlar:
   * aynı dil ve parça adı, aynı ekli altyazı dosyası ya da altyazısız. Parça numarası
   * değil dil ve ad saklanır, çünkü numaralar bölümden bölüme değişebilir.
   * @param {number|string} choice parça numarası, 'file:<ad>', 'loaded' ya da 'off'
   */
  function rememberSubtitleChoice(choice) {
    if (choice === 'off') {
      state.rememberedSubtitle = { kind: 'off' };
    } else if (isSidecarChoice(choice)) {
      const sidecar = sidecars().find((candidate) => sidecarChoice(candidate) === choice);
      state.rememberedSubtitle = sidecar ? { kind: 'file', tag: sidecarTag(sidecar) } : null;
    } else if (typeof choice === 'number') {
      const tracks = state.trackInfo ? state.trackInfo.subs : [];
      const track = tracks.find((candidate) => candidate.n === choice);
      state.rememberedSubtitle = track
        ? { kind: 'track', language: trackLanguage(track), name: track.name }
        : null;
    } else {
      state.rememberedSubtitle = null; // elle açılan dosya yalnızca bir videoya aittir
    }
  }

  /**
   * İzleyicinin bu kuyrukta daha önce seçtiğine uyan altyazıyı bulur (bu videoda varsa).
   * Önce aynı dil ve aynı ad, o yoksa aynı dilde zorunlu (forced) olmayan ilk parça.
   * @param {object} trackInfo videonun parça bilgileri
   * @returns {number|string|null} bir seçim; seçim yapılmadıysa ya da uyan yoksa null
   */
  function pickRememberedSubtitle(trackInfo) {
    const remembered = state.rememberedSubtitle;
    if (!remembered) return null;
    if (remembered.kind === 'off') return 'off';
    if (remembered.kind === 'file') {
      const sameFile = trackInfo.sidecars.find((sidecar) => sidecarTag(sidecar) === remembered.tag);
      return sameFile ? sidecarChoice(sameFile) : null;
    }
    const sameLanguage = trackInfo.subs.filter(
      (track) => trackLanguage(track) === remembered.language,
    );
    const sameTrack =
      sameLanguage.find((track) => track.name === remembered.name) ||
      sameLanguage.find((track) => !track.forced);
    return sameTrack ? sameTrack.n : null;
  }

  /**
   * Bir videonun hangi altyazıyla başlayacağını seçer. Öncelik sırası:
   *   1. izleyicinin önceki bölüm için yaptığı seçim,
   *   2. ayarlarda altyazı kapalıysa kapalı,
   *   3. tercih edilen dille işaretlenmiş bir altyazı dosyası,
   *   4. o dilde bir parça (yalnızca tabela ve şarkı çevirisi değil, tam diyalog),
   *   5. videonun yanındaki herhangi bir altyazı dosyası,
   *   6. herhangi bir parça.
   * Tercih edilen dil ayarı localStorage'daki settings.subtitleLang'den okunur.
   * @param {object} trackInfo videonun parça bilgileri
   * @returns {number|string} parça numarası, 'file:<ad>' ya da 'off'
   */
  function pickSubtitle(trackInfo) {
    const remembered = pickRememberedSubtitle(trackInfo);
    if (remembered !== null) return remembered;
    if (getSetting('subtitles') === 'off') return 'off';

    const preferredLanguage = languageName(getSetting('subtitleLang') || 'eng');
    // Zorunlu parçalar yalnızca yabancı dildeki kısa yerleri çevirir; tam altyazı değildir
    const candidates = trackInfo.subs.filter((track) => !track.forced);
    // "Signs & Songs" parçaları yalnızca tabelaları ve şarkıları çevirir
    const isSignsTrack = (track) => /sign|song/i.test(track.name);
    // Bir parça listesinin en iyisi: adında "full" / "dialog" geçen, yoksa varsayılan
    // işaretli olan, yoksa tabela parçası olmayan, yoksa ilki
    const bestOf = (tracks) =>
      tracks.find((track) => /full|dialog/i.test(track.name)) ||
      tracks.find((track) => track.default && !isSignsTrack(track)) ||
      tracks.find((track) => !isSignsTrack(track)) ||
      tracks[0];

    const fileInPreferredLanguage = trackInfo.sidecars.find(
      (sidecar) => sidecarLanguage(sidecar) === preferredLanguage,
    );
    if (fileInPreferredLanguage) return sidecarChoice(fileInPreferredLanguage);
    const inPreferredLanguage = bestOf(
      candidates.filter((track) => trackLanguage(track) === preferredLanguage),
    );
    if (inPreferredLanguage) return inPreferredLanguage.n;
    if (trackInfo.sidecars.length > 0) return sidecarChoice(trackInfo.sidecars[0]);
    const anyTrack = bestOf(candidates);
    return anyTrack ? anyTrack.n : 'off';
  }

  /**
   * Bir altyazı parçasına geçer (ya da altyazıyı kapatır). Parça videonun içindeyse
   * source.js onu dosyadan ayıklayıp WebVTT'ye çevirir; bu, büyük dosyalarda zaman alabilir.
   * @param {number|string} choice parça numarası, 'file:<ad>' ya da 'off'
   * @param {boolean} announce izleyici kendisi istediyse true: sonucu bildirimle göster ve
   *   seçimi sonraki bölüm için hatırla
   */
  async function applySubtitle(choice, announce) {
    const item = currentItem();
    state.subtitleChoice = choice;
    if (choice !== 'off') state.lastSubtitleChoice = choice;
    if (announce) rememberSubtitleChoice(choice);
    clearSubtitleTracks();
    if (choice === 'off') {
      if (announce) showToast(t('Subtitles off'), 900);
      return;
    }
    if (announce && mediaSource.local && typeof choice === 'number')
      showToast(t('Reading subtitles from the file…'), 2500);

    let url = null;
    try {
      url = await mediaSource.subtitleUrl(item.file, choice);
    } catch (error) {
      reportProblem(`Extracting subtitles from ${item.label}`, error);
    }
    // Dosya okunurken kullanıcı başka videoya ya da başka bir altyazıya geçtiyse bu sonuç
    // artık geçersizdir: adres serbest bırakılır ve hiçbir şey gösterilmez
    if (currentItem() !== item || state.subtitleChoice !== choice) {
      if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
      return;
    }
    if (!url) {
      state.subtitleChoice = 'off';
      if (announce) showToast(t('No usable subtitles in that track'), 1400);
      return;
    }
    state.subtitleUrl = url;
    addSubtitleTrack(url, currentSubtitleName());
    if (announce) showToast(t('Subtitles: {name}', { name: currentSubtitleName() }), 1400);
  }

  /**
   * Kullanıcının elle açtığı bir altyazı dosyasını gösterir.
   * @param {{name: string, url: string}} subtitle dosyanın adı ve WebVTT adresi
   * @param {boolean} announce bildirim göster ve seçimi hatırla
   */
  function applyLoadedSubtitle(subtitle, announce) {
    state.subtitleChoice = 'loaded';
    state.lastSubtitleChoice = 'loaded';
    if (announce) rememberSubtitleChoice('loaded');
    clearSubtitleTracks(false);
    addSubtitleTrack(subtitle.url, subtitle.name);
    if (announce) showToast(t('Subtitles: {name}', { name: subtitle.name }), 1400);
  }

  /**
   * Kullanıcının diskin herhangi bir yerinden .srt, .vtt, .ass ya da .ssa dosyası açmasını
   * sağlar. Gizli bir <input type="file"> oluşturulur, tıklatılır ve seçilen dosya okunur.
   */
  function pickSubtitleFile() {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    // accept: dosya seçicide yalnızca bu uzantılar listelenir
    fileInput.accept = '.srt,.vtt,.ass,.ssa,text/plain';
    fileInput.hidden = true;
    document.body.appendChild(fileInput);
    fileInput.addEventListener('change', async () => {
      const chosenFile = fileInput.files && fileInput.files[0];
      // Geçici öğe işini bitirdi; sayfadan kaldırılır
      fileInput.remove();
      if (!chosenFile) return;
      try {
        // Baytları oku, kodlamasını çöz (UTF-8, Windows-1254 ...), WebVTT'ye çevir
        const bytes = new Uint8Array(await chosenFile.arrayBuffer());
        const webVtt = Parsers.srtToVtt(Parsers.decodeSubtitleBytes(bytes));
        // Okunabilir hiçbir cue içermeyen dosya ("-->" yok) başka türden bir metin dosyasıdır
        if (!webVtt.includes('-->')) throw new Error('No subtitle lines found in the file');
        // Metinden bellekte bir dosya (Blob) ve ona işaret eden bir blob: adresi oluştur
        const url = URL.createObjectURL(new Blob([webVtt], { type: 'text/vtt' }));
        const item = currentItem();
        state.loadedSubtitle = { name: chosenFile.name, url, forPath: item && item.path };
        applyLoadedSubtitle(state.loadedSubtitle, true);
      } catch (error) {
        reportProblem(`Reading ${chosenFile.name}`, error);
        showToast(
          t('"{name}" could not be read as a subtitle file', { name: chosenFile.name }),
          2500,
        );
      }
    });
    fileInput.click();
  }

  /**
   * S tuşu: altyazı açıksa kapatır; kapalıysa en son gösterilen parçayla yeniden açar.
   * O parça bu videoda yoksa ilk tam parça ya da ilk yandaki dosya seçilir.
   */
  function cycleSubtitles() {
    if (state.subtitleChoice !== 'off') {
      applySubtitle('off', true);
      return;
    }
    if (state.lastSubtitleChoice === 'loaded' && state.loadedSubtitle) {
      applyLoadedSubtitle(state.loadedSubtitle, true);
      return;
    }
    const trackInfo = state.trackInfo;
    if (!trackInfo) {
      showToast(t('Still reading the file…'), 900);
      return;
    }
    let choice = state.lastSubtitleChoice;
    // Önceki videodan kalan seçim bu videoda bulunmayabilir
    const existsHere =
      trackInfo.subs.some((track) => track.n === choice) ||
      trackInfo.sidecars.some((sidecar) => sidecarChoice(sidecar) === choice);
    if (!existsHere) {
      const firstFullTrack = trackInfo.subs.find((track) => !track.forced);
      if (firstFullTrack) choice = firstFullTrack.n;
      else if (trackInfo.sidecars.length > 0) choice = sidecarChoice(trackInfo.sidecars[0]);
      else choice = null;
    }
    if (choice === null) showToast(t('No subtitles in this file'), 1200);
    else applySubtitle(choice, true);
  }

  // ---------------------------------------------------------------- bölümler (chapters)

  // Videonun bölüm listesi (MKV / MP4 dosyalarından okunur): { name, start } öğeleri
  const chapters = () => (state.trackInfo && state.trackInfo.chapters) || [];

  /**
   * Oynatılan bölümün sırası: başlangıcı o anki konumdan önce olan son bölüm.
   * @returns {number} bölümün sırası; ilk bölümden önceyse -1
   */
  function currentChapterIndex() {
    let chapterIndex = -1;
    chapters().forEach((chapter, index) => {
      if (video.currentTime >= chapter.start) chapterIndex = index;
    });
    return chapterIndex;
  }

  /**
   * Sonraki ya da önceki bölüme atlar; video bölümsüzse 90 saniye atlar.
   * @param {number} direction ileri için 1, geri için -1
   */
  function jumpChapter(direction) {
    const chapterList = chapters();
    if (chapterList.length === 0) {
      video.currentTime = clamp(
        video.currentTime + direction * CHAPTERLESS_SKIP_SECONDS,
        0,
        video.duration || 0,
      );
      showToast(t(direction > 0 ? 'Skip +90 s' : 'Skip −90 s'), 800);
      showOsd();
      return;
    }
    let targetIndex = currentChapterIndex();
    if (direction > 0) {
      targetIndex++;
    } else {
      // Bölümün ilk 3 saniyesi geçtiyse "önceki" bölümü baştan başlatır; geçmediyse bir
      // önceki bölüme gider (müzik çalarlardaki "önceki parça" gibi)
      const secondsIntoChapter =
        targetIndex >= 0 ? video.currentTime - chapterList[targetIndex].start : 0;
      if (secondsIntoChapter <= 3) targetIndex--;
    }
    if (targetIndex >= chapterList.length) return;
    if (targetIndex < 0) {
      video.currentTime = 0;
    } else {
      // +0.01: kayan nokta yuvarlaması yüzünden bir önceki bölümde kalmamak için
      video.currentTime = chapterList[targetIndex].start + 0.01;
      showToast(
        chapterList[targetIndex].name || t('Chapter {number}', { number: targetIndex + 1 }),
        1200,
      );
    }
    showOsd();
  }

  // ---------------------------------------------------------------- seçenekler menüsü

  /** Seçenekler menüsünü kapatır ve içeriğini temizler. */
  function closeMenu() {
    state.menu = null;
    menuElement.hidden = true;
    menuList.replaceChildren();
  }

  /**
   * Seçenekler menüsünü (ya da bir alt menüyü) açar.
   * @param {string} kind menünün türü: 'main', 'subtitles' ya da 'chapters'
   * @param {string} title menünün başlığı
   * @param {Array<{label: string, value?: string, isOn?: boolean, run: Function}>} items
   *   menü satırları
   * @param {number} [focusedIndex] başlangıçta vurgulu satır
   */
  function openMenu(kind, title, items, focusedIndex = 0) {
    state.menu = { kind, title, items, focusedIndex: Math.max(0, focusedIndex) };
    menuList.scrollTop = 0; // yeni menü baştan görünsün; renderMenu kaydırmayı korur
    renderMenu();
    showOsd();
  }

  /**
   * Açık menüyü çizer: her satır için index.html'deki "player-menu-item-template" şablonu
   * kopyalanır; yazı, sağdaki değer ve (varsa) açık / kapalı noktası doldurulur.
   */
  function renderMenu() {
    const menu = state.menu;
    if (!menu) return;
    selectElement('#player-menu-title').textContent = menu.title;
    // Satırlar silinince liste en başa kayar; fareyle kaydırılmış yeri geri koymak için saklanır
    const scrollTop = menuList.scrollTop;
    menuList.replaceChildren();
    menu.items.forEach((item, index) => {
      const row = cloneTemplate('player-menu-item-template');
      selectElement('.player-menu-label', row).textContent = item.label;
      setOptionalText(selectElement('.player-menu-value', row), item.value);
      if (item.isOn !== undefined) {
        const dot = selectElement('.player-menu-dot', row);
        dot.hidden = false;
        dot.classList.toggle('is-on', Boolean(item.isOn));
      }
      row.classList.toggle('is-focused', index === menu.focusedIndex);
      row.dataset.index = String(index);
      menuList.appendChild(row);
    });
    menuElement.hidden = false;
    menuList.scrollTop = scrollTop;
    keepFocusedRowVisible();
  }

  /**
   * Liste kayabildiğinde (uzun altyazı listesi gibi) ok tuşlarıyla seçilen satır görünür
   * alanın dışına çıkmasın diye listeyi gerektiği kadar kaydırır. offsetTop / offsetHeight
   * transform'dan etkilenmez, bu yüzden ölçekli menüde de doğru çalışır.
   */
  function keepFocusedRowVisible() {
    const row = menuList.children[state.menu.focusedIndex];
    if (!row) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < menuList.scrollTop) menuList.scrollTop = top;
    else if (bottom > menuList.scrollTop + menuList.clientHeight) {
      menuList.scrollTop = bottom - menuList.clientHeight;
    }
  }

  /** Menüde vurgulu satırın işini çalıştırır (Enter ya da tıklama). */
  function activateMenuItem() {
    const item = state.menu && state.menu.items[state.menu.focusedIndex];
    if (item && item.run) item.run();
  }

  /**
   * Ana seçenekler menüsünün satırlarını o anki duruma göre kurar. Bazı satırlar yalnızca
   * anlamlı olduğunda eklenir: birden çok ses parçası varsa "Audio", bölüm varsa
   * "Chapters", kuyrukta sonraki video varsa "Next episode".
   * @returns {object[]} menü satırları
   */
  function buildMainMenuItems() {
    // Parça bilgisi henüz okunmadıysa boş listelerle devam et
    const trackInfo = state.trackInfo || { subs: [], audio: [], chapters: [] };
    const items = [
      {
        label: t(video.paused ? 'Play' : 'Pause'),
        run: () => {
          togglePlayback();
          closeMenu();
        },
      },
      { label: t('Subtitles'), value: currentSubtitleName(), run: openSubtitlesMenu },
    ];
    // Tarayıcılar video içindeki ses parçaları arasında geçiş yapamaz; satır yalnızca
    // hangi dillerin bulunduğunu gösterir ve seçilince nedenini açıklar
    if (trackInfo.audio.length > 1) {
      items.push({
        label: t('Audio'),
        value: trackInfo.audio.map((track) => t(languageName(track.lang))).join(' / '),
        run: () =>
          showToast(
            t(
              "A browser can't switch audio tracks. It plays the file's default; remux with the track you want first.",
            ),
            4000,
          ),
      });
    }
    if (trackInfo.chapters.length > 0) {
      items.push({
        label: t('Chapters'),
        value: String(trackInfo.chapters.length),
        run: openChaptersMenu,
      });
    }
    items.push(
      {
        // Hız: SPEEDS listesinde döngüsel ilerler; sarma sürerken hız sarmaya aittir
        label: t('Speed'),
        value: `${state.speed}×`,
        run: () => {
          state.speed = SPEEDS[(SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length];
          if (!state.scanSpeed) video.playbackRate = state.speed;
          refreshMainMenu();
        },
      },
      {
        // Görüntü: "fill-screen" sınıfı CSS'te object-fit: cover yapar (kenarlar kırpılır)
        label: t('Picture'),
        value: t(state.zoom === 'fit' ? 'Fit to screen' : 'Fill screen'),
        run: () => {
          state.zoom = state.zoom === 'fit' ? 'fill' : 'fit';
          video.classList.toggle('fill-screen', state.zoom === 'fill');
          refreshMainMenu();
        },
      },
      {
        // Altyazı boyutu bir ayardır: localStorage'a kaydedilir (Update) ve hemen uygulanır
        label: t('Subtitle size'),
        value: t(getSetting('subtitleSize') === 'large' ? 'Large' : 'Normal'),
        run: async () => {
          await saveSettings({
            subtitleSize: getSetting('subtitleSize') === 'large' ? 'normal' : 'large',
          });
          applySubtitleSize();
          refreshMainMenu();
        },
      },
      {
        label: t('Full screen'),
        isOn: Boolean(document.fullscreenElement),
        run: () => {
          toggleFullscreen();
          // Tarayıcının tam ekrana geçmesi biraz sürer; değer ondan sonra okunur
          setTimeout(refreshMainMenu, 300);
        },
      },
      {
        label: t('Restart from beginning'),
        run: () => {
          video.currentTime = 0;
          closeMenu();
        },
      },
    );
    if (state.index < state.queue.length - 1) {
      items.push({
        label: t('Next episode'),
        run: () => {
          closeMenu();
          // Geçmeden önce bu videonun kaldığı yeri kaydet
          saveResume();
          loadItem(state.index + 1);
        },
      });
    }
    // İzlendi olarak işaretle: hasEnded = true olunca saveResume { t: 0, done: true } yazar
    items.push({
      label: t('Mark as watched and stop'),
      run: async () => {
        state.hasEnded = true;
        await saveResume();
        close();
      },
    });
    items.push({
      label: t('Key legend'),
      run: () => {
        closeMenu();
        keyLegend.hidden = false;
        showOsd();
      },
    });
    return items;
  }

  /**
   * Ana seçenekler menüsünü açar.
   * @param {number} [focusedIndex] başlangıçta vurgulu satır
   */
  function openMainMenu(focusedIndex = 0) {
    openMenu('main', t('Options'), buildMainMenuItems(), focusedIndex);
  }

  /**
   * Bir değeri değişen ana menüyü, vurguyu yerinde tutarak yeniden kurar. Kullanıcı o
   * sırada başka bir alt menüye geçtiyse hiçbir şey yapmaz.
   */
  function refreshMainMenu() {
    if (!state.menu || state.menu.kind !== 'main') return;
    const items = buildMainMenuItems();
    state.menu.items = items;
    state.menu.focusedIndex = Math.min(state.menu.focusedIndex, items.length - 1);
    renderMenu();
  }

  /**
   * Altyazı menüsünü açar. Sıra: Off, videonun yanındaki dosyalar, video içindeki parçalar,
   * elle açılmış dosya, "Open a subtitle file…". Gerekirse ikinci sıraya bir açıklama
   * satırı eklenir (dosya hâlâ okunuyor / resim altyazıları gösterilemez / hiç altyazı yok).
   * Seçili olan satır noktayla işaretlenir ve menü o satırda açılır.
   */
  function openSubtitlesMenu() {
    const trackInfo = state.trackInfo || { subs: [], sidecars: [], pictureSubtitleCount: 0 };
    // Bir seçim için menü işi üreten fonksiyon (closure): uygula ve menüyü kapat
    const choose = (choice) => () => {
      applySubtitle(choice, true);
      closeMenu();
    };
    const items = [{ label: t('Off'), isOn: state.subtitleChoice === 'off', run: choose('off') }];
    // Yandaki dosyalar: sağda biçimleri yazar ("SRT FILE", "ASS FILE")
    for (const sidecar of trackInfo.sidecars) {
      items.push({
        label: sidecarLabel(sidecar),
        value: t('{type} FILE', { type: Parsers.extOf(sidecar.name).toUpperCase() }),
        isOn: state.subtitleChoice === sidecarChoice(sidecar),
        run: choose(sidecarChoice(sidecar)),
      });
    }
    // Video içindeki parçalar: sağda türleri yazar ("SRT", "ASS")
    for (const track of trackInfo.subs) {
      items.push({
        label: subtitleLabel(track),
        value: track.kind.toUpperCase(),
        isOn: state.subtitleChoice === track.n,
        run: choose(track.n),
      });
    }
    if (state.loadedSubtitle) {
      items.push({
        label: state.loadedSubtitle.name,
        value: t('FILE'),
        isOn: state.subtitleChoice === 'loaded',
        run: () => {
          applyLoadedSubtitle(state.loadedSubtitle, true);
          closeMenu();
        },
      });
    }
    items.push({
      label: t('Open a subtitle file…'),
      value: 'SRT ASS VTT',
      run: () => {
        closeMenu();
        pickSubtitleFile();
      },
    });
    const hasNothingToShow =
      trackInfo.subs.length === 0 && trackInfo.sidecars.length === 0 && !state.loadedSubtitle;
    // splice(1, 0, satır): "Off"un hemen altına, hiçbir şey silmeden bir satır ekler
    if (!state.trackInfo) {
      items.splice(1, 0, { label: t('Still reading the file…'), run: () => {} });
    } else if (trackInfo.pictureSubtitleCount > 0) {
      // Blu-ray ve DVD altyazıları metin değil resimdir; onları yalnızca gerçek bir
      // oynatıcı çizebilir, tarayıcının <track> öğesi çizemez
      const count = trackInfo.pictureSubtitleCount;
      const note = `${pluralize(count, 'picture subtitle track')} (PGS / VobSub)`;
      const explain = () =>
        showToast(
          t("A browser can't show subtitles stored as pictures. Open a subtitle file instead."),
          4000,
        );
      items.splice(1, 0, { label: note, value: t("CAN'T SHOW"), run: explain });
    } else if (hasNothingToShow) {
      items.splice(1, 0, { label: t('No subtitle tracks in this file'), run: () => {} });
    }
    openMenu(
      'subtitles',
      t('Subtitles'),
      items,
      items.findIndex((item) => item.isOn),
    );
  }

  /**
   * Bölümler menüsünü açar: her bölüm adı ve başlangıç zamanıyla; oynatılan bölüm işaretli.
   * Bir bölüm seçilince oraya atlanır.
   */
  function openChaptersMenu() {
    const items = chapters().map((chapter, index) => ({
      label: chapter.name || t('Chapter {number}', { number: index + 1 }),
      value: formatTime(chapter.start),
      isOn: currentChapterIndex() === index,
      run: () => {
        video.currentTime = chapter.start + 0.01;
        closeMenu();
        showOsd();
      },
    }));
    openMenu('chapters', t('Chapters'), items, currentChapterIndex());
  }

  // ---------------------------------------------------------------- oynatma

  /** Oynat / duraklat. */
  function togglePlayback() {
    if (video.paused) playMedia(video);
    else video.pause();
  }

  /**
   * Kuyruktaki bir konumdaki videoyu başlatır; video daha önce yarıda bırakıldıysa
   * kaldığı yerden devam etmeyi önerir.
   * Kaldığı yer localStorage'dan yüklenen resume nesnesinden okunur (Read): kayıt varsa
   * (null kontrolü), izlenmemişse ve 30 saniyeden ilerideyse bir ileti kutusu sorulur.
   * @param {number} queueIndex kuyruk konumu
   */
  async function loadItem(queueIndex) {
    // Önceki videodan kalan durumu sıfırla
    state.index = queueIndex;
    state.hasEnded = false;
    state.scanSpeed = 0;
    state.trackInfo = null;
    state.subtitleChoice = 'off';
    closeMenu();
    const item = currentItem();
    // Göstergedeki ad ve dizi adı
    setCasedText(selectElement('#osd-name'), item.label);
    selectElement('#osd-series').textContent = item.series || '';
    clearSubtitleTracks();
    applySubtitleSize();
    // Kaynağı ayarla ve yüklemeyi başlat
    video.src = mediaSource.urlFor(item.file);
    video.load();
    video.playbackRate = state.speed;

    // Altyazı parçaları ve bölümler, video başlarken dosyadan arka planda okunur.
    // Okuma bitince hâlâ aynı video oynuyorsa altyazı otomatik seçilir (announce: false)
    mediaSource
      .loadTracks(item.file)
      .then((trackInfo) => {
        if (!trackInfo || currentItem() !== item) return;
        state.trackInfo = trackInfo;
        applySubtitle(pickSubtitle(trackInfo), false);
      })
      .catch((error) => reportProblem(`Reading the tracks of ${item.label}`, error));

    const resumePoint = appState.resume[item.path];
    let startAt = 0;
    if (resumePoint && !resumePoint.done && resumePoint.t > 30) {
      // Yanıt beklenir (await); bu sırada video yüklenmeye devam eder
      const answer = await showDialog({
        title: t('Resume playback'),
        text: `${item.label}\n${t('You stopped at {time}.', { time: formatTime(resumePoint.t) })}`,
        buttons: ['Resume', 'Start over'],
      });
      if (answer === 0) startAt = resumePoint.t;
    }
    // Soru açıkken kullanıcı başka videoya geçtiyse bu çağrının işi bitmiştir
    if (currentItem() !== item) return;
    if (startAt > 0) {
      // readyState >= 1: üst veri (süre) yüklendi, konum hemen ayarlanabilir; yüklenmediyse
      // "loadedmetadata" olayı beklenir ({ once: true }: dinleyici bir kez çalışıp kalkar)
      if (video.readyState >= 1) video.currentTime = startAt;
      else
        video.addEventListener(
          'loadedmetadata',
          () => {
            video.currentTime = startAt;
          },
          { once: true },
        );
    }
    playMedia(video, item.label);
    showOsd();
  }

  /**
   * Sarma: sol / sağ ok basılı tutulurken ileri hızlı oynatma ya da geriye adım adım
   * atlama. 250 ms'de bir çalışan bir zamanlayıcı hızı artırır ve geri sarmada konumu
   * küçük adımlarla geri alır.
   * @param {number} direction ileri için 1, geri için -1
   */
  function startScan(direction) {
    state.scanDirection = direction;
    state.scanSpeed = 2;
    // Sarma bitince video eski durumuna (oynuyor / duraklatılmış) döner
    state.wasPlayingBeforeScan = !video.paused;
    state.scanStartedAt = Date.now();
    if (direction > 0) {
      video.playbackRate = 2;
      playMedia(video);
    } else {
      video.pause();
    }
    state.scanTimer = setInterval(() => {
      // Tuş ne kadar uzun tutulursa o kadar hızlı: 2x, iki saniye sonra 4x, dört saniye
      // sonra 8x
      const heldFor = Date.now() - state.scanStartedAt;
      let wantedSpeed = 2;
      if (heldFor > 4000) wantedSpeed = 8;
      else if (heldFor > 2000) wantedSpeed = 4;
      if (wantedSpeed !== state.scanSpeed) {
        state.scanSpeed = wantedSpeed;
        if (direction > 0) video.playbackRate = Math.min(wantedSpeed, 16);
      }
      // Tarayıcılar videoyu geriye doğru oynatamaz (negatif playbackRate desteklenmez);
      // bu yüzden geri sarma bir dizi küçük atlamadır: her 250 ms'de hız x 0.25 saniye
      if (direction < 0)
        video.currentTime = Math.max(0, video.currentTime - state.scanSpeed * 0.25);
      paintOsd();
    }, 250);
    paintOsd();
    showOsd();
  }

  /** Sarmayı bitirir: zamanlayıcıyı durdurur, normal hıza ve önceki oynatma durumuna döner. */
  function stopScan() {
    if (!state.scanSpeed) return;
    clearInterval(state.scanTimer);
    state.scanTimer = 0;
    state.scanSpeed = 0;
    video.playbackRate = state.speed;
    if (state.wasPlayingBeforeScan) playMedia(video);
    paintOsd();
    showOsd();
  }

  /**
   * Videoyu durdurur, kaldığı yeri kaydeder ve alttaki ekrana döner. Ekran yeniden
   * çizilir (rerenderCurrentScreen): böylece bölüm listesindeki izlendi işaretleri
   * localStorage'daki yeni kayda göre hemen güncellenir.
   */
  async function close() {
    if (!state.isOpen) return;
    stopScan();
    if (!state.hasEnded) await saveResume();
    state.isOpen = false;
    playerElement.hidden = true;
    video.pause();
    // Kaynağı bırak: tarayıcı dosyayı okumayı ve bellekte tutmayı bıraksın
    video.removeAttribute('src');
    video.load();
    clearSubtitleTracks();
    closeMenu();
    keyLegend.hidden = true;
    rerenderCurrentScreen();
  }

  /**
   * Oynatıcıyı bir video listesiyle açar.
   * @param {Array<{file: object, path: string, label: string, series: string}>} queue
   *   oynatılacak videolar
   * @param {number} startIndex hangisiyle başlanacağı
   */
  async function open(queue, startIndex) {
    const firstItem = queue[startIndex];
    if (!firstItem) return;
    // "The roast" ayarı: tepki videosu, kutu açılışı, "top 10" gibi adlarda şakacı bir
    // onay sorusu sorulur (örnek alınan Neptune uygulamasından gelen bir espri).
    // \b sözcük sınırı: "reaction" başka bir sözcüğün parçası olarak eşleşmez
    const REACTION_VIDEO = /\b(reaction|reacts?|unboxing|gone wrong|top ?\d+|prank|mukbang)\b/i;
    if (getSetting('roast') && REACTION_VIDEO.test(firstItem.file.name)) {
      const answer = await showDialog({
        title: t('Whistler declines'),
        text: t(
          '"{name}" looks like a reaction video, an unboxing, or a top-ten. Neptune won\'t play those on principle and Whistler inherited the principle.\nPlay it anyway?',
          { name: firstItem.file.name },
        ),
        buttons: ['Play it', 'Fair enough'],
        defaultIndex: 1,
      });
      if (answer !== 0) return;
    }
    // Video açılırken müzik duraklatılır (ikisi üst üste çalmasın)
    musicPlayer.audio.pause();
    state.queue = queue;
    // Yeni bir kuyruk, kayıtlı tercihlerden (ayarlardan) yeniden başlar
    state.rememberedSubtitle = null;
    state.lastSubtitleChoice = null;
    state.isOpen = true;
    playerElement.hidden = false;
    keyLegend.hidden = true;
    // Müzik denetimleri oynatıcının altında gizlenir
    updateNowPlayingBar();
    loadItem(startIndex);
  }

  // ---------------------------------------------------------------- video ve fare olayları

  // "timeupdate" oynatma sırasında saniyede birkaç kez gelir: göstergeyi günceller ve
  // son kayıttan bu yana 5 saniye geçtiyse kaldığı yeri localStorage'a yazar. Sararken
  // kaydedilmez (konum hızla değişiyor, ara konumlar anlamsız)
  video.addEventListener('timeupdate', () => {
    paintOsd();
    const dueForSave = Date.now() - state.lastSavedAt > RESUME_SAVE_INTERVAL_MS;
    if (currentItem() && video.duration && !state.scanSpeed && dueForSave) saveResume();
  });
  video.addEventListener('play', paintOsd);
  video.addEventListener('pause', paintOsd);
  // Video bitince "izlendi" kaydedilir; "Play next episode automatically" ayarı açıksa ve
  // kuyrukta sonraki varsa ona geçilir, yoksa oynatıcı kapanır
  video.addEventListener('ended', async () => {
    state.hasEnded = true;
    await saveResume();
    if (getSetting('autoplayNext') && state.index < state.queue.length - 1)
      loadItem(state.index + 1);
    else close();
  });
  // Oynatma hatası (genellikle tarayıcıda codec yok): nedeni ve çözümü açıklayan bir ileti
  // gösterilir. Kapatırken src kaldırıldığında da "error" gelir; oynatıcı kapalıysa yok sayılır
  video.addEventListener('error', async () => {
    if (!state.isOpen) return;
    const item = currentItem();
    const codec =
      item && item.file.tags && item.file.tags.codec ? ` (${item.file.tags.codec})` : '';
    await showMessage(
      t("Can't play this file"),
      `${item ? item.label : ''}${codec}\n${t('The browser has no decoder for it. H.264 and AV1 play everywhere; HEVC needs the HEVC Video Extension on Windows; 10-bit or older codecs may not play.')}`,
    );
    if (state.index < state.queue.length - 1 && getSetting('autoplayNext'))
      loadItem(state.index + 1);
    else close();
  });

  // Fare hareketi göstergeyi açar; videoya tıklamak oynat / duraklat, çift tıklamak tam
  // ekran yapar; tekerlek ses düzeyini değiştirir. passive: true, tarayıcıya bu dinleyicinin
  // kaydırmayı engellemeyeceğini söyler (daha akıcı kaydırma)
  playerElement.addEventListener('mousemove', showOsd);
  playerElement.addEventListener('click', (event) => {
    // Yalnızca videonun kendisine tıklama sayılır (gösterge düğmeleri değil)
    if (event.target !== video) return;
    togglePlayback();
    showOsd();
  });
  playerElement.addEventListener('dblclick', (event) => {
    if (event.target === video) toggleFullscreen();
  });
  // Tekerlek sesi açar / kısar; ama menünün üzerindeyken listeyi kaydırsın, sesi değil
  playerElement.addEventListener(
    'wheel',
    (event) => {
      if (event.target.closest('#player-menu')) return;
      changeVolume(event.deltaY < 0 ? 5 : -5);
    },
    { passive: true },
  );
  // İlerleme çubuğuna tıklamak o noktaya atlar (tıklamanın çubuktaki oranı x süre)
  selectElement('.osd-bar').addEventListener('click', (event) => {
    const bar = event.currentTarget.getBoundingClientRect();
    if (video.duration)
      video.currentTime = (video.duration * (event.clientX - bar.left)) / bar.width;
    showOsd();
  });
  // Gösterge düğmeleri. stopPropagation: tıklama yukarıdaki oynatıcı öğesine kabarcıklanıp
  // videoyu da duraklatmasın
  selectElement('#osd-subtitles-button').addEventListener('click', (event) => {
    event.stopPropagation();
    openSubtitlesMenu();
  });
  selectElement('#osd-options-button').addEventListener('click', (event) => {
    event.stopPropagation();
    if (state.menu) closeMenu();
    else openMainMenu();
  });
  selectElement('#osd-close-button').addEventListener('click', (event) => {
    event.stopPropagation();
    close();
  });
  // Olay yetkilendirme: menü listesi her değişimde yeniden doldurulur; bu yüzden dinleyen
  // her satır değil, listenin kendisidir
  delegateItemEvents(menuList, {
    onHover: (index) => {
      if (!state.menu || state.menu.focusedIndex === index) return;
      state.menu.focusedIndex = index;
      renderMenu();
    },
    onClick: (index, event) => {
      event.stopPropagation(); // tıklama videoya ulaşıp onu duraklatmamalı
      if (!state.menu) return;
      state.menu.focusedIndex = index;
      activateMenuItem();
    },
  });

  // ---------------------------------------------------------------- tuşlar

  /**
   * Seçenekler menüsü açıkken tuşlar. Her tuş alınır (true döner), böylece hiçbiri
   * videoya ulaşmaz. Yukarı / aşağı döngüsel gezer; Enter / boşluk / sağ seçer;
   * Geri / sol / O / I bir üst menüye döner ya da menüyü kapatır.
   * @param {string} keyName tuşun kısa adı
   * @returns {boolean} her zaman true
   */
  function handleMenuKey(keyName) {
    const menu = state.menu;
    switch (keyName) {
      case 'up':
        menu.focusedIndex = (menu.focusedIndex + menu.items.length - 1) % menu.items.length;
        break;
      case 'down':
        menu.focusedIndex = (menu.focusedIndex + 1) % menu.items.length;
        break;
      case 'enter':
      case 'space':
      case 'right':
        activateMenuItem();
        return true;
      case 'back':
      case 'left':
      case 'o':
      case 'i':
        // Alt menü, vurgu geldiği satırda (Subtitles = 1, Chapters = 2) olacak biçimde ana
        // menüye döner
        if (menu.kind === 'main') closeMenu();
        else openMainMenu(menu.kind === 'subtitles' ? 1 : 2);
        return true;
      default:
        return true;
    }
    renderMenu();
    showOsd();
    return true;
  }

  /**
   * Sol / sağ ok: kısa basış 10 saniye atlar (tuş bırakılınca, handleKeyUp'ta); basılı
   * tutmak sarmayı başlatır. Basılı tutulan tuş, tarayıcının tekrar eden keydown
   * olaylarından (event.repeat) anlaşılır.
   * @param {string} keyName 'left' ya da 'right'
   * @param {KeyboardEvent|{repeat: boolean}} [event] tuş olayı
   */
  function handleSeekKey(keyName, event) {
    if (event && event.repeat) {
      const heldLongEnough =
        state.heldKey === keyName && Date.now() - state.heldSince > HOLD_TO_SCAN_MS;
      if (!state.scanSpeed && heldLongEnough) startScan(keyName === 'right' ? 1 : -1);
      return;
    }
    // İlk basış: hangi tuşun ne zaman basıldığını not et
    state.heldKey = keyName;
    state.heldSince = Date.now();
  }

  /**
   * Oynatıcı açıkken bütün tuşlar buraya gelir (input.js). Menü açıksa tuş menüye gider.
   * Tuşlar: Geri kapatır, Enter / boşluk oynat-duraklat, sol / sağ atla-sar, yukarı / O
   * menü, + / - ses, < / > bölüm, N / P sonraki / önceki video, M sessiz, S / C altyazı,
   * F tam ekran, H tuş açıklaması.
   * @param {string} keyName tuşun kısa adı
   * @param {KeyboardEvent|{repeat: boolean}} [event] tuş olayı
   * @returns {boolean} tuş kullanıldıysa true
   */
  function handleKey(keyName, event) {
    if (state.menu) return handleMenuKey(keyName);
    switch (keyName) {
      // Tuş açıklaması açıksa Geri önce onu kapatır
      case 'back':
        if (!keyLegend.hidden) keyLegend.hidden = true;
        else close();
        return true;
      case 'enter':
      case 'space':
      case 'playpause':
        togglePlayback();
        showOsd();
        return true;
      case 'left':
      case 'right':
        handleSeekKey(keyName, event);
        return true;
      case 'up':
      case 'o':
      case 'i':
        openMainMenu();
        return true;
      case 'down':
        showOsd();
        return true;
      case '+':
      case '=':
        changeVolume(5);
        return true;
      case '-':
      case '_':
        changeVolume(-5);
        return true;
      case '.':
      case '>':
        jumpChapter(1);
        return true;
      case ',':
      case '<':
        jumpChapter(-1);
        return true;
      case 'n':
      case 'next':
      case 'pgdn':
        if (state.index < state.queue.length - 1) {
          saveResume();
          loadItem(state.index + 1);
        }
        return true;
      // Önceki: 5 saniyeden fazla oynadıysa başa sar, değilse önceki videoya geç
      case 'p':
      case 'prev':
      case 'pgup':
        if (video.currentTime > 5) {
          video.currentTime = 0;
        } else if (state.index > 0) {
          saveResume();
          loadItem(state.index - 1);
        }
        return true;
      case 'm':
        video.muted = !video.muted;
        showToast(t(video.muted ? 'Muted' : 'Sound on'), 800);
        return true;
      case 's':
      case 'c':
        cycleSubtitles();
        return true;
      case 'f':
        toggleFullscreen();
        return true;
      case 'h':
        keyLegend.hidden = !keyLegend.hidden;
        showOsd();
        return true;
      case 'stop':
        close();
        return true;
      default:
        return false;
    }
  }

  /**
   * Sol / sağ oku bırakmak sarmayı bitirir ya da kısa basışı 10 saniyelik atlamayla
   * tamamlar.
   * @param {string} keyName bırakılan tuşun kısa adı
   */
  function handleKeyUp(keyName) {
    if (keyName !== 'left' && keyName !== 'right') return;
    if (state.scanSpeed) {
      stopScan();
    } else if (state.heldKey === keyName) {
      const step = keyName === 'right' ? SEEK_STEP_SECONDS : -SEEK_STEP_SECONDS;
      video.currentTime = clamp(video.currentTime + step, 0, video.duration || 0);
      showOsd();
      paintOsd();
    }
    state.heldKey = null;
  }

  // Dışarıya açılan arayüz
  return { isOpen: () => state.isOpen, open, close, handleKey, handleKeyUp };
})();
