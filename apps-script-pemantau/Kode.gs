/**
 * Pemantau Order Baru ke ntfy, Apps Script terpisah versi 0.1.0.
 *
 * Proyek ini berdiri sendiri dan tidak mengubah Apps Script
 * pencatat maupun extension Pencatat Order BigSeller. Tugasnya
 * hanya membaca tab Rekap Semua Akun di dokumen yang sama,
 * mengenali baris order yang kuncinya belum pernah terlihat, lalu
 * mengirim satu notifikasi ntfy per order baru.
 *
 * Cara pasang ringkas ada di README folder ini. Intinya:
 * 1. Buat proyek Apps Script baru yang berdiri sendiri, tempel
 *    kode ini.
 * 2. Di Project Settings, Script Properties, isi SPREADSHEET_ID
 *    dengan ID dokumen Order BigSeller dan NTFY_TOPIC dengan nama
 *    topik acak panjang buatan sendiri. NTFY_SERVER boleh kosong,
 *    bawaannya https://ntfy.sh. JAM_MULAI dan JAM_SELESAI boleh
 *    kosong, bawaannya 08:00 dan 16:30 Asia/Jakarta.
 * 3. Jalankan ujiNotifikasi sekali dan setujui otorisasi sendiri.
 * 4. Jalankan pasangPemicu sekali. Pemicu waktu tiap 1 menit
 *    dibuat, pemicu lama fungsi yang sama dihapus dulu.
 *
 * Aturan mainnya:
 * - Jalan pertama jadi patokan awal. Semua kunci yang sudah ada
 *   dicatat tanpa notifikasi, order lama tidak berisik.
 * - Kunci adalah nomor order marketplace ditambah SKU. Update
 *   status order lama kuncinya sama, jadi tidak dinotifikasi.
 * - Hanya kunci baru dengan Tanggal Bayar hari ini atau kemarin
 *   Asia/Jakarta yang dinotifikasi. Order lama yang baru muncul
 *   karena sinkron rentang dicatat ingatannya tanpa notifikasi.
 * - Di luar jam kerja fungsi langsung kembali tanpa membaca Sheet.
 * - Properti wajib kosong berarti berhenti diam-diam dan mencatat
 *   log, pencatatan order tidak terganggu sama sekali.
 * - Kegagalan kirim ntfy dicatat di tab Riwayat Notifikasi dan
 *   kuncinya tetap dianggap terlihat, supaya kegagalan server
 *   tidak berubah jadi banjir notifikasi ulang tiap menit.
 *
 * Ingatan kunci disimpan di tab tersembunyi Pemantau Kunci pada
 * dokumen yang sama, bukan Script Properties, karena batas ukuran
 * satu nilai Script Properties kecil dan kunci order terus
 * bertambah. Tab itu headernya beda dari skema tab akun, jadi
 * tidak ikut rumus Rekap Semua Akun.
 */

var PEMANTAU_VERSI = '0.1.0';
var TAB_REKAP = 'Rekap Semua Akun';
var TAB_RIWAYAT = 'Riwayat Notifikasi';
var TAB_KUNCI = 'Pemantau Kunci';
var ZONA = 'Asia/Jakarta';
var BATAS_NOTIFIKASI_PER_JALAN = 10;
var BATAS_BARIS_KUNCI = 10000;
var SISA_BARIS_KUNCI = 8000;

var KOLOM_DIBUTUHKAN = [
  'Akun',
  'Waktu Dicatat',
  'Tanggal Bayar',
  'Jam Bayar',
  'Nomor Order Marketplace',
  'Marketplace',
  'Toko',
  'SKU',
  'Nama Produk',
  'Varian',
  'QTY',
  'Nilai Order',
  'Pengiriman',
  'Status Sistem'
];

var HEADER_RIWAYAT = [
  'Waktu Kirim',
  'Akun',
  'Nomor Order Marketplace',
  'Toko',
  'SKU',
  'QTY',
  'Nilai Order',
  'Status Kirim'
];

var HEADER_KUNCI = ['Kunci', 'Pertama Terlihat'];

/** Titik masuk pemicu waktu tiap 1 menit. */
function pantauOrderBaru() {
  prosesPantauan_(new Date());
}

