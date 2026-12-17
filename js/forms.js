'use strict';
/* forms.js — index.html'deki iki formun yönetimi: "Profile and preferences" (profil ve
   tercihler) ve "Search" (arama).

   Her alanın kuralları (required, minlength, maxlength, min, max, step) HTML'de nitelik
   olarak yazılıdır; kurallar JavaScript'te ikinci kez yazılmaz. Bu dosya:
     1. formu açar ve alanları mevcut ayarlarla doldurur,
     2. gönderimde (submit) sayfanın yenilenmesini engeller (event.preventDefault),
     3. her alanı niteliklerine ve düzenli ifadelere (RegExp) göre denetler,
     4. hatalı alanın altına anlaşılır bir ileti yazar ve imleci ilk hatalı alana koyar,
     5. değerleri doğru türlere (sayı, mantıksal değer, metin) çevirip geri verir.
   Formu açan ekran (ör. Ayarlar) dönen değerleri saveSettings ile localStorage'a kaydeder. */

/**
 * Altyazı dilleri. Liste index.html'deki <select> öğesinden okunur; böylece diller tek bir
 * yerde (HTML'de) tanımlıdır. [...options] HTMLCollection'ı diziye çevirir, map her
 * <option>'u { code, name } nesnesine dönüştürür.
 */
const SUBTITLE_LANGUAGES = [...selectElement('#subtitle-language').options].map((option) => ({
  code: option.value,
  name: option.textContent,
}));

/**
 * Metin alanlarının uyması gereken desenler; uzunluk kurallarından sonra RegExp.test() ile
 * denetlenir.
 *
 * Görünen ad deseninin parçaları:
 *   ^          metnin başı
 *   \p{L}      bir harf (u bayrağı sayesinde Türkçe harfler de: ç, ğ, ı, İ, ö, ş, ü)
 *   (?: ... )* ardından sıfır ya da daha çok kez şunlardan biri:
 *     [\p{L}\p{N}._'-]  harf, rakam, nokta, alt çizgi, kesme işareti ya da tire
 *     | (?! )           ya da bir boşluk, ama hemen ardından ikinci bir boşluk gelmemek şartıyla
 *                       ((?! ) "negatif ileri bakış"tır: yan yana iki boşluğu engeller)
 *   $          metnin sonu
 */
