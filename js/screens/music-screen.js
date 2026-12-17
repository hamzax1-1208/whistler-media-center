'use strict';
/* music-screen.js — "My Music" (Müziğim) ve ona bağlı müzik ekranları.

   Müzik dosyalarının içindeki etiketlerden (ID3 / Vorbis / MP4: parça adı, sanatçı, albüm,
   yıl, tür, kapak) dört görünüm kurulur: Albums (albümler), Artists (sanatçılar), Songs
   (şarkılar) ve Genres (türler). Ayrıca şu ekranlar burada üretilir:
     - albüm ekranı (parça listesi + büyük kapak),
     - sanatçı ekranı (sanatçının albümleri, eskiden yeniye),
     - şarkı listesi ekranı (bir tür için),
     - kuyruk (queue) ekranı,
     - "şu an çalıyor" (now playing) ekranı: kapak, süre çubuğu, spektrum görselleştiricisi
       ve çalma komutları. */

/**
 * Bir parça listesini çalmaya başlar ve "şu an çalıyor" ekranını açar.
 * @param {object[]} tracks parçalar
 * @param {number} [startIndex] ilk çalınacak parçanın sırası
 * @param {boolean} [shuffled] karışık çal
 */
function playTracks(tracks, startIndex = 0, shuffled = false) {
  if (tracks.length === 0) return;
  musicPlayer.playQueue(tracks, startIndex, shuffled);
  openScreen(createNowPlayingScreen());
}

/**
 * Bir parça şu an çalan parça mı? Satırlardaki "çalıyor" çubuklarını göstermek için.
 * Nesneler değil yollar karşılaştırılır: aynı dosya farklı listelerde farklı nesne olabilir.
 * @param {object} track parça
 * @returns {boolean} çalan parçaysa true
 */
function isCurrentTrack(track) {
  const current = musicPlayer.currentTrack();
  return Boolean(current && current.path === track.path);
}

/**
 * Parçaları albümlere gruplar. Albüm adı ve albüm sanatçısı aynı olan iki parça aynı
 * albüme aittir (yalnızca albüm adı yetmez: iki farklı sanatçının "Greatest Hits"i olabilir).
 * @param {object[]} tracks parçalar
 * @returns {Array<{ title: string, artist: string, year: string, tracks: object[],
 *   coverFile: object|null, mtime: number }>} albümler
 */
function groupIntoAlbums(tracks) {
  const albumsByKey = new Map();
  for (const track of tracks) {
    // Anahtar küçük harfle kurulur: "Abbey Road" ve "abbey road" aynı albüm sayılır
    const albumKey = `${track.albumArtist}|${track.album}`.toLowerCase();
    if (!albumsByKey.has(albumKey)) {
      albumsByKey.set(albumKey, {
        title: track.album,
        artist: track.albumArtist,
        year: track.year,
        tracks: [],
        coverFile: null, // albümün kapak resmi taşıyan ilk dosyası
        mtime: 0,
      });
    }
    const album = albumsByKey.get(albumKey);
    album.tracks.push(track);
    if (!album.coverFile && track.hasCover) album.coverFile = track.file;
    album.mtime = Math.max(album.mtime, track.mtime);
  }
  const albums = [...albumsByKey.values()];
  // Her albümün parçalarını disk numarasına, sonra parça numarasına (numarasızlar sona),
  // sonra dosya adına göre sırala
  for (const album of albums) {
    album.tracks.sort(
      (first, second) =>
        first.discNumber - second.discNumber ||
        (first.trackNumber ?? Infinity) - (second.trackNumber ?? Infinity) ||
        naturalCompare(first.name, second.name),
    );
  }
  return albums;
}

/**
 * Nesneleri bir ada göre gruplar; büyük / küçük harf farkı yok sayılır. Sanatçılar ve
 * türler için kullanılır (ör. albümleri sanatçı adına, parçaları tür adına göre).
 * @param {object[]} things gruplanacak nesneler
 * @param {(thing: object) => string} nameOf bir nesnenin grup adını veren fonksiyon
 * @returns {Array<{ name: string, members: object[] }>} ada göre sıralı gruplar
 */
