#!/usr/bin/env node
'use strict';
// =============================================================================================
// Whistler Media Center — isteğe bağlı sunucu (server.js)
// =============================================================================================
// Sayfa kendi başına çalışır (index.html açılır; klasörler tarayıcı üzerinden okunur). Bu betik
// yalnızca iki durum için vardır:
//   1) yerel ağdaki başka bir cihazdan (telefon, televizyon, tablet) izlemek,
//   2) klasör erişimi (File System Access API) olmayan tarayıcılar (Firefox, Safari).
// Hiçbir bağımlılığı yoktur: yalnızca Node.js'in yerleşik modülleri kullanılır (npm install
// gerekmez). Dosya biçimlerini çözen bütün kod js/parsers.js'tedir; sayfa ile bu sunucu aynı
// dosyayı paylaşır (bkz. parsers.js başındaki UMD açıklaması).
//
// Sunucu iki şey sunar:
//   - sayfanın kendisi (index.html, css/, js/, assets/),
//   - /api/... uçları (klasör listesi, tarama, etiketler, kapaklar, altyazılar, durum) ve
//     /media (ses / video / resim dosyasının baytları, sarma için Range desteğiyle).
// Uygulama durumu (kök klasörler, kaldığı yerler, ayarlar) data/state.json dosyasında,
// etiket önbelleği data/tags.json'da, MKV'den çıkarılan altyazılar data/subs/ altında tutulur.
//
// Kullanım:
//   node server.js                 -> http://127.0.0.1:7401
//   node server.js --port 8080
//   node server.js --host 0.0.0.0  -> yerel ağdan erişilebilir (dikkat: bütün disk açılır)
//   node server.js --open          -> varsayılan tarayıcıyı da açar

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
// Sayfayla ortak ayrıştırıcılar (Node'da module.exports üzerinden yüklenir)
const P = require('./js/parsers.js');

// Projenin klasörü (server.js'in bulunduğu yer)
const ROOT = __dirname;
// Sayfanın kendisi: index.html ve bu klasörler. Projedeki başka hiçbir dosya sunulmaz
// (rapor/, data/, .git gibi klasörler dışarıya kapalıdır).
const STATIC_FOLDERS = ['css', 'js', 'assets'];
// Sunucunun kendi verileri: durum dosyası ve etiket önbelleği
const DATA = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA, 'state.json');
const TAGCACHE_FILE = path.join(DATA, 'tags.json');

// Komut satırı argümanları ("node" ve "server.js" atlanır)
const argv = process.argv.slice(2);
// "--port 8080" gibi bir seçeneğin değerini verir (seçenekten sonraki argüman); yoksa null
const argOf = (k) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : null;
};
const PORT = parseInt(argOf('--port') || '7401', 10);
// Varsayılan 127.0.0.1: yalnızca bu bilgisayardan erişilebilir (güvenli varsayılan)
const HOST = argOf('--host') || '127.0.0.1';
const IS_WIN = process.platform === 'win32';

// Sayfa dosyalarının MIME türleri (tarayıcı CSS / JS dosyalarını doğru türle ister;
// yanlış türle gelen betik çalıştırılmaz)
const STATIC_MIME = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  webmanifest: 'application/manifest+json',
};
// Bir dosyanın MIME türü: önce medya türleri (parsers.js), bilinmiyorsa sayfa dosyası türleri
const mimeOf = (name) => {
  const m = P.mimeOf(name);
  return m === 'application/octet-stream' ? STATIC_MIME[P.extOf(name)] || m : m;
};

// ---------------------------------------------------------------- yollar
/**
 * İstemciden gelen bir yolu denetler ve mutlak yola çevirir. Boş, metin olmayan ya da
 * NUL karakteri (\0) içeren yollar reddedilir (NUL, bazı sistem çağrılarında yolu keserek
 * başka bir dosyaya erişmek için kullanılabilir). Windows'ta yol bir sürücü harfiyle
 * ("C:\"), diğer sistemlerde "/" ile başlamalıdır; böylece ağ paylaşımı (\\sunucu\...)
 * gibi beklenmedik yollar kabul edilmez.
 * @param {string} p istemcinin gönderdiği yol
 * @returns {string|null} güvenli mutlak yol; uygun değilse null
 */
