'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Muat Kode.gs pemantau di konteks tiruan Apps Script. Dokumen
// tiruan berisi tab Rekap Semua Akun sintetis, UrlFetchApp tiruan
// mencatat kiriman ntfy tanpa jaringan sungguhan.
function loadPemantau(options) {
  const opts = options || {};
  const code = fs.readFileSync(
    path.join(__dirname, '..', 'apps-script-pemantau', 'Kode.gs'), 'utf8'
  );

  function makeSheet(name, rows) {
    return {
      _name: name,
      _rows: rows || [],
      _hiddenSheet: false,
      getName() { return this._name; },
      hideSheet() { this._hiddenSheet = true; },
      setFrozenRows() {},
      getLastRow() {
        let last = 0;
        this._rows.forEach((row, i) => {
          if (row.some((cell) => cell !== '' && cell != null)) last = i + 1;
        });
        return last;
      },
      getDataRange() {
        const sheet = this;
        return { getValues: () => sheet._rows.map((row) => row.slice()) };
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
          clearContent() {
            for (let r = 0; r < (numRows || 1); r++) {
              for (let c = 0; c < (numCols || 1); c++) {
                if (sheet._rows[row - 1 + r]) {
                  sheet._rows[row - 1 + r][col - 1 + c] = '';
                }
              }
            }
          }
        };
      }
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
    }
  };

  const headerRekap = ['Akun', 'Waktu Dicatat', 'Tanggal Bayar', 'Jam Bayar',
    'Nomor Order Marketplace', 'Nomor Order BigSeller', 'Marketplace',
    'Toko', 'SKU', 'Nama Produk', 'Varian', 'QTY', 'Harga Satuan',
    'Nilai Order', 'Pengiriman', 'Status Sistem', 'Status Marketplace',
    'Terakhir Diupdate'];
  const rekap = makeSheet('Rekap Semua Akun', [headerRekap.slice()]);
  spreadsheet._sheets.push(rekap);

  const properties = Object.assign({
    SPREADSHEET_ID: 'id-dokumen-sintetis',
    NTFY_TOPIC: 'topik-sintetis-uji'
  }, opts.properties || {});
  const kiriman = [];
  const pemicu = [];
  let gagalKirim = !!opts.gagalKirim;

  const context = vm.createContext({
    SpreadsheetApp: { openById: () => spreadsheet },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => (key in properties ? properties[key] : null),
        setProperty: (key, value) => { properties[key] = value; }
      })
    },
    UrlFetchApp: {
      fetch: (url, params) => {
        kiriman.push({ url, params });
        return { getResponseCode: () => (gagalKirim ? 500 : 200) };
      }
    },
    ScriptApp: {
      getProjectTriggers: () => pemicu.slice(),
      deleteTrigger: (trigger) => {
        const i = pemicu.indexOf(trigger);
        if (i !== -1) pemicu.splice(i, 1);
      },
      newTrigger: (handler) => ({
        timeBased() { return this; },
        everyMinutes() { return this; },
        create() {
          pemicu.push({ getHandlerFunction: () => handler });
        }
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock() {}
      })
    },
    Logger: { log() {} },
    Utilities: {
      formatDate: (date, timeZone, pattern) => {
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
    }
  });
  vm.runInContext(code, context);

  function tambahBaris(overrides) {
    const o = Object.assign({
      akun: 'BrandA',
      tanggalBayar: '2026-12-24',
      jamBayar: '09:15',
      nomorOrder: 'ORD-SINTETIS-1',
      marketplace: 'Shopee',
      toko: 'Toko Sintetis',
      sku: 'SKU-001',
      namaProduk: 'Produk Sintetis',
      varian: 'Merah',
      qty: 1,
      hargaSatuan: 50000,
      nilaiOrder: 50000,
      pengiriman: 'SPX Standard',
      statusSistem: 'New',
      statusMarketplace: 'Processed'
    }, overrides || {});
    rekap._rows.push([
      o.akun, '2026-12-24 09:16:00', o.tanggalBayar, o.jamBayar,
      o.nomorOrder, 'BS-SINTETIS', o.marketplace, o.toko, o.sku,
      o.namaProduk, o.varian, o.qty, o.hargaSatuan, o.nilaiOrder,
      o.pengiriman, o.statusSistem, o.statusMarketplace,
      '2026-12-24 09:16:00'
    ]);
    return o;
  }

  return {
    gs: context,
    spreadsheet,
    rekap,
    properties,
    kiriman,
    pemicu,
    tambahBaris,
    setGagalKirim(value) { gagalKirim = value; }
  };
}