/**
 * Membuat pemicu waktu tiap 1 menit untuk pantauOrderBaru.
 * Pemicu lama fungsi yang sama dihapus dulu supaya tidak dobel.
 */
function pasangPemicu() {
  var pemicu = ScriptApp.getProjectTriggers();
  var dihapus = 0;
  pemicu.forEach(function (p) {
    if (p.getHandlerFunction() === 'pantauOrderBaru') {
      ScriptApp.deleteTrigger(p);
      dihapus++;
    }
  });
  ScriptApp.newTrigger('pantauOrderBaru')
    .timeBased()
    .everyMinutes(1)
    .create();
  var pesan = 'Pemicu pantauOrderBaru tiap 1 menit terpasang.' +
    (dihapus ? ' Pemicu lama yang dihapus: ' + dihapus + '.' : '');
  Logger.log(pesan);
  return pesan;
}

/**
 * Mengirim satu notifikasi contoh data sintetis untuk membuktikan
 * topik dan aplikasi ntfy bekerja. Tidak membaca order sungguhan.
 */
function ujiNotifikasi() {
  var cfg = bacaKonfigurasi_();
  if (!cfg) return 'Properti wajib belum lengkap, lihat log.';
  var order = {
    akun: 'Contoh',
    toko: 'Toko Contoh',
    nomorOrder: 'UJI-SINTETIS-0001',
    marketplace: 'Contoh',
    pengiriman: 'Kurir Contoh',
    statusSistem: 'New',
    tanggalBayar: tanggalJakarta_(new Date()),
    jamBayar: '',
    items: [{
      sku: 'CONTOH-001',
      namaProduk: 'Produk contoh untuk uji notifikasi',
      varian: '',
      qty: 1,
      nilaiOrder: 100000
    }]
  };
  var hasil = kirimNotifikasiOrder_(cfg, order);
  var ss = bukaDokumen_(cfg);
  if (ss) {
    catatRiwayat_(ss, new Date(), [order], hasil.ok ? 'Terkirim (uji)' :
      'Gagal (uji): ' + hasil.pesan);
  }
  var pesan = hasil.ok
    ? 'Notifikasi uji terkirim ke topik ntfy.'
    : 'Notifikasi uji gagal: ' + hasil.pesan;
  Logger.log(pesan);
  return pesan;
}

/**
 * Patokan ulang: semua kunci yang ada sekarang dicatat sebagai
 * sudah terlihat tanpa notifikasi. Pakai bila ingatan kunci mau
 * dimulai bersih, misalnya sesudah sinkron rentang besar.
 */
function resetPatokan() {
  var cfg = bacaKonfigurasi_();
  if (!cfg) return 'Properti wajib belum lengkap, lihat log.';
  var ss = bukaDokumen_(cfg);
  if (!ss) return 'Dokumen tidak bisa dibuka, lihat log.';
  var baris = bacaBarisRekap_(ss);
  if (!baris) return 'Tab Rekap Semua Akun tidak terbaca, lihat log.';
  var kunci = baris.map(function (b) { return b.kunci; });
  tulisSemuaKunci_(ss, kunci, new Date());
  tandaiPatokanAwal_();
  var pesan = 'Patokan ulang selesai: ' + kunci.length +
    ' kunci dicatat tanpa notifikasi.';
  Logger.log(pesan);
  return pesan;
}

