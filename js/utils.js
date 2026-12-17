'use strict';
/* utils.js — bütün betiklerin ortak kullandığı küçük yardımcı fonksiyonlar.

   Beş grup vardır: DOM öğesi bulma ve oluşturma, sayı ve metin biçimlendirme, dosya yolu
   işlemleri, liste sıralama / karıştırma ve hata bildirme. Buradaki hiçbir fonksiyon
   ekranları ya da medyayı bilmez; hepsi genel amaçlıdır. Dosya ilk yüklenen betiktir, bu
   yüzden diğer bütün dosyalar bu fonksiyonları kullanabilir. */

// ---------------------------------------------------------------- DOM (sayfa öğeleri)

/**
 * Bir CSS seçicisine uyan İLK öğeyi bulur (document.querySelector'ın kısa yazımı).
 * @param {string} selector CSS seçicisi, ör. '#screen-host' ya da '.tile-grid'
 * @param {ParentNode} [parent] aramanın yapılacağı yer; verilmezse bütün belge
 * @returns {Element|null} bulunan öğe; hiçbiri uymazsa null
 */
function selectElement(selector, parent = document) {
  return parent.querySelector(selector);
}

/**
 * Yeni bir öğe oluşturur (document.createElement); istenirse sınıf adını ve metnini de yazar.
 * Metin her zaman textContent ile yazılır: içinde HTML olsa bile çalıştırılmaz, düz metin
 * olarak görünür (güvenlik için innerHTML hiç kullanılmaz).
 * @param {string} tagName etiket adı, ör. 'li', 'span', 'button'
 * @param {string} [className] verilecek sınıf adı (boşsa sınıf eklenmez)
 * @param {string|number|null} [text] öğenin metni (null ya da undefined ise yazılmaz)
 * @returns {HTMLElement} oluşturulan öğe (henüz sayfaya eklenmemiştir)
 */
function createElement(tagName, className = '', text = null) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  // 0 sayısı da geçerli bir metindir; bu yüzden yalnızca null / undefined dışarıda bırakılır
  if (text !== null && text !== undefined) element.textContent = String(text);
  return element;
}

/**
 * Farenin son gerçek hareketinin yeri. Liste klavyeyle kaydırılınca ya da yeniden çizilince,
 * hiç kıpırdamayan farenin altına yeni bir öğe gelir ve tarayıcı bunun için de "mouseover"
 * gönderir. O olay farenin son hareketiyle aynı noktadadır; gerçek bir fare hareketinde ise
 * mouseover, yeni noktanın mousemove olayından önce gelir. delegateItemEvents bu farkla,
 * yerinde duran farenin ok tuşlarıyla seçilen öğeyi geri çalmasını önler.
 */
const lastPointer = { x: NaN, y: NaN };
document.addEventListener(
  'mousemove',
  (event) => {
    lastPointer.x = event.clientX;
    lastPointer.y = event.clientY;
  },
  { capture: true, passive: true },
);

/**
 * Olay yetkilendirme (event delegation): bir kapsayıcıya eklenen TEK dinleyici, içindeki
 * bütün öğelerin olaylarını yönetir. Öğeler sonradan yeniden çizilse bile dinleyici kapsayıcıda
 * durduğu için yeniden eklemek gerekmez; yüzlerce öğeli listede yüzlerce dinleyici oluşmaz.
 *
 * Nasıl çalışır: her öğe kendi sırasını data-index niteliğinde taşır. Olay, tıklanan iç
 * öğeden kapsayıcıya doğru "kabarcıklanır" (bubbling).
 *  - event.target: farenin gerçekten üzerinde olduğu öğe (öğenin içindeki bir yazı ya da simge
 *    olabilir);
 *  - closest('[data-index]'): oradan yukarı doğru çıkarak data-index taşıyan öğeyi bulur;
 *  - event.currentTarget: dinleyicinin bağlı olduğu kapsayıcının kendisi.
 * @param {HTMLElement} container öğeleri barındıran liste, ızgara ya da menü
 * @param {object} handlers çağrılacak fonksiyonlar
 * @param {(index: number, event: MouseEvent) => void} [handlers.onHover] fare bir öğenin
 *   üzerine geldi
 * @param {(index: number, event: MouseEvent) => void} [handlers.onClick] bir öğe tıklandı
 */
