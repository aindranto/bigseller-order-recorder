# Pemantau Order Baru ke ntfy

Apps Script terpisah versi 0.1.0 yang memantau tab **Rekap Semua
Akun** pada dokumen Order BigSeller, lalu mengirim notifikasi
order baru ke hape lewat [ntfy](https://ntfy.sh).

Proyek ini berdiri sendiri. Apps Script pencatat dan extension
Pencatat Order BigSeller tidak diubah sama sekali: deployment,
token, alamat `/exec`, dan pengaturan extension tetap seperti
sebelumnya. Kalau pemantau ini bermasalah, pencatatan order tetap
jalan. Matikan saja pemicunya.

## Cara kerja

- Pemicu waktu menjalankan fungsi `pantauOrderBaru` tiap 1 menit.
- Di luar jam kerja, bawaannya 08:00 sampai 16:30 Asia/Jakarta,
  fungsi langsung berhenti tanpa membaca Sheet.
- Baris rekap dibaca berdasarkan nama header kolom, bukan posisi
  kolom tetap. Kunci tiap baris adalah nomor order marketplace
  ditambah SKU.
- Jalan pertama jadi patokan awal: semua kunci yang sudah ada
  dicatat tanpa notifikasi. Order lama tidak berisik.
- Kunci baru dengan Tanggal Bayar hari ini atau kemarin
  dinotifikasi, satu pesan per order. Order multi-SKU digabung
  satu pesan berisi daftar SKU dan qty.
- Order lama yang baru muncul karena sinkron rentang dicatat
  ingatannya tanpa notifikasi. Update status order lama juga
  tidak dinotifikasi, kuncinya sama.
- Paling banyak 10 notifikasi per jalan. Kelebihannya diringkas
  satu pesan, rinciannya tetap tercatat di riwayat.
- Isi notifikasi: akun, toko, marketplace, nomor order, SKU,
  nama produk, varian, qty, nilai order, pengiriman, status, dan
  waktu bayar. Tanpa data pembeli, memang tidak ada di Sheet.
- Riwayat kirim ditulis ke tab **Riwayat Notifikasi** di dokumen
  yang sama: waktu kirim, akun, nomor order, toko, SKU, qty,
  nilai order, dan status kirim. Tab dibuat otomatis bila belum
  ada.
- Ingatan kunci disimpan di tab tersembunyi **Pemantau Kunci**
  pada dokumen yang sama. Tab ini tidak ikut rumus Rekap Semua
  Akun. Jangan dihapus kecuali mau patokan ulang.
- Kegagalan kirim ntfy dicatat `Gagal` di riwayat dan ordernya
  tidak dinotifikasi ulang, supaya server ntfy yang sedang
  bermasalah tidak berubah jadi banjir pesan tiap menit.

## Yang disiapkan

- Dokumen Order BigSeller yang sudah jalan dengan tab Rekap
  Semua Akun, dan ID dokumennya. ID ada di alamat dokumen,
  di antara `/d/` dan `/edit`.
- Aplikasi ntfy di hape, dari Play Store atau App Store.
- Nama topik ntfy acak panjang buatan sendiri, misalnya gabungan
  kata dan angka acak yang sulit ditebak, contoh bentuknya
  `order-contoh-x7k2p9q4m8z1`. Topik di ntfy.sh gratis tidak
  memakai kata sandi, jadi nama topik itulah kuncinya. Jangan
  pakai nama yang mudah ditebak, jangan bagikan ke siapa pun,
  dan jangan tulis topik asli di repo atau tangkapan layar.

## Langkah pemasangan

1. Buka [script.google.com](https://script.google.com) dengan
   akun Google yang punya akses ke dokumen Order BigSeller.
2. Buat proyek baru, beri nama misalnya `Pemantau Order ntfy`.
   Ini proyek berdiri sendiri, bukan Apps Script yang terikat ke
   dokumen.
3. Hapus isi berkas `Code.gs` bawaan, tempel seluruh isi
   `Kode.gs` dari folder ini, lalu simpan.
4. Buka **Project Settings**, bagian **Script Properties**,
   tambahkan properti berikut:

   | Properti | Isi | Wajib |
   | --- | --- | --- |
   | `SPREADSHEET_ID` | ID dokumen Order BigSeller | Ya |
   | `NTFY_TOPIC` | Nama topik acak panjang buatan sendiri | Ya |
   | `NTFY_SERVER` | Kosongkan untuk `https://ntfy.sh`, atau alamat server ntfy sendiri | Tidak |
   | `JAM_MULAI` | Kosongkan untuk `08:00`, atau jam mulai format `HH:mm` | Tidak |
   | `JAM_SELESAI` | Kosongkan untuk `16:30`, atau jam selesai format `HH:mm` | Tidak |

   Properti wajib yang kosong membuat pemantau berhenti
   diam-diam dan hanya mencatat log. Pencatatan order tidak
   terganggu.
5. Pasang aplikasi ntfy di hape, lalu langganan topik yang sama
   persis dengan `NTFY_TOPIC`. Izinkan notifikasi aplikasinya.
6. Di editor Apps Script, pilih fungsi `ujiNotifikasi`, tekan
   **Run**. Google akan meminta otorisasi: setujui sendiri
   dengan akun yang sama. Sesudahnya satu notifikasi contoh
   data sintetis harus masuk ke hape, dan satu baris
   `Terkirim (uji)` muncul di tab Riwayat Notifikasi.
   Kalau gagal, periksa nama topik di properti dan di aplikasi
   harus sama persis, lalu jalankan lagi.
7. Pilih fungsi `pasangPemicu`, tekan **Run** sekali. Pemicu
   waktu tiap 1 menit terpasang. Menjalankannya lagi aman,
   pemicu lama fungsi yang sama dihapus dulu jadi tidak dobel.
8. Tunggu jalan pertama di jam kerja. Jalan pertama hanya
   mencatat patokan awal, tidak ada notifikasi. Order baru
   berikutnya yang masuk ke Rekap Semua Akun akan dinotifikasi
   paling lama sekitar 1 menit sesudah barisnya masuk Sheet,
   ditambah jeda cek extension.

## Fungsi lain

- `resetPatokan`: mencatat semua kunci yang ada sekarang sebagai
  sudah terlihat tanpa notifikasi. Pakai sesudah sinkron rentang
  besar atau bila ingatan kunci mau dimulai bersih.
- Mematikan pemantau: buka menu **Triggers** di proyek ini,
  hapus pemicu `pantauOrderBaru`. Pencatatan order tidak
  terpengaruh.

## Batasan

- Notifikasi telat sampai sekitar 1 menit dari baris masuk
  Sheet, karena pemantau berjalan berkala, bukan detik itu juga.
- Pemantau melihat baris baru di rekap, tetapi tidak tahu baris
  itu datang dari cek berkala extension atau sinkron rentang.
  Penjaganya tanggal bayar: hanya hari ini dan kemarin yang
  dinotifikasi. Sinkron rentang yang mencatat order kemarin yang
  belum pernah terlihat tetap bisa memicu notifikasi, itu memang
  order yang baru ketahuan.
- Order yang gagal terkirim tidak dicoba ulang otomatis.
  Buktinya ada di tab Riwayat Notifikasi dengan status `Gagal`.
- ntfy.sh gratis punya batas pesan harian per alamat IP dan
  topik tanpa reservasi. Untuk volume order toko biasa batas itu
  jauh di atas kebutuhan. Server ntfy sendiri bisa dipakai lewat
  `NTFY_SERVER` bila mau.
