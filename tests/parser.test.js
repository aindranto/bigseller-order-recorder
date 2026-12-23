'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('../src/parser.js');

function fixtureLines(name) {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
  const text = html
    .replace(/<!--[\s\S]*?-->/g, '\n')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
  return parser.normalizeLines(text);
}

function parseFixture(name) {
  const lines = fixtureLines(name);
  return parser.parsePage({
    countsText: lines.join(' '),
    blocks: parser.segmentLinesByBsMarker(lines)
  });
}

test('satu SKU: nama lengkap dipilih, duplikat item digabung, data pembeli tidak ikut', () => {
  const result = parseFixture('order-satu-sku.html');
  assert.equal(result.orders.length, 1);
  const order = result.orders[0];
  assert.equal(order.orderNoMarketplace, 'CONTOH12345678');
  assert.equal(order.orderNoBigSeller, 'BS00ABC000001');
  assert.equal(order.marketplace, 'Shopee');
  assert.equal(order.store, 'Toko Contoh');
  assert.equal(order.paidAt, '2026-12-16T12:10:00+07:00');
  assert.equal(order.shipping, 'Shopee-ID-SPX Standard');
  assert.equal(order.systemStatus, 'New');
  assert.equal(order.marketplaceStatus, 'Processed');
  assert.equal(order.items.length, 1);
  assert.deepEqual(order.items[0], {
    sku: 'CONTOH-SKU-01',
    productName: 'Produk Contoh Serbaguna Ukuran Besar Warna Hitam',
    variant: 'Hitam',
    qty: 2,
    unitPrice: 100000
  });
  // Nilai order adalah jumlah pertama cell Order Value. Jumlah
  // sekunder dan baris diskon tidak boleh tertukar dengannya.
  assert.equal(order.orderValue, 200000);
  assert.deepEqual(order.priceWarnings, []);
  const serialized = JSON.stringify(order);
  assert.equal(serialized.includes('pembeli.contoh'), false);
  assert.equal(serialized.includes('Penerima Contoh'), false);
  assert.equal(serialized.includes('Wilayah Contoh'), false);
});

test('multi-SKU: dua item dengan qty berbeda', () => {
  const result = parseFixture('order-multi-sku.html');
  const order = result.orders[0];
  assert.equal(order.orderNoMarketplace, '123456789012345678');
  assert.equal(order.shipping, 'TikTok-ID-J&T Express');
  assert.equal(order.marketplaceStatus, 'Awaiting Shipment');
  assert.deepEqual(
    order.items.map((item) => [item.sku, item.variant, item.qty, item.unitPrice]),
    [['CONTOH-SKU-01', 'Hitam', 1, 100000], ['CONTOH-SKU-02', 'Putih', 3, 50000]]
  );
  assert.equal(order.orderValue, 250000);
  assert.deepEqual(order.priceWarnings, []);
});

test('format uang: pemisah ribuan dua gaya, tanpa pemisah, dan pecahan', () => {
  assert.equal(parser.parseMoney('IDR 1.234.500'), 1234500);
  assert.equal(parser.parseMoney('IDR 1,234,500'), 1234500);
  assert.equal(parser.parseMoney('IDR 1234500'), 1234500);
  assert.equal(parser.parseMoney('IDR100.000'), 100000);
  assert.equal(parser.parseMoney('Rp 1.234.500,00'), 1234500);
  assert.equal(parser.parseMoney('IDR 1,234,500.00'), 1234500);
  assert.equal(parser.parseMoney('Prepaid'), null);
  assert.equal(parser.parseMoney('--'), null);
});

test('harga hilang tidak menggagalkan cek dan ditandai di hasil baca', () => {
  const result = parser.parsePage({
    countsText: 'New Orders 1 1 - 1 of 1',
    blocks: [[
      'BS00ABC000003',
      'Shopee: Toko Contoh',
      'Produk Contoh Tanpa Harga',
      'SKU: CONTOH-SKU-09',
      'Hitam',
      '×1',
      'CONTOH12345679',
      'Paid 16 Dec 2026 12:10',
      'Shopee-ID-SPX Standard',
      'Processed',
      'New'
    ]]
  });
  const order = result.orders[0];
  assert.equal(order.items[0].unitPrice, null);
  assert.equal(order.orderValue, null);
  assert.equal(order.priceWarnings.length, 2);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0], /CONTOH12345679/);
  assert.match(result.warnings[0], /Harga satuan/);
  assert.match(result.warnings[1], /Nilai order/);
});

test('SKU angka tanpa nama produk: duplikasi blok dan varian dibersihkan', () => {
  const result = parseFixture('order-sku-angka.html');
  assert.equal(result.orders.length, 3);

  const first = result.orders[0];
  assert.equal(first.orderNoMarketplace, 'SYNTHETIC12345');
  assert.equal(first.items.length, 1);
  assert.deepEqual(first.items[0], {
    sku: '123456789012',
    productName: '',
    variant: 'Merah',
    qty: 2,
    unitPrice: 75000
  });
  assert.equal(first.orderValue, 150000);
  assert.deepEqual(first.priceWarnings, []);
  const serialized = JSON.stringify(result.orders);
  assert.equal(serialized.includes('pembeli.sintetis'), false);
  assert.equal(serialized.includes('Penerima Sintetis'), false);
});

test('multi-item SKU angka dan diskon TikTok tidak tertukar', () => {
  const result = parseFixture('order-sku-angka.html');
  const order = result.orders[1];
  assert.equal(order.orderNoMarketplace, '987654321098765432');
  assert.equal(order.shipping, 'TikTok-ID-J&T Express');
  assert.deepEqual(
    order.items.map((item) => [
      item.sku, item.productName, item.variant, item.qty, item.unitPrice
    ]),
    [
      ['210987654321', '', '', 1, 10000],
      ['310987654322', '', 'Biru', 2, 20000],
      ['410987654323', '', 'Hijau', 1, 30000]
    ]
  );
  assert.equal(order.orderValue, 80000);
});

test('SKU angka 9 digit dan SKU huruf-strip tanpa label', () => {
  const result = parseFixture('order-sku-angka.html');
  const order = result.orders[2];
  assert.deepEqual(
    order.items.map((item) => [item.sku, item.productName, item.variant, item.qty]),
    [['123456789', '', 'Putih', 1], ['SYN-11-24', '', '', 1]]
  );
  assert.equal(order.orderValue, 100000);
});

test('jalur cell: SKU angka di kolom Item details, nomor order tidak tertangkap', () => {
  const headers = parser.KNOWN_COLUMNS.filter((h) => h !== 'Order No. & Buyer & Pick Up Number');
  const cells = [
    '123456789012\nMerah Merah\nUnit Price： IDR 75.000\n×2',
    'IDR 150.000\nPrepaid',
    'SYNTHETIC12345\npembeli.sintetis',
    'Paid 17 Dec 2026 10:15',
    'Penerima Sintetis\nWilayah Sintetis',
    'Shopee-ID-SPX Standard\n[ Pickup ]\n[SPXID000000000B]',
    'Processed',
    'New',
    'ikon-aksi'
  ];
  const mapped = parser.alignCells(headers, cells);
  assert.ok(mapped);
  const lines = parser.safeBlockLines(
    ['BS00SYN000001', 'Shopee: Toko Sintetis'],
    mapped
  );
  const order = parser.parseOrderBlock(lines);
  assert.equal(order.orderNoMarketplace, 'SYNTHETIC12345');
  assert.deepEqual(order.items, [{
    sku: '123456789012',
    productName: '',
    variant: 'Merah',
    qty: 2,
    unitPrice: 75000
  }]);
  assert.equal(order.orderValue, 150000);
});

