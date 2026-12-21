'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sync = require('../src/sync.js');

// DOM tiruan halaman semua order tervirtualisasi. Tiap halaman punya
// daftar order lengkap, tetapi snapshot hanya memperlihatkan jendela
// baris yang sedang termuat. Gulir menggeser jendela. Klik Next
// berpindah halaman. Klik elemen order dicatat supaya uji bisa
// membuktikan tidak ada klik selain Next.
function fakeList(pages, options) {
  const opts = options || {};
  const windowSize = opts.windowSize || 3;
  const state = {
    pageIndex: 0,
    offset: 0,
    clicks: [],
    nextAvailable: opts.nextAvailable !== false
  };
  const total = pages.reduce((sum, page) => sum + page.length, 0);

  function pageStart() {
    return pages.slice(0, state.pageIndex)
      .reduce((sum, page) => sum + page.length, 0) + 1;
  }

  const adapter = {
    readSnapshot() {
      const page = pages[state.pageIndex];
      const visible = page.slice(state.offset, state.offset + windowSize);
      return {
        counts: {
          pagination: {
            start: pageStart(),
            end: pageStart() + page.length - 1,
            total,
            occurrences: 2
          }
        },
        orders: visible
      };
    },
    scrollStep() {
      const page = pages[state.pageIndex];
      state.offset = Math.min(
        state.offset + windowSize - 1,
        Math.max(0, page.length - windowSize)
      );
      return { atBottom: state.offset >= page.length - windowSize };
    },
    clickNext() {
      const candidates = [
        { text: 'Pack', ariaLabel: '', title: '', disabled: false, visible: true, id: 'pack' },
        { text: '', ariaLabel: 'Sync Order', title: '', disabled: false, visible: true, id: 'sync' },
        { text: 'Next', ariaLabel: '', title: '', disabled: false, visible: true, id: 'next-pendek' }
      ];
      if (state.nextAvailable && state.pageIndex < pages.length - 1) {
        candidates.push({
          text: '', ariaLabel: 'Next Page', title: '',
          disabled: false, visible: true, id: 'next-page'
        });
      }
      const chosen = sync.findNextCandidate(candidates);
      if (!chosen) return false;
      state.clicks.push(chosen.id);
      state.pageIndex += 1;
      state.offset = 0;
      return true;
    },
    sleep: () => Promise.resolve(),
    now: () => 1000000
  };
  return { adapter, state };
}

function fakeOrder(bs, paidDate) {
  return {
    orderNoBigSeller: bs,
    orderNoMarketplace: 'ORDER' + bs.slice(2),
    paidAt: paidDate ? paidDate + 'T10:00:00+07:00' : '',
    items: [{ sku: 'SKU-1', qty: 1 }]
  };
}

const RANGE = { effectiveStart: '2026-12-01', end: '' };

test('pengumpulan virtualisasi: semua baris halaman terkumpul tanpa dobel', async () => {
  const page = [17, 16, 15, 14, 13, 12, 11, 10].map((day, i) =>
    fakeOrder('BS00SYN00000' + i, '2026-12-' + day));
  const { adapter, state } = fakeList([page]);
  const result = await sync.collectRange(adapter, RANGE, { stepDelayMs: 0 });
  assert.equal(result.stats.pagesRead, 1);
  assert.equal(result.stats.collectedCount, 8);
  assert.equal(result.stats.inRangeCount, 8);
  assert.deepEqual(state.clicks, []);
});

