# Catatan Versi

## Pemantau ntfy terpisah 0.1.0, 24 Desember 2026

- Apps Script pemantau order baru ke ntfy ditambahkan sebagai proyek terpisah di folder `apps-script-pemantau/`, berdiri sendiri dan tidak mengubah Apps Script pencatat maupun extension, yang tetap versi 0.2.12. Deployment, token, dan alamat `/exec` pencatat tidak berubah.
- Pemantau berjalan dengan pemicu waktu tiap 1 menit pada jam kerja Asia/Jakarta, bawaannya 08:00 sampai 16:30, membaca tab Rekap Semua Akun berdasarkan nama header kolom. Jalan pertama jadi patokan awal tanpa notifikasi. Hanya kunci nomor order ditambah SKU yang baru terlihat dengan Tanggal Bayar hari ini atau kemarin yang dinotifikasi, satu pesan per order dan multi-SKU digabung, jadi order lama hasil sinkron rentang dan update status tidak berisik.
- Ingatan kunci disimpan di tab tersembunyi Pemantau Kunci pada dokumen yang sama, bukan Script Properties yang batas ukurannya kecil. Riwayat kirim ditulis ke tab Riwayat Notifikasi. Kegagalan kirim dicatat dan tidak diulang supaya tidak banjir. Paling banyak 10 notifikasi per jalan, kelebihannya diringkas satu pesan.
- Pengaturan lewat Script Properties proyek pemantau: `SPREADSHEET_ID` dan `NTFY_TOPIC` wajib, `NTFY_SERVER`, `JAM_MULAI`, dan `JAM_SELESAI` boleh kosong. Properti wajib kosong membuat pemantau berhenti diam-diam tanpa mengganggu pencatatan. Panduan pemasangan langkah demi langkah ada di `apps-script-pemantau/README.md`, termasuk fungsi `ujiNotifikasi`, `pasangPemicu`, dan `resetPatokan`.

## 0.2.12, 23 Desember 2026

- SKU bertanda pagar bentuk huruf pagar angka, misalnya CONTOH#12345, sekarang terbaca. Temuan lapangan: sinkron rentang 21 Desember 2026 melewati satu order Completed karena kurang item, dan analisa langsung tab All Orders 23 Desember 2026 menunjukkan urutan teks sel itemnya nama produk, SKU bertanda pagar, varian, Unit Price titik dua fullwidth tanpa spasi, lalu qty paling akhir, tanpa baris diskon. Tanda pagar sebelumnya ditolak semua pola SKU, jadi itemnya dianggap tidak ada.
- Bentuk berpagar digolongkan SKU lemah dengan pagar yang sama seperti bentuk lain: tepat satu tanda pagar di antara dua segmen alfanumerik, keseluruhan token memuat huruf dan angka, hanya diterima di posisi SKU persis satu atau dua baris sebelum Unit Price atau tiga baris bila varian terduplikasi persis, dan hanya bila qty item terbaca di segmen item yang sama. Pagar di awal atau akhir, pagar ganda, token tanpa angka, dan nama produk yang kebetulan berpagar tidak tertangkap. Segmen kurir, marketplace, status, dan kata varian ditolak.
- Teks sel order itu juga memuat blok item yang sama terduplikasi lebih dari sekali walau tampilannya satu item. Blok terduplikasi digabung jadi tepat satu item per SKU, nama produk, varian, qty, dan harga satuan dari blok pertama yang terbaca.
- SKU berpagar tidak bentrok dengan SKU bentuk lain. Uji multi-item campuran membuktikan SKU pagar, SKU berstrip berangka, dan SKU yang sama persis tanpa pagar terbaca sebagai tiga item berbeda dengan qty dan harga masing-masing. Kunci anti dobel adalah nomor order marketplace ditambah SKU apa adanya, jadi tanda pagar ikut utuh dan SKU yang hanya berbeda tanda pagar menghasilkan kunci berbeda dan dicatat terpisah, karena memang data berbeda.
- Apps Script tidak berubah. Memperbarui cukup menimpa folder extension, memuat ulang sampai terbaca 0.2.12, menyegarkan tab All Orders, lalu sinkron rentang dengan tab sinkron tetap terlihat supaya order yang sebelumnya terlewat tercatat.

