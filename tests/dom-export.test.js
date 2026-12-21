'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const parser = require('../src/parser.js');
const domExport = require('../src/dom-export.js');

// DOM tiruan minimal: cukup untuk penelusuran ekspor. Teks elemen
// adalah gabungan teks anaknya, seperti innerText.
function text(value) {
  return { nodeType: 3, textContent: value, childNodes: [] };
}

function el(tag, options, children) {
  const opts = options || {};
  const node = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: opts.id || '',
    className: opts.className || '',
    childNodes: children || [],
    parentElement: null,
    clientHeight: opts.clientHeight || 0,
    scrollHeight: opts.scrollHeight || 0,
    scrollTop: opts.scrollTop || 0,
    style: { overflowY: opts.overflowY || '' },
    getAttribute(name) {
      return name === 'role' ? (opts.role || null) : null;
    },
    get innerText() {
      return this.childNodes.map((child) =>
        child.nodeType === 3 ? child.textContent : child.innerText
      ).join('\n');
    },
    get textContent() {
      return this.innerText;
    }
  };
  node.childNodes.forEach((child) => { child.parentElement = node; });
  return node;
}

function fakeDocument() {
  // Navigasi besar seperti BigSeller: ribuan node menu sebelum
  // konten utama. Ekspor lama kehabisan anggaran di sini.
  const menuItems = [];
  for (let i = 0; i < 2500; i++) {
    menuItems.push(el('li', { className: 'nav_item' },
      [text('Menu Contoh ' + i)]));
  }
  const nav = el('nav', { className: 'page_head top_nav' }, [
    el('ul', { className: 'top_nav_container' }, menuItems)
  ]);
  const sidebar = el('div', { id: 'leftNavPosition', className: 'bs_left_nav' }, [
    el('ul', { className: 'scroll_cont' }, [el('li', {}, [text('All Orders')])])
  ]);

  function orderRows(bs, sku, qty) {
    const band = el('tr', { className: 'order-band' }, [
      el('td', {}, [text('#' + bs)]),
      el('td', {}, [text('Buyer-designated Logistics: J&T Express')]),
      el('td', {}, [text('TikTok: Toko Sintetis')])
    ]);
    const data = el('tr', { className: 'order-data' }, [
      el('td', { className: 'item-details' }, [
        el('div', { className: 'product-name' },
          [text('Produk Contoh Ukuran Besar - ' + sku)]),
        el('div', { className: 'sku' }, [text(sku)]),
        el('div', { className: 'variant' }, [text('Ukuran 13/14')]),
        el('div', { className: 'unit-price' },
          [text('Unit Price：IDR150,000')]),
        el('div', { className: 'discount' },
          [text('Total Platform Discount: IDR 20,000')]),
        el('div', { className: 'discount' },
          [text('Total Store Discount: IDR 40,000')]),
        el('div', { className: 'qty' }, [text(qty)])
      ]),
      el('td', { className: 'recipient' }, [
        text('Penerima Sintetis'),
        text('Wilayah Sintetis'),
        text('pembeli.sintetis')
      ]),
      el('td', {}, [text('Completed')])
    ]);
    return [band, data];
  }

  const table = el('table', {
    className: 'order-table',
    clientHeight: 600,
    scrollHeight: 4000,
    scrollTop: 120,
    overflowY: 'visible'
  }, [
    el('tbody', {}, [
      ...orderRows('BS00SYN001020', 'ABC-DE-FGH', '×2'),
      ...orderRows('BS00SYN001021', 'JKL-MN-OPQ', '×3'),
      ...orderRows('BS00SYN001022', 'RST-UV-WXY', '×1')
    ])
  ]);
  const main = el('main', {
    className: 'page_body',
    clientHeight: 900,
    scrollHeight: 6000,
    scrollTop: 300,
    overflowY: 'visible'
  }, [table]);
  const body = el('body', {
    clientHeight: 900,
    scrollHeight: 6000,
    scrollTop: 300,
    overflowY: 'visible'
  }, [nav, sidebar, main]);
  const html = el('html', {
    clientHeight: 900,
    scrollHeight: 6000,
    scrollTop: 300,
    overflowY: 'visible'
  }, [body]);

  return {
    body,
    documentElement: html,
    querySelectorAll(selector) {
      const found = [];
      (function visit(node) {
        if (node.nodeType !== 1) return;
        const tag = node.tagName.toLowerCase();
        if ((selector.includes('tr') && tag === 'tr') ||
            (selector.includes('main') && tag === 'main')) {
          found.push(node);
        }
        node.childNodes.forEach(visit);
      })(html);
      return found;
    }
  };
}

test('ekspor DOM mulai dari baris order, navigasi besar dilewati', () => {
  const structure = domExport.exportSanitizedStructure(fakeDocument(), {
    parser,
    getComputedStyle: (node) => ({ overflowY: node.style.overflowY })
  });

  // Dua grup order pertama utuh, grup ketiga tidak ikut.
  assert.match(structure, /Baris order 1 \(BS00SYN001020\)/);
  assert.match(structure, /Baris order 2 \(BS00SYN001021\)/);
  assert.doesNotMatch(structure, /BS00SYN001022/);
  assert.doesNotMatch(structure, /top_nav_container|bs_left_nav|Menu Contoh/);

  // Jangkar posisi sel item terlihat: SKU berstrip, label diskon,
  // qty akhir, harga satuan.
  assert.match(structure, /teks: ABC-DE-FGH/);
  assert.match(structure, /teks: JKL-MN-OPQ/);
  assert.match(structure, /teks: Total Platform Discount/);
  assert.match(structure, /teks: Total Store Discount/);
  assert.match(structure, /teks: ×2/);
  assert.match(structure, /teks: ×3/);
  assert.match(structure, /teks: Unit Price：IDR150,000/);

  // Metrik gulir leluhur baris order ikut, termasuk jendela utama.
  assert.match(structure, /Metrik gulir leluhur baris order pertama/);
  assert.match(structure, /table\.order-table clientHeight=600 scrollHeight=4000 scrollTop=120 overflowY=visible/);
  assert.match(structure, /html clientHeight=900 scrollHeight=6000 scrollTop=300 overflowY=visible/);

  // Data pembeli tidak keluar, hanya penanda panjang teks.
  assert.doesNotMatch(structure, /Penerima Sintetis|Wilayah Sintetis|pembeli\.sintetis/);
  assert.match(structure, /\[teks \d+ karakter\]/);
});

test('jangkar aman ekspor: diskon dan SKU berstrip, teks lain tersanitasi', () => {
  assert.equal(
    domExport.safeAnchorText('Total Store Discount: IDR 40,000', parser),
    'Total Store Discount');
  assert.equal(domExport.safeAnchorText('ABC-DE-FGH', parser), 'ABC-DE-FGH');
  assert.equal(domExport.safeAnchorText('×1', parser), '×1');
  assert.match(domExport.safeAnchorText('Nama Penerima Contoh', parser),
    /^\[teks \d+ karakter\]$/);
});