test('klik Next membawa ke halaman berikutnya sampai tanggal mulai terlewati', async () => {
  const page1 = [17, 15, 13, 11, 9, 7].map((day, i) =>
    fakeOrder('BS00SYN00010' + i, '2026-12-' + String(day).padStart(2, '0')));
  const page2 = [
    fakeOrder('BS00SYN000200', '2026-12-05'),
    fakeOrder('BS00SYN000201', '2026-12-03'),
    fakeOrder('BS00SYN000202', '2026-12-01'),
    fakeOrder('BS00SYN000203', '2026-11-29'),
    fakeOrder('BS00SYN000204', '2026-11-27')
  ];
  const page3 = [fakeOrder('BS00SYN000300', '2026-11-20')];
  const { adapter, state } = fakeList([page1, page2, page3]);
  const result = await sync.collectRange(adapter, RANGE, { stepDelayMs: 0 });
  assert.equal(result.stats.pagesRead, 2);
  assert.deepEqual(state.clicks, ['next-page']);
  // Order 29 November terkumpul sebagai penanda batas, tetapi tidak
  // masuk rentang. Halaman ketiga tidak dibaca.
  assert.equal(result.stats.inRangeCount, 9);
  assert.equal(result.orders.some((o) => o.paidAt.startsWith('2026-11')), false);
});

test('order tanpa tanggal bayar terkumpul lalu disaring keluar', async () => {
  const page = [
    fakeOrder('BS00SYN000400', '2026-12-17'),
    fakeOrder('BS00SYN000401', ''),
    fakeOrder('BS00SYN000402', '2026-12-16'),
    fakeOrder('BS00SYN000403', '')
  ];
  const { adapter } = fakeList([page]);
  const result = await sync.collectRange(adapter, RANGE, { stepDelayMs: 0 });
  assert.equal(result.stats.collectedCount, 4);
  assert.equal(result.stats.withoutPaidCount, 2);
  assert.equal(result.stats.inRangeCount, 2);
});

test('tombol Next tidak dikenali: hasil sebagian, tanpa klik tebakan', async () => {
  const page1 = [17, 15, 13].map((day, i) =>
    fakeOrder('BS00SYN00050' + i, '2026-12-' + day));
  const page2 = [fakeOrder('BS00SYN000600', '2026-12-01')];
  const { adapter, state } = fakeList([page1, page2], { nextAvailable: false });
  const result = await sync.collectRange(adapter, RANGE, { stepDelayMs: 0 });
  assert.deepEqual(state.clicks, []);
  assert.equal(result.stats.incomplete, true);
  assert.match(result.stats.incompleteReason, /Next Page tidak dikenali/);
  assert.equal(result.stats.inRangeCount, 3);
  assert.match(result.stats.warnings.join(' '), /Hasil sebagian/);
});

test('findNextCandidate hanya menerima Next Page persis', () => {
  const candidates = [
    { text: 'Pack', visible: true },
    { text: 'Next', visible: true },
    { text: 'Next Page', visible: true, disabled: true },
    { text: 'Next Page', visible: false },
    { ariaLabel: 'next page', visible: true, id: 'benar' }
  ];
  assert.equal(sync.findNextCandidate(candidates).id, 'benar');
  assert.equal(sync.findNextCandidate([
    { text: 'Pack', visible: true },
    { text: 'Bulk Print', visible: true },
    { ariaLabel: 'Cancel', visible: true }
  ]), null);
});

test('halaman tidak lengkap dan guliran buntu: hasil sebagian tidak lengkap', async () => {
  // Bentuk bug 21 Des 2026: halaman hanya terbaca sebagian dan
  // guliran tidak memunculkan baris baru. Hasil terkumpul tetap
  // dikembalikan bertanda tidak lengkap, bukan dibuang.
  const page = [17, 16, 15, 14, 13, 12].map((day, i) =>
    fakeOrder('BS00SYN00070' + i, '2026-12-' + day));
  const { adapter } = fakeList([page]);
  let clock = 1000000;
  adapter.now = () => clock;
  adapter.sleep = (ms) => { clock += ms; return Promise.resolve(); };
  adapter.scrollStep = () => ({
    atBottom: false,
    container: 'dalam-1',
    scrollTopBefore: 0,
    scrollTopAfter: 600,
    rowCount: 14
  });
  const result = await sync.collectRange(adapter, RANGE, {
    stepDelayMs: 1000,
    staleLimit: 2,
    staleTimeoutMs: 3000
  });
  assert.equal(result.stats.incomplete, true);
  assert.equal(result.stats.collectedCount, 3);
  assert.equal(result.stats.inRangeCount, 3);
  assert.match(result.stats.incompleteReason, /hanya terbaca 3 dari 6/);
  assert.match(result.stats.incompleteReason, /Diagnostik: wadah gulir dalam-1/);
  assert.match(result.stats.incompleteReason, /posisi gulir 0 ke 600/);
  assert.match(result.stats.incompleteReason, /baris DOM 14/);
  assert.match(result.stats.warnings.join(' '), /Ulangi sinkron/);
});