test('baris kurir sebelum SKU bukan nama produk', () => {
  // Bentuk lapangan 17 Des 2026: akun tanpa nama produk di sel item,
  // nama kurir berdiri sendiri sebelum SKU telanjang, varian Default.
  const order = parser.parseOrderBlock([
    'BS00SYN000009',
    '#BS00SYN000009',
    'J&T Cargo',
    'TikTok: Toko Sintetis',
    '123456789012',
    'Default',
    'Unit Price： IDR 90.000',
    '×1',
    'IDR 90.000',
    'Prepaid',
    '123456789012345678',
    'Paid 17 Dec 2026 16:40',
    'TikTok-ID-J&T Cargo',
    'Awaiting Shipment',
    'New'
  ]);
  assert.equal(order.shipping, 'TikTok-ID-J&T Cargo');
  assert.deepEqual(order.items, [{
    sku: '123456789012',
    productName: '',
    variant: 'Default',
    qty: 1,
    unitPrice: 90000
  }]);
});

test('kanal pengiriman sebelum SKU bukan nama produk', () => {
  const order = parser.parseOrderBlock([
    'BS00SYN000010',
    'Buyer-designated Logistics: SPX Standard',
    'Shopee-ID-SPX Standard',
    'Shopee: Toko Sintetis',
    '210987654321',
    'Default',
    'Unit Price： IDR 50.000',
    '×1',
    'IDR 50.000',
    'SYNTHETIC12345',
    'Paid 17 Dec 2026 16:45',
    'Processed',
    'New'
  ]);
  assert.deepEqual(order.items, [{
    sku: '210987654321',
    productName: '',
    variant: 'Default',
    qty: 1,
    unitPrice: 50000
  }]);
});

test('paginasi terduplikasi dideduplikasi', () => {
  const lines = fixtureLines('order-satu-sku.html');
  const counts = parser.parseCountsFromText(lines.join(' '));
  assert.equal(counts.newOrders, 1);
  assert.deepEqual(counts.pagination, {
    start: 1, end: 1, total: 1, occurrences: 3
  });
});

test('keadaan kosong sesaat ditolak, lalu stabil diterima', async () => {
  const snapshots = [
    { counts: { newOrders: 0, pagination: { start: 0, end: 0, total: 0 } }, blockCount: 0, signature: 'nol' },
    { counts: { newOrders: 1, pagination: { start: 1, end: 1, total: 1 } }, blockCount: 1, signature: 'satu' },
    { counts: { newOrders: 1, pagination: { start: 1, end: 1, total: 1 } }, blockCount: 1, signature: 'satu' }
  ];
  let index = 0;
  const stable = await parser.waitForStable(
    () => snapshots[Math.min(index++, snapshots.length - 1)],
    { timeoutMs: 5000, intervalMs: 1, sleep: () => Promise.resolve() }
  );
  assert.equal(stable.signature, 'satu');
});

test('keadaan 0 yang menetap menggagalkan cek', async () => {
  await assert.rejects(
    parser.waitForStable(
      () => ({ counts: { newOrders: 0, pagination: null }, blockCount: 0, signature: 'nol' }),
      { timeoutMs: 3, intervalMs: 1, sleep: () => Promise.resolve() }
    ),
    /angka 0/
  );
});

test('jumlah hasil baca tidak cocok menggagalkan cek', () => {
  assert.throws(
    () => parser.parsePage({
      countsText: 'New Orders 3 1 - 3 of 3',
      blocks: [['BS00ABC000001']]
    }),
    /tidak cocok/
  );
});

test('order tidak lengkap menggagalkan cek', () => {
  assert.throws(
    () => parser.parseOrderBlock([
      'BS00ABC000009',
      'Shopee: Toko Contoh',
      'CONTOH12345678'
    ]),
    /Order CONTOH12345678 tidak lengkap, kurang: waktu bayar, item\./
  );
});

test('penyelarasan cell defensif dan kolom sensitif dibuang', () => {
  const headers = parser.KNOWN_COLUMNS.filter((h) => h !== 'Order No. & Buyer & Pick Up Number');
  const cells = [
    'Produk Contoh\nSKU: CONTOH-SKU-01\nHitam\nUnit Price：IDR 90.000\n×1',
    'IDR 100.000\nIDR 5.000 (5%)\nPrepaid',
    'CONTOH12345678\npembeli.contoh',
    'Paid 16 Dec 2026 12:10',
    'Penerima Contoh\nWilayah Contoh',
    'Shopee-ID-SPX Standard\n[ Pickup ]\n[SPXID000000000A]',
    'Processed',
    'New',
    'ikon-aksi'
  ];
  const mapped = parser.alignCells(headers, cells);
  assert.ok(mapped);
  assert.equal(mapped['System Status'], 'New');
  assert.equal(mapped['Marketplace Status'], 'Processed');

  const lines = parser.safeBlockLines(
    ['BS00ABC000001', 'Shopee: Toko Contoh'],
    mapped
  );
  const joined = lines.join('\n');
  assert.equal(joined.includes('pembeli.contoh'), false);
  assert.equal(joined.includes('Penerima Contoh'), false);
  assert.equal(joined.includes('ikon-aksi'), false);

  const order = parser.parseOrderBlock(lines);
  assert.equal(order.orderNoMarketplace, 'CONTOH12345678');
  assert.equal(order.items[0].qty, 1);
  assert.equal(order.items[0].unitPrice, 90000);
  // Hanya jumlah pertama cell Order Value yang dibaca. Jumlah
  // sekunder, persentase, dan label Prepaid tidak ikut blok.
  assert.equal(order.orderValue, 100000);
  assert.equal(joined.includes('5.000'), false);
  assert.equal(joined.includes('Prepaid'), false);
});

test('semua status: label waktu dan status halaman semua order', () => {
  const selesai = parser.parseOrderBlock([
    'BS00SYN000100',
    'Shopee: Toko Sintetis',
    '123456789012',
    'Merah',
    'Unit Price： IDR 75.000',
    '×1',
    'IDR 75.000',
    'SYNTHETIC12345',
    'Created 10 Dec 2026 09:00',
    'Paid 10 Dec 2026 09:05',
    'Shipped 11 Dec 2026 08:00',
    'Completed 13 Dec 2026 14:00',
    'Shopee-ID-SPX Standard',
    'Completed',
    'Completed'
  ]);
  assert.equal(selesai.systemStatus, 'Completed');
  assert.equal(selesai.marketplaceStatus, 'Completed');
  assert.equal(selesai.paidAt, '2026-12-10T09:05:00+07:00');
  assert.equal(selesai.times.shipped, '2026-12-11T08:00:00+07:00');
  assert.equal(selesai.times.completed, '2026-12-13T14:00:00+07:00');

  const terkirim = parser.parseOrderBlock([
    'BS00SYN000101',
    'TikTok: Toko Sintetis',
    '210987654321',
    'Default',
    'Unit Price： IDR 50.000',
    '×1',
    'IDR 50.000',
    '123456789012345678',
    'Created 15 Dec 2026 09:00',
    'Paid 15 Dec 2026 09:05',
    'Shipped 16 Dec 2026 08:00',
    'TikTok-ID-J&T Express',
    'In transit',
    'Shipped'
  ]);
  assert.equal(terkirim.systemStatus, 'Shipped');
  assert.equal(terkirim.marketplaceStatus, 'In transit');

  const retur = parser.parseOrderBlock([
    'BS00SYN000102',
    'Shopee: Toko Sintetis',
    '310987654322',
    'Biru',
    'Unit Price： IDR 20.000',
    '×1',
    'IDR 20.000',
    'SYNTHETIC12346',
    'Paid 12 Dec 2026 09:05',
    'Shipping',
    'Return & Refund'
  ]);
  assert.equal(retur.systemStatus, 'Return & Refund');
  assert.equal(retur.marketplaceStatus, 'Shipping');
});

