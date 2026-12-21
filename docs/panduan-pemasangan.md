# Panduan Pemasangan Pencatat Order BigSeller 0.2.11

Versi 0.2.11 memperbaiki order SKU huruf berstrip yang masih dilewati, ekspor struktur DOM, dan gulir sinkron rentang.

- Analisa langsung tab All Orders membuktikan urutan teks sel itemnya: nama produk lengkap yang diakhiri SKU yang sama, SKU baris tersendiri, varian satu kali, Unit Price, dua baris diskon, lalu qty paling akhir sesudah diskon. Qty sekarang dicari di seluruh segmen item yang sama, bukan hanya beberapa baris sesudah Unit Price. Qty multi-item tidak dipakai ulang dan tidak tertukar antar item.
- Ekspor struktur DOM tersanitasi di halaman Pengaturan sekarang mulai dari grup baris order pertama dan kedua, melewati navigasi dan sidebar, lengkap dengan metrik gulir leluhur baris order. Label diskon dan SKU huruf berstrip tampil sebagai jangkar aman, data pembeli tetap tidak diekspor.
- Sinkron rentang menggulir jendela utama lebih dulu bila wadah tabel dalam tidak bergulir vertikal, sesuai daftar tervirtualisasi yang terbukti bergulir di jendela utama. Wadah dalam yang sungguh bisa digulir vertikal tetap didahulukan. Hasil sebagian bertanda tidak lengkap tetap dikirim bila sinkron belum tuntas.

Apps Script tidak berubah. Kode.gs, deployment, alamat /exec, token, dan pengaturan extension tidak perlu diubah.

## Perbarui extension

Lakukan di tiap profil Chrome yang memakai extension ini.

1. Timpa folder extension yang terpasang dengan isi paket 0.2.11, atau ekstrak paket ke folder yang sama seperti pemasangan sebelumnya.
2. Buka `chrome://extensions`, lalu muat ulang extension Pencatat Order BigSeller sampai terbaca versi 0.2.11.
3. Segarkan tab All Orders yang sudah terbuka. Langkah ini wajib sesudah update: tab lama tetap menjalankan parser versi sebelumnya sampai disegarkan.
4. Pastikan tiga sakelar akses situs tetap menyala: `www.bigseller.com`, `script.google.com`, dan `script.googleusercontent.com`.

## Uji

1. Buka tab All Orders yang dipin, pastikan daftar order tampil dan sesi masih login.
2. Tekan Cek sekarang. Order ber-SKU huruf berstrip yang sebelumnya dilewati harus tercatat dan tidak lagi muncul di daftar dilewati.
3. Jalankan Sinkron rentang untuk rentang tanggal yang dibutuhkan. Biarkan tab sinkron tetap terlihat sampai selesai. Daftar harus melewati baris awal yang tervirtualisasi; bila berakhir bertanda tidak lengkap, hasil sebagian sudah terkirim dan sinkron perlu diulangi.
4. Periksa tab akun di Sheet: baris order yang sebelumnya terlewat sekarang ada, nama produk, SKU, varian, qty, dan harga satuan benar, nilai order angka, tidak ada baris dobel. Sinkron ulang rentang yang sama harus menghasilkan 0 ditambah dan sisanya diperbarui.

Read-only terhadap order tetap berlaku. Satu-satunya klik sintetis adalah tombol Next Page atau Halaman Berikutnya yang dikenali pasti pada sinkron rentang, ditambah pengguliran tab sinkron. Tidak ada klik Pack, Kemas, Process, Print, Void, Cancel, Sync, atau checkbox. Data pembeli tidak dibaca dan tidak dicatat.
