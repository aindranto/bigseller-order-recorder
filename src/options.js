(function () {
  'use strict';

  var core = self.BOR_CORE;
  var fields = {
    accountTab: document.getElementById('accountTab'),
    dateStart: document.getElementById('dateStart'),
    dateEnd: document.getElementById('dateEnd'),
    appsScriptUrl: document.getElementById('appsScriptUrl'),
    token: document.getElementById('token'),
    intervalMinutes: document.getElementById('intervalMinutes'),
    activeStart: document.getElementById('activeStart'),
    activeEnd: document.getElementById('activeEnd')
  };
  var settingsMessage = document.getElementById('settingsMessage');
  var rangeWarning = document.getElementById('rangeWarning');
  var syncMessage = document.getElementById('syncMessage');
  var syncState = document.getElementById('syncState');
  var checkDetail = document.getElementById('checkDetail');
  var syncButton = document.getElementById('syncRange');
  var exportMessage = document.getElementById('exportMessage');

  function show(element, text, isError) {
    element.textContent = text;
    element.className = 'message' + (isError ? ' error' : '');
  }

  function readForm() {
    return {
      accountTab: fields.accountTab.value.trim(),
      dateStart: fields.dateStart.value,
      dateEnd: fields.dateEnd.value,
      appsScriptUrl: fields.appsScriptUrl.value.trim(),
      token: fields.token.value.trim(),
      intervalMinutes: Number(fields.intervalMinutes.value),
      activeStart: fields.activeStart.value,
      activeEnd: fields.activeEnd.value
    };
  }

  function fillForm(settings) {
    fields.accountTab.value = settings.accountTab || '';
    fields.dateStart.value = settings.dateStart || '';
    fields.dateEnd.value = settings.dateEnd || '';
    fields.appsScriptUrl.value = settings.appsScriptUrl || '';
    fields.token.value = settings.token || '';
    fields.intervalMinutes.value = settings.intervalMinutes;
    fields.activeStart.value = settings.activeStart;
    fields.activeEnd.value = settings.activeEnd;
    updateRangeWarning();
  }

  function updateRangeWarning() {
    var range = core.effectiveRange(readForm(), new Date());
    rangeWarning.hidden = !range.warnings.length;
    rangeWarning.textContent = range.warnings.join(' ');
  }

  fields.dateStart.addEventListener('change', updateRangeWarning);
  fields.dateEnd.addEventListener('change', updateRangeWarning);

  function save() {
    var settings = readForm();
    var errors = core.validateSettings(settings);
    if (errors.length) {
      show(settingsMessage, errors.join(' '), true);
      return Promise.resolve(false);
    }
    return chrome.storage.local.set({ settings: settings })
      .then(function () {
        return chrome.runtime.sendMessage({ type: 'bor:settingsUpdated' });
      })
      .then(function () {
        var range = core.effectiveRange(settings, new Date());
        show(settingsMessage,
          'Pengaturan tersimpan. Tab akun ' + settings.accountTab +
          ', rentang ' + settings.dateStart + ' sampai ' +
          (settings.dateEnd || 'terbaru') + '.' +
          (range.warnings.length ? ' ' + range.warnings.join(' ') : ''),
          false);
        return true;
      })
      .catch(function (error) {
        show(settingsMessage, String(error && error.message || error), true);
        return false;
      });
  }

  document.getElementById('save').addEventListener('click', save);

  document.getElementById('testConnection').addEventListener('click', function () {
    save().then(function (saved) {
      if (!saved) return;
      show(settingsMessage, 'Menguji koneksi ke Apps Script.', false);
      return chrome.runtime.sendMessage({ type: 'bor:testConnection' })
        .then(function (result) {
          if (result && result.ok) {
            show(settingsMessage,
              'Koneksi berhasil. Token diterima Apps Script, tab akun ' +
              (result.sheetName || readForm().accountTab) + ' valid.', false);
          } else {
            show(settingsMessage, (result && result.error) || 'Uji koneksi gagal.', true);
          }
        });
    }).catch(function (error) {
      show(settingsMessage, String(error && error.message || error), true);
    });
  });

  function formatTime(iso) {
    if (!iso) return 'belum pernah';
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).format(new Date(iso)) + ' WIB';
  }

  function renderCheck(status) {
    if (!status) return;
    var parts = [];
    parts.push('Cek terakhir ' + formatTime(status.lastCheckAt) + '.');
    if (status.error) parts.push(status.error);
    else if (status.message) parts.push(status.message);
    (status.rangeWarnings || []).forEach(function (w) { parts.push(w); });
    (status.warnings || []).forEach(function (w) { parts.push(w); });
    if (status.skippedCount) {
      parts.push(status.skippedCount + ' order dilewati: ' +
        (status.skippedOrders || []).map(function (entry) {
          return (entry.orderNoMarketplace || 'tanpa nomor') +
            (entry.reason ? ' (' + entry.reason + ')' : '');
        }).join('; ') + '.');
    }
    show(checkDetail, parts.join(' '), Boolean(status.error));
  }

  function renderSync(syncStatus) {
    if (!syncStatus) return;
    var running = syncStatus.outcome === 'running' ||
      syncStatus.outcome === 'sending';
    var lastAt = Date.parse(
      syncStatus.lastProgressAt || syncStatus.startedAt || ''
    );
    var stale = running && lastAt && Date.now() - lastAt >= 90000;
    syncButton.disabled = running && !stale;
    syncState.textContent = 'Sinkron terakhir: ' + (stale
      ? 'terputus'
      : running
        ? 'berjalan, mulai ' + formatTime(syncStatus.startedAt)
        : formatTime(syncStatus.finishedAt || syncStatus.startedAt)) + '.';
    var text = stale
      ? 'Sinkron sebelumnya terputus sebelum selesai. Ulangi sinkron ' +
        'dan biarkan tab sinkron tetap terlihat.'
      : syncStatus.error || syncStatus.message || '';
    if (syncStatus.skippedCount) {
      text += ' ' + syncStatus.skippedCount + ' order dilewati: ' +
        (syncStatus.skippedOrders || []).map(function (entry) {
          return (entry.orderNoMarketplace || 'tanpa nomor') +
            (entry.reason ? ' (' + entry.reason + ')' : '');
        }).join('; ') + '.';
    }
    if (syncStatus.warnings && syncStatus.warnings.length) {
      text += ' ' + syncStatus.warnings.join(' ');
    }
    show(syncMessage, text, Boolean(stale || syncStatus.error));
  }

  syncButton.addEventListener('click', function () {
    save().then(function (saved) {
      if (!saved) return;
      var settings = readForm();
      var confirmed = window.confirm(
        'Sinkron rentang sekarang ke tab ' + settings.accountTab +
        ', tanggal bayar ' + settings.dateStart + ' sampai ' +
        (settings.dateEnd || 'terbaru') + '? Extension membaca halaman ' +
        'semua order di tab khusus yang akan ditampilkan, menggulir daftar, dan mengklik ' +
        'Next Page bila perlu. Tidak ada tombol order yang diklik.'
      );
      if (!confirmed) return;
      syncButton.disabled = true;
      show(syncMessage, 'Sinkron rentang berjalan di tab khusus status=all.', false);
      return chrome.runtime.sendMessage({ type: 'bor:syncRange' })
        .then(function (syncStatus) { renderSync(syncStatus); })
        .catch(function (error) {
          show(syncMessage, String(error && error.message || error), true);
        })
        .finally(function () { syncButton.disabled = false; });
    }).catch(function (error) {
      show(syncMessage, String(error && error.message || error), true);
    });
  });

  document.getElementById('exportSanitized').addEventListener('click', function () {
    show(exportMessage, 'Mengambil struktur dari tab pantauan.', false);
    chrome.runtime.sendMessage({ type: 'bor:exportSanitized' })
      .then(function (result) {
        if (!result || !result.ok) {
          throw new Error((result && result.error) || 'Ekspor gagal.');
        }
        var content = 'Ekspor struktur DOM tersanitasi\n' +
          'Waktu: ' + result.exportedAt + '\n' +
          'Halaman: ' + result.url + '\n\n' + result.structure + '\n';
        var blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        var link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'struktur-dom-bigseller-tersanitasi.txt';
        link.click();
        URL.revokeObjectURL(link.href);
        show(exportMessage, 'Berkas struktur tersanitasi terunduh.', false);
      })
      .catch(function (error) {
        show(exportMessage, String(error && error.message || error), true);
      });
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local') return;
    if (changes.syncStatus) renderSync(changes.syncStatus.newValue || null);
    if (changes.status) renderCheck(changes.status.newValue || null);
  });

  chrome.storage.local.get(['settings', 'syncStatus', 'status']).then(function (data) {
    fillForm(Object.assign({}, core.DEFAULT_SETTINGS, data.settings || {}));
    renderSync(data.syncStatus || null);
    renderCheck(data.status || null);
  });
})();