function groupByName(things, nameOf) {
  const groups = new Map();
  for (const thing of things) {
    const name = nameOf(thing);
    const key = name.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name, members: [] });
    groups.get(key).members.push(thing);
  }
  return [...groups.values()].sort((first, second) => naturalCompare(first.name, second.name));
}

/**
 * Bir albüm için kutucuk tanımı kurar; resmi dosyalara gömülü kapaktır. thumb bir
 * fonksiyondur: kapak yalnızca kutucuk ekranda görününce okunur (tembel yükleme).
 * @param {object} album albüm
 * @returns {object} kutucuk tanımı
 */
function createAlbumTile(album) {
  const yearNote = album.year ? ` · ${album.year}` : '';
  return {
    label: album.title,
    kind: 'album',
    thumb: album.coverFile ? () => mediaSource.coverUrl(album.coverFile) : null,
    title: [album.title, `${album.artist}${yearNote} · ${pluralize(album.tracks.length, 'song')}`],
    run: () => openScreen(createAlbumScreen(album)),
  };
}

/**
 * Bir şarkı için satır tanımı kurar.
 * @param {object} track parça
 * @param {object[]} playlist parçanın ait olduğu liste; satır seçilince çalma bu listede,
 *   bu parçadan başlar
 * @returns {object} satır tanımı
 */
function createSongRow(track, playlist) {
  return {
    label: track.title,
    sub: track.artist,
    kind: 'audio',
    meta: track.duration ? formatTime(track.duration) : '',
    title: [track.title, `${track.artist} · ${track.album}`],
    isPlaying: () => isCurrentTrack(track), // satır her çizildiğinde yeniden okunur
    run: () => playTracks(playlist, playlist.indexOf(track)),
  };
}

/**
 * "My Music" ekranını oluşturur. Ekran önce "yükleniyor" iletisiyle açılır; klasörler
 * taranıp etiketler okununca doldurulur.
 * @returns {object} My Music ekranı
 */