test('tidak ada kemajuan: hasil sebagian jelas, tidak menggantung', async () => {
  const page = [17, 16, 15, 14, 13, 12].map((day, i) =>
    fakeOrder('BS00SYN00080' + i, '2026-12-' + day));
  const { adapter } = fakeList([page]);
  let clock = 1000000;
  adapter.now = () => clock;
  adapter.sleep = (ms) => { clock += ms; return Promise.resolve(); };
  adapter.scrollStep = () => ({ atBottom: false });
  const result = await sync.collectRange(adapter, RANGE, {
    stepDelayMs: 1000,
    staleLimit: 1000,
    staleTimeoutMs: 60000,
    maxScrollStepsPerPage: 1000,
    noProgressTimeoutMs: 5000,
    overallTimeoutMs: 60000
  });
  assert.equal(result.stats.incomplete, true);
  assert.match(result.stats.incompleteReason,
    /tidak ada kemajuan selama 5 detik.*Terkumpul 3 order/);
  assert.equal(result.stats.inRangeCount, 3);
});

test('batas waktu keseluruhan: hasil sebagian menyebut tahap terakhir', async () => {
  const page = [17, 16, 15, 14, 13, 12, 11, 10].map((day, i) =>
    fakeOrder('BS00SYN00090' + i, '2026-12-' + day));
  const { adapter } = fakeList([page], { windowSize: 2 });
  let clock = 1000000;
  adapter.now = () => clock;
  adapter.sleep = (ms) => { clock += ms; return Promise.resolve(); };
  const result = await sync.collectRange(adapter, RANGE, {
    stepDelayMs: 1000,
    staleTimeoutMs: 60000,
    noProgressTimeoutMs: 60000,
    overallTimeoutMs: 3000
  });
  assert.equal(result.stats.incomplete, true);
  assert.match(result.stats.incompleteReason,
    /melewati batas waktu 3 detik pada tahap/);
  assert.ok(result.stats.collectedCount > 0);
});

test('order tidak lengkap dilewati, sisanya tetap terkumpul', async () => {
  const page = [
    fakeOrder('BS00SYN001000', '2026-12-17'),
    fakeOrder('BS00SYN001001', '2026-12-16'),
    fakeOrder('BS00SYN001002', '2026-12-15')
  ];
  const { adapter } = fakeList([page]);
  const original = adapter.readSnapshot;
  adapter.readSnapshot = () => {
    const snapshot = original();
    snapshot.skipped = [{
      orderNoMarketplace: '260101ABC12345',
      orderNoBigSeller: 'BS00SYN001009',
      paidAt: '2026-12-17T10:00:00+07:00',
      reason: 'Order 260101ABC12345 tidak lengkap, kurang: item.'
    }];
    return snapshot;
  };
  const result = await sync.collectRange(adapter, RANGE, { stepDelayMs: 0 });
  assert.equal(result.stats.inRangeCount, 3);
  assert.equal(result.stats.skippedCount, 1);
  assert.equal(result.stats.skippedOrders[0].orderNoMarketplace, '260101ABC12345');
});

test('readSnapshot melempar sinkron menjadi penolakan, bukan gantung', async () => {
  const adapter = {
    readSnapshot() { throw new Error('blok rusak'); },
    scrollStep: () => ({ atBottom: true }),
    clickNext: () => false,
    sleep: () => Promise.resolve(),
    now: () => 1000000
  };
  await assert.rejects(sync.collectRange(adapter, RANGE, {}), /blok rusak/);
});