function safePath(p) {
  if (typeof p !== 'string' || !p || p.includes('\0')) return null;
  const r = path.resolve(p);
  if (IS_WIN ? !/^[A-Za-z]:\\/.test(r) : !r.startsWith('/')) return null;
  return r;
}
// Taramada içine girilmeyen klasörler (küçük harfle): sistem klasörleri, program klasörleri,
// geliştirme araçlarının klasörleri. Bunlarda medya kütüphanesi olmaz; içlerine girmek
// taramayı gereksiz yere uzatır (node_modules on binlerce dosya içerebilir).
const SKIP_DIRS = new Set([
  '$recycle.bin',
  'system volume information',
  'node_modules',
  '.git',
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  '$windows.~bt',
  'recovery',
  'appdata',
  'perflogs',
  '.cache',
  '__pycache__',
  'obj',
  'bin',
]);

// ---------------------------------------------------------------- durum
// Uygulama durumu: sayfadaki localStorage durumunun sunucudaki karşılığı (aynı biçim:
// roots = kök klasörler, resume = kaldığı yerler, settings = ayarlar)
let state = { roots: { videos: [], music: [], pictures: [] }, resume: {}, settings: {} };
// Bir yol var mı (dosya ya da klasör)? accessSync yoksa hata fırlatır
function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}
/**
 * Durumu data/state.json'dan okur. Eksik alanlar varsayılanlarla tamamlanır (eski ya da
 * elle düzenlenmiş dosyalar için). İlk çalıştırmada kullanıcının Videolar, Müzik ve
 * Resimler klasörleri (OneDrive altındakiler dahil) kök klasör olarak eklenir; seeded
 * bayrağı bunun bir kez yapılmasını sağlar (kullanıcı bir kökü silerse geri gelmez).
 */
function loadState() {
  try {
    state = Object.assign(state, JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')));
  } catch {
    /* ilk çalıştırma: dosya henüz yok */
  }
  state.roots = state.roots || { videos: [], music: [], pictures: [] };
  state.resume = state.resume || {};
  state.settings = state.settings || {};
  if (!state.seeded) {
    const home = os.homedir();
    // Bir klasör adının olası yerleri (ev klasörü ve OneDrive), yalnızca var olanlar
    const cand = (n) => [path.join(home, n), path.join(home, 'OneDrive', n)].filter(exists);
    for (const [k, n] of [
      ['videos', 'Videos'],
      ['music', 'Music'],
      ['pictures', 'Pictures'],
    ])
      // new Set: aynı klasör iki kez eklenmesin
      state.roots[k] = [...new Set(state.roots[k].concat(cand(n)))];
    state.seeded = true;
    saveState();
  }
}
let saveTimer = null;
// Durumu diske yazar. Yazma 150 ms ertelenir ve her yeni çağrı zamanlayıcıyı baştan
// başlatır (debounce): art arda gelen kayıtlar (ör. oynatırken her birkaç saniyede bir
// konum) tek bir dosya yazımında birleşir.
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  }, 150);
}

// ---------------------------------------------------------------- okuyucular ve önbellekler
// Etiket önbelleğinin sürümü: ayrıştırıcılar yeni bir alan okumaya başlayınca artırılır;
// eski sürümle kaydedilmiş girdiler geçersiz sayılır ve dosya yeniden okunur.
const TAG_VERSION = 3;
// Etiket önbelleği: { dosyaYolu: { v, mtime, size, tags } }
let tagCache = {};
try {
  tagCache = JSON.parse(fs.readFileSync(TAGCACHE_FILE, 'utf8'));
} catch {
  /* önbellek dosyası yok */
}
// Önbellek değiştiyse 4 saniyede bir diske yazılır (her dosyada bir yazım çok pahalı olurdu).
// unref(): bu zamanlayıcı tek başına Node sürecini açık tutmaz
let tagCacheDirty = false;
setInterval(() => {
  if (!tagCacheDirty) return;
  tagCacheDirty = false;
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFile(TAGCACHE_FILE, JSON.stringify(tagCache), () => {});
}, 4000).unref();

/**
 * Bir dosyayı açar, parsers.js'in Reader'ına bağlar ve fn'i çalıştırır. Reader istenen
 * bayt aralığını dosyadan doğrudan okur (dosyanın tamamı belleğe alınmaz). Dosya,
 * fn hata verse bile finally bloğunda kapatılır.
 * @param {string} file dosya yolu
 * @param {(reader: object, st: fs.Stats) => Promise<*>} fn okuyucuyla yapılacak iş
 * @returns {Promise<*>} fn'in sonucu
 */