test('batal sesudah bayar terbaca, batal sebelum bayar tanpa Paid', () => {
  const batalSesudah = parser.parseOrderBlock([
    'BS00SYN000103',
    'Shopee: Toko Sintetis',
    'Cancelation Reason: Buyer request',
    '123456789012',
    'Merah',
    'Unit Price： IDR 75.000',
    '×1',
    'IDR 75.000',
    'SYNTHETIC12347',
    'Created 14 Dec 2026 09:00',
    'Paid 14 Dec 2026 09:05',
    'Canceled 15 Dec 2026 09:05',
    'Cancellation',
    'Canceled'
  ]);
  assert.equal(batalSesudah.systemStatus, 'Canceled');
  assert.equal(batalSesudah.marketplaceStatus, 'Cancellation');
  assert.equal(batalSesudah.paidAt, '2026-12-14T09:05:00+07:00');
  assert.equal(batalSesudah.times.canceled, '2026-12-15T09:05:00+07:00');
  assert.equal(batalSesudah.items[0].productName, '');

  const batalSebelum = parser.parseOrderBlock([
    'BS00SYN000104',
    'Shopee: Toko Sintetis',
    'Cancelation Reason: Buyer payment overdue',
    '123456789012',
    'Merah',
    'Unit Price： IDR 75.000',
    '×1',
    'IDR 75.000',
    'SYNTHETIC12348',
    'Created 15 Dec 2026 09:52',
    'Canceled 16 Dec 2026 09:52',
    'Cancelled',
    'Canceled'
  ], { allowMissingPaid: true });
  assert.equal(batalSebelum.paidAt, '');
  assert.equal(batalSebelum.systemStatus, 'Canceled');
  assert.equal(batalSebelum.marketplaceStatus, 'Cancelled');

  const belumBayar = parser.parseOrderBlock([
    'BS00SYN000105',
    'Shopee: Toko Sintetis',
    '123456789012',
    'Merah',
    'Unit Price： IDR 75.000',
    '×1',
    'IDR 75.000',
    'SYNTHETIC12349',
    'Created 17 Dec 2026 09:59',
    'Unpaid',
    'Unpaid'
  ], { allowMissingPaid: true });
  assert.equal(belumBayar.paidAt, '');
  assert.equal(belumBayar.systemStatus, 'Unpaid');
  assert.equal(belumBayar.marketplaceStatus, 'Unpaid');

  // Tanpa allowMissingPaid, order tanpa Paid tetap menggagalkan cek
  // status new seperti sebelumnya.
  assert.throws(
    () => parser.parseOrderBlock([
      'BS00SYN000105',
      'Shopee: Toko Sintetis',
      '123456789012',
      'Merah',
      'Unit Price： IDR 75.000',
      '×1',
      'SYNTHETIC12349',
      'Created 17 Dec 2026 09:59',
      'Unpaid',
      'Unpaid'
    ]),
    /kurang: waktu bayar/
  );
});

test('jalur cell status selesai: penyelarasan menerima status selain New', () => {
  const headers = parser.KNOWN_COLUMNS.filter((h) => h !== 'Order No. & Buyer & Pick Up Number');
  const cells = [
    '123456789012\nMerah\nUnit Price： IDR 75.000\n×1',
    'IDR 75.000\nPrepaid',
    'SYNTHETIC12345\npembeli.sintetis',
    'Created 10 Dec 2026 09:00\nPaid 10 Dec 2026 09:05\nCompleted 13 Dec 2026 14:00',
    'Penerima Sintetis\nWilayah Sintetis',
    'Shopee-ID-SPX Standard\n[SPXID000000000B]',
    'Completed',
    'Completed',
    'ikon-aksi'
  ];
  const mapped = parser.alignCells(headers, cells);
  assert.ok(mapped);
  const lines = parser.safeBlockLines(
    ['BS00SYN000100', 'Shopee: Toko Sintetis'],
    mapped
  );
  const order = parser.parseOrderBlock(lines);
  assert.equal(order.systemStatus, 'Completed');
  assert.equal(order.marketplaceStatus, 'Completed');
  assert.equal(order.paidAt, '2026-12-10T09:05:00+07:00');
});

test('variasi item: qty berlabel, pcs, angka telanjang, SKU sesudah harga', () => {
  const base = [
    'BS00ABC000101',
    'Shopee: Toko Contoh',
    'CONTOH12345678',
    'Paid 17 Dec 2026 10:00',
    'Shopee-ID-SPX Standard',
    'Awaiting Shipment',
    'New'
  ];
  const qtyLabel = parser.parseOrderBlock(base.concat([
    'Item details:', 'Produk Contoh', 'SKU: CONTOH-SKU-01', 'Hitam',
    'Unit Price: IDR 90.000', 'Qty: 3', 'Akhir Item details'
  ]));
  assert.equal(qtyLabel.items[0].qty, 3);
  assert.equal(qtyLabel.items[0].unitPrice, 90000);

  const pcs = parser.parseOrderBlock(base.concat([
    'Item details:', 'Produk Contoh', 'CONTOH-SKU-02', 'Hitam',
    'Unit Price：IDR 90.000', '2 pcs', 'Akhir Item details'
  ]));
  assert.equal(pcs.items[0].sku, 'CONTOH-SKU-02');
  assert.equal(pcs.items[0].qty, 2);

  const bareQty = parser.parseOrderBlock(base.concat([
    'Item details:', 'Produk Contoh', 'CONTOH-SKU-03', 'Hitam',
    'Unit Price: IDR 90.000', '4', 'Akhir Item details'
  ]));
  assert.equal(bareQty.items[0].qty, 4);

  const skuAfterPrice = parser.parseOrderBlock(base.concat([
    'Item details:', 'Produk Contoh', 'Unit Price: IDR 90.000',
    'CONTOH-SKU-04', '×1', 'Akhir Item details'
  ]));
  assert.equal(skuAfterPrice.items[0].sku, 'CONTOH-SKU-04');
  assert.equal(skuAfterPrice.items[0].qty, 1);
});

test('parsePage: order tidak lengkap dilewati, order lain tetap hasil', () => {
  const good = [
    'BS00ABC000102', 'Shopee: Toko Contoh', 'CONTOH12345678',
    'Produk Contoh', 'SKU: CONTOH-SKU-01', 'Hitam',
    'Unit Price: IDR 90.000', '×1',
    'Paid 17 Dec 2026 10:00', 'Shopee-ID-SPX Standard',
    'Awaiting Shipment', 'New'
  ];
  const bad = [
    'BS00ABC000103', 'Shopee: Toko Contoh', '260101ABC12345',
    'Paid 17 Dec 2026 11:00', 'Shopee-ID-SPX Hemat',
    'Awaiting Shipment', 'New'
  ];
  const result = parser.parsePage({
    counts: { newOrders: 2, pagination: { start: 1, end: 2, total: 2 } },
    blocks: [good, bad]
  });
  assert.equal(result.orders.length, 1);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].orderNoMarketplace, '260101ABC12345');
  assert.match(result.skipped[0].reason, /kurang: item/);
});