/** Inti pantauan, waktu disuntik supaya bisa diuji lokal. */
function prosesPantauan_(sekarang) {
  var cfg = bacaKonfigurasi_();
  if (!cfg) return { jalan: false, alasan: 'properti-kosong' };
  if (!dalamJamKerja_(sekarang, cfg.jamMulai, cfg.jamSelesai)) {
    return { jalan: false, alasan: 'di-luar-jam-kerja' };
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    Logger.log('Pemantau: jalan sebelumnya belum selesai, dilewati.');
    return { jalan: false, alasan: 'terkunci' };
  }
  try {
    var ss = bukaDokumen_(cfg);
    if (!ss) return { jalan: false, alasan: 'dokumen-gagal' };
    var baris = bacaBarisRekap_(ss);
    if (!baris) return { jalan: false, alasan: 'rekap-gagal' };

    var terlihat = bacaKunciTerlihat_(ss);
    var patokanAwal = !sudahPatokanAwal_() && terlihat.jumlah === 0;

    var kunciBaru = [];
    var barisBaru = [];
    baris.forEach(function (b) {
      if (!terlihat.peta[b.kunci]) {
        terlihat.peta[b.kunci] = true;
        kunciBaru.push(b.kunci);
        barisBaru.push(b);
      }
    });

    if (patokanAwal) {
      tambahKunci_(ss, kunciBaru, sekarang);
      tandaiPatokanAwal_();
      Logger.log('Pemantau: patokan awal, ' + kunciBaru.length +
        ' kunci dicatat tanpa notifikasi.');
      return {
        jalan: true, patokanAwal: true, kunciBaru: kunciBaru.length,
        notifikasi: 0, gagal: 0, diringkas: 0
      };
    }
    if (!sudahPatokanAwal_()) tandaiPatokanAwal_();

    var hariIni = tanggalJakarta_(sekarang);
    var kemarin = tanggalJakarta_(new Date(sekarang.getTime() - 86400000));
    var layak = barisBaru.filter(function (b) {
      return b.tanggalBayar === hariIni || b.tanggalBayar === kemarin;
    });
    var orderBaru = kelompokkanOrder_(layak);

    var dikirim = orderBaru.slice(0, BATAS_NOTIFIKASI_PER_JALAN);
    var sisa = orderBaru.slice(BATAS_NOTIFIKASI_PER_JALAN);
    var terkirim = 0;
    var gagal = 0;

    dikirim.forEach(function (order) {
      var hasil = kirimNotifikasiOrder_(cfg, order);
      if (hasil.ok) terkirim++; else gagal++;
      catatRiwayat_(ss, sekarang, [order],
        hasil.ok ? 'Terkirim' : 'Gagal: ' + hasil.pesan);
    });

    if (sisa.length) {
      var hasilRingkas = kirimRingkasan_(cfg, sisa);
      if (hasilRingkas.ok) terkirim++; else gagal++;
      catatRiwayat_(ss, sekarang, sisa,
        hasilRingkas.ok ? 'Diringkas' : 'Gagal ringkasan: ' + hasilRingkas.pesan);
    }

    // Kunci dicatat sesudah usaha kirim, termasuk yang gagal,
    // supaya tidak dinotifikasi ulang tiap menit.
    tambahKunci_(ss, kunciBaru, sekarang);

    return {
      jalan: true, patokanAwal: false, kunciBaru: kunciBaru.length,
      orderBaru: orderBaru.length, notifikasi: terkirim,
      gagal: gagal, diringkas: sisa.length
    };
  } finally {
    lock.releaseLock();
  }
}

/** Membaca Script Properties. Null berarti properti wajib kosong. */
function bacaKonfigurasi_() {
  var props = PropertiesService.getScriptProperties();
  var spreadsheetId = bersih_(props.getProperty('SPREADSHEET_ID'));
  var topik = bersih_(props.getProperty('NTFY_TOPIC'));
  if (!spreadsheetId || !topik) {
    Logger.log('Pemantau: SPREADSHEET_ID atau NTFY_TOPIC kosong, berhenti.');
    return null;
  }
  var server = bersih_(props.getProperty('NTFY_SERVER')) || 'https://ntfy.sh';
  return {
    spreadsheetId: spreadsheetId,
    server: server.replace(/\/+$/, ''),
    topik: topik,
    jamMulai: parseJam_(props.getProperty('JAM_MULAI'), 8 * 60),
    jamSelesai: parseJam_(props.getProperty('JAM_SELESAI'), 16 * 60 + 30)
  };
}

function bersih_(nilai) {
  return nilai == null ? '' : String(nilai).trim();
}

