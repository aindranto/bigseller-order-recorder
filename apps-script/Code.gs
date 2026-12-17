/**
 * Pencatat Order BigSeller, penerima Google Apps Script versi 0.2.6.
 *
 * Satu dokumen spreadsheet untuk semua akun BigSeller. Tiap akun
 * menulis ke tab sendiri, nama tabnya dikirim extension dari
 * pengaturan profil. Tab Rekap Semua Akun adalah rumus baca saja yang
 * menggabungkan tab akun dengan kolom Akun di depan.
 *
 * Cara pakai ringkas ada di panduan pemasangan. Intinya:
 * 1. Tempel kode ini ke Apps Script yang terikat ke dokumen utama.
 * 2. Di Project Settings, Script Properties, isi TOKEN dengan token
 *    buatan sendiri. Token yang sama diisi di opsi extension tiap
 *    profil. Token tidak ditulis di kode ini.
 * 3. Jalankan fungsi setupSheet satu kali. Fungsi ini memigrasi
 *    header tab akun yang sudah ada dan membuat tab Rekap Semua
 *    Akun beserta rumusnya. Tab akun tidak dibuat di sini: tab akun
 *    dibuat dari kiriman pertama extension sesuai nama tab di
 *    pengaturan profil. Sesudah sinkron pertama membuat tab akun,
 *    jalankan setupSheet sekali lagi supaya rumus rekap memuatnya.
 * 4. Deploy sebagai web app, akses Anyone, lalu salin alamat /exec
 *    ke opsi extension. Memperbarui kode yang sudah terpasang cukup
 *    lewat Manage deployments ke versi baru, alamat /exec tidak berubah.
 *
 * Tulis bersifat upsert per tab dengan kunci nomor order marketplace
 * ditambah SKU. Baris baru ditambah. Baris lama diperbarui status,
 * pengiriman, harga, nilai order, dan Terakhir Diupdate. Field
 * identitas tidak ditimpa. Nama produk kosong tidak menimpa nama
 * yang sudah terisi.
 *
 * Nilai Order adalah Harga Satuan dikali QTY per baris, dihitung di
 * sini saat tulis dan update. Nilai dari sel Order Value BigSeller
 * tidak dipakai. Harga kosong berarti Nilai Order kosong.
 *
 * setupSheet juga membersihkan Nama Produk lama yang isinya persis
 * nama kurir atau marketplace, dan menyembunyikan kolom Waktu
 * Dicatat dan Nomor Order BigSeller di tab akun. Datanya tetap ada,
 * hanya tidak tampil. Kolom yang dibuka sembunyinya manual akan
 * disembunyikan lagi pada setupSheet berikutnya.
 *
 * Baris data tab akun diurutkan tanggal bayar lalu jam bayar
 * menurun, terbaru di atas, sesudah setiap kiriman pencatatan dan
 * pada setupSheet. Urutan daftar BigSeller mengikuti waktu order
 * dibuat, jadi order yang telat bayar bisa menyisip tidak urut
 * tanggal bayar bila tidak diurutkan di sini.
 */

