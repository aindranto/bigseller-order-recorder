'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Muat Code.gs di konteks dengan tiruan Apps Script. Sheet tiruan
// menyimpan nilai sel apa adanya dan mendukung sisip kolom, supaya
// migrasi header, upsert, dan setup multi-tab bisa diuji lokal tanpa
// menyentuh Sheet asli.
function loadCodeGs() {
  const code = fs.readFileSync(
    path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'
  );

  function makeSheet(name, rows) {
    return {
      _name: name,
      _rows: rows || [],
      _hidden: [],
      _formulas: {},
      _numberFormats: [],
      getName() { return this._name; },
      setName(next) { this._name = next; },
      getLastRow() {
        let last = 0;
        this._rows.forEach((row, i) => {
          if (row.some((cell) => cell !== '' && cell != null)) last = i + 1;
        });
        return last;
      },
      getRange(row, col, numRows, numCols) {
        const sheet = this;
        return {
          getValues() {
            const values = [];
            for (let r = 0; r < (numRows || 1); r++) {
              const line = [];
              for (let c = 0; c < (numCols || 1); c++) {
                const source = sheet._rows[row - 1 + r] || [];
                line.push(source[col - 1 + c] == null ? '' : source[col - 1 + c]);
              }
              values.push(line);
            }
            return values;
          },
          setValues(values) {
            values.forEach((line, r) => {
              while (sheet._rows.length < row + r) sheet._rows.push([]);
              line.forEach((value, c) => {
                sheet._rows[row - 1 + r][col - 1 + c] = value;
              });
            });
          },
          setFormula(formula) {
            sheet._formulas[row + ',' + col] = formula;
          },
          setNumberFormat(format) {
            sheet._numberFormats.push({
              row, col, numRows: numRows || 1, numCols: numCols || 1, format
            });
          }
        };
      },
      insertColumnsAfter(column, howMany) {
        this._rows.forEach((row) => {
          for (let i = 0; i < howMany; i++) row.splice(column, 0, '');
        });
      },
      insertColumnsBefore(column, howMany) {
        this._rows.forEach((row) => {
          for (let i = 0; i < howMany; i++) row.splice(column - 1, 0, '');
        });
      },
      getMaxRows() { return 1000; },
      showColumns() {},
      hideColumns(column) { this._hidden.push(column); },
      setFrozenRows() {}
    };
  }

  const spreadsheet = {
    _sheets: [],
    getSheetByName(name) {
      return this._sheets.find((sheet) => sheet.getName() === name) || null;
    },
    insertSheet(name) {
      const sheet = makeSheet(name);
      this._sheets.push(sheet);
      return sheet;
    },
    getSheets() { return this._sheets.slice(); }
  };

  const context = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => (key === 'TOKEN' ? 'token-sintetis' : null)
      })
    },
    Utilities: {
      // Tiruan formatDate Apps Script untuk pola yang dipakai kode:
      // yyyy-MM-dd, HH:mm, dan yyyy-MM-dd HH:mm:ss zona Asia/Jakarta.
      formatDate: (date, timeZone, pattern) => {
        if (pattern.indexOf('ss') !== -1) return '2026-12-17 18:00:00';
        const parts = {};
        new Intl.DateTimeFormat('en-GB', {
          timeZone: timeZone || 'Asia/Jakarta',
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
          hourCycle: 'h23'
        }).formatToParts(date).forEach((part) => {
          parts[part.type] = part.value;
        });
        return pattern
          .replace('yyyy', parts.year)
          .replace('MM', parts.month)
          .replace('dd', parts.day)
          .replace('HH', parts.hour)
          .replace('mm', parts.minute)
          .replace('ss', parts.second);
      }
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
    },
    ContentService: {
      createTextOutput: (text) => ({
        text,
        setMimeType() { return this; }
      }),
      MimeType: { JSON: 'JSON' }
    }
  });
  vm.runInContext(code, context);
  return { gs: context, spreadsheet, makeSheet };
}