## 0.2.11, 21 Desember 2026

- Order SKU huruf kapital berstrip tanpa angka yang masih dilewati di 0.2.9 dan 0.2.10 akhirnya ketemu sebab aslinya dari analisa langsung tab All Orders: urutan teks sel item adalah nama produk lengkap yang diakhiri SKU yang sama, SKU baris tersendiri, varian satu kali, Unit Price titik dua fullwidth, dua baris diskon, dan qty paling akhir sesudah diskon. Di layar qty tampil di kanan sejajar nama produk, tetapi urutan teksnya paling bawah sel. Parser sebelumnya hanya mencari qty beberapa baris sesudah Unit Price, jadi SKU bentuk lemah ditolak dan order dilewati kurang item.
- Qty sekarang dicari di seluruh segmen item yang sama, termasuk sesudah baris diskon yang label, titik dua, dan jumlahnya terpisah baris. Pagar SKU lemah tetap posisi satu atau dua baris sebelum Unit Price, atau tiga baris bila varian terduplikasi persis. Satu baris qty tidak dipakai ulang antar item, jadi qty akhir item sebelumnya tidak meloloskan SKU lemah item berikutnya dan qty multi-item tidak tertukar.
- Ekspor struktur DOM tersanitasi diperbaiki. Ekspor lama menelusuri halaman dari atas dengan anggaran 2.000 node dan kehabisan anggaran di navigasi serta sidebar sebelum daftar order tercapai. Ekspor baru mulai dari grup baris order pertama dan kedua dengan jatah node tersendiri per grup, melewati navigasi, sidebar, dan panel menu, serta menyertakan metrik gulir tiap leluhur baris order: clientHeight, scrollHeight, scrollTop, dan overflowY terhitung. Jangkar aman ditambah label diskon dan pola SKU huruf kapital berstrip. Teks lain tetap diganti penanda panjang, data pembeli tidak diekspor.
- Sinkron rentang disesuaikan dengan bukti lapangan daftar tervirtualisasi sekitar 15 baris awal yang bergulir di jendela utama, sedangkan wadah tabel dalam hanya gulir mendatar. Wadah dalam yang overflowY-nya sungguh auto, scroll, atau overlay tetap didahulukan; selain itu jendela utama digulir pertama dengan scrollTo, cadangan geser elemen html dan body, lalu baris terakhir yang dirender dibawa ke bawah viewport. Batas tanpa kemajuan 18 detik dan hasil sebagian bertanda tidak lengkap dari 0.2.10 tetap berlaku.
- Apps Script tidak berubah. Memperbarui cukup menimpa folder extension, memuat ulang sampai terbaca 0.2.11, menyegarkan tab All Orders, lalu Cek sekarang. Sesudah order yang terlewat tercatat, jalankan sinkron rentang dengan tab sinkron tetap terlihat.

## 0.2.10, 21 Desember 2026

- Order SKU huruf kapital berstrip tanpa angka yang masih dilewati sesudah 0.2.9 terpasang dan browser direstart sekarang ditangani dari bentuk sel aslinya: qty yang menyatu di akhir baris nama produk, SKU, atau varian, misalnya "Produk Contoh ×1", dikenali dan teksnya dibersihkan dari qty itu. Varian yang terduplikasi persis dua baris, yang menggeser SKU lemah jadi tiga baris sebelum Unit Price, juga diterima dengan pagar penolakan varian berstrip, kurir, dan status yang sama. Nama yang hanya tampil versi terpotong berelipsis tidak lagi membuang qty sebelum SKU dari segmen item.
- Content script melaporkan versi parser pada setiap jawaban baca dan sinkron. Service worker membandingkannya dengan versi manifest dan berhenti sebelum mencatat apa pun bila berbeda, dengan pesan menyegarkan tab All Orders. Tab yang dibuka sebelum update extension memang tetap menjalankan parser lama sampai disegarkan.
- Sinkron rentang tidak lagi menyerah sesudah sekitar 2,8 detik tanpa baris baru dan membuang hasil terkumpul. Wadah gulir dipilih terdalam dulu lalu bergantian dengan wadah lain dan jendela, setiap geseran mengirim event scroll, dan batas tanpa baris baru diperpanjang jadi 18 detik dengan percobaan ulang di posisi yang sama. Tab sinkron yang tersembunyi ditunggu, lalu sinkron berhenti dengan pesan jelas membiarkan tab tetap terlihat, bukan menyatakan daftar tidak lengkap. Error sinkron membawa diagnostik aman posisi gulir, atBottom, dan jumlah baris DOM, tanpa data order.
- Hasil sebagian sinkron yang sudah terkumpul sekarang tetap dikirim bertanda tidak lengkap dengan peringatan mengulangi sinkron, karena upsert aman dari dobel. Berlaku untuk guliran buntu, tab tersembunyi, tombol Next Page tidak dikenali, batas halaman, dan batas waktu sesudah ada order terkumpul.
- Panduan pemasangan dan README ditambah langkah menyegarkan tab All Orders sesudah update extension. Apps Script tidak berubah. Memperbarui cukup menimpa folder extension, memuat ulang sampai terbaca 0.2.10, menyegarkan tab All Orders, lalu Cek sekarang atau sinkron rentang.