test('SKU berspasi ABC 2KV terbaca dari konteks item', () => {
  // Bentuk lapangan order 260101ABC12345: SKU berspasi tanpa strip,
  // varian --, harga besar. Sebelumnya order ini kurang item.
  const order = parser.parseOrderBlock([
    'BS00SYN000200',
    'SPX Hemat',
    'Shopee: Toko Sintetis',
    'Item details:',
    'ABC 2KV',
    '--',
    'Unit Price： IDR 8.910.000',
    '×1',
    'Akhir Item details',
    '260101ABC12345',
    'Paid 17 Dec 2026 11:00',
    'Shopee-ID-SPX Hemat',
    'Awaiting Shipment',
    'New'
  ]);
  assert.equal(order.orderNoMarketplace, '260101ABC12345');
  assert.deepEqual(order.items, [{
    sku: 'ABC 2KV',
    productName: '',
    variant: '',
    qty: 1,
    unitPrice: 8910000
  }]);

  // Berlabel juga boleh berspasi.
  const labeled = parser.parseOrderBlock([
    'BS00SYN000201',
    'Shopee: Toko Sintetis',
    'Item details:',
    'SKU: ABC 2KV',
    '--',
    'Unit Price: IDR 8.910.000',
    '×1',
    'Akhir Item details',
    '260101ABC12345',
    'Paid 17 Dec 2026 11:00',
    'Shopee-ID-SPX Hemat',
    'Awaiting Shipment',
    'New'
  ]);
  assert.equal(labeled.items[0].sku, 'ABC 2KV');
});

test('nama kurir dan marketplace tidak menjadi nama produk', () => {
  const names = [
    'SPX Instant Prioritas', 'SPX Instant', 'SPX Hemat', 'Gojek',
    'Grab', 'GrabExpress Instant', 'Gosend Instant', 'JNE Reguler',
    'J&T Express', 'J&T Cargo', 'J&T-MP', 'Anteraja', 'Tokopedia',
    'Shopee', 'TikTok'
  ];
  names.forEach((name, i) => {
    const order = parser.parseOrderBlock([
      'BS00SYN0003' + String(i).padStart(2, '0'),
      name,
      'Shopee: Toko Sintetis',
      '123456789012',
      'Default',
      'Unit Price： IDR 50.000',
      '×1',
      'SYNTHETIC12345',
      'Paid 17 Dec 2026 10:00',
      'Shopee-ID-SPX Hemat',
      'Awaiting Shipment',
      'New'
    ]);
    assert.equal(order.items[0].productName, '', name);
    assert.equal(order.items[0].sku, '123456789012', name);
  });

  // Nama produk asli yang panjang tetap terbaca.
  const asli = parser.parseOrderBlock([
    'BS00SYN000400',
    'Shopee: Toko Sintetis',
    'BrandA Powerbank 10000mAh Fast Charging USB-C Warna Merah Muda',
    'PB-1020-PK',
    'Merah Muda',
    'Unit Price： IDR 434.000',
    '×1',
    'SYNTHETIC12345',
    'Paid 17 Dec 2026 10:00',
    'Shopee-ID-SPX Hemat',
    'Awaiting Shipment',
    'New'
  ]);
  assert.equal(
    asli.items[0].productName,
    'BrandA Powerbank 10000mAh Fast Charging USB-C Warna Merah Muda'
  );
  assert.equal(asli.items[0].variant, 'Merah Muda');
});

test('antarmuka Indonesia: hitungan, paginasi dari, header dan label dwibahasa', () => {
  const lines = fixtureLines('order-bahasa-indonesia.html');
  const counts = parser.parseCountsFromText(lines.join(' '));
  assert.equal(counts.newOrders, 1);
  assert.equal(counts.toPack, 0);
  assert.deepEqual(counts.pagination, {
    start: 1, end: 2, total: 2, occurrences: 2
  });

  // Jalur cell: header Indonesia dipetakan ke nama kanonis, kolom
  // penerima dan aksi dibuang sebelum parser.
  const headers = [
    'Pilih Semua', 'Rincian Produk', 'Total Pesanan',
    'Nomor Pesanan & Pembeli & Nomor Pesanan Pickup', 'Waktu',
    'Informasi Penerima', 'Informasi Logistik', 'Status Marketplace',
    'Status Sistem', 'Aksi'
  ];
  const cellsBelumBayar = [
    'Produk Contoh Proyektor Pintar Layar Besar\n×1\nCONTOH-SKU-01\n' +
      'Putih\nHarga Satuan: IDR 8.099.000',
    'IDR7.274.610\nPrepaid',
    'CONTOH12345680\npembeli.contoh',
    'Created\n17 Des 2026 20:23',
    'Penerima Contoh\nWilayah Contoh, INDONESIA',
    '--',
    'Menunggu Dibayar',
    'Belum Dibayar',
    'ikon-aksi'
  ];
  const mapped = parser.alignCells(headers, cellsBelumBayar);
  assert.ok(mapped, 'penyelarasan header Indonesia harus berhasil');
  assert.ok('Item details' in mapped);
  // Kolom penerima dikenali dari header Indonesianya, lalu dibuang
  // safeBlockLines sebelum parser, dibuktikan di bawah.
  assert.ok('Recipient Information' in mapped);
  const block = parser.safeBlockLines([
    'BS00IDN000001',
    'Jasa Kirim yang Dipilih Pembeli: --',
    'Shopee: Toko Contoh'
  ], mapped);
  assert.equal(block.join(' ').includes('Penerima Contoh'), false);
  assert.equal(block.join(' ').includes('pembeli.contoh'), false);
  const belumBayar = parser.parseOrderBlock(block, { allowMissingPaid: true });
  assert.equal(belumBayar.paidAt, '');
  assert.equal(belumBayar.marketplaceStatus, 'Menunggu Dibayar');
  assert.equal(belumBayar.systemStatus, 'Belum Dibayar');
  assert.equal(belumBayar.shipping, '');
  assert.deepEqual(belumBayar.items[0], {
    sku: 'CONTOH-SKU-01',
    productName: 'Produk Contoh Proyektor Pintar Layar Besar',
    variant: 'Putih',
    qty: 1,
    unitPrice: 8099000
  });
  const serialized = JSON.stringify(belumBayar);
  assert.equal(serialized.includes('pembeli.contoh'), false);
  assert.equal(serialized.includes('Penerima Contoh'), false);
  assert.equal(serialized.includes('Wilayah Contoh'), false);
});

test('antarmuka Indonesia: order terbayar label Dibayar terbaca, belum bayar tersaring', () => {
  const lines = fixtureLines('order-bahasa-indonesia.html');
  const blocks = parser.segmentLinesByBsMarker(lines);
  assert.equal(blocks.length, 2);
  const parsed = blocks.map((block) =>
    parser.parseOrderBlockSafe(block, { allowMissingPaid: true }));
  assert.equal(parsed[0].skipped, null);
  assert.equal(parsed[1].skipped, null);

  // Order tanpa waktu bayar tetap ada di hasil parse supaya bisa
  // disaring keluar berdasarkan ketiadaan tanggal bayar.
  assert.equal(parsed[0].order.paidAt, '');
  assert.equal(parsed[0].order.systemStatus, 'Belum Dibayar');

  const terbayar = parsed[1].order;
  assert.equal(terbayar.orderNoMarketplace, 'CONTOH12345681');
  assert.equal(terbayar.paidAt, '2026-12-17T18:12:00+07:00');
  assert.equal(terbayar.times.created, '2026-12-17T18:00:00+07:00');
  assert.equal(terbayar.times.shipped, '2026-12-17T19:00:00+07:00');
  assert.equal(terbayar.marketplaceStatus, 'Sedang Dikirim');
  assert.equal(terbayar.systemStatus, 'Pesanan Dikirim');
  assert.equal(terbayar.shipping, 'Shopee-ID-SPX Hemat');
  assert.deepEqual(terbayar.items[0], {
    sku: 'CONTOH-SKU-02',
    productName: 'Produk Contoh Charger Cepat Dua Port',
    variant: 'Hitam',
    qty: 2,
    unitPrice: 150000
  });
});

