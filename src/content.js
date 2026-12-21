/*
 * Content script halaman order BigSeller.
 *
 * Aturan keras berkas ini:
 * - Read-only terhadap order. Tidak ada klik Pack, Kemas, Process,
 *   Print, Void, Cancel, Sync, checkbox, pilihan jumlah per halaman,
 *   atau elemen order lain.
 * - Satu-satunya klik sintetis adalah tombol Next Page paginasi pada
 *   mode sinkron rentang, dipilih lewat BOR_SYNC.findNextCandidate
 *   yang hanya menerima teks atau aria-label persis "Next Page"
 *   atau "Halaman Berikutnya".
 *   Bila tombol tidak dikenali pasti, tidak ada klik dan sinkron
 *   berhenti dengan error jelas.
 * - Pengguliran otomatis di tab All Orders: terbatas pada jendela
 *   awal untuk cek berkala, dan penuh di tab khusus sinkron
 *   rentang. Gulir dikembalikan ke atas sesudah cek berkala.
 * - Kolom Operation dan toolbar tidak disentuh. Kolom Recipient
 *   Information dibuang sebelum parser bila jalur cell tabel dipakai.
 * - Username pembeli dan info penerima tidak masuk hasil baca.
 *
 * Selector class belum terkunci (lihat selectors.js). Ekstraksi memakai
 * jangkar struktural: header kolom dari teksnya, segmentasi penanda BS,
 * penyelarasan cell defensif, dan cadangan segmentasi baris teks.
 */