function createMusicScreen() {
  // Müzik kütüphanesinin kökleri (localStorage'dan yüklenen durumdan)
  const roots = appState.roots.music || [];
  const NOTHING_FOUND = t(
    'Unable to view your music. Either the folders contain no audio files, or they could not be read.',
  );
  let tracks = []; // bütün parçalar
  let albums = []; // parçalardan kurulan albümler
  let view = 'albums'; // görünüm: 'albums', 'artists', 'songs' ya da 'genres'

  const screen = createBrowseScreen({
    watermark: 'music',
    sectionLabel: t('MY MUSIC'),
    title: [t('My Music'), ''],
    view: 'tiles',
    modes: [],
    searchable: true,
    loading: t('Looking through your music folders'),
  });

  // Görünüm seçeneği için fonksiyon üreten fonksiyon (closure)
  const selectView = (newView) => () => {
    view = newView;
    showItems();
  };
  // Soldaki seçenekler: dört görünüm, "hepsini karışık çal" ve "Add a folder…"
  const buildModes = () =>
    withAddFolderMode(
      [
        { label: t('Albums'), isOn: view === 'albums', run: selectView('albums') },
        { label: t('Artists'), isOn: view === 'artists', run: selectView('artists') },
        { label: t('Songs'), isOn: view === 'songs', run: selectView('songs') },
        { label: t('Genres'), isOn: view === 'genres', run: selectView('genres') },
        { label: t('Shuffle all'), run: () => playTracks(tracks, 0, true) },
      ],
      addFolder,
      roots.length === 0,
    );

  // Sanatçı kutucuğu: resmi, sanatçının kapağı olan ilk albümünün kapağıdır
  const createArtistTile = (artist) => {
    const albumWithCover = artist.members.find((album) => album.coverFile);
    return {
      label: artist.name,
      kind: 'album',
      thumb: albumWithCover ? () => mediaSource.coverUrl(albumWithCover.coverFile) : null,
      title: [artist.name, pluralize(artist.members.length, 'album')],
      run: () => openScreen(createArtistScreen(artist.name, artist.members)),
    };
  };
  // Tür satırı: sağda o türdeki şarkı sayısı
  const createGenreRow = (genre) => ({
    label: genre.name,
    kind: 'audio',
    meta: String(genre.members.length),
    title: [genre.name, pluralize(genre.members.length, 'song')],
    run: () => openScreen(createSongListScreen(genre.name, genre.members)),
  });

  /**
   * Seçili görünüme göre öğeleri kurar ve ekranı tek bir updateSpec çağrısıyla günceller.
   * Albümler ve sanatçılar kutucuk, şarkılar ve türler satır olarak gösterilir.
   */
  function showItems() {
    if (roots.length === 0) return;
    const changes = { modes: buildModes(), empty: NOTHING_FOUND };
    switch (view) {
      // Sanatçılar: albümleri albüm sanatçısına göre grupla
      case 'artists':
        changes.view = 'tiles';
        changes.items = groupByName(albums, (album) => album.artist).map(createArtistTile);
        break;
      case 'songs': {
        const songs = tracks
          .slice()
          .sort((first, second) => naturalCompare(first.title, second.title));
        changes.view = 'rows';
        changes.items = songs.map((track) => createSongRow(track, songs));
        break;
      }
      case 'genres':
        changes.view = 'rows';
        changes.items = groupByName(tracks, (track) => track.genre).map(createGenreRow);
        break;
      default:
        changes.view = 'tiles';
        changes.items = albums
          .slice()
          .sort((first, second) => naturalCompare(first.title, second.title))
          .map(createAlbumTile);
        break;
    }
    screen.updateSpec(changes);
  }

  /**
   * Kütüphaneyi yükler: klasörleri tarar, her dosyanın etiketlerini okur (IndexedDB'de
   * önbellekli), parçaları ve albümleri kurar, durum satırını yazar ve öğeleri gösterir.
   */
  async function loadLibrary() {
    if (roots.length === 0) {
      screen.updateSpec({
        loading: null,
        empty: describeMissingRoots('Music'),
        modes: buildModes(),
      });
      return;
    }
    const files = await scanRoots(roots, ['audio']);
    await mediaSource.loadTags(files, (doneCount, totalCount) => {
      // Etiket okumak işin yavaş kısmıdır (her dosyanın başı okunur); bu yüzden ilerleme
      // "Reading tags — 25 of 300" gibi gösterilir. Ekran değiştiyse yazılmaz.
      const loadingNote = screen.element && selectElement('.loading-note', screen.element);
      if (currentScreen === screen && loadingNote) {
        loadingNote.textContent = t('Reading tags — {done} of {total}', {
          done: doneCount,
          total: totalCount,
        });
      }
    });
    tracks = files.map(trackFromFile);
    albums = groupIntoAlbums(tracks);
    screen.updateSpec({
      loading: null,
      status: `${pluralize(tracks.length, 'song')} · ${pluralize(albums.length, 'album')}`,
    });
    showItems();
  }

  // Çalan parça değişince yalnızca şarkı görünümünde satırlar yeniden boyanır
  // ("çalıyor" çubukları doğru satıra taşınsın)
  screen.onTrackChange = () => {
    if (view === 'songs') screen.repaintItems();
  };

  /**
   * Yükleme başarısız olursa boş ekran yerine anlaşılır bir hata iletisi gösterir.
   * @param {Error} error oluşan hata
   */
  function showLoadProblem(error) {
    reportProblem('Loading My Music', error);
    screen.updateSpec({
      loading: null,
      empty: { title: t('Your music could not be read.'), hint: error.message },
    });
  }

  /** Bu kütüphane için yeni bir klasör ister (Create) ve kütüphaneyi yeniden okur. */
  async function addFolder() {
    if (!mediaSource.local) {
      openScreen(createComputerScreen()); // sunucu kipinde klasör sürücülerden seçilir
      return;
    }
    if (!(await pickFolderIntoLibraries('music'))) return;
    screen.updateSpec({ loading: t('Looking through your music folders'), items: [] });
    await loadLibrary().catch(showLoadProblem);
  }

  // Ekran hemen döndürülür, kütüphane arka planda yüklenir
  loadLibrary().catch(showLoadProblem);
  return screen;
}

