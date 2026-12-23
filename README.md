# Pencatat Order BigSeller

Extension Chrome yang mencatat order BigSeller ke Google Sheet milikmu sendiri. Satu dokumen Sheet untuk semua akun BigSeller, satu tab per akun, plus tab **Rekap Semua Akun** yang menggabungkan semuanya dengan rumus.

Extension ini membaca daftar order yang tampil di halaman BigSeller yang sudah kamu buka dan login. Tidak ada server perantara: extension mengirim langsung ke Google Apps Script di dokumen Sheet milikmu, dengan token buatanmu sendiri.

## Fitur

- Mencatat order **semua status** (New, Shipped, Completed, Canceled sesudah dibayar, Return & Refund, dan seterusnya) dari halaman All Orders.
- Rentang tanggal bayar bisa diatur di pengaturan extension, misalnya mulai 1 Desember sampai terbaru. Tanggal akhir kosong berarti sampai order terbaru.
- Satu baris per SKU. Order multi-SKU terpecah jadi beberapa baris.
- Kolom: Tanggal Bayar, Jam Bayar, Nomor Order Marketplace, Marketplace, Toko, SKU, Nama Produk, Varian, QTY, Harga Satuan, Nilai Order (Harga Satuan kali QTY), Pengiriman, Status Sistem, Status Marketplace, Terakhir Diupdate. Kolom Waktu Dicatat, Nomor Order BigSeller, dan Kunci Dobel tersembunyi.
- Anti dobel dan upsert: kunci nomor order marketplace ditambah SKU. Sinkron ulang tidak membuat baris ganda, baris lama diperbarui status dan harganya.
- Cek berkala membaca order terbaru dari tab All Orders dan memperbarui statusnya, dengan notifikasi Chrome untuk order baru. Jam aktif dan interval bisa diatur.
- Sinkron rentang manual membaca rentang tanggal penuh: daftar digulir bertahap dari jendela utama atau wadah daftar yang sungguh bisa digulir vertikal, dan tombol Next Page diklik hanya bila dikenali pasti. Bila guliran buntu, tab tersembunyi, atau batas waktu tercapai sesudah ada order terkumpul, hasil sebagian tetap dikirim bertanda tidak lengkap dan sinkron perlu diulangi.
- Multi-akun: satu profil Chrome per akun BigSeller, semua menulis ke dokumen Sheet yang sama, tab berbeda per akun.
- Popup ringkas. Hasil sinkron dan peringatan rinci dibaca di halaman Pengaturan. Ekspor struktur DOM tersanitasi di Pengaturan mulai dari baris order pertama dan kedua, melewati navigasi dan sidebar, lengkap dengan metrik gulir leluhur baris order, tanpa data pembeli.
- Baris tab akun selalu urut Tanggal Bayar lalu Jam Bayar menurun, terbaru di atas. Pengurutan jalan otomatis sesudah setiap pencatatan dan pada `setupSheet`, jadi order yang telat bayar tidak menyisip di antara order tanggal sebelumnya walau urutan daftar BigSeller mengikuti waktu order dibuat.
- Antarmuka BigSeller Bahasa Indonesia dan Inggris dua-duanya dibaca. Header kolom, label harga, label waktu, status, dan paginasi dikenali dwibahasa, jadi extension tetap jalan bila bahasa antarmuka BigSeller berubah sendiri.

## Cara kerja singkat

1. Content script membaca daftar order di halaman All Orders BigSeller yang terbuka di profil Chrome itu.
2. Service worker menyaring order menurut rentang tanggal bayar, lalu mengirimnya ke alamat Apps Script dokumen Sheet-mu dengan token.
3. Apps Script memvalidasi token dan nama tab, menulis upsert ke tab akun, lalu mengurutkan baris tab akun berdasarkan tanggal dan jam bayar menurun. Tab akun dibuat dari kiriman pertama sesuai nama tab di pengaturan profil.
4. Tab Rekap Semua Akun adalah rumus baca saja yang menggabungkan tab akun, urut tanggal dan jam bayar.

## Syarat

- Chrome atau browser berbasis Chromium yang mendukung extension Manifest V3 dan mode pengembang untuk memasang extension unpacked.
- Akun BigSeller yang sudah login di profil Chrome tersebut.
- Akun Google untuk membuat Google Sheet dan Apps Script sendiri.
- Satu profil Chrome per akun BigSeller, karena satu profil hanya bisa login ke satu akun BigSeller dalam satu waktu.

## Pemasangan

Urutan yang benar: siapkan Sheet dan Apps Script dulu, pasang extension, isi pengaturan, sinkron pertama membuat tab akun, lalu jalankan `setupSheet` sekali lagi supaya tab Rekap Semua Akun memuat tab akun itu.

### 1. Buat Google Sheet dan Apps Script

