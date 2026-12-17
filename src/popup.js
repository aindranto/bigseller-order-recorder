(function () {
  'use strict';

  var accountTab = document.getElementById('accountTab');
  var dateRange = document.getElementById('dateRange');
  var lastCheck = document.getElementById('lastCheck');
  var readCount = document.getElementById('readCount');
  var recordedCount = document.getElementById('recordedCount');
  var message = document.getElementById('message');
  var warning = document.getElementById('warning');
  var withoutReload = document.getElementById('withoutReload');
  var syncRunning = document.getElementById('syncRunning');
  var checkNow = document.getElementById('checkNow');
  var syncNow = document.getElementById('syncNow');

  function formatTime(iso) {
    if (!iso) return 'Belum ada';
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).format(new Date(iso)) + ' WIB';
  }

  function renderSettings(settings) {
    if (!settings) return;
    accountTab.textContent = settings.accountTab || 'Belum diatur';
    dateRange.textContent = settings.dateStart
      ? settings.dateStart + ' sampai ' + (settings.dateEnd || 'terbaru')
      : 'Belum diatur';
  }

  function render(status) {
    if (!status) {
      message.textContent = 'Belum ada cek. Isi pengaturan, buka dan pin tab BigSeller All Orders, lalu tekan Cek sekarang.';
      return;
    }
    lastCheck.textContent = formatTime(status.lastCheckAt);
    var count = status.ordersCount != null ? status.ordersCount : status.newOrdersCount;
    readCount.textContent = count == null ? '-' : String(count);
    recordedCount.textContent = status.addedCount == null
      ? '-'
      : status.addedCount + ' / ' + (status.updatedCount || 0);
    message.textContent = status.error || status.message || '';
    message.className = 'message' + (status.error ? ' error' : '');
    // Popup hanya ringkasan. Rincian peringatan dan order dilewati
    // tampil lengkap di halaman Pengaturan.
    var warningCount = (status.warnings || []).length +
      (status.rangeWarnings || []).length;
    var notes = [];
    if (warningCount) notes.push(warningCount + ' peringatan');
    if (status.skippedCount) {
      notes.push(status.skippedCount + ' order dilewati');
    }
    warning.hidden = !notes.length;
    warning.textContent = notes.length
      ? notes.join(', ') + '. Rincian ada di Pengaturan.'
      : '';
    withoutReload.hidden = !status.withoutReload;
  }

  function renderSync(syncStatus) {
    // Info sinkron disembunyikan dari popup .
    // Status dan hasil lengkapnya tampil di halaman Pengaturan.
    // Popup hanya penanda satu baris saat sinkron berjalan.
    if (!syncStatus) {
      syncRunning.hidden = true;
      return;
    }
    var running = syncStatus.outcome === 'running' ||
      syncStatus.outcome === 'sending';
    var lastAt = Date.parse(
      syncStatus.lastProgressAt || syncStatus.startedAt || ''
    );
    var stale = running && lastAt && Date.now() - lastAt >= 90000;
    syncNow.disabled = running && !stale;
    syncRunning.hidden = !(running && !stale);
  }

  function loadAll() {
    chrome.storage.local.get(['status', 'syncStatus', 'settings'])
      .then(function (data) {
        renderSettings(data.settings || null);
        render(data.status || null);
        renderSync(data.syncStatus || null);
      });
  }

  checkNow.addEventListener('click', function () {
    checkNow.disabled = true;
    message.className = 'message';
    message.textContent = 'Sedang memeriksa tab BigSeller.';
    chrome.runtime.sendMessage({ type: 'bor:manualCheck' })
      .then(function (status) { render(status); })
      .catch(function (error) {
        message.className = 'message error';
        message.textContent = String(error && error.message || error);
      })
      .finally(function () { checkNow.disabled = false; loadAll(); });
  });

  syncNow.addEventListener('click', function () {
    var confirmed = window.confirm(
      'Sinkron rentang sekarang? Extension membaca halaman semua order ' +
      'di tab khusus yang akan ditampilkan, menggulir daftar, dan mengklik Next Page bila perlu. Biarkan tab itu terlihat sampai selesai. ' +
      'Order dalam rentang tanggal dicatat atau diperbarui di tab akun. ' +
      'Tidak ada tombol order yang diklik.'
    );
    if (!confirmed) return;
    syncNow.disabled = true;
    syncRunning.hidden = false;
    chrome.runtime.sendMessage({ type: 'bor:syncRange' })
      .then(function (syncStatus) { renderSync(syncStatus); })
      .catch(function (error) {
        syncRunning.hidden = false;
        syncRunning.textContent = 'Sinkron rentang gagal dimulai. ' +
          'Rincian ada di Pengaturan.';
      })
      .finally(function () { syncNow.disabled = false; loadAll(); });
  });

  document.getElementById('openOptions').addEventListener('click', function () {
    chrome.runtime.openOptionsPage();
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local') return;
    if (changes.syncStatus) renderSync(changes.syncStatus.newValue || null);
    if (changes.status) render(changes.status.newValue || null);
    if (changes.settings) renderSettings(changes.settings.newValue || null);
  });

  loadAll();
})();
