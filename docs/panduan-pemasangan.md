# Panduan Pemasangan Pencatat Order BigSeller 0.2.6

Versi 0.2.6 mengurutkan tab akun otomatis berdasarkan tanggal dan jam bayar.

- Temuan lapangan 17 Desember 2026 malam: di tab akun ada tanggal dan jam yang tidak urut. Penyebabnya urutan daftar BigSeller mengikuti waktu order dibuat, bukan waktu bayar. Order yang dibuat tanggal sebelumnya tetapi baru dibayar hari ini menyisip di antara order tanggal sebelumnya. Datanya benar, hanya urutan barisnya mengikuti BigSeller.
- Sekarang Apps Script mengurutkan baris data tab akun berdasarkan Tanggal Bayar menurun lalu Jam Bayar menurun, terbaru di atas, sesudah setiap kiriman pencatatan selesai. setupSheet juga mengurutkan tab akun yang sudah ada, jadi baris lama langsung rapi.
- Header tidak ikut terurut, baris kosong di bawah data tidak naik, isi baris dan kunci dobel tidak berubah. Pengurutan aman diulang dan tidak membuat baris dobel.
- Tab Rekap Semua Akun tidak berubah, rumusnya sudah urut tanggal dan jam bayar sejak sebelumnya.

Perubahan versi ini hanya Apps Script. Extension tidak perlu diupdate dari 0.2.5. Alamat /exec dan token tetap sama, pengaturan extension tidak perlu diubah.

## Ganti Apps Script

Lakukan satu kali di dokumen Sheet utama, dari perangkat yang akun Googlenya benar.

1. Buka dokumen Sheet utama, lalu Extensions, Apps Script.
2. Ganti seluruh isi Kode.gs dengan apps-script/Code.gs dari paket 0.2.6, lalu simpan. Pastikan tidak ada error sintaks. Token di Script Properties tidak dibuka dan tidak diubah.
3. Jalankan fungsi setupSheet satu kali. Baris lama di semua tab akun langsung terurut tanggal dan jam bayar menurun. Bila Google meminta otorisasi, setujui sendiri.
4. Buka Deploy, Manage deployments, naikkan deployment Web app yang sudah ada ke versi baru. Jangan buat deployment baru. Execute as dan Who has access tidak diubah, alamat /exec tetap sama.

## Uji

1. Buka tab akun yang sebelumnya tidak urut. Barisnya sekarang urut Tanggal Bayar lalu Jam Bayar menurun, terbaru di atas, dan order telat bayar pindah ke posisi tanggal bayarnya.
2. Tekan Cek sekarang atau tunggu cek berkala berikutnya. Pencatatan berikutnya tetap urut tanpa perlu mengurutkan manual.
3. Jumlah baris dan isi order tidak berubah, hanya urutannya. Bila ada baris yang hilang atau dobel, catat nomor ordernya untuk diperiksa.

Read-only terhadap order tetap berlaku. Satu-satunya klik sintetis adalah tombol Next Page atau Halaman Berikutnya yang dikenali pasti pada sinkron rentang. Tidak ada klik Pack, Kemas, Process, Print, Void, Cancel, Sync, atau checkbox. Data pembeli tidak dibaca dan tidak dicatat.