async function withReader(file, fn) {
  const fd = await fsp.open(file, 'r');
  const st = await fd.stat();
  const reader = new P.Reader(async (pos, len) => {
    const b = Buffer.alloc(len);
    const { bytesRead } = await fd.read(b, 0, len, pos);
    // Dosyanın sonuna yakın okumalarda istenenden az bayt gelebilir
    return b.subarray(0, bytesRead);
  }, st.size);
  try {
    return await fn(reader, st);
  } finally {
    await fd.close();
  }
}
// Klasör kapağı önbelleği: { klasör: kapak yolu ya da null }
const folderCoverCache = new Map();
// Bir klasördeki kapak resmini (folder.jpg, cover.png ... ; P.COVER_NAMES sırasıyla) bulur.
// Dosya adları büyük / küçük harf farkı gözetmeden karşılaştırılır ("Folder.JPG" de olur).
async function folderCover(dir) {
  if (folderCoverCache.has(dir)) return folderCoverCache.get(dir);
  let found = null;
  try {
    const names = await fsp.readdir(dir);
    const lower = new Map(names.map((n) => [n.toLowerCase(), n]));
    for (const c of P.COVER_NAMES)
      if (lower.has(c)) {
        found = path.join(dir, lower.get(c));
        break;
      }
  } catch {
    /* klasör okunamadı: kapak yok */
  }
  folderCoverCache.set(dir, found);
  return found;
}
/**
 * Bir dosyanın etiketlerini verir; önbellekte geçerli bir kayıt varsa dosya okunmaz.
 * Kayıt geçerlidir: sürüm aynıysa ve dosyanın değiştirilme zamanı (mtime) ile boyutu
 * değişmemişse. Okuma hatası (bozuk dosya) boş etiket ({}) olarak döner; dosya yoksa null.
 * @param {string} file dosya yolu
 * @returns {Promise<object|null>}
 */
async function tagsFor(file) {
  let st;
  try {
    st = await fsp.stat(file);
  } catch {
    return null;
  }
  const c = tagCache[file];
  if (c && c.v === TAG_VERSION && c.mtime === st.mtimeMs && c.size === st.size) return c.tags;
  // Kapak baytları istenmez (false): önbellekte yalnızca kapağın türü tutulur
  try {
    const tags = await withReader(file, (r) => P.readTags(r, path.basename(file), false));
    tagCache[file] = { v: TAG_VERSION, mtime: st.mtimeMs, size: st.size, tags };
    tagCacheDirty = true;
    return tags;
  } catch {
    return {};
  }
}
// Bellekteki altyazı önbelleği (en çok ~40 altyazı)
const subCache = new Map();
/**
 * Bir MKV altyazı parçasını WebVTT olarak verir. Çıkarma pahalıdır (bütün dosya baştan sona
 * dolaşılır), bu yüzden iki önbellek vardır: bellekte (Map) ve diskte (data/subs/*.vtt).
 * Anahtar dosya yolu + parça numarası + değiştirilme zamanıdır; dosya değişince eski kayıt
 * kendiliğinden kullanılmaz olur. Disk dosyasının adı anahtarın SHA-1 özetidir (yollardaki
 * \ / : gibi karakterler dosya adında kullanılamaz).
 * @param {string} file video dosyası
 * @param {number} trackNo altyazı parçası
 * @param {number} mtime dosyanın değiştirilme zamanı
 * @returns {Promise<string|null>} WebVTT metni
 */
async function cachedSubs(file, trackNo, mtime) {
  const key = `${file}|${trackNo}|${mtime}`;
  if (subCache.has(key)) return subCache.get(key);
  const dir = path.join(DATA, 'subs');
  fs.mkdirSync(dir, { recursive: true });
  const disk = path.join(dir, crypto.createHash('sha1').update(key).digest('hex') + '.vtt');
  let vtt = null;
  // Önce diskteki önbellek denenir; yoksa altyazı dosyadan çıkarılır ve diske yazılır
  try {
    vtt = await fsp.readFile(disk, 'utf8');
  } catch {
    vtt = await withReader(file, (r) => P.mkvExtractSubs(r, trackNo));
    if (vtt) fs.writeFile(disk, vtt, () => {});
  }
  // Bellek sınırı: Map ekleme sırasını korur, ilk anahtar en eski kayıttır ve o silinir
  if (subCache.size > 40) subCache.delete(subCache.keys().next().value);
  subCache.set(key, vtt);
  return vtt;
}

// ---------------------------------------------------------------- sürücüler ve listeleme
/**
 * Sürücüleri listeler (Bilgisayar ekranı için). Windows'ta A: - Z: harfleri tek tek
 * denenir (65-90 "A"-"Z"nin karakter kodlarıdır); erişilebilenler toplam ve boş alanlarıyla
 * döner. Diğer sistemlerde tek kök "/" vardır. statfs blok sayısı x blok boyutu = bayt.
 * @returns {Promise<{name: string, path: string, total: number, free: number}[]>}
 */