var COMBINED_TAB = 'Rekap Semua Akun';
var HEADERS = [
  'Waktu Dicatat',
  'Tanggal Bayar',
  'Jam Bayar',
  'Nomor Order Marketplace',
  'Nomor Order BigSeller',
  'Marketplace',
  'Toko',
  'SKU',
  'Nama Produk',
  'Varian',
  'QTY',
  'Harga Satuan',
  'Nilai Order',
  'Pengiriman',
  'Status Sistem',
  'Status Marketplace',
  'Terakhir Diupdate',
  'Kunci Dobel'
];
// Skema 0.1.2 sampai 0.1.4, sebelum Terakhir Diupdate ada.
var HEADERS_012 = HEADERS.slice(0, 16).concat(['Kunci Dobel']);
// Skema 0.1.1, sebelum kolom harga ada.
var HEADERS_LAMA = [
  'Waktu Dicatat',
  'Tanggal Bayar',
  'Jam Bayar',
  'Nomor Order Marketplace',
  'Nomor Order BigSeller',
  'Marketplace',
  'Toko',
  'SKU',
  'Nama Produk',
  'Varian',
  'QTY',
  'Pengiriman',
  'Status Sistem',
  'Status Marketplace',
  'Kunci Dobel'
];
var QTY_COLUMN = 11; // kolom K, kolom harga disisipkan sesudahnya
var KEY_COLUMN = HEADERS.length; // kolom R, disembunyikan
var COL = {
  recordedAt: 0,
  paidDate: 1,
  paidTime: 2,
  orderNoMarketplace: 3,
  orderNoBigSeller: 4,
  marketplace: 5,
  store: 6,
  sku: 7,
  productName: 8,
  variant: 9,
  qty: 10,
  unitPrice: 11,
  orderValue: 12,
  shipping: 13,
  systemStatus: 14,
  marketplaceStatus: 15,
  updatedAt: 16,
  key: 17
};
var ACCOUNT_TAB_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,49}$/;

// Nama kurir dan marketplace yang pernah salah masuk kolom Nama
// Produk. Sel yang isinya persis salah satu nama ini dibersihkan
// setupSheet dan tidak pernah ditulis sebagai nama produk.
var NON_PRODUCT_NAMES = [
  'SPX Instant Prioritas', 'SPX Instant', 'SPX Hemat', 'SPX Standard',
  'SPX', 'Gojek', 'Gosend Instant', 'GoSend Instant', 'GoSend',
  'Grab', 'GrabExpress Instant', 'GrabExpress', 'JNE Reguler',
  'JNE Express', 'JNE', 'J&T Express', 'J&T Cargo', 'J&T-MP', 'J&T',
  'Anteraja', 'SiCepat', 'ID Express', 'Ninja Xpress',
  'Tokopedia', 'Shopee', 'TikTok', 'Lazada', 'Blibli'
];

function isNonProductName_(value) {
  var clean = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  if (!clean) return false;
  // Kanal pengiriman utuh dan sisa sesudah pola Marketplace-ID- juga
  // bukan nama produk.
  var channel = clean.match(/^(?:Shopee|TikTok|Tokopedia|Lazada|Blibli)-ID-(.+)$/i);
  if (channel) clean = channel[1].trim();
  for (var i = 0; i < NON_PRODUCT_NAMES.length; i++) {
    if (clean.toLowerCase() === NON_PRODUCT_NAMES[i].toLowerCase()) return true;
  }
  return false;
}

// Nama produk yang boleh ditulis: nama kurir atau marketplace
// menjadi kosong.
function cleanProductName_(value) {
  return isNonProductName_(value) ? '' : (value || '');
}

/*
 * Validasi nama tab tujuan dari payload extension. Nama harus pola
 * aman dan bukan tab terlarang. Rekap Semua Akun adalah tab rumus baca saja.
 * Mengembalikan pesan error atau null bila nama boleh dipakai.
 */
function validateSheetName_(name) {
  var clean = String(name == null ? '' : name).trim();
  if (!clean) return 'Nama tab akun kosong. Isi nama tab akun di pengaturan extension.';
  if (!ACCOUNT_TAB_PATTERN.test(clean)) {
    return 'Nama tab akun "' + clean + '" tidak valid. Hanya huruf, angka, ' +
      'spasi, strip, dan garis bawah, maksimal 50 karakter, diawali huruf atau angka.';
  }
  if (clean.toLowerCase() === COMBINED_TAB.toLowerCase() ||
      clean.toLowerCase() === 'gabungan') {
    return 'Nama tab "' + clean + '" terlarang. Tab Rekap Semua Akun adalah tab ' +
      'rumus baca saja, bukan tujuan tulisan.';
  }
  return null;
}

function getSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var spreadsheetId = props.getProperty('SPREADSHEET_ID');
  var spreadsheet = spreadsheetId
    ? SpreadsheetApp.openById(spreadsheetId)
    : SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('Spreadsheet tidak ditemukan. Ikat Apps Script ke dokumen utama atau isi SPREADSHEET_ID.');
  }
  return spreadsheet;
}