function delegateItemEvents(container, { onHover, onClick }) {
  /**
   * Olayın gerçekleştiği öğenin data-index değerini bulur.
   * @returns {number} öğenin sırası; olay bir öğenin üzerinde değilse -1
   */
  const indexOfItem = (event) => {
    // Metin düğümü gibi Element olmayan hedeflerde closest() yoktur
    if (!(event.target instanceof Element)) return -1;
    const item = event.target.closest('[data-index]');
    // Bulunan öğe bu kapsayıcının içinde olmalı (iç içe listelerde başka listenin öğesi olmasın)
    if (!item || !event.currentTarget.contains(item)) return -1;
    // dataset.index metindir ("3"); Number ile sayıya çevrilir
    return Number(item.dataset.index);
  };
  // Yalnızca istenen olaylar için dinleyici eklenir
  if (onHover) {
    // mouseover kabarcıklanır (mouseenter kabarcıklanmaz): tek dinleyici için bu yüzden seçildi
    container.addEventListener('mouseover', (event) => {
      // Fare kıpırdamadı, altındaki öğe değişti (kaydırma / yeniden çizim): seçim yerinde kalsın
      if (event.clientX === lastPointer.x && event.clientY === lastPointer.y) return;
      const index = indexOfItem(event);
      if (index >= 0) onHover(index, event);
    });
  }
  if (onClick) {
    container.addEventListener('click', (event) => {
      const index = indexOfItem(event);
      if (index >= 0) onClick(index, event);
    });
  }
}

/**
 * index.html'deki bir <template> öğesini kopyalar ve kopyanın kök öğesini döndürür.
 * Ekranların HTML yapısı JavaScript içinde metin olarak yazılmaz; index.html'deki şablonlarda
 * durur. Şablonun içeriği (template.content) sayfada görünmez; cloneNode(true) onun alt
 * öğeleriyle birlikte derin bir kopyasını çıkarır. Kopya daha sonra doldurulup sayfaya eklenir.
 * @param {string} templateId <template> öğesinin id değeri, ör. 'start-screen-template'
 * @returns {HTMLElement} şablonun ilk öğesinin kopyası
 * @throws {Error} şablon yoksa ya da boşsa: hata, eksik şablonun adını söyler
 */
function cloneTemplate(templateId) {
  const template = document.getElementById(templateId);
  // instanceof denetimi: aynı id'li başka bir öğe varsa yanlışlıkla onu kopyalamayalım
  if (!(template instanceof HTMLTemplateElement) || !template.content.firstElementChild) {
    throw new Error(`Template "${templateId}" is missing from index.html`);
  }
  // Kopyadaki arayüz yazıları seçili dile çevrilir (i18n.js); İngilizcede bir şey değişmez
  return translateElement(template.content.firstElementChild.cloneNode(true));
}

// SVG öğeleri HTML'den farklı bir ad alanında (namespace) oluşturulmalıdır
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/**
 * index.html'deki simge setinin (SVG sprite) bir <symbol> öğesine bağlanan bir simge oluşturur.
 * Simgenin çizimi bir kez index.html'de tanımlıdır; <use href="#icon-..."> onu her yerde
 * yeniden kullanır. aria-hidden, simgenin ekran okuyuculara ayrıca okunmamasını sağlar
 * (yanında zaten metin vardır).
 * @param {string} iconName symbol id'sinde "icon-" sonrası kısım, ör. "folder"
 * @returns {SVGSVGElement} oluşturulan <svg> öğesi
 */
function createIcon(iconName) {
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NAMESPACE, 'use');
  use.setAttribute('href', `#icon-${iconName}`);
  svg.appendChild(use);
  return svg;
}

/**
 * Bir öğenin içine tek bir simge koyar; öğede önceden ne varsa kaldırılır.
 * @param {Element} element simgenin konacağı öğe
 * @param {string} iconName simgenin adı
 */