1. Buat dokumen Google Sheet baru, misalnya bernama Order BigSeller.
2. Buka Extensions, lalu Apps Script.
3. Ganti seluruh isi `Kode.gs` dengan isi berkas `apps-script/Code.gs` dari repo ini, lalu simpan.
4. Di Project Settings, Script Properties, tambah properti bernama `TOKEN` dengan nilai token buatanmu sendiri, misalnya rangkaian acak panjang. Token ini tidak ditulis di kode dan jangan dibagikan.
5. Jalankan fungsi `setupSheet` satu kali dari editor. Google akan meminta otorisasi, setujui dengan akunmu sendiri. Pada tahap ini tab Rekap Semua Akun dibuat dengan header saja, karena belum ada tab akun. Itu wajar.
6. Deploy sebagai Web app: Deploy, New deployment, jenis Web app, Execute as akunmu, Who has access Anyone. Salin alamat `/exec` yang diberikan.
7. Alamat `/exec` dan token itulah yang diisi di pengaturan extension. Memperbarui kode yang sudah terpasang nanti cukup lewat Manage deployments ke versi baru, alamat `/exec` tidak berubah.

### 2. Pasang extension

1. Unduh atau clone repo ini, atau ekstrak zip rilis.
2. Buka `chrome://extensions`, nyalakan Developer mode.
3. Klik Load unpacked, pilih folder proyek ini.
4. Pastikan tiga sakelar akses situs menyala untuk `www.bigseller.com`, `script.google.com`, dan `script.googleusercontent.com` bila Chrome menampilkannya.
5. Ulangi di tiap profil Chrome yang akun BigSeller-nya mau dicatat.
6. Sesudah memperbarui extension ke versi baru, segarkan tab All Orders yang sudah terbuka. Tab lama tetap menjalankan parser versi sebelumnya sampai disegarkan; extension memeriksa versi parser pada setiap bacaan dan berhenti dengan pesan jelas bila tab belum disegarkan.

### 3. Isi pengaturan extension

Di halaman Pengaturan extension tiap profil, isi:

- **Nama tab akun**: nama tab tujuan di dokumen Sheet untuk akun profil ini, misalnya `BrandA`. Nama ini bebas, hanya huruf, angka, spasi, strip, dan garis bawah. Tab Rekap Semua Akun terlarang karena itu tab rumus baca saja.
- **Tanggal mulai** dan **tanggal akhir** rentang tanggal bayar. Tanggal akhir boleh dikosongkan, artinya sampai terbaru.
- **Alamat Apps Script**: alamat `/exec` dari langkah deploy.
- **Token**: token yang sama dengan Script Properties.
- Interval cek dan jam aktif sesuai kebutuhan.

Simpan, lalu tekan Uji koneksi. Hasil yang benar: koneksi berhasil dan token diterima.

### 4. Siapkan halaman BigSeller

1. Buka BigSeller, halaman All Orders, lalu pin tab itu. Cek berkala membaca tab All Orders yang terpin, tab baru tidak dibuka diam-diam.
2. Aktifkan nama produk: klik ikon **Set Display Fields** di atas tabel order, centang **Product Title**, lalu Confirm. Tanpa ini nama produk tidak tampil di daftar dan kolom Nama Produk di Sheet akan kosong. Pengaturan ini per akun BigSeller, jadi ulangi di tiap akun.
3. Atur tampilan daftar ke jumlah per halaman terbesar yang nyaman, misalnya 300 per halaman, supaya sinkron rentang lebih sedikit berpindah halaman.

### 5. Sinkron pertama

1. Tekan **Sinkron rentang** dari popup atau halaman Pengaturan. Biarkan tab sinkron terlihat sampai selesai.
2. Sinkron pertama membuat tab akun di Sheet sesuai nama tab di pengaturan, beserta header-nya, dan order langsung tercatat di tab itu.
3. Sesudah sinkron pertama selesai, jalankan `setupSheet` sekali lagi dari editor Apps Script. Langkah ini menulis ulang rumus Rekap Semua Akun supaya memuat tab akun yang baru terbentuk. Tanpa langkah ini data tetap tercatat di tab akun, hanya belum muncul di rekap.
4. Periksa Sheet: baris per SKU, nama produk terisi, harga dan nilai order angka, tidak ada baris dobel. Sinkron ulang rentang yang sama harus menghasilkan 0 ditambah dan sisanya diperbarui.

Sesudah itu cek berkala berjalan sendiri pada jam aktif selama tab All Orders terbuka dan terpin.

## Menambah akun BigSeller lain

Kode Apps Script tidak perlu diubah untuk akun baru.

1. Di profil Chrome akun baru, pasang extension dan isi pengaturan: nama tab akun baru, misalnya `BrandB`, alamat Apps Script dan token yang sama, rentang tanggal.
2. Aktifkan Product Title di akun itu dan pin tab All Orders-nya.
3. Sinkron rentang pertama. Tab akun baru otomatis dibuat di Sheet.
4. Jalankan `setupSheet` sekali lagi supaya Rekap Semua Akun ikut memuat tab baru.