test('SKU angka pendek dan huruf semua terbaca, batal sebelum bayar diam', () => {
  // Bentuk sel item temuan lapangan 18 Des 2026, semua sintetis.
  // Sebelumnya ketiga order ini dilewati karena tidak lengkap.
  const lines = fixtureLines('order-sku-pendek-huruf.html');
  const blocks = parser.segmentLinesByBsMarker(lines);
  assert.equal(blocks.length, 3);
  const parsed = blocks.map((block) =>
    parser.parseOrderBlockSafe(block, { allowMissingPaid: true }));

  // Tidak ada yang masuk daftar tidak lengkap.
  assert.deepEqual(parsed.map((entry) => entry.skipped), [null, null, null]);

  assert.deepEqual(parsed[0].order.items, [{
    sku: '1234',
    productName: 'Produk Contoh Pelindung Layar Tablet',
    variant: 'Tablet Air11/Tablet10.9"',
    qty: 1,
    unitPrice: 100000
  }]);
  assert.equal(parsed[0].order.systemStatus, 'New');

  assert.deepEqual(parsed[1].order.items, [{
    sku: 'ABCDEFGHJK',
    productName: 'Produk Contoh Powerbank Cepat',
    variant: 'Black',
    qty: 1,
    unitPrice: 200000
  }]);
  assert.equal(parsed[1].order.systemStatus, 'Shipped');

  // Batal sebelum bayar: tanpa Paid, disaring keluar berdasarkan
  // ketiadaan tanggal bayar, bukan dilaporkan tidak lengkap walau
  // SKU gabungannya tidak terbaca sebagai item.
  assert.equal(parsed[2].order.paidAt, '');
  assert.equal(parsed[2].order.systemStatus, 'Canceled');
  assert.deepEqual(parsed[2].order.priceWarnings, []);
});

test('SKU bentuk lemah hanya diterima dengan konteks qty dan Unit Price', () => {
  const base = [
    'BS00SYN000910', 'Shopee: Toko Sintetis', 'Item details:',
    'Produk Contoh Pelindung Layar Tablet', '×1'
  ];
  const tail = [
    'Akhir Item details', 'SYNTHETIC12363',
    'Paid 18 Dec 2026 10:00', 'Shopee-ID-SPX Hemat',
    'Awaiting Shipment', 'New'
  ];

  // Tanpa varian, SKU huruf semua persis sebelum Unit Price.
  const tanpaVarian = parser.parseOrderBlock(base.concat([
    'ABCDEFGHJK', 'Unit Price: IDR 100,000'
  ], tail));
  assert.equal(tanpaVarian.items[0].sku, 'ABCDEFGHJK');
  assert.equal(tanpaVarian.items[0].variant, '');

  // Varian kapital semua di bawah SKU tidak mengalahkan SKU.
  const varianKapital = parser.parseOrderBlock(base.concat([
    'ABCDEFGHJK', 'NAVY', 'Unit Price: IDR 100,000'
  ], tail));
  assert.equal(varianKapital.items[0].sku, 'ABCDEFGHJK');
  assert.equal(varianKapital.items[0].variant, 'NAVY');

  // Tanpa qty item terbaca, token lemah tidak ditangkap dan order
  // terbayar tetap dilaporkan tidak lengkap.
  const tanpaQty = parser.parseOrderBlockSafe([
    'BS00SYN000911', 'Shopee: Toko Sintetis', 'Item details:',
    'Produk Contoh Pelindung Layar Tablet',
    '1234', 'Tablet Air11/Tablet10.9"', 'Unit Price: IDR 100,000'
  ].concat(tail), { allowMissingPaid: true });
  assert.equal(tanpaQty.order, null);
  assert.match(tanpaQty.skipped.reason, /kurang: item/);

  // Kata varian lazim kapital semua bukan SKU.
  const kataVarian = parser.parseOrderBlockSafe(base.concat([
    'DEFAULT', 'Unit Price: IDR 100,000'
  ], tail), { allowMissingPaid: true });
  assert.equal(kataVarian.order, null);
  assert.match(kataVarian.skipped.reason, /kurang: item/);
});

test('SKU huruf berstrip tanpa angka terbaca, harga dari Unit Price bukan diskon', () => {
  // Bentuk sel item temuan lapangan 21 Des 2026, semua sintetis.
  // Sebelumnya order terbayar ini dilewati karena tidak lengkap.
  const lines = fixtureLines('order-sku-huruf-strip.html');
  const blocks = parser.segmentLinesByBsMarker(lines);
  assert.equal(blocks.length, 1);
  const parsed = parser.parseOrderBlockSafe(blocks[0], { allowMissingPaid: true });
  assert.equal(parsed.skipped, null);
  assert.equal(parsed.order.systemStatus, 'Completed');
  assert.deepEqual(parsed.order.items, [{
    sku: 'ABC-DE-FGH',
    productName: 'Produk Contoh Pelindung Tablet Ukuran Besar',
    variant: 'Ukuran Tablet 11/10.9',
    qty: 1,
    unitPrice: 150000
  }]);
});

test('SKU huruf berstrip hanya diterima dengan konteks qty dan posisi persis', () => {
  const base = [
    'BS00SYN000921', 'TikTok: Toko Sintetis', 'Item details:',
    'Produk Contoh Pelindung Tablet', '×1'
  ];
  const tail = [
    'Akhir Item details', 'SYNTHETIC12371',
    'Paid 21 Dec 2026 10:00', 'TikTok-ID-J&T Express',
    'Completed', 'Completed'
  ];

  // Tanpa varian, SKU berstrip persis sebelum Unit Price.
  const tanpaVarian = parser.parseOrderBlock(base.concat([
    'ABC-DE-FGH', 'Unit Price: IDR 150,000',
    'Total Platform Discount: IDR 20,000',
    'Total Store Discount: IDR 40,000'
  ], tail));
  assert.equal(tanpaVarian.items[0].sku, 'ABC-DE-FGH');
  assert.equal(tanpaVarian.items[0].variant, '');
  assert.equal(tanpaVarian.items[0].unitPrice, 150000);

  // Tanpa qty item terbaca, token berstrip tidak ditangkap dan
  // order terbayar tetap dilaporkan tidak lengkap.
  const tanpaQty = parser.parseOrderBlockSafe([
    'BS00SYN000922', 'TikTok: Toko Sintetis', 'Item details:',
    'Produk Contoh Pelindung Tablet',
    'ABC-DE-FGH', 'Ukuran Tablet 11/10.9', 'Unit Price: IDR 150,000'
  ].concat(tail), { allowMissingPaid: true });
  assert.equal(tanpaQty.order, null);
  assert.match(tanpaQty.skipped.reason, /kurang: item/);

  // Varian berstrip huruf semua bukan SKU, walau qty terbaca dan
  // posisinya persis sebelum Unit Price.
  const varianBerStrip = parser.parseOrderBlockSafe(base.concat([
    'BLACK-WHITE', 'Unit Price: IDR 150,000'
  ], tail), { allowMissingPaid: true });
  assert.equal(varianBerStrip.order, null);
  assert.match(varianBerStrip.skipped.reason, /kurang: item/);

  // Token berstrip tiga baris sebelum Unit Price berada di posisi
  // yang salah, tidak ditangkap walau qty terbaca.
  const posisiSalah = parser.parseOrderBlockSafe(base.concat([
    'ABC-DE-FGH', 'Ukuran Tablet 11/10.9', 'Catatan Kemasan',
    'Unit Price: IDR 150,000'
  ], tail), { allowMissingPaid: true });
  assert.equal(posisiSalah.order, null);
  assert.match(posisiSalah.skipped.reason, /kurang: item/);

  // Nama kurir, layanan kirim, marketplace, dan status berstrip
  // tidak tertangkap sebagai SKU.
  for (const token of ['SPX-HEMAT', 'JNE-REGULER', 'SHIPPING-COMPLETED', 'TIKTOK-SHOP']) {
    const hasil = parser.parseOrderBlockSafe(base.concat([
      token, 'Unit Price: IDR 150,000'
    ], tail), { allowMissingPaid: true });
    assert.equal(hasil.order, null, token);
    assert.match(hasil.skipped.reason, /kurang: item/, token);
  }
});