/**
 * Bir albümün parça listesi ekranı.
 * @param {object} album albüm
 * @returns {object} ekran nesnesi
 */
function createAlbumScreen(album) {
  const screen = createBrowseScreen({
    watermark: 'music',
    sectionLabel: album.artist,
    title: [album.title, album.artist],
    view: 'rows',
    numbered: true,
    modes: [
      { label: t('Play album'), run: () => playTracks(album.tracks) },
      { label: t('Shuffle album'), run: () => playTracks(album.tracks, 0, true) },
      {
        // Kuyruğa ekle: hiçbir şey çalmıyorsa doğrudan çalmaya başla
        label: t('Add to queue'),
        run: () => {
          if (musicPlayer.playback.queue.length === 0) {
            playTracks(album.tracks);
          } else {
            musicPlayer.addToQueue(album.tracks);
            showToast(t('Queued {songs}', { songs: pluralize(album.tracks.length, 'song') }));
          }
        },
      },
    ],
    // Şarkı satırlarını kopyala ve albüme özgü alanları değiştir: numara etiketteki parça
    // numarası (yoksa sıra), sanatçı alt satırı yok (sanatçı zaten başlıkta yazıyor)
    items: album.tracks.map((track, index) => ({
      ...createSongRow(track, album.tracks),
      number: track.trackNumber ?? index + 1,
      sub: null,
    })),
  });

  // Kapak varsa arka planda oku ve ekranın büyük arka plan resmi (hero) olarak göster
  if (album.coverFile) {
    mediaSource
      .coverUrl(album.coverFile)
      .then((coverUrl) => {
        if (!coverUrl) return;
        screen.spec.heroUrl = coverUrl;
        screen.paint();
      })
      .catch((error) => reportProblem(`Reading the cover of ${album.title}`, error));
  }
  screen.onTrackChange = () => screen.repaintItems(); // "çalıyor" çubuklarını taşır
  return screen;
}

/**
 * Bir sanatçının albümleri ekranı; albümler eskiden yeniye sıralanır.
 * @param {string} artistName sanatçının adı
 * @param {object[]} artistAlbums sanatçının albümleri
 * @returns {object} ekran nesnesi
 */
function createArtistScreen(artistName, artistAlbums) {
  // flatMap: albümlerin parça dizilerini tek bir düz diziye birleştirir
  const allTracks = () => artistAlbums.flatMap((album) => album.tracks);
  // Yılı bilinmeyen albümler "9999" sayılarak sona gider; aynı yıldakiler ada göre
  const byYearThenTitle = (first, second) =>
    (first.year || '9999').localeCompare(second.year || '9999') ||
    naturalCompare(first.title, second.title);
  return createBrowseScreen({
    watermark: 'music',
    sectionLabel: t('ARTISTS'),
    title: [artistName, pluralize(artistAlbums.length, 'album')],
    view: 'tiles',
    modes: [
      { label: t('Play all'), run: () => playTracks(allTracks()) },
      { label: t('Shuffle all'), run: () => playTracks(allTracks(), 0, true) },
    ],
    items: artistAlbums.slice().sort(byYearThenTitle).map(createAlbumTile),
  });
}

/**
 * Düz bir şarkı listesi ekranı; bir türün şarkıları için kullanılır.
 * @param {string} listName listenin adı (tür adı)
 * @param {object[]} tracks şarkılar
 * @returns {object} ekran nesnesi
 */