(function () {
  'use strict';

  var parser = self.BOR_PARSER;
  var sync = self.BOR_SYNC;
  var domExport = self.BOR_DOM_EXPORT;
  var selectors = self.BOR_SELECTORS || {};

  function elementLines(element) {
    return parser.normalizeLines(element ? element.innerText || '' : '');
  }

  function headerTexts() {
    var nodes = document.querySelectorAll('th, [role="columnheader"]');
    var headers = [];
    nodes.forEach(function (node) {
      var text = (node.innerText || '').replace(/\s+/g, ' ').trim();
      if (text) headers.push(text);
    });
    return headers;
  }

  function rowElements() {
    return Array.prototype.slice.call(
      document.querySelectorAll('tr, [role="row"]')
    );
  }

  function cellTexts(row) {
    var cells = row.querySelectorAll('td, [role="cell"], [role="gridcell"]');
    return Array.prototype.map.call(cells, function (cell) {
      return cell.innerText || '';
    });
  }

  /*
   * Jalur utama: segmentasi baris tabel berdasarkan penanda BS, lalu
   * selaraskan cell data ke header. Mengembalikan null bila struktur
   * tabel tidak ditemukan atau penyelarasan gagal, supaya jalur
   * cadangan teks yang bekerja.
   */
  function blocksFromTable() {
    var headers = headerTexts();
    if (headers.length < 5) return null;
    var rows = rowElements();
    if (!rows.length) return null;

    var segments = [];
    var current = null;
    rows.forEach(function (row) {
      var text = row.innerText || '';
      var bs = text.match(/\bBS[0-9A-Z]{6,}\b/);
      var cells = cellTexts(row);
      if (bs && (!current || current.bs !== bs[0])) {
        current = { bs: bs[0], bandLines: [], dataCells: null };
        segments.push(current);
      }
      if (!current) return;
      if (cells.length >= 5 && !current.dataCells) {
        current.dataCells = cells;
      } else if (cells.length < 5) {
        current.bandLines = current.bandLines.concat(elementLines(row));
      }
    });

    if (!segments.length) return null;
    var blocks = [];
    for (var i = 0; i < segments.length; i++) {
      if (!segments[i].dataCells) return null;
      var mapped = parser.alignCells(headers, segments[i].dataCells);
      if (!mapped) return null;
      blocks.push(parser.safeBlockLines(segments[i].bandLines, mapped));
    }
    return blocks;
  }

  function blocksFromSelectors() {
    if (!selectors.orderBlock) return null;
    var nodes = document.querySelectorAll(selectors.orderBlock);
    if (!nodes.length) return null;
    return Array.prototype.map.call(nodes, function (node) {
      return elementLines(node);
    });
  }

  function extractBlocks() {
    return blocksFromSelectors() || blocksFromTable() ||
      parser.segmentLinesByBsMarker(document.body ? document.body.innerText : '');
  }

  /*
   * Baca jendela awal All Orders untuk cek berkala dan tombol Cek
   * sekarang. Gulir mulai dari atas supaya order terbaru yang
   * terbaca, dikumpulkan terbatas oleh collectRecent, lalu gulir
   * dikembalikan ke atas. Tanpa klik Next dan tanpa klik elemen
   * order apa pun.
   */
  function readOrders() {
    scrollToTop();
    return sync.collectRecent({
      readSnapshot: syncSnapshot,
      scrollStep: scrollStep
    }, {}).then(function (result) {
      var warnings = [];
      if (result.stats.partial) {
        warnings.push(
          'Jendela All Orders terbaca sebagian, ' +
          result.stats.collectedCount + ' order terbaru. Order segar ' +
          'tetap tercatat, perubahan status yang lebih lama menyusul ' +
          'pada cek atau sinkron berikutnya.'
        );
      }
      return {
        ok: true,
        parserVersion: parser.PARSER_VERSION,
        orders: result.orders,
        skipped: result.skipped || [],
        warnings: warnings
      };
    }).then(function (result) {
      scrollToTop();
      return result;
    }, function (error) {
      scrollToTop();
      throw error;
    });
  }

  /*
   * Potret halaman semua order untuk sinkron rentang. Blok order
   * diparse dengan allowMissingPaid supaya order Unpaid dan batal
   * sebelum bayar bisa disaring keluar berdasarkan ketiadaan tanggal
   * bayar. Order yang tidak lengkap karena sebab lain dilewati dan
   * dilaporkan nomor serta alasannya, order lain tetap terkumpul.
   * Satu order aneh tidak boleh membatalkan seluruh sinkron.
   */
  function syncSnapshot() {
    var bodyText = document.body ? document.body.innerText : '';
    var counts = parser.parseCountsFromText(bodyText);
    var blocks = extractBlocks();
    var orders = [];
    var skipped = [];
    blocks.forEach(function (block) {
      var parsed = parser.parseOrderBlockSafe(block, { allowMissingPaid: true });
      if (parsed.order) orders.push(parsed.order);
      else skipped.push(parsed.skipped);
    });
    return {
      counts: counts,
      orders: orders,
      skipped: skipped,
      diagnostics: {
        rowCount: rowElements().length,
        visibilityState: document.visibilityState
      }
    };
  }

  /*
   * Wadah gulir daftar order. Analisa langsung 21 Desember 2026:
   * daftar tervirtualisasi sekitar 15 baris awal dan yang bergulir
   * jendela utama, wadah tabel dalam hanya gulir mendatar.
   * Kandidat leluhur baris order pertama dinilai dari ukuran dan
   * overflowY terhitung lewat BOR_SYNC.scrollTargetOrder. Wadah
   * dalam yang sungguh bisa digulir vertikal didahulukan, selain
   * itu jendela utama yang pertama. Sasaran lain tetap dicoba
   * bergantian sambil pengumpul memeriksa perubahan baris. Setiap
   * geseran mengirim event scroll supaya virtualizer yang
   * mendengarkan event itu memuat baris berikutnya.
   */
  var scrollRotation = 0;
  var scrollLastMoved = false;

  function scrollCandidates() {
    var rows = rowElements();
    var node = rows.length ? rows[0].parentElement : null;
    var candidates = [];
    while (node && node !== document.body) {
      candidates.push(node);
      node = node.parentElement;
    }
    return candidates;
  }

  function dispatchScroll(target) {
    try {
      target.dispatchEvent(new Event('scroll', { bubbles: true }));
    } catch (ignore) {
      // Event scroll hanya pemicu virtualizer, kegagalannya tidak
      // menghentikan pengumpulan.
    }
  }

  function scrollStep() {
    var candidates = scrollCandidates();
    var docForMetrics = document.documentElement;
    var order = sync.scrollTargetOrder(candidates.map(function (node) {
      var overflowY = '';
      try {
        overflowY = window.getComputedStyle(node).overflowY || '';
      } catch (ignore) {
        overflowY = '';
      }
      return {
        clientHeight: node.clientHeight,
        scrollHeight: node.scrollHeight,
        overflowY: overflowY
      };
    }), {
      clientHeight: window.innerHeight,
      scrollHeight: docForMetrics ? docForMetrics.scrollHeight : 0
    });
    // Sasaran yang benar-benar bergerak dipakai terus. Bergantian
    // ke wadah yang tidak bergerak hanya membuang langkah dan bisa
    // membuat cek berkala menyerah sebelum jendela digulir lagi.
    // Bila sasaran tidak bergerak, langkah berikutnya mencoba
    // sasaran sesudahnya dalam urutan.
    var targetIndex = order[scrollRotation % order.length];
    var rowCount = rowElements().length;
    if (targetIndex >= 0 && candidates[targetIndex]) {
      var container = candidates[targetIndex];
      var before = container.scrollTop;
      container.scrollTop = before +
        Math.max(300, container.clientHeight * 0.8);
      dispatchScroll(container);
      var maxTop = container.scrollHeight - container.clientHeight;
      scrollLastMoved = container.scrollTop > before + 1;
      if (!scrollLastMoved) scrollRotation += 1;
      return {
        atBottom: container.scrollTop >= maxTop - 4,
        container: 'dalam-' + (targetIndex + 1),
        scrollTopBefore: Math.round(before),
        scrollTopAfter: Math.round(container.scrollTop),
        moved: container.scrollTop > before + 1,
        rowCount: rowCount
      };
    }
    var doc = document.documentElement;
    var windowBefore = window.scrollY;
    var windowTarget = windowBefore +
      Math.max(300, window.innerHeight * 0.8);
    window.scrollTo(0, windowTarget);
    dispatchScroll(window);
    dispatchScroll(document);
    // Bila scrollTo jendela tidak menggeser, misalnya dokumen
    // bergulir lewat elemen html atau body, geser keduanya ke
    // sasaran yang sama. Ini tetap gulir jendela utama, bukan klik
    // dan bukan perubahan isi order.
    if (window.scrollY <= windowBefore + 1) {
      if (doc) doc.scrollTop = windowTarget;
      if (document.body) document.body.scrollTop = windowTarget;
      dispatchScroll(window);
      dispatchScroll(document);
    }
    // Cadangan terakhir: bawa baris order terakhir yang sedang
    // dirender ke bawah viewport. Virtualizer daftar jendela
    // memuat baris berikutnya dari posisi itu.
    if (window.scrollY <= windowBefore + 1) {
      var renderedRows = rowElements();
      var lastRow = renderedRows[renderedRows.length - 1];
      if (lastRow && lastRow.scrollIntoView) {
        lastRow.scrollIntoView({ block: 'end', inline: 'nearest' });
        dispatchScroll(window);
        dispatchScroll(document);
      }
    }
    var maxWindowTop = doc.scrollHeight - window.innerHeight;
    scrollLastMoved = window.scrollY > windowBefore + 1;
    if (!scrollLastMoved) scrollRotation += 1;
    return {
      atBottom: window.scrollY >= maxWindowTop - 4,
      container: 'jendela',
      scrollTopBefore: Math.round(windowBefore),
      scrollTopAfter: Math.round(window.scrollY),
      moved: window.scrollY > windowBefore + 1,
      rowCount: rowCount
    };
  }

  function scrollToTop() {
    scrollRotation = 0;
    scrollLastMoved = false;
    scrollCandidates().forEach(function (node) {
      if (node.scrollTop) node.scrollTop = 0;
    });
    window.scrollTo(0, 0);
  }

  /*
   * Klik Next Page, satu-satunya klik sintetis yang diizinkan.
   * Kandidat diambil dari tombol dan tautan halaman, lalu dipilih
   * oleh findNextCandidate yang menuntut teks atau aria-label persis
   * "Next Page", terlihat, dan tidak nonaktif. Bila tidak ada
   * kandidat yang lolos, kembalikan false tanpa klik apa pun.
   */
  function clickNextPage() {
    var elements = document.querySelectorAll(
      'button, a, [role="button"]'
    );
    var candidates = Array.prototype.map.call(elements, function (element) {
      var rect = element.getBoundingClientRect();
      return {
        element: element,
        text: element.innerText || element.textContent || '',
        ariaLabel: element.getAttribute('aria-label') || '',
        title: element.getAttribute('title') || '',
        disabled: Boolean(element.disabled) ||
          element.getAttribute('aria-disabled') === 'true' ||
          /(^|\s)(disabled|is-disabled)(\s|$)/.test(
            typeof element.className === 'string' ? element.className : ''
          ),
        visible: rect.width > 0 && rect.height > 0 &&
          window.getComputedStyle(element).visibility !== 'hidden' &&
          window.getComputedStyle(element).display !== 'none'
      };
    });
    var chosen = sync.findNextCandidate(candidates);
    if (!chosen) return false;
    chosen.element.click();
    scrollToTop();
    return true;
  }

  function syncRange(range) {
    scrollToTop();
    return sync.collectRange({
      readSnapshot: syncSnapshot,
      scrollStep: scrollStep,
      clickNext: clickNextPage,
      visibilityState: function () { return document.visibilityState; },
      onProgress: function (progress) {
        try {
          chrome.runtime.sendMessage({
            type: 'bor:syncProgress',
            progress: progress
          });
        } catch (ignore) {
          // Kemajuan hanya tampilan, kegagalannya tidak menghentikan sinkron.
        }
      }
    }, range, {}).then(function (result) {
      return {
        ok: true,
        parserVersion: parser.PARSER_VERSION,
        orders: result.orders,
        stats: result.stats
      };
    });
  }

  /*
   * Ekspor struktur DOM tersanitasi untuk mengunci selector dan
   * mendiagnosis bentuk sel item. Logikanya di dom-export.js:
   * mulai dari grup baris order pertama dan kedua, melewati
   * navigasi dan sidebar, dengan metrik gulir leluhur baris order.
   * Hanya kerangka elemen dan teks jangkar aman yang keluar, data
   * pembeli tidak ikut.
   */
  function exportSanitizedStructure() {
    if (!domExport || !domExport.exportSanitizedStructure) {
      throw new Error('Modul ekspor struktur tidak termuat. ' +
        'Segarkan tab All Orders lalu ulangi.');
    }
    return {
      ok: true,
      exportedAt: new Date().toISOString(),
      url: location.origin + location.pathname,
      structure: domExport.exportSanitizedStructure(document, {
        parser: parser,
        getComputedStyle: function (node) {
          return window.getComputedStyle(node);
        }
      })
    };
  }

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || !message.type) return false;
    if (message.type === 'bor:readOrders') {
      Promise.resolve().then(readOrders)
        .then(sendResponse)
        .catch(function (error) {
          sendResponse({ ok: false, error: String(error && error.message || error) });
        });
      return true;
    }
    if (message.type === 'bor:syncRange') {
      Promise.resolve().then(function () {
        return syncRange(message.range || {});
      })
        .then(sendResponse)
        .catch(function (error) {
          sendResponse({ ok: false, error: String(error && error.message || error) });
        });
      return true;
    }
    if (message.type === 'bor:exportSanitized') {
      try {
        sendResponse(exportSanitizedStructure());
      } catch (error) {
        sendResponse({ ok: false, error: String(error && error.message || error) });
      }
      return false;
    }
    return false;
  });
})();
