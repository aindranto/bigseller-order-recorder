# Panduan Pemasangan Pencatat Order BigSeller 0.2.10

Versi 0.2.10 memperbaiki order yang masih dilewati dan sinkron rentang yang berhenti di tengah jalan.

- Qty yang menyatu di akhir baris nama produk, SKU, atau varian, misalnya "Produk Contoh ×1", sekarang dikenali. Nama produk, SKU, dan varian dibersihkan dari qty menyatu itu.
- Varian yang terduplikasi persis dua baris, yang menggeser SKU bentuk lemah seperti SKU huruf kapital berstrip tanpa angka jadi tiga baris sebelum Unit Price, sekarang diterima. Varian berstrip, nama kurir, dan status tetap ditolak sebagai SKU.
- Nama produk yang hanya tampil versi terpotong berelipsis tidak lagi membuang qty sebelum SKU. Nama produknya kosong, itemnya tetap tercatat.
- Extension memeriksa versi parser tab All Orders pada setiap bacaan. Tab yang dibuka sebelum update tetap menjalankan parser lama sampai disegarkan; bila versinya berbeda, cek dan sinkron berhenti dengan pesan menyegarkan tab dan tidak mencatat apa pun dari bacaan itu.
- Sinkron rentang menggulir wadah daftar terdalam dulu lalu bergantian dengan wadah lain dan jendela, menunggu lebih lama sebelum menyerah, dan mendeteksi tab sinkron yang tersembunyi. Hasil sebagian yang sudah terkumpul tetap dikirim bertanda tidak lengkap dengan peringatan mengulangi sinkron, bukan dibuang.

Apps Script tidak berubah. Kode.gs, deployment, alamat /exec, token, dan pengaturan extension tidak perlu diubah.

## Perbarui extension

Lakukan di tiap profil Chrome yang memakai extension ini.

1. Timpa folder extension yang terpasang dengan isi paket 0.2.10, atau ekstrak paket ke folder yang sama seperti pemasangan sebelumnya.
2. Buka `chrome://extensions`, lalu muat ulang extension Pencatat Order BigSeller sampai terbaca versi 0.2.10.
3. Segarkan tab All Orders yang sudah terbuka. Langkah ini wajib sesudah update: tab lama tetap menjalankan parser versi sebelumnya sampai disegarkan.
4. Pastikan tiga sakelar akses situs tetap menyala: `www.bigseller.com`, `script.google.com`, dan `script.googleusercontent.com`.

## Uji

1. Buka tab All Orders yang dipin, pastikan daftar order tampil dan sesi masih login.
2. Tekan Cek sekarang, atau jalankan Sinkron rentang untuk rentang tanggal yang mencakup order yang sebelumnya terlewat. Biarkan tab sinkron tetap terlihat sampai selesai. Order ber-SKU huruf berstrip yang sebelumnya dilewati harus tercatat dan tidak lagi muncul di daftar dilewati.
3. Periksa tab akun di Sheet: baris order yang sebelumnya terlewat sekarang ada, nama produk dan varian bersih tanpa qty menyatu, harga satuan dari Unit Price, nilai order angka, tidak ada baris dobel. Sinkron ulang rentang yang sama harus menghasilkan 0 ditambah dan sisanya diperbarui.
4. Bila sinkron berakhir bertanda tidak lengkap, hasil sebagian sudah terkirim. Ulangi sinkron dengan tab sinkron tetap terlihat untuk melengkapinya.

Read-only terhadap order tetap berlaku. Satu-satunya klik sintetis adalah tombol Next Page atau Halaman Berikutnya yang dikenali pasti pada sinkron rentang. Tidak ada klik Pack, Kemas, Process, Print, Void, Cancel, Sync, atau checkbox. Data pembeli tidak dibaca dan tidak dicatat.