function setIcon(element, iconName) {
  element.replaceChildren(createIcon(iconName));
}

// Hangi öğe türünün hangi simgeyle gösterileceği (tür adı -> simge adı)
const KIND_ICONS = {
  dir: 'folder',
  video: 'film',
  audio: 'note',
  image: 'picture',
  drive: 'drive',
  album: 'disc',
  up: 'up',
  gear: 'gear',
  plus: 'plus',
  search: 'search',
  person: 'person',
};

/**
 * @param {string} kind öğe türü, ör. 'video'
 * @returns {string} türün simge adı; tür bilinmiyorsa klasör simgesi
 */
function iconNameForKind(kind) {
  return KIND_ICONS[kind] || 'folder';
}

/**
 * İsteğe bağlı bir parçanın metnini yazar; gösterilecek metin yoksa parçayı gizler
 * (ör. alt başlığı olmayan bir karoda boş satır kalmasın).
 * @param {HTMLElement} element metni yazılacak öğe
 * @param {string|number|null|undefined} text yazılacak metin
 */
function setOptionalText(element, text) {
  // Metin var mı? null, undefined ve boş metin "yok" sayılır; 0 ise geçerli bir metindir
  const hasText = text !== null && text !== undefined && text !== '';
  element.hidden = !hasText;
  element.textContent = hasText ? String(text) : '';
}

// ---------------------------------------------------------------- sayılar ve metin

/**
 * Bir sayıyı en küçük ve en büyük değer arasında tutar (ör. ses düzeyi 0 - 100).
 * @param {number} value sınırlanacak sayı
 * @param {number} minimum alt sınır
 * @param {number} maximum üst sınır
 * @returns {number} sınırlar içine çekilmiş sayı
 */
function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

/**
 * Bir süreyi d:ss biçiminde, bir saatten uzunsa s:dd:ss biçiminde yazar (ör. 4:05, 1:02:09).
 * Parametre denetlenir: sayı değilse, sonsuzsa ya da negatifse güvenli değer "0:00" döner;
 * böylece video süresi henüz bilinmezken (NaN) ekranda "NaN:NaN" görünmez.
 * @param {number} totalSeconds toplam saniye
 * @returns {string} biçimlenmiş süre
 */
