/*
 * Pengumpul sinkron rentang halaman semua order BigSeller.
 *
 * Daftar semua order tervirtualisasi: hanya sebagian baris ada di DOM
 * pada satu waktu, baris lain termuat saat daftar digulir. Paginasi
 * tidak ada di URL, jadi halaman berikutnya hanya bisa dicapai dengan
 * klik tombol Next. Pengguna mengizinkan dua gerakan navigasi itu khusus
 * di tab sinkron: gulir otomatis dan klik Next yang dikenali pasti.
 *
 * Modul ini murni logika pengumpulan dengan adapter yang disuntikkan,
 * supaya bisa diuji lokal dengan DOM tiruan:
 * - readSnapshot(): { counts, orders } hasil baca halaman saat ini.
 *   orders sudah diparse, termasuk order tanpa tanggal bayar.
 * - scrollStep(): menggulir daftar satu tahap, mengembalikan
 *   { atBottom: boolean } dan boleh membawa diagnostik aman
 *   { container, scrollTopBefore, scrollTopAfter, rowCount }.
 * - visibilityState(): opsional, 'visible' atau 'hidden'. Tab
 *   tersembunyi ditunggu sebentar lalu sinkron berhenti sebagai
 *   hasil sebagian dengan pesan jelas, bukan dinyatakan daftar
 *   tidak lengkap.
 * - clickNext(): mengklik tombol Next yang dikenali pasti,
 *   mengembalikan true bila klik terjadi, false bila tombol tidak
 *   dikenali. Tidak pernah menebak klik.
 * - sleep(ms), now(), onProgress(stats): penunjang.
 *
 * Klik elemen order lain tidak ada di modul ini dan tidak boleh
 * ditambahkan. Satu-satunya klik adalah Next lewat adapter, dan
 * adapter wajib memakai findNextCandidate untuk memilih tombolnya.
 */