## 0.2.9, 21 Desember 2026

- Dua bentuk SKU telanjang yang sebelumnya membuat order terbayar dilewati karena tidak lengkap, kurang item, sekarang terbaca. Pertama, SKU berstrip lalu spasi kata kapital, misalnya ABCD-8802-BLACK MELANGE: gabungan strip dan spasi sekaligus tidak diterima jalur mana pun, karena SKU berstrip wajib satu token dan SKU berspasi wajib token polos tanpa strip. Kedua, SKU bundling dua komponen bertanda tambah, misalnya AB77825 + 100119872: tanda tambah ditolak semua pola, padahal kedua komponennya sendiri-sendiri SKU yang sah.
- SKU berstrip berspasi digolongkan lemah: token pertama berstrip memuat huruf dan angka, diikuti tepat satu kata kapital, total maksimal 30 karakter. Hanya diterima di posisi SKU persis, satu atau dua baris sebelum Unit Price, dan hanya bila qty item terbaca di dekatnya. Nama kurir dan marketplace ditolak, termasuk segmen kurir di awal token.
- SKU bundling dicatat satu baris apa adanya, tidak dipecah baris komponen, karena harga satuan hanya satu untuk gabungan dan memecahnya membuat Nilai Order terhitung dua kali. Syaratnya dua sampai tiga komponen yang masing-masing SKU sah, disimpan dalam bentuk kanonis KOMPONEN1 + KOMPONEN2 dengan spasi seragam, jadi tampilan plus tanpa spasi menghasilkan kunci anti dobel yang sama. Pagar posisi dan qty sama seperti bentuk lemah lain, komponen yang bukan SKU menolak seluruh gabungan.
- Apps Script tidak berubah. Memperbarui cukup menimpa folder extension dan memuat ulang sampai terbaca 0.2.9, tanpa ganti Kode.gs dan tanpa deploy ulang. Sesudah itu tekan Cek sekarang atau sinkron rentang supaya order terbayar yang sebelumnya terlewat tercatat.

## 0.2.8, 21 Desember 2026

- SKU huruf kapital semua berstrip tanpa angka, misalnya ABC-DE-FGH, sekarang terbaca. Temuan lapangan: order terbayar berstatus Completed dilewati karena tidak lengkap, kurang item. Akarnya skor SKU telanjang mewajibkan angka dan jalur SKU huruf semua 0.2.7 hanya menerima huruf kapital tanpa pemisah, jadi segmen huruf berstrip tidak pernah dikenali. Dua baris diskon pada order itu bukan penyebabnya.
- Bentuk berstrip ini digolongkan SKU lemah: dua sampai empat segmen huruf kapital, tiap segmen 2 sampai 8 huruf, total maksimal 24 karakter. Hanya diterima di posisi SKU persis, satu atau dua baris sebelum Unit Price, dan hanya bila qty item terbaca di dekatnya. Nama kurir, layanan kirim, marketplace, status, dan kata varian lazim ditolak termasuk sebagai segmen, jadi varian seperti BLACK-WHITE tidak tertangkap. SKU berstrip item sebelumnya juga tidak terbaca sebagai nama produk atau varian item berikutnya.
- Apps Script tidak berubah. Memperbarui cukup menimpa folder extension dan memuat ulang sampai terbaca 0.2.8, tanpa ganti Kode.gs dan tanpa deploy ulang. Sesudah itu tekan Cek sekarang atau sinkron rentang supaya order terbayar yang sebelumnya terlewat tercatat.