// 24 Des 2026 10.00 WIB sama dengan 03.00 UTC.
const JAM_KERJA = new Date(Date.UTC(2026, 11, 24, 3, 0));
// 24 Des 2026 20.00 WIB sama dengan 13.00 UTC.
const LUAR_JAM = new Date(Date.UTC(2026, 11, 24, 13, 0));

test('pemantau: jalan pertama patokan awal diam, kunci dicatat', () => {
  const env = loadPemantau();
  env.tambahBaris();
  env.tambahBaris({ nomorOrder: 'ORD-SINTETIS-2', sku: 'SKU-002' });
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.patokanAwal, true);
  assert.equal(hasil.kunciBaru, 2);
  assert.equal(env.kiriman.length, 0);
  const tabKunci = env.spreadsheet.getSheetByName('Pemantau Kunci');
  assert.equal(tabKunci._hiddenSheet, true);
  assert.equal(tabKunci.getLastRow(), 3);
  // Jalan kedua tanpa baris baru tetap diam.
  const kedua = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(kedua.kunciBaru, 0);
  assert.equal(env.kiriman.length, 0);
});

test('pemantau: kunci baru hari ini dinotifikasi satu pesan utuh', () => {
  const env = loadPemantau();
  env.tambahBaris();
  env.gs.prosesPantauan_(JAM_KERJA);
  env.tambahBaris({
    nomorOrder: 'ORD-SINTETIS-9', sku: 'SKU-009', qty: 2,
    nilaiOrder: 150000, tanggalBayar: '2026-12-24'
  });
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.notifikasi, 1);
  assert.equal(env.kiriman.length, 1);
  assert.equal(env.kiriman[0].url,
    'https://ntfy.sh/topik-sintetis-uji');
  assert.match(env.kiriman[0].params.headers.Title, /Order baru/);
  assert.match(env.kiriman[0].params.payload, /ORD-SINTETIS-9/);
  assert.match(env.kiriman[0].params.payload, /SKU-009 x2/);
  assert.match(env.kiriman[0].params.payload, /Rp150\.000/);
  const riwayat = env.spreadsheet.getSheetByName('Riwayat Notifikasi');
  assert.equal(riwayat._rows[1][2], 'ORD-SINTETIS-9');
  assert.equal(riwayat._rows[1][7], 'Terkirim');
});

test('pemantau: order lama hasil sinkron dicatat tanpa notifikasi', () => {
  const env = loadPemantau();
  env.tambahBaris();
  env.gs.prosesPantauan_(JAM_KERJA);
  env.tambahBaris({
    nomorOrder: 'ORD-LAMA', sku: 'SKU-LAMA',
    tanggalBayar: '2026-12-01'
  });
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.kunciBaru, 1);
  assert.equal(hasil.notifikasi, 0);
  assert.equal(env.kiriman.length, 0);
  // Kemarin masih layak dinotifikasi.
  env.tambahBaris({
    nomorOrder: 'ORD-KEMARIN', sku: 'SKU-KEMARIN',
    tanggalBayar: '2026-12-23'
  });
  assert.equal(env.gs.prosesPantauan_(JAM_KERJA).notifikasi, 1);
});

test('pemantau: update status kunci sama tidak dinotifikasi ulang', () => {
  const env = loadPemantau();
  env.tambahBaris();
  env.gs.prosesPantauan_(JAM_KERJA);
  // Status berubah di baris yang sama, kunci tidak berubah.
  env.rekap._rows[1][15] = 'Completed';
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.kunciBaru, 0);
  assert.equal(env.kiriman.length, 0);
});

test('pemantau: multi-SKU satu order jadi satu notifikasi', () => {
  const env = loadPemantau();
  env.gs.prosesPantauan_(JAM_KERJA);
  env.tambahBaris({ nomorOrder: 'ORD-MULTI', sku: 'SKU-A', qty: 1, nilaiOrder: 10000 });
  env.tambahBaris({ nomorOrder: 'ORD-MULTI', sku: 'SKU-B', qty: 3, nilaiOrder: 30000 });
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.orderBaru, 1);
  assert.equal(env.kiriman.length, 1);
  assert.match(env.kiriman[0].params.payload, /SKU-A x1/);
  assert.match(env.kiriman[0].params.payload, /SKU-B x3/);
  assert.match(env.kiriman[0].params.payload, /Rp40\.000/);
  const riwayat = env.spreadsheet.getSheetByName('Riwayat Notifikasi');
  assert.equal(riwayat._rows[1][4], 'SKU-A, SKU-B');
  assert.equal(riwayat._rows[1][5], 4);
});