test('SKU huruf berstrip item sebelumnya bukan nama produk atau varian item berikutnya', () => {
  const order = parser.parseOrderBlock([
    'BS00SYN000923', 'TikTok: Toko Sintetis', 'Item details:',
    'Produk Contoh Pertama', '×1', 'ABC-DE-FGH', 'Hitam',
    'Unit Price: IDR 150,000',
    'Produk Contoh Kedua', '×2', 'JKL-MN-OPQ', 'Putih',
    'Unit Price: IDR 200,000',
    'Akhir Item details', 'SYNTHETIC12372',
    'Paid 21 Dec 2026 10:00', 'TikTok-ID-J&T Express',
    'Completed', 'Completed'
  ]);
  assert.deepEqual(order.items, [
    {
      sku: 'ABC-DE-FGH',
      productName: 'Produk Contoh Pertama',
      variant: 'Hitam',
      qty: 1,
      unitPrice: 150000
    },
    {
      sku: 'JKL-MN-OPQ',
      productName: 'Produk Contoh Kedua',
      variant: 'Putih',
      qty: 2,
      unitPrice: 200000
    }
  ]);
});

test('SKU berstrip berspasi dan bundling terbaca satu baris apa adanya', () => {
  // Bentuk sel item temuan lapangan 21 Des 2026, semua sintetis.
  // Sebelumnya kedua order terbayar ini dilewati karena tidak
  // lengkap, kurang item.
  const lines = fixtureLines('order-sku-strip-spasi-bundling.html');
  const blocks = parser.segmentLinesByBsMarker(lines);
  assert.equal(blocks.length, 2);
  const parsed = blocks.map((block) =>
    parser.parseOrderBlockSafe(block, { allowMissingPaid: true }));
  assert.deepEqual(parsed.map((entry) => entry.skipped), [null, null]);

  assert.deepEqual(parsed[0].order.items, [{
    sku: 'ABCD-8802-BLACK MELANGE',
    productName: 'Produk Contoh Pelindung Laptop Ukuran Besar',
    variant: '',
    qty: 1,
    unitPrice: 300000
  }]);
  assert.equal(parsed[0].order.systemStatus, 'New');

  // Bundling dicatat satu baris SKU gabungan, tidak dipecah baris
  // komponen, supaya harga satuan dan Nilai Order tidak dobel.
  assert.deepEqual(parsed[1].order.items, [{
    sku: 'AB77825 + 100119872',
    productName: 'Produk Contoh Pelindung Layar Ponsel',
    variant: 'Ukuran Besar',
    qty: 1,
    unitPrice: 250000
  }]);
  assert.equal(parsed[1].order.systemStatus, 'New');
});

test('SKU bundling plus tanpa spasi menghasilkan bentuk kanonis yang sama', () => {
  const order = parser.parseOrderBlock([
    'BS00SYN000932', 'Shopee: Toko Sintetis', 'Item details:',
    'Produk Contoh Pelindung Layar Ponsel', '×1',
    'AB77825+100119872', 'Ukuran Besar',
    'Unit Price: IDR 250,000',
    'Akhir Item details', 'SYNTHETIC12375',
    'Paid 20 Dec 2026 18:16', 'Shopee-ID-Anteraja Economy',
    'Processed', 'New'
  ]);
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].sku, 'AB77825 + 100119872');
});

test('SKU berstrip berspasi dan bundling hanya diterima dengan qty dan posisi persis', () => {
  const base = [
    'BS00SYN000933', 'Shopee: Toko Sintetis', 'Item details:',
    'Produk Contoh Pelindung Laptop', '×1'
  ];
  const tail = [
    'Akhir Item details', 'SYNTHETIC12376',
    'Paid 20 Dec 2026 08:46', 'Shopee-ID-SPX Hemat',
    'Processed', 'New'
  ];

  // Tanpa qty item terbaca, kedua bentuk tidak ditangkap dan order
  // terbayar tetap dilaporkan tidak lengkap.
  for (const token of ['ABCD-8802-BLACK MELANGE', 'AB77825 + 100119872']) {
    const tanpaQty = parser.parseOrderBlockSafe([
      'BS00SYN000934', 'Shopee: Toko Sintetis', 'Item details:',
      'Produk Contoh Pelindung Laptop',
      token, 'Ukuran Besar', 'Unit Price: IDR 300,000'
    ].concat(tail), { allowMissingPaid: true });
    assert.equal(tanpaQty.order, null, token);
    assert.match(tanpaQty.skipped.reason, /kurang: item/, token);
  }

  // Token tiga baris sebelum Unit Price berada di posisi yang
  // salah, tidak ditangkap walau qty terbaca.
  for (const token of ['ABCD-8802-BLACK MELANGE', 'AB77825 + 100119872']) {
    const posisiSalah = parser.parseOrderBlockSafe(base.concat([
      token, 'Ukuran Besar', 'Catatan Kemasan',
      'Unit Price: IDR 300,000'
    ], tail), { allowMissingPaid: true });
    assert.equal(posisiSalah.order, null, token);
    assert.match(posisiSalah.skipped.reason, /kurang: item/, token);
  }

  // Komponen bundling yang bukan SKU sah menolak seluruh gabungan.
  for (const token of ['AB77825 + BLACK', 'AB77825 + 12', 'BLACK + WHITE']) {
    const hasil = parser.parseOrderBlockSafe(base.concat([
      token, 'Ukuran Besar', 'Unit Price: IDR 300,000'
    ], tail), { allowMissingPaid: true });
    assert.equal(hasil.order, null, token);
    assert.match(hasil.skipped.reason, /kurang: item/, token);
  }

  // Nama kurir berstrip berspasi tidak tertangkap sebagai SKU.
  for (const token of ['SPX-HEMAT REGULAR', 'JNE-REGULER CEPAT']) {
    const hasil = parser.parseOrderBlockSafe(base.concat([
      token, 'Ukuran Besar', 'Unit Price: IDR 300,000'
    ], tail), { allowMissingPaid: true });
    assert.equal(hasil.order, null, token);
    assert.match(hasil.skipped.reason, /kurang: item/, token);
  }
});

test('SKU bundling berdampingan item biasa, nama produk tidak tertukar', () => {
  const order = parser.parseOrderBlock([
    'BS00SYN000935', 'Shopee: Toko Sintetis', 'Item details:',
    'Produk Contoh Pertama', '×1', 'AB77825 + 100119872', 'Ukuran Besar',
    'Unit Price: IDR 250,000',
    'Produk Contoh Kedua', '×2', 'ABCD-8802-BLACK MELANGE', '--',
    'Unit Price: IDR 300,000',
    'Produk Contoh Ketiga', '×3', 'CONTOH-SKU-03', 'Hitam',
    'Unit Price: IDR 100,000',
    'Akhir Item details', 'SYNTHETIC12377',
    'Paid 20 Dec 2026 08:46', 'Shopee-ID-SPX Hemat',
    'Processed', 'New'
  ]);
  assert.deepEqual(order.items, [
    {
      sku: 'AB77825 + 100119872',
      productName: 'Produk Contoh Pertama',
      variant: 'Ukuran Besar',
      qty: 1,
      unitPrice: 250000
    },
    {
      sku: 'ABCD-8802-BLACK MELANGE',
      productName: 'Produk Contoh Kedua',
      variant: '',
      qty: 2,
      unitPrice: 300000
    },
    {
      sku: 'CONTOH-SKU-03',
      productName: 'Produk Contoh Ketiga',
      variant: 'Hitam',
      qty: 3,
      unitPrice: 100000
    }
  ]);
});