## 0.2.7, 18 Desember 2026

- SKU angka pendek dan SKU huruf kapital semua sekarang terbaca. Temuan lapangan: dua order terbayar dilewati karena tidak lengkap, kurang item. Akarnya skor SKU telanjang menolak angka di bawah 5 digit dan menolak token tanpa angka sama sekali, jadi SKU 4 digit dan SKU huruf semua tidak pernah dikenali walau posisinya persis di antara nama produk, varian, dan Unit Price.
- Bentuk lemah itu hanya diterima di posisi SKU persis, satu atau dua baris sebelum Unit Price, dan hanya bila qty item terbaca di dekatnya, termasuk qty yang tampil sebelum SKU di kanan atas sel item. Nama kurir, marketplace, status, dan kata varian lazim tetap ditolak, dan varian di bawah SKU tidak mengalahkannya. SKU berspasi juga diperketat: harus ada token yang mencampur huruf dan angka seperti pola terbukti, supaya varian berbentuk kata dan angka terpisah tidak tertangkap.
- Order tanpa Paid, misalnya belum dibayar atau batal sebelum bayar, sekarang disaring keluar sebelum validasi kelengkapan dan tidak lagi dilaporkan tidak lengkap. Sebelumnya order batal sebelum bayar ber-SKU gabungan ikut masuk daftar dilewati dan memicu peringatan, padahal memang tidak dicatat karena tidak ada tanggal bayar. Order terbayar yang sungguhan tidak lengkap tetap dilaporkan.
- Apps Script tidak berubah. Memperbarui cukup menimpa folder extension dan memuat ulang sampai terbaca 0.2.7, tanpa ganti Kode.gs dan tanpa deploy ulang. Sesudah itu tekan Cek sekarang atau sinkron rentang supaya order terbayar yang sebelumnya terlewat tercatat.

## 0.2.6, 17 Desember 2026

- Tab akun sekarang diurutkan otomatis berdasarkan Tanggal Bayar menurun lalu Jam Bayar menurun, terbaru di atas, sesudah setiap kiriman pencatatan selesai dan pada setupSheet. Temuan lapangan: urutan daftar BigSeller mengikuti waktu order dibuat, sehingga order yang dibuat tanggal sebelumnya tetapi baru dibayar hari ini menyisip tidak urut tanggal bayar di tab akun. Tab Rekap Semua Akun sebelumnya sudah urut dari rumusnya, sekarang tab akun ikut urut.
- Pengurutan manual di memori Apps Script dengan kunci tanggal dan jam yang dinormalisasi, karena sel Tanggal Bayar dan Jam Bayar bisa berbentuk teks atau objek Date. Header tidak ikut terurut, baris kosong di bawah data tidak naik, isi baris dan kunci dobel tidak berubah, dan pengurutan aman diulang.
- Perubahan hanya Apps Script. Memperbarui cukup ganti Kode.gs dokumen utama, jalankan setupSheet sekali supaya baris lama langsung rapi, lalu naikkan deployment yang sudah ada ke versi baru alamat sama. Extension tidak perlu diupdate dari 0.2.5, alamat /exec dan token tetap sama.

## 0.2.5, 17 Desember 2026