/** "08:00", "8:30", "16.5", atau "16" menjadi menit sejak tengah malam. */
function parseJam_(nilai, bawaan) {
  var teks = bersih_(nilai);
  if (!teks) return bawaan;
  var cocok = teks.match(/^(\d{1,2})[:.](\d{2})$/);
  if (cocok) return Number(cocok[1]) * 60 + Number(cocok[2]);
  var angka = Number(teks.replace(',', '.'));
  if (isFinite(angka) && angka >= 0 && angka < 24) {
    return Math.round(angka * 60);
  }
  Logger.log('Pemantau: format jam tidak dikenal "' + teks + '", pakai bawaan.');
  return bawaan;
}

function dalamJamKerja_(sekarang, jamMulaiMenit, jamSelesaiMenit) {
  var jam = Utilities.formatDate(sekarang, ZONA, 'HH:mm').split(':');
  var menit = Number(jam[0]) * 60 + Number(jam[1]);
  return menit >= jamMulaiMenit && menit <= jamSelesaiMenit;
}

function tanggalJakarta_(tanggal) {
  return Utilities.formatDate(tanggal, ZONA, 'yyyy-MM-dd');
}

function bukaDokumen_(cfg) {
  try {
    return SpreadsheetApp.openById(cfg.spreadsheetId);
  } catch (e) {
    Logger.log('Pemantau: dokumen tidak bisa dibuka: ' + e.message);
    return null;
  }
}

/**
 * Membaca tab Rekap Semua Akun berdasarkan nama header, bukan
 * posisi kolom tetap. Kolom yang tidak dibutuhkan tidak diambil.
 */
function bacaBarisRekap_(ss) {
  var sheet = ss.getSheetByName(TAB_REKAP);
  if (!sheet) {
    Logger.log('Pemantau: tab ' + TAB_REKAP + ' tidak ada.');
    return null;
  }
  var nilai = sheet.getDataRange().getValues();
  if (!nilai.length) return [];
  var header = nilai[0].map(function (sel) { return bersih_(sel); });
  var indeks = {};
  var hilang = [];
  KOLOM_DIBUTUHKAN.forEach(function (nama) {
    var i = header.indexOf(nama);
    if (i === -1) hilang.push(nama);
    indeks[nama] = i;
  });
  if (hilang.length) {
    Logger.log('Pemantau: kolom rekap hilang: ' + hilang.join(', '));
    return null;
  }
  var baris = [];
  for (var r = 1; r < nilai.length; r++) {
    var sel = nilai[r];
    var nomorOrder = bersih_(sel[indeks['Nomor Order Marketplace']]);
    var sku = bersih_(sel[indeks['SKU']]);
    if (!nomorOrder || !sku) continue;
    baris.push({
      kunci: nomorOrder + '|' + sku,
      akun: bersih_(sel[indeks['Akun']]),
      tanggalBayar: normalisasiTanggal_(sel[indeks['Tanggal Bayar']]),
      jamBayar: normalisasiJam_(sel[indeks['Jam Bayar']]),
      nomorOrder: nomorOrder,
      marketplace: bersih_(sel[indeks['Marketplace']]),
      toko: bersih_(sel[indeks['Toko']]),
      sku: sku,
      namaProduk: bersih_(sel[indeks['Nama Produk']]),
      varian: bersih_(sel[indeks['Varian']]),
      qty: sel[indeks['QTY']],
      nilaiOrder: sel[indeks['Nilai Order']],
      pengiriman: bersih_(sel[indeks['Pengiriman']]),
      statusSistem: bersih_(sel[indeks['Status Sistem']])
    });
  }
  return baris;
}

/** Sel tanggal bisa objek Date atau teks yyyy-MM-dd. */
function normalisasiTanggal_(nilai) {
  if (nilai && typeof nilai.getTime === 'function') return tanggalJakarta_(nilai);
  var teks = bersih_(nilai);
  var cocok = teks.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (cocok) return cocok[1] + '-' + cocok[2] + '-' + cocok[3];
  cocok = teks.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (cocok) {
    return cocok[3] + '-' + pad2_(cocok[2]) + '-' + pad2_(cocok[1]);
  }
  return '';
}

/** Sel jam bisa objek Date atau teks HH:mm. */
function normalisasiJam_(nilai) {
  if (nilai && typeof nilai.getTime === 'function') {
    return Utilities.formatDate(nilai, ZONA, 'HH:mm');
  }
  var teks = bersih_(nilai);
  var cocok = teks.match(/^(\d{1,2}):(\d{2})/);
  return cocok ? pad2_(cocok[1]) + ':' + cocok[2] : '';
}

