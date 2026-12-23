'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core.js');

const SETTINGS = {
  ...core.DEFAULT_SETTINGS,
  accountTab: 'BrandA',
  dateStart: '2026-12-01',
  dateEnd: ''
};

function order(paidAt, suffix) {
  return {
    orderNoMarketplace: 'CONTOH1234567' + suffix,
    orderNoBigSeller: 'BS00ABC00000' + suffix,
    marketplace: 'Shopee',
    store: 'Toko Contoh',
    paidAt,
    shipping: 'Shopee-ID-SPX Standard',
    systemStatus: 'New',
    marketplaceStatus: 'Processed',
    items: [{ sku: 'CONTOH-SKU-01', productName: 'Produk Contoh', variant: 'Hitam', qty: 2 }]
  };
}

const ORDER = order('2026-12-16T12:10:00+07:00', '8');
const NOW = Date.parse('2026-12-17T10:00:00Z');

function okSummary(orders) {
  const keys = core.allKeys(orders);
  return {
    ok: true,
    added: keys.length,
    updated: 0,
    acceptedKeys: keys,
    updatedKeys: []
  };
}

test('cek pertama tanpa baseline: order dalam rentang langsung dicatat', async () => {
  let sent = null;
  const result = await core.processOrders(
    { seen: {} },
    [ORDER],
    async (orders) => { sent = orders; return okSummary(orders); },
    NOW,
    SETTINGS
  );
  assert.deepEqual(sent, [ORDER]);
  assert.equal(result.outcome, 'recorded');
  assert.equal(result.recordedOrders.length, 1);
  assert.ok(result.seen['CONTOH12345678|CONTOH-SKU-01']);
});

test('order di luar rentang tidak dikirim dan tidak dinotifikasi', async () => {
  const lama = order('2026-11-20T12:10:00+07:00', '9');
  const belumBayar = order('', '7');
  let sent = false;
  const result = await core.processOrders(
    { seen: {} },
    [lama, belumBayar],
    async (orders) => { sent = true; return okSummary(orders); },
    NOW,
    SETTINGS
  );
  assert.equal(sent, false);
  assert.equal(result.outcome, 'no-new');
  assert.equal(result.inRangeCount, 0);
  assert.equal(result.outOfRangeCount, 2);
});

test('tanggal akhir membatasi rentang', () => {
  const range = core.effectiveRange(
    { dateStart: '2026-12-01', dateEnd: '2026-12-10' },
    new Date(NOW)
  );
  assert.equal(core.isInRange(order('2026-12-10T23:59:00+07:00', '1'), range), true);
  assert.equal(core.isInRange(order('2026-12-11T00:01:00+07:00', '2'), range), false);
  assert.equal(core.isInRange(order('2026-12-01T00:01:00+07:00', '3'), range), true);
  assert.equal(core.isInRange(order('', '4'), range), false);
});

test('tanggal mulai lebih tua dari 90 hari dipotong dan diberi peringatan', () => {
  const range = core.effectiveRange(
    { dateStart: '2026-01-01', dateEnd: '' },
    new Date(NOW)
  );
  assert.equal(range.today, '2026-12-17');
  assert.equal(range.limitStart, '2026-09-18');
  assert.equal(range.effectiveStart, '2026-09-18');
  assert.equal(range.warnings.length, 1);
  assert.match(range.warnings[0], /90 hari/);
});

test('order yang sama pada cek berikutnya tetap di-upsert, tanpa notifikasi lagi', async () => {
  const first = await core.processOrders(
    { seen: {} }, [ORDER], async (orders) => okSummary(orders), NOW, SETTINGS
  );
  assert.equal(first.recordedOrders.length, 1);
  let sentAgain = null;
  const second = await core.processOrders(
    { seen: first.seen },
    [{ ...ORDER, systemStatus: 'Shipped', marketplaceStatus: 'Shipping' }],
    async (orders) => {
      sentAgain = orders;
      return {
        ok: true,
        added: 0,
        updated: 1,
        acceptedKeys: [],
        updatedKeys: core.allKeys(orders)
      };
    },
    NOW + 1000,
    SETTINGS
  );
  assert.equal(sentAgain.length, 1);
  assert.equal(sentAgain[0].systemStatus, 'Shipped');
  assert.equal(second.outcome, 'updated');
  assert.equal(second.recordedOrders.length, 0);
  assert.match(second.message, /Tidak ada order baru.*diperbarui/);
});

test('tab pantauan memilih All Orders dan menolak status new saja', () => {
  const all = { id: 1, pinned: false, url: 'https://www.bigseller.com/web/order/index.htm?status=all' };
  const allPinned = { id: 2, pinned: true, url: 'https://www.bigseller.com/web/order/index.htm?status=all&page=1' };
  const newOnly = { id: 3, pinned: true, url: 'https://www.bigseller.com/web/order/index.htm?status=new' };
  assert.equal(core.pickMonitorTab([newOnly]), null);
  assert.equal(core.pickMonitorTab([newOnly, all]).id, 1);
  assert.equal(core.pickMonitorTab([all, allPinned]).id, 2);
  assert.equal(core.isAllOrdersUrl('https://www.bigseller.com/web/order/index.htm?status=allx'), false);
  assert.match(core.MONITOR_TAB_NOT_FOUND, /All Orders/);
  assert.match(core.MONITOR_TAB_NOT_FOUND, /pin tab/);
});

test('Apps Script gagal: kunci tidak ditandai terkirim', async () => {
  await assert.rejects(
    core.processOrders(
      { seen: {} }, [ORDER],
      async () => ({ ok: false, error: 'Token salah.' }),
      NOW, SETTINGS
    ),
    /Token salah/
  );
});