test('pemantau: properti wajib kosong berhenti diam-diam', () => {
  const env = loadPemantau({ properties: { NTFY_TOPIC: '' } });
  env.tambahBaris();
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.jalan, false);
  assert.equal(hasil.alasan, 'properti-kosong');
  assert.equal(env.kiriman.length, 0);
});

test('pemantau: kegagalan kirim tercatat dan tidak diulang', () => {
  const env = loadPemantau({ gagalKirim: true });
  env.gs.prosesPantauan_(JAM_KERJA);
  env.tambahBaris({ nomorOrder: 'ORD-GAGAL', sku: 'SKU-GAGAL' });
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.gagal, 1);
  assert.equal(env.kiriman.length, 1);
  const riwayat = env.spreadsheet.getSheetByName('Riwayat Notifikasi');
  assert.match(riwayat._rows[1][7], /^Gagal: HTTP 500/);
  // Server pulih pun order itu tidak dinotifikasi ulang.
  env.setGagalKirim(false);
  const kedua = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(kedua.kunciBaru, 0);
  assert.equal(env.kiriman.length, 1);
});

test('pemantau: batas per jalan, kelebihan diringkas satu pesan', () => {
  const env = loadPemantau();
  env.gs.prosesPantauan_(JAM_KERJA);
  for (let i = 1; i <= 13; i++) {
    env.tambahBaris({
      nomorOrder: 'ORD-BANYAK-' + i,
      sku: 'SKU-BANYAK-' + i
    });
  }
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.orderBaru, 13);
  assert.equal(hasil.diringkas, 3);
  // 10 pesan per order ditambah 1 pesan ringkasan.
  assert.equal(env.kiriman.length, 11);
  assert.match(env.kiriman[10].params.headers.Title, /3 order/);
  const riwayat = env.spreadsheet.getSheetByName('Riwayat Notifikasi');
  assert.equal(riwayat.getLastRow(), 1 + 13);
  assert.equal(riwayat._rows[11][7], 'Diringkas');
});

test('pemantau: di luar jam kerja diam tanpa membaca', () => {
  const env = loadPemantau();
  env.tambahBaris();
  const hasil = env.gs.prosesPantauan_(LUAR_JAM);
  assert.equal(hasil.jalan, false);
  assert.equal(hasil.alasan, 'di-luar-jam-kerja');
  assert.equal(env.kiriman.length, 0);
  assert.equal(env.spreadsheet.getSheetByName('Pemantau Kunci'), null);
});

test('pemantau: jam kerja bisa diatur lewat properti', () => {
  const env = loadPemantau({
    properties: { JAM_MULAI: '07:00', JAM_SELESAI: '21:00' }
  });
  env.tambahBaris();
  const hasil = env.gs.prosesPantauan_(LUAR_JAM);
  assert.equal(hasil.jalan, true);
  assert.equal(hasil.patokanAwal, true);
});

test('pemantau: pasangPemicu tidak dobel, ujiNotifikasi sintetis', () => {
  const env = loadPemantau();
  env.gs.pasangPemicu();
  env.gs.pasangPemicu();
  assert.equal(env.pemicu.length, 1);
  const pesan = env.gs.ujiNotifikasi();
  assert.match(pesan, /terkirim/);
  assert.equal(env.kiriman.length, 1);
  assert.match(env.kiriman[0].params.payload, /UJI-SINTETIS-0001/);
  const riwayat = env.spreadsheet.getSheetByName('Riwayat Notifikasi');
  assert.equal(riwayat._rows[1][7], 'Terkirim (uji)');
});

test('pemantau: resetPatokan mencatat semua kunci tanpa notifikasi', () => {
  const env = loadPemantau();
  env.tambahBaris();
  env.gs.prosesPantauan_(JAM_KERJA);
  env.tambahBaris({ nomorOrder: 'ORD-BARU', sku: 'SKU-BARU' });
  const pesan = env.gs.resetPatokan();
  assert.match(pesan, /2 kunci/);
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.kunciBaru, 0);
  assert.equal(env.kiriman.length, 0);
});

test('pemantau: tanggal sel Date dan kolom bergeser tetap terbaca', () => {
  const env = loadPemantau();
  env.gs.prosesPantauan_(JAM_KERJA);
  // Tanggal Bayar berbentuk objek Date 24 Des 2026 Asia/Jakarta.
  env.tambahBaris({
    nomorOrder: 'ORD-DATE', sku: 'SKU-DATE',
    tanggalBayar: new Date(Date.UTC(2026, 11, 23, 17, 0))
  });
  const hasil = env.gs.prosesPantauan_(JAM_KERJA);
  assert.equal(hasil.notifikasi, 1);
  assert.match(env.kiriman[0].params.payload, /2026-12-24/);
});