async function listDrives() {
  if (!IS_WIN) {
    const st = await fsp.statfs('/').catch(() => null);
    return [
      {
        name: '/',
        path: '/',
        total: st ? st.blocks * st.bsize : 0,
        free: st ? st.bavail * st.bsize : 0,
      },
    ];
  }
  const out = [];
  for (let c = 65; c <= 90; c++) {
    const root = String.fromCharCode(c) + ':\\';
    try {
      await fsp.access(root);
      const st = await fsp.statfs(root).catch(() => null);
      out.push({
        name: String.fromCharCode(c) + ':',
        path: root,
        total: st ? st.blocks * st.bsize : 0,
        free: st ? st.bavail * st.bsize : 0,
      });
    } catch {
      /* sürücü yok ya da hazır değil (boş kart okuyucu gibi) */
    }
  }
  return out;
}
/**
 * Bir klasörün içeriğini listeler (gezinme ekranı için): alt klasörler ve yalnızca medya
 * dosyaları (video, ses, resim). "$" ile başlayan sistem öğeleri gizlenir. Altyazılar da
 * listelenmez: videonun yanında otomatik bulunurlar.
 * @param {string} dir klasör yolu
 * @returns {Promise<object[]>} { name, path, kind, size?, mtime? } girdileri
 */
async function listDir(dir) {
  // withFileTypes: her girdinin türü (klasör / dosya / bağlantı) ayrı bir stat çağrısı
  // gerekmeden gelir
  const ents = await fsp.readdir(dir, { withFileTypes: true });
  const out = [];
  for (const d of ents) {
    if (d.name.startsWith('$') || d.name === 'System Volume Information') continue;
    const full = path.join(dir, d.name);
    let isDir = d.isDirectory();
    // Sembolik bağlantının gösterdiği yere bakılır; kırık bağlantılar atlanır
    if (d.isSymbolicLink()) {
      try {
        isDir = (await fsp.stat(full)).isDirectory();
      } catch {
        continue;
      }
    }
    if (isDir) {
      out.push({ name: d.name, path: full, kind: 'dir' });
      continue;
    }
    const kind = P.kindOf(d.name);
    if (kind === 'file' || kind === 'subs') continue;
    let st;
    try {
      st = await fsp.stat(full);
    } catch {
      continue;
    }
    out.push({ name: d.name, path: full, kind, size: st.size, mtime: st.mtimeMs });
  }
  return out;
}
/**
 * Bir kök klasörün altındaki istenen türdeki bütün dosyaları bulur (kütüphane taraması).
 * Genişlik öncelikli dolaşır: bir kuyruk tutulur, her adımda 16 klasör aynı anda okunur
 * (disk beklemeleri üst üste biner, tarama hızlanır). Sınırlar: süre (varsayılan 25 sn),
 * dosya sayısı (40 000) ve derinlik (8). Bir sınıra takılınca o ana kadar bulunanlar
 * truncated: true ile döner (yanıttaki bu bayrak listenin eksik olabileceğini bildirir).
 * @param {string} root kök klasör
 * @param {string[]} kinds istenen türler (ör. ['video'] ya da ['audio'])
 * @param {{budgetMs?: number, max?: number, depth?: number}} opts sınırlar
 * @returns {Promise<{files: object[], truncated: boolean}>}
 */