test('collectRecent mengambil jendela awal All Orders tanpa klik Next', async () => {
  const page = Array.from({ length: 12 }, (_, i) =>
    fakeOrder('BS00REC00000' + i, '2026-12-17'));
  const { adapter, state } = fakeList([page], { windowSize: 3 });
  const result = await sync.collectRecent(adapter, {
    maxOrders: 7,
    stepDelayMs: 0
  });
  assert.equal(result.stats.collectedCount, 7);
  assert.equal(result.orders[0].orderNoBigSeller, 'BS00REC000000');
  assert.deepEqual(state.clicks, []);
});

test('collectRecent berhenti sebagian saat gulir tidak memunculkan baris baru', async () => {
  const page = [fakeOrder('BS00REC000100', '2026-12-17')];
  let nowMs = 1000000;
  const adapter = {
    readSnapshot() {
      return {
        counts: { pagination: { start: 1, end: 100, total: 762, occurrences: 2 } },
        orders: page,
        skipped: [{ orderNoMarketplace: 'RUSAK12345678', reason: 'kurang: item' }]
      };
    },
    scrollStep() { return { atBottom: false }; },
    sleep: () => Promise.resolve(),
    now: () => nowMs
  };
  const result = await sync.collectRecent(adapter, {
    maxOrders: 50,
    staleLimit: 2,
    stepDelayMs: 0
  });
  assert.equal(result.stats.collectedCount, 1);
  assert.equal(result.stats.partial, true);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].orderNoMarketplace, 'RUSAK12345678');
});

test('collectRecent menghormati batas tanpa kemajuan', async () => {
  let nowMs = 1000000;
  const page = [fakeOrder('BS00REC000200', '2026-12-17')];
  const adapter = {
    readSnapshot() {
      return {
        counts: { pagination: { start: 1, end: 100, total: 762, occurrences: 2 } },
        orders: page
      };
    },
    scrollStep() { return { atBottom: false }; },
    sleep: () => { nowMs += 10000; return Promise.resolve(); },
    now: () => nowMs
  };
  const result = await sync.collectRecent(adapter, {
    staleLimit: 99,
    noProgressTimeoutMs: 15000,
    overallTimeoutMs: 60000,
    stepDelayMs: 0
  });
  assert.equal(result.stats.partial, true);
  assert.equal(result.stats.collectedCount, 1);
});

test('collectRecent: paginasi tidak terbaca tetapi order stabil tetap diterima', async () => {
  // Bentuk bug 17 Desember 2026 malam: bahasa antarmuka berubah,
  // teks paginasi tidak terbaca, daftar order sebenarnya tampil.
  const page = [fakeOrder('BS00REC000300', '2026-12-17')];
  const adapter = {
    readSnapshot() {
      return { counts: { pagination: null }, orders: page, skipped: [] };
    },
    scrollStep() { return { atBottom: true }; },
    sleep: () => Promise.resolve(),
    now: () => 1000000
  };
  const result = await sync.collectRecent(adapter, { stepDelayMs: 0 });
  assert.equal(result.stats.collectedCount, 1);
  assert.equal(result.orders[0].orderNoBigSeller, 'BS00REC000300');
});

test('findNextCandidate menerima Halaman Berikutnya persis', () => {
  const chosen = sync.findNextCandidate([
    { text: 'Berikutnya', visible: true },
    { ariaLabel: 'Halaman Berikutnya', visible: true, id: 'benar' }
  ]);
  assert.equal(chosen.id, 'benar');
});

test('scrollTargetOrder: wadah terdalam dulu, jendela terakhir', () => {
  // Kandidat disusun terdalam ke terluar. Wadah terluar terbesar
  // tidak lagi didahulukan.
  const order = sync.scrollTargetOrder([
    { clientHeight: 400, scrollHeight: 4000 },
    { clientHeight: 800, scrollHeight: 900 },
    { clientHeight: 900, scrollHeight: 920 },
    { clientHeight: 150, scrollHeight: 3000 }
  ]);
  assert.deepEqual(order, [0, 1, -1]);
  assert.deepEqual(sync.scrollTargetOrder([]), [-1]);
  assert.deepEqual(sync.scrollTargetOrder([
    { clientHeight: 500, scrollHeight: 520 }
  ]), [-1]);
});

