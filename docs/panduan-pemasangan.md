# Panduan Pemasangan Pencatat Order BigSeller 0.2.7

Versi 0.2.7 memperbaiki tiga order yang dilewati karena tidak lengkap.

- Order terbayar ber-SKU angka pendek, misalnya 4 digit, sekarang terbaca. Sebelumnya parser hanya menerima SKU angka minimal 5 digit.
- Order terbayar ber-SKU huruf kapital semua tanpa angka sekarang terbaca. Sebelumnya parser mewajibkan SKU memuat angka.
- Kedua bentuk itu hanya diterima di posisi SKU persis di sel item, satu atau dua baris sebelum Unit Price, dan hanya bila qty item terbaca di dekatnya. Nama kurir, marketplace, status, dan kata varian lazim tetap ditolak.
- Order belum dibayar atau batal sebelum bayar tidak lagi dilaporkan tidak lengkap. Order seperti itu memang tidak dicatat karena tidak ada tanggal bayar, sekarang dilewati diam-diam tanpa peringatan. Order terbayar yang sungguhan tidak lengkap tetap dilaporkan.

Apps Script tidak berubah. Kode.gs, deployment, alamat /exec, token, dan pengaturan extension tidak perlu diubah.

## Perbarui extension

Lakukan di tiap profil Chrome yang memakai extension ini.

1. Timpa folder extension yang terpasang dengan isi paket 0.2.7, atau ekstrak paket ke folder yang sama seperti pemasangan sebelumnya.
2. Buka `chrome://extensions`, lalu muat ulang extension Pencatat Order BigSeller sampai terbaca versi 0.2.7.
3. Pastikan tiga sakelar akses situs tetap menyala: `www.bigseller.com`, `script.google.com`, dan `script.googleusercontent.com`.

## Uji

1. Buka tab All Orders yang dipin, pastikan daftar order tampil dan sesi masih login.
2. Tekan Cek sekarang, atau jalankan Sinkron rentang untuk rentang tanggal yang mencakup order yang sebelumnya terlewat. Order terbayar ber-SKU angka pendek dan huruf semua harus tercatat, dan order belum dibayar atau batal sebelum bayar tidak lagi muncul di daftar dilewati.
3. Periksa tab akun di Sheet: baris order yang sebelumnya terlewat sekarang ada, nama produk dan varian terisi, harga dan nilai order angka, tidak ada baris dobel. Sinkron ulang rentang yang sama harus menghasilkan 0 ditambah dan sisanya diperbarui.

Read-only terhadap order tetap berlaku. Satu-satunya klik sintetis adalah tombol Next Page atau Halaman Berikutnya yang dikenali pasti pada sinkron rentang. Tidak ada klik Pack, Kemas, Process, Print, Void, Cancel, Sync, atau checkbox. Data pembeli tidak dibaca dan tidak dicatat.
