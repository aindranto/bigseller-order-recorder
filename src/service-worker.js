/*
 * Service worker Pencatat Order BigSeller.
 * Jadwal cek All Orders, sinkron rentang manual, tab pantauan dan tab
 * sinkron, anti dobel notifikasi, kirim bertahap ke Apps Script,
 * notifikasi, dan status. Klik ke halaman BigSeller hanya Next Page
 * di tab sinkron, dilakukan content script dengan pengaman pasti.
 */
importScripts('core.js');

(function () {
  'use strict';

  var core = self.BOR_CORE;
  var ALARM_NAME = 'bor-check';
  var ORDER_URL_PATTERN = 'https://www.bigseller.com/web/order/index.htm*';
  var ALL_ORDERS_URL = 'https://www.bigseller.com/web/order/index.htm?status=all';
  var running = false;
  // Kemajuan sinkron terakhir, untuk penjaga tanpa kemajuan dan
  // pembersihan status Berjalan yang basi.
  var syncProgressAt = 0;
  var syncTabId = null;

  function storageGet(keys) {
    return chrome.storage.local.get(keys);
  }

  function storageSet(values) {
    return chrome.storage.local.set(values);
  }

  function loadSettings() {
    return storageGet(['settings']).then(function (data) {
      return Object.assign({}, core.DEFAULT_SETTINGS, data.settings || {});
    });
  }

  function scheduleAlarm() {
    return loadSettings().then(function (settings) {
      var interval = Math.max(1, Number(settings.intervalMinutes) || 5);
      return chrome.alarms.clear(ALARM_NAME).then(function () {
        chrome.alarms.create(ALARM_NAME, { periodInMinutes: interval });
      });
    });
  }

  function saveStatus(status, logEntry) {
    return storageGet(['log']).then(function (data) {
      var values = { status: status };
      if (logEntry) values.log = core.appendLog(data.log || [], logEntry);
      return storageSet(values);
    });
  }

  function findOrderTab(status, requireInactive) {
    return chrome.tabs.query({ url: ORDER_URL_PATTERN }).then(function (tabs) {
      var candidates = tabs.filter(function (tab) {
        var pattern = new RegExp('[?&]status=' + status + '(?:[&#]|$)');
        return tab.url && pattern.test(tab.url) &&
          (!requireInactive || !tab.active);
      });
      if (!candidates.length) return null;
      candidates.sort(function (a, b) {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return 0;
      });
      return candidates[0];
    });
  }

  // Pantauan berkala membaca tab All Orders yang terbuka. Tab baru
  // tidak dibuka diam-diam: bila tidak ada, cek gagal dengan pesan
  // yang menyuruh membuka dan memin tab All Orders.
  function findMonitorTab() {
    return chrome.tabs.query({ url: ORDER_URL_PATTERN }).then(function (tabs) {
      return core.pickMonitorTab(tabs);
    });
  }

  /*
   * Tab khusus sinkron status=all, diaktifkan selama sinkron. Daftar
   * tervirtualisasi dan timer tab latar ditahan browser, jadi tab
   * tidak terlihat bisa membuat pengumpulan berhenti tanpa error.
   * Pengguna menekan sinkron sendiri dan menyetujui tab khusus ini,
   * jadi tabnya ditampilkan supaya baris terus termuat saat digulir.
   */
  function findOrCreateSyncTab() {
    return findOrderTab('all', false).then(function (tab) {
      if (tab) {
        return chrome.tabs.update(tab.id, { active: true })
          .then(function () { return { tab: tab, created: false }; });
      }
      return chrome.tabs.create({ url: ALL_ORDERS_URL, active: true })
        .then(function (created) {
          return waitTabComplete(created.id, 30000).then(function () {
            return { tab: created, created: true };
          });
        });
    });
  }

  /*
   * Status sinkron Berjalan dari service worker yang sudah mati tidak
   * boleh tampil selamanya. Bila tidak ada sinkron aktif di proses ini
   * dan kemajuan terakhir sudah lama, status ditandai gagal terputus.
   */
  function reconcileStaleSync() {
    if (running) return Promise.resolve(null);
    return storageGet(['syncStatus']).then(function (data) {
      var current = data.syncStatus || null;
      if (!current || (current.outcome !== 'running' &&
          current.outcome !== 'sending')) return null;
      var lastAt = Date.parse(current.lastProgressAt || current.startedAt || '');
      if (lastAt && Date.now() - lastAt < 90000) return null;
      current.ok = false;
      current.outcome = 'error';
      current.finishedAt = new Date().toISOString();
      current.error = 'Sinkron sebelumnya terputus sebelum selesai, ' +
        'terkumpul ' + (current.collectedCount || 0) + ' order dan belum ' +
        'ada yang dikirim dari sinkron itu. Ulangi sinkron dan biarkan ' +
        'tab sinkron tetap terlihat. Sinkron ulang aman, baris tidak dobel.';
      delete current.message;
      return saveSyncStatus(current);
    }).catch(function () { return null; });
  }

  function waitTabComplete(tabId, timeoutMs) {
    return new Promise(function (resolve) {
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
      function listener(updatedId, changeInfo) {
        if (updatedId === tabId && changeInfo.status === 'complete') finish();
      }
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(finish, timeoutMs);
    });
  }

  function sendToTab(tabId, message, attemptsLeft) {
    return chrome.tabs.sendMessage(tabId, message).catch(function (error) {
      if (attemptsLeft <= 1) throw error;
      return new Promise(function (resolve) { setTimeout(resolve, 1000); })
        .then(function () { return sendToTab(tabId, message, attemptsLeft - 1); });
    });
  }

  function postToAppsScript(settings, payload) {
    if (!settings.appsScriptUrl) {
      return Promise.reject(new Error('Alamat Apps Script belum diisi di halaman opsi.'));
    }
    if (!settings.token) {
      return Promise.reject(new Error('Token belum diisi di halaman opsi.'));
    }
    return fetch(settings.appsScriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ token: settings.token }, payload))
    }).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try { data = JSON.parse(text); } catch (ignore) { data = null; }
        if (!response.ok || !data) {
          throw new Error('Apps Script menjawab tidak valid (HTTP ' + response.status + ').');
        }
        return data;
      });
    });
  }

  function assertParserVersion(readResult) {
    var manifestVersion = chrome.runtime.getManifest().version;
    var versionError = core.parserVersionError(
      readResult && readResult.parserVersion, manifestVersion);
    if (versionError) throw new Error(versionError);
  }

  function notifyRecorded(orders) {
    orders.forEach(function (order) {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: 'Order baru tercatat',
        message: core.notificationText(order)
      });
    });
  }

  function runCheck(trigger) {
    if (running) {
      return Promise.resolve({ ok: false, error: 'Cek lain sedang berjalan.' });
    }
    running = true;
    var startedAt = new Date();
    var withoutReload = false;

    function finish(status) {
      running = false;
      status.lastCheckAt = startedAt.toISOString();
      status.trigger = trigger;
      status.withoutReload = withoutReload;
      return saveStatus(status, {
        at: status.lastCheckAt,
        trigger: trigger,
        outcome: status.outcome,
        message: status.message || status.error || ''
      }).then(function () { return status; });
    }

    return loadSettings().then(function (settings) {
      var settingsErrors = core.validateSettings(settings);
      if (settingsErrors.length) {
        return finish({
          ok: false,
          outcome: 'settings-invalid',
          error: 'Pengaturan belum lengkap: ' + settingsErrors.join(' ')
        });
      }
      if (trigger === 'alarm' && !core.isWithinActiveHours(startedAt, settings)) {
        return finish({
          ok: true,
          outcome: 'outside-active-hours',
          message: 'Di luar jam aktif ' + settings.activeStart + ' sampai ' +
            settings.activeEnd + ' WIB. Cek dilewati.'
        });
      }

      return findMonitorTab().then(function (tab) {
        if (!tab) {
          return finish({
            ok: false,
            outcome: 'tab-not-found',
            error: core.MONITOR_TAB_NOT_FOUND
          });
        }

        withoutReload = Boolean(tab.active);
        var prepare = withoutReload
          ? Promise.resolve()
          : chrome.tabs.reload(tab.id).then(function () {
              return waitTabComplete(tab.id, 30000);
            });

        return prepare
          .then(function () {
            return sendToTab(tab.id, { type: 'bor:readOrders' }, 10);
          })
          .then(function (readResult) {
            if (!readResult || !readResult.ok) {
              throw new Error((readResult && readResult.error) ||
                'Halaman order tidak bisa dibaca. Sesi BigSeller mungkin habis.');
            }
            assertParserVersion(readResult);
            return storageGet(['seen']).then(function (state) {
              return core.processOrders(
                { seen: state.seen || {} },
                readResult.orders,
                function (orders) {
                  return core.sendInBatches(orders, function (batch) {
                    return postToAppsScript(settings, {
                      action: 'record',
                      sheetName: settings.accountTab.trim(),
                      orders: batch
                    });
                  });
                },
                Date.now(),
                settings,
                readResult.skipped || []
              ).then(function (result) {
                return storageSet({ seen: result.seen }).then(function () {
                  notifyRecorded(result.recordedOrders || []);
                  return finish({
                    ok: true,
                    outcome: result.outcome,
                    message: result.message,
                    accountTab: settings.accountTab.trim(),
                    ordersCount: readResult.orders.length,
                    inRangeCount: result.inRangeCount,
                    recordedCount: (result.recordedOrders || []).length,
                    addedCount: result.added || 0,
                    updatedCount: result.updated || 0,
                    skippedCount: result.skippedCount || 0,
                    skippedOrders: (result.skippedOrders || []).slice(0, 10),
                    warnings: (readResult.warnings || [])
                      .concat(result.rangeWarnings || [])
                      .concat(result.warnings || [])
                  });
                });
              });
            });
          });
      });
    }).catch(function (error) {
      return finish({
        ok: false,
        outcome: 'error',
        error: String(error && error.message || error)
      });
    });
  }


  function saveSyncStatus(syncStatus) {
    return storageSet({ syncStatus: syncStatus }).then(function () {
      return syncStatus;
    });
  }

  /*
   * Sinkron rentang manual. Membaca halaman status=all di tab khusus
   * lewat content script, lalu mengirim order dalam rentang ke Apps
   * Script bertahap. Tanpa notifikasi per order lama. Kegagalan di
   * tengah pengiriman dilaporkan dengan jumlah yang sudah terkirim,
   * sinkron ulang aman karena upsert.
   */
  function runSyncRange() {
    if (running) {
      return Promise.resolve({ ok: false, error: 'Cek atau sinkron lain sedang berjalan.' });
    }
    running = true;
    var startedAt = new Date();
    var progress = {
      pagesRead: 0,
      collectedCount: 0,
      inRangeCount: 0,
      addedCount: 0,
      updatedCount: 0
    };

    var heartbeat = null;
    var tabClosedReject = null;
    function onSyncTabRemoved(tabId) {
      if (tabId === syncTabId && tabClosedReject) {
        tabClosedReject(new Error(
          'Tab sinkron ditutup sebelum sinkron selesai. Terkumpul ' +
          progress.collectedCount + ' order, belum ada yang dikirim ' +
          'dari sinkron ini. Ulangi sinkron dan biarkan tabnya terbuka ' +
          'dan terlihat sampai selesai.'
        ));
      }
    }
    function finish(syncStatus) {
      running = false;
      syncTabId = null;
      if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
      chrome.tabs.onRemoved.removeListener(onSyncTabRemoved);
      syncStatus.startedAt = startedAt.toISOString();
      syncStatus.finishedAt = new Date().toISOString();
      syncStatus.lastProgressAt = syncStatus.finishedAt;
      return saveSyncStatus(syncStatus);
    }
    // Service worker MV3 bisa dimatikan browser saat menunggu lama.
    // Panggilan API berkala menahan tidurnya selama sinkron berjalan.
    heartbeat = setInterval(function () {
      if (chrome.runtime.getPlatformInfo) {
        chrome.runtime.getPlatformInfo(function () {});
      }
    }, 20000);
    chrome.tabs.onRemoved.addListener(onSyncTabRemoved);

    return loadSettings().then(function (settings) {
      var settingsErrors = core.validateSettings(settings);
      if (settingsErrors.length) {
        return finish({
          ok: false,
          outcome: 'settings-invalid',
          error: 'Pengaturan belum lengkap: ' + settingsErrors.join(' ')
        });
      }
      var range = core.effectiveRange(settings, startedAt);
      progress.accountTab = settings.accountTab.trim();
      progress.rangeStart = range.effectiveStart;
      progress.rangeEnd = range.end;
      syncProgressAt = Date.now();
      return saveSyncStatus({
        ok: true,
        outcome: 'running',
        startedAt: startedAt.toISOString(),
        lastProgressAt: startedAt.toISOString(),
        accountTab: progress.accountTab,
        rangeStart: range.effectiveStart,
        rangeEnd: range.end,
        pagesRead: 0,
        collectedCount: 0,
        message: 'Sinkron rentang berjalan di tab khusus status=all.'
      }).then(function () {
        return findOrCreateSyncTab();
      }).then(function (found) {
        var tab = found.tab;
        syncTabId = tab.id;
        var prepare = found.created
          ? Promise.resolve()
          : chrome.tabs.reload(tab.id).then(function () {
              return waitTabComplete(tab.id, 30000);
            });
        return prepare.then(function () {
          syncProgressAt = Date.now();
          var tabClosed = new Promise(function (resolve, reject) {
            tabClosedReject = reject;
          });
          var watchdog = new Promise(function (resolve, reject) {
            var timer = setInterval(function () {
              if (Date.now() - syncProgressAt >= 60000) {
                clearInterval(timer);
                reject(new Error(
                  'Sinkron berhenti karena tidak ada kemajuan selama 60 ' +
                  'detik. Terkumpul ' + progress.collectedCount +
                  ' order, belum ada yang dikirim. Tab sinkron mungkin ' +
                  'tertutup atau tidak terlihat. Ulangi sinkron dan ' +
                  'biarkan tabnya terlihat sampai selesai.'
                ));
              }
            }, 5000);
            tabClosed.catch(function () { clearInterval(timer); });
          });
          return Promise.race([
            sendToTab(tab.id, {
              type: 'bor:syncRange',
              range: { effectiveStart: range.effectiveStart, end: range.end }
            }, 10),
            tabClosed,
            watchdog
          ]);
        });
      }).then(function (readResult) {
        if (!readResult || !readResult.ok) {
          throw new Error((readResult && readResult.error) ||
            'Halaman semua order tidak bisa dibaca. Sesi BigSeller mungkin habis.');
        }
        assertParserVersion(readResult);
        progress.pagesRead = readResult.stats.pagesRead;
        progress.collectedCount = readResult.stats.collectedCount;
        progress.inRangeCount = readResult.stats.inRangeCount;
        progress.withoutPaidCount = readResult.stats.withoutPaidCount;
        progress.skippedCount = readResult.stats.skippedCount || 0;
        progress.skippedOrders = (readResult.stats.skippedOrders || [])
          .slice(0, 10);
        progress.reachedStart = readResult.stats.reachedStart;
        progress.listExhausted = readResult.stats.listExhausted;
        progress.incomplete = Boolean(readResult.stats.incomplete);
        progress.incompleteReason = readResult.stats.incompleteReason || '';
        progress.syncWarnings = readResult.stats.warnings || [];

        return core.sendInBatches(
          readResult.orders,
          function (batch) {
            return postToAppsScript(settings, {
              action: 'record',
              sheetName: settings.accountTab.trim(),
              orders: batch
            });
          },
          core.SEND_BATCH_SIZE,
          function (partial) {
            progress.addedCount = partial.added;
            progress.updatedCount = partial.updated;
            saveSyncStatus({
              ok: true,
              outcome: 'sending',
              startedAt: startedAt.toISOString(),
              lastProgressAt: new Date().toISOString(),
              accountTab: progress.accountTab,
              rangeStart: range.effectiveStart,
              rangeEnd: range.end,
              pagesRead: progress.pagesRead,
              collectedCount: progress.collectedCount,
              inRangeCount: progress.inRangeCount,
              addedCount: partial.added,
              updatedCount: partial.updated,
              message: 'Mengirim ke Sheet, kelompok ' + partial.batchesSent +
                ' dari ' + partial.batchesTotal + '.'
            });
          }
        ).then(function (summary) {
          progress.addedCount = summary.added;
          progress.updatedCount = summary.updated;
          return storageGet(['seen']).then(function (state) {
            return storageSet({
              seen: core.markSeen(state.seen || {}, readResult.orders, Date.now())
            });
          }).then(function () {
            var syncMessage = 'Sinkron selesai ke tab ' + progress.accountTab +
              ': ' + progress.pagesRead + ' halaman dibaca, ' +
              progress.collectedCount + ' order terkumpul, ' +
              progress.inRangeCount + ' dalam rentang, ' +
              summary.added + ' baris ditambah, ' +
              summary.updated + ' baris diperbarui.' +
              (progress.skippedCount
                ? ' ' + progress.skippedCount + ' order dilewati karena ' +
                  'tidak lengkap: ' + progress.skippedOrders.map(
                    function (entry) {
                      return entry.orderNoMarketplace || 'tanpa nomor';
                    }).join(', ') + '.'
                : '');
            if (progress.incomplete) {
              syncMessage = 'Sinkron tidak lengkap ke tab ' +
                progress.accountTab + ': ' + progress.pagesRead +
                ' halaman dibaca, ' + progress.collectedCount +
                ' order terkumpul, ' + progress.inRangeCount +
                ' dalam rentang, ' + summary.added +
                ' baris ditambah, ' + summary.updated +
                ' baris diperbarui dari hasil sebagian. ' +
                progress.incompleteReason +
                ' Ulangi sinkron untuk melengkapinya, sinkron ulang ' +
                'aman, baris tidak dobel.';
            }
            return finish({
              ok: !progress.incomplete,
              outcome: progress.incomplete ? 'synced-partial' : 'synced',
              accountTab: progress.accountTab,
              rangeStart: range.effectiveStart,
              rangeEnd: range.end,
              pagesRead: progress.pagesRead,
              collectedCount: progress.collectedCount,
              inRangeCount: progress.inRangeCount,
              withoutPaidCount: progress.withoutPaidCount,
              skippedCount: progress.skippedCount || 0,
              skippedOrders: progress.skippedOrders || [],
              addedCount: summary.added,
              updatedCount: summary.updated,
              incomplete: progress.incomplete,
              warnings: range.warnings.concat(summary.warnings || []),
              message: syncMessage,
              error: progress.incomplete ? syncMessage : undefined
            });
          });
        });
      });
    }).catch(function (error) {
      var partial = error.partialSummary || null;
      return finish({
        ok: false,
        outcome: 'error',
        accountTab: progress.accountTab || '',
        rangeStart: progress.rangeStart || '',
        rangeEnd: progress.rangeEnd || '',
        pagesRead: progress.pagesRead,
        collectedCount: progress.collectedCount,
        inRangeCount: progress.inRangeCount,
        addedCount: partial ? partial.added : progress.addedCount,
        updatedCount: partial ? partial.updated : progress.updatedCount,
        skippedCount: progress.skippedCount || 0,
        skippedOrders: progress.skippedOrders || [],
        error: String(error && error.message || error) +
          (partial
            ? ' Sudah terkirim ' + partial.added + ' baris ditambah dan ' +
              partial.updated + ' baris diperbarui sebelum gagal. ' +
              'Sinkron ulang aman, baris tidak dobel.'
            : '')
      });
    });
  }

  chrome.runtime.onInstalled.addListener(function () {
    scheduleAlarm();
    reconcileStaleSync();
  });

  chrome.runtime.onStartup.addListener(function () {
    scheduleAlarm();
    reconcileStaleSync();
  });

  chrome.alarms.onAlarm.addListener(function (alarm) {
    if (alarm.name === ALARM_NAME) runCheck('alarm');
  });

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || !message.type) return false;

    if (message.type === 'bor:manualCheck') {
      runCheck('manual').then(sendResponse);
      return true;
    }
    if (message.type === 'bor:testConnection') {
      loadSettings()
        .then(function (settings) {
          return postToAppsScript(settings, {
            action: 'ping',
            sheetName: settings.accountTab ? settings.accountTab.trim() : null
          });
        })
        .then(sendResponse)
        .catch(function (error) {
          sendResponse({ ok: false, error: String(error && error.message || error) });
        });
      return true;
    }
    if (message.type === 'bor:syncRange') {
      reconcileStaleSync().then(runSyncRange).then(sendResponse);
      return true;
    }
    if (message.type === 'bor:syncProgress') {
      storageGet(['syncStatus']).then(function (data) {
        var current = data.syncStatus || {};
        if (current.outcome === 'running') {
          syncProgressAt = Date.now();
          current.pagesRead = message.progress.pagesRead;
          current.collectedCount = message.progress.collectedCount;
          current.skippedCount = message.progress.skippedCount || 0;
          current.lastProgressAt = new Date().toISOString();
          current.message = 'Membaca halaman semua order: ' +
            message.progress.collectedCount + ' order terkumpul.';
          return saveSyncStatus(current);
        }
        return null;
      });
      return false;
    }
    if (message.type === 'bor:settingsUpdated') {
      scheduleAlarm()
        .then(function () { sendResponse({ ok: true }); })
        .catch(function (error) {
          sendResponse({ ok: false, error: String(error && error.message || error) });
        });
      return true;
    }
    if (message.type === 'bor:exportSanitized') {
      findMonitorTab()
        .then(function (tab) {
          if (!tab) throw new Error(core.MONITOR_TAB_NOT_FOUND);
          return sendToTab(tab.id, { type: 'bor:exportSanitized' }, 3);
        })
        .then(sendResponse)
        .catch(function (error) {
          sendResponse({ ok: false, error: String(error && error.message || error) });
        });
      return true;
    }
    return false;
  });
})();