function getOrCreateSheet_(spreadsheet, name) {
  var sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);
  return sheet;
}

/*
 * Keputusan skema dari baris header yang ada. Fungsi murni supaya bisa
 * diuji lokal. Hasilnya salah satu dari:
 * - 'kosong': belum ada header, tulis skema baru.
 * - 'baru': sudah skema 0.2.0, jangan ubah apa pun.
 * - '0.1.2': skema harga tanpa Terakhir Diupdate, sisipkan satu kolom
 *   sebelum Kunci Dobel.
 * - 'lama': skema 0.1.1 persis, sisipkan kolom harga sesudah QTY lalu
 *   Terakhir Diupdate sebelum Kunci Dobel.
 * - 'tidak-dikenal': header lain, jangan menimpa data.
 * Sel kosong di belakang header diabaikan.
 */
function headerSchemaDecision_(firstRow) {
  var cells = (firstRow || []).map(function (cell) {
    return String(cell == null ? '' : cell).trim();
  });
  while (cells.length && cells[cells.length - 1] === '') cells.pop();
  if (!cells.length) return 'kosong';
  function matches(schema) {
    return cells.length === schema.length && schema.every(function (header, index) {
      return cells[index] === header;
    });
  }
  if (matches(HEADERS)) return 'baru';
  if (matches(HEADERS_012)) return '0.1.2';
  if (matches(HEADERS_LAMA)) return 'lama';
  return 'tidak-dikenal';
}

function ensureHeaders_(sheet) {
  var firstRow = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  var decision = headerSchemaDecision_(firstRow);

  if (decision === 'tidak-dikenal') {
    throw new Error(
      'Header tab ' + sheet.getName() + ' tidak dikenal, jadi tidak diubah. ' +
      'Periksa baris pertama tab itu. Header yang diharapkan adalah skema ' +
      'Pencatat Order BigSeller 0.1.1, 0.1.2, atau 0.2.0.'
    );
  }
  if (decision === 'lama') {
    // Sisipkan Harga Satuan dan Nilai Order sesudah QTY, lalu
    // Terakhir Diupdate sebelum Kunci Dobel. Isi baris lama dan
    // kunci dobelnya bergeser utuh.
    sheet.insertColumnsAfter(QTY_COLUMN, 2);
    sheet.showColumns(QTY_COLUMN + 1, 2);
    // Kunci Dobel lama sekarang di kolom Q. Sisipkan Terakhir
    // Diupdate sebelum kolom itu supaya kunci bergeser ke kolom R.
    sheet.insertColumnsBefore(KEY_COLUMN - 1, 1);
    sheet.showColumns(KEY_COLUMN - 1, 1);
  }
  if (decision === '0.1.2') {
    // Kunci Dobel lama di kolom Q, sisipkan sebelum kolom itu.
    sheet.insertColumnsBefore(KEY_COLUMN - 1, 1);
    sheet.showColumns(KEY_COLUMN - 1, 1);
  }
  if (decision !== 'baru') {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  }
  // Kolom tampil: Waktu Dicatat (A) dan Nomor
  // Order BigSeller (E) disembunyikan, datanya tetap ada. Kunci
  // Dobel (R) juga tersembunyi seperti sebelumnya.
  sheet.hideColumns(1);
  sheet.hideColumns(5);
  sheet.hideColumns(KEY_COLUMN);
  return decision;
}

/*
 * Rumus tab Rekap Semua Akun. Menggabungkan baris data tab akun dengan kolom
 * Akun di depan, tanpa kolom Kunci Dobel, urut tanggal bayar lalu jam
 * bayar menaik. Tab akun yang masih kosong tidak membuat rumus error:
 * bloknya menghasilkan baris kosong yang disaring keluar, dan
 * IFERROR terluar menahan keadaan semua tab kosong.
 */
/*
 * Pemisah argumen rumus memakai titik koma: spreadsheet locale
 * Indonesia menolak koma dengan #ERROR! kesalahan parse formula.
 */