function createSongListScreen(listName, tracks) {
  const songs = tracks.slice().sort((first, second) => naturalCompare(first.title, second.title));
  const screen = createBrowseScreen({
    watermark: 'music',
    sectionLabel: t('GENRES'),
    title: [listName, pluralize(songs.length, 'song')],
    view: 'rows',
    modes: [
      { label: t('Play all'), run: () => playTracks(songs) },
      { label: t('Shuffle'), run: () => playTracks(songs, 0, true) },
    ],
    items: songs.map((track) => createSongRow(track, songs)),
  });
  screen.onTrackChange = () => screen.repaintItems(); // "çalıyor" çubuklarını taşır
  return screen;
}

/**
 * Kuyruk ekranı: çalınmak üzere sıraya konanlar, sırasıyla.
 * @returns {object} ekran nesnesi
 */
function createQueueScreen() {
  const queue = musicPlayer.playback.queue;
  const screen = createBrowseScreen({
    watermark: 'music',
    sectionLabel: t('NOW PLAYING'),
    title: [t('Queue'), pluralize(queue.length, 'song')],
    view: 'rows',
    numbered: true,
    modes: [
      {
        label: t('Clear queue'),
        run: () => {
          musicPlayer.stop();
          goBack();
        },
      },
    ],
    // Kuyruktaki bir satır seçilince o parçaya atlanır ve "şu an çalıyor" ekranına dönülür
    items: queue.map((track, index) => ({
      ...createSongRow(track, queue),
      number: index + 1,
      run: () => {
        musicPlayer.playQueue(queue, index, false);
        goBack();
      },
    })),
  });
  screen.onTrackChange = () => screen.repaintItems(); // "çalıyor" çubuklarını taşır
  return screen;
}

/**
 * "Şu an çalıyor" ekranı: kapak, parça adı, süre çubuğu, spektrum ve çalma komutları.
 * Bu ekran ortak gezinme şablonunu (createBrowseScreen) kullanmaz; kendi ekran nesnesini
 * (render, handleKey, leave, onTrackChange) doğrudan kurar, çünkü düzeni farklıdır.
 * @returns {object} ekran nesnesi
 */