function pad2_(nilai) {
  var teks = String(nilai);
  return teks.length < 2 ? '0' + teks : teks;
}

/** Menggabung baris SKU menjadi satu order per akun dan nomor order. */
function kelompokkanOrder_(baris) {
  var peta = {};
  var urutan = [];
  baris.forEach(function (b) {
    var id = b.akun + '|' + b.nomorOrder;
    if (!peta[id]) {
      peta[id] = {
        akun: b.akun,
        toko: b.toko,
        nomorOrder: b.nomorOrder,
        marketplace: b.marketplace,
        pengiriman: b.pengiriman,
        statusSistem: b.statusSistem,
        tanggalBayar: b.tanggalBayar,
        jamBayar: b.jamBayar,
        items: []
      };
      urutan.push(peta[id]);
    }
    peta[id].items.push({
      sku: b.sku,
      namaProduk: b.namaProduk,
      varian: b.varian,
      qty: b.qty,
      nilaiOrder: b.nilaiOrder
    });
  });
  return urutan;
}

function formatRupiah_(nilai) {
  var angka = Number(nilai);
  if (!isFinite(angka)) return bersih_(nilai);
  return 'Rp' + String(Math.round(angka))
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function totalNilai_(order) {
  var total = 0;
  var ada = false;
  order.items.forEach(function (item) {
    var angka = Number(item.nilaiOrder);
    if (isFinite(angka)) { total += angka; ada = true; }
  });
  return ada ? total : '';
}

function judulNotifikasi_(order) {
  return 'Order baru - ' + (order.toko || order.akun || 'BigSeller');
}

function isiNotifikasi_(order) {
  var baris = [];
  baris.push((order.akun ? order.akun + ' · ' : '') +
    (order.toko || '-') +
    (order.marketplace ? ' (' + order.marketplace + ')' : ''));
  baris.push('Nomor order: ' + order.nomorOrder);
  order.items.forEach(function (item) {
    var teks = '- ' + item.sku + ' x' + (item.qty || 1);
    if (item.namaProduk) teks += ' · ' + item.namaProduk;
    if (item.varian) teks += ' · ' + item.varian;
    baris.push(teks);
  });
  var total = totalNilai_(order);
  if (total !== '') baris.push('Nilai order: ' + formatRupiah_(total));
  if (order.pengiriman) baris.push('Pengiriman: ' + order.pengiriman);
  if (order.statusSistem) baris.push('Status: ' + order.statusSistem);
  if (order.tanggalBayar) {
    baris.push('Dibayar: ' + order.tanggalBayar +
      (order.jamBayar ? ' ' + order.jamBayar : '') + ' WIB');
  }
  return baris.join('\n');
}

function kirimNotifikasiOrder_(cfg, order) {
  return kirimNtfy_(cfg, judulNotifikasi_(order), isiNotifikasi_(order));
}

function kirimRingkasan_(cfg, orders) {
  var baris = [orders.length + ' order baru lain masuk bersamaan:'];
  orders.slice(0, 20).forEach(function (order) {
    baris.push('- ' + (order.toko || order.akun || '-') + ' · ' +
      order.nomorOrder + ' · ' +
      order.items.map(function (i) { return i.sku; }).join(', '));
  });
  if (orders.length > 20) {
    baris.push('...dan ' + (orders.length - 20) + ' order lagi. ' +
      'Rinciannya di tab Riwayat Notifikasi.');
  }
  return kirimNtfy_(cfg, 'Order baru - ' + orders.length + ' order',
    baris.join('\n'));
}

function kirimNtfy_(cfg, judul, isi) {
  try {
    var respon = UrlFetchApp.fetch(cfg.server + '/' + cfg.topik, {
      method: 'post',
      payload: isi,
      headers: {
        Title: judul,
        Priority: 'default',
        Tags: 'package'
      },
      muteHttpExceptions: true
    });
    var kode = respon.getResponseCode();
    if (kode >= 200 && kode < 300) return { ok: true, pesan: '' };
    return { ok: false, pesan: 'HTTP ' + kode };
  } catch (e) {
    return { ok: false, pesan: e.message };
  }
}

/** Menulis satu baris riwayat per order, SKU digabung koma. */
function catatRiwayat_(ss, sekarang, orders, statusKirim) {
  var sheet = pastikanTab_(ss, TAB_RIWAYAT, HEADER_RIWAYAT, false);
  var waktu = Utilities.formatDate(sekarang, ZONA, 'yyyy-MM-dd HH:mm:ss');
  var baris = orders.map(function (order) {
    var qtyTotal = 0;
    order.items.forEach(function (item) {
      var q = Number(item.qty);
      if (isFinite(q)) qtyTotal += q;
    });
    return [
      waktu,
      order.akun,
      order.nomorOrder,
      order.toko,
      order.items.map(function (i) { return i.sku; }).join(', '),
      qtyTotal || '',
      totalNilai_(order),
      statusKirim
    ];
  });
  if (baris.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, baris.length,
      HEADER_RIWAYAT.length).setValues(baris);
  }
}