const DISPLAY_NAME_PATTERN = /^\p{L}(?:[\p{L}\p{N}._'-]| (?! ))*$/u;
// Alan adı (name niteliği) -> desen ve desen tutmazsa gösterilecek ileti
const TEXT_FIELD_PATTERNS = {
  displayName: {
    pattern: DISPLAY_NAME_PATTERN,
    // İleti, gösterileceği anda çevrilir (dil sonradan değişebilir); burada yalnızca anahtar durur
    message:
      "Display name must start with a letter and may only use letters, digits, single spaces and . - _ '",
  },
};

// Form paneli modülü: iç durum gizli kalır, dışarıya yalnızca sondaki fonksiyonlar açılır
const formPanel = (() => {
  // index.html'deki formlar ve formların arkasındaki karartılmış katman
  const overlay = selectElement('#form-overlay');
  const profileForm = selectElement('#profile-form');
  const searchForm = selectElement('#search-form');
  // Başlangıç ses düzeyi kaydırıcısı ve yanında değeri gösteren <output>
  const volumeField = selectElement('#start-volume');
  const volumeOutput = selectElement('#start-volume-output');

  let openForm = null; // ekranda açık olan form; açık form yoksa null
  let resolveOpenForm = null; // show()'un döndürdüğü Promise'i sonuçlandıran fonksiyon

  /**
   * Bir alanın etiket (label) metnini iletilerde kullanmak için verir. Etiketin sonundaki
   * parantez içi açıklama, ör. "(seconds)", düzenli ifadeyle silinir.
   * @param {HTMLInputElement|HTMLSelectElement} field alan
   * @returns {string} etiket metni; etiket yoksa 'This field'
   */
  function fieldLabel(field) {
    // field.labels, alana for="..." ile bağlı <label> öğelerinin listesidir
    const label = field.labels && field.labels[0];
    // Etiketin metni sayfadaki (çevrilmiş) hâlidir; böylece ileti de seçili dilde olur
    return label ? label.textContent.replace(/\s*\(.*\)$/, '') : t('This field');
  }

  /**
   * Bir alanı, niteliklerindeki kurallara göre denetler. Kurallar sırayla denenir
   * (if / else if zinciri gibi); ilk tutmayan kuralın iletisi döner.
   * Sıra: sayı girişi bozuk mu -> zorunlu alan boş mu -> en az / en çok uzunluk ->
   * RegExp deseni -> sayı alanıysa tam sayı mı, min / max sınırları içinde mi.
   * @param {HTMLInputElement|HTMLSelectElement} field denetlenecek alan
   * @returns {string} neyin yanlış olduğu, sade bir cümleyle; değer doğruysa boş metin
   */
  function findFieldError(field) {
    const label = fieldLabel(field);
    // trim(): baştaki ve sondaki boşluklar sayılmasın ("  " boş kabul edilsin)
    const value = field.value.trim();
    // Sayı alanına sayı olmayan bir şey yazılırsa tarayıcı value'yu boş verir; bunu
    // "boş" iletisiyle karıştırmamak için validity.badInput ayrıca denetlenir
    if (field.validity.badInput) return t('{label} must be a number.', { label });
    if (field.required && value === '') return t('{label} cannot be empty.', { label });
    // Zorunlu olmayan boş alan geçerlidir; diğer kurallara bakmaya gerek yok
    if (value === '') return '';
    // minLength / maxLength, HTML'deki minlength / maxlength niteliklerinin değeridir
    // (nitelik yoksa tarayıcı -1 verir, bu yüzden "> 0" denetimi yapılır)
    if (field.minLength > 0 && value.length < field.minLength) {
      return t('{label} needs at least {count} characters.', { label, count: field.minLength });
    }
    if (field.maxLength > 0 && value.length > field.maxLength) {
      return t('{label} can be at most {count} characters long.', {
        label,
        count: field.maxLength,
      });
    }
    // Bu alan için bir RegExp deseni tanımlıysa değer desene uymalı
    const textRule = TEXT_FIELD_PATTERNS[field.name];
    if (textRule && !textRule.pattern.test(value)) return t(textRule.message);
    // Sayı alanları: sonlu bir tam sayı olmalı ve min / max sınırlarının içinde kalmalı
    if (field.type === 'number') {
      const number = Number(value);
      if (!Number.isFinite(number)) return t('{label} must be a number.', { label });
      if (!Number.isInteger(number)) return t('{label} must be a whole number.', { label });
      if (field.min !== '' && number < Number(field.min)) {
        return t('{label} cannot be less than {limit}.', { label, limit: field.min });
      }
      if (field.max !== '' && number > Number(field.max)) {
        return t('{label} cannot be more than {limit}.', { label, limit: field.max });
      }
    }
    return '';
  }

  /**
   * Bir alanın hata iletisinin yazılacağı <small> öğesini bulur. Alan ile ileti satırı
   * HTML'de aria-describedby niteliğiyle bağlıdır (ekran okuyucular da iletiyi böylece okur).
   * @param {HTMLElement} field alan
   * @returns {HTMLElement|null} ileti satırı; bağlı satır yoksa null
   */
  function errorLineOf(field) {
    const errorLineId = field.getAttribute('aria-describedby');
    return errorLineId ? document.getElementById(errorLineId) : null;
  }

  /**
   * Bir alanın altına ileti yazar; ileti boşsa eski iletiyi temizler (DOM güncellemesi).
   * Alan ayrıca "is-invalid" sınıfıyla kırmızı çerçeve alır ve aria-invalid niteliğiyle
   * yardımcı teknolojilere hatalı olduğu bildirilir.
   * @param {HTMLElement} field alan
   * @param {string} message gösterilecek ileti; boş metin = hata yok
   */
  function showFieldError(field, message) {
    const errorLine = errorLineOf(field);
    if (errorLine) errorLine.textContent = message;
    field.classList.toggle('is-invalid', message !== '');
    field.setAttribute('aria-invalid', String(message !== ''));
  }

  /**
   * Formun bütün alanlarını denetler ve imleci ilk hatalı alana koyar.
   * Bütün alanlar denetlenir (yalnızca ilki değil): kullanıcı bütün hataları bir kerede görür.
   * @param {HTMLFormElement} form denetlenecek form
   * @returns {boolean} formun tamamı geçerliyse true
   */
  function validateForm(form) {
    let firstInvalidField = null;
    // form.elements: formun bütün denetim öğeleri (input, select, button ...)
    for (const field of form.elements) {
      // Yalnızca girdi ve seçim alanları denetlenir; düğmeler atlanır (continue)
      const isCheckedField =
        field instanceof HTMLInputElement || field instanceof HTMLSelectElement;
      if (!isCheckedField) continue;
      const message = findFieldError(field);
      showFieldError(field, message);
      if (message !== '' && firstInvalidField === null) firstInvalidField = field;
    }
    if (firstInvalidField) firstInvalidField.focus();
    return firstInvalidField === null;
  }

  /**
   * Bir sayı alanının metnini tam sayıya çevirir. Parametre denetlenir; çevrilemezse
   * anlaşılır iletili bir TypeError fırlatılır (handleSubmit bu hatayı yakalayıp gösterir).
   * @param {FormDataEntryValue|null} text alandan okunan metin
   * @param {string} label alanın adı, hata iletisinde kullanılır
   * @returns {number} tam sayı
   * @throws {TypeError} metin bir tam sayı değilse
   */
  function parseWholeNumber(text, label) {
    const number = Number(text);
    if (text === null || String(text).trim() === '' || !Number.isInteger(number)) {
      throw new TypeError(t('{label} must be a whole number.', { label }));
    }
    return number;
  }

  /**
   * Profil formunu okur ve değerleri ayarların kullandığı biçime çevirir. FormData, formdaki
   * her alanın değerini name niteliğiyle verir. Onay kutusu (checkbox) işaretliyse "on",
   * değilse hiç yoktur (null); bu yüzden === 'on' karşılaştırması mantıksal değer üretir.
   * @returns {object} { displayName, slideshowSeconds, volume, subtitleLang, clock24 }
   */
  function readProfileForm() {
    const data = new FormData(profileForm);
    return {
      displayName: String(data.get('displayName')).trim(),
      slideshowSeconds: parseWholeNumber(data.get('slideshowSeconds'), t('Slide show interval')),
      volume: parseWholeNumber(data.get('startVolume'), t('Starting volume')),
      subtitleLang: String(data.get('subtitleLanguage')),
      clock24: data.get('clock24Hour') === 'on',
    };
  }

  /**
   * Arama formunu okur.
   * @returns {{query: string}} başındaki ve sonundaki boşlukları atılmış arama metni
   */
  function readSearchForm() {
    const data = new FormData(searchForm);
    return { query: String(data.get('query')).trim() };
  }

  /**
   * Değerleri, name niteliklerine göre formun alanlarına yazar.
   * @param {HTMLFormElement} form doldurulacak form
   * @param {Object<string, string|number|boolean>} values alan adı -> değer
   */
  function fillForm(form, values) {
    // Object.entries: nesneyi [ad, değer] çiftlerinin dizisine çevirir
    for (const [name, value] of Object.entries(values)) {
      const field = form.elements.namedItem(name);
      // Formda bu adla bir alan yoksa atla
      if (!field) continue;
      // Onay kutusunun değeri checked özelliğidir; diğer alanlarınki value'dur
      if (field.type === 'checkbox') field.checked = Boolean(value);
      else field.value = String(value);
    }
  }

  /**
   * Bir formu açar ve kaydedilmesini ya da iptal edilmesini bekler.
   * Promise kullanılır: çağıran kod "const values = await formPanel.openProfile()" diye yazar
   * ve kullanıcı formu kapatana kadar bekler. resolve fonksiyonu saklanır; close() onu
   * formun sonucuyla çağırınca bekleyen kod devam eder.
   * @param {HTMLFormElement} form açılacak form
   * @param {Object<string, string|number|boolean>} values alanların başlangıç değerleri
   * @returns {Promise<object|null>} formdan okunan değerler; iptal edildiyse null
   */
  function show(form, values) {
    // Başka bir form açıksa önce onu iptal ederek kapat
    close(null);
    return new Promise((resolve) => {
      // Eski değerleri ve eski hata iletilerini temizle, yeni değerleri yaz
      form.reset();
      for (const field of form.elements) {
        if (field instanceof HTMLInputElement) showFieldError(field, '');
      }
      fillForm(form, values);
      volumeOutput.textContent = `${volumeField.value}%`;
      openForm = form;
      resolveOpenForm = resolve;
      // hidden niteliğini kaldırarak formu ve arkasındaki karartmayı göster
      form.hidden = false;
      overlay.hidden = false;
      // İmleci ilk alana koy ve içindeki metni seç (kullanıcı hemen yazmaya başlayabilsin)
      const firstField = form.querySelector('input, select');
      firstField.focus();
      if (typeof firstField.select === 'function') firstField.select();
    });
  }

  /**
   * Açık formu kapatır ve show()'un Promise'ini sonuçla tamamlar.
   * @param {object|null} [result] show()'un döneceği değer; null = iptal edildi
   */
  function close(result = null) {
    if (!openForm) return;
    const resolve = resolveOpenForm;
    openForm.hidden = true;
    overlay.hidden = true;
    // Odağı formdan çek: kapalı formdaki alan klavye tuşlarını yakalamaya devam etmesin
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    openForm = null;
    resolveOpenForm = null;
    resolve(result);
  }

  /**
   * İki formun ortak gönderim (submit) işleyişi: denetle, dönüştür, sonuçla kapat.
   * @param {HTMLFormElement} form olay dinleyicilerinin ekleneceği form
   * @param {() => object} readForm alanları okuyup dönüştüren fonksiyon; dönüştüremediği
   *   bir değerde hata fırlatabilir
   */
  function handleSubmit(form, readForm) {
    form.addEventListener('submit', (event) => {
      // Tarayıcının varsayılan davranışı formu bir adrese gönderip sayfayı yenilemektir;
      // preventDefault bunu durdurur, form tamamen sayfa içinde işlenir
      event.preventDefault();
      // Geçersiz alan varsa iletiler zaten alanların altına yazıldı: hata sesi çal ve bekle
      if (!validateForm(form)) {
        uiSounds.play('error');
        return;
      }
      try {
        close(readForm());
      } catch (error) {
        // Bir değer nitelik kurallarından geçti ama dönüştürülemedi (ör. 2.5 gibi ondalık).
        // TypeError ise iletisi zaten kullanıcıya göre yazılmıştır; değilse genel bir ileti.
        reportProblem('Reading the form', error);
        showToast(
          error instanceof TypeError
            ? error.message
            : t('That could not be saved. Check the fields.'),
          2500,
        );
      }
    });
    // Kullanıcı hatalı alanı düzelttiği anda iletiyi güncelle / kaldır ("input" olayı her
    // tuş vuruşunda gelir). Tek dinleyici formun kendisindedir; event.target değişen alandır.
    form.addEventListener('input', (event) => {
      const field = event.target;
      if (field instanceof HTMLInputElement && field.classList.contains('is-invalid')) {
        showFieldError(field, findFieldError(field));
      }
    });
    // "Cancel" düğmesi formu sonuçsuz (null) kapatır
    selectElement('[data-action="cancel"]', form).addEventListener('click', () => close(null));
  }

  // İki forma da aynı gönderim işleyişini bağla; yalnızca okuma fonksiyonları farklı
  handleSubmit(profileForm, readProfileForm);
  handleSubmit(searchForm, readSearchForm);
  // Kaydırıcı hareket ettikçe yanındaki yüzde değerini güncelle
  volumeField.addEventListener('input', () => {
    volumeOutput.textContent = `${volumeField.value}%`;
  });
  // Formun etrafındaki karartılmış alana tıklamak formu iptal eder. event.target === overlay
  // denetimi, formun İÇİNE yapılan tıklamaların (kabarcıklanıp buraya gelse de) yok sayılmasını
  // sağlar.
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close(null);
  });

  // Dışarıya açılan arayüz
  return {
    isOpen: () => openForm !== null,
    close,
    /**
     * "Profile and preferences" formunu mevcut ayarlarla doldurulmuş olarak açar.
     * @returns {Promise<{displayName: string, slideshowSeconds: number, volume: number,
     *   subtitleLang: string, clock24: boolean}|null>} formun değerleri; iptal edildiyse null
     */
    openProfile() {
      return show(profileForm, {
        displayName: getSetting('displayName'),
        slideshowSeconds: getSetting('slideshowSeconds'),
        startVolume: getSetting('volume'),
        subtitleLanguage: getSetting('subtitleLang'),
        clock24Hour: getSetting('clock24'),
      });
    },
    /**
     * Arama formunu açar.
     * @param {string} [query] alanda başlangıçta yazılı olacak metin
     * @returns {Promise<{query: string}|null>} aranacak metin; iptal edildiyse null
     */
    openSearch(query = '') {
      return show(searchForm, { query });
    },
  };
})();