function createNowPlayingScreen() {
  const SPECTRUM_BARS = 40; // görselleştiricideki çubuk sayısı
  // isNowPlaying: music-player.js bu ekrandayken küçük "şu an çalıyor" kutusunu gizler
  const screen = { isNowPlaying: true, modeIndex: 0, animationFrame: 0, element: null };

  /**
   * Komut listesini o anki çalma durumuna göre kurar (Play / Pause yazısı, karışık ve
   * tekrar işaretleri, görselleştirici ayarı).
   * @returns {object[]} komutlar ({ label, run, isOn })
   */
  const buildModes = () => {
    // Nesne yıkımı: shuffle alanı isShuffled adıyla alınır
    const { shuffle: isShuffled, repeat } = musicPlayer.playback;
    // Tekrar kipine göre etiket: "Repeat", "Repeat all" ya da "Repeat one" (her biri sözlükte)
    const repeatLabel = { off: 'Repeat', all: 'Repeat all', one: 'Repeat one' }[repeat];
    return [
      {
        label: t(musicPlayer.audio.paused ? 'Play' : 'Pause'),
        run: () => musicPlayer.togglePlayback(),
      },
      { label: t('View queue'), run: () => openScreen(createQueueScreen()) },
      { label: t('Shuffle'), isOn: isShuffled, run: () => musicPlayer.setShuffle(!isShuffled) },
      {
        label: t(repeatLabel),
        isOn: repeat !== 'off',
        run: () => musicPlayer.cycleRepeat(),
      },
      {
        // Görselleştirici ayarı tersine çevrilip hemen localStorage'a kaydedilir (Update)
        label: t('Visualizer'),
        isOn: getSetting('visualizer'),
        run: () => saveSettings({ visualizer: !getSetting('visualizer') }),
      },
      {
        label: t('Stop'),
        run: () => {
          musicPlayer.stop();
          goBack();
        },
      },
    ];
  };

  /** Klavye vurgusunu seçili komuta taşır (yalnızca sınıflar değişir, DOM yeniden kurulmaz). */
  function paint() {
    screen.element.querySelectorAll('.mode-item').forEach((modeItem, index) => {
      modeItem.classList.toggle('is-focused', index === screen.modeIndex);
    });
  }

  /**
   * Bir komutu çalıştırır ve ekranı yeniden çizer; komutların çoğu bir etiketi ya da bir
   * işareti değiştirir. Komut başka bir ekran açtıysa (ör. View queue) yeniden çizilmez.
   * @param {object} mode çalıştırılacak komut
   */
  function runMode(mode) {
    mode.run();
    if (currentScreen === screen) screen.render();
  }

  /**
   * Süreyi, ilerleme çubuğunu ve spektrumu çizer; her ekran karesinde yeniden çağrılır.
   * Ekran DOM'dan çıkarıldıysa (isConnected false) döngü kendiliğinden durur.
   */
  function drawFrame() {
    if (!screen.element || !screen.element.isConnected) return;
    const audio = musicPlayer.audio;
    const canvas = selectElement('.now-playing-spectrum', screen.element);
    const context = canvas.getContext('2d');
    // "1:23 / 4:56"; süre henüz bilinmiyorsa yalnızca geçen süre
    const total = audio.duration ? ` / ${formatTime(audio.duration)}` : '';
    selectElement('.time-value', screen.element).textContent =
      formatTime(audio.currentTime) + total;
    // İlerleme çubuğunun dolu kısmı yüzde olarak genişlik ayarlanarak çizilir
    const progress = audio.duration ? (audio.currentTime / audio.duration) * 100 : 0;
    selectElement('.now-playing-fill', screen.element).style.width = `${progress}%`;

    context.clearRect(0, 0, canvas.width, canvas.height);
    if (getSetting('visualizer')) {
      const levels = musicPlayer.readSpectrum(SPECTRUM_BARS);
      const barWidth = canvas.width / SPECTRUM_BARS;
      // Temanın vurgu rengi CSS değişkeninden (--green) okunur; böylece çubuk başlıkları
      // her temada o temanın rengini alır
      const accentColor =
        getComputedStyle(document.body).getPropertyValue('--green').trim() || '#B6EE6C';
      for (let bar = 0; bar < SPECTRUM_BARS; bar++) {
        const level = levels ? levels[bar] : 0;
        const barHeight = levels ? level * (canvas.height - 4) : 2;
        const left = bar * barWidth + 2;
        // Çubuk ne kadar yüksekse o kadar opak (saydamlık 0.35 ile 0.90 arası)
        context.fillStyle = `rgba(255, 255, 255, ${0.35 + level * 0.55})`;
        context.fillRect(left, canvas.height - barHeight, barWidth - 4, barHeight);
        context.fillStyle = accentColor; // çubuğun üstünde temanın vurgu renginde bir başlık
        context.fillRect(left, canvas.height - barHeight - 2, barWidth - 4, 2);
      }
    }
    screen.animationFrame = requestAnimationFrame(drawFrame);
  }

  /**
   * Ekranı baştan kurar: index.html'deki "now-playing-template" şablonu kopyalanır,
   * parça bilgileri ve komutlar yazılır, olay dinleyicileri bağlanır, sayfaya yerleştirilir
   * ve çizim döngüsü başlatılır.
   */
  screen.render = () => {
    const track = musicPlayer.currentTrack();
    const element = cloneTemplate('now-playing-template');
    screen.element = element;
    setCasedText(selectElement('.title-main', element), track ? track.title : t('Nothing playing'));
    selectElement('.title-sub', element).textContent = track
      ? `${track.artist} · ${track.album}`
      : '';

    // Komut listesi: her komut için "mode-template" şablonundan bir satır
    const modeList = selectElement('.mode-list', element);
    const modes = buildModes();
    screen.modeIndex = clamp(screen.modeIndex, 0, modes.length - 1);
    modes.forEach((mode, index) => {
      const modeItem = cloneTemplate('mode-template');
      selectElement('.mode-label', modeItem).textContent = mode.label;
      // Açık / kapalı durumu olan komutlarda yandaki nokta görünür ve durumu gösterir
      if (mode.isOn !== undefined) {
        const dot = selectElement('.mode-dot', modeItem);
        dot.hidden = false;
        dot.classList.toggle('is-on', Boolean(mode.isOn));
      }
      modeItem.dataset.index = String(index);
      modeList.appendChild(modeItem);
    });
    // Olay yetkilendirme: listeye bağlı tek bir dinleyici çifti bütün komutlara hizmet eder
    delegateItemEvents(modeList, {
      onHover: (index) => {
        if (screen.modeIndex === index) return;
        screen.modeIndex = index;
        paint();
      },
      onClick: (index) => {
        screen.modeIndex = index;
        runMode(modes[index]);
      },
    });

    // Kapak resmi; yoksa ya da yüklenemezse yerine bir disk simgesi gösterilir
    const cover = selectElement('.now-playing-cover', element);
    const glyph = selectElement('.now-playing-glyph', element);
    setIcon(glyph, 'disc');
    cover.addEventListener('error', () => {
      cover.hidden = true;
      glyph.hidden = false;
    });
    if (track && track.coverUrl) {
      cover.src = track.coverUrl;
      cover.alt = t('Cover of {name}', { name: track.album });
      cover.hidden = false;
      glyph.hidden = true;
      // Kapak, CSS değişkeni (--hero) olarak verilir: CSS onu bulanık arka plan yapar
      element.style.setProperty('--hero', `url("${track.coverUrl}")`);
    }
    const yearNote = track && track.year ? ` · ${track.year}` : '';
    selectElement('.track-title', element).textContent = track ? track.title : '';
    selectElement('.track-artist', element).textContent = track ? `${track.artist}${yearNote}` : '';

    // İlerleme çubuğuna tıklamak o noktaya atlar: tıklamanın çubuğun solundan uzaklığı
    // çubuğun genişliğine bölünür (0-1 arası oran) ve parçanın süresiyle çarpılır
    const progressBar = selectElement('.now-playing-bar', element);
    progressBar.addEventListener('click', (event) => {
      const bar = progressBar.getBoundingClientRect();
      const audio = musicPlayer.audio;
      if (audio.duration)
        audio.currentTime = (audio.duration * (event.clientX - bar.left)) / bar.width;
    });

    // Sayfaya yerleştir, vurguyu çiz; önceki çizim döngüsünü durdurup yenisini başlat
    // (iki döngü aynı anda çalışmasın)
    mountScreen(element);
    paint();
    cancelAnimationFrame(screen.animationFrame);
    drawFrame();
  };

  /**
   * Bu ekranın tuşları: yukarı / aşağı komutlar arasında gezer, Enter komutu çalıştırır,
   * boşluk oynat / duraklat, sağ / N sonraki, sol / P önceki parça, Geri önceki ekran.
   * @param {string} keyName tuşun kısa adı
   * @returns {boolean} tuş kullanıldıysa true
   */
  screen.handleKey = (keyName) => {
    const modes = buildModes();
    switch (keyName) {
      case 'up':
        screen.modeIndex = Math.max(0, screen.modeIndex - 1);
        break;
      case 'down':
        screen.modeIndex = Math.min(modes.length - 1, screen.modeIndex + 1);
        break;
      case 'enter':
        runMode(modes[screen.modeIndex]);
        return true;
      case 'space':
        musicPlayer.togglePlayback();
        screen.render();
        return true;
      case 'right':
      case 'n':
        musicPlayer.next();
        return true;
      case 'left':
      case 'p':
        musicPlayer.previous();
        return true;
      case 'back':
        goBack();
        return true;
      default:
        return false;
    }
    paint();
    return true;
  };

  // Ekrandan çıkılınca çizim döngüsünü durdur (işlemci boşuna çalışmasın)
  screen.leave = () => cancelAnimationFrame(screen.animationFrame);
  // Parça değişince ekranı yeni parçayla baştan kur
  screen.onTrackChange = () => screen.render();
  return screen;
}
