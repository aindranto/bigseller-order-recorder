# Panduan Pemasangan Pencatat Order BigSeller 0.2.12

Versi 0.2.12 memperbaiki order ber-SKU bertanda pagar yang dilewati karena kurang item.

- Analisa langsung tab All Orders menunjukkan urutan teks sel itemnya: nama produk, SKU bentuk huruf pagar angka, varian, Unit Price, lalu qty paling akhir, tanpa baris diskon. Tanda pagar sebelumnya ditolak semua pola SKU. Sekarang SKU berpagar terbaca dengan pagar posisi dan qty yang sama seperti bentuk SKU lemah lain: tepat satu tanda pagar di antara dua segmen alfanumerik, di posisi SKU persis sebelum Unit Price, dengan qty terbaca di sel item yang sama. Pagar di awal atau akhir, pagar ganda, dan nama produk yang kebetulan berpagar tidak tertangkap.
- Teks sel order itu memuat blok item yang sama terduplikasi lebih dari sekali walau tampilannya satu item. Blok terduplikasi digabung jadi tepat satu baris per SKU.
- SKU berpagar dicatat apa adanya termasuk tanda pagarnya. Kunci anti dobel adalah nomor order marketplace ditambah SKU utuh, jadi SKU yang hanya berbeda tanda pagar dianggap SKU berbeda dan dicatat terpisah. Uji multi-item campuran membuktikan SKU pagar tidak menelan atau menggantikan SKU berstrip dan SKU tanpa pagar dalam satu sel.

Apps Script tidak berubah. Kode.gs, deployment, alamat /exec, token, dan pengaturan extension tidak perlu diubah.

## Perbarui extension

Lakukan di tiap profil Chrome yang memakai extension ini.

1. Timpa folder extension yang terpasang dengan isi paket 0.2.12, atau ekstrak paket ke folder yang sama seperti pemasangan sebelumnya.
2. Buka `chrome://extensions`, lalu muat ulang extension Pencatat Order BigSeller sampai terbaca versi 0.2.12.
3. Segarkan tab All Orders yang sudah terbuka. Langkah ini wajib sesudah update: tab lama tetap menjalankan parser versi sebelumnya sampai disegarkan.
4. Pastikan tiga sakelar akses situs tetap menyala: `www.bigseller.com`, `script.google.com`, dan `script.googleusercontent.com`.

## Uji

1. Buka tab All Orders yang dipin, pastikan daftar order tampil dan sesi masih login.
2. Jalankan Sinkron rentang untuk rentang tanggal yang dibutuhkan. Biarkan tab sinkron tetap terlihat sampai selesai. Order ber-SKU bertanda pagar yang sebelumnya dilewati harus tercatat dan tidak lagi muncul di daftar dilewati. Bila sinkron berakhir bertanda tidak lengkap karena tab tidak terlihat, hasil sebagian sudah terkirim dan sinkron perlu diulangi dengan tab tetap terlihat.
3. Periksa tab akun di Sheet: baris order yang sebelumnya terlewat sekarang ada satu baris, SKU utuh termasuk tanda pagar, nama produk, varian, qty, dan harga satuan benar, nilai order angka, tidak ada baris dobel. Sinkron ulang rentang yang sama harus menghasilkan 0 ditambah dan sisanya diperbarui.

Read-only terhadap order tetap berlaku. Satu-satunya klik sintetis adalah tombol Next Page atau Halaman Berikutnya yang dikenali pasti pada sinkron rentang, ditambah pengguliran tab sinkron. Tidak ada klik Pack, Kemas, Process, Print, Void, Cancel, Sync, atau checkbox. Data pembeli tidak dibaca dan tidak dicatat.
