/*
 * Ekspor struktur DOM tersanitasi halaman order BigSeller.
 *
 * Ekspor lama menelusuri document.body dari atas dengan anggaran
 * 2.000 node. Navigasi atas dan sidebar BigSeller sangat besar,
 * jadi anggaran habis sebelum daftar order tercapai dan berkas
 * ekspor tidak memuat satu pun baris order (temuan 21 Desember
 * 2026). Ekspor ini mulai dari konten utama order:
 *
 * - Grup baris order pertama dan kedua dicari dari penanda BS pada
 *   baris tabel, lalu ditelusuri utuh dengan jatah node tersendiri
 *   per grup. Navigasi, sidebar, dan panel menu dilewati.
 * - Metrik gulir tiap leluhur baris order pertama ikut diekspor:
 *   clientHeight, scrollHeight, scrollTop, dan overflowY
 *   terhitung. Angka itu menunjukkan wadah gulir sebenarnya dan
 *   bukan data pembeli.
 * - Hanya kerangka elemen dan teks jangkar aman yang keluar. Teks
 *   lain diganti penanda panjang, jadi username pembeli, nama
 *   penerima, wilayah, alamat, dan nomor HP tidak ikut. Jangkar
 *   aman termasuk label diskon dan pola SKU huruf kapital berstrip
 *   tanpa angka, supaya posisi elemen SKU, diskon, dan qty terlihat
 *   tanpa membuka isi lain.
 */