async function scanTree(root, kinds, opts) {
  const files = [];
  const deadline = Date.now() + (opts.budgetMs || 25000);
  const maxFiles = opts.max || 40000;
  const queue = [{ dir: root, depth: 0 }];
  while (queue.length) {
    if (Date.now() > deadline || files.length >= maxFiles) break;
    // Kuyruğun başından en çok 16 klasör alınır (splice onları kuyruktan çıkarır)
    const batch = queue.splice(0, 16);
    await Promise.all(
      batch.map(async ({ dir, depth }) => {
        let ents;
        try {
          ents = await fsp.readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const d of ents) {
          const full = path.join(dir, d.name);
          if (d.isDirectory()) {
            // Alt klasör kuyruğa eklenir; atlanan klasörler, gizli (".") ve sistem ("$")
            // klasörleri hariç
            if (
              depth < (opts.depth || 8) &&
              !SKIP_DIRS.has(d.name.toLowerCase()) &&
              !d.name.startsWith('.') &&
              !d.name.startsWith('$')
            )
              queue.push({ dir: full, depth: depth + 1 });
            continue;
          }
          if (!d.isFile()) continue;
          const kind = P.kindOf(d.name);
          if (!kinds.includes(kind)) continue;
          let st;
          try {
            st = await fsp.stat(full);
          } catch {
            continue;
          }
          files.push({ name: d.name, path: full, dir, kind, size: st.size, mtime: st.mtimeMs });
        }
      }),
    );
  }
  // Doğal sıralama: numeric "Bölüm 2"yi "Bölüm 10"dan önce koyar; sensitivity 'base'
  // büyük / küçük harf ve aksan farkını yok sayar
  files.sort((a, b) =>
    a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' }),
  );
  // Kuyrukta okunmamış klasör kaldıysa tarama bir sınıra takılmıştır
  return { files, truncated: queue.length > 0 };
}
// Bir videonun yanındaki altyazı dosyaları ("Film.srt", "Film.tr.srt", "Film.en.ass" ...),
// dosya adı olarak, en yalın ad önce (önce kısa ad, sonra alfabetik). Ad videonun adından
// sonra bir noktayla devam etmelidir; böylece "Dizi - 1.mkv", "Dizi - 10.srt"yi almaz.
async function findSidecars(video) {
  const prefix =
    path
      .basename(video)
      .replace(/\.[^.]+$/, '')
      .toLowerCase() + '.';
  let names;
  try {
    names = await fsp.readdir(path.dirname(video));
  } catch {
    return [];
  }
  return names
    .filter((n) => n.toLowerCase().startsWith(prefix) && P.kindOf(n) === 'subs')
    .sort((a, b) => a.length - b.length || a.localeCompare(b));
}

// ---------------------------------------------------------------- HTTP
/**
 * Bir yanıt gönderir. Nesne ya da dizi gövdeler JSON'a çevrilir; metin ve bayt (Buffer,
 * Uint8Array) gövdeler olduğu gibi gider. Varsayılan "no-store": API yanıtları
 * önbelleğe alınmaz (klasör içeriği her an değişebilir).
 * @param {http.ServerResponse} res yanıt
 * @param {number} code HTTP durum kodu
 * @param {*} body gövde
 * @param {object} [headers] ek başlıklar (varsayılanları ezer)
 */
function send(res, code, body, headers) {
  const h = Object.assign({ 'Cache-Control': 'no-store' }, headers || {});
  if (body && typeof body === 'object' && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)) {
    body = JSON.stringify(body);
    h['Content-Type'] = 'application/json; charset=utf-8';
  }
  res.writeHead(code, h);
  res.end(body);
}
// İsteğin gövdesini parça parça toplar ve JSON olarak çözer (gövde yoksa null). 8 MB'tan
// büyük gövdeler reddedilir: belleği doldurmaya çalışan isteklere karşı bir sınır.
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > 8 * 1024 * 1024) {
        reject(new Error('too big'));
        req.destroy();
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null);
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}
/**
 * Bir dosyayı akış (stream) olarak gönderir; HTTP Range isteklerini destekler. Video
 * oynatıcı sarma yapınca tarayıcı "Range: bytes=başlangıç-bitiş" ister; sunucu yalnızca o
 * aralığı 206 Partial Content ile gönderir. Range desteği olmadan büyük bir videoda
 * ileri sarmak mümkün olmazdı (tarayıcı bütün dosyayı baştan indirmek zorunda kalırdı).
 * @param {http.IncomingMessage} req istek
 * @param {http.ServerResponse} res yanıt
 * @param {string} file dosya yolu
 * @param {string} mime Content-Type
 * @param {string} [cache] Cache-Control değeri (varsayılan bir saat özel önbellek)
 */
async function streamFile(req, res, file, mime, cache) {
  let st;
  try {
    st = await fsp.stat(file);
  } catch {
    return send(res, 404, 'not found');
  }
  if (!st.isFile()) return send(res, 404, 'not a file');
  const headers = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Last-Modified': st.mtime.toUTCString(),
    'Cache-Control': cache || 'private, max-age=3600',
  };
  // Sayfa dosyaları (no-cache): tarayıcının elindeki kopya güncelse 304 Not Modified
  // döner, dosya yeniden gönderilmez
  if (cache === 'no-cache' && req.headers['if-modified-since'] === st.mtime.toUTCString()) {
    res.writeHead(304);
    return res.end();
  }
  let start = 0,
    end = st.size - 1,
    code = 200;
  // Range başlığı üç biçimde gelebilir: "bytes=100-199" (aralık), "bytes=100-" (100'den
  // sona kadar), "bytes=-500" (son 500 bayt)
  const m = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
  if (m) {
    if (m[1]) start = parseInt(m[1], 10);
    if (m[2]) end = parseInt(m[2], 10);
    // "bytes=-500": son N bayt
    if (!m[1] && m[2]) {
      start = Math.max(0, st.size - parseInt(m[2], 10));
      end = st.size - 1;
    }
    end = Math.min(end, st.size - 1);
    // Karşılanamayan aralık: 416 Range Not Satisfiable (dosyanın boyutu bildirilir)
    if (start > end || start >= st.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
      return res.end();
    }
    code = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(code, headers);
  // HEAD isteği: yalnızca başlıklar (gövde yok)
  if (req.method === 'HEAD') return res.end();
  // Dosya parça parça okunup yanıta aktarılır (pipe); bellekte bütün dosya tutulmaz.
  // Okuma hatasında bağlantı kapatılır; istemci bağlantıyı kapatırsa (ör. kullanıcı
  // başka yere sardı) okuma da durdurulur
  const s = fs.createReadStream(file, { start, end });
  s.on('error', () => res.destroy());
  res.on('close', () => s.destroy());
  s.pipe(res);
}