function combinedFormula_(accountTabs) {
  if (!accountTabs.length) return '=""';
  function quoted(name) {
    return "'" + String(name).replace(/'/g, "''") + "'";
  }
  var blocks = accountTabs.map(function (name) {
    var tab = quoted(name);
    return 'IFERROR(FILTER(HSTACK(MAP(' + tab + '!$A$2:$A;LAMBDA(r;"' +
      String(name).replace(/"/g, '') + '"));' + tab + '!$A$2:$Q);' +
      tab + '!$D$2:$D<>"");' +
      'HSTACK("";MAKEARRAY(1;17;LAMBDA(r;c;""))))';
  });
  var stacked = 'VSTACK(' + blocks.join(';') + ')';
  return '=IFERROR(SORT(FILTER(' + stacked + ';CHOOSECOLS(' + stacked +
    ';5)<>"");3;TRUE;4;TRUE);"")';
}

function combinedHeaders_() {
  return ['Akun'].concat(HEADERS.slice(0, HEADERS.length - 1));
}

/*
 * Tab akun yang ikut Rekap Semua Akun: semua tab yang headernya
 * persis skema akun. Tab Rekap Semua Akun sendiri dan tab bawaan
 * Sheet seperti Sheet1 tidak ikut karena headernya bukan skema
 * akun. Jalankan setupSheet lagi sesudah tab akun baru dibuat
 * supaya rumus Rekap Semua Akun ikut memuatnya.
 */
function discoverAccountTabs_(spreadsheet) {
  var tabs = [];
  spreadsheet.getSheets().forEach(function (sheet) {
    var name = sheet.getName();
    if (name === COMBINED_TAB) return;
    var firstRow = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
    if (headerSchemaDecision_(firstRow) === 'baru') tabs.push(name);
  });
  return tabs;
}

function setupCombined_(spreadsheet) {
  var sheet = getOrCreateSheet_(spreadsheet, COMBINED_TAB);
  var headers = combinedHeaders_();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.setFrozenRows(1);
  sheet.getRange(2, 1).setFormula(combinedFormula_(discoverAccountTabs_(spreadsheet)));
  // Hasil rumus tidak mewarisi format tab sumber, tanggal dan jam
  // tampil sebagai angka serial mentah. Format diterapkan ke seluruh
  // kolom data mulai baris 2 sampai akhir grid, supaya baris hasil
  // rumus berikutnya ikut terformat. Kolom Rekap Semua Akun bergeser satu
  // karena Akun di depan: B Waktu Dicatat, C Tanggal Bayar, D Jam
  // Bayar, M Harga Satuan, N Nilai Order, R Terakhir Diupdate.
  var dataRows = Math.max(sheet.getMaxRows() - 1, 1);
  var formats = {
    2: 'yyyy-mm-dd hh:mm:ss',
    3: 'yyyy-mm-dd',
    4: 'hh:mm',
    13: '#,##0',
    14: '#,##0',
    18: 'yyyy-mm-dd hh:mm:ss'
  };
  Object.keys(formats).forEach(function (column) {
    sheet.getRange(2, Number(column), dataRows, 1)
      .setNumberFormat(formats[column]);
  });
  // Kolom tampil sama seperti tab akun: Waktu Dicatat (B) dan Nomor
  // Order BigSeller (F) disembunyikan, datanya tetap ada.
  sheet.hideColumns(2);
  sheet.hideColumns(6);
  return sheet;
}

/*
 * Bersihkan Nama Produk lama yang isinya persis nama kurir atau
 * marketplace menjadi kosong. Hanya kolom Nama Produk tab ini yang
 * disentuh. Mengembalikan jumlah sel yang dibersihkan. Aman diulang:
 * jalan kedua menemukan nol.
 */
function cleanProductNames_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  var range = sheet.getRange(2, COL.productName + 1, lastRow - 1, 1);
  var values = range.getValues();
  var cleaned = 0;
  values.forEach(function (row) {
    if (isNonProductName_(row[0])) {
      row[0] = '';
      cleaned++;
    }
  });
  if (cleaned) range.setValues(values);
  return cleaned;
}