function pastikanTab_(ss, nama, header, sembunyikan) {
  var sheet = ss.getSheetByName(nama);
  if (!sheet) {
    sheet = ss.insertSheet(nama);
    sheet.getRange(1, 1, 1, header.length).setValues([header]);
    sheet.setFrozenRows(1);
    if (sembunyikan && sheet.hideSheet) sheet.hideSheet();
  }
  return sheet;
}

function sudahPatokanAwal_() {
  return !!PropertiesService.getScriptProperties()
    .getProperty('PATOKAN_AWAL');
}

function tandaiPatokanAwal_() {
  PropertiesService.getScriptProperties().setProperty(
    'PATOKAN_AWAL', new Date().toISOString());
}

function bacaKunciTerlihat_(ss) {
  var sheet = ss.getSheetByName(TAB_KUNCI);
  var peta = {};
  var jumlah = 0;
  if (!sheet || sheet.getLastRow() < 2) return { peta: peta, jumlah: 0 };
  var nilai = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  nilai.forEach(function (sel) {
    var kunci = bersih_(sel[0]);
    if (kunci && !peta[kunci]) {
      peta[kunci] = true;
      jumlah++;
    }
  });
  return { peta: peta, jumlah: jumlah };
}

function tambahKunci_(ss, kunciBaru, sekarang) {
  if (!kunciBaru.length) return;
  var sheet = pastikanTab_(ss, TAB_KUNCI, HEADER_KUNCI, true);
  var waktu = Utilities.formatDate(sekarang, ZONA, 'yyyy-MM-dd HH:mm:ss');
  var baris = kunciBaru.map(function (kunci) { return [kunci, waktu]; });
  sheet.getRange(sheet.getLastRow() + 1, 1, baris.length, 2)
    .setValues(baris);
  rapikanKunci_(sheet);
}

/** Menjaga tab kunci tidak tumbuh tanpa batas. */
function rapikanKunci_(sheet) {
  var jumlah = sheet.getLastRow() - 1;
  if (jumlah <= BATAS_BARIS_KUNCI) return;
  var nilai = sheet.getRange(2, 1, jumlah, 2).getValues();
  var sisa = nilai.slice(jumlah - SISA_BARIS_KUNCI);
  sheet.getRange(2, 1, jumlah, 2).clearContent();
  sheet.getRange(2, 1, sisa.length, 2).setValues(sisa);
}

function tulisSemuaKunci_(ss, kunci, sekarang) {
  var sheet = pastikanTab_(ss, TAB_KUNCI, HEADER_KUNCI, true);
  var lama = sheet.getLastRow() - 1;
  if (lama > 0) sheet.getRange(2, 1, lama, 2).clearContent();
  var unik = [];
  var peta = {};
  kunci.forEach(function (k) {
    if (!peta[k]) { peta[k] = true; unik.push(k); }
  });
  if (!unik.length) return;
  var waktu = Utilities.formatDate(sekarang, ZONA, 'yyyy-MM-dd HH:mm:ss');
  var baris = unik.map(function (k) { return [k, waktu]; });
  sheet.getRange(2, 1, baris.length, 2).setValues(baris);
}