/**
 * /api/... isteklerini yönlendirir. Uçlar:
 *   drives   sürücüler            home     ev klasörü ve özel klasörler
 *   ls       bir klasörün içeriği scan     kök altındaki bütün medya dosyaları
 *   tags     etiketler (POST)     cover    gömülü ya da klasör kapağı
 *   subs     altyazı (WebVTT)     tracks   MKV parçaları, bölümler, yan altyazılar
 *   state    uygulama durumu      kiyora   Kiyora uygulamasının kök klasörleri
 * @param {http.IncomingMessage} req istek
 * @param {http.ServerResponse} res yanıt
 * @param {URL} u isteğin ayrıştırılmış adresi
 */
async function handleApi(req, res, u) {
  const q = u.searchParams;
  // "/api/" (5 karakter) atılınca kalan uç adıdır
  const route = u.pathname.slice(5);
  // ?path= parametresini güvenli yola çevirir; uygun değilse 400 hatası fırlatır
  const p = () => {
    const s = safePath(q.get('path'));
    if (!s) throw Object.assign(new Error('bad path'), { code: 400 });
    return s;
  };
  switch (route) {
    case 'drives':
      return send(res, 200, await listDrives());
    // Ev klasörü, kullanıcı ve bilgisayar adı, var olan özel klasörler ve OneDrive
    case 'home': {
      const home = os.homedir();
      return send(res, 200, {
        home,
        user: os.userInfo().username,
        host: os.hostname(),
        platform: process.platform,
        special: ['Desktop', 'Downloads', 'Documents', 'Videos', 'Music', 'Pictures']
          .map((n) => ({ name: n, path: path.join(home, n) }))
          .filter((x) => exists(x.path)),
        onedrive: exists(path.join(home, 'OneDrive')) ? path.join(home, 'OneDrive') : null,
      });
    }
    case 'ls': {
      const dir = p();
      const entries = await listDir(dir);
      // Sürücü kökünde dirname yolun kendisini verir: üst klasör yok (null)
      const parent = path.dirname(dir);
      return send(res, 200, {
        path: dir,
        name: path.basename(dir) || dir,
        parent: parent === dir ? null : parent,
        entries,
      });
    }
    case 'scan': {
      const dir = p();
      return send(
        res,
        200,
        await scanTree(dir, (q.get('kinds') || 'video').split(','), {
          depth: parseInt(q.get('depth') || '8', 10),
          max: parseInt(q.get('max') || '40000', 10),
        }),
      );
    }
    // Çok sayıda dosyanın etiketi tek istekte (yol listesi URL'ye sığmaz, bu yüzden POST)
    case 'tags': {
      if (req.method !== 'POST') return send(res, 405, 'POST');
      const body = await readBody(req);
      // Yollar denetlenir, geçersizler atılır; bir istekte en çok 4000 dosya
      const paths = ((body && body.paths) || []).map(safePath).filter(Boolean).slice(0, 4000);
      const out = {};
      let i = 0;
      // 8 "işçi" aynı sıradaki listeden (paylaşılan i sayacı) dosya alır: aynı anda en çok
      // 8 dosya okunur. Hepsini birden açmak dosya tanıtıcılarını tüketirdi.
      await Promise.all(
        Array.from({ length: 8 }, async () => {
          while (i < paths.length) {
            const f = paths[i++];
            const t = await tagsFor(f);
            if (!t) continue;
            // Gömülü kapağı olmayan dosyaya klasör kapağı eklenir
            const fc = t.cover ? null : await folderCover(path.dirname(f));
            out[f] = Object.assign({}, t, fc ? { folderCover: fc } : {});
          }
        }),
      );
      return send(res, 200, out);
    }
    // Kapak resmi: önce dosyaya gömülü kapak, yoksa klasör kapağı, o da yoksa 404
    case 'cover': {
      const f = p();
      try {
        const t = await withReader(f, (r) => P.readTags(r, path.basename(f), true));
        // Uint8Array'in baktığı bellek bölgesi kopyalanmadan Buffer'a sarılır; kapaklar
        // değişmediği için bir gün önbelleğe alınabilir
        if (t.coverData)
          return send(
            res,
            200,
            Buffer.from(t.coverData.buffer, t.coverData.byteOffset, t.coverData.length),
            { 'Content-Type': t.cover, 'Cache-Control': 'private, max-age=86400' },
          );
      } catch {
        /* okunamayan dosya: klasör kapağına geç */
      }
      const fc = await folderCover(path.dirname(f));
      if (fc) return streamFile(req, res, fc, mimeOf(fc));
      return send(res, 404, 'no cover');
    }
    // Altyazı: ?track=N ile MKV'nin içindeki parça, yoksa videonun yanındaki dosya
    case 'subs': {
      const f = p();
      const track = q.get('track');
      let vtt;
      if (track != null) {
        const st = await fsp.stat(f);
        vtt = await cachedSubs(f, parseInt(track, 10), st.mtimeMs);
      } else {
        // Yalnızca gerçekten videonun yanında duran bir dosya okunur (istemci bir dosya adı
        // gönderse bile listede yoksa okunmaz; başka bir yerdeki dosyaya ulaşılamaz);
        // ad verilmemişse ilki
        const names = await findSidecars(f);
        const wanted = q.get('file');
        const name = wanted == null ? names[0] : names.find((n) => n === wanted);
        if (name) {
          const bytes = await fsp.readFile(path.join(path.dirname(f), name));
          vtt = P.srtToVtt(P.decodeSubtitleBytes(bytes));
        }
      }
      if (!vtt) return send(res, 404, 'no subs');
      return send(res, 200, vtt, { 'Content-Type': 'text/vtt; charset=utf-8' });
    }
    // Videonun parçaları: altyazılar, ses parçaları, bölümler ve yandaki altyazı dosyaları
    case 'tracks': {
      const f = p();
      const out = {
        subs: [],
        audio: [],
        chapters: [],
        sidecars: (await findSidecars(f)).map((name) => ({ name })),
        pictureSubtitleCount: 0, // tarayıcının gösteremediği PGS / VobSub (resim) parçaları
      };
      if (/\.(mkv|webm)$/i.test(f)) {
        try {
          const info = await withReader(f, (r) => P.mkvInfo(r));
          if (info) {
            // Metin altyazıları (SRT türü UTF8 ve ASS / SSA) WebVTT'ye çevrilebilir;
            // resim altyazıları yalnızca sayılır (menüde "gösterilemiyor" notu için)
            const isText = (t) => /S_TEXT\/(UTF8|ASS|SSA)/i.test(t.codec);
            out.pictureSubtitleCount = info.tracks.filter(
              (t) => t.type === 17 && !isText(t),
            ).length;
            out.subs = info.tracks
              .filter((t) => t.type === 17 && isText(t))
              .map((t) => ({
                n: t.n,
                lang: t.lang,
                langIETF: t.langIETF,
                name: t.name,
                default: t.default,
                forced: t.forced,
                kind: /ASS|SSA/i.test(t.codec) ? 'ass' : 'srt',
              }));
            out.audio = info.tracks
              .filter((t) => t.type === 2)
              .map((t) => ({
                n: t.n,
                lang: t.lang,
                name: t.name,
                default: t.default,
                // "A_AAC" -> "AAC": Matroska'nın ses öneki atılır
                codec: t.codec.replace(/^A_/, ''),
              }));
            out.chapters = info.chapters;
          }
        } catch {
          /* okunamayan dosya: yalnızca yan altyazılar döner */
        }
      }
      return send(res, 200, out);
    }
    // Uygulama durumu: GET okur; POST yalnızca gönderilen alanları günceller (kökler
    // değiştirilir, ayarlar ve kaldığı yerler birleştirilir, clearResume bir kaydı siler)
    case 'state': {
      if (req.method === 'GET') return send(res, 200, state);
      const body = await readBody(req);
      if (body && typeof body === 'object') {
        if (body.roots) state.roots = body.roots;
        if (body.settings) Object.assign(state.settings, body.settings);
        if (body.resume) Object.assign(state.resume, body.resume);
        if (body.clearResume) delete state.resume[body.clearResume];
        saveState();
      }
      return send(res, 200, state);
    }
    // Aynı bilgisayarda Kiyora (WPF medya merkezi) kuruluysa onun kök klasörleri; ayarlar
    // ekranındaki Kiyora'dan klasör aktarma seçeneği kullanır
    case 'kiyora': {
      const f = path.join(process.env.APPDATA || '', 'Kiyora', 'settings.json');
      try {
        const k = JSON.parse(await fsp.readFile(f, 'utf8'));
        return send(res, 200, {
          videos: k.Roots || [],
          music: k.MusicRoots || [],
          pictures: k.PictureRoots || [],
        });
      } catch {
        return send(res, 404, { error: 'no kiyora' });
      }
    }
    default:
      return send(res, 404, { error: 'unknown route' });
  }
}
/**
 * Sayfanın dosyalarını sunar. Yol normalize edilir ve yalnızca proje klasörünün içindeki
 * index.html ile STATIC_FOLDERS klasörlerindeki dosyalar verilir. "../" ile proje dışına
 * çıkmaya çalışan istekler (path traversal) startsWith(ROOT) denetimine takılır.
 * @param {http.IncomingMessage} req istek
 * @param {http.ServerResponse} res yanıt
 * @param {string} pathname istenen yol (ör. "/css/style.css")
 */
