'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function read(relative) {
  return fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
}

test('popup tidak memuat rincian sinkron, hanya penanda berjalan dan tombol', () => {
  const html = read('src/popup.html');
  const js = read('src/popup.js');
  assert.doesNotMatch(html, /syncMessage|syncSkipped|syncState/);
  assert.match(html, /id="syncRunning"/);
  assert.match(html, /id="syncNow"/);
  assert.doesNotMatch(js, /syncStatus\.warnings|syncStatus\.skippedOrders|syncStatus\.message/);
  assert.match(js, /Rincian ada di Pengaturan/);
});

test('opsi memuat status sinkron terakhir dan rincian cek lengkap', () => {
  const html = read('src/options.html');
  const js = read('src/options.js');
  assert.match(html, /id="syncState"/);
  assert.match(html, /id="syncMessage"/);
  assert.match(html, /id="checkDetail"/);
  assert.match(js, /syncStatus\.warnings/);
  assert.match(js, /status\.warnings/);
  assert.match(js, /Sinkron terakhir/);
});