- Dukungan antarmuka BigSeller Bahasa Indonesia dan Inggris sekaligus. Bug lapangan: sesudah Chrome ditutup dan dibuka lagi, antarmuka berubah ke Bahasa Indonesia dan cek gagal dengan pesan daftar tidak stabil dalam 20 detik, padahal halaman normal dan login aktif. Akarnya paginasi berbentuk "1 - 100 dari 762" tidak terbaca, header kolom Indonesia tidak cocok dengan jangkar Inggris sehingga jalur cell gagal, dan label Harga Satuan belum dikenali.
- Header kolom Indonesia dipetakan ke nama kanonis: Rincian Produk, Total Pesanan, Nomor Pesanan & Pembeli & Nomor Pesanan Pickup, Waktu, Status Marketplace, Status Sistem, Aksi, ditambah padanan pola Informasi Penerima dan Informasi Logistik. Kolom penerima dan aksi tetap dibuang sebelum parser, kolom yang tidak dikenal tidak diteruskan, data pembeli tidak terbaca.
- Label harga Harga Satuan dan diskon Diskon dikenali selain Unit Price dan Discount, titik dua biasa dan fullwidth. Qty yang tampil di antara nama produk dan SKU tidak lagi memutus pencarian nama produk.
- Label waktu Dibuat, Dibayar, Dikirim, Selesai, Dibatalkan dikenali selain Created, Paid, Shipped, Completed, Canceled. Status Indonesia seperti Menunggu Dibayar, Belum Dibayar, Menunggu Diproses, dan Pesanan Dikirim dibaca apa adanya. Order tanpa waktu bayar tetap disaring keluar.
- Paginasi "dari" dan angka sidebar Menunggu Diproses serta Menunggu Dicetak terbaca. Daftar yang ordernya terbaca dengan isi sama dua kali berurutan diterima walau teks paginasi tidak terbaca, jadi perubahan bahasa atau tampilan tidak lagi membatalkan cek. Pesan error daftar tidak stabil sekarang menyebut kemungkinan bahasa dan tampilan antarmuka berubah.
- Tombol halaman berikutnya dikenali dari teks atau aria-label persis "Next Page" atau "Halaman Berikutnya", selain itu sinkron tetap berhenti tanpa menebak klik.
- Apps Script tidak berubah. Memperbarui cukup menimpa folder extension dan memuat ulang sampai terbaca 0.2.5, tanpa ganti Kode.gs dan tanpa deploy ulang.

## 0.2.4, 17 Desember 2026

- Persiapan repo publik: setupSheet tidak lagi membuat tab akun bawaan bernama brand tertentu. Tab akun dibuat dari kiriman pertama extension sesuai nama tab di pengaturan profil, tab Rekap Semua Akun tetap dibuat setupSheet dan rumusnya memuat tab akun yang sudah ada. Bila belum ada tab akun, rekap tampil header saja tanpa error. Sesudah sinkron pertama membuat tab akun, jalankan setupSheet sekali lagi supaya rekap memuatnya. Contoh nama brand di antarmuka dan dokumentasi diganti contoh umum, README publik dan lisensi MIT ditambahkan.

- Nama tab rumus diganti Rekap Semua Akun. Kode Apps Script, validasi nama tab extension, dan teks petunjuk memakai nama baru, nama lama tetap terlarang sebagai tujuan tulisan. Tab sungguhan diganti namanya di Sheet, setupSheet berikutnya memakai tab Rekap Semua Akun yang sama.
- Info sinkron disembunyikan dari popup. Popup tidak lagi menampilkan bagian Sinkron rentang beserta hasil dan peringatan panjangnya. Tombol Sinkron rentang tetap ada di popup, dan saat sinkron berjalan popup hanya menampilkan penanda satu baris. Status sinkron terakhir, hasil lengkap, order dilewati, dan peringatan tampil di halaman Pengaturan.
- Peringatan cek berkala di popup diringkas menjadi jumlah peringatan dan order dilewati. Rincian lengkapnya tampil di bagian Rincian cek terakhir halaman Pengaturan.
- Peringatan identitas tanggal dan jam palsu diperbaiki di Apps Script. Sel Tanggal Bayar dan Jam Bayar yang terbaca sebagai objek Date dinormalisasi ke yyyy-MM-dd dan HH:mm zona Asia/Jakarta sebelum dibandingkan, jadi tanggal yang sama tidak lagi diperingatkan. Perbedaan sungguhan tetap diperingatkan.
- Apps Script berubah hanya normalisasi peringatan itu. Memperbarui perlu ganti Kode.gs dokumen utama dan naikkan deployment yang sudah ada ke versi baru alamat sama. setupSheet tidak wajib diulang. Extension ditimpa dan dimuat ulang sampai terbaca 0.2.4.

## 0.2.3, 17 Desember 2026