test('qty menyatu, varian duplikat, nama terpotong: SKU huruf berstrip terbaca', () => {
  // Bentuk sel item temuan lapangan 21 Des 2026 sesudah 0.2.9
  // terpasang dan browser direstart, semua sintetis.
  const lines = fixtureLines('order-qty-menyatu-varian-duplikat.html');
  const blocks = parser.segmentLinesByBsMarker(lines);
  assert.equal(blocks.length, 3);
  const parsed = blocks.map((block) =>
    parser.parseOrderBlockSafe(block, { allowMissingPaid: true }));
  assert.deepEqual(parsed.map((entry) => entry.skipped), [null, null, null]);
  assert.deepEqual(parsed[0].order.items, [{
    sku: 'ABC-DE-FGH',
    productName: 'Produk Contoh Pelindung Tablet Ukuran Besar',
    variant: 'Ukuran Tablet 11/10.9',
    qty: 1,
    unitPrice: 150000
  }]);
  assert.deepEqual(parsed[1].order.items, [{
    sku: 'JKL-MN-OPQ',
    productName: 'Produk Contoh Pelindung Tablet',
    variant: 'Ukuran Tablet 11/10.9',
    qty: 1,
    unitPrice: 150000
  }]);
  // Nama hanya versi terpotong: nama produk kosong, tetapi qty
  // sebelum SKU tetap terbaca dan item tidak gagal kurang qty.
  assert.deepEqual(parsed[2].order.items, [{
    sku: 'RST-UV-WXY',
    productName: '',
    variant: 'Hitam',
    qty: 2,
    unitPrice: 150000
  }]);
  assert.equal(parser.PARSER_VERSION, '0.2.12');
});

test('qty menyatu di baris SKU dan varian dikenali, teks dibersihkan', () => {
  const base = [
    'BS00SYN000943', 'TikTok: Toko Sintetis', 'Item details:',
    'Produk Contoh Pelindung Tablet'
  ];
  const tail = [
    'Akhir Item details', 'SYNTHETIC12383',
    'Paid 21 Dec 2026 10:00', 'TikTok-ID-J&T Express',
    'Completed', 'Completed'
  ];
  const skuQty = parser.parseOrderBlock(base.concat([
    'ABC-DE-FGH ×2', 'Hitam', 'Unit Price: IDR 150,000'
  ], tail));
  assert.deepEqual(skuQty.items, [{
    sku: 'ABC-DE-FGH',
    productName: 'Produk Contoh Pelindung Tablet',
    variant: 'Hitam',
    qty: 2,
    unitPrice: 150000
  }]);

  const varianQty = parser.parseOrderBlock(base.concat([
    'ABC-DE-FGH', 'Hitam ×3', 'Unit Price: IDR 150,000'
  ], tail));
  assert.equal(varianQty.items[0].variant, 'Hitam');
  assert.equal(varianQty.items[0].qty, 3);

  // Angka lain di akhir baris bukan qty menyatu.
  assert.equal(parser.splitTrailingQty('Produk Contoh Ukuran 11'), null);
  assert.equal(parser.splitTrailingQty('Unit Price: IDR 150,000'), null);
  assert.deepEqual(parser.splitTrailingQty('Produk Contoh ×12'),
    { text: 'Produk Contoh', qty: 12 });
});

test('SKU lemah jarak tiga hanya diterima bila varian terduplikasi', () => {
  const base = [
    'BS00SYN000944', 'TikTok: Toko Sintetis', 'Item details:',
    'Produk Contoh Pelindung Tablet', '×1'
  ];
  const tail = [
    'Akhir Item details', 'SYNTHETIC12384',
    'Paid 21 Dec 2026 10:00', 'TikTok-ID-J&T Express',
    'Completed', 'Completed'
  ];
  // Dua baris antara yang berbeda tetap posisi salah.
  const beda = parser.parseOrderBlockSafe(base.concat([
    'ABC-DE-FGH', 'Ukuran Tablet 11/10.9', 'Catatan Kemasan',
    'Unit Price: IDR 150,000'
  ], tail), { allowMissingPaid: true });
  assert.equal(beda.order, null);
  assert.match(beda.skipped.reason, /kurang: item/);

  // Varian berstrip terduplikasi tetap bukan SKU.
  const varianBerStrip = parser.parseOrderBlockSafe(base.concat([
    'BLACK-WHITE', 'Hitam', 'Hitam', 'Unit Price: IDR 150,000'
  ], tail), { allowMissingPaid: true });
  assert.equal(varianBerStrip.order, null);
  assert.match(varianBerStrip.skipped.reason, /kurang: item/);

  // Nama terpotong dengan qty menyatu di baris yang sama.
  const terpotong = parser.parseOrderBlock([
    'BS00SYN000945', 'TikTok: Toko Sintetis', 'Item details:',
    'Produk Contoh Pelindung Tablet Ukuran... ×1',
    'ABC-DE-FGH', 'Hitam', 'Unit Price: IDR 150,000'
  ].concat(tail));
  assert.equal(terpotong.items[0].qty, 1);
  assert.equal(terpotong.items[0].productName, '');
});


test('qty paling akhir sesudah diskon: urutan sel asli terbaca, multi-item tidak tertukar', () => {
  // Urutan teks hasil analisa langsung tab All Orders 21 Des 2026.
  // Qty berada sesudah dua baris diskon yang label, titik dua, dan
  // jumlahnya terpisah baris, jadi jaraknya dari Unit Price
  // melewati batas pencarian lama.
  const lines = fixtureLines('order-qty-akhir-sel.html');
  const blocks = parser.segmentLinesByBsMarker(lines);
  assert.equal(blocks.length, 1);
  const parsed = parser.parseOrderBlockSafe(blocks[0], { allowMissingPaid: true });
  assert.equal(parsed.skipped, null);
  assert.deepEqual(parsed.order.items, [
    {
      sku: 'ABC-DE-FGH',
      productName: 'Produk Contoh Pelindung Ponsel Ukuran Besar - ABC-DE-FGH',
      variant: 'Ukuran Ponsel 13/14/15',
      qty: 2,
      unitPrice: 150000
    },
    {
      sku: 'JKL-MN-OPQ',
      productName: 'Produk Contoh Pelindung Tablet Ukuran Besar - JKL-MN-OPQ',
      variant: 'Ukuran Tablet 11/10.9',
      qty: 3,
      unitPrice: 200000
    }
  ]);
  assert.equal(parsed.order.orderValue, 690000);
});

test('qty akhir item sebelumnya tidak dipinjam SKU lemah item berikutnya', () => {
  const tail = [
    'Akhir Item details', 'SYNTHETIC12411',
    'Paid 21 Dec 2026 10:00', 'TikTok-ID-J&T Express',
    'Completed', 'Completed'
  ];
  // Item kedua tidak punya qty. Qty akhir item pertama tidak boleh
  // meloloskannya, jadi hanya item pertama yang terbaca.
  const order = parser.parseOrderBlock([
    'BS00SYN001011', 'TikTok: Toko Sintetis', 'Item details:',
    'Produk Contoh Pertama', 'ABC-DE-FGH', 'Hitam',
    'Unit Price：IDR150,000', 'Total Store Discount: IDR 40,000', '×2',
    'Produk Contoh Kedua', 'JKL-MN-OPQ', 'Putih',
    'Unit Price：IDR200,000'
  ].concat(tail));
  assert.deepEqual(order.items.map((item) => [item.sku, item.qty]),
    [['ABC-DE-FGH', 2]]);

  // Tanpa nama produk, qty akhir item pertama dan qty sebelum SKU
  // item kedua berurutan. Keduanya harus tetap milik itemnya.
  const tanpaNama = parser.parseOrderBlock([
    'BS00SYN001012', 'TikTok: Toko Sintetis', 'Item details:',
    'ABC-DE-FGH', 'Hitam', 'Unit Price：IDR150,000',
    'Total Store Discount: IDR 40,000', '×2', '×3',
    'JKL-MN-OPQ', 'Putih', 'Unit Price：IDR200,000'
  ].concat(tail));
  assert.deepEqual(tanpaNama.items.map((item) => [item.sku, item.qty]),
    [['ABC-DE-FGH', 2], ['JKL-MN-OPQ', 3]]);
});