function syntheticOrder(overrides) {
  return {
    orderNoMarketplace: 'SYNTHETIC12345',
    orderNoBigSeller: 'BS00SYN000001',
    marketplace: 'Shopee',
    store: 'Toko Sintetis',
    paidAt: '2026-12-16T12:10:00+07:00',
    shipping: 'Shopee-ID-SPX Standard',
    systemStatus: 'New',
    marketplaceStatus: 'Processed',
    orderValue: 150000,
    items: [{
      sku: '123456789012',
      productName: '',
      variant: 'Merah',
      qty: 2,
      unitPrice: 75000
    }],
    ...(overrides || {})
  };
}

test('keputusan skema header: kosong, baru, 0.1.2, lama, tidak dikenal', () => {
  const { gs } = loadCodeGs();
  assert.equal(gs.headerSchemaDecision_([]), 'kosong');
  assert.equal(gs.headerSchemaDecision_(gs.HEADERS.slice()), 'baru');
  assert.equal(gs.headerSchemaDecision_(gs.HEADERS_012.slice()), '0.1.2');
  assert.equal(gs.headerSchemaDecision_(gs.HEADERS_LAMA.slice()), 'lama');
  assert.equal(gs.headerSchemaDecision_(['Kolom', 'Buatan']), 'tidak-dikenal');
  assert.equal(gs.HEADERS.length, 18);
  assert.equal(gs.HEADERS[16], 'Terakhir Diupdate');
  assert.equal(gs.HEADERS[17], 'Kunci Dobel');
  assert.equal(gs.KEY_COLUMN, 18);
});

test('validasi nama tab: Rekap Semua Akun dan pola buruk ditolak', () => {
  const { gs } = loadCodeGs();
  assert.equal(gs.validateSheetName_('BrandA'), null);
  assert.equal(gs.validateSheetName_('BrandB'), null);
  assert.match(gs.validateSheetName_('Rekap Semua Akun'), /terlarang/);
  assert.match(gs.validateSheetName_('gabungan'), /terlarang/);
  assert.match(gs.validateSheetName_(''), /kosong/);
  assert.match(gs.validateSheetName_('Tab/Buruk'), /tidak valid/);
  assert.match(gs.validateSheetName_('Tab[1]'), /tidak valid/);
});

test('setupSheet tanpa tab akun: hanya Rekap Semua Akun, header saja tanpa error', () => {
  const { gs, spreadsheet, makeSheet } = loadCodeGs();
  spreadsheet._sheets.push(makeSheet('Sheet1', []));
  const note = gs.setupSheet();
  assert.match(note, /Belum ada tab akun/);
  // Tidak ada tab akun bawaan yang dibuat.
  assert.equal(spreadsheet.getSheetByName('BrandA'), null);
  assert.equal(spreadsheet.getSheetByName('BrandB'), null);
  const rekap = spreadsheet.getSheetByName('Rekap Semua Akun');
  assert.equal(rekap._rows[0][0], 'Akun');
  assert.equal(rekap._rows[0].length, 18);
  assert.equal(rekap._formulas['2,1'], '=""');
  // Idempoten.
  gs.setupSheet();
  assert.equal(spreadsheet.getSheets().length, 2);
});