test('tab tersembunyi: menunggu, lalu hasil sebagian pesan jelas', async () => {
  const page = [17, 16, 15, 14, 13, 12].map((day, i) =>
    fakeOrder('BS00SYN001100' + i, '2026-12-' + day));
  const { adapter } = fakeList([page]);
  let clock = 1000000;
  adapter.now = () => clock;
  adapter.sleep = (ms) => { clock += ms; return Promise.resolve(); };
  adapter.visibilityState = () => 'hidden';
  const result = await sync.collectRange(adapter, RANGE, {
    stepDelayMs: 0,
    hiddenTimeoutMs: 3000
  });
  assert.equal(result.stats.incomplete, true);
  assert.match(result.stats.incompleteReason, /tidak terlihat/);
  assert.match(result.stats.incompleteReason, /tetap terlihat/);
  assert.doesNotMatch(result.stats.incompleteReason, /hanya terbaca/);
  assert.equal(result.stats.inRangeCount, 3);
});

test('tab tersembunyi lalu terlihat lagi: sinkron lanjut sampai tuntas', async () => {
  const page = [17, 16, 15, 14, 13, 12].map((day, i) =>
    fakeOrder('BS00SYN001200' + i, '2026-12-' + day));
  const { adapter } = fakeList([page]);
  let clock = 1000000;
  adapter.now = () => clock;
  adapter.sleep = (ms) => { clock += ms; return Promise.resolve(); };
  let checks = 0;
  adapter.visibilityState = () => (++checks <= 2 ? 'hidden' : 'visible');
  const result = await sync.collectRange(adapter, RANGE, {
    stepDelayMs: 0,
    hiddenTimeoutMs: 10000
  });
  assert.equal(result.stats.incomplete, false);
  assert.equal(result.stats.collectedCount, 6);
});

test('guliran lambat memuat baris: batas tanpa kemajuan tidak menyerah dini', async () => {
  // Baris baru muncul sesudah beberapa langkah buntu, di dalam
  // batas 18 detik bawaan. Sinkron lama menyerah sesudah 4 langkah.
  const page = [17, 16, 15, 14, 13, 12].map((day, i) =>
    fakeOrder('BS00SYN001300' + i, '2026-12-' + day));
  const { adapter, state } = fakeList([page]);
  let clock = 1000000;
  adapter.now = () => clock;
  adapter.sleep = (ms) => { clock += ms; return Promise.resolve(); };
  const realScroll = adapter.scrollStep;
  let scrolls = 0;
  adapter.scrollStep = () => {
    scrolls += 1;
    if (scrolls <= 6) return { atBottom: false };
    return realScroll();
  };
  const result = await sync.collectRange(adapter, RANGE, {
    stepDelayMs: 700
  });
  assert.equal(result.stats.incomplete, false);
  assert.equal(result.stats.collectedCount, 6);
  assert.deepEqual(state.clicks, []);
});


test('scrollTargetOrder: jendela utama dulu bila wadah dalam tidak bergulir vertikal', () => {
  // Bukti lapangan 21 Des 2026: daftar tervirtualisasi bergulir di
  // jendela utama, wadah tabel dalam hanya gulir mendatar sehingga
  // overflowY-nya visible walau scrollHeight-nya besar.
  const order = sync.scrollTargetOrder([
    { clientHeight: 600, scrollHeight: 4000, overflowY: 'visible' },
    { clientHeight: 800, scrollHeight: 5000, overflowY: 'visible' }
  ], { clientHeight: 900, scrollHeight: 6000 });
  assert.deepEqual(order, [-1, 0, 1]);

  // Wadah dalam yang sungguh bisa digulir vertikal tetap pertama,
  // jendela sesudahnya.
  const inner = sync.scrollTargetOrder([
    { clientHeight: 600, scrollHeight: 4000, overflowY: 'auto' },
    { clientHeight: 800, scrollHeight: 5000, overflowY: 'visible' }
  ], { clientHeight: 900, scrollHeight: 6000 });
  assert.deepEqual(inner, [0, -1, 1]);
});