async function serveStatic(req, res, pathname) {
  // %20 gibi kodlanmış karakterler çözülür
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  // Proje klasörüne göre ilk klasör adı (ör. "css")
  const topLevel = path.relative(ROOT, file).split(path.sep)[0];
  const isPagePart = file === path.join(ROOT, 'index.html') || STATIC_FOLDERS.includes(topLevel);
  if (!file.startsWith(ROOT) || !isPagePart) return send(res, 404, 'not found');
  try {
    const st = await fsp.stat(file);
    if (!st.isFile()) throw new Error();
  } catch {
    return send(res, 404, 'not found');
  }
  // Sayfa kendi yanıtında bu başlığa bakarak server.js'in burada olduğunu anlar
  // (bkz. js/source.js); dosyadan ya da GitHub Pages'ten açılınca başlık yoktur
  res.setHeader('X-Whistler-Server', '1');
  return streamFile(
    req,
    res,
    file,
    STATIC_MIME[P.extOf(file)] || 'application/octet-stream',
    'no-cache',
  );
}
// Ana istek işleyicisi: /api/... -> handleApi, /media -> dosya akışı, geri kalanı -> sayfa
const server = http.createServer(async (req, res) => {
  // req.url yalnızca yol ve sorgudur; URL sınıfı mutlak adres istediği için sahte bir
  // taban ("http://x") verilir
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname.startsWith('/api/')) return await handleApi(req, res, u);
    // /media?path=...: medya dosyasının kendisi (video / ses öğesinin src'si); ?mime= ile
    // tür elle verilebilir (tarayıcının oynatabileceği türü bildirmek için)
    if (u.pathname === '/media') {
      const f = safePath(u.searchParams.get('path'));
      if (!f) return send(res, 400, 'bad path');
      return await streamFile(req, res, f, u.searchParams.get('mime') || mimeOf(f));
    }
    return await serveStatic(req, res, u.pathname);
  } catch (e) {
    // Hata türüne göre HTTP kodu: 400 bizim fırlattığımız "kötü yol", ENOENT dosya yok
    // (404), EACCES / EPERM erişim izni yok (403), geri kalanı sunucu hatası (500)
    const code =
      e.code === 400
        ? 400
        : e.code === 'ENOENT'
          ? 404
          : e.code === 'EACCES' || e.code === 'EPERM'
            ? 403
            : 500;
    send(res, code, { error: String(e.message || e) });
  }
});
// Başlangıç: durumu yükle, sunucuyu dinlemeye başlat
loadState();
server.listen(PORT, HOST, () => {
  // 0.0.0.0 "bütün ağ arayüzleri" demektir; tarayıcıda açılacak adres localhost olur
  const url = `http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`;
  console.log(`\n  Whistler Media Center (server mode)\n  ${url}\n`);
  // Ağa açık bağlanıldıysa uyarı: bütün sürücüler ağdan okunabilir (parola yok)
  if (HOST !== '127.0.0.1' && HOST !== 'localhost')
    console.log(
      '  ! bound to ' + HOST + ' - every drive on this PC is readable from the network.\n',
    );
  // --open: işletim sistemine göre varsayılan tarayıcıyı açan komut (Windows start,
  // macOS open, Linux xdg-open)
  if (argv.includes('--open'))
    require('child_process').exec(
      IS_WIN
        ? `start "" "${url}"`
        : process.platform === 'darwin'
          ? `open "${url}"`
          : `xdg-open "${url}"`,
    );
});