/*
 * Kunci urut tanggal atau jam bayar dalam bentuk teks yang bisa
 * dibandingkan langsung. Sel di Sheet bisa berbentuk teks
 * yyyy-MM-dd dan HH:mm atau objek Date karena Sheets menafsirkan
 * teksnya. Objek Date dinormalisasi seperti perbandingan identitas.
 * Teks jam satu digit seperti 8:49 diberi nol di depan supaya tidak
 * mengalahkan 12:35 secara leksikografis. Nilai kosong atau tidak
 * dikenal menjadi teks kosong, sehingga barisnya jatuh ke bawah.
 */
function paidSortKey_(column, value) {
  var text = normalizeIdentityValue_(column, value).trim();
  if (column === COL.paidTime) {
    var time = text.match(/^(\d{1,2}):(\d{2})/);
    if (time) {
      return ('0' + time[1]).slice(-2) + ':' + time[2];
    }
    return '';
  }
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : '';
}

/*
 * Urutkan baris data tab akun berdasarkan Tanggal Bayar menurun lalu
 * Jam Bayar menurun, terbaru di atas. Header baris 1 tidak ikut.
 * Hanya rentang data sampai baris terisi terakhir yang disentuh,
 * jadi baris kosong di bawah data tidak ikut terurut ke atas. Baris
 * kosong di tengah data dipindah ke bawah baris terisi. Isi baris
 * tidak diubah, kunci dobel tetap menempel pada barisnya, dan urutan
 * baris dengan tanggal dan jam sama dipertahankan seperti semula
 * supaya item satu order tidak tercerai. Aman diulang: bila urutan
 * sudah benar, tidak ada yang ditulis kembali.
 *
 * Pengurutan manual di memori dipilih daripada range.sort bawaan
 * Sheets karena bentuk sel campuran teks dan objek Date: urutan
 * bawaan Sheets mengelompokkan tipe nilai, sedangkan kunci di sini
 * dinormalisasi dulu. Penulisan kembali memakai setValues pada
 * rentang yang sama seperti penulisan baris update yang sudah ada,
 * format sel per kolom tidak diubah.
 */
function sortAccountSheet_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 3) return false;
  var range = sheet.getRange(2, 1, lastRow - 1, HEADERS.length);
  var rows = range.getValues();
  var filled = [];
  var blank = [];
  rows.forEach(function (row, index) {
    var isBlank = row.every(function (cell) {
      return cell === '' || cell == null;
    });
    if (isBlank) {
      blank.push(row);
    } else {
      filled.push({
        row: row,
        index: index,
        date: paidSortKey_(COL.paidDate, row[COL.paidDate]),
        time: paidSortKey_(COL.paidTime, row[COL.paidTime])
      });
    }
  });
  filled.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.time !== b.time) return a.time < b.time ? 1 : -1;
    return a.index - b.index;
  });
  var sorted = filled.map(function (entry) { return entry.row; }).concat(blank);
  var unchanged = sorted.every(function (row, index) { return row === rows[index]; });
  if (unchanged) return false;
  range.setValues(sorted);
  return true;
}

/**
 * Jalankan satu kali dari editor Apps Script untuk menyiapkan dokumen.
 * Aman dijalankan ulang: header yang sudah benar tidak diubah, tab
 * yang sudah ada tidak dibuat dobel, rumus Rekap Semua Akun ditulis ulang
 * dengan daftar tab akun terbaru.
 */