## Keamanan dan privasi

- **Read-only terhadap order.** Extension tidak mengklik Pack, Kemas, Process, Print label, Void, Cancel, Sync, checkbox order, atau tombol aksi order mana pun. Satu-satunya klik sintetis adalah tombol Next Page yang dikenali pasti pada sinkron rentang, ditambah pengguliran tab sinkron. Bila Next Page tidak dikenali pasti, sinkron berhenti dan melapor, tidak menebak klik.
- **Data pembeli tidak dibaca.** Username, nama penerima, wilayah, alamat, dan nomor HP tidak diambil, tidak disimpan, dan tidak dikirim. Kolom penerima dibuang sebelum parser bekerja.
- **Izin minimal.** Extension hanya meminta `storage`, `alarms`, dan `notifications`, dengan akses host hanya ke `www.bigseller.com`, `script.google.com`, dan `script.googleusercontent.com`. Tidak ada izin semua situs dan tidak ada izin `tabs`.
- **Token milikmu.** Token dibuat dan disimpan sendiri di Script Properties dan pengaturan extension. Tidak ada token, alamat deployment, atau ID Sheet di repo ini.
- Data hanya mengalir dari browsermu ke dokumen Sheet milikmu sendiri.

## Batasan yang perlu diketahui

- Parser membaca **tampilan** daftar order BigSeller, bukan API resmi. Kalau BigSeller mengubah tampilan, tata letak, atau labelnya, extension bisa perlu penyesuaian. Tata letak tampilan juga bisa berbeda antar akun, jadi uji dulu di satu akun dengan rentang pendek sebelum sinkron penuh dan sebelum menambah akun lain.
- Daftar All Orders hanya memuat order **90 hari terakhir**. Order lebih tua pindah ke Order History yang belum didukung versi ini, jadi rentang tanggal dibatasi 90 hari.
- Order tanpa tanggal bayar, misalnya belum dibayar atau batal sebelum dibayar, tidak dicatat dan dilewati diam-diam tanpa peringatan tidak lengkap. Order batal sesudah dibayar dicatat dengan statusnya. SKU angka pendek, SKU huruf kapital semua, SKU huruf kapital berstrip tanpa angka, SKU berstrip berspasi kata kapital, SKU bundling bertanda tambah, dan SKU bertanda pagar bentuk huruf pagar angka terbaca dari konteks sel itemnya, termasuk qty yang menyatu di akhir baris nama produk, SKU, atau varian, qty yang tampil paling akhir sel item sesudah baris diskon, dan varian yang terduplikasi dua baris. SKU bundling dicatat satu baris apa adanya dalam bentuk kanonis, tidak dipecah baris komponen. SKU bertanda pagar dicatat apa adanya termasuk tanda pagarnya, jadi SKU yang hanya berbeda tanda pagar dianggap SKU berbeda dan kunci anti dobelnya ikut berbeda. Blok item yang terduplikasi di teks sel digabung jadi satu baris per SKU.
- Nama produk hanya tercatat bila Product Title aktif di akun itu. Bila tidak tampil, kolomnya kosong dan tidak dikarang dari varian atau nama kurir.
- Cek berkala hanya berjalan selama Chrome terbuka dan tab All Orders ada. Ini bukan layanan latar yang berjalan saat komputer mati.

## Pengembangan

Uji lokal memakai fixture sintetis, DOM tiruan, dan tiruan Apps Script. Tidak ada data order asli di repo ini.

```sh
npm test
```

Struktur proyek:

- `manifest.json` dan `src/` isi extension Chrome.
- `apps-script/Code.gs` penerima Apps Script yang ditempel ke dokumen Sheet.
- `tests/` uji lokal parser, logika inti, sinkron, antarmuka, dan Apps Script.
- `docs/panduan-pemasangan.md` panduan memperbarui versi yang sudah terpasang.

## Dibantu Muse AI

Extension ini dibangun bertahap dibantu [Muse AI](https://muse.ai), dari analisa, blueprint, parser, Apps Script, sampai perbaikan bug lapangan. Keputusan produk dan uji di akun asli tetap di tangan pemilik akun.

Muse AI juga bisa memandu pemasangan dan perawatan extension ini: menyiapkan Sheet dan Apps Script, memeriksa pengaturan dari tangkapan layar, mengganti `Kode.gs` dan menaikkan deployment, memeriksa hasil sinkron, dan mendiagnosis pesan error. Contoh perintah siap salin dan aturan amannya ada di [docs/tutorial-dibantu-muse-ai.md](docs/tutorial-dibantu-muse-ai.md).

## Lisensi

MIT. Lihat berkas [LICENSE](LICENSE).
