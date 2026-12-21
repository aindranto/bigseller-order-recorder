# Panduan Pemasangan Pencatat Order BigSeller 0.2.9

Versi 0.2.9 memperbaiki dua bentuk SKU yang membuat order terbayar dilewati karena tidak lengkap, kurang item.

- SKU berstrip lalu spasi kata kapital, misalnya ABCD-8802-BLACK MELANGE, sekarang terbaca. Sebelumnya gabungan strip dan spasi sekaligus tidak diterima jalur mana pun.
- SKU bundling dua komponen bertanda tambah, misalnya AB77825 + 100119872, sekarang terbaca dan dicatat satu baris apa adanya dalam bentuk kanonis berspasi seragam, tidak dipecah baris komponen. Harga satuan dan Nilai Order tetap satu untuk gabungan, tidak dobel.
- Kedua bentuk hanya diterima di posisi SKU persis di sel item, satu atau dua baris sebelum Unit Price, dan hanya bila qty item terbaca di dekatnya. Nama kurir dan marketplace tetap ditolak, dan komponen bundling yang bukan SKU sah menolak seluruh gabungan.

Apps Script tidak berubah. Kode.gs, deployment, alamat /exec, token, dan pengaturan extension tidak perlu diubah.

## Perbarui extension

Lakukan di tiap profil Chrome yang memakai extension ini.

1. Timpa folder extension yang terpasang dengan isi paket 0.2.9, atau ekstrak paket ke folder yang sama seperti pemasangan sebelumnya.
2. Buka `chrome://extensions`, lalu muat ulang extension Pencatat Order BigSeller sampai terbaca versi 0.2.9.
3. Pastikan tiga sakelar akses situs tetap menyala: `www.bigseller.com`, `script.google.com`, dan `script.googleusercontent.com`.

## Uji

1. Buka tab All Orders yang dipin, pastikan daftar order tampil dan sesi masih login.
2. Tekan Cek sekarang, atau jalankan Sinkron rentang untuk rentang tanggal yang mencakup order yang sebelumnya terlewat. Order ber-SKU berstrip berspasi dan ber-SKU bundling harus tercatat dan tidak lagi muncul di daftar dilewati.
3. Periksa tab akun di Sheet: baris order yang sebelumnya terlewat sekarang ada, SKU bundling tampil satu baris dalam bentuk kanonis, nama produk dan varian terisi, harga satuan dari Unit Price, nilai order angka, tidak ada baris dobel. Sinkron ulang rentang yang sama harus menghasilkan 0 ditambah dan sisanya diperbarui.

Read-only terhadap order tetap berlaku. Satu-satunya klik sintetis adalah tombol Next Page atau Halaman Berikutnya yang dikenali pasti pada sinkron rentang. Tidak ada klik Pack, Kemas, Process, Print, Void, Cancel, Sync, atau checkbox. Data pembeli tidak dibaca dan tidak dicatat.
