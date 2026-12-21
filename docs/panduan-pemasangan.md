# Panduan Pemasangan Pencatat Order BigSeller 0.2.8

Versi 0.2.8 memperbaiki order terbayar yang dilewati karena tidak lengkap, kurang item.

- Order ber-SKU huruf kapital semua berstrip tanpa angka, misalnya ABC-DE-FGH, sekarang terbaca. Sebelumnya SKU berstrip wajib memuat angka dan SKU huruf semua hanya diterima tanpa strip.
- Bentuk itu hanya diterima di posisi SKU persis di sel item, satu atau dua baris sebelum Unit Price, dan hanya bila qty item terbaca di dekatnya. Nama kurir, layanan kirim, marketplace, status, dan kata varian lazim tetap ditolak, termasuk sebagai segmen, jadi varian seperti BLACK-WHITE tidak tertangkap.
- Harga satuan tetap diambil dari baris Unit Price, bukan dari baris diskon platform atau diskon toko.

Apps Script tidak berubah. Kode.gs, deployment, alamat /exec, token, dan pengaturan extension tidak perlu diubah.

## Perbarui extension

Lakukan di tiap profil Chrome yang memakai extension ini.

1. Timpa folder extension yang terpasang dengan isi paket 0.2.8, atau ekstrak paket ke folder yang sama seperti pemasangan sebelumnya.
2. Buka `chrome://extensions`, lalu muat ulang extension Pencatat Order BigSeller sampai terbaca versi 0.2.8.
3. Pastikan tiga sakelar akses situs tetap menyala: `www.bigseller.com`, `script.google.com`, dan `script.googleusercontent.com`.

## Uji

1. Buka tab All Orders yang dipin, pastikan daftar order tampil dan sesi masih login.
2. Tekan Cek sekarang, atau jalankan Sinkron rentang untuk rentang tanggal yang mencakup order yang sebelumnya terlewat. Order ber-SKU huruf berstrip tanpa angka harus tercatat dan tidak lagi muncul di daftar dilewati.
3. Periksa tab akun di Sheet: baris order yang sebelumnya terlewat sekarang ada, nama produk dan varian terisi, harga satuan dari Unit Price, nilai order angka, tidak ada baris dobel. Sinkron ulang rentang yang sama harus menghasilkan 0 ditambah dan sisanya diperbarui.

Read-only terhadap order tetap berlaku. Satu-satunya klik sintetis adalah tombol Next Page atau Halaman Berikutnya yang dikenali pasti pada sinkron rentang. Tidak ada klik Pack, Kemas, Process, Print, Void, Cancel, Sync, atau checkbox. Data pembeli tidak dibaca dan tidak dicatat.