(function (global) {
  'use strict';

  /*
   * Pilih tombol Next dari daftar kandidat elemen. Kandidat dikenali
   * pasti hanya bila teks atau aria-label-nya persis "Next Page" atau
   * padanan Indonesianya "Halaman Berikutnya",
   * tidak nonaktif, dan terlihat. Teks lain, misalnya "Next" saja,
   * "Pack", atau ikon tanpa label, tidak pernah dipilih. Paginasi
   * tampil terduplikasi di atas dan bawah daftar, jadi kandidat
   * pertama yang lolos dipakai.
   */
  function findNextCandidate(candidates) {
    var list = candidates || [];
    for (var i = 0; i < list.length; i++) {
      var candidate = list[i] || {};
      if (candidate.disabled) continue;
      if (candidate.visible === false) continue;
      var text = String(candidate.text || '').replace(/\s+/g, ' ').trim().toLowerCase();
      var aria = String(candidate.ariaLabel || '').replace(/\s+/g, ' ').trim().toLowerCase();
      var title = String(candidate.title || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (text === 'next page' || aria === 'next page' || title === 'next page' ||
          text === 'halaman berikutnya' || aria === 'halaman berikutnya' ||
          title === 'halaman berikutnya') {
        return candidate;
      }
    }
    return null;
  }

  /*
   * Urutan sasaran gulir dari kandidat wadah leluhur baris order.
   * candidates disusun dari leluhur terdekat (terdalam) ke terluar,
   * tiap kandidat { clientHeight, scrollHeight, overflowY }.
   * windowMetrics bentuknya sama untuk jendela utama. Indeks -1
   * adalah jendela.
   *
   * Bukti lapangan 21 Desember 2026: daftar tervirtualisasi
   * sekitar 15 baris awal dan yang bergulir adalah jendela utama,
   * sedangkan wadah tabel dalam hanya menangani gulir mendatar.
   * Wadah dalam yang overflowY-nya memang auto, scroll, atau
   * overlay tetap didahulukan terdalam dulu. Bila tidak ada wadah
   * dalam seperti itu dan jendela bisa digulir, jendela yang
   * pertama, bukan sasaran terakhir sesudah wadah yang tidak
   * bergerak. Wadah berpotensi lain tetap dicoba bergantian
   * sesudahnya, karena overflow terhitung bisa berbeda dari
   * perilaku virtualizer.
   */
  function scrollTargetOrder(candidates, windowMetrics) {
    var definite = [];
    var potential = [];
    (candidates || []).forEach(function (candidate, index) {
      if (!candidate) return;
      if (!(candidate.scrollHeight > candidate.clientHeight + 40 &&
          candidate.clientHeight > 200)) return;
      if (/^(auto|scroll|overlay)$/i.test(candidate.overflowY || '')) {
        definite.push(index);
      } else {
        potential.push(index);
      }
    });
    var windowScrollable = Boolean(windowMetrics &&
      windowMetrics.scrollHeight > windowMetrics.clientHeight + 40 &&
      windowMetrics.clientHeight > 200);
    if (definite.length) return definite.concat([-1], potential);
    if (windowScrollable) return [-1].concat(potential);
    return potential.concat([-1]);
  }

  function paidDateKey(order) {
    return order && order.paidAt ? String(order.paidAt).slice(0, 10) : '';
  }

  /*
   * Kumpulkan order semua status dari halaman status=all.
   * range: { effectiveStart, end } tanggal bayar YYYY-MM-DD.
   * Berhenti menggulir dan berpindah halaman bila tanggal bayar
   * order terbawah sudah melewati tanggal mulai, karena daftar urut
   * waktu bayar terbaru dulu. Order tanpa tanggal bayar ikut
   * terkumpul lalu disaring keluar di akhir, tidak dicatat.
   */
  function collectRange(adapter, range, options) {
    var opts = options || {};
    var sleep = adapter.sleep || function (ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    };
    var now = adapter.now || function () { return Date.now(); };
    var onProgress = adapter.onProgress || function () {};
    var maxPages = opts.maxPages || 50;
    var maxScrollStepsPerPage = opts.maxScrollStepsPerPage || 200;
    var staleLimit = opts.staleLimit || 4;
    // Batas tanpa baris baru pada satu halaman sebelum sinkron
    // menyerah sebagai hasil sebagian. Dulu hanya 4 langkah gulir
    // sekitar 2,8 detik, terlalu pendek untuk virtualisasi yang
    // lambat memuat baris. Sekarang 18 detik dengan percobaan ulang
    // di posisi yang sama, tetap di dalam batas keseluruhan.
    var staleTimeoutMs = opts.staleTimeoutMs || 18000;
    var hiddenTimeoutMs = opts.hiddenTimeoutMs || 20000;
    var readyTimeoutMs = opts.readyTimeoutMs || 20000;
    var zeroAcceptMs = opts.zeroAcceptMs || 10000;
    var stepDelayMs = opts.stepDelayMs == null ? 700 : opts.stepDelayMs;
    // Batas keras supaya sinkron tidak pernah menggantung: keseluruhan
    // dan tanpa kemajuan. Tab latar bisa ditahan timer-nya browser,
    // jadi tanpa batas ini status Berjalan bisa basi selamanya.
    var overallTimeoutMs = opts.overallTimeoutMs || 180000;
    var noProgressTimeoutMs = opts.noProgressTimeoutMs || 30000;
    var startedAt = now();
    var lastProgressAt = startedAt;
    var lastPhase = 'menunggu daftar termuat';

    var collected = {};
    var collectedOrder = [];
    var stats = {
      pagesRead: 0,
      collectedCount: 0,
      inRangeCount: 0,
      withoutPaidCount: 0,
      totalOnPage: null,
      reachedStart: false,
      listExhausted: false,
      skippedCount: 0,
      skippedOrders: [],
      incomplete: false,
      incompleteReason: '',
      warnings: []
    };
    var lastScrollResult = null;
    var lastRowCount = null;
    var skippedByKey = {};

    function noteProgress() { lastProgressAt = now(); }

    function diagnosticsText() {
      var parts = [];
      if (lastScrollResult) {
        if (lastScrollResult.container) {
          parts.push('wadah gulir ' + lastScrollResult.container);
        }
        if (lastScrollResult.scrollTopBefore != null &&
            lastScrollResult.scrollTopAfter != null) {
          parts.push('posisi gulir ' + lastScrollResult.scrollTopBefore +
            ' ke ' + lastScrollResult.scrollTopAfter);
        }
        parts.push('atBottom ' + (lastScrollResult.atBottom ? 'ya' : 'tidak'));
      }
      if (lastRowCount != null) parts.push('baris DOM ' + lastRowCount);
      return parts.length ? ' Diagnostik: ' + parts.join(', ') + '.' : '';
    }

    // Tandai sinkron tidak lengkap. Hasil yang sudah terkumpul tetap
    // dikembalikan untuk dikirim, karena upsert aman dari dobel;
    // statusnya wajib tetap tidak lengkap dan menyuruh ulangi.
    function markIncomplete(reason) {
      if (!stats.incomplete) {
        stats.incomplete = true;
        stats.incompleteReason = reason;
        stats.warnings.push(
          reason + ' Hasil sebagian yang sudah terkumpul tetap ' +
          'dikirim. Ulangi sinkron untuk melengkapinya, sinkron ' +
          'ulang aman, baris tidak dobel.'
        );
      }
    }

    function tabHidden() {
      return Boolean(adapter.visibilityState) &&
        adapter.visibilityState() === 'hidden';
    }

    /*
     * Tunggu tab sinkron terlihat lagi. Virtualizer yang bergantung
     * pada render berhenti memuat baris di tab tersembunyi, jadi
     * menggulir terus di sana hanya membuang waktu dan menghasilkan
     * tuduhan daftar tidak lengkap yang salah. Mengembalikan true
     * bila tab terlihat, false bila tetap tersembunyi melewati
     * hiddenTimeoutMs atau batas keseluruhan.
     */
    function waitVisible() {
      if (!tabHidden()) return Promise.resolve(true);
      var start = now();
      function attempt() {
        if (!tabHidden()) return Promise.resolve(true);
        if (now() - start >= hiddenTimeoutMs ||
            now() - startedAt >= overallTimeoutMs) {
          return Promise.resolve(false);
        }
        return sleep(1000).then(attempt);
      }
      return attempt();
    }

    function hiddenReason() {
      return 'Tab sinkron tidak terlihat selama sinkron berjalan, ' +
        'jadi daftar berhenti memuat baris baru. Biarkan tab ' +
        'sinkron tetap terlihat sampai sinkron selesai, lalu ulangi.';
    }

    function checkDeadlines(phase) {
      lastPhase = phase || lastPhase;
      var elapsed = now() - startedAt;
      if (elapsed >= overallTimeoutMs) {
        throw new Error(
          'Sinkron berhenti karena melewati batas waktu ' +
          Math.round(overallTimeoutMs / 1000) + ' detik pada tahap ' +
          lastPhase + '. Terkumpul ' + stats.collectedCount +
          ' order. Pastikan tab sinkron tetap ' +
          'terlihat selama sinkron, lalu ulangi. Sinkron ulang aman, ' +
          'baris tidak dobel.'
        );
      }
      if (now() - lastProgressAt >= noProgressTimeoutMs) {
        throw new Error(
          'Sinkron berhenti karena tidak ada kemajuan selama ' +
          Math.round(noProgressTimeoutMs / 1000) + ' detik pada tahap ' +
          lastPhase + '. Terkumpul ' + stats.collectedCount +
          ' order. Tab sinkron mungkin tertutup, ' +
          'tidak terlihat, atau daftar tidak memuat baris baru. ' +
          'Ulangi sinkron dan biarkan tabnya terlihat.'
        );
      }
    }

    function addSkipped(skipped) {
      (skipped || []).forEach(function (entry) {
        var key = entry.orderNoBigSeller || entry.orderNoMarketplace ||
          entry.reason;
        if (!key || skippedByKey[key]) return;
        // Order dilewati di luar rentang tidak dilaporkan. Tanggal
        // bayar tidak terbaca tetap dilaporkan supaya terlihat.
        var paid = entry.paidAt ? String(entry.paidAt).slice(0, 10) : '';
        if (paid && range.effectiveStart && paid < range.effectiveStart) return;
        if (paid && range.end && paid > range.end) return;
        skippedByKey[key] = true;
        stats.skippedOrders.push(entry);
      });
      stats.skippedCount = stats.skippedOrders.length;
    }

    function addOrders(orders) {
      var added = 0;
      (orders || []).forEach(function (order) {
        var key = order.orderNoBigSeller || order.orderNoMarketplace;
        if (!key || collected[key]) return;
        collected[key] = order;
        collectedOrder.push(order);
        added += 1;
      });
      stats.collectedCount = collectedOrder.length;
      if (added > 0) noteProgress();
      return added;
    }

    function oldestPaidKey() {
      var oldest = '';
      collectedOrder.forEach(function (order) {
        var paid = paidDateKey(order);
        if (paid && (!oldest || paid < oldest)) oldest = paid;
      });
      return oldest;
    }

    function passedStart() {
      var oldest = oldestPaidKey();
      return Boolean(oldest && range.effectiveStart && oldest < range.effectiveStart);
    }

    function progress(phase) {
      lastPhase = phase;
      onProgress({
        phase: phase,
        pagesRead: stats.pagesRead,
        collectedCount: stats.collectedCount,
        skippedCount: stats.skippedCount,
        totalOnPage: stats.totalOnPage
      });
    }

    /*
     * Tunggu daftar termuat dan stabil sebelum mulai. Keadaan kosong
     * sesaat tidak diterima. Bila total paginasi tetap 0 sesudah
     * zeroAcceptMs dan tidak ada blok order, daftar dianggap memang
     * kosong.
     */
    function waitReady() {
      var start = now();
      var previousSignature = null;
      function attempt() {
        checkDeadlines('menunggu daftar termuat');
        var snapshot = adapter.readSnapshot();
        addSkipped(snapshot.skipped);
        var counts = snapshot.counts || {};
        var pagination = counts.pagination || null;
        var signature = JSON.stringify(pagination) + '|' +
          (snapshot.orders || []).map(function (order) {
            return order.orderNoBigSeller;
          }).join(',');

        if (snapshot.orders.length &&
            (!pagination || pagination.total > 0)) {
          // Order terbaca dan signature sama dua kali berurutan
          // berarti daftar sudah termuat, walau teks paginasi tidak
          // terbaca, misalnya bahasa antarmuka berubah. Paginasi
          // tetap dipakai bila terbaca untuk tahu halaman berikutnya.
          if (signature === previousSignature) return Promise.resolve(snapshot);
          previousSignature = signature;
        } else if (pagination && pagination.total === 0 &&
            !snapshot.orders.length && now() - start >= zeroAcceptMs) {
          return Promise.resolve(snapshot);
        } else {
          previousSignature = null;
        }

        if (now() - start >= readyTimeoutMs) {
          throw new Error(
            'Daftar semua order tidak stabil dalam ' +
            Math.round(readyTimeoutMs / 1000) +
            ' detik. Sesi BigSeller mungkin habis, halaman belum termuat, ' +
            'atau bahasa dan tampilan antarmuka berubah sehingga daftar ' +
            'tidak terbaca. Sinkron dibatalkan.'
          );
        }
        return sleep(1000).then(attempt);
      }
      return attempt();
    }

    function readPage(firstSnapshot) {
      var pagination = (firstSnapshot.counts || {}).pagination || null;
      var expectedOnPage = pagination
        ? pagination.end - pagination.start + 1
        : null;
      var pageKeys = {};
      var staleSteps = 0;
      var steps = 0;
      var lastGainAt = now();

      function notePageOrders(orders) {
        var added = 0;
        (orders || []).forEach(function (order) {
          var key = order.orderNoBigSeller || order.orderNoMarketplace;
          if (key && !pageKeys[key]) {
            pageKeys[key] = true;
            added += 1;
          }
        });
        return added;
      }

      function pageDone() {
        if (passedStart()) return true;
        if (expectedOnPage != null &&
            Object.keys(pageKeys).length >= expectedOnPage) return true;
        return false;
      }

      function step(snapshot) {
        checkDeadlines('membaca halaman ' + (stats.pagesRead + 1));
        if (snapshot.diagnostics &&
            snapshot.diagnostics.rowCount != null) {
          lastRowCount = snapshot.diagnostics.rowCount;
        }
        addSkipped(snapshot.skipped);
        addOrders(snapshot.orders);
        var newOnPage = notePageOrders(snapshot.orders);
        if (newOnPage > 0 && steps > 0) lastGainAt = now();
        progress('reading');
        if (pageDone()) return Promise.resolve(snapshot);
        if (steps >= maxScrollStepsPerPage) {
          markIncomplete(
            'Pengguliran halaman ' + (stats.pagesRead + 1) +
            ' tidak kunjung mencapai akhir daftar sesudah ' + steps +
            ' tahap gulir, terbaca ' + Object.keys(pageKeys).length +
            (expectedOnPage != null ? ' dari ' + expectedOnPage : '') +
            ' order.' + diagnosticsText()
          );
          return Promise.resolve(snapshot);
        }
        return waitVisible().then(function (visible) {
          if (!visible) {
            markIncomplete(hiddenReason() + diagnosticsText());
            return snapshot;
          }
          steps += 1;
          var scrollResult = adapter.scrollStep() || {};
          lastScrollResult = scrollResult;
          if (scrollResult.rowCount != null) {
            lastRowCount = scrollResult.rowCount;
          }
          return sleep(stepDelayMs).then(function () {
            checkDeadlines('menggulir halaman ' + (stats.pagesRead + 1));
            var next = adapter.readSnapshot();
            if (next.diagnostics && next.diagnostics.rowCount != null) {
              lastRowCount = next.diagnostics.rowCount;
            }
            addSkipped(next.skipped);
            var before = Object.keys(pageKeys).length;
            addOrders(next.orders);
            notePageOrders(next.orders);
            var gained = Object.keys(pageKeys).length - before;
            if (gained > 0) {
              staleSteps = 0;
              lastGainAt = now();
            } else {
              staleSteps += 1;
            }
            progress('reading');
            if (pageDone()) return next;
            if (scrollResult.atBottom && staleSteps >= 2 &&
                expectedOnPage == null) return next;
            // Menyerah hanya sesudah staleTimeoutMs tanpa baris
            // baru, bukan sesudah beberapa langkah saja. Selama
            // menunggu, guliran diulang di posisi yang sama dan
            // bergantian wadah, jadi virtualisasi lambat tetap
            // punya kesempatan memuat baris. staleLimit tetap
            // syarat langkah minimal supaya batas waktu yang sangat
            // pendek di uji tidak menyerah pada langkah pertama.
            var staleForMs = now() - lastGainAt;
            if (staleSteps >= staleLimit && staleForMs >= staleTimeoutMs) {
              if (expectedOnPage != null &&
                  Object.keys(pageKeys).length < expectedOnPage &&
                  !passedStart()) {
                markIncomplete(
                  'Halaman ' + (stats.pagesRead + 1) + ' hanya terbaca ' +
                  Object.keys(pageKeys).length + ' dari ' + expectedOnPage +
                  ' order dan guliran tidak memunculkan baris baru ' +
                  'selama ' + Math.round(staleTimeoutMs / 1000) +
                  ' detik. Sinkron dinyatakan tidak lengkap.' +
                  diagnosticsText()
                );
              }
              return next;
            }
            return step(next);
          });
        });
      }

      return step(firstSnapshot).then(function (snapshot) {
        noteProgress();
        stats.pagesRead += 1;
        stats.totalOnPage = pagination ? pagination.total : null;
        return snapshot;
      });
    }

    function waitNextPage(previousStart) {
      var start = now();
      function attempt() {
        checkDeadlines('menunggu halaman berikutnya');
        var snapshot = adapter.readSnapshot();
        addSkipped(snapshot.skipped);
        var pagination = (snapshot.counts || {}).pagination || null;
        if (pagination && pagination.start !== previousStart &&
            snapshot.orders.length) {
          return Promise.resolve(snapshot);
        }
        if (now() - start >= readyTimeoutMs) {
          throw new Error(
            'Halaman berikutnya tidak termuat sesudah klik Next. ' +
            'Sinkron dibatalkan.'
          );
        }
        return sleep(1000).then(attempt);
      }
      return attempt();
    }

    function run() {
      return waitReady().then(function (firstSnapshot) {
        var pagination = (firstSnapshot.counts || {}).pagination || null;
        if (pagination && pagination.total === 0) {
          stats.listExhausted = true;
          stats.reachedStart = true;
          return finish();
        }
        // Paginasi tidak terbaca tetapi order tampil: baca halaman
        // ini sebisanya. Tanpa paginasi, halaman berikutnya tidak
        // bisa dipastikan, jadi sinkron berhenti sesudah halaman ini.
        return readPages(firstSnapshot);
      });
    }

    function readPages(snapshot) {
      return readPage(snapshot).then(function (lastSnapshot) {
        var pagination = (lastSnapshot.counts || {}).pagination ||
          (snapshot.counts || {}).pagination || null;
        stats.reachedStart = passedStart();
        if (stats.incomplete) return finish();
        var hasNextPage = pagination && pagination.end < pagination.total;
        if (!hasNextPage) {
          stats.listExhausted = true;
          return finish();
        }
        if (stats.reachedStart) return finish();
        if (stats.pagesRead >= maxPages) {
          markIncomplete(
            'Sinkron mencapai batas ' + maxPages + ' halaman sebelum ' +
            'tanggal mulai tercapai. Persempit rentang tanggal lalu ulangi.'
          );
          return finish();
        }
        progress('next-page');
        var clicked = adapter.clickNext();
        if (!clicked) {
          markIncomplete(
            'Tombol Next Page tidak dikenali dengan pasti, jadi tidak ada ' +
            'klik yang dilakukan. Sinkron berhenti di halaman ' +
            stats.pagesRead + '. Persempit rentang tanggal supaya cukup ' +
            'di halaman yang terbaca, atau laporkan bentuk tombol ' +
            'paginasinya untuk diperbaiki.'
          );
          return finish();
        }
        return waitNextPage(pagination.start).then(readPages);
      });
    }

    function finish() {
      var inRange = collectedOrder.filter(function (order) {
        var paid = paidDateKey(order);
        if (!paid) return false;
        if (range.effectiveStart && paid < range.effectiveStart) return false;
        if (range.end && paid > range.end) return false;
        return true;
      });
      stats.inRangeCount = inRange.length;
      stats.withoutPaidCount = collectedOrder.filter(function (order) {
        return !paidDateKey(order);
      }).length;
      if (!stats.reachedStart) stats.reachedStart = passedStart();
      progress('collected');
      return { orders: inRange, collected: collectedOrder, stats: stats };
    }

    // readSnapshot bisa melempar sinkron pada pembacaan pertama.
    // Bungkus jadi penolakan Promise supaya pemanggil selalu menerima
    // jawaban, tidak menggantung menunggu pesan yang tidak terkirim.
    try {
      return run().catch(function (error) {
        // Kegagalan sesudah ada order terkumpul, misalnya batas
        // waktu atau tanpa kemajuan, tidak membuang hasil sebagian:
        // order terkumpul dikirim bertanda tidak lengkap. Kegagalan
        // sebelum apa pun terkumpul tetap error seperti semula.
        if (collectedOrder.length) {
          markIncomplete(
            String(error && error.message || error) + diagnosticsText()
          );
          return finish();
        }
        throw error;
      });
    } catch (error) {
      return Promise.reject(error);
    }
  }


  /*
   * Kumpulkan jendela awal All Orders untuk cek berkala. Cukup order
   * terbaru semua status untuk menangkap order segar dan perubahan
   * status belakangan, bukan seluruh rentang seperti sinkron.
   * Gulir terbatas mengumpulkan baris tervirtualisasi. Tidak ada
   * klik Next di mode ini. Batas keseluruhan dan tanpa kemajuan
   * menjaga cek tidak menggantung; bila batas tercapai sesudah ada
   * order terkumpul, hasil sebagian dikembalikan dengan tanda
   * partial, bukan membatalkan cek. Tab latar yang timer-nya
   * ditahan browser tetap memberi order jendela pertama yang sudah
   * ada di DOM.
   */
  function collectRecent(adapter, options) {
    var opts = options || {};
    var sleep = adapter.sleep || function (ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    };
    var now = adapter.now || function () { return Date.now(); };
    var maxOrders = opts.maxOrders || 50;
    var maxScrollSteps = opts.maxScrollSteps || 30;
    var staleLimit = opts.staleLimit || 3;
    var readyTimeoutMs = opts.readyTimeoutMs || 20000;
    var zeroAcceptMs = opts.zeroAcceptMs || 10000;
    var stepDelayMs = opts.stepDelayMs == null ? 500 : opts.stepDelayMs;
    var overallTimeoutMs = opts.overallTimeoutMs || 60000;
    var noProgressTimeoutMs = opts.noProgressTimeoutMs || 20000;
    var startedAt = now();
    var lastProgressAt = startedAt;

    var collected = {};
    var collectedOrder = [];
    var skippedByKey = {};
    var skippedOrders = [];
    var stats = {
      collectedCount: 0,
      totalOnPage: null,
      scrollSteps: 0,
      partial: false,
      skippedCount: 0
    };

    function addSkipped(skipped) {
      (skipped || []).forEach(function (entry) {
        var key = entry.orderNoBigSeller || entry.orderNoMarketplace ||
          entry.reason;
        if (!key || skippedByKey[key]) return;
        skippedByKey[key] = true;
        skippedOrders.push(entry);
      });
      stats.skippedCount = skippedOrders.length;
    }

    function addOrders(orders) {
      var added = 0;
      (orders || []).forEach(function (order) {
        if (collectedOrder.length >= maxOrders) return;
        var key = order.orderNoBigSeller || order.orderNoMarketplace;
        if (!key || collected[key]) return;
        collected[key] = order;
        collectedOrder.push(order);
        added += 1;
      });
      stats.collectedCount = collectedOrder.length;
      if (added > 0) lastProgressAt = now();
      return added;
    }

    function deadlineHit() {
      return now() - startedAt >= overallTimeoutMs ||
        now() - lastProgressAt >= noProgressTimeoutMs;
    }

    function finish(partial) {
      stats.partial = Boolean(partial);
      return {
        orders: collectedOrder,
        skipped: skippedOrders,
        stats: stats
      };
    }

    function waitReady() {
      var start = now();
      var previousSignature = null;
      function attempt() {
        var snapshot = adapter.readSnapshot();
        addSkipped(snapshot.skipped);
        var pagination = (snapshot.counts || {}).pagination || null;
        if (pagination) stats.totalOnPage = pagination.total;
        var signature = JSON.stringify(pagination) + '|' +
          (snapshot.orders || []).map(function (order) {
            return order.orderNoBigSeller;
          }).join(',');

        if (snapshot.orders.length &&
            (!pagination || pagination.total > 0)) {
          // Sama seperti sinkron rentang: order terbaca dengan
          // signature berulang berarti daftar termuat, teks paginasi
          // yang tidak terbaca tidak lagi membatalkan cek.
          if (signature === previousSignature) {
            return Promise.resolve(snapshot);
          }
          previousSignature = signature;
        } else if (pagination && pagination.total === 0 &&
            !snapshot.orders.length && now() - start >= zeroAcceptMs) {
          return Promise.resolve(snapshot);
        } else {
          previousSignature = null;
        }

        if (now() - start >= readyTimeoutMs || deadlineHit()) {
          throw new Error(
            'Daftar All Orders tidak stabil dalam ' +
            Math.round(readyTimeoutMs / 1000) +
            ' detik. Sesi BigSeller mungkin habis, halaman belum termuat, ' +
            'atau bahasa dan tampilan antarmuka berubah sehingga daftar ' +
            'tidak terbaca. Cek dibatalkan.'
          );
        }
        return sleep(1000).then(attempt);
      }
      return attempt();
    }

    function step(snapshot, staleSteps) {
      addSkipped(snapshot.skipped);
      addOrders(snapshot.orders);
      if (collectedOrder.length >= maxOrders) return finish(false);
      if (stats.totalOnPage != null &&
          collectedOrder.length >= stats.totalOnPage) {
        return finish(false);
      }
      if (stats.scrollSteps >= maxScrollSteps) return finish(true);
      if (deadlineHit()) return finish(true);

      stats.scrollSteps += 1;
      var scrollResult = adapter.scrollStep() || {};
      return sleep(stepDelayMs).then(function () {
        var next = adapter.readSnapshot();
        addSkipped(next.skipped);
        var gained = addOrders(next.orders);
        if (collectedOrder.length >= maxOrders) return finish(false);
        var stale = gained > 0 ? 0 : staleSteps + 1;
        if (scrollResult.atBottom && stale >= 2) return finish(false);
        if (stale >= staleLimit) return finish(true);
        if (deadlineHit()) return finish(true);
        return step(next, stale);
      });
    }

    try {
      return waitReady().then(function (snapshot) {
        var pagination = (snapshot.counts || {}).pagination || null;
        if (pagination && pagination.total === 0) return finish(false);
        return step(snapshot, 0);
      });
    } catch (error) {
      return Promise.reject(error);
    }
  }

  var api = {
    findNextCandidate: findNextCandidate,
    scrollTargetOrder: scrollTargetOrder,
    collectRange: collectRange,
    collectRecent: collectRecent
  };

  global.BOR_SYNC = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof self !== 'undefined' ? self : this);