function setupSheet() {
  var spreadsheet = getSpreadsheet_();
  var notes = [];

  // Tab akun tidak dibuat di sini. Tab akun dibuat dari kiriman
  // pertama extension sesuai nama tab di pengaturan profil, jadi
  // tidak ada nama brand bawaan di kode. Yang disiapkan di sini:
  // migrasi header tab akun yang sudah ada, pembersihan nama produk
  // salah, penyembunyian kolom tampil, dan tab rekap.
  var accountTabs = [];
  spreadsheet.getSheets().forEach(function (sheet) {
    var name = sheet.getName();
    if (name === COMBINED_TAB) return;
    var firstRow = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
    var decision = headerSchemaDecision_(firstRow);
    // Tab kosong seperti Sheet1 bawaan dan tab berheader lain bukan
    // tab akun, dibiarkan apa adanya.
    if (decision === 'kosong' || decision === 'tidak-dikenal') return;
    ensureHeaders_(sheet);
    accountTabs.push(name);
    notes.push('Tab ' + name + ' siap' +
      (decision === 'baru' ? '.' : ' (header dimigrasi dari skema ' + decision + ').'));
    sortAccountSheet_(sheet);
    var cleaned = cleanProductNames_(sheet);
    if (cleaned) {
      notes.push('Tab ' + name + ': ' + cleaned +
        ' Nama Produk berisi nama kurir atau marketplace dibersihkan.');
    }
  });

  setupCombined_(spreadsheet);
  notes.push('Tab Rekap Semua Akun siap, urut tanggal dan jam bayar.');
  if (!accountTabs.length) {
    notes.push('Belum ada tab akun. Tab akun dibuat dari sinkron ' +
      'pertama extension, lalu jalankan setupSheet sekali lagi ' +
      'supaya rumus rekap memuatnya.');
  }
  return notes.join(' ');
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken_(payload) {
  var expected = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!expected) {
    return 'TOKEN belum diisi di Script Properties Apps Script.';
  }
  if (!payload || payload.token !== expected) {
    return 'Token salah.';
  }
  return null;
}

function dedupKey_(order, item) {
  return order.orderNoMarketplace + '|' + item.sku;
}

// Harga ditulis sebagai angka supaya bisa dihitung di Sheet. Harga
// yang tidak terbaca atau tidak valid menjadi sel kosong.
function numberOrEmpty_(value) {
  if (value == null || value === '') return '';
  var number = Number(value);
  return isFinite(number) && number >= 0 ? number : '';
}

/*
 * Nilai Order per baris adalah Harga Satuan dikali QTY. Harga atau
 * qty yang tidak valid menghasilkan sel kosong.
 */
function computedOrderValue_(unitPrice, qty) {
  var price = numberOrEmpty_(unitPrice);
  var count = Number(qty);
  if (price === '' || !(count >= 1)) return '';
  return price * count;
}

function validateOrder_(order) {
  if (!order || !order.orderNoMarketplace || !order.store || !order.paidAt) {
    return 'Order tidak lengkap.';
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(order.paidAt))) {
    return 'Waktu bayar order tidak valid.';
  }
  if (!Array.isArray(order.items) || !order.items.length) {
    return 'Order tanpa item.';
  }
  for (var i = 0; i < order.items.length; i++) {
    if (!order.items[i].sku || !(Number(order.items[i].qty) >= 1)) {
      return 'Item tidak lengkap.';
    }
  }
  return null;
}

function newRowValues_(order, item, key, nowText) {
  // paidAt berbentuk ISO dengan +07:00, potong langsung supaya tidak
  // bergeser zona waktu.
  var values = new Array(HEADERS.length).fill('');
  values[COL.recordedAt] = nowText;
  values[COL.paidDate] = String(order.paidAt).slice(0, 10);
  values[COL.paidTime] = String(order.paidAt).slice(11, 16);
  values[COL.orderNoMarketplace] = order.orderNoMarketplace;
  values[COL.orderNoBigSeller] = order.orderNoBigSeller || '';
  values[COL.marketplace] = order.marketplace || '';
  values[COL.store] = order.store;
  values[COL.sku] = item.sku;
  values[COL.productName] = cleanProductName_(item.productName);
  values[COL.variant] = item.variant || '';
  values[COL.qty] = Number(item.qty);
  values[COL.unitPrice] = numberOrEmpty_(item.unitPrice);
  values[COL.orderValue] = computedOrderValue_(item.unitPrice, item.qty);
  values[COL.shipping] = order.shipping || '';
  values[COL.systemStatus] = order.systemStatus || '';
  values[COL.marketplaceStatus] = order.marketplaceStatus || '';
  values[COL.updatedAt] = nowText;
  values[COL.key] = key;
  return values;
}

