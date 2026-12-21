/*
 * Logika inti Pencatat Order BigSeller.
 * Murni dan bisa diuji lokal: jam aktif, rentang tanggal bayar, kunci
 * anti dobel notifikasi, pemrosesan hasil cek, pengiriman bertahap,
 * dan catatan status. Tanpa akses DOM dan tanpa data pembeli.
 * Sejak 0.2.0 baseline diganti saringan tanggal bayar dari pengaturan.
 */
(function (global) {
  'use strict';

  var DEFAULT_SETTINGS = {
    appsScriptUrl: '',
    token: '',
    accountTab: '',
    dateStart: '',
    dateEnd: '',
    intervalMinutes: 5,
    activeStart: '08:00',
    activeEnd: '16:30'
  };

  // Nama tab yang tidak boleh jadi tujuan tulisan profil mana pun.
  // Rekap Semua Akun adalah tab rumus baca saja.
  var RESERVED_TABS = ['rekap semua akun', 'gabungan'];
  var ACCOUNT_TAB_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,49}$/;
  var RANGE_LIMIT_DAYS = 90;
  var SEND_BATCH_SIZE = 50;

  var SEEN_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
  var MONITOR_TAB_NOT_FOUND =
    'Tab pantauan BigSeller All Orders tidak ditemukan. ' +
    'Buka halaman All Orders di Chrome dan pin tab itu, supaya cek ' +
    'berkala membaca order terbaru semua status dari sana.';

  // Tab pantauan adalah tab All Orders, status=all persis. Tab
  // status=new saja tidak cukup lagi sejak 0.2.3: order yang cepat
  // dipacking keluar dari daftar new sebelum sempat tercatat, dan
  // perubahan status order belakangan tidak terlihat dari sana.
  function isAllOrdersUrl(url) {
    return /[?&]status=all(?:[&#]|$)/.test(String(url || ''));
  }

  function pickMonitorTab(tabs) {
    var candidates = (tabs || []).filter(function (tab) {
      return tab && isAllOrdersUrl(tab.url);
    });
    if (!candidates.length) return null;
    candidates.sort(function (a, b) {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return 0;
    });
    return candidates[0];
  }
  var LOG_LIMIT = 50;

  function dedupKey(order, item) {
    return order.orderNoMarketplace + '|' + item.sku;
  }

  function orderKeys(order) {
    return order.items.map(function (item) { return dedupKey(order, item); });
  }

  function allKeys(orders) {
    var keys = [];
    orders.forEach(function (order) {
      orderKeys(order).forEach(function (key) { keys.push(key); });
    });
    return keys;
  }

  function pruneSeen(seen, nowMs) {
    var result = {};
    Object.keys(seen || {}).forEach(function (key) {
      if (nowMs - seen[key] <= SEEN_RETENTION_MS) result[key] = seen[key];
    });
    return result;
  }

  // Jam dinding Asia/Jakarta dari sebuah waktu, tanpa peduli zona
  // waktu perangkat.
  function jakartaMinutes(date) {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(date);
    var hour = 0;
    var minute = 0;
    parts.forEach(function (part) {
      if (part.type === 'hour') hour = parseInt(part.value, 10);
      if (part.type === 'minute') minute = parseInt(part.value, 10);
    });
    return hour * 60 + minute;
  }

  function parseClock(value) {
    var m = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    var hour = parseInt(m[1], 10);
    var minute = parseInt(m[2], 10);
    if (hour > 23 || minute > 59) return null;
    return hour * 60 + minute;
  }

  function isWithinActiveHours(date, settings) {
    var start = parseClock(settings.activeStart);
    var end = parseClock(settings.activeEnd);
    if (start == null || end == null || start >= end) return false;
    var now = jakartaMinutes(date);
    return now >= start && now < end;
  }


  function isValidDateKey(value) {
    var m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    var date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return date.getUTCFullYear() === +m[1] &&
      date.getUTCMonth() === +m[2] - 1 && date.getUTCDate() === +m[3];
  }

  function shiftDateKey(dateKey, days) {
    var parts = dateKey.split('-');
    var date = new Date(Date.UTC(+parts[0], +parts[1] - 1, +parts[2] + days));
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return date.getUTCFullYear() + '-' + pad(date.getUTCMonth() + 1) +
      '-' + pad(date.getUTCDate());
  }

  // Tanggal hari ini menurut Asia/Jakarta, bentuk YYYY-MM-DD.
  function jakartaDateKey(date) {
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date);
    var values = {};
    parts.forEach(function (part) { values[part.type] = part.value; });
    return values.year + '-' + values.month + '-' + values.day;
  }

  /*
   * Rentang efektif pencatatan. Daftar semua order BigSeller hanya
   * memuat 90 hari terakhir, jadi tanggal mulai yang lebih tua
   * dipotong ke batas 90 hari dan diberi peringatan, bukan diam saja.
   */
  function effectiveRange(settings, now) {
    var today = jakartaDateKey(now || new Date());
    var limitStart = shiftDateKey(today, -RANGE_LIMIT_DAYS);
    var start = settings.dateStart || '';
    var end = settings.dateEnd || '';
    var warnings = [];
    var effectiveStart = start;
    if (start && start < limitStart) {
      effectiveStart = limitStart;
      warnings.push(
        'Tanggal mulai ' + start + ' lebih tua dari batas 90 hari daftar ' +
        'semua order BigSeller. Pencatatan hanya mencakup sejak ' +
        limitStart + '. Order lebih tua ada di Order History dan belum ' +
        'didukung versi ini.'
      );
    }
    return {
      start: start,
      end: end,
      effectiveStart: effectiveStart,
      limitStart: limitStart,
      today: today,
      warnings: warnings
    };
  }

  // Tanggal bayar order bentuk YYYY-MM-DD, kosong bila belum dibayar.
  function paidDateKey(order) {
    return order && order.paidAt ? String(order.paidAt).slice(0, 10) : '';
  }

  function isInRange(order, range) {
    var paid = paidDateKey(order);
    if (!paid) return false;
    if (range.effectiveStart && paid < range.effectiveStart) return false;
    if (range.end && paid > range.end) return false;
    return true;
  }

  function filterInRange(orders, range) {
    return (orders || []).filter(function (order) {
      return isInRange(order, range);
    });
  }

  function validateAccountTab(value) {
    var name = String(value || '').trim();
    if (!name) return 'Nama tab akun belum diisi.';
    if (!ACCOUNT_TAB_PATTERN.test(name)) {
      return 'Nama tab akun hanya boleh huruf, angka, spasi, strip, ' +
        'dan garis bawah, maksimal 50 karakter, diawali huruf atau angka.';
    }
    if (RESERVED_TABS.indexOf(name.toLowerCase()) !== -1) {
      return 'Nama tab "' + name + '" terlarang. Tab Rekap Semua Akun adalah ' +
        'tab rumus baca saja, bukan tujuan tulisan.';
    }
    return null;
  }

  function validateSettings(settings) {
    var errors = [];
    if (settings.appsScriptUrl &&
        settings.appsScriptUrl.indexOf('https://script.google.com/') !== 0) {
      errors.push('Alamat Apps Script harus diawali https://script.google.com/');
    }
    var tabError = validateAccountTab(settings.accountTab);
    if (tabError) errors.push(tabError);
    if (!settings.dateStart) {
      errors.push('Tanggal mulai belum diisi. Contoh 2026-12-01 untuk ' +
        'mencatat sejak 1 Desember 2026.');
    } else if (!isValidDateKey(settings.dateStart)) {
      errors.push('Tanggal mulai harus tanggal yang valid.');
    }
    if (settings.dateEnd && !isValidDateKey(settings.dateEnd)) {
      errors.push('Tanggal akhir harus tanggal yang valid atau dikosongkan.');
    }
    if (isValidDateKey(settings.dateStart) && isValidDateKey(settings.dateEnd) &&
        settings.dateStart > settings.dateEnd) {
      errors.push('Tanggal mulai tidak boleh sesudah tanggal akhir.');
    }
    var interval = Number(settings.intervalMinutes);
    if (!interval || interval < 1 || interval > 60) {
      errors.push('Interval cek harus antara 1 dan 60 menit.');
    }
    var start = parseClock(settings.activeStart);
    var end = parseClock(settings.activeEnd);
    if (start == null || end == null) {
      errors.push('Jam aktif harus berbentuk JJ:MM.');
    } else if (start >= end) {
      errors.push('Jam mulai harus lebih awal dari jam selesai.');
    }
    return errors;
  }

  /*
   * Kirim order bertahap supaya satu kiriman tidak terlalu besar.
   * sendBatch(orders, batchIndex, batchCount) mengembalikan Promise
   * ringkasan Apps Script. Kegagalan di tengah jalan menghentikan
   * pengiriman dan error-nya membawa ringkasan sebagian, supaya
   * laporan jujur. Sinkron ulang aman karena Apps Script upsert.
   */
  function sendInBatches(orders, sendBatch, batchSize, onProgress) {
    var size = batchSize || SEND_BATCH_SIZE;
    var batches = [];
    for (var i = 0; i < orders.length; i += size) {
      batches.push(orders.slice(i, i + size));
    }
    var total = {
      ok: true,
      added: 0,
      updated: 0,
      skipped: 0,
      acceptedKeys: [],
      updatedKeys: [],
      warnings: [],
      batchesSent: 0,
      batchesTotal: batches.length
    };

    function step(index) {
      if (index >= batches.length) return Promise.resolve(total);
      return Promise.resolve()
        .then(function () { return sendBatch(batches[index], index, batches.length); })
        .then(function (summary) {
          if (!summary || !summary.ok) {
            throw new Error((summary && summary.error) ||
              'Apps Script tidak menjawab berhasil.');
          }
          total.added += summary.added != null ? summary.added : (summary.accepted || 0);
          total.updated += summary.updated || 0;
          total.skipped += summary.skipped || 0;
          total.acceptedKeys = total.acceptedKeys.concat(summary.acceptedKeys || []);
          total.updatedKeys = total.updatedKeys.concat(
            summary.updatedKeys || summary.duplicateKeys || []
          );
          total.warnings = total.warnings.concat(summary.warnings || []);
          total.batchesSent = index + 1;
          if (onProgress) onProgress(Object.assign({}, total));
          return step(index + 1);
        })
        .catch(function (error) {
          error.partialSummary = Object.assign({}, total);
          throw error;
        });
    }
    return step(0);
  }

  /*
   * Proses satu hasil baca jendela awal All Orders.
   * state: { seen: {kunci: waktuMs} } hanya untuk anti dobel
   * notifikasi. Semua order dalam rentang tanggal bayar dikirim
   * upsert setiap cek, supaya perubahan status order belakangan
   * ikut tercatat. Order tanpa tanggal bayar dan order di luar
   * rentang tidak ditulis. Notifikasi hanya untuk order yang belum
   * pernah terlihat lokal dan benar-benar ditambah di Sheet, bukan
   * untuk perubahan status order lama.
   * send(orders) mengembalikan Promise ringkasan Apps Script.
   */
  function processOrders(state, orders, send, nowMs, settings, skippedOrders) {
    var seen = pruneSeen(state.seen || {}, nowMs);
    var range = effectiveRange(settings || {}, new Date(nowMs));
    var inRange = filterInRange(orders, range);
    var outOfRange = orders.length - inRange.length;
    // Order tidak lengkap dilewati parser dan dilaporkan di sini.
    // Order lengkap tetap dicatat, satu order aneh tidak menghentikan
    // pencatatan semua order.
    var skipped = skippedOrders || [];
    var skippedNote = skipped.length
      ? ' ' + skipped.length + ' order dilewati karena tidak lengkap: ' +
        skipped.slice(0, 5).map(function (entry) {
          return entry.orderNoMarketplace || 'tanpa nomor';
        }).join(', ') + (skipped.length > 5 ? ', dan lainnya' : '') + '.'
      : '';

    var unseenOrders = inRange.filter(function (order) {
      return orderKeys(order).some(function (key) { return !(key in seen); });
    });

    if (!inRange.length) {
      return Promise.resolve({
        outcome: 'no-new',
        seen: seen,
        newOrders: [],
        recordedOrders: [],
        inRangeCount: 0,
        outOfRangeCount: outOfRange,
        skippedCount: skipped.length,
        skippedOrders: skipped,
        rangeWarnings: range.warnings,
        message: 'Tidak ada order All Orders dalam rentang tanggal.' +
          skippedNote
      });
    }

    return Promise.resolve()
      .then(function () { return send(inRange); })
      .then(function (summary) {
        if (!summary || !summary.ok) {
          throw new Error((summary && summary.error) ||
            'Apps Script tidak menjawab berhasil.');
        }
        var acceptedKeys = summary.acceptedKeys || [];
        var updatedKeys = summary.updatedKeys || summary.duplicateKeys || [];
        var settled = acceptedKeys.concat(updatedKeys);
        if (!settled.length) settled = allKeys(inRange);
        settled.forEach(function (key) { seen[key] = nowMs; });

        var added = summary.added != null ? summary.added : (summary.accepted || 0);
        var recordedOrders = unseenOrders.filter(function (order) {
          return orderKeys(order).some(function (key) {
            return acceptedKeys.indexOf(key) !== -1;
          });
        });
        if (!acceptedKeys.length && added > 0) recordedOrders = unseenOrders;

        var message;
        if (added > 0) {
          message = added + ' baris order baru tercatat' +
            (summary.updated
              ? ', ' + summary.updated + ' baris diperbarui.'
              : '.');
        } else if (summary.updated) {
          message = 'Tidak ada order baru. ' + summary.updated +
            ' baris diperbarui statusnya.';
        } else {
          message = 'Tidak ada order baru.';
        }

        return {
          outcome: added > 0 ? 'recorded' : 'updated',
          seen: seen,
          newOrders: unseenOrders,
          recordedOrders: recordedOrders,
          added: added,
          updated: summary.updated || 0,
          inRangeCount: inRange.length,
          outOfRangeCount: outOfRange,
          skippedCount: skipped.length,
          skippedOrders: skipped,
          rangeWarnings: range.warnings,
          warnings: summary.warnings || [],
          message: message + skippedNote
        };
      });
  }

  // Tandai semua kunci order sebagai pernah terlihat, dipakai sesudah
  // sinkron rentang supaya order lama tidak dinotifikasi mode pantau.
  function markSeen(seen, orders, nowMs) {
    var next = pruneSeen(seen || {}, nowMs);
    allKeys(orders).forEach(function (key) { next[key] = nowMs; });
    return next;
  }

  /*
   * Periksa versi parser yang dilaporkan content script terhadap
   * versi manifest. Tab All Orders yang dibuka sebelum update
   * extension tetap menjalankan content script lama, jadi hasil
   * bacanya bisa memakai parser lama tanpa terlihat. Bila versi
   * berbeda atau tidak dilaporkan, kembalikan pesan yang menyuruh
   * menyegarkan tab; pemanggil berhenti sebelum mencatat apa pun.
   * Mengembalikan null bila versi cocok.
   */
  function parserVersionError(reportedVersion, manifestVersion) {
    if (reportedVersion && manifestVersion &&
        reportedVersion === manifestVersion) return null;
    return 'Tab All Orders masih menjalankan parser versi ' +
      (reportedVersion || 'lama') + ', sedangkan extension versi ' +
      (manifestVersion || 'baru') + '. Segarkan tab All Orders, ' +
      'lalu ulangi. Tidak ada yang dicatat dari bacaan ini.';
  }

  function appendLog(log, entry) {
    var next = (log || []).concat([entry]);
    if (next.length > LOG_LIMIT) next = next.slice(next.length - LOG_LIMIT);
    return next;
  }

  function notificationText(order) {
    var items = order.items.map(function (item) {
      return item.sku + ' x' + item.qty;
    }).join(', ');
    return order.store + ': ' + items;
  }

  var api = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    SEEN_RETENTION_MS: SEEN_RETENTION_MS,
    LOG_LIMIT: LOG_LIMIT,
    dedupKey: dedupKey,
    orderKeys: orderKeys,
    allKeys: allKeys,
    pruneSeen: pruneSeen,
    jakartaMinutes: jakartaMinutes,
    parseClock: parseClock,
    isWithinActiveHours: isWithinActiveHours,
    validateSettings: validateSettings,
    validateAccountTab: validateAccountTab,
    isValidDateKey: isValidDateKey,
    shiftDateKey: shiftDateKey,
    jakartaDateKey: jakartaDateKey,
    effectiveRange: effectiveRange,
    paidDateKey: paidDateKey,
    isInRange: isInRange,
    filterInRange: filterInRange,
    sendInBatches: sendInBatches,
    processOrders: processOrders,
    markSeen: markSeen,
    RANGE_LIMIT_DAYS: RANGE_LIMIT_DAYS,
    SEND_BATCH_SIZE: SEND_BATCH_SIZE,
    appendLog: appendLog,
    parserVersionError: parserVersionError,
    notificationText: notificationText,
    MONITOR_TAB_NOT_FOUND: MONITOR_TAB_NOT_FOUND,
    isAllOrdersUrl: isAllOrdersUrl,
    pickMonitorTab: pickMonitorTab
  };

  global.BOR_CORE = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof self !== 'undefined' ? self : this);