test('setupSheet: tab akun yang sudah ada dimigrasi dan ikut rekap, Sheet1 diabaikan', () => {
  const { gs, spreadsheet, makeSheet } = loadCodeGs();
  const legacyRow = gs.HEADERS_012.slice();
  const dataRow = new Array(17).fill('');
  dataRow[3] = 'SYNTHETIC12345';
  dataRow[7] = '123456789012';
  dataRow[16] = 'SYNTHETIC12345|123456789012';
  spreadsheet._sheets.push(makeSheet('Sheet1', []));
  spreadsheet._sheets.push(makeSheet('BrandA', [legacyRow, dataRow]));
  spreadsheet._sheets.push(makeSheet('BrandB', [gs.HEADERS.slice()]));

  const note = gs.setupSheet();
  assert.match(note, /Tab BrandA siap \(header dimigrasi dari skema 0\.1\.2\)/);
  assert.match(note, /Tab BrandB siap\./);

  const brandA = spreadsheet.getSheetByName('BrandA');
  assert.equal(JSON.stringify(brandA._rows[0].slice(0, 18)), JSON.stringify(gs.HEADERS));
  // Kunci dobel baris lama bergeser ke kolom R, Terakhir Diupdate kosong.
  assert.equal(brandA._rows[1][17], 'SYNTHETIC12345|123456789012');
  assert.equal(brandA._rows[1][16], '');
  assert.equal(JSON.stringify(brandA._hidden), '[1,5,18]');

  const rekap = spreadsheet.getSheetByName('Rekap Semua Akun');
  assert.equal(rekap._rows[0][0], 'Akun');
  assert.equal(rekap._rows[0][1], 'Waktu Dicatat');
  assert.equal(rekap._rows[0].length, 18);
  assert.match(rekap._formulas['2,1'], /VSTACK/);
  assert.match(rekap._formulas['2,1'], /BrandA/);
  assert.match(rekap._formulas['2,1'], /BrandB/);
  assert.doesNotMatch(rekap._formulas['2,1'], /Sheet1/);
  assert.match(rekap._formulas['2,1'], /IFERROR/);

  // Format Rekap Semua Akun: hasil rumus tidak mewarisi format tab sumber,
  // tanggal dan jam harus diformat di seluruh kolom data dari baris
  // 2 sampai akhir grid, kolom B dan F disembunyikan.
  const formats = {};
  rekap._numberFormats.forEach((entry) => {
    assert.equal(entry.row, 2);
    assert.equal(entry.numRows, 999);
    assert.equal(entry.numCols, 1);
    formats[entry.col] = entry.format;
  });
  assert.deepEqual(formats, {
    2: 'yyyy-mm-dd hh:mm:ss',
    3: 'yyyy-mm-dd',
    4: 'hh:mm',
    13: '#,##0',
    14: '#,##0',
    18: 'yyyy-mm-dd hh:mm:ss'
  });
  assert.equal(JSON.stringify(rekap._hidden), '[2,6]');

  // Idempoten: jalan kedua tidak mengubah header dan tidak dobel tab.
  gs.setupSheet();
  assert.equal(spreadsheet.getSheets().length, 4);
  assert.equal(JSON.stringify(brandA._rows[0].slice(0, 18)), JSON.stringify(gs.HEADERS));
});

test('tab akun dibuat kiriman pertama, setupSheet berikutnya memuatnya ke rekap', () => {
  const { gs, spreadsheet } = loadCodeGs();
  gs.setupSheet();
  assert.equal(gs.recordOrders_([syntheticOrder()], 'BrandA').added, 1);
  const brandA = spreadsheet.getSheetByName('BrandA');
  assert.equal(JSON.stringify(brandA._rows[0].slice(0, 18)), JSON.stringify(gs.HEADERS));
  gs.setupSheet();
  const rekap = spreadsheet.getSheetByName('Rekap Semua Akun');
  assert.match(rekap._formulas['2,1'], /BrandA/);
});

test('migrasi header 0.1.1: harga dan Terakhir Diupdate tersisip, data utuh', () => {
  const { gs, spreadsheet, makeSheet } = loadCodeGs();
  const dataRow = new Array(15).fill('');
  dataRow[3] = 'SYNTHETIC12345';
  dataRow[7] = 'SKU-1';
  dataRow[10] = 1;
  dataRow[14] = 'SYNTHETIC12345|SKU-1';
  const sheet = makeSheet('BrandA', [gs.HEADERS_LAMA.slice(), dataRow]);
  spreadsheet._sheets.push(sheet);
  assert.equal(gs.ensureHeaders_(sheet), 'lama');
  assert.equal(JSON.stringify(sheet._rows[0].slice(0, 18)), JSON.stringify(gs.HEADERS));
  assert.equal(sheet._rows[1][3], 'SYNTHETIC12345');
  assert.equal(sheet._rows[1][10], 1);
  assert.equal(sheet._rows[1][11], '');
  assert.equal(sheet._rows[1][17], 'SYNTHETIC12345|SKU-1');
});