/*
 * Perbarui satu baris lama dari hasil baca terbaru. Field identitas
 * tidak ditimpa, perbedaan identitas dilaporkan sebagai peringatan.
 * Nama produk dan varian kosong tidak menimpa yang terisi, yang
 * terisi boleh mengisi sel kosong. Harga kosong tidak menghapus
 * harga lama. Mengembalikan daftar peringatan.
 */
/*
 * Nilai lama Tanggal Bayar dan Jam Bayar bisa terbaca sebagai objek
 * Date karena Sheets menafsirkan teksnya sebagai tanggal dan jam.
 * Normalisasi ke bentuk teks kiriman sebelum dibandingkan, supaya
 * tanggal yang sama tidak memicu peringatan palsu. Teks apa adanya.
 */
function normalizeIdentityValue_(column, value) {
  if (value == null || value === '') return '';
  var isDate = Object.prototype.toString.call(value) === '[object Date]';
  if (isDate && column === COL.paidDate) {
    return Utilities.formatDate(value, 'Asia/Jakarta', 'yyyy-MM-dd');
  }
  if (isDate && column === COL.paidTime) {
    return Utilities.formatDate(value, 'Asia/Jakarta', 'HH:mm');
  }
  return String(value);
}

function updateRowValues_(values, order, item, nowText) {
  var warnings = [];
  function identity(column, label, incoming) {
    var existing = normalizeIdentityValue_(column, values[column]);
    var next = String(incoming == null ? '' : incoming);
    if (existing && next && existing !== next) {
      warnings.push('Order ' + order.orderNoMarketplace + ' SKU ' + item.sku +
        ': ' + label + ' di Sheet "' + existing + '" berbeda dari hasil ' +
        'baca "' + next + '". Nilai di Sheet dipertahankan.');
    } else if (!existing && next) {
      values[column] = incoming;
    }
  }
  identity(COL.paidDate, 'Tanggal Bayar', String(order.paidAt).slice(0, 10));
  identity(COL.paidTime, 'Jam Bayar', String(order.paidAt).slice(11, 16));
  identity(COL.orderNoBigSeller, 'Nomor Order BigSeller', order.orderNoBigSeller || '');
  identity(COL.marketplace, 'Marketplace', order.marketplace || '');
  identity(COL.store, 'Toko', order.store);
  identity(COL.qty, 'QTY', Number(item.qty));

  // Nama produk lama yang ternyata nama kurir dibersihkan, lalu nama
  // asli yang terisi boleh mengisi sel kosong. Nama kurir kiriman
  // tidak pernah ditulis.
  if (isNonProductName_(values[COL.productName])) {
    values[COL.productName] = '';
  }
  var incomingName = cleanProductName_(item.productName);
  if (!values[COL.productName] && incomingName) {
    values[COL.productName] = incomingName;
  }
  if (!values[COL.variant] && item.variant) {
    values[COL.variant] = item.variant;
  }
  var unitPrice = numberOrEmpty_(item.unitPrice);
  if (unitPrice !== '') values[COL.unitPrice] = unitPrice;
  // Nilai Order selalu dihitung ulang dari harga efektif dan qty
  // baris, supaya baris lama terkoreksi saat sinkron ulang walau
  // harga kiriman kosong. Harga efektif kosong berarti nilai kosong.
  values[COL.orderValue] = computedOrderValue_(
    values[COL.unitPrice], values[COL.qty]
  );
  if (order.shipping) values[COL.shipping] = order.shipping;
  if (order.systemStatus) values[COL.systemStatus] = order.systemStatus;
  if (order.marketplaceStatus) {
    values[COL.marketplaceStatus] = order.marketplaceStatus;
  }
  values[COL.updatedAt] = nowText;
  return warnings;
}