function formatTime(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const wholeSeconds = Math.floor(totalSeconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  // padStart: tek haneli sayının başına sıfır ekler (5 -> "05")
  const seconds = String(wholeSeconds % 60).padStart(2, '0');
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`;
  return `${minutes}:${seconds}`;
}

/**
 * Bir dosya boyutunu sığan en büyük birimle yazar, ör. "1.4 GB" ya da "350 KB".
 * @param {number} byteCount bayt sayısı
 * @returns {string} biçimlenmiş boyut; geçersiz ya da sıfır girdi için "0 B"
 */
function formatBytes(byteCount) {
  if (!Number.isFinite(byteCount) || byteCount <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = byteCount;
  let unitIndex = 0;
  // while döngüsü: değer 1024'ten küçük olana kadar bir üst birime geç
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  // GB ve üstünde bir ondalık basamak anlamlıdır (1.4 GB); küçük birimlerde tam sayı yeter
  const shownValue = unitIndex >= 3 ? value.toFixed(1) : Math.round(value);
  return `${shownValue} ${units[unitIndex]}`;
}

/**
 * Bir zaman damgasını arayüzün dilinde uzun tarih olarak yazar (ör. Türkçede "17 Aralık
 * 2026", İngilizcede "December 17, 2026"; currentLocale() i18n.js'tedir).
 * @param {number} timestamp 1970'ten bu yana geçen milisaniye
 * @returns {string} biçimlenmiş tarih; zaman damgası yoksa boş metin
 */
function formatDate(timestamp) {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleDateString(currentLocale(), {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Adet ile sözcüğü birlikte yazar. İngilizcede çoğul eki eklenir: "1 song", "3 songs".
 * Türkçede sayıdan sonra ad tekil kalır ("3 şarkı"), bu yüzden yalnızca sözcüğün Türkçesi
 * yazılır (sözlükte tekil hâli: 'song' -> 'şarkı').
 * @param {number} count adet
 * @param {string} word İngilizce tekil sözcük
 * @returns {string} adet ve doğru biçimdeki sözcük
 */
function pluralize(count, word) {
  if (currentLanguage === 'tr') return `${count} ${t(word)}`;
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

// ---------------------------------------------------------------- dosya yolları

/**
 * Bir yolun son parçasını, yani dosya ya da klasör adını verir. Hem "/" hem "\" ayraç sayılır
 * (Windows ve tarayıcı yolları); filter(Boolean) sondaki ayraçtan doğan boş parçayı atar.
 * @param {string} path dosya ya da klasör yolu
 * @returns {string} son parça
 */
function baseName(path) {
  return path.split(/[\\/]/).filter(Boolean).pop() || path;
}

/**
 * Bir yolun bulunduğu klasörü verir. Düzenli ifade, son ayraçtan önceki her şeyi yakalar.
 * Windows sürücü kökü ters eğik çizgisini korur ("C:" değil "C:\"), çünkü "C:" tek başına
 * geçerli bir klasör yolu değildir.
 * @param {string} path dosya ya da klasör yolu
 * @returns {string} üst klasörün yolu; üst klasör yoksa yolun kendisi
 */
function directoryName(path) {
  const match = /^(.*)[\\/][^\\/]+[\\/]?$/.exec(path);
  if (!match) return path;
  const parent = match[1];
  const isDriveLetter = parent.length === 2 && parent[1] === ':';
  return isDriveLetter ? `${parent}\\` : parent;
}

/**
 * Dosya adını uzantısız verir ("Tatil 01.jpg" -> "Tatil 01"). Düzenli ifade yalnızca SON
 * noktadan sonrasını siler; "Film.2001.mkv" -> "Film.2001".
 * @param {string} fileName dosya adı
 * @returns {string} uzantısız ad
 */
function stripExtension(fileName) {
  return fileName.replace(/\.[^.]+$/, '');
}

// ---------------------------------------------------------------- listeler

/**
 * İki adı bir insanın sıralayacağı gibi karşılaştırır: "Bölüm 2", "Bölüm 10"dan önce gelir
 * (numeric: true sayıları sayı olarak karşılaştırır); büyük / küçük harf farkı gözetilmez
 * (sensitivity: 'base'). Array.sort için karşılaştırma fonksiyonu olarak kullanılır.
 * @param {string} first birinci ad
 * @param {string} second ikinci ad
 * @returns {number} negatif: birinci önce, pozitif: ikinci önce, 0: eşit
 */
function naturalCompare(first, second) {
  return String(first).localeCompare(String(second), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Bir listenin karıştırılmış kopyasını döndürür (Fisher-Yates algoritması); asıl liste
 * değişmez. Müzik çalarda "karıştır" için kullanılır.
 * @template T
 * @param {T[]} list karıştırılacak liste
 * @returns {T[]} karıştırılmış yeni liste
 */
function shuffle(list) {
  const copy = list.slice();
  // Sondan başa doğru: her öğe, kendisi ve önündekiler arasından rastgele biriyle yer değiştirir.
  // Bu yöntem her sıralamaya eşit olasılık verir.
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    // Dizi yapı bozma (destructuring) ile iki öğenin yerini geçici değişkensiz değiştir
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ---------------------------------------------------------------- hatalar

/**
 * Uygulamanın çalışmaya devam edebildiği bir sorunu kaydeder. Kullanıcı gerektiği yerde
 * anlaşılır bir ileti görür (ui.js'teki showToast ve showMessage); bu fonksiyon ise teknik
 * ayrıntıyı geliştirici için tarayıcı konsoluna yazar. Adı bilinçli olarak reportError
 * değildir: window.reportError tarayıcının kendi yerleşik fonksiyonudur.
 * @param {string} context sorun olduğunda uygulamanın ne yaptığı, ör. 'Saving state'
 * @param {unknown} error yakalanan hata
 */
function reportProblem(context, error) {
  console.warn(`[Whistler] ${context}:`, error);
}