test('upsert: baris baru ditambah, sinkron ulang memperbarui status tanpa dobel', () => {
  const { gs, spreadsheet } = loadCodeGs();
  gs.setupSheet();

  const first = gs.recordOrders_([syntheticOrder()], 'BrandA');
  assert.equal(first.added, 1);
  assert.equal(first.updated, 0);
  const sheet = spreadsheet.getSheetByName('BrandA');
  assert.equal(sheet.getLastRow(), 2);
  assert.equal(sheet._rows[1][14], 'New');
  assert.equal(sheet._rows[1][16], '2026-12-17 18:00:00');

  const second = gs.recordOrders_([syntheticOrder({
    systemStatus: 'Completed',
    marketplaceStatus: 'Completed',
    shipping: 'Shopee-ID-SPX Hemat',
    items: [{
      sku: '123456789012',
      productName: 'Nama Produk Asli',
      variant: 'Merah',
      qty: 2,
      unitPrice: 70000
    }]
  })], 'BrandA');
  assert.equal(second.added, 0);
  assert.equal(second.updated, 1);
  assert.equal(sheet.getLastRow(), 2);
  assert.equal(sheet._rows[1][14], 'Completed');
  assert.equal(sheet._rows[1][13], 'Shopee-ID-SPX Hemat');
  assert.equal(sheet._rows[1][11], 70000);
  // Nama produk terisi mengisi sel yang tadinya kosong.
  assert.equal(sheet._rows[1][8], 'Nama Produk Asli');

  // Nama produk kosong tidak menimpa yang terisi, identitas beda
  // dilaporkan dan nilai lama dipertahankan.
  const third = gs.recordOrders_([syntheticOrder({
    store: 'Toko Lain',
    systemStatus: 'Canceled',
    marketplaceStatus: 'Cancelled'
  })], 'BrandA');
  assert.equal(third.updated, 1);
  assert.equal(sheet._rows[1][8], 'Nama Produk Asli');
  assert.equal(sheet._rows[1][6], 'Toko Sintetis');
  assert.equal(sheet._rows[1][14], 'Canceled');
  assert.equal(third.warnings.length, 1);
  assert.match(third.warnings[0], /Toko/);
});

test('upsert per tab: order sama di tab lain tidak saling menahan', () => {
  const { gs, spreadsheet } = loadCodeGs();
  gs.setupSheet();
  assert.equal(gs.recordOrders_([syntheticOrder()], 'BrandA').added, 1);
  assert.equal(gs.recordOrders_([syntheticOrder()], 'BrandB').added, 1);
  assert.equal(spreadsheet.getSheetByName('BrandB').getLastRow(), 2);
});

test('tab akun baru dibuat beserta header saat pertama ditulis', () => {
  const { gs, spreadsheet } = loadCodeGs();
  const result = gs.recordOrders_([syntheticOrder()], 'Brand Baru');
  assert.equal(result.added, 1);
  const sheet = spreadsheet.getSheetByName('Brand Baru');
  assert.equal(JSON.stringify(sheet._rows[0].slice(0, 18)), JSON.stringify(gs.HEADERS));
});

test('doPost: nama tab terlarang dan token salah ditolak', () => {
  const { gs } = loadCodeGs();
  function post(payload) {
    return JSON.parse(gs.doPost({
      postData: { contents: JSON.stringify(payload) }
    }).text);
  }
  const base = { action: 'record', orders: [syntheticOrder()] };
  assert.match(
    post({ ...base, token: 'salah', sheetName: 'BrandA' }).error,
    /Token salah/
  );
  assert.match(
    post({ ...base, token: 'token-sintetis', sheetName: 'Rekap Semua Akun' }).error,
    /terlarang/
  );
  assert.match(
    post({ ...base, token: 'token-sintetis' }).error,
    /kosong/
  );
  const ok = post({ ...base, token: 'token-sintetis', sheetName: 'BrandA' });
  assert.equal(ok.ok, true);
  assert.equal(ok.added, 1);
  assert.equal(ok.sheetName, 'BrandA');
});