function recordOrders_(orders, sheetName) {
  var spreadsheet = getSpreadsheet_();
  var sheet = getOrCreateSheet_(spreadsheet, sheetName);
  ensureHeaders_(sheet);

  var lastRow = sheet.getLastRow();
  var existingValues = lastRow > 1
    ? sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues()
    : [];
  var rowByKey = {};
  existingValues.forEach(function (values, index) {
    var key = values[COL.key];
    if (key) rowByKey[String(key)] = index;
  });

  var nowText = Utilities.formatDate(
    new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss'
  );
  var appendRows = [];
  var updatedRowIndexes = {};
  var acceptedKeys = [];
  var updatedKeys = [];
  var warnings = [];

  orders.forEach(function (order) {
    order.items.forEach(function (item) {
      var key = dedupKey_(order, item);
      if (key in rowByKey) {
        var index = rowByKey[key];
        warnings = warnings.concat(
          updateRowValues_(existingValues[index], order, item, nowText)
        );
        updatedRowIndexes[index] = true;
        updatedKeys.push(key);
        return;
      }
      var values = newRowValues_(order, item, key, nowText);
      rowByKey[key] = existingValues.length + appendRows.length;
      existingValues.push(values);
      appendRows.push(values);
      acceptedKeys.push(key);
    });
  });

  if (appendRows.length) {
    sheet.getRange(lastRow + 1, 1, appendRows.length, HEADERS.length)
      .setValues(appendRows);
  }
  Object.keys(updatedRowIndexes).forEach(function (indexKey) {
    var index = Number(indexKey);
    // Baris yang baru ditambah pada kiriman yang sama sudah tertulis
    // lewat appendRows dengan nilai terakhirnya.
    if (index < lastRow - 1) {
      sheet.getRange(index + 2, 1, 1, HEADERS.length)
        .setValues([existingValues[index]]);
    }
  });

  // Urutkan sesudah semua tambahan dan update tertulis, supaya
  // order telat bayar pindah ke posisi tanggal bayarnya.
  sortAccountSheet_(sheet);

  return {
    ok: true,
    sheetName: sheetName,
    added: acceptedKeys.length,
    updated: updatedKeys.length,
    skipped: 0,
    accepted: acceptedKeys.length,
    duplicates: updatedKeys.length,
    acceptedKeys: acceptedKeys,
    updatedKeys: updatedKeys,
    duplicateKeys: updatedKeys,
    warnings: warnings.slice(0, 20)
  };
}

function doPost(e) {
  var payload = null;
  try {
    payload = JSON.parse(e && e.postData ? e.postData.contents : '');
  } catch (error) {
    return jsonResponse_({ ok: false, error: 'Isi kiriman bukan JSON valid.' });
  }

  var tokenError = checkToken_(payload);
  if (tokenError) return jsonResponse_({ ok: false, error: tokenError });

  if (payload.action === 'ping') {
    if (payload.sheetName != null) {
      var pingNameError = validateSheetName_(payload.sheetName);
      if (pingNameError) return jsonResponse_({ ok: false, error: pingNameError });
    }
    return jsonResponse_({
      ok: true,
      message: 'Koneksi berhasil.',
      sheetName: payload.sheetName || null
    });
  }
  if (payload.action !== 'record' || !Array.isArray(payload.orders)) {
    return jsonResponse_({ ok: false, error: 'Aksi tidak dikenal.' });
  }
  var sheetName = String(payload.sheetName == null ? '' : payload.sheetName).trim();
  var nameError = validateSheetName_(sheetName);
  if (nameError) return jsonResponse_({ ok: false, error: nameError });
  for (var i = 0; i < payload.orders.length; i++) {
    var invalid = validateOrder_(payload.orders[i]);
    if (invalid) return jsonResponse_({ ok: false, error: invalid });
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    return jsonResponse_(recordOrders_(payload.orders, sheetName));
  } catch (error) {
    return jsonResponse_({ ok: false, error: String(error && error.message || error) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return jsonResponse_({
    ok: true,
    message: 'Penerima Pencatat Order BigSeller aktif. Kiriman memakai POST dari extension.'
  });
}
