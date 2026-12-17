/* parsers.js — uygulamanın anladığı dosya biçimlerinin okuyucuları. Hem sayfa hem de
   isteğe bağlı Node sunucusu (server.js) aynı dosyayı kullanır:
     - ID3 etiketleri (MP3) ve MP3 süresi,
     - FLAC (Vorbis yorumları ve gömülü resim),
     - MP4 / M4A (iTunes tarzı etiketler, süre, çözünürlük),
     - Matroska (MKV, WebM): parçalar, bölümler, ekler ve altyazı ayıklama,
     - SRT / ASS / SSA altyazı dosyalarının WebVTT'ye çevrilmesi ve metin kodlamasının
       (UTF-8, UTF-16, Windows-1254 Türkçe ...) tahmin edilmesi.

   Her şey bir Reader üzerinden okunur (istendiğinde getirilen bir bayt penceresi); böylece
   aynı kod sayfada bir File nesnesi, sunucuda bir dosya tanıtıcısı üzerinde çalışır.
   Hiçbir dış kütüphane kullanılmaz: biçimler, belirtimlerindeki bayt düzenine göre elle
   çözülür.

   Adlar hakkında bir not: bu dosya, biçim belirtimlerinin bayt düzenlerini izler; orada
   kısa adlar gelenektir (b = baytlar, o = konum / offset, u32 = işaretsiz 32 bit tam sayı,
   le = little-endian, yani düşük bayt önce). Dışarıya açılan fonksiyonlar dosyanın
   sonunda listelenir.                                                                    */

