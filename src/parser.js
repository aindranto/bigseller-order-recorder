/*
 * Parser daftar order BigSeller, jalur jangkar teks.
 *
 * Parser ini hanya menerima baris teks yang sudah diekstrak content script.
 * Ia tidak menyentuh DOM, tidak memasang handler apa pun, dan hanya
 * mengambil field yang ada di model data blueprint. Username pembeli dan
 * informasi penerima tidak pernah masuk objek hasil.
 *
 * STATUS: selector class BELUM terkunci. Potret struktur DOM 16 Desember
 * 2026 tidak mengekspos class/id/data-*, jadi tidak ada selector yang
 * dikarang. Parser bertumpu pada jangkar struktural dan teks berikut,
 * dengan validasi jumlah order sebagai pengaman:
 * - Segmentasi berdasarkan penanda nomor BS (label dan checkbox).
 * - Indeks kolom dipetakan dari teks header, bukan nth-child tetap,
 *   karena Set Display Fields bisa mengubah kolom. Penyelarasan cell ke
 *   header bersifat defensif dan divalidasi teks status, karena header
 *   ada 10 sedangkan cell data terekspos 9, offset belum pasti.
 * - Cell Item details datar, nama produk muncul dua kali (lengkap dan
 *   terpotong berelipsis) dan isi item bisa terduplikasi. Parser
 *   mendeduplikasi dan memilih nama tanpa elipsis.
 * - Nomor order adalah token pertama berpola panjang di cell-nya, sisa
 *   cell diabaikan supaya data pembeli tidak terbaca.
 * - Waktu dari jangkar Paid, pengiriman dari segmen pertama cell
 *   Logistics sebelum [ Pickup ] dan resi kurung siku.
 * - Paginasi terduplikasi di halaman, hasil identik dideduplikasi.
 * - Pecah multi-SKU berdasarkan pengulangan kelompok nama produk, SKU,
 *   dan qty adalah heuristik BELUM terverifikasi. Contoh asli pertama
 *   diverifikasi lewat ekspor struktur tersanitasi di halaman opsi.
 * - Tata letak field bisa berbeda per akun. Bukti lapangan 17 Desember
 *   2026 di akun brand lain: sel Item details tidak menampilkan nama
 *   produk, SKU tampil telanjang tanpa label dan dominan angka murni,
 *   diikuti varian, Unit Price, lalu qty. SKU telanjang dikenali dari
 *   konteks Unit Price dan qty di dekatnya, nama produk boleh kosong.
 * - SKU bisa angka pendek 3 sampai 4 digit atau huruf kapital semua
 *   tanpa angka, termasuk segmen huruf kapital berstrip seperti
 *   ABC-DE-FGH (temuan 18 dan 21 Desember 2026). Bentuk lemah itu
 *   hanya diterima di posisi SKU persis sebelum Unit Price dengan
 *   qty item terbaca di dekatnya. Temuan 21 Desember 2026 berikutnya:
 *   SKU berstrip lalu spasi kata kapital seperti
 *   ABCD-8802-BLACK MELANGE dan SKU bundling bertanda tambah seperti
 *   AB77825 + 100119872, dicatat satu baris apa adanya dalam bentuk
 *   kanonis berspasi seragam, dengan pagar posisi dan qty yang sama.
 * - Temuan 21 Desember 2026 berikutnya, sesudah 0.2.9 terpasang dan
 *   browser direstart order SKU huruf berstrip masih dilewati:
 *   bentuk sel asli bisa menggabungkan qty di akhir baris nama
 *   produk, SKU, atau varian, dan varian bisa terduplikasi dua
 *   baris sehingga SKU lemah berjarak tiga baris dari Unit Price.
 *   Keduanya sekarang dikenali dengan pagar yang sama. Nama hanya
 *   versi terpotong berelipsis tidak lagi membuang qty sebelum SKU
 *   dari segmen item.
 * - Analisa langsung tab All Orders 21 Desember 2026 membuktikan
 *   urutan teks sel item bisa nama produk lengkap yang diakhiri SKU
 *   yang sama, SKU baris tersendiri, varian satu kali, Unit Price
 *   titik dua fullwidth, dua baris diskon, dan qty paling akhir
 *   sesudah diskon. Qty karena itu dicari di seluruh segmen item,
 *   bukan hanya beberapa baris sesudah Unit Price. Pagar SKU lemah
 *   tetap posisi SKU sebelum Unit Price, dan qty satu item tidak
 *   dipakai ulang untuk item berikutnya.
 * - Temuan 23 Desember 2026: SKU bertanda pagar bentuk huruf pagar
 *   angka, misalnya CONTOH#12345, dengan urutan sel nama produk,
 *   SKU, varian, Unit Price, qty paling akhir, tanpa diskon. Teks
 *   selnya juga memuat blok item yang sama terduplikasi lebih dari
 *   sekali walau tampilannya satu item. SKU berpagar dikenali
 *   dengan pagar posisi dan qty yang sama seperti bentuk lemah
 *   lain, dan blok terduplikasi digabung jadi satu item per SKU.
 *   Order tanpa Paid disaring keluar sebelum
 *   validasi kelengkapan pada mode allowMissingPaid, jadi order
 *   belum dibayar tidak dilaporkan tidak lengkap.
 * - Antarmuka bisa Bahasa Indonesia atau Inggris, dan bisa berubah
 *   sendiri sesudah Chrome dibuka lagi (temuan 17 Desember 2026
 *   malam). Header kolom, label harga, label waktu, status, dan
 *   paginasi dibaca dwibahasa. Header Indonesia dipetakan ke nama
 *   kanonis Inggris sebelum parser bekerja.
 */