(function (global) {
  'use strict';

  var BS_RE = /\bBS[0-9A-Z]{6,}\b/;
  var HYPHEN_SKU_RE = /^[A-Z]{2,8}(?:-[A-Z]{2,8}){1,3}$/;

  function textOf(node) {
    return String((node && (node.innerText || node.textContent)) || '');
  }

  function classText(node) {
    return typeof (node && node.className) === 'string'
      ? node.className : '';
  }

  function elementLabel(node) {
    var label = String(node.tagName || '').toLowerCase();
    if (node.id) {
      label += '#' + (String(node.id).length > 40
        ? '[id-panjang]' : node.id);
    }
    var classes = classText(node).trim().split(/\s+/).filter(function (name) {
      return name && name.length <= 40;
    });
    if (classes.length) label += '.' + classes.join('.');
    return label;
  }

  /*
   * Subpohon yang tidak pernah memuat daftar order: navigasi atas,
   * sidebar kiri, panel menu, header, dan footer. Nama class yang
   * dikenal dari ekspor lapangan 21 Desember 2026 ikut disebut,
   * misalnya page_head, top_nav, bs_left_nav, leftNavPosition.
   */
  function isSkippedSubtree(node) {
    if (!node || node.nodeType !== 1) return false;
    var tag = String(node.tagName || '').toLowerCase();
    if (['nav', 'aside', 'header', 'footer', 'script', 'style',
      'noscript'].indexOf(tag) !== -1) return true;
    var marker = String(node.id || '') + ' ' + classText(node);
    return /page_head|top_nav|bs_left_nav|leftNavPosition|sidebar|side[-_ ]?nav|left[-_ ]?nav/i
      .test(marker);
  }

  function safeAnchorText(text, parser) {
    var clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return null;
    if (/^#?BS[0-9A-Z]{6,}$/.test(clean)) return clean;
    if (/^New Orders\s*\d+$/.test(clean)) return clean;
    if (/^Menunggu Diproses\s*\d+$/.test(clean)) return clean;
    if (/^To Pack\s*\d+$/.test(clean)) return clean;
    if (/^Menunggu Dicetak\s*\d+$/.test(clean)) return clean;
    if (/^\d+\s*-\s*\d+\s+(?:of|dari)\s+\d+$/.test(clean)) return clean;
    if (parser && parser.canonicalColumnName &&
        parser.canonicalColumnName(clean)) return clean;
    if (/^Buyer-designated Logistics\s*:/.test(clean)) return clean;
    if (/^Jasa Kirim yang Dipilih Pembeli\s*:/.test(clean)) return clean;
    if (/^(Shopee|TikTok|Tokopedia|Lazada|Blibli)\s*:\s*.+$/.test(clean)) return clean;
    if (/^(Paid|Dibayar|Created|Dibuat)\b/.test(clean)) return clean;
    if (/^(Unit Price|Harga Satuan)\s*[:：]/.test(clean)) return clean;
    // Label diskon adalah jangkar posisi qty akhir sel item.
    // Jumlahnya tidak perlu ikut, labelnya saja yang keluar.
    var discount = clean.match(
      /^((?:Total\s+)?(?:Platform|Store)\s+(?:Discount|Diskon)|(?:Total\s+)?(?:Discount|Diskon)(?:\s+(?:Platform|Toko))?)\b/i);
    if (discount) return discount[1];
    if (/^SKU\s*:/.test(clean)) return clean;
    // SKU huruf kapital berstrip tanpa angka adalah jangkar posisi
    // SKU lemah. Isinya kode produk, bukan data pembeli.
    if (HYPHEN_SKU_RE.test(clean)) return clean;
    if (/^[×x]\s*\d+$/.test(clean)) return clean;
    if (/^(Shopee|TikTok|Tokopedia|Lazada|Blibli)-ID-/.test(clean)) return clean;
    if (parser && parser.SYSTEM_STATUSES &&
        parser.SYSTEM_STATUSES.indexOf(clean) !== -1) return clean;
    if (parser && parser.MARKETPLACE_STATUSES &&
        parser.MARKETPLACE_STATUSES.indexOf(clean) !== -1) return clean;
    if (/^\d+\s*\/\s*Page$/.test(clean)) return clean;
    return '[teks ' + clean.length + ' karakter]';
  }

  function childElements(node) {
    return Array.prototype.filter.call(node.childNodes || [], function (child) {
      return child.nodeType === 1;
    });
  }

  function collectElements(root, predicate) {
    var found = [];
    var stack = root ? [root] : [];
    while (stack.length) {
      var node = stack.pop();
      if (!node || node.nodeType !== 1) continue;
      if (node !== root && isSkippedSubtree(node)) continue;
      if (predicate(node)) found.push(node);
      var children = childElements(node);
      for (var i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]);
      }
    }
    return found;
  }

  function queryAll(doc, selector) {
    if (!doc || !doc.querySelectorAll) return [];
    try {
      return Array.prototype.slice.call(doc.querySelectorAll(selector));
    } catch (ignore) {
      return [];
    }
  }

  /*
   * Grup baris order berdasarkan penanda BS. Satu order bisa terdiri
   * dari pita kepala dan baris data tabel yang terpisah, jadi semua
   * baris berpenanda BS yang sama masuk satu grup. Hanya dua grup
   * pertama yang diekspor, masing-masing dengan jatah node sendiri.
   */
  function orderGroups(doc, maxGroups) {
    var rows = queryAll(doc, 'tr, [role="row"]');
    if (!rows.length && doc && doc.body) {
      rows = collectElements(doc.body, function (node) {
        var tag = String(node.tagName || '').toLowerCase();
        var role = node.getAttribute && node.getAttribute('role');
        return tag === 'tr' || role === 'row';
      });
    }
    var groups = [];
    var byBs = {};
    var current = null;
    rows.forEach(function (row) {
      if (isSkippedSubtree(row)) return;
      var text = textOf(row);
      var match = text.match(BS_RE);
      if (match) {
        var bs = match[0];
        if (!byBs[bs]) {
          if (groups.length >= maxGroups) {
            current = null;
            return;
          }
          byBs[bs] = { bs: bs, rows: [] };
          groups.push(byBs[bs]);
        }
        current = byBs[bs];
        if (current.rows.indexOf(row) === -1) current.rows.push(row);
        return;
      }
      // Baris data order sering tidak membawa penanda BS sendiri,
      // penandanya hanya di pita kepala sebelumnya. Baris berisi
      // harga satuan sesudah pita itu adalah bagian order yang sama.
      if (current && current.rows.length < 4 &&
          /Unit Price|Harga Satuan|Item details|Rincian Produk/i.test(text) &&
          current.rows.indexOf(row) === -1) {
        current.rows.push(row);
      }
    });
    if (groups.length) return groups;

    // Cadangan tanpa tabel: elemen terkecil yang memuat penanda BS
    // dan label harga, misalnya tata letak kartu.
    if (!doc || !doc.body) return [];
    var candidates = collectElements(doc.body, function (node) {
      var text = textOf(node);
      return BS_RE.test(text) && /Unit Price|Harga Satuan/i.test(text);
    }).filter(function (node) {
      return !childElements(node).some(function (child) {
        var text = textOf(child);
        return BS_RE.test(text) && /Unit Price|Harga Satuan/i.test(text);
      });
    });
    candidates.slice(0, maxGroups).forEach(function (node) {
      groups.push({ bs: textOf(node).match(BS_RE)[0], rows: [node] });
    });
    return groups;
  }

  function ancestorsOf(node) {
    var chain = [];
    var current = node;
    while (current && current.nodeType === 1) {
      chain.push(current);
      current = current.parentElement;
    }
    return chain;
  }

  function overflowYOf(node, getComputedStyleFn) {
    try {
      if (getComputedStyleFn) {
        var style = getComputedStyleFn(node);
        if (style && style.overflowY) return style.overflowY;
      }
    } catch (ignore) {
      // Metrik tetap berguna tanpa overflowY.
    }
    return (node.style && node.style.overflowY) || '';
  }

  function scrollMetricLines(node, getComputedStyleFn) {
    return ancestorsOf(node).map(function (ancestor) {
      return '- ' + elementLabel(ancestor) +
        ' clientHeight=' + (ancestor.clientHeight || 0) +
        ' scrollHeight=' + (ancestor.scrollHeight || 0) +
        ' scrollTop=' + Math.round(ancestor.scrollTop || 0) +
        ' overflowY=' + (overflowYOf(ancestor, getComputedStyleFn) || '-');
    });
  }

  function walk(node, depth, budget, lines, parser) {
    if (!node || budget.nodes-- <= 0 || depth > budget.maxDepth) return;
    if (node.nodeType === 3) {
      var safe = safeAnchorText(node.textContent || '', parser);
      if (safe) {
        lines.push(new Array(depth + 1).join('  ') + 'teks: ' + safe);
      }
      return;
    }
    if (node.nodeType !== 1) return;
    if (depth > 0 && isSkippedSubtree(node)) return;
    lines.push(new Array(depth + 1).join('  ') + elementLabel(node));
    Array.prototype.forEach.call(node.childNodes || [], function (child) {
      walk(child, depth + 1, budget, lines, parser);
    });
  }

  function mainContentRoot(doc) {
    var mains = queryAll(doc, 'main, [role="main"]');
    for (var i = 0; i < mains.length; i++) {
      if (!isSkippedSubtree(mains[i])) return mains[i];
    }
    if (!doc || !doc.body) return null;
    // Anak body terbesar yang bukan navigasi atau sidebar adalah
    // pendekatan konten utama bila elemen main tidak ada.
    var best = null;
    var bestLength = -1;
    childElements(doc.body).forEach(function (child) {
      if (isSkippedSubtree(child)) return;
      var length = textOf(child).length;
      if (length > bestLength) {
        best = child;
        bestLength = length;
      }
    });
    return best || doc.body;
  }

  function exportSanitizedStructure(doc, options) {
    var opts = options || {};
    var parser = opts.parser || null;
    var maxGroups = opts.maxGroups || 2;
    var budgetPerGroup = opts.budgetPerGroup || 3000;
    var maxDepth = opts.maxDepth || 24;
    var lines = [];
    var groups = orderGroups(doc, maxGroups);

    if (!groups.length) {
      lines.push('Baris order tidak ditemukan. Ekspor konten utama ' +
        'tanpa navigasi dan sidebar:');
      var root = mainContentRoot(doc);
      if (root) {
        lines.push('Metrik gulir leluhur konten utama:');
        lines = lines.concat(
          scrollMetricLines(root, opts.getComputedStyle));
        lines.push('');
        walk(root, 0, { nodes: budgetPerGroup, maxDepth: maxDepth },
          lines, parser);
      }
      return lines.join('\n');
    }

    lines.push('Konten utama order, navigasi dan sidebar dilewati.');
    lines.push('Grup baris order diekspor: ' + groups.length +
      ' (' + groups.map(function (group) { return group.bs; }).join(', ') + ')');
    lines.push('');
    lines.push('Metrik gulir leluhur baris order pertama:');
    lines = lines.concat(scrollMetricLines(
      groups[0].rows[0], opts.getComputedStyle));

    groups.forEach(function (group, index) {
      lines.push('');
      lines.push('Baris order ' + (index + 1) + ' (' + group.bs + '):');
      var budget = { nodes: budgetPerGroup, maxDepth: maxDepth };
      group.rows.forEach(function (row) {
        walk(row, 0, budget, lines, parser);
      });
      if (budget.nodes <= 0) {
        lines.push('[jatah node grup ini habis, struktur terpotong]');
      }
    });
    return lines.join('\n');
  }

  var api = {
    safeAnchorText: safeAnchorText,
    orderGroups: orderGroups,
    scrollMetricLines: scrollMetricLines,
    exportSanitizedStructure: exportSanitizedStructure
  };

  global.BOR_DOM_EXPORT = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof self !== 'undefined' ? self : this);
