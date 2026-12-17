/*
 * Konfigurasi selector halaman order BigSeller.
 *
 * STATUS: SELECTOR CLASS BELUM TERKUNCI.
 * Potret struktur DOM 16 Desember 2026 tidak mengekspos class/id/data-*,
 * jadi selector persis memang belum bisa dipetakan dari jalur itu.
 * Nilai null di bawah ini disengaja. Jangan mengisi tebakan nama class.
 *
 * Selama null, parser dan content script memakai titik jangkar teks yang
 * sudah terbukti dari pemetaan 16 Desember 2026:
 * pola nomor BS, pola "Marketplace: Toko", label Paid, SKU, qty "x angka"
 * (tanda kali), kanal pengiriman, dan status.
 *
 * Sesudah potret struktur DOM tersanitasi dari tab pengguna diterima, isi
 * selector di berkas ini saja. Kode lain tidak perlu berubah.
 */
(function (global) {
  'use strict';

  var SELECTORS = {
    // Wadah satu order (pita kepala + baris item). Contoh bentuk nilai:
    // '.nama-class-asli' sesudah terbukti dari DOM asli.
    orderBlock: null,

    // Di dalam satu orderBlock:
    itemBlock: null,
    productName: null,
    sku: null,
    variant: null,
    qty: null,
    orderNoMarketplace: null,
    orderNoBigSeller: null,
    storeHeader: null,
    paidTime: null,
    shipping: null,
    systemStatus: null,
    marketplaceStatus: null,

    // Di tingkat halaman:
    newOrdersCount: null,
    paginationRange: null
  };

  global.BOR_SELECTORS = SELECTORS;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SELECTORS;
  }
})(typeof self !== 'undefined' ? self : this);