test('rumus Rekap Semua Akun menangani tab kosong dengan IFERROR', () => {
  const { gs } = loadCodeGs();
  const formula = gs.combinedFormula_(['BrandA', 'BrandB']);
  assert.match(formula, /^=IFERROR\(SORT\(FILTER\(VSTACK\(/);
  assert.match(formula, /MAKEARRAY\(1;17/);
  assert.match(formula, /3;TRUE;4;TRUE/);
});

test('rumus Rekap Semua Akun memakai titik koma, tanpa pemisah koma argumen', () => {
  const { gs } = loadCodeGs();
  const formula = gs.combinedFormula_(['BrandA', 'BrandB']);
  // Spreadsheet locale Indonesia menolak koma sebagai pemisah argumen.
  assert.equal(formula.includes(','), false);
  assert.match(formula, /MAP\('BrandA'!\$A\$2:\$A;LAMBDA\(r;"BrandA"\)\)/);
  assert.match(formula, /VSTACK\(IFERROR\(.*\);IFERROR\(/);
  assert.match(formula, /CHOOSECOLS\(VSTACK\(.*\);5\)/);
});

test('rumus Rekap Semua Akun tidak menutup HSTACK kosong terlalu awal', () => {
  const { gs } = loadCodeGs();
  const formula = gs.combinedFormula_(['BrandA', 'BrandB']);
  // Bug lapangan 17 Des 2026: HSTACK("");MAKEARRAY(...) menutup
  // HSTACK terlalu awal, MAKEARRAY jadi argumen ketiga IFERROR dan
  // errornya ditelan IFERROR luar sehingga Rekap Semua Akun kosong.
  assert.equal(formula.includes('HSTACK("");'), false);
  assert.match(formula, /HSTACK\("";MAKEARRAY\(1;17;LAMBDA\(r;c;""\)\)\)\)/);
  // Saringan luar memakai CHOOSECOLS, bukan INDEX berargumen kosong.
  assert.match(formula, /CHOOSECOLS\(/);
  assert.equal(/INDEX\([^)]*;;/.test(formula), false);
  assert.equal(formula.includes(';;'), false);
});

test('harga ditulis sebagai angka, yang hilang menjadi sel kosong', () => {
  const { gs } = loadCodeGs();
  assert.equal(gs.numberOrEmpty_(100000), 100000);
  assert.equal(gs.numberOrEmpty_(0), 0);
  assert.equal(gs.numberOrEmpty_(null), '');
  assert.equal(gs.numberOrEmpty_('bukan angka'), '');
  assert.equal(gs.numberOrEmpty_(-5), '');
});

test('Nilai Order adalah Harga Satuan dikali QTY, orderValue kiriman diabaikan', () => {
  const { gs, spreadsheet } = loadCodeGs();
  gs.setupSheet();
  // orderValue kiriman sengaja salah, hasil harus 75000 x 2.
  gs.recordOrders_([syntheticOrder({ orderValue: 15000 })], 'BrandA');
  const sheet = spreadsheet.getSheetByName('BrandA');
  assert.equal(sheet._rows[1][11], 75000);
  assert.equal(sheet._rows[1][12], 150000);

  // Update dengan harga baru mengoreksi nilai, harga kosong kiriman
  // tetap menghitung ulang dari harga lama.
  gs.recordOrders_([syntheticOrder({
    orderValue: 999,
    items: [{ sku: '123456789012', productName: '', variant: 'Merah', qty: 2, unitPrice: 70000 }]
  })], 'BrandA');
  assert.equal(sheet._rows[1][12], 140000);
  sheet._rows[1][12] = 15000; // nilai lama yang salah
  gs.recordOrders_([syntheticOrder({
    items: [{ sku: '123456789012', productName: '', variant: 'Merah', qty: 2, unitPrice: null }]
  })], 'BrandA');
  assert.equal(sheet._rows[1][12], 140000);

  // Harga kosong sejak awal berarti Nilai Order kosong.
  gs.recordOrders_([syntheticOrder({
    orderNoMarketplace: 'SYNTHETIC12346',
    items: [{ sku: '210987654321', productName: '', variant: '', qty: 1, unitPrice: null }]
  })], 'BrandA');
  assert.equal(sheet._rows[2][11], '');
  assert.equal(sheet._rows[2][12], '');
  assert.equal(gs.computedOrderValue_(100000, 3), 300000);
  assert.equal(gs.computedOrderValue_(null, 3), '');
});

test('setupSheet membersihkan Nama Produk kurir lama dan menyembunyikan kolom A dan E', () => {
  const { gs, spreadsheet } = loadCodeGs();
  gs.setupSheet();
  gs.recordOrders_([syntheticOrder()], 'BrandA');
  const sheet = spreadsheet.getSheetByName('BrandA');
  sheet._rows.length = 1;
  const names = ['SPX Instant Prioritas', 'Gojek', 'JNE Reguler',
    'Tokopedia', 'J&T-MP', 'Nama Produk Asli Panjang', ''];
  names.forEach((name, i) => {
    const row = new Array(18).fill('');
    row[3] = 'SYNTHETIC1234' + i;
    row[7] = 'SKU-' + i;
    row[8] = name;
    row[17] = row[3] + '|' + row[7];
    sheet._rows.push(row);
  });
  const note = gs.setupSheet();
  assert.match(note, /5 Nama Produk berisi nama kurir atau marketplace dibersihkan/);
  assert.deepEqual(
    sheet._rows.slice(1).map((row) => row[8]),
    ['', '', '', '', '', 'Nama Produk Asli Panjang', '']
  );
  // Aman diulang, jalan kedua nol yang dibersihkan.
  assert.equal(gs.cleanProductNames_(sheet), 0);
  // Kolom Waktu Dicatat (1), Nomor Order BigSeller (5), Kunci Dobel
  // (18) tersembunyi di tab akun.
  [1, 5, 18].forEach((col) => assert.ok(sheet._hidden.includes(col), 'kolom ' + col));
  gs.recordOrders_([syntheticOrder()], 'BrandB');
  const brandB = spreadsheet.getSheetByName('BrandB');
  [1, 5, 18].forEach((col) => assert.ok(brandB._hidden.includes(col), 'BrandB kolom ' + col));
  // Rekap Semua Akun tetap memuat semua kolom termasuk Waktu Dicatat.
  const rekap2 = spreadsheet.getSheetByName('Rekap Semua Akun');
  assert.equal(rekap2._rows[0][1], 'Waktu Dicatat');
  assert.equal(rekap2._rows[0][5], 'Nomor Order BigSeller');
});

test('nama kurir kiriman tidak ditulis, nama lama kurir dibersihkan saat update', () => {
  const { gs, spreadsheet } = loadCodeGs();
  gs.setupSheet();
  gs.recordOrders_([syntheticOrder({
    items: [{ sku: '123456789012', productName: 'SPX Instant', variant: 'Merah', qty: 2, unitPrice: 75000 }]
  })], 'BrandA');
  const sheet = spreadsheet.getSheetByName('BrandA');
  assert.equal(sheet._rows[1][8], '');
  sheet._rows[1][8] = 'GrabExpress Instant';
  gs.recordOrders_([syntheticOrder()], 'BrandA');
  assert.equal(sheet._rows[1][8], '');
});


test('normalisasi tanggal dan jam lama berbentuk Date tidak memicu peringatan palsu', () => {
  const { gs, spreadsheet } = loadCodeGs();
  gs.setupSheet();
  assert.equal(gs.recordOrders_([syntheticOrder()], 'BrandA').added, 1);
  const sheet = spreadsheet.getSheetByName('BrandA');
  // Sheets menafsirkan teks tanggal dan jam sebagai objek Date:
  // Tanggal Bayar 2026-12-16 dan Jam Bayar 12:10 zona Asia/Jakarta.
  sheet._rows[1][1] = new Date(Date.UTC(2026, 11, 15, 17, 0));
  sheet._rows[1][2] = new Date(Date.UTC(1899, 11, 30, 5, 3));
  const same = gs.recordOrders_([syntheticOrder()], 'BrandA');
  assert.equal(same.updated, 1);
  assert.equal(same.warnings.length, 0);
  // Perbedaan sungguhan tetap diperingatkan.
  sheet._rows[1][1] = new Date(Date.UTC(2026, 11, 14, 17, 0));
  sheet._rows[1][2] = new Date(Date.UTC(1899, 11, 30, 1, 58));
  const different = gs.recordOrders_([syntheticOrder()], 'BrandA');
  assert.equal(different.warnings.length, 2);
  assert.match(different.warnings[0], /Tanggal Bayar.*2026-12-15.*2026-12-16/);
  assert.match(different.warnings[1], /Jam Bayar.*09:05.*12:10/);
  // Bentuk teks tetap dibandingkan apa adanya.
  assert.equal(gs.normalizeIdentityValue_(gs.COL.paidDate, '2026-12-16'),
    '2026-12-16');
  assert.equal(gs.normalizeIdentityValue_(gs.COL.paidTime, '12:10'), '12:10');
});

test('pengurutan tab akun: tanggal dan jam bayar menurun, telat bayar pindah benar', () => {
  const { gs, spreadsheet, makeSheet } = loadCodeGs();
  function dataRow(date, time, orderNo, sku) {
    const row = new Array(18).fill('');
    row[1] = date;
    row[2] = time;
    row[3] = orderNo;
    row[7] = sku;
    row[17] = orderNo + '|' + sku;
    return row;
  }
  // Urutan daftar BigSeller mengikuti waktu dibuat: order telat
  // bayar 17 Des 19:30 menyisip di antara order 16 Des. Bentuk sel
  // campuran teks dan objek Date, jam teks satu digit ikut diuji.
  const sheet = makeSheet('BrandA', [
    gs.HEADERS.slice(),
    dataRow('2026-12-17', '10:32', 'ORD-A', 'SKU-A'),
    dataRow('2026-12-16', '21:20', 'ORD-B', 'SKU-B'),
    dataRow(new Date(Date.UTC(2026, 11, 16, 17, 0)),
      new Date(Date.UTC(1899, 11, 30, 12, 30)), 'ORD-TELAT', 'SKU-T'),
    dataRow('2026-12-16', '14:28', 'ORD-C', 'SKU-C'),
    dataRow('2026-12-16', '8:49', 'ORD-D', 'SKU-D'),
    new Array(18).fill(''),
    dataRow('2026-12-15', '23:59', 'ORD-E', 'SKU-E')
  ]);
  spreadsheet._sheets.push(sheet);

  assert.equal(gs.sortAccountSheet_(sheet), true);
  // Header tetap, baris kosong tengah jatuh ke bawah, kunci dobel
  // tetap menempel pada barisnya.
  assert.equal(JSON.stringify(sheet._rows[0].slice(0, 18)), JSON.stringify(gs.HEADERS));
  assert.deepEqual(
    sheet._rows.slice(1, 7).map((row) => row[3]),
    ['ORD-TELAT', 'ORD-A', 'ORD-B', 'ORD-C', 'ORD-D', 'ORD-E']
  );
  assert.equal(sheet._rows[1][17], 'ORD-TELAT|SKU-T');
  assert.ok(sheet._rows[7].every((cell) => cell === ''));
  // Aman diulang: urutan sudah benar, tidak ditulis lagi.
  assert.equal(gs.sortAccountSheet_(sheet), false);
  assert.deepEqual(
    sheet._rows.slice(1, 7).map((row) => row[3]),
    ['ORD-TELAT', 'ORD-A', 'ORD-B', 'ORD-C', 'ORD-D', 'ORD-E']
  );
});

test('pencatatan dan setupSheet mengurutkan tab akun otomatis', () => {
  const { gs, spreadsheet } = loadCodeGs();
  gs.setupSheet();
  // Kiriman mengikuti urutan daftar BigSeller, bukan tanggal bayar.
  gs.recordOrders_([
    syntheticOrder({
      orderNoMarketplace: 'ORD-LAMA',
      paidAt: '2026-12-16T21:20:00+07:00',
      items: [{ sku: 'SKU-LAMA', productName: '', variant: '', qty: 1, unitPrice: 1000 }]
    }),
    syntheticOrder({
      orderNoMarketplace: 'ORD-TELAT',
      paidAt: '2026-12-17T19:30:00+07:00',
      items: [{ sku: 'SKU-TELAT', productName: '', variant: '', qty: 1, unitPrice: 1000 }]
    }),
    syntheticOrder({
      orderNoMarketplace: 'ORD-PAGI',
      paidAt: '2026-12-17T08:49:00+07:00',
      items: [{ sku: 'SKU-PAGI', productName: '', variant: '', qty: 1, unitPrice: 1000 }]
    })
  ], 'BrandA');
  const sheet = spreadsheet.getSheetByName('BrandA');
  assert.deepEqual(
    sheet._rows.slice(1).map((row) => row[3]),
    ['ORD-TELAT', 'ORD-PAGI', 'ORD-LAMA']
  );

  // Baris lama yang diacak manual dirapikan setupSheet berikutnya.
  const first = sheet._rows[1];
  sheet._rows[1] = sheet._rows[3];
  sheet._rows[3] = first;
  gs.setupSheet();
  assert.deepEqual(
    sheet._rows.slice(1).map((row) => row[3]),
    ['ORD-TELAT', 'ORD-PAGI', 'ORD-LAMA']
  );
});