test('kirim bertahap: ringkasan digabung', async () => {
  const orders = [1, 2, 3, 4, 5].map((n) =>
    order('2026-12-16T12:10:00+07:00', String(n)));
  const batchSizes = [];
  const summary = await core.sendInBatches(orders, async (batch) => {
    batchSizes.push(batch.length);
    return {
      ok: true,
      added: batch.length,
      updated: 1,
      acceptedKeys: core.allKeys(batch),
      updatedKeys: []
    };
  }, 2);
  assert.deepEqual(batchSizes, [2, 2, 1]);
  assert.equal(summary.added, 5);
  assert.equal(summary.updated, 3);
  assert.equal(summary.batchesSent, 3);
});

test('kirim bertahap gagal di tengah: error membawa ringkasan sebagian', async () => {
  const orders = [1, 2, 3].map((n) =>
    order('2026-12-16T12:10:00+07:00', String(n)));
  let call = 0;
  await assert.rejects(
    core.sendInBatches(orders, async (batch) => {
      call += 1;
      if (call === 2) return { ok: false, error: 'Sheet sibuk.' };
      return { ok: true, added: batch.length, updated: 0, acceptedKeys: [], updatedKeys: [] };
    }, 1),
    (error) => {
      assert.match(error.message, /Sheet sibuk/);
      assert.equal(error.partialSummary.added, 1);
      assert.equal(error.partialSummary.batchesSent, 1);
      return true;
    }
  );
});

test('jam aktif Asia/Jakarta', () => {
  const settings = core.DEFAULT_SETTINGS;
  assert.equal(core.isWithinActiveHours(new Date('2026-12-16T01:00:00Z'), settings), true);
  assert.equal(core.isWithinActiveHours(new Date('2026-12-16T09:29:00Z'), settings), true);
  assert.equal(core.isWithinActiveHours(new Date('2026-12-16T09:30:00Z'), settings), false);
  assert.equal(core.isWithinActiveHours(new Date('2026-12-16T00:00:00Z'), settings), false);
});

test('kunci anti dobel lebih dari 90 hari dibersihkan', () => {
  const now = Date.now();
  const pruned = core.pruneSeen({
    lama: now - core.SEEN_RETENTION_MS - 1,
    baru: now - 1000
  }, now);
  assert.deepEqual(Object.keys(pruned), ['baru']);
});

test('validasi pengaturan: tab akun dan rentang tanggal', () => {
  assert.deepEqual(core.validateSettings(SETTINGS), []);
  assert.match(core.validateAccountTab(''), /belum diisi/);
  assert.match(core.validateAccountTab('Rekap Semua Akun'), /terlarang/);
  assert.match(core.validateAccountTab('gabungan'), /terlarang/);
  assert.match(core.validateAccountTab('Tab/Buruk'), /hanya boleh/);
  assert.equal(core.validateAccountTab('BrandB'), null);
  assert.equal(core.validateAccountTab('Brand Baru-1'), null);

  const errors = core.validateSettings({
    ...SETTINGS,
    accountTab: 'Rekap Semua Akun',
    dateStart: '2026-12-10',
    dateEnd: '2026-12-01'
  });
  assert.equal(errors.length, 2);

  const noStart = core.validateSettings({ ...SETTINGS, dateStart: '' });
  assert.equal(noStart.length, 1);
  assert.match(noStart[0], /Tanggal mulai/);

  const badDate = core.validateSettings({ ...SETTINGS, dateStart: '2026-02-30' });
  assert.equal(badDate.length, 1);
});

test('order tidak lengkap dilewati, order lengkap tetap dicatat', async () => {
  let sent = null;
  const result = await core.processOrders(
    { seen: {} },
    [ORDER],
    async (orders) => { sent = orders; return okSummary(orders); },
    NOW,
    SETTINGS,
    [{ orderNoMarketplace: '260101ABC12345', reason: 'kurang: item' }]
  );
  assert.deepEqual(sent, [ORDER]);
  assert.equal(result.skippedCount, 1);
  assert.match(result.message, /1 order dilewati.*260101ABC12345/);
});

test('versi parser beda berhenti dengan pesan menyegarkan tab', () => {
  assert.equal(core.parserVersionError('0.2.12', '0.2.12'), null);
  const beda = core.parserVersionError('0.2.11', '0.2.12');
  assert.match(beda, /parser versi 0\.2\.11/);
  assert.match(beda, /extension versi 0\.2\.12/);
  assert.match(beda, /Segarkan tab All Orders/);
  assert.match(core.parserVersionError('', '0.2.12'), /Segarkan tab/);
  assert.match(core.parserVersionError(undefined, '0.2.12'), /Segarkan tab/);
});

test('kunci anti dobel SKU pagar utuh, beda pagar beda kunci', () => {
  // Kunci adalah nomor order marketplace ditambah SKU apa adanya,
  // jadi tanda pagar ikut utuh dan SKU yang hanya beda pagar
  // menghasilkan kunci berbeda, tidak saling menelan.
  const orderPagar = {
    orderNoMarketplace: 'SYNTHETIC12420',
    items: [
      { sku: 'CONTOH#12345' },
      { sku: 'CONTOH12345' },
      { sku: 'CONTOH-SKU-02' }
    ]
  };
  assert.deepEqual(core.allKeys([orderPagar]), [
    'SYNTHETIC12420|CONTOH#12345',
    'SYNTHETIC12420|CONTOH12345',
    'SYNTHETIC12420|CONTOH-SKU-02'
  ]);
});