- Pantauan berkala dan tombol Cek sekarang membaca tab All Orders, bukan tab status new. Tab All Orders lebih efektif karena order yang cepat dipacking tidak keluar dari jangkauan dan perubahan status order belakangan ikut terlihat. Satu tab All Orders dibuka dan dipin di tiap profil. Tab baru tidak dibuka diam-diam pada cek berkala; bila tab All Orders tidak ada, pesan error menyebut All Orders dan menyuruh membuka serta memin tab itu.
- Pembacaan cek berkala mengambil order terbaru dari jendela awal daftar All Orders, maksimal 50 order, dengan gulir terbatas, batas waktu keseluruhan 60 detik, dan batas tanpa kemajuan 20 detik. Hasil sebagian tetap dicatat dengan peringatan. Gulir dikembalikan ke atas sesudah cek. Tidak ada klik Next pada cek berkala.
- Semua order dalam rentang tanggal bayar di-upsert setiap cek supaya statusnya segar. Order tanpa tanggal bayar dilewati, order tidak lengkap dilewati dan dilaporkan. Notifikasi hanya untuk order yang belum pernah terlihat lokal dan benar-benar ditambah di Sheet.
- Popup: label Order new terbaca menjadi Order terbaca. Halaman opsi menjelaskan pantauan All Orders.
- Sinkron rentang tidak berubah, tetap mode terpisah membaca rentang penuh di tab All Orders khusus.
- Apps Script tidak berubah. Memperbarui cukup menimpa folder extension dan memuat ulang, tanpa ganti Kode.gs dan tanpa deploy ulang. Sesudah itu buka dan pin tab All Orders, lalu tekan Cek sekarang.

## 0.2.2, 17 Desember 2026

- Perbaikan tiga temuan lapangan sesudah sinkron 0.2.1 berhasil. Pertama, sebagian baris Nama Produk terisi nama kurir atau marketplace seperti SPX Instant Prioritas, Gojek, Grab, JNE Reguler, Tokopedia, J&T-MP. Parser sekarang menyingkirkan daftar nama kurir dan marketplace itu, baris pendek berawalan nama kurir, dan sisa kanal sesudah pola Marketplace-ID. Nama produk yang memang tidak tampil menjadi kosong, nama produk asli yang panjang tetap terbaca.
- Kedua, Nilai Order sekarang Harga Satuan dikali QTY per baris, dihitung Apps Script saat tulis dan update. Nilai dari sel Order Value BigSeller tidak dipakai lagi, jadi order multi-SKU tidak berulang nilai yang sama. Harga kosong berarti Nilai Order kosong. Baris lama terkoreksi saat sinkron ulang.
- Ketiga, order dengan SKU berspasi tanpa strip terlewat. Parser mengenali SKU berspasi pendek dari konteks sel item, satu atau dua baris sebelum Unit Price, termasuk bentuk berlabel SKU:. SKU berstrip, bertitik, dan angka telanjang tetap benar.
- setupSheet membersihkan Nama Produk lama yang isinya persis nama kurir atau marketplace menjadi kosong di tab akun dan melaporkan jumlahnya. Aman diulang.
- setupSheet menyembunyikan kolom Waktu Dicatat dan Nomor Order BigSeller di tab akun, selain Kunci Dobel. Data tetap ada, skema tidak berubah, tab rekap tetap memuat semua kolom. Kolom yang dibuka sembunyinya manual disembunyikan lagi pada setupSheet berikutnya.
- Memperbarui perlu ganti Code.gs dokumen utama, jalankan setupSheet, deploy versi baru alamat sama, timpa folder extension dan muat ulang, lalu sinkron ulang rentang yang sama. Sinkron ulang aman anti dobel, mengoreksi Nilai Order, dan mencatat order ber-SKU berspasi yang sebelumnya terlewat.

## 0.2.1, 17 Desember 2026