test('SKU bertanda pagar: blok item terduplikasi digabung jadi satu item', () => {
  // Urutan teks hasil analisa langsung tab All Orders 23 Des 2026:
  // nama produk, SKU huruf pagar angka, varian, Unit Price
  // fullwidth tanpa spasi, qty paling akhir, tanpa diskon, dan
  // blok item yang sama muncul dua kali persis di teks sel.
  const lines = fixtureLines('order-sku-pagar.html');
  const blocks = parser.segmentLinesByBsMarker(lines);
  assert.equal(blocks.length, 1);
  const parsed = parser.parseOrderBlockSafe(blocks[0], { allowMissingPaid: true });
  assert.equal(parsed.skipped, null);
  assert.deepEqual(parsed.order.items, [{
    sku: 'CONTOH#12345',
    productName: 'Produk Contoh Pengisi Daya Nirkabel Magnetik 10000 mAh - Hitam',
    variant: 'Emas',
    qty: 1,
    unitPrice: 450000
  }]);
  assert.equal(parsed.order.orderValue, 450000);
  assert.equal(parser.PARSER_VERSION, '0.2.12');
});

test('SKU bertanda pagar: pagar posisi dan qty tetap berlaku', () => {
  const base = [
    'BS00SYN001021', 'Shopee: Toko Sintetis', 'Item details:',
    'Produk Contoh Pengisi Daya'
  ];
  const tail = [
    'Akhir Item details', 'SYNTHETIC12421',
    'Paid 23 Dec 2026 10:00', 'Shopee-ID-J&T Express',
    'Completed', 'Completed'
  ];
  // Satu baris sebelum Unit Price, tanpa varian.
  const tanpaVarian = parser.parseOrderBlock(base.concat([
    'CONTOH#12345', 'Unit Price：IDR450,000', '×2'
  ], tail));
  assert.deepEqual(tanpaVarian.items.map((item) => [item.sku, item.qty]),
    [['CONTOH#12345', 2]]);

  // Tiga baris sebelum Unit Price diterima hanya bila varian
  // terduplikasi persis, sama seperti SKU lemah lain.
  const varianDuplikat = parser.parseOrderBlock(base.concat([
    'CONTOH#12345', 'Emas', 'Emas', 'Unit Price：IDR450,000', '×1'
  ], tail));
  assert.deepEqual(varianDuplikat.items.map((item) => [item.sku, item.qty]),
    [['CONTOH#12345', 1]]);

  // Tanpa qty terbaca, SKU berpagar tidak diterima.
  const tanpaQty = parser.parseOrderBlockSafe(base.concat([
    'CONTOH#12345', 'Emas', 'Unit Price：IDR450,000'
  ], tail), { allowMissingPaid: true });
  assert.equal(tanpaQty.order, null);
  assert.match(tanpaQty.skipped.reason, /kurang: item/);

  // Posisi salah, tiga baris sebelum Unit Price tanpa varian
  // terduplikasi, tidak ditangkap walau qty terbaca.
  const posisiSalah = parser.parseOrderBlockSafe(base.concat([
    'CONTOH#12345', 'Emas', 'Catatan Kemasan',
    'Unit Price：IDR450,000', '×1'
  ], tail), { allowMissingPaid: true });
  assert.equal(posisiSalah.order, null);
  assert.match(posisiSalah.skipped.reason, /kurang: item/);

  // Pagar di awal, pagar di akhir, pagar ganda, dan token tanpa
  // angka bukan SKU.
  for (const token of ['#CONTOH12345', 'CONTOH12345#', 'CONTOH##12345',
    'CONTOH#SATU', '12345#67890']) {
    const hasil = parser.parseOrderBlockSafe(base.concat([
      token, 'Emas', 'Unit Price：IDR450,000', '×1'
    ], tail), { allowMissingPaid: true });
    assert.equal(hasil.order, null, token);
    assert.match(hasil.skipped.reason, /kurang: item/, token);
  }
});

test('SKU pagar tidak bentrok SKU bentuk lain dalam satu sel', () => {
  // Multi-item campuran: SKU pagar, SKU berstrip berangka, dan
  // SKU yang sama persis tanpa pagar. Ketiganya item berbeda,
  // tidak ada yang menelan atau menggantikan yang lain, qty dan
  // harga masing-masing tidak tertukar.
  const order = parser.parseOrderBlock([
    'BS00SYN001022', 'Shopee: Toko Sintetis', 'Item details:',
    'Produk Contoh Pertama #Promo Besar', 'CONTOH#12345', 'Emas',
    'Unit Price：IDR450,000', '×1',
    'Produk Contoh Kedua', 'CONTOH-SKU-02', 'Putih',
    'Unit Price：IDR100,000', '×2',
    'Produk Contoh Ketiga', 'CONTOH12345', 'Hitam',
    'Unit Price：IDR200,000', '×3',
    'Akhir Item details', 'SYNTHETIC12422',
    'Paid 23 Dec 2026 10:00', 'Shopee-ID-J&T Express',
    'Completed', 'Completed'
  ]);
  assert.deepEqual(order.items, [
    {
      sku: 'CONTOH#12345',
      productName: 'Produk Contoh Pertama #Promo Besar',
      variant: 'Emas',
      qty: 1,
      unitPrice: 450000
    },
    {
      sku: 'CONTOH-SKU-02',
      productName: 'Produk Contoh Kedua',
      variant: 'Putih',
      qty: 2,
      unitPrice: 100000
    },
    {
      sku: 'CONTOH12345',
      productName: 'Produk Contoh Ketiga',
      variant: 'Hitam',
      qty: 3,
      unitPrice: 200000
    }
  ]);
});

test('nama produk berpagar tidak tertukar jadi SKU', () => {
  // Nama produk memuat tanda pagar tetapi ber-spasi dan jauh dari
  // Unit Price. SKU sebenarnya tetap yang di posisi SKU.
  const order = parser.parseOrderBlock([
    'BS00SYN001023', 'Shopee: Toko Sintetis', 'Item details:',
    'Produk Contoh Edisi #1 Paling Laris', 'CONTOH-SKU-03', 'Hitam',
    'Unit Price：IDR100,000', '×1',
    'Akhir Item details', 'SYNTHETIC12423',
    'Paid 23 Dec 2026 10:00', 'Shopee-ID-J&T Express',
    'Completed', 'Completed'
  ]);
  assert.deepEqual(order.items.map((item) => [item.sku, item.productName]),
    [['CONTOH-SKU-03', 'Produk Contoh Edisi #1 Paling Laris']]);

  // Baris satu token berpagar di posisi nama produk, tiga baris
  // sebelum Unit Price tanpa varian terduplikasi, tidak mengalahkan
  // SKU sebenarnya di posisi SKU.
  const tokenDiNama = parser.parseOrderBlock([
    'BS00SYN001024', 'Shopee: Toko Sintetis', 'Item details:',
    'PROMO#99999', 'CONTOH-SKU-04', 'Hitam',
    'Unit Price：IDR100,000', '×1',
    'Akhir Item details', 'SYNTHETIC12424',
    'Paid 23 Dec 2026 10:00', 'Shopee-ID-J&T Express',
    'Completed', 'Completed'
  ]);
  assert.deepEqual(tokenDiNama.items.map((item) => item.sku),
    ['CONTOH-SKU-04']);
});