(function (global) {
  'use strict';

  // Versi parser dilaporkan content script ke service worker pada
  // setiap jawaban baca dan sinkron. Tab yang dibuka sebelum update
  // extension tetap menjalankan content script lama, jadi service
  // worker membandingkan versi ini dengan versi manifest dan
  // berhenti dengan pesan menyegarkan tab bila berbeda. Naikkan
  // bersama versi manifest dan package.json.
  var PARSER_VERSION = '0.2.12';

  var MARKETPLACES = ['Shopee', 'TikTok', 'Tokopedia', 'Lazada', 'Blibli'];

  // Status sistem hasil pemetaan halaman semua order 17 Desember 2026.
  // Ejaan Canceled satu l di status sistem, Cancelled dua l di status
  // marketplace. Keduanya diterima apa adanya, tidak diseragamkan.
  var SYSTEM_STATUSES = [
    // Padanan antarmuka Bahasa Indonesia, terbukti dari tangkapan
    // layar 17 Desember 2026: sidebar Menunggu Diproses, Menunggu
    // Dicetak, Menunggu Pickup, Pesanan Dikirim, Pesanan Selesai,
    // Pesanan Dibatalkan, Pesanan Belum Dibayar, dan sel status
    // sistem Belum Dibayar. Bentuk tanpa awalan Pesanan ikut diterima
    // karena sel status bisa lebih ringkas dari label sidebar.
    'Menunggu Diproses',
    'Menunggu Dicetak',
    'Menunggu Pickup',
    'Pesanan Dikirim',
    'Pesanan Selesai',
    'Pesanan Dibatalkan',
    'Pesanan Belum Dibayar',
    'Belum Dibayar',
    'Baru',
    'Dikirim',
    'Selesai',
    'Dibatalkan',
    'New',
    'In Process',
    'To Pickup',
    'Shipped',
    'Completed',
    'Canceled',
    'Unpaid',
    'Return & Refund',
    'Voided'
  ];

  var MARKETPLACE_STATUSES = [
    // Padanan Bahasa Indonesia. Menunggu Dibayar terbukti tampil di
    // sel Status Marketplace. Sisanya bentuk lazim status marketplace
    // yang dibaca apa adanya bila muncul.
    'Menunggu Dibayar',
    'Menunggu Pengiriman',
    'Sedang Dikirim',
    'Dalam Pengiriman',
    'Terkirim',
    'Selesai',
    'Dibatalkan',
    'Pembatalan',
    'Awaiting Shipment',
    'Processed',
    'Ready to Ship',
    'To Ship',
    'Shipping',
    'In transit',
    'Delivered',
    'Shipped',
    'Completed',
    'Cancelled',
    'Cancellation',
    'Canceled',
    'Unpaid',
    'Pending'
  ];

  // Label waktu di sel Time halaman semua order, Inggris dan
  // Indonesia. Kunci kanonisnya tetap Inggris supaya model data dan
  // Sheet tidak berubah mengikuti bahasa antarmuka. Di tangkapan
  // layar Indonesia label Created tetap Inggris, jadi kedua bahasa
  // selalu dicoba.
  var TIME_LABEL_ALIASES = {
    created: ['Created', 'Dibuat'],
    paid: ['Paid', 'Dibayar'],
    shipped: ['Shipped', 'Dikirim'],
    completed: ['Completed', 'Selesai'],
    canceled: ['Canceled', 'Cancelled', 'Dibatalkan']
  };
  var TIME_LABELS = ['Created', 'Paid', 'Shipped', 'Completed', 'Canceled',
    'Dibuat', 'Dibayar', 'Dikirim', 'Selesai', 'Dibatalkan'];

  // Nama kurir dan marketplace yang tidak boleh menjadi nama produk.
  // Daftar ini dari temuan lapangan 17 Desember 2026: 35 dari 76 baris
  // Nama Produk terisi nama kurir kepala order.
  var COURIERS = [
    'J&T Express',
    'J&T Cargo',
    'J&T-MP',
    'J&T',
    'SPX Standard',
    'SPX Hemat',
    'SPX Instant',
    'SPX Instant Prioritas',
    'SPX',
    'Anteraja',
    'SiCepat',
    'JNE',
    'JNE Reguler',
    'JNE Express',
    'GoSend',
    'Gosend Instant',
    'GoSend Instant',
    'Gojek',
    'Grab',
    'GrabExpress',
    'GrabExpress Instant',
    'ID Express',
    'Ninja Xpress',
    'Tokopedia',
    'Shopee',
    'TikTok',
    'Lazada',
    'Blibli'
  ];

  // Kepala kolom terbukti dari potret DOM. Urutan dan keberadaannya bisa
  // berubah lewat Set Display Fields, jadi selalu petakan dari teksnya.
  var KNOWN_COLUMNS = [
    'Select All',
    'Item details',
    'Order Value',
    'Order No. & Buyer',
    'Order No. & Buyer & Pick Up Number',
    'Time',
    'Recipient Information',
    'Logistics Information',
    'Marketplace Status',
    'System Status',
    'Operation'
  ];

  /*
   * Padanan header Bahasa Indonesia ke nama kanonis Inggris di atas,
   * supaya seluruh parser sesudah pemetaan kolom tidak perlu tahu
   * bahasa antarmuka. Terbukti dari tangkapan layar 17 Desember
   * 2026: Rincian Produk, Total Pesanan, Nomor Pesanan & Pembeli &
   * Nomor Pesanan Pickup, Waktu, Status Marketplace, Status Sistem,
   * Aksi. Header penerima dan logistik tertutup popup pada tangkapan
   * layar itu, jadi Informasi Penerima dan Informasi Logistik adalah
   * padanan pola yang hati-hati. Bila header aslinya berbeda, kolom
   * itu tidak dikenali dan jalur cell tetap aman: safeBlockLines
   * hanya meneruskan kolom kanonis yang dikenal, kolom tak dikenal
   * dibuang, dan pencarian SKU dibatasi penanda isi Rincian Produk,
   * jadi data pembeli tidak terbaca.
   */
  var COLUMN_ALIASES = {
    'Select All': ['Pilih Semua'],
    'Item details': ['Rincian Produk', 'Detail Produk', 'Rincian Item'],
    'Order Value': ['Total Pesanan', 'Nilai Pesanan', 'Nilai Order'],
    'Order No. & Buyer': ['Nomor Pesanan & Pembeli'],
    'Order No. & Buyer & Pick Up Number': [
      'Nomor Pesanan & Pembeli & Nomor Pesanan Pickup',
      'Nomor Pesanan & Pembeli & Nomor Pickup'
    ],
    'Time': ['Waktu'],
    'Recipient Information': ['Informasi Penerima', 'Info Penerima'],
    'Logistics Information': [
      'Informasi Logistik', 'Informasi Pengiriman', 'Informasi Jasa Kirim'
    ],
    'Marketplace Status': ['Status Marketplace'],
    'System Status': ['Status Sistem'],
    'Operation': ['Aksi', 'Operasi']
  };

  // Teks header tampil ke nama kanonis, kedua bahasa.
  var HEADER_TO_CANONICAL = {};
  KNOWN_COLUMNS.forEach(function (name) {
    HEADER_TO_CANONICAL[name.toLowerCase()] = name;
    (COLUMN_ALIASES[name] || []).forEach(function (alias) {
      HEADER_TO_CANONICAL[alias.toLowerCase()] = name;
    });
  });

  function canonicalColumnName(text) {
    var clean = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
    return HEADER_TO_CANONICAL[clean] || null;
  }

  // Kolom yang tidak pernah dibaca isinya. Recipient dan Operation
  // dibuang sebelum parser. Order Value dibaca hanya jumlah IDR
  // pertamanya sebagai nilai order, lihat safeBlockLines.
  var SKIPPED_COLUMNS = ['Recipient Information', 'Operation', 'Select All'];

  var MONTHS = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7,
    aug: 8, agu: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12
  };

  // Label harga satuan dan diskon dwibahasa. Harga Satuan terbukti
  // tampil di antarmuka Indonesia, titik dua biasa atau fullwidth.
  var UNIT_PRICE_RE = /Unit Price|Harga Satuan/i;
  var DISCOUNT_RE = /Discount|Diskon/i;

  function isPriceLabelLine(line) {
    return UNIT_PRICE_RE.test(line) || DISCOUNT_RE.test(line);
  }

  function normalizeLines(input) {
    var raw = Array.isArray(input) ? input : String(input || '').split(/\r?\n/);
    var lines = [];
    raw.forEach(function (line) {
      var clean = String(line == null ? '' : line).replace(/\s+/g, ' ').trim();
      // Buang glyph ikon font yang terbaca sebagai teks sampah.
      clean = clean.replace(/[\uE000-\uF8FF]/g, '').trim();
      if (clean) lines.push(clean);
    });
    return lines;
  }

  function parseCountsFromText(text) {
    var flat = String(text || '').replace(/\s+/g, ' ');
    var counts = { newOrders: null, toPack: null, pagination: null };

    var m = flat.match(/New Orders\s*(\d+)/i) ||
      flat.match(/Menunggu Diproses\s*(\d+)/i);
    if (m) counts.newOrders = parseInt(m[1], 10);

    m = flat.match(/To Pack\s*(\d+)/i) ||
      flat.match(/Menunggu Dicetak\s*(\d+)/i);
    if (m) counts.toPack = parseInt(m[1], 10);

    // Paginasi muncul terduplikasi (atas, sticky, bawah). Ambil hasil
    // pertama dan catat berapa kali pola identik muncul, jangan dihitung
    // sebagai paginasi berbeda.
    var pageMatches = flat.match(/\d+\s*-\s*\d+\s+(?:of|dari)\s+\d+/gi) || [];
    m = flat.match(/(\d+)\s*-\s*(\d+)\s+(?:of|dari)\s+(\d+)/i);
    if (m) {
      counts.pagination = {
        start: parseInt(m[1], 10),
        end: parseInt(m[2], 10),
        total: parseInt(m[3], 10),
        occurrences: pageMatches.length
      };
    }
    // Cadangan angka order new dari tab To Pack bila navigasi kiri
    // tidak terbaca.
    if (counts.newOrders == null && counts.toPack != null) {
      counts.newOrders = counts.toPack;
    }
    return counts;
  }

  function expectedShown(counts) {
    if (counts && counts.pagination) {
      return counts.pagination.end - counts.pagination.start + 1;
    }
    if (counts && counts.newOrders != null) return counts.newOrders;
    return null;
  }

  function isZeroState(counts) {
    if (!counts) return true;
    if (counts.newOrders === 0) return true;
    if (counts.pagination && counts.pagination.total === 0) return true;
    return false;
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function toIsoJakarta(year, month, day, hour, minute, second) {
    return year + '-' + pad2(month) + '-' + pad2(day) +
      'T' + pad2(hour) + ':' + pad2(minute) + ':' + pad2(second || 0) + '+07:00';
  }

  // Mendukung beberapa bentuk tanggal yang lazim tampil di daftar order.
  // Bentuk persis di BigSeller menunggu konfirmasi selector/DOM asli.
  function parseDateTime(text) {
    var s = String(text || '');
    var m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) return toIsoJakarta(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0));

    m = s.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) return toIsoJakarta(+m[3], +m[2], +m[1], +m[4], +m[5], +(m[6] || 0));

    m = s.match(/(\d{1,2})\s+([A-Za-z]{3,})\.?\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) {
      var month = MONTHS[m[2].slice(0, 3).toLowerCase()];
      if (month) return toIsoJakarta(+m[3], month, +m[1], +m[4], +m[5], +(m[6] || 0));
    }
    return null;
  }

  /*
   * Waktu berlabel di sel Time, misalnya "Paid 17 Dec 2026 17:09" atau
   * label dan tanggal di baris terpisah. Label harus di awal baris
   * supaya "Prepaid", "Paid Time", dan teks lain tidak tertangkap.
   */
  function parseLabeledTime(lines, label) {
    var pattern = new RegExp('^' + label + '\\b(?! Time)', 'i');
    for (var i = 0; i < lines.length; i++) {
      if (!pattern.test(lines[i])) continue;
      var sameLine = parseDateTime(lines[i]);
      if (sameLine) return sameLine;
      for (var j = i + 1; j < Math.min(i + 3, lines.length); j++) {
        var next = parseDateTime(lines[j]);
        if (next) return next;
      }
      return null;
    }
    return null;
  }

  function parseTimes(lines) {
    var times = {};
    Object.keys(TIME_LABEL_ALIASES).forEach(function (key) {
      var value = '';
      var aliases = TIME_LABEL_ALIASES[key];
      for (var i = 0; i < aliases.length && !value; i++) {
        value = parseLabeledTime(lines, aliases[i]) || '';
      }
      times[key] = value;
    });
    return times;
  }

  function parsePaidAt(lines) {
    return parseLabeledTime(lines, 'Paid') ||
      parseLabeledTime(lines, 'Dibayar');
  }

  function isPriceLine(line) {
    return /^(IDR|Rp)\b/i.test(line) || /^[\d.,]+$/.test(line) ||
      isPriceLabelLine(line);
  }

  /*
   * Ubah token jumlah rupiah menjadi angka bulat. Pemisah ribuan gaya
   * Indonesia (1.234.500) dan Inggris (1,234,500) dua-duanya diterima,
   * begitu juga tanpa pemisah dan dengan pecahan sen di belakang
   * (1.234.500,00 atau 1,234,500.00). Pecahan dibuang, hasil selalu
   * rupiah bulat. Token yang tidak dikenal mengembalikan null.
   */
  function parseMoneyAmount(token) {
    var s = String(token || '').replace(/\s/g, '');
    if (!/^\d[\d.,]*$/.test(s)) return null;
    var m = s.match(/^(\d{1,3}(?:[.,]\d{3})+)(?:[.,]\d{1,2})?$/);
    if (m) return parseInt(m[1].replace(/[.,]/g, ''), 10);
    m = s.match(/^(\d+)[.,]\d{1,2}$/);
    if (m) return parseInt(m[1], 10);
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    return null;
  }

  // Ambil jumlah IDR/Rp pertama dari teks, misalnya "IDR 100.000",
  // "IDR100,000", atau "Rp 100000". Tanpa mata uang mengembalikan null.
  function parseMoney(text) {
    var m = String(text || '').match(/(?:IDR|Rp)\s*(\d[\d.,]*)/i);
    return m ? parseMoneyAmount(m[1]) : null;
  }

  /*
   * Harga satuan dari segmen satu item. Jangkarnya label Unit Price,
   * titik dua bisa fullwidth dan jumlahnya bisa di baris yang sama
   * atau baris berikutnya. Baris diskon tidak pernah diambil.
   */
  function unitPriceInSegment(lines, start, end) {
    for (var i = start; i < end; i++) {
      if (!UNIT_PRICE_RE.test(lines[i])) continue;
      var sameLine = parseMoney(lines[i]);
      if (sameLine != null) return sameLine;
      if (i + 1 < end) {
        var nextLine = parseMoney(lines[i + 1]);
        if (nextLine != null) return nextLine;
      }
      return null;
    }
    return null;
  }

  /*
   * Nilai order adalah jumlah IDR pertama di cell Order Value.
   * safeBlockLines menandainya dengan awalan "Order Value:". Pada jalur
   * cadangan teks halaman, nilai order adalah baris IDR berdiri
   * sendiri pertama yang bukan harga satuan dan bukan diskon. Jumlah
   * sekunder dan persentase sesudahnya diabaikan.
   */
  function orderValueInLines(lines) {
    var i;
    for (i = 0; i < lines.length; i++) {
      if (/^Order Value\s*[:：]/i.test(lines[i])) {
        return parseMoney(lines[i]);
      }
    }
    for (i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (isPriceLabelLine(line)) continue;
      if (i > 0 && isPriceLabelLine(lines[i - 1])) continue;
      if (/^(?:IDR|Rp)\s*\d/i.test(line)) return parseMoney(line);
    }
    return null;
  }

  function isQtyLine(line) {
    return /^[×x]\s*\d+$/i.test(line) ||
      /^(?:qty|quantity|jumlah)\s*[:：]?\s*\d+$/i.test(line) ||
      /^\d+\s*(?:pcs|pc|item|items)$/i.test(line);
  }

  function qtyInLine(line) {
    var text = String(line).trim();
    var m = text.match(/^[×x]\s*(\d+)$/i) ||
      text.match(/^(?:qty|quantity|jumlah)\s*[:：]?\s*(\d+)$/i) ||
      text.match(/^(\d+)\s*(?:pcs|pc|item|items)$/i);
    return m ? parseInt(m[1], 10) : null;
  }

  /*
   * Qty menyatu di akhir baris nama produk, SKU, atau varian,
   * misalnya "Produk Contoh ×1", "ABC-DE-FGH ×1", atau "Hitam ×2"
   * (temuan lapangan 21 Desember 2026: elemen inline qty di kanan
   * atas sel item bisa menyatu dengan baris sebelumnya pada
   * innerText, jadi qty tidak tampil sebagai baris tersendiri dan
   * pagar SKU lemah menolak itemnya). Hanya pola kali di akhir
   * baris yang diterima, angka lain di akhir nama tidak ditangkap.
   * Mengembalikan { text, qty } dengan text sudah dibersihkan dari
   * qty menyatu, atau null bila tidak ada pola itu.
   */
  function splitTrailingQty(line) {
    var m = String(line || '').match(/^(.+?)\s*[×x]\s*(\d{1,3})$/i);
    if (!m) return null;
    var text = m[1].trim();
    var qty = parseInt(m[2], 10);
    if (text.length < 2 || qty < 1) return null;
    // Baris harga dan label tidak pernah membawa qty menyatu.
    if (isPriceLabelLine(text) || /^(?:IDR|Rp)\b/i.test(text)) return null;
    return { text: text, qty: qty };
  }

  function stripTrailingQty(line) {
    var split = splitTrailingQty(line);
    return split ? split.text : line;
  }

  function lineHasQty(line) {
    return isQtyLine(line) || Boolean(splitTrailingQty(line));
  }

  function qtyValueInLine(line) {
    var standalone = qtyInLine(line);
    if (standalone != null) return standalone;
    var trailing = splitTrailingQty(line);
    return trailing ? trailing.qty : null;
  }

  /*
   * Baris ekor item sesudah Unit Price: label diskon, titik dua
   * yang terpisah baris, jumlah uang, dan label Prepaid. Qty asli
   * bisa berada sesudah semua baris ini, paling akhir sel item
   * (bukti lapangan 21 Desember 2026). Pencarian qty maju hanya
   * melewati baris ekor ini. Baris teks lain adalah awal item
   * berikutnya atau kolom lain, jadi qty sesudahnya bukan milik
   * item ini dan pencarian berhenti.
   */
  function isItemTailLine(line, allowBareAmount) {
    var clean = String(line || '').trim();
    return DISCOUNT_RE.test(clean) ||
      /^[:：]$/.test(clean) ||
      /^[:：]?\s*(?:IDR|Rp)\s*\d[\d.,]*$/i.test(clean) ||
      // Angka telanjang hanya jumlah diskon bila persis sesudah
      // label diskon atau titik dua. Tanpa konteks itu angka yang
      // sama bisa SKU angka pendek, jadi pencarian mundur tidak
      // boleh berhenti karenanya.
      Boolean(allowBareAmount && /^[\d.,]+$/.test(clean)) ||
      /^Prepaid$/i.test(clean);
  }

  function qtyIndexAfterUnitPrice(lines, unitPriceIndex, sectionEnd) {
    var afterDiscountLabel = false;
    for (var i = unitPriceIndex + 1; i < sectionEnd; i++) {
      if (isQtyLine(lines[i])) return i;
      if (UNIT_PRICE_RE.test(lines[i]) || isItemBoundaryLine(lines[i])) {
        return -1;
      }
      if (!isItemTailLine(lines[i], afterDiscountLabel)) return -1;
      afterDiscountLabel = DISCOUNT_RE.test(lines[i]) ||
        /^[:：]$/.test(lines[i].trim());
    }
    return -1;
  }

  /*
   * Qty sebelum Unit Price, misalnya qty di kanan atas sesudah nama
   * produk atau qty menyatu di baris nama, SKU, atau varian.
   * Pencarian mundur berhenti di ekor item sebelumnya, yaitu label
   * harga, diskon, atau jumlah uang sesudah Unit Price sebelumnya,
   * supaya qty akhir item sebelumnya tidak dipinjam item ini.
   */
  function qtyIndexBeforeUnitPrice(lines, unitPriceIndex,
      previousUnitPriceIndex, sectionStart) {
    for (var i = unitPriceIndex - 1;
         i > previousUnitPriceIndex && i >= sectionStart; i--) {
      if (lineHasQty(lines[i])) return i;
      if (isItemBoundaryLine(lines[i]) || isPriceLabelLine(lines[i]) ||
          isItemTailLine(lines[i])) {
        return -1;
      }
    }
    return -1;
  }

  // Qty angka telanjang hanya diterima di segmen item sesudah SKU atau
  // Unit Price, nilainya kecil, dan barisnya bukan harga atau tanggal.
  function bareQtyInSegment(lines, start, end, skuIndex) {
    for (var i = Math.max(start, skuIndex); i < end; i++) {
      if (!/^\d{1,3}$/.test(lines[i])) continue;
      var value = parseInt(lines[i], 10);
      if (value >= 1 && value <= 999) return value;
    }
    return null;
  }

  var ITEM_DETAILS_START = 'Item details:';
  var ITEM_DETAILS_END = 'Akhir Item details';

  /*
   * Skor token SKU telanjang, tanpa label SKU:. Angka murni panjang
   * dan token berstrip atau bertitik yang memuat angka adalah bentuk
   * kuat. Token alfanumerik berangka tanpa pemisah bentuk sedang.
   * Kata polos tanpa angka tidak pernah dianggap SKU, karena varian
   * seperti nama warna bentuknya begitu. Jumlah uang berpemisah
   * ribuan dan tanggal juga ditolak.
   */
  function bareSkuScore(line) {
    if (!line || line.length < 3 || line.length > 40) return 0;
    if (!/^[A-Za-z0-9]+(?:[-.][A-Za-z0-9]+)*$/.test(line)) return 0;
    if (!/\d/.test(line)) return 0;
    if (/^BS[0-9A-Z]+$/i.test(line)) return 0;
    // Nomor order marketplace bukan SKU.
    if (/^[A-Z0-9]{14}$/.test(line) || /^\d{16,20}$/.test(line)) return 0;
    if (/-ID-/i.test(line)) return 0;
    if (/^\d{4}-\d{2}-\d{2}$/.test(line)) return 0;
    if (/^\d{1,3}(?:[.,]\d{3})+$/.test(line)) return 0;
    if (/^\d+$/.test(line)) return line.length >= 5 ? 50 : 0;
    if (/[-.]/.test(line)) return 50;
    return 35;
  }

  /*
   * Skor SKU berspasi seperti "ABC 2KV" (temuan lapangan 17 Desember
   * 2026, order terlewat karena SKU-nya mengandung spasi tanpa strip).
   * Hanya bentuk pendek: 2 sampai 3 token alfanumerik, total maksimal
   * 20 karakter, memuat huruf dan angka. Nama produk panjang, nama
   * kurir, dan nama marketplace ditolak. Pemakai membatasi kandidat
   * ini ke posisi SKU persis, satu atau dua baris sebelum Unit Price,
   * supaya varian dan nama produk pendek berangka tidak tertangkap.
   */
  function spacedSkuScore(line) {
    if (!line || line.length > 20) return 0;
    if (!/^[A-Za-z0-9]+(?: [A-Za-z0-9]+){1,2}$/.test(line)) return 0;
    if (!/[A-Za-z]/.test(line) || !/\d/.test(line)) return 0;
    // Pola terbukti "ABC 2KV": ada token yang mencampur huruf dan
    // angka. Tanpa syarat ini varian seperti "Tablet 11 inci" ikut
    // tertangkap sebagai SKU berspasi.
    var hasMixedToken = line.split(' ').some(function (token) {
      return /[A-Za-z]/.test(token) && /\d/.test(token);
    });
    if (!hasMixedToken) return 0;
    var tokens = line.split(' ');
    for (var i = 0; i < tokens.length; i++) {
      if (tokens[i].length > 8) return 0;
    }
    if (isShippingLine(line)) return 0;
    if (MARKETPLACES.indexOf(line) !== -1) return 0;
    return 45;
  }

  /*
   * Skor SKU bentuk lemah (temuan lapangan 18 Desember 2026): angka
   * pendek 3 sampai 4 digit dan huruf kapital semua tanpa angka.
   * Temuan 21 Desember 2026 menambah segmen huruf kapital berstrip
   * tanpa angka, misalnya ABC-DE-FGH. Bentuk ini di luar konteks
   * tidak bisa dibedakan dari varian, ukuran, atau kata biasa, jadi
   * pemakai hanya menerimanya di posisi SKU persis, satu atau dua
   * baris sebelum Unit Price, dan hanya bila qty item terbaca di
   * segmen item yang sama. Nama kurir, marketplace, status, dan kata
   * varian lazim ditolak, termasuk bila muncul sebagai segmen,
   * supaya varian seperti BLACK-WHITE tidak tertangkap. Huruf
   * kecil atau campuran tidak diterima: varian tampil begitu, SKU
   * huruf semua yang terbukti kapital semua.
   */
  var VARIANT_WORDS = [
    'DEFAULT', 'BLACK', 'WHITE', 'HITAM', 'PUTIH', 'MERAH', 'BIRU',
    'HIJAU', 'KUNING', 'PINK', 'GREY', 'GRAY', 'SILVER', 'GOLD',
    'BLUE', 'RED', 'GREEN', 'YELLOW', 'PURPLE', 'ORANGE', 'BROWN',
    'PREPAID', 'NEW', 'SHIPPED', 'COMPLETED', 'CANCELED', 'CANCELLED',
    'UNPAID', 'PENDING', 'PROCESSED'
  ];
  // Segmen yang menandai kurir, layanan kirim, atau status bila
  // muncul di token berstrip huruf semua. Token seperti SPX-HEMAT,
  // JNE-REGULER, atau SHIPPING-COMPLETED bukan SKU.
  var NON_SKU_SEGMENTS = VARIANT_WORDS.concat([
    'SPX', 'JNE', 'GRAB', 'GOJEK', 'GOSEND', 'ANTERAJA', 'SICEPAT',
    'NINJA', 'HEMAT', 'REGULER', 'INSTANT', 'EXPRESS', 'CARGO',
    'STANDARD', 'PRIORITAS', 'SAME', 'DAY', 'PROCESS', 'SHIPPING',
    'TRANSIT', 'DELIVERED', 'AWAITING', 'READY', 'SHIPMENT',
    'PICKUP', 'RETURN', 'REFUND', 'VOIDED'
  ]);
  function weakHyphenSkuScore(line) {
    if (!line || line.length > 24) return 0;
    // Dua sampai empat segmen huruf kapital, tiap segmen 2 sampai
    // 8 huruf. Batas ketat ini menolak kata berstrip panjang dan
    // segmen satu huruf yang lebih mirip singkatan varian.
    if (!/^[A-Z]{2,8}(?:-[A-Z]{2,8}){1,3}$/.test(line)) return 0;
    if (isShippingLine(line)) return 0;
    var segments = line.split('-');
    for (var i = 0; i < segments.length; i++) {
      if (NON_SKU_SEGMENTS.indexOf(segments[i]) !== -1) return 0;
      if (MARKETPLACES.some(function (name) {
        return name.toUpperCase() === segments[i];
      })) return 0;
    }
    return 42;
  }
  function weakSkuScore(line) {
    if (!line) return 0;
    if (/^\d{3,4}$/.test(line)) return 42;
    if (weakHyphenSkuScore(line)) return 42;
    if (!/^[A-Z]{4,20}$/.test(line)) return 0;
    if (VARIANT_WORDS.indexOf(line) !== -1) return 0;
    if (isShippingLine(line)) return 0;
    if (MARKETPLACES.some(function (name) {
      return name.toUpperCase() === line;
    })) return 0;
    return 42;
  }

  /*
   * Skor SKU berstrip lalu spasi kata kapital, misalnya
   * ABCD-8802-BLACK MELANGE (temuan lapangan 21 Desember 2026).
   * Gabungan strip dan spasi sekaligus tidak diterima jalur lain:
   * bareSkuScore satu token, spacedSkuScore token polos tanpa
   * strip, weakHyphenSkuScore segmen huruf tanpa angka dan spasi.
   * Bentuknya ketat: token pertama berstrip memuat huruf dan angka,
   * diikuti tepat satu kata kapital sesudah spasi, total maksimal
   * 30 karakter. Kata warna di dalam token berangka, misalnya
   * BLACK, tidak ditolak, konsisten dengan bareSkuScore yang sudah
   * menerimanya. Nama kurir dan marketplace ditolak, termasuk
   * segmen kurir di awal token, supaya baris layanan kirim
   * berstrip berspasi tidak tertangkap. Pemakai membatasi kandidat
   * ini ke posisi SKU persis dengan qty terbaca di segmen item, seperti SKU lemah
   * lain, karena bentuk ini mirip varian berstrip berangka diikuti
   * kata warna.
   */
  function hyphenSpacedSkuScore(line) {
    if (!line || line.length > 30) return 0;
    var m = line.match(/^([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+) ([A-Z]{2,12})$/);
    if (!m) return 0;
    if (!/[A-Za-z]/.test(m[1]) || !/\d/.test(m[1])) return 0;
    if (/-ID-/i.test(m[1])) return 0;
    if (isShippingLine(line)) return 0;
    var firstSegment = m[1].split('-')[0].toUpperCase();
    if (['SPX', 'JNE', 'GRAB', 'GOJEK', 'GOSEND', 'ANTERAJA',
      'SICEPAT', 'NINJA'].indexOf(firstSegment) !== -1) return 0;
    if (MARKETPLACES.some(function (name) {
      return name.toUpperCase() === firstSegment ||
        name.toUpperCase() === m[2];
    })) return 0;
    return 44;
  }

  /*
   * SKU bundling bertanda tambah, misalnya AB77825 + 100119872
   * (temuan lapangan 21 Desember 2026). Dicatat satu baris apa
   * adanya, tidak dipecah baris komponen: harga satuan hanya satu
   * untuk gabungan, memecahnya membuat Nilai Order terhitung dua
   * kali. Syaratnya dua sampai tiga komponen yang masing-masing
   * lolos bareSkuScore. Hasilnya bentuk kanonis KOMPONEN1 +
   * KOMPONEN2 dengan spasi seragam, supaya tampilan plus tanpa
   * spasi menghasilkan kunci anti dobel yang sama. Mengembalikan
   * string kanonis, atau null bila bukan bundling yang sah.
   * Pemakai membatasi kandidat ini ke posisi SKU persis dengan qty
   * terbaca, seperti SKU lemah lain.
   */
  function bundleSkuCanonical(line) {
    if (!line || line.indexOf('+') === -1 || line.length > 60) return null;
    var components = line.split('+').map(function (part) {
      return part.trim();
    });
    if (components.length < 2 || components.length > 3) return null;
    for (var i = 0; i < components.length; i++) {
      if (!bareSkuScore(components[i])) return null;
    }
    if (isShippingLine(line)) return null;
    return components.join(' + ');
  }

  /*
   * Skor SKU bertanda pagar, misalnya CONTOH#12345 (temuan lapangan
   * 23 Desember 2026, order Completed dilewati kurang item karena
   * tanda pagar ditolak semua pola SKU). Bentuknya ketat: tepat
   * satu tanda pagar di antara dua segmen alfanumerik, tiap segmen
   * 2 sampai 20 karakter, total maksimal 40, dan keseluruhan token
   * memuat huruf sekaligus angka. Pagar di awal atau akhir dan
   * pagar ganda gugur oleh pola itu sendiri. Nama produk yang
   * kebetulan berpagar tidak tertangkap: nama produk ber-spasi
   * tidak cocok pola satu token ini, dan pemakai membatasi
   * kandidat ke posisi SKU persis, satu atau dua baris sebelum
   * Unit Price atau tiga baris bila varian terduplikasi persis,
   * dengan qty terbaca di segmen item yang sama. Segmen kurir,
   * marketplace, status, dan kata varian ditolak seperti bentuk
   * lemah lain.
   */
  function hashSkuScore(line) {
    if (!line || line.length > 40) return 0;
    var m = line.match(/^([A-Za-z0-9]{2,20})#([A-Za-z0-9]{2,20})$/);
    if (!m) return 0;
    if (!/[A-Za-z]/.test(line) || !/\d/.test(line)) return 0;
    if (/^BS[0-9A-Z]*$/i.test(m[1])) return 0;
    if (isShippingLine(line)) return 0;
    var segments = [m[1].toUpperCase(), m[2].toUpperCase()];
    for (var i = 0; i < segments.length; i++) {
      if (NON_SKU_SEGMENTS.indexOf(segments[i]) !== -1) return 0;
      if (MARKETPLACES.some(function (name) {
        return name.toUpperCase() === segments[i];
      })) return 0;
    }
    return 46;
  }

  function isItemBoundaryLine(line) {
    return line === ITEM_DETAILS_START || line === ITEM_DETAILS_END ||
      /^Order Value\s*[:：]/i.test(line) ||
      /^#?BS[0-9A-Z]+$/i.test(line) ||
      /Buyer-designated Logistics/i.test(line) ||
      /Jasa Kirim yang Dipilih Pembeli/i.test(line) ||
      new RegExp('^(' + MARKETPLACES.join('|') + ')\\s*:', 'i').test(line) ||
      new RegExp('^(' + MARKETPLACES.join('|') + ')-ID-', 'i').test(line) ||
      new RegExp('^(' + TIME_LABELS.join('|') + ')\\b', 'i').test(line) ||
      /^Cancelation Reason\s*:/i.test(line) ||
      /^Cancellation Reason\s*:/i.test(line) ||
      MARKETPLACE_STATUSES.indexOf(line) !== -1 ||
      SYSTEM_STATUSES.indexOf(line) !== -1;
  }

  /*
   * Cari SKU dari tiga jangkar, urutan kekuatan menurun:
   * 1. Label SKU: eksplisit.
   * 2. Token telanjang dalam konteks sel item. Setiap baris Unit Price
   *    yang diikuti qty dalam jarak dekat adalah jangkar satu item.
   *    SKU dicari beberapa baris sebelum Unit Price, karena urutan
   *    tampilnya SKU, varian, Unit Price, qty. Posisi dua baris
   *    sebelum Unit Price diberi bonus terbesar, sebab di situlah SKU
   *    berada bila varian tampil, dan token kuat di posisi varian atau
   *    nama produk tidak mengalahkan SKU sebenarnya. Bila jalur cell
   *    tersedia, pencarian dibatasi isi kolom Item details saja,
   *    supaya nomor order, resi, dan tanggal di kolom lain tidak
   *    pernah tertangkap. Pada jalur cadangan teks halaman, konteks
   *    Unit Price dan qty yang sama tetap menjaga hal itu, karena
   *    nomor order dan resi tidak diikuti pola tersebut.
   * 3. Cadangan lama token berstrip atau bertitik berhuruf dan
   *    berangka, hanya bila dua jangkar di atas tidak menemukan apa
   *    pun, misalnya baris Unit Price tidak tampil.
   */
  function findSkuOccurrences(lines) {
    var found = [];
    var usedIndexes = {};
    lines.forEach(function (line, index) {
      var m = line.match(/^SKU\s*:\s*(\S+(?: \S+){0,2})$/i) ||
        line.match(/\bSKU\s*:\s*([A-Za-z0-9][A-Za-z0-9.\-_#]*)/i);
      if (m && m[1].length > 40) m = null;
      if (m) {
        found.push({ index: index, sku: m[1] });
        usedIndexes[index] = true;
      }
    });

    var sectionStart = 0;
    var sectionEnd = lines.length;
    var startMarker = lines.indexOf(ITEM_DETAILS_START);
    if (startMarker !== -1) {
      sectionStart = startMarker + 1;
      var endMarker = lines.indexOf(ITEM_DETAILS_END, sectionStart);
      if (endMarker !== -1) sectionEnd = endMarker;
    }

    var positionBonus = { 1: 6, 2: 10, 3: 6, 4: 0 };
    var usedQtyIndexes = {};
    var lastUnitPriceIndex = sectionStart - 1;
    for (var u = sectionStart; u < sectionEnd; u++) {
      if (!UNIT_PRICE_RE.test(lines[u])) continue;
      // SKU berlabel di dekat Unit Price ini sudah mewakili itemnya,
      // jangkar telanjang tidak boleh menambah item bayangan.
      var labeledNearby = found.some(function (entry) {
        return entry.index < u && entry.index > lastUnitPriceIndex;
      });
      var previousUnitPriceIndex = lastUnitPriceIndex;
      lastUnitPriceIndex = u;
      if (labeledNearby) continue;
      // Qty dicari di seluruh segmen item ini. Urutan asli bisa
      // menaruh qty paling akhir sesudah dua baris diskon, jauh
      // sesudah Unit Price, atau sebelum SKU di kanan atas sel.
      // Satu baris qty tidak dipakai ulang untuk dua jangkar Unit
      // Price, supaya qty akhir item sebelumnya tidak meloloskan
      // SKU lemah item berikutnya yang qty-nya hilang.
      var qtyIndex = qtyIndexAfterUnitPrice(lines, u, sectionEnd);
      if (qtyIndex === -1 || usedQtyIndexes[qtyIndex]) {
        qtyIndex = qtyIndexBeforeUnitPrice(
          lines, u, previousUnitPriceIndex, sectionStart);
      }
      var qtyNearby = qtyIndex !== -1 && !usedQtyIndexes[qtyIndex];
      if (qtyNearby) usedQtyIndexes[qtyIndex] = true;
      var best = null;
      for (var d = 1; d <= 4; d++) {
        var index = u - d;
        if (index < sectionStart) break;
        var line = stripTrailingQty(lines[index]);
        if (isQtyLine(line) || isPriceLabelLine(line) ||
            isItemBoundaryLine(line)) break;
        var score = bareSkuScore(line);
        var skuValue = line;
        if (!score && d <= 2) score = spacedSkuScore(line);
        // SKU bentuk lemah hanya di posisi SKU persis dan hanya
        // dengan qty item terbaca. Di dua baris sebelum Unit Price
        // posisinya di antara nama produk atau qty dan varian. Di
        // satu baris sebelum Unit Price posisinya di antara nama
        // produk atau qty dan Unit Price, kecuali baris di atasnya
        // sendiri berbentuk SKU: maka kandidat ini lebih mungkin
        // varian dan SKU sebenarnya adalah baris di atasnya. SKU
        // berstrip berspasi dan SKU bundling memakai pagar yang
        // sama; bundling disimpan dalam bentuk kanonisnya.
        // Jarak tiga baris hanya diterima bila dua baris di antara
        // SKU dan Unit Price adalah varian yang terduplikasi persis
        // dua baris, misalnya varian yang sama tampil dua kali
        // berurutan. Tanpa duplikat itu posisi tiga baris tetap
        // ditolak, seperti uji posisi salah sebelumnya.
        var duplicatedVariantBetween = d === 3 &&
          stripTrailingQty(lines[u - 2]) ===
            stripTrailingQty(lines[u - 1]) &&
          !isQtyLine(lines[u - 1]) && !isPriceLabelLine(lines[u - 1]) &&
          !isItemBoundaryLine(lines[u - 1]);
        if (!score && (d <= 2 || duplicatedVariantBetween) && qtyNearby) {
          var above = index > sectionStart
            ? stripTrailingQty(lines[index - 1]) : '';
          var aboveIsSkuLike = bareSkuScore(above) || weakSkuScore(above) ||
            spacedSkuScore(above) || hyphenSpacedSkuScore(above) ||
            bundleSkuCanonical(above) || hashSkuScore(above);
          if (d >= 2 || !aboveIsSkuLike) {
            var bundle = bundleSkuCanonical(line);
            if (bundle) {
              score = 48;
              skuValue = bundle;
            } else {
              score = hyphenSpacedSkuScore(line) || hashSkuScore(line) ||
                weakSkuScore(line);
            }
          }
        }
        if (!score) continue;
        score += positionBonus[d];
        if (!best || score > best.score) {
          best = { index: index, sku: skuValue, score: score };
        }
      }
      // Urutan tampil bisa berbeda: SKU sesudah Unit Price dicari
      // beberapa baris ke depan bila di belakang tidak ketemu.
      if (!best) {
        for (var f = 1; f <= 4 && u + f < sectionEnd; f++) {
          var forward = lines[u + f];
          if (isQtyLine(forward) || isPriceLabelLine(forward) ||
              isItemBoundaryLine(forward)) continue;
          var forwardScore = bareSkuScore(forward);
          if (forwardScore >= 50) {
            best = { index: u + f, sku: forward, score: forwardScore };
            break;
          }
        }
      }
      // Tanpa qty di dekatnya, hanya SKU bentuk kuat yang diterima,
      // supaya token acak di dekat harga tidak tertangkap.
      if (best && !qtyNearby && best.score < 50) best = null;
      if (best && !usedIndexes[best.index]) {
        found.push({ index: best.index, sku: best.sku });
        usedIndexes[best.index] = true;
      }
    }

    if (!found.length) {
      lines.forEach(function (line, index) {
        if (index < sectionStart || index >= sectionEnd) return;
        if (!/^[A-Za-z0-9]+(?:[-.][A-Za-z0-9]+)+$/.test(line)) return;
        if (!/[A-Za-z]/.test(line) || !/\d/.test(line)) return;
        if (/-ID-/i.test(line)) return;
        if (/^\d{4}-\d{2}-\d{2}$/.test(line)) return;
        found.push({ index: index, sku: line });
      });
    }

    found.sort(function (a, b) { return a.index - b.index; });
    return found;
  }

  /*
   * Baris pengiriman yang berdiri sendiri sebelum SKU, misalnya nama
   * kurir pilihan pembeli pada pita kepala order. Baris seperti ini
   * bukan nama produk. Di akun yang sel itemnya tidak menampilkan
   * nama produk, baris kurir inilah kandidat terdekat sebelum SKU,
   * jadi tanpa saringan ini kolom Nama Produk terisi nama kurir.
   */
  function isShippingLine(line) {
    var clean = String(line || '').replace(/\s+/g, ' ').trim();
    if (!clean) return false;
    if (/Buyer-designated Logistics/i.test(clean)) return true;
    if (/Jasa Kirim yang Dipilih Pembeli/i.test(clean)) return true;
    if (/^(?:Shopee|TikTok|Tokopedia|Lazada|Blibli)-ID-/i.test(clean)) return true;
    for (var i = 0; i < COURIERS.length; i++) {
      if (clean.toLowerCase() === COURIERS[i].toLowerCase()) return true;
    }
    // Baris pendek yang diawali nama kurir, misalnya varian layanan
    // yang belum ada di daftar. Nama produk asli yang panjang tidak
    // ikut tersaring karena batas kata dan panjang ini.
    if (clean.length <= 30 && clean.split(' ').length <= 4 &&
        /^(?:SPX|JNE|J&T|Anteraja|SiCepat|Sicepat|GoSend|Gosend|Gojek|Grab|GrabExpress|Ninja Xpress|ID Express)\b/i.test(clean)) {
      return true;
    }
    return false;
  }

  /*
   * Nama produk dicari mundur dari SKU, tetapi berhenti di batas item
   * sebelumnya. Tanpa batas ini, varian item sebelumnya terbaca
   * sebagai nama produk item berikutnya pada akun yang sel itemnya
   * tidak menampilkan nama produk sama sekali. Nama yang memang
   * tidak tampil menghasilkan string kosong, tidak dikarang dari
   * varian atau field lain.
   */
  function productNameBefore(lines, skuIndex, segmentStart) {
    // Awal segmen item bisa sebelum SKU walau nama lengkap tidak
    // ketemu: qty berdiri sendiri dan nama terpotong berelipsis
    // yang ditemui selama pencarian mundur adalah milik item ini,
    // jadi segmen dimulai dari baris paling awal di antara keduanya
    // supaya qty-nya tidak terbuang. Pencarian berhenti di baris
    // harga item sebelumnya, jadi qty item sebelumnya tidak ikut.
    var qtyHint = skuIndex;
    var ellipsisHint = skuIndex;
    for (var i = skuIndex - 1; i >= segmentStart; i--) {
      var line = stripTrailingQty(lines[i]);
      // Qty bisa tampil di antara nama produk dan SKU, di kanan atas
      // sel item antarmuka Indonesia. Lewati qty, jangan berhenti,
      // supaya nama di atasnya tetap ketemu. Baris harga item
      // sebelumnya tetap jadi batas berhenti.
      if (isQtyLine(line)) {
        if (i < qtyHint) qtyHint = i;
        continue;
      }
      if (isPriceLabelLine(line) ||
          line === ITEM_DETAILS_START || line === ITEM_DETAILS_END ||
          /^Order Value\s*[:：]/i.test(line)) break;
      if (isItemBoundaryLine(line)) continue;
      if (isShippingLine(line)) continue;
      if (isPriceLine(line)) continue;
      if (/^SKU\s*:/i.test(line)) continue;
      if (/^(Variant|Varian)\s*:/i.test(line)) continue;
      if (bareSkuScore(line) >= 35) continue;
      if (spacedSkuScore(line)) continue;
      // SKU huruf berstrip, berstrip berspasi, dan bundling item
      // sebelumnya bukan nama produk item ini. Bentuk lemah lain
      // tidak disaring di sini, karena kata kapital tunggal bisa
      // memang varian atau nama pendek.
      if (weakHyphenSkuScore(line)) continue;
      if (hyphenSpacedSkuScore(line)) continue;
      if (bundleSkuCanonical(line)) continue;
      if (hashSkuScore(line)) continue;
      // Nama terpotong berelipsis adalah duplikat versi lengkapnya.
      // Bila versi lengkapnya tidak tampil, baris ini tetap awal
      // segmen item supaya qty di sekitarnya ikut terbaca.
      if (/(\.\.\.|…)\s*$/.test(line)) {
        if (i < ellipsisHint) ellipsisHint = i;
        continue;
      }
      if (line.length < 3) continue;
      return { name: line, index: i };
    }
    // Qty berdiri sendiri sebelum SKU hanya awal segmen bila ada
    // nama terpotong di sekitarnya atau ini item pertama. Pada
    // item berikutnya tanpa nama, qty itu milik item sebelumnya
    // yang tampil sesudah Unit Price-nya, jadi segmen tetap mulai
    // di SKU dan qty item ini dicari sesudah harga seperti biasa.
    if (ellipsisHint < skuIndex) return { name: '', index: ellipsisHint };
    if (segmentStart === 0 && qtyHint < skuIndex) {
      return { name: '', index: qtyHint };
    }
    return { name: '', index: skuIndex };
  }

  // Varian kadang terduplikasi persis dalam satu baris, misalnya
  // "Hitam Hitam" atau "Ukuran L Ukuran L". Pengulangan persis
  // seperti itu dilipat menjadi satu. Varian yang memang terdiri
  // dari kata berbeda tidak berubah.
  function cleanVariant(value) {
    var clean = String(value || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean === '--') return '';
    var words = clean.split(' ');
    for (var unit = 1; unit <= Math.floor(words.length / 2); unit++) {
      if (words.length % unit !== 0) continue;
      var chunk = words.slice(0, unit).join(' ');
      var repeated = true;
      for (var i = unit; i < words.length; i += unit) {
        if (words.slice(i, i + unit).join(' ') !== chunk) {
          repeated = false;
          break;
        }
      }
      if (repeated) return chunk;
    }
    return clean;
  }

  function variantInSegment(lines, start, end, skuIndex) {
    for (var i = start; i < end; i++) {
      var m = lines[i].match(/^(?:Variant|Varian)\s*:\s*(.+)$/i);
      if (m) return cleanVariant(stripTrailingQty(m[1].trim()));
    }
    var after = lines[skuIndex + 1] != null
      ? stripTrailingQty(lines[skuIndex + 1]) : lines[skuIndex + 1];
    if (after && after !== '--' && !isPriceLine(after) && !isQtyLine(after) &&
        !/^(SKU|Paid|Prepaid|Dibayar|Dibuat)\b/i.test(after) &&
        !isPriceLabelLine(after) &&
        !isItemBoundaryLine(after) && bareSkuScore(after) < 35 &&
        !spacedSkuScore(after) && !weakHyphenSkuScore(after) &&
        !hyphenSpacedSkuScore(after) && !bundleSkuCanonical(after) &&
        !hashSkuScore(after) &&
        after.length <= 60) {
      return cleanVariant(after);
    }
    return '';
  }

  function parseItems(lines) {
    var skus = findSkuOccurrences(lines);
    // Kelompok item dimulai dari nama produknya. Batas ini penting
    // supaya qty item sebelumnya tidak terbaca sebagai qty item ini.
    // Heuristik pecah multi-SKU ini belum terverifikasi di order asli.
    var groups = skus.map(function (entry, position) {
      var searchStart = position === 0 ? 0 : skus[position - 1].index + 1;
      var found = productNameBefore(lines, entry.index, searchStart);
      return { sku: entry.sku, skuIndex: entry.index, name: found.name, start: found.index };
    });

    var items = [];
    var usedQtyIndexes = {};
    groups.forEach(function (group, position) {
      var segmentEnd = position + 1 < groups.length ? groups[position + 1].start : lines.length;

      // Satu baris qty hanya milik satu item. Qty akhir item
      // sebelumnya dan qty sebelum SKU item berikutnya bisa
      // berurutan tanpa nama produk di antaranya; tanpa penanda
      // terpakai ini qty kedua hilang atau tertukar antar item.
      var qty = null;
      for (var i = group.start; i < segmentEnd; i++) {
        if (usedQtyIndexes[i]) continue;
        var q = qtyInLine(lines[i]);
        if (q != null) {
          qty = q;
          usedQtyIndexes[i] = true;
          break;
        }
      }
      // Qty menyatu di akhir baris nama produk, SKU, atau varian.
      // Dibatasi baris-baris itu saja supaya angka kali di kolom
      // lain sesudah segmen item tidak tertangkap.
      if (qty == null) {
        for (var t = group.start;
             t < Math.min(group.skuIndex + 2, segmentEnd); t++) {
          if (usedQtyIndexes[t]) continue;
          var trailing = splitTrailingQty(lines[t]);
          if (trailing) {
            qty = trailing.qty;
            usedQtyIndexes[t] = true;
            break;
          }
        }
      }
      // Item tanpa nama produk bisa menaruh qty persis sebelum
      // SKU, sesudah qty akhir item sebelumnya. Baris qty yang
      // belum terpakai di antara SKU sebelumnya dan SKU ini adalah
      // milik item ini, bukan item sebelumnya yang qty-nya sudah
      // ketemu lebih dulu di segmennya.
      if (qty == null && position > 0 && items[position - 1].qty) {
        for (var b = group.skuIndex - 1;
             b > groups[position - 1].skuIndex; b--) {
          if (usedQtyIndexes[b]) continue;
          var beforeQty = qtyValueInLine(lines[b]);
          if (beforeQty != null) {
            qty = beforeQty;
            usedQtyIndexes[b] = true;
            break;
          }
          if (isPriceLabelLine(lines[b]) || isItemTailLine(lines[b])) break;
        }
      }
      if (qty == null) {
        qty = bareQtyInSegment(lines, group.start, segmentEnd, group.skuIndex);
      }

      items.push({
        sku: group.sku,
        productName: group.name,
        variant: variantInSegment(lines, group.start, segmentEnd, group.skuIndex),
        qty: qty,
        unitPrice: unitPriceInSegment(lines, group.start, segmentEnd)
      });
    });

    // Isi cell item bisa terduplikasi pada pembacaan teks. Gabungkan
    // item ber-SKU sama, pilih nama terpanjang tanpa elipsis dan qty
    // pertama yang terbaca. Kunci anti dobel memang per SKU, jadi satu
    // baris per SKU adalah bentuk akhirnya.
    var merged = [];
    var bySku = {};
    items.forEach(function (item) {
      var existing = bySku[item.sku];
      if (!existing) {
        bySku[item.sku] = item;
        merged.push(item);
        return;
      }
      if (item.productName.length > existing.productName.length) {
        existing.productName = item.productName;
      }
      if (!existing.variant && item.variant) existing.variant = item.variant;
      if (!existing.qty && item.qty) existing.qty = item.qty;
      if (existing.unitPrice == null && item.unitPrice != null) {
        existing.unitPrice = item.unitPrice;
      }
    });
    return merged;
  }

  /*
   * options.allowMissingPaid: pada sinkron rentang order Unpaid dan
   * batal sebelum bayar tetap diparse supaya bisa disaring keluar
   * berdasarkan ketiadaan tanggal bayar, bukan menggagalkan sinkron.
   */
  function parseOrderBlock(input, options) {
    var opts = options || {};
    var lines = normalizeLines(input);
    var text = lines.join('\n');
    var order = {
      orderNoMarketplace: '',
      orderNoBigSeller: '',
      marketplace: '',
      store: '',
      paidAt: '',
      times: {},
      shipping: '',
      systemStatus: '',
      marketplaceStatus: '',
      orderValue: null,
      items: [],
      priceWarnings: []
    };

    var bs = text.match(/\bBS[0-9A-Z]{6,}\b/);
    if (bs) order.orderNoBigSeller = bs[0];

    lines.forEach(function (line) {
      var m = line.match(new RegExp('^(' + MARKETPLACES.join('|') + ')\\s*:\\s*(.+)$', 'i'));
      if (m && !order.store) {
        order.marketplace = MARKETPLACES.filter(function (name) {
          return name.toLowerCase() === m[1].toLowerCase();
        })[0] || m[1];
        order.store = m[2].trim();
      }
    });

    // Nomor order marketplace: berlabel lebih dulu, lalu pola terbukti
    // Shopee 14 karakter alfanumerik dan TikTok 16 sampai 20 digit.
    var labeled = text.match(/Order\s*No\.?\s*:?\s*([A-Za-z0-9]{10,})/i);
    if (labeled && !/^BS/i.test(labeled[1])) {
      order.orderNoMarketplace = labeled[1];
    } else {
      // Token pertama yang cocok pola panjang. Sisa baris atau cell
      // tidak dibaca, supaya username pembeli tidak ikut terbawa.
      outer:
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (/^SKU\s*:/i.test(line)) continue;
        var tokens = line.split(/\s+/);
        for (var t = 0; t < tokens.length; t++) {
          if (/^\d{16,20}$/.test(tokens[t]) || /^[A-Z0-9]{14}$/.test(tokens[t])) {
            order.orderNoMarketplace = tokens[t];
            break outer;
          }
        }
      }
    }

    order.times = parseTimes(lines);
    order.paidAt = order.times.paid || '';

    var channel = text.match(/\b(?:Shopee|TikTok|Tokopedia|Lazada|Blibli)-ID-[A-Za-z0-9&+.\- ]+/);
    if (channel) {
      // Segmen pertama cell Logistics saja. Buang [ Pickup ] dan nomor
      // resi kurung siku sesudahnya.
      order.shipping = channel[0].split('[')[0].replace(/\s+/g, ' ').trim();
    } else {
      var designated = text.match(/Buyer-designated Logistics\s*[:：]\s*(.+)/i) ||
        text.match(/Jasa Kirim yang Dipilih Pembeli\s*[:：]\s*(.+)/i);
      if (designated && designated[1].trim() !== '--') {
        order.shipping = designated[1].trim();
      }
      else {
        // Cadangan terakhir: baris yang isinya persis nama kurir.
        // Pencarian substring di seluruh blok salah menangkap nama
        // marketplace dari baris toko, misalnya order belum dibayar
        // yang pengirimannya masih kosong.
        for (var c = 0; c < COURIERS.length && !order.shipping; c++) {
          for (var l = 0; l < lines.length; l++) {
            if (lines[l].toLowerCase() === COURIERS[c].toLowerCase() &&
                MARKETPLACES.indexOf(COURIERS[c]) === -1) {
              order.shipping = COURIERS[c];
              break;
            }
          }
        }
      }
    }

    // Status dibaca dari baris yang isinya persis nama status. Sel
    // Marketplace Status tampil sebelum sel System Status, jadi
    // kemunculan terakhir yang cocok daftar sistem adalah status
    // sistem, dan kemunculan pertama yang cocok daftar marketplace
    // adalah status marketplace. Nama yang ada di dua daftar,
    // misalnya Completed dan Unpaid, terbaca benar dengan cara ini.
    var systemCandidates = lines.filter(function (line) {
      return SYSTEM_STATUSES.indexOf(line) !== -1;
    });
    if (systemCandidates.length) {
      order.systemStatus = systemCandidates[systemCandidates.length - 1];
    }
    for (var s = 0; s < lines.length; s++) {
      if (MARKETPLACE_STATUSES.indexOf(lines[s]) !== -1) {
        order.marketplaceStatus = lines[s];
        break;
      }
    }
    if (!order.systemStatus) order.systemStatus = 'New';

    order.items = parseItems(lines);
    order.orderValue = orderValueInLines(lines);

    // Order tanpa Paid pada mode allowMissingPaid adalah order belum
    // terbayar atau batal sebelum bayar. Order seperti itu memang
    // tidak dicatat dan disaring keluar berdasarkan ketiadaan tanggal
    // bayar, jadi kembalikan apa adanya sebelum validasi kelengkapan:
    // SKU gabungan atau qty yang tidak terbaca pada order belum
    // bayar tidak boleh memicu laporan tidak lengkap. Order terbayar
    // yang tidak lengkap tetap divalidasi dan dilaporkan di bawah.
    if (!order.paidAt && opts.allowMissingPaid) {
      order.priceWarnings = [];
      return order;
    }

    // Harga yang tidak terbaca tidak menggagalkan cek. Kolomnya kosong
    // di Sheet dan peringatan ini ikut hasil baca supaya bisa ditelusuri.
    order.items.forEach(function (item) {
      if (item.unitPrice == null) {
        order.priceWarnings.push(
          'Harga satuan SKU ' + item.sku + ' tidak terbaca, kolom Harga Satuan dikosongkan.'
        );
      }
    });
    if (order.orderValue == null) {
      order.priceWarnings.push(
        'Nilai order tidak terbaca, kolom Nilai Order dikosongkan.'
      );
    }

    var missing = [];
    if (!order.orderNoMarketplace) missing.push('nomor order marketplace');
    if (!order.store) missing.push('toko');
    if (!order.paidAt && !opts.allowMissingPaid) missing.push('waktu bayar');
    if (!order.items.length) missing.push('item');
    order.items.forEach(function (item, index) {
      if (!item.sku) missing.push('SKU item ' + (index + 1));
      if (!item.qty || item.qty < 1) missing.push('qty item ' + (index + 1));
    });
    if (missing.length) {
      var label = order.orderNoMarketplace
        ? 'Order ' + order.orderNoMarketplace
        : 'Order';
      throw new Error(label + ' tidak lengkap, kurang: ' + missing.join(', ') + '.');
    }
    return order;
  }

  // Petakan indeks kolom dari teks header yang benar-benar tampil.
  function mapColumns(headerTexts) {
    var map = {};
    (headerTexts || []).forEach(function (text, index) {
      var name = canonicalColumnName(text);
      if (name && map[name] == null) map[name] = index;
    });
    return map;
  }

  /*
   * Selaraskan cell data ke header secara defensif. Header terbukti 10,
   * cell data terekspos 9, jadi offset dicoba dan divalidasi dengan teks
   * status persis di kolomnya. Mengembalikan objek nama kolom ke teks
   * cell, atau null bila tidak ada offset yang lolos validasi.
   */
  function alignCells(headerTexts, cellTexts) {
    var headers = (headerTexts || []).map(function (text) {
      return String(text || '').replace(/\s+/g, ' ').trim();
    });
    var cells = cellTexts || [];
    if (!headers.length || !cells.length) return null;

    var offsets = [0, 1];
    for (var o = 0; o < offsets.length; o++) {
      var offset = offsets[o];
      if (cells.length + offset > headers.length + 1) continue;
      var mapped = {};
      cells.forEach(function (cell, index) {
        // Header Indonesia dipetakan ke nama kanonis. Header yang
        // tidak dikenal tidak masuk mapped, jadi isinya dibuang dan
        // tidak pernah sampai ke parser.
        var name = canonicalColumnName(headers[index + offset]);
        if (name && !(name in mapped)) mapped[name] = String(cell || '');
      });

      var systemOk = !('System Status' in mapped) ||
        SYSTEM_STATUSES.indexOf(mapped['System Status'].trim()) !== -1 ||
        mapped['System Status'].trim() === '';
      var marketplaceOk = !('Marketplace Status' in mapped) ||
        MARKETPLACE_STATUSES.indexOf(mapped['Marketplace Status'].trim()) !== -1 ||
        mapped['Marketplace Status'].trim() === '';
      var itemOk = !('Item details' in mapped) ||
        /×\s*\d+|Unit Price|Harga Satuan|SKU\s*[:：]|(?:qty|quantity|jumlah)\s*[:：]?\s*\d+/i
          .test(mapped['Item details']);
      if (systemOk && marketplaceOk && itemOk &&
          ('Item details' in mapped || 'Time' in mapped)) {
        return mapped;
      }
    }
    return null;
  }

  /*
   * Susun baris blok order dari cell yang sudah terselaraskan, hanya
   * dari kolom aman. Recipient Information dan Operation dibuang.
   * Cell Order No. & Buyer dipotong ke token pertamanya. Cell Order
   * Value dibaca jumlah IDR pertamanya saja sebagai nilai order,
   * jumlah sekunder, persentase, dan label Prepaid dibuang.
   */
  function safeBlockLines(headerBandLines, mappedCells) {
    var lines = normalizeLines(headerBandLines || []);
    Object.keys(mappedCells || {}).forEach(function (name) {
      if (SKIPPED_COLUMNS.indexOf(name) !== -1) return;
      var cellLines = normalizeLines(mappedCells[name]);
      if (name === 'Order Value') {
        for (var i = 0; i < cellLines.length; i++) {
          var amount = cellLines[i].match(/(?:IDR|Rp)\s*\d[\d.,]*/i);
          if (amount) {
            lines.push('Order Value: ' + amount[0].replace(/\s+/g, ' '));
            break;
          }
        }
        return;
      }
      if (name === 'Item details') {
        // Penanda konteks kolom. Parser membatasi pencarian SKU
        // telanjang ke isi sel ini saja pada jalur cell.
        lines.push(ITEM_DETAILS_START);
        lines = lines.concat(cellLines);
        lines.push(ITEM_DETAILS_END);
        return;
      }
      if (name.indexOf('Order No. & Buyer') === 0 && cellLines.length) {
        var token = cellLines.join(' ').split(/\s+/).filter(function (part) {
          return /^\d{16,20}$/.test(part) || /^[A-Z0-9]{14}$/.test(part);
        })[0];
        if (token) lines.push(token);
        return;
      }
      lines = lines.concat(cellLines);
    });
    return lines;
  }

  /*
   * Segmentasi utama: potong baris teks halaman berdasarkan penanda
   * nomor BS. Penanda yang sama berurutan (label checkbox dan teks
   * "#BS...") dianggap satu awal order. Baris sebelum penanda pertama
   * adalah navigasi, header, dan toolbar, semuanya dibuang.
   */
  function segmentLinesByBsMarker(input) {
    var lines = normalizeLines(input);
    var blocks = [];
    var current = null;
    var currentBs = null;

    lines.forEach(function (line) {
      var m = line.match(/\b(BS[0-9A-Z]{6,})\b/);
      var isMarkerLine = m && line.replace('#', '').trim().indexOf(m[1]) !== -1 &&
        line.length <= m[1].length + 2;
      if (isMarkerLine && m[1] !== currentBs) {
        current = [line];
        currentBs = m[1];
        blocks.push(current);
        return;
      }
      if (current) current.push(line);
    });
    return blocks;
  }

  /*
   * Parse satu blok tanpa melempar error. Order tidak lengkap menjadi
   * entri dilewati berisi nomor order dan alasannya, supaya satu order
   * aneh tidak membatalkan pencatatan order lain. Nomor order dan
   * tanggal bayar tetap diekstrak sebisanya untuk laporan.
   */
  function parseOrderBlockSafe(input, options) {
    try {
      return { order: parseOrderBlock(input, options), skipped: null };
    } catch (error) {
      var lines = normalizeLines(input);
      var text = lines.join('\n');
      var orderNo = '';
      var labeled = text.match(/Order\s*No\.?\s*:?\s*([A-Za-z0-9]{10,})/i);
      if (labeled && !/^BS/i.test(labeled[1])) orderNo = labeled[1];
      if (!orderNo) {
        outer:
        for (var i = 0; i < lines.length; i++) {
          if (/^SKU\s*:/i.test(lines[i])) continue;
          var tokens = lines[i].split(/\s+/);
          for (var t = 0; t < tokens.length; t++) {
            if (/^\d{16,20}$/.test(tokens[t]) ||
                /^[A-Z0-9]{14}$/.test(tokens[t])) {
              orderNo = tokens[t];
              break outer;
            }
          }
        }
      }
      var bs = text.match(/\bBS[0-9A-Z]{6,}\b/);
      return {
        order: null,
        skipped: {
          orderNoMarketplace: orderNo,
          orderNoBigSeller: bs ? bs[0] : '',
          paidAt: parsePaidAt(lines) || '',
          reason: String(error && error.message || error)
        }
      };
    }
  }

  function parsePage(snapshot) {
    var counts = snapshot.counts || parseCountsFromText(snapshot.countsText || '');
    var blocks = snapshot.blocks || [];

    if (counts.newOrders == null && !counts.pagination) {
      throw new Error('Angka order dan paginasi tidak terbaca. Halaman mungkin belum termuat, sesi habis, atau bahasa antarmuka berubah.');
    }
    if (isZeroState(counts)) {
      throw new Error('Daftar masih menunjukkan angka 0. Keadaan ini ditolak karena bisa jadi halaman belum selesai memuat.');
    }

    var expected = expectedShown(counts);
    if (expected == null) {
      throw new Error('Jumlah order yang seharusnya tampil tidak bisa ditentukan.');
    }
    if (blocks.length !== expected) {
      throw new Error(
        'Jumlah order hasil baca (' + blocks.length + ') tidak cocok dengan angka halaman (' +
        expected + '). Cek dibatalkan, tidak ada yang dicatat.'
      );
    }

    var parsed = blocks.map(function (block) {
      return parseOrderBlockSafe(block);
    });
    var orders = parsed.filter(function (entry) { return entry.order; })
      .map(function (entry) { return entry.order; });
    var skipped = parsed.filter(function (entry) { return entry.skipped; })
      .map(function (entry) { return entry.skipped; });

    var seen = {};
    orders.forEach(function (order) {
      if (seen[order.orderNoMarketplace]) {
        throw new Error('Nomor order ' + order.orderNoMarketplace + ' muncul dua kali dalam satu halaman. Cek dibatalkan.');
      }
      seen[order.orderNoMarketplace] = true;
    });

    var warnings = [];
    orders.forEach(function (order) {
      (order.priceWarnings || []).forEach(function (warning) {
        warnings.push('Order ' + order.orderNoMarketplace + ': ' + warning);
      });
    });
    if (counts.pagination && counts.pagination.total > expected) {
      warnings.push(
        'Daftar terpotong paginasi: tampil ' + expected + ' dari ' + counts.pagination.total +
        ' order. Atur tampilan BigSeller ke 300 per halaman untuk memperkecil risiko order terlewat.'
      );
    }
    if (counts.newOrders != null && counts.pagination &&
        counts.newOrders !== counts.pagination.total) {
      warnings.push(
        'Angka New Orders (' + counts.newOrders + ') berbeda dari total paginasi (' +
        counts.pagination.total + '). Filter halaman mungkin tidak di All.'
      );
    }

    skipped.forEach(function (entry) {
      warnings.push('Order ' + (entry.orderNoMarketplace || 'tanpa nomor') +
        ' dilewati: ' + entry.reason);
    });
    return { orders: orders, skipped: skipped, counts: counts, warnings: warnings };
  }

  /*
   * Menunggu daftar stabil. getSnapshot mengembalikan
   * { counts, blockCount, signature }. Stabil berarti angka halaman
   * terisi bukan 0, jumlah blok cocok dengan angka halaman, dan
   * signature sama pada dua pembacaan berurutan.
   */
  function waitForStable(getSnapshot, options) {
    var opts = options || {};
    var timeoutMs = opts.timeoutMs || 20000;
    var intervalMs = opts.intervalMs || 1000;
    var sleep = opts.sleep || function (ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    };
    var now = opts.now || function () { return Date.now(); };
    var start = now();
    var previousSignature = null;
    var last = null;

    function attempt() {
      last = getSnapshot();
      var counts = last.counts || {};
      var expected = expectedShown(counts);
      var usable = !isZeroState(counts) && expected != null && last.blockCount === expected;

      if (usable && previousSignature !== null && last.signature === previousSignature) {
        return Promise.resolve(last);
      }
      previousSignature = usable ? last.signature : null;

      if (now() - start >= timeoutMs) {
        var detail = isZeroState(counts)
          ? 'daftar masih menunjukkan angka 0, bisa jadi belum termuat, sesi habis, bahasa antarmuka berubah, atau memang tidak ada order new'
          : 'jumlah blok terbaca ' + last.blockCount + ' sedangkan angka halaman ' + expected;
        throw new Error('Daftar order tidak stabil dalam ' + Math.round(timeoutMs / 1000) +
          ' detik: ' + detail + '. Cek dibatalkan.');
      }
      return sleep(intervalMs).then(attempt);
    }
    return attempt();
  }

  var api = {
    PARSER_VERSION: PARSER_VERSION,
    splitTrailingQty: splitTrailingQty,
    normalizeLines: normalizeLines,
    parseCountsFromText: parseCountsFromText,
    expectedShown: expectedShown,
    isZeroState: isZeroState,
    parseDateTime: parseDateTime,
    parseTimes: parseTimes,
    SYSTEM_STATUSES: SYSTEM_STATUSES,
    MARKETPLACE_STATUSES: MARKETPLACE_STATUSES,
    parseMoney: parseMoney,
    parseOrderBlock: parseOrderBlock,
    parseOrderBlockSafe: parseOrderBlockSafe,
    parsePage: parsePage,
    waitForStable: waitForStable,
    mapColumns: mapColumns,
    alignCells: alignCells,
    safeBlockLines: safeBlockLines,
    segmentLinesByBsMarker: segmentLinesByBsMarker,
    KNOWN_COLUMNS: KNOWN_COLUMNS,
    COLUMN_ALIASES: COLUMN_ALIASES,
    canonicalColumnName: canonicalColumnName
  };

  global.BOR_PARSER = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof self !== 'undefined' ? self : this);