- Perbaikan bug lapangan: satu order tidak lengkap, kurang item, membatalkan seluruh cek status new dan sinkron rentang tampil Berjalan tanpa menulis apa pun. Akarnya order tidak lengkap melempar error yang bisa membuat pesan sinkron tidak pernah dijawab, dan tidak ada batas waktu, penjaga tab tertutup, atau pembersihan status Berjalan yang basi. Tab sinkron tidak terlihat juga membuat daftar tervirtualisasi berhenti memuat baris.
- Order tidak lengkap sekarang dilewati dan dilaporkan nomor serta alasannya di popup. Order lain semua status tetap dicatat atau diperbarui upsert, tanpa dobel.
- Sinkron rentang punya batas waktu keseluruhan 180 detik dan batas tanpa kemajuan 30 detik di pengumpul, penjaga 60 detik dan pendeteksi tab tertutup di service worker, dan status Berjalan tanpa kemajuan lebih dari 90 detik ditandai terputus. Tab sinkron diaktifkan selama sinkron supaya baris terus termuat.
- Parser item diperkuat: qty berlabel Qty, Quantity, Jumlah, qty pcs, qty angka telanjang di segmen item, SKU sesudah Unit Price, SKU kuat tanpa qty di dekatnya. Nomor order marketplace tidak lagi bisa tertangkap sebagai SKU, dan SKU berlabel tidak menambah item bayangan.
- Apps Script dan skema Sheet tidak berubah. Memperbarui cukup menimpa folder extension dan memuat ulang, lalu sinkron ulang rentang yang sama.

## 0.2.0, 17 Desember 2026

- Satu dokumen spreadsheet tab per akun BigSeller menggantikan Sheet terpisah per brand. Tiap profil Chrome mengatur nama tab akunnya, Apps Script memvalidasi nama tab dan menolak tab rekap sebagai tujuan tulisan. Tab akun dibuat beserta header bila belum ada.
- Rentang tanggal bayar diatur di pengaturan extension, tanggal akhir kosong berarti terbaru. Baseline dihapus, diganti saringan tanggal. Tanggal mulai lebih tua dari 90 hari dipotong ke batas daftar semua order dengan peringatan.
- Mode sinkron rentang manual dari popup atau opsi: membaca halaman status=all di tab khusus, semua status termasuk selesai dan batal sesudah dibayar, order tanpa tanggal bayar disaring keluar. Daftar tervirtualisasi digulir bertahap dan dikumpulkan per nomor BS. Tombol Next Page diklik hanya bila dikenali pasti dari teks atau aria-label persis, selain itu sinkron berhenti dengan error dan tidak menebak klik. Kemajuan dan hasil tampil di popup dan opsi.
- Parser diperluas ke semua status hasil pemetaan: label waktu Created, Paid, Shipped, Completed, Canceled, status sistem New, Shipped, Completed, Canceled, Unpaid, Return & Refund, status marketplace apa adanya termasuk In transit, Delivered, Cancelled, Cancellation.
- Apps Script multi-tab upsert: kolom Terakhir Diupdate baru, migrasi header 0.1.1 dan 0.1.2 aman dan idempoten, header lama dimigrasi dan tab rekap disiapkan setupSheet. Baris lama diperbarui status, pengiriman, harga, nilai order, dan Terakhir Diupdate. Field identitas tidak ditimpa, perbedaan dilaporkan. Nama produk kosong tidak menimpa yang terisi.
- Tab rekap rumus atas tab akun dengan kolom Akun di depan, urut tanggal dan jam bayar, tahan tab akun kosong.
- Pengiriman ke Apps Script bertahap per 50 order. Kegagalan di tengah dilaporkan dengan jumlah yang sudah terkirim, sinkron ulang aman karena upsert.
- Memperbarui perlu ganti Code.gs dokumen utama, jalankan setupSheet, deploy versi baru alamat sama, timpa folder extension, lalu isi nama tab akun dan tanggal mulai di tiap profil. Langkah lengkap di panduan 0.2.0.

## 0.1.4, 17 Desember 2026

- Perbaikan bug lapangan: kolom Nama Produk terisi nama kurir pada akun yang sel itemnya tidak menampilkan nama produk. Baris kurir pilihan pembeli yang berdiri sendiri sebelum SKU terbaca sebagai nama produk.
- Pencarian nama produk sekarang menyingkirkan baris nama kurir, kanal pengiriman berpola Marketplace-ID, dan baris Buyer-designated Logistics. Bila tidak ada kandidat nama lain, Nama Produk kosong.
- Uji sintetis baru meniru bentuk itu, termasuk varian Default. Apps Script dan skema Sheet tidak berubah, memperbarui cukup menimpa folder extension dan memuat ulang di chrome://extensions. Baris lama yang sudah terlanjur terisi nama kurir tidak berubah sendiri, perbaiki manual di Sheet bila perlu.