// UMD (Universal Module Definition) kalıbı: dosya Node'da require() ile bir modül olarak
// (module.exports), tarayıcıda ise klasik <script> ile global bir değişken (Parsers) olarak
// yüklenebilir. root tarayıcıda self (window), Node'da this'tir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Parsers = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ------------------------------------------------------------------ bayt yardımcıları
  // Bir metin kodlaması için TextDecoder oluşturur; tarayıcı kodlamayı tanımıyorsa UTF-8
  const dec = (enc) => {
    try {
      return new TextDecoder(enc);
    } catch {
      return new TextDecoder('utf-8');
    }
  };
  // Sık kullanılan çözücüler bir kez oluşturulur
  const dLatin = dec('latin1'),
    dUtf8 = dec('utf-8'),
    dU16le = dec('utf-16le'),
    dU16be = dec('utf-16be');
  // Bir bayt aralığını [s, e) metne çevirir (subarray kopya oluşturmaz, yalnızca görünüm)
  const latin1 = (b, s = 0, e = b.length) => dLatin.decode(b.subarray(s, e));
  const utf8 = (b, s = 0, e = b.length) => dUtf8.decode(b.subarray(s, e));
  // Büyük-endian (big-endian: yüksek bayt önce) işaretsiz tam sayılar. u32'deki ">>> 0",
  // 24 bit kaydırma sonucu işaretli (eksi) çıkmasın diye sayıyı işaretsize çevirir
  const u16 = (b, o) => (b[o] << 8) | b[o + 1];
  const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
  // 64 bit: JavaScript'in bit işlemleri 32 bittir, bu yüzden iki yarı çarpma ile birleşir
  // (2^32 = 4294967296). 2^53'e kadar kesin sonuç verir; dosya boyutları için yeterli
  const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
  // Küçük-endian (little-endian) 32 bit: FLAC'ın Vorbis yorumlarında kullanılır
  const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216;
  // Kayan noktalı sayılar (Matroska süresi): DataView varsayılan olarak big-endian okur
  const f32 = (b, o) => new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0);
  const f64 = (b, o) => new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0);
  // Herhangi uzunlukta big-endian işaretsiz tam sayı (Matroska öğeleri 1-8 bayt olabilir)
  const uintOf = (b) => {
    let v = 0;
    for (let i = 0; i < b.length; i++) v = v * 256 + b[i];
    return v;
  };
  // ID3v2 "synchsafe" tam sayı: her baytın yalnızca alt 7 biti kullanılır (üst bit hep 0),
  // böylece etiket içinde yanlışlıkla MP3 eşleme deseni (0xFF 0xE0) oluşmaz. 4 x 7 = 28 bit
  const synchsafe = (b, o) =>
    ((b[o] & 0x7f) << 21) |
    ((b[o + 1] & 0x7f) << 14) |
    ((b[o + 2] & 0x7f) << 7) |
    (b[o + 3] & 0x7f);

  // ------------------------------------------------------------------ medya türleri
  // Uzantı -> MIME türü, türlere göre gruplanmış. Bir dosyanın türü uzantısından anlaşılır
  // (içi açılmadan; binlerce dosyalık taramada hızlıdır)
  const KINDS = {
    video: {
      mp4: 'video/mp4',
      m4v: 'video/mp4',
      mkv: 'video/x-matroska',
      webm: 'video/webm',
      mov: 'video/quicktime',
      avi: 'video/x-msvideo',
      wmv: 'video/x-ms-wmv',
      ts: 'video/mp2t',
      ogv: 'video/ogg',
      '3gp': 'video/3gpp',
    },
    audio: {
      mp3: 'audio/mpeg',
      flac: 'audio/flac',
      m4a: 'audio/mp4',
      aac: 'audio/aac',
      ogg: 'audio/ogg',
      opus: 'audio/ogg',
      wav: 'audio/wav',
      wma: 'audio/x-ms-wma',
      oga: 'audio/ogg',
    },
    image: {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      gif: 'image/gif',
      webp: 'image/webp',
      bmp: 'image/bmp',
      avif: 'image/avif',
      jfif: 'image/jpeg',
    },
    subs: { srt: 'text/plain', vtt: 'text/vtt', ass: 'text/plain', ssa: 'text/plain' },
  };
  // Dosya adının uzantısı, küçük harfle ("Film.MKV" -> "mkv"); uzantı yoksa boş metin
  const extOf = (name) => {
    const m = /\.([a-z0-9]+)$/i.exec(name);
    return m ? m[1].toLowerCase() : '';
  };
  // Dosyanın türü: 'video', 'audio', 'image', 'subs' ya da tanınmıyorsa 'file'
  const kindOf = (name) => {
    const e = extOf(name);
    for (const k of Object.keys(KINDS)) if (KINDS[k][e]) return k;
    return 'file';
  };
  // Dosyanın MIME türü (sunucu Content-Type başlığında kullanır); bilinmiyorsa genel ikili tür
  const mimeOf = (name) => {
    const e = extOf(name);
    for (const k of Object.keys(KINDS)) if (KINDS[k][e]) return KINDS[k][e];
    return 'application/octet-stream';
  };
  // Bir klasörün kapak resmi sayılan dosya adları (müzik albümlerinde yaygın gelenekler)
  const COVER_NAMES = [
    'cover.jpg',
    'cover.png',
    'folder.jpg',
    'folder.png',
    'album.jpg',
    'front.jpg',
    'albumart.jpg',
    'cover.jpeg',
  ];

  // ------------------------------------------------------------------ Reader (okuyucu)
  // readFn(konum, uzunluk) -> Promise<Uint8Array>. Okuyucu bir "pencere" (önbellek) tutar:
  // başlıkları adım adım dolaşırken her küçük okuma için kaynağa (diske / dosyaya) gidilmez.
  class Reader {
    /**
     * @param {(pos: number, len: number) => Promise<Uint8Array>} readFn bayt okuyan fonksiyon
     * @param {number} size dosyanın boyutu (bayt)
     * @param {number} [win] pencere boyutu; varsayılan 4 MB (4 << 20 = 4 x 2^20)
     */
    constructor(readFn, size, win) {
      this.readFn = readFn;
      this.size = size;
      this.win = win || 4 << 20;
      this.wStart = 0; // pencerenin dosyadaki başlangıcı
      this.w = new Uint8Array(0); // pencerenin baytları
    }
    /**
     * [pos, pos + len) aralığındaki baytları verir. Aralık pencerenin dışındaysa pos'tan
     * başlayan yeni bir pencere okunur (en az win, gerekirse len kadar).
     * @param {number} pos konum
     * @param {number} len uzunluk
     * @returns {Promise<Uint8Array|null>} baytlar; konum dosyanın dışındaysa null
     */
    async bytes(pos, len) {
      if (pos >= this.size || pos < 0) return null;
      // Dosyanın sonunu aşan istek kısaltılır
      len = Math.min(len, this.size - pos);
      if (pos < this.wStart || pos + len > this.wStart + this.w.length) {
        const n = Math.min(Math.max(this.win, len), this.size - pos);
        this.w = await this.readFn(pos, n);
        this.wStart = pos;
      }
      return this.w.subarray(pos - this.wStart, pos - this.wStart + len);
    }
  }

  // ------------------------------------------------------------------ ID3v2 (2.2 / 2.3 / 2.4)
  // MP3 dosyalarının başındaki etiket bloğu. Yapı: 10 baytlık başlık ("ID3", sürüm, bayraklar,
  // synchsafe boyut), ardından çerçeveler (frame). Her çerçevenin 4 harfli bir kimliği vardır
  // (2.2'de 3 harf): TIT2 = başlık, TPE1 = sanatçı, TALB = albüm, APIC = resim ...

  // "Unsynchronisation" geri alma: yazıcı, eşleme desenine benzememesi için her 0xFF'ten
  // sonra bir 0x00 eklemiştir; okurken bu fazladan 0x00 baytları atılır
  function unsync(buf) {
    const out = new Uint8Array(buf.length);
    let j = 0;
    for (let i = 0; i < buf.length; i++) {
      out[j++] = buf[i];
      if (buf[i] === 0xff && buf[i + 1] === 0x00) i++;
    }
    return out.subarray(0, j);
  }
  // Bir ID3 metin çerçevesini çözer. İlk bayt kodlamadır: 0 = Latin-1, 1 = UTF-16 (BOM ile:
  // FE FF büyük-endian, FF FE küçük-endian), 2 = UTF-16BE (BOM'suz), 3 = UTF-8.
  // Sondaki NUL (\0) karakterleri silinir; birden çok değer varsa ilki alınır
  function decodeText(buf) {
    if (!buf.length) return '';
    const enc = buf[0];
    const b = buf.subarray(1);
    let s;
    if (enc === 1) {
      if (b[0] === 0xfe && b[1] === 0xff) s = dU16be.decode(b.subarray(2));
      else s = dU16le.decode(b[0] === 0xff && b[1] === 0xfe ? b.subarray(2) : b);
    } else if (enc === 2) s = dU16be.decode(b);
    else if (enc === 3) s = utf8(b);
    else s = latin1(b);
    return s.replace(/\0+$/g, '').split('\0')[0].trim();
  }
  // NUL ile biten bir metni (C dizgisi) okur; geniş (UTF-16) metinde sonlandırıcı iki
  // sıfır bayttır. [metnin baytları, sonlandırıcıdan sonraki konum] döndürür
  function cstr(buf, off, wide) {
    if (wide) {
      let i = off;
      while (i + 1 < buf.length && !(buf[i] === 0 && buf[i + 1] === 0)) i += 2;
      return [buf.subarray(off, i), Math.min(i + 2, buf.length)];
    }
    let i = off;
    while (i < buf.length && buf[i] !== 0) i++;
    return [buf.subarray(off, i), Math.min(i + 1, buf.length)];
  }
  /**
   * ID3v2 etiketini okur.
   * @param {Uint8Array} buf dosyanın başı
   * @param {boolean} wantCover gömülü resmin baytları da istensin mi (yalnızca kapak
   *   gösterilirken; listelemede resim verisi taşınmaz)
   * @returns {object|null} etiketler ({ title, artist, album, year, track, cover ... });
   *   dosya "ID3" ile başlamıyorsa null
   */
  function parseId3(buf, wantCover) {
    if (buf.length < 10 || latin1(buf, 0, 3) !== 'ID3') return null;
    // buf[3] ana sürüm (2, 3 ya da 4), buf[5] bayraklar
    const ver = buf[3],
      flags = buf[5];
    const size = synchsafe(buf, 6);
    let body = buf.subarray(10, Math.min(buf.length, 10 + size));
    // 0x80 bayrağı: v2.3'te bütün etikete unsynchronisation uygulanmış
    if (ver === 3 && flags & 0x80) body = unsync(body);
    let off = 0;
    // 0x40 bayrağı: genişletilmiş başlık var; atlanır
    if (flags & 0x40) off = ver === 4 ? synchsafe(body, 0) : u32(body, 0) + 4;
    // tagSize: MP3 sesinin etiketten sonra nerede başladığını söyler (süre hesabı için)
    const t = { tagSize: 10 + size };
    // Çerçeve başlığı v2.2'de 6 bayt (3 kimlik + 3 boyut), sonrakilerde 10 bayt
    const hlen = ver === 2 ? 6 : 10;
    while (off + hlen <= body.length) {
      let id,
        fsize,
        fflags = 0;
      if (ver === 2) {
        id = latin1(body, off, off + 3);
        fsize = (body[off + 3] << 16) | (body[off + 4] << 8) | body[off + 5];
      } else {
        id = latin1(body, off, off + 4);
        fsize = ver === 4 ? synchsafe(body, off + 4) : u32(body, off + 4);
        fflags = u16(body, off + 8);
      }
      // Geçersiz kimlik ya da boyut: dolgu (padding) alanına gelindi, çerçeveler bitti
      if (!/^[A-Z0-9]+$/.test(id) || fsize <= 0) break;
      let data = body.subarray(off + hlen, off + hlen + fsize);
      off += hlen + fsize;
      // v2.4'te bayraklar çerçeve başınadır: 0x02 unsynchronisation, 0x01 veri uzunluğu ön eki
      if (ver === 4 && fflags & 0x02) data = unsync(data);
      if (ver === 4 && fflags & 0x01) data = data.subarray(4);
      // Her iki ad da (v2.3/2.4 dört harfli, v2.2 üç harfli) aynı alana yazılır
      switch (id) {
        case 'TIT2':
        case 'TT2':
          t.title = decodeText(data);
          break;
        case 'TPE1':
        case 'TP1':
          t.artist = decodeText(data);
          break;
        case 'TPE2':
        case 'TP2':
          t.albumArtist = decodeText(data);
          break;
        case 'TALB':
        case 'TAL':
          t.album = decodeText(data);
          break;
        case 'TYER':
        case 'TYE':
        case 'TDRC':
        case 'TDRL':
          // Yıl: TYER (v2.3) ya da kayıt / yayın tarihi (v2.4); tarihin ilk 4 karakteri
          if (!t.year) t.year = decodeText(data).slice(0, 4);
          break;
        case 'TRCK':
        case 'TRK':
          // "3/12" gibi yazılır; parseInt baştaki sayıyı alır
          t.track = parseInt(decodeText(data), 10) || undefined;
          break;
        case 'TPOS':
        case 'TPA':
          t.disc = parseInt(decodeText(data), 10) || undefined;
          break;
        case 'TCON':
        case 'TCO':
          // Eski yazılımlar türü "(17)Rock" gibi numarayla yazar; numara silinir
          t.genre = decodeText(data).replace(/^\(\d+\)/, '');
          break;
        case 'TLEN':
          t.lengthMs = parseInt(decodeText(data), 10) || undefined;
          break;
        // Gömülü resim. Düzen: kodlama baytı, MIME türü (v2.2'de 3 harfli biçim), resim
        // türü baytı (3 = ön kapak), açıklama metni, ardından resmin baytları
        case 'APIC':
        case 'PIC': {
          const enc = data[0];
          let mime, o;
          if (id === 'PIC') {
            const f = latin1(data, 1, 4);
            mime = f === 'PNG' ? 'image/png' : 'image/jpeg';
            o = 4;
          } else {
            const [m, n] = cstr(data, 1, false);
            mime = latin1(m) || 'image/jpeg';
            o = n;
          }
          const picType = data[o];
          o++;
          // Açıklamayı atla (UTF-16 kodlamalarda sonlandırıcı iki bayttır)
          const [, n2] = cstr(data, o, enc === 1 || enc === 2);
          // Birden çok resim varsa ön kapak (tür 3) tercih edilir
          if (!t.cover || picType === 3) {
            t.cover = mime.includes('/') ? mime : 'image/' + mime;
            if (wantCover) t.coverData = data.subarray(n2);
          }
          break;
        }
        default:
          break;
      }
    }
    return t;
  }
  // MP3 bit hızı tabloları (kbit/s), Layer III için: MPEG-1 ve MPEG-2/2.5
  const BR_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const BR_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  /**
   * MP3 süresini hesaplar. Etiketten sonraki ilk geçerli ses çerçevesi aranır (en çok 64 KB).
   * Çerçevede bir Xing / Info başlığı varsa toplam çerçeve sayısından kesin süre bulunur
   * (değişken bit hızlı VBR dosyalar); yoksa sabit bit hızı varsayılır: boyut x 8 / bit hızı.
   * @param {Uint8Array} buf dosyanın başı
   * @param {number} start sesin başladığı konum (ID3 etiketinden sonra)
   * @param {number} fileSize dosyanın boyutu
   * @returns {number|undefined} süre (saniye); çerçeve bulunamazsa undefined
   */
  function mp3Duration(buf, start, fileSize) {
    const end = Math.min(buf.length - 4, start + 65536);
    for (let i = start; i < end; i++) {
      // Çerçeve eşleme deseni: 11 bitin hepsi 1 (0xFF ve sonraki baytın üst 3 biti)
      if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) continue;
      // Başlık alanları: vb = MPEG sürümü, layer = katman, bi = bit hızı sırası,
      // si = örnekleme hızı sırası
      const vb = (buf[i + 1] >> 3) & 3,
        layer = (buf[i + 1] >> 1) & 3,
        bi = buf[i + 2] >> 4,
        si = (buf[i + 2] & 0x0c) >> 2;
      // Geçersiz / ayrılmış değerler: bu bir çerçeve değil, aramaya devam
      if (vb === 1 || layer !== 1 || bi === 0 || bi === 15 || si === 3) continue;
      const mpeg1 = vb === 3;
      const sr = (
        mpeg1 ? [44100, 48000, 32000] : vb === 2 ? [22050, 24000, 16000] : [11025, 12000, 8000]
      )[si];
      const br = (mpeg1 ? BR_V1 : BR_V2)[bi] * 1000;
      // Çerçeve başına örnek sayısı (samples per frame)
      const spf = mpeg1 ? 1152 : 576;
      const mono = ((buf[i + 3] >> 6) & 3) === 3;
      // Xing başlığı, "yan bilgi" (side info) alanından sonra durur; boyutu sürüme ve
      // kanal sayısına göre değişir
      const xo = i + 4 + (mpeg1 ? (mono ? 17 : 32) : mono ? 9 : 17);
      const tag = latin1(buf, xo, xo + 4);
      if ((tag === 'Xing' || tag === 'Info') && xo + 12 <= buf.length) {
        const fl = u32(buf, xo + 4);
        if (fl & 1) return (u32(buf, xo + 8) * spf) / sr;
      }
      return ((fileSize - start) * 8) / br;
    }
    return undefined;
  }

  // ------------------------------------------------------------------ FLAC
  /**
   * FLAC dosyasının üst veri bloklarını okur. Dosya "fLaC" ile başlar; ardından bloklar
   * gelir: 1 bayt başlık (üst bit "son blok" bayrağı, alt 7 bit tür) + 3 bayt uzunluk.
   * Kullanılan türler: 0 = STREAMINFO (süre), 4 = VORBIS_COMMENT (etiketler),
   * 6 = PICTURE (gömülü resim).
   * @param {Uint8Array} buf dosyanın başı
   * @param {boolean} wantCover resmin baytları da istensin mi
   * @returns {object|null} etiketler; FLAC değilse null
   */
  function parseFlac(buf, wantCover) {
    if (latin1(buf, 0, 4) !== 'fLaC') return null;
    const t = {};
    let off = 4;
    while (off + 4 <= buf.length) {
      const h = buf[off],
        last = h & 0x80,
        type = h & 0x7f;
      const len = (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3];
      const d = buf.subarray(off + 4, off + 4 + len);
      if (type === 0 && d.length >= 18) {
        // STREAMINFO: örnekleme hızı 20 bit (10. bayttan), toplam örnek sayısı 36 bit;
        // süre = toplam örnek / örnekleme hızı
        const sr = (u32(d, 10) >> 12) & 0xfffff;
        const total = (d[13] & 0x0f) * 2 ** 32 + u32(d, 14);
        if (sr && total) t.duration = total / sr;
      } else if (type === 4) {
        // VORBIS_COMMENT (little-endian): üretici metni, yorum sayısı, sonra her yorum
        // "AD=değer" biçiminde uzunluk + UTF-8 metin
        let o = 0;
        const vl = u32le(d, o);
        o += 4 + vl;
        const n = u32le(d, o);
        o += 4;
        for (let i = 0; i < n && o + 4 <= d.length; i++) {
          const l = u32le(d, o);
          o += 4;
          const s = utf8(d, o, o + l);
          o += l;
          const eq = s.indexOf('=');
          if (eq < 0) continue;
          const k = s.slice(0, eq).toUpperCase(),
            v = s.slice(eq + 1).trim();
          if (k === 'TITLE') t.title = v;
          else if (k === 'ARTIST') t.artist = t.artist || v;
          else if (k === 'ALBUM') t.album = v;
          else if (k === 'ALBUMARTIST') t.albumArtist = v;
          else if (k === 'DATE') t.year = v.slice(0, 4);
          else if (k === 'TRACKNUMBER') t.track = parseInt(v, 10) || undefined;
          else if (k === 'DISCNUMBER') t.disc = parseInt(v, 10) || undefined;
          else if (k === 'GENRE') t.genre = v;
        }
      } else if (type === 6) {
        // PICTURE: resim türü, MIME, açıklama, boyutlar (16 bayt: genişlik, yükseklik,
        // renk derinliği, renk sayısı), ardından resim verisinin uzunluğu ve kendisi
        let o = 0;
        const pt = u32(d, o);
        o += 4;
        const ml = u32(d, o);
        o += 4;
        const mime = latin1(d, o, o + ml);
        o += ml;
        const dl = u32(d, o);
        o += 4 + dl;
        o += 16;
        const pl = u32(d, o);
        o += 4;
        if (!t.cover || pt === 3) {
          t.cover = mime;
          if (wantCover) t.coverData = d.subarray(o, o + pl);
        }
      }
      off += 4 + len;
      if (last) break;
    }
    return t;
  }

  // ------------------------------------------------------------------ MP4 / M4A
  /**
   * MP4 / M4A dosyasını okur. MP4 iç içe "kutulardan" (box / atom) oluşur: her kutu
   * 4 bayt boyut + 4 harfli tür ile başlar. Üst veriler "moov" kutusundadır; moov çoğu
   * zaman dosyanın sonundadır (büyük "mdat" medya verisinden sonra). Bu yüzden üst düzey
   * kutular yalnızca başlıkları okunarak atlanır, moov bulununca tamamı okunur.
   * @param {Reader} reader dosya okuyucusu
   * @param {boolean} wantCover kapağın baytları da istensin mi
   * @returns {Promise<object|null>} etiketler; MP4 değilse null
   */
  async function parseMp4(reader, wantCover) {
    const t = {};
    let pos = 0,
      moov = null;
    while (pos < reader.size) {
      const h = await reader.bytes(pos, 16);
      if (!h || h.length < 8) break;
      let size = u32(h, 0);
      const type = latin1(h, 4, 8);
      let hlen = 8;
      // Boyut 1 ise gerçek boyut sonraki 8 bayttadır (64 bit, 4 GB üstü kutular);
      // 0 ise kutu dosyanın sonuna kadar sürer
      if (size === 1 && h.length >= 16) {
        size = u64(h, 8);
        hlen = 16;
      } else if (size === 0) size = reader.size - pos;
      if (size < hlen) break;
      // İlk kutu tanıdık bir tür değilse bu bir MP4 dosyası değildir
      if (pos === 0 && !['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide'].includes(type))
        return null;
      if (type === 'moov') {
        // moov en çok 32 MB okunur (32 << 20)
        moov = await reader.bytes(pos + hlen, Math.min(size - hlen, 32 << 20));
        break;
      }
      pos += size;
    }
    if (!moov) return t;
    // moov'un içindeki kutuları [start, end) aralığında dolaşır, her biri için fn çağrılır
    const walk = (start, end, fn) => {
      let p = start;
      while (p + 8 <= end) {
        let size = u32(moov, p);
        const type = latin1(moov, p + 4, p + 8);
        let hl = 8;
        if (size === 1) {
          size = u64(moov, p + 8);
          hl = 16;
        } else if (size === 0) size = end - p;
        if (size < hl) break;
        fn(type, p + hl, Math.min(p + size, end));
        p += size;
      }
    };
    // iTunes tarzı etiket kutuları: ad, sanatçı, albüm sanatçısı, albüm, tarih, parça no,
    // kapak, tür, disk no
    const ITEMS = ['©nam', '©ART', 'aART', '©alb', '©day', 'trkn', 'covr', '©gen', 'disk'];
    // Her kutu için çağrılır; kapsayıcı kutulara (trak, udta, ilst, mdia, meta) özyinelemeli
    // olarak inilir
    const onBox = (type, s, e) => {
      // mvhd: film başlığı; zaman ölçeği (birim/saniye) ve süre (birim). Sürüm 1'de 64 bit
      if (type === 'mvhd') {
        const v = moov[s];
        if (v === 1) {
          const ts = u32(moov, s + 20),
            du = u64(moov, s + 24);
          if (ts) t.duration = du / ts;
        } else {
          const ts = u32(moov, s + 12),
            du = u32(moov, s + 16);
          if (ts) t.duration = du / ts;
        }
      } else if (type === 'tkhd') {
        // tkhd: parça başlığı; genişlik ve yükseklik 16.16 sabit noktalı sayıdır (/ 65536)
        const v = moov[s];
        const wo = v === 1 ? s + 88 : s + 76;
        if (wo + 8 <= e) {
          const w = u32(moov, wo) / 65536,
            h = u32(moov, wo + 4) / 65536;
          if (w && h && !t.width) {
            t.width = Math.round(w);
            t.height = Math.round(h);
          }
        }
      } else if (type === 'trak' || type === 'udta' || type === 'ilst' || type === 'mdia')
        walk(s, e, onBox);
      // meta kutusunun başında 4 baytlık sürüm / bayrak alanı vardır, atlanır
      else if (type === 'meta') walk(s + 4, e, onBox);
      // hdlr: parçanın türü ('vide' görüntü, 'soun' ses)
      else if (type === 'hdlr') {
        const sub = latin1(moov, s + 8, s + 12);
        if (sub === 'vide') t.hasVideo = true;
        else if (sub === 'soun') t.hasAudio = true;
      } else if (ITEMS.includes(type))
        // Etiketin değeri içindeki "data" kutusundadır: 4 bayt tür (13 JPEG, 14 PNG ...)
        // + 4 bayt yerel ayar, ardından değer
        walk(s, e, (dt, ds, de) => {
          if (dt !== 'data') return;
          const dtype = u32(moov, ds) & 0xffffff;
          const pay = moov.subarray(ds + 8, de);
          const txt = () => utf8(pay).trim();
          if (type === '©nam') t.title = txt();
          else if (type === '©ART') t.artist = txt();
          else if (type === 'aART') t.albumArtist = txt();
          else if (type === '©alb') t.album = txt();
          else if (type === '©day') t.year = txt().slice(0, 4);
          else if (type === '©gen') t.genre = txt();
          // trkn / disk: 2 bayt boşluk, 2 bayt numara, 2 bayt toplam
          else if (type === 'trkn' && pay.length >= 4) t.track = u16(pay, 2) || undefined;
          else if (type === 'disk' && pay.length >= 4) t.disc = u16(pay, 2) || undefined;
          else if (type === 'covr') {
            t.cover = dtype === 14 ? 'image/png' : 'image/jpeg';
            if (wantCover) t.coverData = pay.slice();
          }
        });
    };
    walk(0, moov.length, onBox);
    return t;
  }

  // ------------------------------------------------------------------ Matroska (EBML)
  // Matroska (MKV, WebM), EBML adlı ikili bir XML benzeri biçimdir: her öğe bir kimlik (ID),
  // bir boyut ve içerikten oluşur; kimlik ve boyut değişken uzunluklu tam sayılardır (vint).
  // Öğeler iç içe geçer: Segment > Tracks > TrackEntry > CodecID gibi.
  // Aşağıdaki tablo kullanılan öğelerin kimlikleridir (Matroska belirtiminden).
  const EBML = {
    header: 0x1a45dfa3,
    segment: 0x18538067,
    seekHead: 0x114d9b74,
    info: 0x1549a966,
    tracks: 0x1654ae6b,
    attachments: 0x1941a469,
    chapters: 0x1043a770,
    tags: 0x1254c367,
    cluster: 0x1f43b675,
    cues: 0x1c53bb6b,
    void: 0xec,
    tsScale: 0x2ad7b1,
    duration: 0x4489,
    trackEntry: 0xae,
    trackNo: 0xd7,
    trackType: 0x83,
    codecId: 0x86,
    lang: 0x22b59c,
    langIETF: 0x22b59d,
    trackName: 0x536e,
    flagDefault: 0x88,
    flagForced: 0x55aa,
    video: 0xe0,
    pixW: 0xb0,
    pixH: 0xba,
    contentEncodings: 0x6d80,
    contentEncoding: 0x6240,
    contentCompression: 0x5034,
    compAlgo: 0x4254,
    compSettings: 0x4255,
    edition: 0x45b9,
    chapAtom: 0xb6,
    chapStart: 0x91,
    chapDisplay: 0x80,
    chapString: 0x85,
    timestamp: 0xe7,
    simpleBlock: 0xa3,
    blockGroup: 0xa0,
    block: 0xa1,
    blockDuration: 0x9b,
    attached: 0x61a7,
    fileName: 0x466e,
    fileMime: 0x4660,
    fileData: 0x465c,
  };
  // Segment'in doğrudan çocukları olan üst düzey öğeler (bilinmeyen boyutlu bir öğenin
  // nerede bittiğini anlamak için)
  const TOP = new Set([
    EBML.cluster,
    EBML.cues,
    EBML.info,
    EBML.tracks,
    EBML.attachments,
    EBML.chapters,
    EBML.tags,
    EBML.seekHead,
    EBML.void,
  ]);
  /**
   * EBML değişken uzunluklu tam sayısını (vint) okur. İlk bayttaki baştaki sıfır bitlerinin
   * sayısı uzunluğu verir: 1xxxxxxx = 1 bayt, 01xxxxxx = 2 bayt, ... 00000001 = 8 bayt.
   * Kimliklerde işaret biti korunur (keep = true); boyutlarda atılır. Bütün değer bitleri 1
   * olan boyut "bilinmeyen boyut" demektir (canlı yayın gibi akışlarda kullanılır).
   * @param {Uint8Array} b baytlar
   * @param {number} o konum
   * @param {boolean} keep işaret bitini koru (kimlik okurken true)
   * @returns {{v: number, unknown: boolean, len: number}|null} değer, bilinmeyen boyut mu,
   *   kaç bayt sürdüğü; okunamazsa null
   */
  function vint(b, o, keep) {
    if (o >= b.length) return null;
    const f = b[o];
    let len = 1,
      mask = 0x80;
    // İlk 1 bitine kadar say
    while (len <= 8 && !(f & mask)) {
      len++;
      mask >>= 1;
    }
    if (len > 8 || o + len > b.length) return null;
    let v = keep ? f : f & (mask - 1);
    // Değer bitlerinin hepsi 1 mi? (bilinmeyen boyut denetimi)
    let ones = (f & (mask - 1)) === mask - 1;
    for (let i = 1; i < len; i++) {
      v = v * 256 + b[o + i];
      if (b[o + i] !== 0xff) ones = false;
    }
    return { v, unknown: !keep && ones, len };
  }
  // Bir öğenin başlığını okur: kimlik, boyut, bilinmeyen boyut mu ve içeriğin başladığı konum
  async function ebmlHeader(reader, pos) {
    const b = await reader.bytes(pos, 16);
    if (!b) return null;
    const id = vint(b, 0, true);
    if (!id) return null;
    const sz = vint(b, id.len, false);
    if (!sz) return null;
    return { id: id.v, size: sz.v, unknown: sz.unknown, data: pos + id.len + sz.len };
  }
  // [start, end) aralığındaki çocuk öğeleri dolaşır. Küçük öğelerin (en çok 1 MB) içeriği
  // önceden okunup fn'e verilir; büyük öğelerinki (ör. Cluster) null'dır, gerekirse fn
  // kendisi okur. fn false döndürürse dolaşma durur.
  async function children(reader, start, end, fn) {
    let p = start;
    while (p < end) {
      const h = await ebmlHeader(reader, p);
      if (!h) break;
      // Bilinmeyen boyutlu öğe, kapsayıcısının sonuna kadar sürer
      const e = h.unknown ? end : Math.min(end, h.data + h.size);
      const payload = e - h.data <= 1 << 20 ? await reader.bytes(h.data, e - h.data) : null;
      const r = await fn(h, payload, e);
      if (r === false) break;
      p = e;
    }
  }
  /**
   * Matroska dosyasının üst verilerini okur: süre, parçalar (tür, codec, dil, ad, bayraklar,
   * görüntü boyutu, sıkıştırma), bölümler ve (istenirse) ekler. Dosyanın yapısı:
   *   EBML başlığı, ardından Segment; Segment'in içinde Info, Tracks, Chapters, Attachments
   *   ... ve ses / görüntü verisini taşıyan Cluster'lar.
   * Üst veriler Cluster'lardan önce gelir; ilk Cluster'a ulaşınca okuma durur (gigabaytlık
   * video verisinin okunmasına gerek yoktur).
   * @param {Reader} reader dosya okuyucusu
   * @param {{attachments?: boolean}} [opts] ekleri (yazı tipleri, kapak) de oku
   * @returns {Promise<object|null>} { scale, duration, tracks, chapters, attachments };
   *   Matroska değilse null
   */
  async function mkvInfo(reader, opts) {
    // scale: zaman damgası ölçeği (nanosaniye); varsayılan 1 000 000 = milisaniye
    const info = { scale: 1000000, duration: null, tracks: [], chapters: [], attachments: [] };
    const first = await ebmlHeader(reader, 0);
    if (!first || first.id !== EBML.header) return null;
    const seg = await ebmlHeader(reader, first.data + first.size);
    if (!seg || seg.id !== EBML.segment) return null;
    let pos = seg.data;
    const segEnd = seg.unknown ? reader.size : Math.min(reader.size, seg.data + seg.size);
    while (pos < segEnd) {
      const h = await ebmlHeader(reader, pos);
      if (!h) break;
      const end = h.unknown ? segEnd : Math.min(segEnd, h.data + h.size);
      if (h.id === EBML.cluster) break;
      // Info: zaman ölçeği ve süre (süre kayan noktalı, ölçek birimiyle; / 1e9 -> saniye)
      if (h.id === EBML.info)
        await children(reader, h.data, end, (c, b) => {
          if (c.id === EBML.tsScale) info.scale = uintOf(b);
          else if (c.id === EBML.duration)
            info.duration = ((b.length === 4 ? f32(b, 0) : f64(b, 0)) * info.scale) / 1e9;
        });
      // Tracks: her TrackEntry bir parçadır (1 = görüntü, 2 = ses, 17 = altyazı)
      else if (h.id === EBML.tracks)
        await children(reader, h.data, end, async (c) => {
          if (c.id !== EBML.trackEntry) return;
          const t = {
            n: 0,
            type: 0,
            codec: '',
            lang: 'und',
            name: '',
            default: false,
            forced: false,
            width: 0,
            height: 0,
          };
          await children(reader, c.data, c.data + c.size, async (d, b) => {
            if (!b) return;
            if (d.id === EBML.trackNo) t.n = uintOf(b);
            else if (d.id === EBML.trackType) t.type = uintOf(b);
            else if (d.id === EBML.codecId) t.codec = latin1(b);
            // CodecPrivate (0x63A2): altyazı parçalarında ASS betiğinin başlığı (stiller)
            else if (d.id === 0x63a2 && b.length <= 1 << 19) t.codecPrivate = b.slice();
            else if (d.id === EBML.lang) t.lang = latin1(b);
            else if (d.id === EBML.langIETF) t.langIETF = latin1(b);
            else if (d.id === EBML.trackName) t.name = utf8(b);
            else if (d.id === EBML.flagDefault) t.default = !!uintOf(b);
            else if (d.id === EBML.flagForced) t.forced = !!uintOf(b);
            else if (d.id === EBML.video)
              await children(reader, d.data, d.data + d.size, (v, vb) => {
                if (v.id === EBML.pixW) t.width = uintOf(vb);
                else if (v.id === EBML.pixH) t.height = uintOf(vb);
              });
            else if (d.id === EBML.contentEncodings) {
              // mkvmerge metin altyazı bloklarını çoğu zaman zlib ile sıkıştırır
              // (ContentCompAlgo 0); 3 = başlık kırpma (her bloğun ortak başı atılmış)
              await children(reader, d.data, d.data + d.size, async (ce) => {
                if (ce.id !== EBML.contentEncoding) return;
                await children(reader, ce.data, ce.data + ce.size, async (cc) => {
                  if (cc.id !== EBML.contentCompression) return;
                  const comp = { algo: 0, settings: null };
                  await children(reader, cc.data, cc.data + cc.size, (x, xb) => {
                    if (x.id === EBML.compAlgo) comp.algo = uintOf(xb);
                    else if (x.id === EBML.compSettings) comp.settings = xb.slice();
                  });
                  t.compression = comp;
                });
              });
            }
          });
          info.tracks.push(t);
        });
      // Chapters: EditionEntry > ChapterAtom; her bölümün başlangıcı (nanosaniye) ve adı
      else if (h.id === EBML.chapters)
        await children(reader, h.data, end, async (ed) => {
          if (ed.id !== EBML.edition) return;
          await children(reader, ed.data, ed.data + ed.size, async (at) => {
            if (at.id !== EBML.chapAtom) return;
            const ch = { start: 0, name: '' };
            await children(reader, at.data, at.data + at.size, async (x, b) => {
              if (x.id === EBML.chapStart) ch.start = uintOf(b) / 1e9;
              else if (x.id === EBML.chapDisplay)
                await children(reader, x.data, x.data + x.size, (y, bb) => {
                  if (y.id === EBML.chapString && !ch.name) ch.name = utf8(bb);
                });
            });
            info.chapters.push(ch);
          });
        });
      // Attachments: dosyaya gömülü ekler; yalnızca konumları ve boyutları not edilir
      // (verinin kendisi gerektiğinde ayrıca okunur)
      else if (h.id === EBML.attachments && opts && opts.attachments)
        await children(reader, h.data, end, async (af) => {
          if (af.id !== EBML.attached) return;
          const a = { name: '', mime: '', pos: 0, size: 0 };
          await children(reader, af.data, af.data + af.size, (x, b) => {
            if (x.id === EBML.fileName) a.name = utf8(b);
            else if (x.id === EBML.fileMime) a.mime = latin1(b);
            else if (x.id === EBML.fileData) {
              a.pos = x.data;
              a.size = x.size;
            }
          });
          info.attachments.push(a);
        });
      pos = end;
    }
    // Bölümler başlangıç zamanına göre sıralanır
    info.chapters.sort((a, b) => a.start - b.start);
    return info;
  }
  // ASS başlığındaki [V4+ Styles] tablosu: hangi stiller resmin üstünde durur (hizalama
  // 7-9 = üst satır, sayısal tuş takımı düzeni), hangileri italiktir (-1 = evet).
  // "Format:" satırı sütun adlarını verir; her "Style:" satırı bu sırayla değerler içerir
  function assStyles(codecPrivate) {
    const out = {};
    if (!codecPrivate) return out;
    const txt = utf8(codecPrivate);
    let fields = null;
    for (const raw of txt.split(/\r?\n/)) {
      const l = raw.trim();
      if (/^\[Events\]/i.test(l)) break;
      if (/^Format:/i.test(l)) {
        fields = l
          .slice(7)
          .split(',')
          .map((s) => s.trim().toLowerCase());
        continue;
      }
      if (!/^Style:/i.test(l) || !fields) continue;
      const vals = l.slice(6).split(',');
      const get = (k) => {
        const i = fields.indexOf(k);
        return i >= 0 ? (vals[i] || '').trim() : '';
      };
      const al = parseInt(get('alignment'), 10);
      out[get('name')] = { top: al >= 7 && al <= 9, italic: get('italic') === '-1' };
    }
    return out;
  }
  /**
   * Bir ASS diyalog satırını WebVTT cue metnine çevirir. Matroska'daki ASS bloğu
   * "ReadOrder,Layer,Style,Name,MarginL,MarginR,MarginV,Effect,Text" biçimindedir; metin
   * virgül içerebileceği için 9. alandan sonrası yeniden birleştirilir.
   * Konumlandırılmış ya da çizim yapan satırlar (\pos, \move, \clip, \p1 ...) ve tabela /
   * şarkı stilleri atlanır: bunlar ekrandaki yazıları süsler, düz metin olarak anlamsızdır.
   * @param {string} text ASS satırı
   * @param {object} [styles] assStyles sonucu
   * @returns {{body: string, line: string}|null} cue metni ve konum eki; atlanırsa null
   */
  function assToVtt(text, styles) {
    const parts = text.split(',');
    if (parts.length < 9) return null;
    const style = parts[2];
    let body = parts.slice(8).join(',');
    if (/\\(pos|move|org|clip|iclip|p[1-9]|t\()/i.test(body)) return null;
    // Stil adı tabela / jenerik / şarkı ise ve diyalog stili değilse atla
    if (
      /^(sign|signs|typeset|ts\b|op|ed|song|lyric|karaoke)/i.test(style) &&
      !/dialog|default|main/i.test(style)
    )
      return null;
    const st = (styles && styles[style]) || null;
    // Üstte duran satır (\an7-9 etiketi ya da üst hizalı stil) WebVTT'de "line:8%" olur
    let line = '';
    if (/\\an[789]/.test(body) || (st && st.top && !/\\an[1-6]/.test(body))) line = ' line:8%';
    // Etiket temizliği: italik aç / kapat ({\i1} / {\i0}) önce geçici işaretlere
    // (\u0001 / \u0002) çevrilir, diğer {...} etiketleri silinir, \N satır sonu olur,
    // \h bölünmez boşluk düz boşluk olur
    body = body
      .replace(/\{[^}]*\\i1[^}]*\}/g, '\u0001')
      .replace(/\{[^}]*\\i0[^}]*\}/g, '\u0002')
      .replace(/\{[^}]*\}/g, '')
      .replace(/\\N|\\n/g, '\n')
      .replace(/\\h/g, ' ')
      .trim();
    if (!body) return null;
    // HTML'e özel karakterler kaçışlanır, ardından geçici işaretler gerçek <i> etiketleri olur
    // (sıra önemli: önce kaçış, yoksa <i> de kaçışlanırdı)
    body = body
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/\u0001/g, '<i>')
      .replace(/\u0002/g, '</i>');
    body = tidyCueText(body);
    // Kapatılmamış <i> etiketleri sonda kapatılır (tarayıcı yarım etiketi yanlış gösterir)
    const opens = (body.match(/<i>/g) || []).length,
      closes = (body.match(/<\/i>/g) || []).length;
    if (opens > closes) body += '</i>'.repeat(opens - closes);
    // Stilin kendisi italikse ve satırda italik etiketi yoksa bütün satır italik olur
    if (st && st.italic && !body.includes('<i>')) body = '<i>' + body + '</i>';
    return { body, line };
  }
  // WebVTT cue metni boş satır içeremez (boş satır cue'yu bitirir, gerisi kaybolurdu) ve
  // "-->" okunu içeremez (yeni bir cue'nun zaman satırı sanılır). Boş satırlar atılır, ok
  // "--&gt;" olarak kaçışlanır.
  function tidyCueText(text) {
    return text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n')
      .replace(/-->/g, '--&gt;');
  }
  // Tek bir SRT cue metnini WebVTT'ye çevirir: <i> <b> <u> kalır, <font> ve diğer etiketler
  // gider, düz bir "<" ya da "&" kaçışlanır, {\an8} (resmin üstü) cue konumuna dönüşür.
  function srtCueToVtt(text) {
    const line = /\{[^}]*\\an[789][^}]*\}/.test(text) ? ' line:8%' : '';
    const body = tidyCueText(
      text
        .replace(/\r/g, '')
        // ASS tarzı {\...} etiketlerini sil
        .replace(/\{\\[^}]*\}/g, '')
        // İzin verilen etiketleri geçici işaretlerle koru (ör. <i> -> \u0001i\u0002)
        .replace(
          /<(\/?)([biu])>/gi,
          (all, slash, tag) => `\u0001${slash}${tag.toLowerCase()}\u0002`,
        )
        // Kalan bütün HTML etiketlerini sil (<font color=...> gibi)
        .replace(/<\/?[a-z][^>]*>/gi, '')
        // Zaten bir varlık (&amp; &lt; ...) olmayan & işaretlerini kaçışla (negatif ileri bakış)
        .replace(/&(?!(amp|lt|gt|nbsp|lrm|rlm);)/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/\u0001/g, '<')
        .replace(/\u0002/g, '>'),
    );
    return body ? { body, line } : null;
  }
  // Cue'ları zaman sırasıyla bir WebVTT metnine yazar. Hayran altyazıları (fansub) bir
  // parlama efekti için aynı satırı iki katmanda tekrarlar; düz metin olarak bu aynı
  // cümlenin iki kez görünmesi demektir, bu yüzden tekrarlar (aynı zaman + aynı metin) atılır.
  function cuesToVtt(cues) {
    cues.sort((a, b) => a.start - b.start);
    const seen = new Set();
    let out = 'WEBVTT\n\n';
    for (const c of cues) {
      const timing = `${vttTime(c.start)} --> ${vttTime(c.end)}${c.line}`;
      const key = `${timing}\n${c.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out += `${timing}\n${c.text}\n\n`;
    }
    return out;
  }
  // Bir altyazı dosyasının baytlarını metne çevirir: bayt sırası işareti (BOM) varsa UTF-16;
  // baytlar geçerli UTF-8 ise UTF-8; değilse Windows-1254 (eski Türkçe altyazı dosyaları
  // genellikle böyle kaydedilir; Batı Avrupa dillerindeki dosyaları da doğru okur).
  // Örnek: "ğ" UTF-8'de iki bayttır (C4 9F), Windows-1254'te tek bayt (F0).
  function decodeSubtitleBytes(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return dU16le.decode(b.subarray(2));
    if (b[0] === 0xfe && b[1] === 0xff) return dU16be.decode(b.subarray(2));
    // fatal: true -> geçersiz UTF-8 dizisinde hata fırlatır (sessizce � yazmak yerine);
    // hata, dosyanın UTF-8 olmadığının işaretidir
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch {
      return dec('windows-1254').decode(b);
    }
  }
  // Milisaniyeyi WebVTT zaman biçimine çevirir: 3723456 -> "01:02:03.456"
  const vttTime = (ms) => {
    ms = Math.max(0, Math.round(ms));
    const h = Math.floor(ms / 3600000),
      m = Math.floor(ms / 60000) % 60,
      s = Math.floor(ms / 1000) % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
  };
  // Cluster öğesinin kimliğinin baytları (bozuk bölgeden sonra yeniden eşlenmek için aranır)
  const CLUSTER_ID = new Uint8Array([0x1f, 0x43, 0xb6, 0x75]);
  // Bir bayt dizisi içinde başka bir bayt dizisini arar (metindeki indexOf'un bayt hâli).
  // outer: etiketli döngü; continue outer iç döngüden dış döngünün bir sonraki adımına geçer
  function indexOfBytes(hay, needle, from) {
    outer: for (let i = from || 0; i <= hay.length - needle.length; i++) {
      for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
      return i;
    }
    return -1;
  }
  // Bir bloktaki Matroska sıkıştırmasını (ContentCompression) geri alır. zlib, hem
  // tarayıcılarda hem Node'da bulunan Compression Streams API ile açılır; başlık kırpma ise
  // saklanan baytları bloğun önüne eklemekten ibarettir.
  async function decodeBlock(bytes, comp) {
    if (!comp) return bytes;
    if (comp.algo === 3) {
      const out = new Uint8Array((comp.settings ? comp.settings.length : 0) + bytes.length);
      if (comp.settings) out.set(comp.settings, 0);
      out.set(bytes, comp.settings ? comp.settings.length : 0);
      return out;
    }
    if (comp.algo === 0) {
      if (typeof DecompressionStream === 'undefined') throw new Error('no inflate available');
      const ds = new DecompressionStream('deflate');
      const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
      return new Uint8Array(buf);
    }
    // 1 = bzip2, 2 = lzo1x: altyazılarda bunları kullanan yok
    throw new Error('unsupported compression ' + comp.algo);
  }
  /**
   * Bir altyazı parçasını dosyadan çıkarıp WebVTT olarak verir. Bütün Cluster'lar
   * başlıklarından dolaşılır; yalnızca bu parçaya ait bloklar okunur (görüntü ve ses
   * blokları atlanır). Sıfırlarla dolu bölgelerin (yarı senkronlanmış bulut dosyaları)
   * ötesine, bir sonraki Cluster kimliği aranarak yeniden eşlenilir (resync).
   * @param {Reader} reader dosya okuyucusu
   * @param {number} trackNo altyazı parçasının numarası
   * @param {(fraction: number) => void} [onProgress] ilerleme (0-1)
   * @returns {Promise<string|null>} WebVTT metni; parça bulunamazsa null
   */
  async function mkvExtractSubs(reader, trackNo, onProgress) {
    const info = await mkvInfo(reader);
    if (!info) return null;
    // Parça numarası tutan ve türü altyazı (17) olan parça
    const track = info.tracks.find((t) => t.n === trackNo && t.type === 17);
    if (!track) return null;
    const isAss = /S_TEXT\/(ASS|SSA)/i.test(track.codec);
    const comp = track.compression || null;
    const styles = isAss ? assStyles(track.codecPrivate) : null;
    const first = await ebmlHeader(reader, 0);
    const seg = await ebmlHeader(reader, first.data + first.size);
    let pos = seg.data;
    const segEnd = seg.unknown ? reader.size : Math.min(reader.size, seg.data + seg.size);
    // Zaman damgalarını milisaniyeye çeviren çarpan
    const scale = info.scale / 1e6;
    const cues = [];
    // from'dan sonraki ilk Cluster kimliğini 4 MB'lık parçalar hâlinde arar. Parçalar 4 bayt
    // örtüşür ((4 << 20) - 4 adım): iki parçanın sınırına denk gelen kimlik kaçırılmasın
    const resync = async (from) => {
      for (let q = from; q < segEnd; q += (4 << 20) - 4) {
        const b = await reader.bytes(q, 4 << 20);
        if (!b) return -1;
        const i = indexOfBytes(b, CLUSTER_ID);
        if (i >= 0) return q + i;
      }
      return -1;
    };
    // Bir bloğu okur. Blok düzeni: parça numarası (vint), Cluster'a göre göreli zaman
    // (16 bit işaretli), bayraklar (1 bayt), ardından veri
    const block = async (h, clusterTs, durationTs) => {
      const b = await reader.bytes(h.data, Math.min(h.size, 1 << 20));
      if (!b) return;
      const tn = vint(b, 0, false);
      // Başka bir parçanın bloğu (görüntü, ses ...): atla
      if (!tn || tn.v !== trackNo) return;
      // << 16 >> 16: 16 bitlik değeri işaretli sayıya çevirir (eksi göreli zamanlar olabilir)
      const rel = (u16(b, tn.len) << 16) >> 16;
      const flags = b[tn.len + 2];
      // 0x06: "lacing" (bir blokta birden çok kare); altyazılarda kullanılmaz, atlanır
      if (flags & 0x06) return;
      let payload = b.subarray(tn.len + 3, h.size);
      if (comp) {
        try {
          payload = await decodeBlock(payload, comp);
        } catch {
          return;
        }
      }
      const text = utf8(payload);
      const start = (clusterTs + rel) * scale;
      // Süre BlockGroup'ta verilir; SimpleBlock'ta yoksa 3 saniye varsayılır
      const dur = durationTs !== null ? durationTs * scale : 3000;
      if (isAss) {
        const c = assToVtt(text, styles);
        if (c) cues.push({ start, end: start + dur, text: c.body, line: c.line });
      } else {
        const c = srtCueToVtt(text);
        if (c) cues.push({ start, end: start + dur, text: c.body, line: c.line });
      }
    };
    // derails: kaç kez yoldan çıkıldı (çok bozuk dosyada sonsuz döngüye girmemek için sınır);
    // n: işlenen Cluster sayısı (ilerleme her 16 Cluster'da bir bildirilir)
    let derails = 0,
      n = 0;
    while (pos < segEnd) {
      const h = await ebmlHeader(reader, pos);
      // Tanınmayan bir öğe: dosya bozuk ya da sıfırlarla dolu; sonraki Cluster'ı ara
      if (!h || (h.id !== EBML.cluster && !TOP.has(h.id))) {
        if (++derails > 64) break;
        const nx = await resync(pos + 1);
        if (nx < 0) break;
        pos = nx;
        continue;
      }
      // Cluster olmayan üst düzey öğe (Cues, Tags ...): atla
      if (h.id !== EBML.cluster) {
        if (h.unknown) break;
        pos = h.data + h.size;
        continue;
      }
      // (++n & 15) === 0: n 16'nın katı olduğunda doğrudur (bit maskesiyle mod 16)
      if (onProgress && (++n & 15) === 0) onProgress(pos / segEnd);
      let clusterTs = 0;
      let p = h.data;
      const cEnd = h.unknown ? segEnd : Math.min(segEnd, h.data + h.size);
      let broke = false;
      // Cluster'ın çocukları: Timestamp (Cluster'ın başlangıç zamanı), SimpleBlock ve
      // BlockGroup (Block + BlockDuration)
      while (p < cEnd) {
        const c = await ebmlHeader(reader, p);
        // Cluster'ın içinde bozukluk: yeniden eşlen
        if (!c || c.size > cEnd - c.data) {
          const nx = await resync(p + 1);
          pos = nx < 0 ? segEnd : nx;
          broke = true;
          break;
        }
        // Bilinmeyen boyutlu Cluster, bir sonraki üst düzey öğe gelince biter
        if (h.unknown && TOP.has(c.id) && c.id !== EBML.void) {
          pos = p;
          broke = true;
          break;
        }
        if (c.id === EBML.timestamp) clusterTs = uintOf(await reader.bytes(c.data, c.size));
        else if (c.id === EBML.simpleBlock) await block(c, clusterTs, null);
        else if (c.id === EBML.blockGroup) {
          let q = c.data;
          const gEnd = c.data + c.size;
          let blk = null,
            dur = null;
          while (q < gEnd) {
            const g = await ebmlHeader(reader, q);
            if (!g) break;
            if (g.id === EBML.block) blk = g;
            else if (g.id === EBML.blockDuration) dur = uintOf(await reader.bytes(g.data, g.size));
            q = g.data + g.size;
          }
          if (blk) await block(blk, clusterTs, dur);
        }
        p = c.data + c.size;
      }
      if (!broke) pos = cEnd;
    }
    return cuesToVtt(cues);
  }

  // ------------------------------------------------------------------ altyazı dosyaları -> VTT
  // Uygulamanın kabul ettiği her altyazı dosyasını WebVTT'ye çevirir: .vtt olduğu gibi geçer,
  // .ass / .ssa assFileToVtt'ye gider, geri kalan her şey SRT olarak okunur. Gerçek SRT
  // dosyaları özensizdir; bu yüzden okuyucu yalnızca zaman satırlarına bakar: tek haneli
  // saat, kesirden önce "." ya da ",", kesrin bir ila üç hanesi, eksik sıra numaraları ve
  // cue içindeki boş satırların hepsi kabul edilir. (İlk satır baştaki BOM karakterini siler.)
  function srtToVtt(txt) {
    txt = txt.replace(/^﻿/, '');
    if (/^WEBVTT/.test(txt)) return txt;
    // İçinde ASS bölüm başlıkları olan dosya, uzantısı ne olursa olsun ASS'tir
    if (/^\[Script Info\]/im.test(txt) || /^\[Events\]/im.test(txt)) return assFileToVtt(txt);
    // Zaman deseni: [saat:]dakika:saniye[,.]kesir; gruplar sırayla saat, dk, sn, kesir
    const TIME = '(?:(\\d+):)?(\\d{1,2}):(\\d{1,2})[,.](\\d{1,3})';
    // Zaman satırı: "başlangıç --> bitiş" (RegExp metinden kurulur, \\ çift yazılır)
    const TIMING = new RegExp(`^\\s*${TIME}\\s*-->\\s*${TIME}`);
    // Parçaları milisaniyeye çevirir; kesir 3 haneye tamamlanır ("5" -> "500" ms).
    // Tekli + işleci metni sayıya çevirir
    const toMs = (h, m, s, fraction) =>
      ((+h || 0) * 3600 + +m * 60 + +s) * 1000 + +fraction.padEnd(3, '0');
    const cues = [];
    let current = null; // okunmakta olan cue: { start, end, lines }
    // Okunan cue'yu bitirir: sondaki boş satırları atar, metni çevirip listeye ekler
    const finish = (nextCueFollows) => {
      if (!current) return;
      const lines = current.lines;
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      // Boş satırdan sonra gelen yalın bir sayı, sonraki cue'nun sıra numarasıdır; metin değil
      const last = lines.length - 1;
      if (nextCueFollows && last >= 0 && /^\d+$/.test(lines[last].trim())) {
        if (last === 0 || !lines[last - 1].trim()) lines.pop();
      }
      const c = srtCueToVtt(lines.join('\n'));
      if (c) cues.push({ start: current.start, end: current.end, text: c.body, line: c.line });
    };
    // Satır sonları (\r\n, \r) tek biçime (\n) getirilir ve satır satır okunur
    for (const raw of txt.replace(/\r\n?/g, '\n').split('\n')) {
      const m = TIMING.exec(raw);
      // Zaman satırı değilse, okunan cue'nun metnine eklenir
      if (!m) {
        if (current) current.lines.push(raw);
        continue;
      }
      // Yeni bir zaman satırı: önceki cue'yu bitir, yenisini başlat
      finish(true);
      const start = toMs(m[1], m[2], m[3], m[4]);
      const end = toMs(m[5], m[6], m[7], m[8]);
      // Bitiş başlangıçtan önceyse (bozuk dosya) cue 2 saniye gösterilir
      current = { start, end: end > start ? end : start + 2000, lines: [] };
    }
    finish(false);
    return cuesToVtt(cues);
  }
  // Ayrı bir .ass / .ssa dosyası: gömülü türle aynı diyalog kuralları uygulanır; zamanlar
  // [Events] bölümündeki Start / End sütunlarından ("0:01:02.34" biçiminde) okunur.
  function assFileToVtt(txt) {
    txt = txt.replace(/^﻿/, '').replace(/\r/g, '');
    const styles = assStyles(new TextEncoder().encode(txt));
    const lines = txt.split('\n');
    let inEvents = false,
      fields = null;
    const cues = [];
    // ASS zamanı: saat:dk:sn.santisaniye -> milisaniye (santisaniye x 10)
    const ms = (t) => {
      const m = /(\d+):(\d\d):(\d\d)[.:](\d\d)/.exec(t.trim());
      return m ? (+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000 + +m[4] * 10 : null;
    };
    for (const raw of lines) {
      const l = raw.trim();
      if (/^\[Events\]/i.test(l)) {
        inEvents = true;
        continue;
      }
      if (/^\[/.test(l)) {
        inEvents = false;
        continue;
      }
      if (!inEvents) continue;
      if (/^Format:/i.test(l)) {
        fields = l
          .slice(7)
          .split(',')
          .map((s) => s.trim().toLowerCase());
        continue;
      }
      if (!/^Dialogue:/i.test(l) || !fields) continue;
      // Son sütun (Text) virgül içerebilir: ilk (sütun sayısı - 1) değerden sonrası
      // yeniden birleştirilip tek bir değer yapılır
      const vals = l.slice(9).split(',');
      const rest = vals.slice(fields.length - 1).join(',');
      const v = vals.slice(0, fields.length - 1);
      v.push(rest);
      const get = (k) => {
        const i = fields.indexOf(k);
        return i >= 0 ? v[i] || '' : '';
      };
      const start = ms(get('start')),
        end = ms(get('end'));
      if (start === null || end === null) continue;
      // Gömülü yolun beklediği Matroska tarzı satırı yeniden kur:
      // ReadOrder,Layer,Style,Name,ML,MR,MV,Effect,Text
      const c = assToVtt(
        [
          '0',
          get('layer'),
          get('style').trim(),
          get('name'),
          get('marginl'),
          get('marginr'),
          get('marginv'),
          get('effect'),
          get('text'),
        ].join(','),
        styles,
      );
      if (c) cues.push({ start, end, text: c.body, line: c.line });
    }
    return cuesToVtt(cues);
  }

  // ------------------------------------------------------------------ tek giriş noktası
  /**
   * Bir dosyanın etiketlerini uzantısına uygun okuyucuyla okur. Uygulamanın geri kalanı
   * yalnızca bu fonksiyonu çağırır; hangi biçimin nasıl okunduğunu bilmek zorunda kalmaz.
   * @param {Reader} reader dosya okuyucusu
   * @param {string} name dosya adı (uzantı için)
   * @param {boolean} wantCover gömülü kapağın baytları da istensin mi
   * @returns {Promise<object>} etiketler; hiçbir şey okunamazsa boş nesne
   */
  async function readTags(reader, name, wantCover) {
    const e = extOf(name);
    let t = {};
    if (e === 'mp3' || e === 'aac' || e === 'wav') {
      // Önce 10 baytlık ID3 başlığı okunur ve etiketin boyutu öğrenilir; sonra etiket ve
      // süre hesabı için ilk 64 KB ses verisi (en çok 12 MB) okunur
      const head = await reader.bytes(0, 10);
      let tagLen = 0;
      if (head && latin1(head, 0, 3) === 'ID3') tagLen = 10 + synchsafe(head, 6);
      const want = Math.min(reader.size, tagLen + 65536 + 4, 12 << 20);
      const buf = await reader.bytes(0, want);
      t = (buf && parseId3(buf, wantCover)) || {};
      // Süre: etiketteki TLEN varsa o, yoksa ses çerçevelerinden hesaplanır
      if (e === 'mp3' && buf)
        t.duration = t.lengthMs ? t.lengthMs / 1000 : mp3Duration(buf, tagLen, reader.size);
    } else if (e === 'flac') {
      const buf = await reader.bytes(0, Math.min(reader.size, 12 << 20));
      t = (buf && parseFlac(buf, wantCover)) || {};
    } else if (['m4a', 'mp4', 'm4v', 'mov', '3gp'].includes(e)) {
      t = (await parseMp4(reader, wantCover)) || {};
    } else if (e === 'mkv' || e === 'webm') {
      const info = await mkvInfo(reader).catch(() => null);
      if (info) {
        t.duration = info.duration || undefined;
        // İlk görüntü parçası (tür 1): çözünürlük ve codec
        const v = info.tracks.find((x) => x.type === 1);
        if (v) {
          t.width = v.width;
          t.height = v.height;
          t.hasVideo = true;
          // Matroska codec kimlikleri okunur adlara çevrilir ("V_MPEG4/ISO/AVC" -> "H.264")
          t.codec = v.codec
            .replace('V_MPEG4/ISO/AVC', 'H.264')
            .replace('V_MPEGH/ISO/HEVC', 'HEVC')
            .replace('V_AV1', 'AV1')
            .replace('V_VP9', 'VP9')
            .replace(/^V_/, '');
        }
        if (info.tracks.some((x) => x.type === 2)) t.hasAudio = true;
      }
    }
    // Yalnızca iç hesap için kullanılan alanlar silinir (önbelleğe yazılmasınlar)
    delete t.tagSize;
    delete t.lengthMs;
    return t;
  }

  // Dışarıya açılan arayüz (tarayıcıda window.Parsers, Node'da module.exports)
  return {
    Reader,
    readTags,
    mkvInfo,
    mkvExtractSubs,
    assToVtt,
    assFileToVtt,
    srtToVtt,
    decodeSubtitleBytes,
    vttTime,
    KINDS,
    extOf,
    kindOf,
    mimeOf,
    COVER_NAMES,
  };
});