## 0.1.3, 17 Desember 2026

- Perbaikan bug lapangan "Order tidak lengkap, kurang: item" di akun lain. Tata letak field akun itu berbeda: sel Item details tidak menampilkan nama produk, SKU tampil telanjang tanpa label dan dominan angka murni, diikuti varian, Unit Price, lalu qty.
- Parser mengenali SKU telanjang, termasuk angka murni, dari konteks baris Unit Price dan qty di dekatnya. Pada jalur cell, pencarian dibatasi isi kolom Item details. Nomor order, resi, tanggal, harga, dan qty tidak tertangkap sebagai SKU.
- Nama produk boleh kosong bila memang tidak tampil di halaman. Kolom Nama Produk di Sheet kosong untuk akun dengan tata letak ini, tidak dikarang dari varian.
- Order multi-item SKU angka, baris diskon TikTok, blok item terduplikasi, dan varian yang terduplikasi persis dalam satu baris ditangani tanpa item dobel.
- Pesan error order tidak lengkap sekarang menyertakan nomor order marketplace bila sudah terbaca.
- Fixture sintetis baru meniru tata letak akun tersebut. Apps Script dan skema Sheet tidak berubah, memperbarui cukup menimpa folder extension dan memuat ulang di chrome://extensions.

## 0.1.2, 16 Desember 2026

- Kolom Harga Satuan per SKU dan Nilai Order total di Google Sheet, sesudah QTY dan sebelum Pengiriman. Keduanya ditulis sebagai angka rupiah bulat.
- Parser membaca harga satuan dari baris Unit Price di segmen item dan nilai order dari jumlah IDR pertama di kolom Order Value. Baris diskon dan jumlah sekunder tidak tertukar. Pemisah ribuan gaya Indonesia dan Inggris dua-duanya diterima.
- Harga yang tidak terbaca dikosongkan dan diberi peringatan di hasil cek, tanpa menggagalkan pencatatan order.
- Apps Script memigrasi Sheet lama skema 0.1.1 secara aman: dua kolom harga disisipkan sesudah QTY, data dan kunci dobel baris lama bergeser utuh, harga baris lama kosong. Header yang tidak dikenal tidak diubah dan memunculkan error yang jelas.
- Memperbarui dari 0.1.1 perlu menempel Code.gs baru, menjalankan setupSheet satu kali, dan memperbarui deployment yang sudah ada ke versi baru supaya alamat /exec tidak berubah. Langkahnya ada di panduan pemasangan.

## 0.1.1, 16 Desember 2026

- Tombol Catat order yang tampil di halaman opsi, dengan konfirmasi. Tombol ini menghapus daftar anti dobel lokal saja dan baseline tetap selesai, jadi cek berikutnya mencatat order status new yang sedang tampil ke Sheet. Anti dobel di Sheet tetap berlaku.
- Perilaku baseline, reset baseline, parser, jadwal cek, dan kontrak Apps Script tidak berubah.
- Uji otomatis untuk perilaku tombol baru dan reset baseline lama.

## 0.1.0, 16 Desember 2026

- Rilis pertama sesuai blueprint yang disetujui.
- Content script read-only dengan penunggu daftar stabil dan validasi jumlah order.
- Parser jangkar teks dan struktur. Selector class belum terkunci, menunggu bukti DOM yang mengekspos class.
- Cek berkala 5 menit pada jam aktif 08.00 sampai 16.30 WIB, bisa diubah di opsi.
- Mode baseline pada run pertama, anti dobel nomor order marketplace tambah SKU.
- Popup status, halaman opsi, uji koneksi, reset baseline, ekspor struktur DOM tersanitasi.
- Apps Script penerima dengan pemeriksaan token, LockService, dan kolom kunci dobel tersembunyi.
- Uji otomatis fixture sintetis untuk parser dan logika inti.
