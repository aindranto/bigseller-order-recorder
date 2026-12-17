# Tutorial Dibantu Muse AI

Extension ini dibangun bertahap dibantu [Muse AI](https://muse.ai), dari analisa masalah, blueprint, parser daftar order, penerima Apps Script, sampai perbaikan bug yang ketemu saat uji lapangan. Keputusan produk dan uji di akun asli tetap di tangan pemilik akun. Muse AI menulis dan memeriksa kode, pemilik akun yang memutuskan fitur, menyetujui perubahan, dan membuktikan hasilnya di BigSeller dan Google Sheet.

Dokumen ini menunjukkan cara memakai Muse AI untuk memasang dan merawat extension ini. Contoh perintahnya siap salin, tinggal sesuaikan bagian dalam kurung siku.

## Aturan aman dulu

Baca ini sebelum minta bantuan AI apa pun, termasuk Muse AI.

- **Jangan kirim token, kata sandi, atau data pembeli ke chat.** Token Apps Script cukup diisi sendiri di Script Properties dan pengaturan extension. Muse AI tidak perlu melihat nilainya untuk memandu.
- **Otorisasi Google disetujui sendiri.** Kalau Google menampilkan dialog izin untuk Apps Script, baca dulu izinnya, lalu setujui dengan tanganmu sendiri. AI berhenti di dialog itu.
- **Extension ini read-only terhadap order.** Minta AI menjaga aturan yang sama: tidak mengklik Pack, Kemas, Process, Print label, Void, Cancel, Sync, checkbox order, atau tombol aksi order mana pun. Klik yang diizinkan hanya tombol Next Page yang dikenali pasti saat sinkron rentang, plus pengguliran tab sinkron.
- **Periksa perubahan sebelum menyetujui.** Minta AI menjelaskan apa yang akan diubah, berkas mana saja, dan apa dampaknya ke Sheet dan deployment, sebelum kode diganti atau tombol apa pun ditekan.
- **Data order asli tidak perlu dibagikan untuk diagnosis.** Cukup pesan error persisnya, keadaan halaman, dan tangkapan layar yang disensor. Sensor username pembeli, nama penerima, alamat, nomor HP, dan token yang mungkin terlihat.

## Tahap 1: siapkan Sheet dan Apps Script

Minta Muse AI memandu dari awal, sambil kamu yang memegang akun Google-nya.

```text
Pandu aku memasang Pencatat Order BigSeller dari repo
aindranto/bigseller-order-recorder. Mulai dari membuat Google Sheet
dan Apps Script-nya. Jelaskan satu langkah dalam satu waktu, tunggu
aku selesai sebelum lanjut. Token akan aku isi sendiri, jangan minta
nilainya. Kalau muncul dialog otorisasi Google, berhenti dan biarkan
aku yang menyetujui.
```

Hal yang perlu kamu pegang sendiri di tahap ini: mengisi properti `TOKEN` di Script Properties, menyetujui otorisasi, dan menyalin alamat `/exec` hasil deploy ke pengaturan extension. Alamat `/exec` boleh kamu tunjukkan ke AI bila perlu memeriksa isian, token tidak.

## Tahap 2: pasang extension dan isi pengaturan

```text
Extension sudah kupasang unpacked di profil Chrome akun [nama akun].
Ini tangkapan layar halaman Pengaturannya, token sudah kusensor.
Periksa isianku: nama tab akun, rentang tanggal, alamat Apps Script,
interval, dan jam aktif. Sebutkan yang kurang atau salah, jangan
mengarang nilai yang tidak terlihat.
```

Lalu siapkan halaman BigSeller-nya:

```text
Tab All Orders akun ini sudah kubuka dan kupin. Bantu aku memeriksa
apakah Product Title sudah aktif di Set Display Fields, supaya nama
produk tampil di daftar. Jangan klik tombol aksi order apa pun.
```

## Tahap 3: sinkron pertama dan periksa hasil

```text
Aku mau sinkron rentang pertama dari [tanggal mulai] sampai terbaru.
Sebelum mulai, sebutkan urutan langkahnya dan apa yang harus kulihat
kalau berhasil. Sesudah selesai, bantu aku memeriksa Sheet-nya:
jumlah baris, nama produk terisi, harga dan nilai order angka,
tidak ada baris dobel, dan Rekap Semua Akun menampilkan baris yang sama.
```

Ingat urutan khas extension ini: sinkron pertama membuat tab akun, sesudah itu `setupSheet` dijalankan sekali lagi supaya rumus Rekap Semua Akun memuat tab baru. Minta AI mengingatkan urutan itu, bukan menebak sendiri.

## Tahap 4: memperbarui Kode.gs dan deployment

Kalau ada versi baru yang mengubah Apps Script:

```text
Ada versi baru Pencatat Order BigSeller yang mengubah Kode.gs.
Bantu aku mengganti isi Kode.gs di dokumen Sheet-ku dengan versi
baru, menjalankan setupSheet sekali, lalu menaikkan deployment yang
sudah ada ke versi baru. Alamat /exec dan token jangan diubah,
deployment baru jangan dibuat. Jelaskan dulu apa yang berubah di
versi ini sebelum mulai.
```

Sesudah selesai, minta pemeriksaan hasil:

```text
Deployment sudah naik. Bantu aku memastikan pencatatan tetap jalan:
aku tekan Cek sekarang, lalu kita cocokkan baris terakhir di tab
akun dan Rekap Semua Akun. Sebutkan angka yang kamu baca dari Sheet,
jangan mengarang.
```

## Tahap 5: diagnosis pesan error

Pesan error popup dan halaman Pengaturan adalah bahan diagnosis terbaik. Laporkan persis, jangan diringkas dari ingatan.

```text
Popup extension menampilkan pesan ini persis: "[salin pesan error]".
Keadaan halaman: tab All Orders terbuka dan terpin, bahasa antarmuka
BigSeller [Indonesia/Inggris], daftar order [tampil/kosong/loading].
Rentang tanggal di pengaturan [tanggal mulai] sampai [tanggal akhir].
Analisa dulu akar masalahnya dan sampaikan dugaanmu beserta buktinya,
jangan langsung mengubah kode.
```

Contoh nyata dari pembangunan extension ini: pesan "Daftar All Orders tidak stabil dalam 20 detik" ternyata bukan sesi habis. Antarmuka BigSeller berubah ke Bahasa Indonesia, paginasi berubah bentuk jadi "1 - 100 dari 762", dan parser lama hanya mengenali kata "of". Analisa akar masalah dulu yang menemukan itu, bukan memperpanjang timeout membabi buta.

## Alur perbaikan bug yang aman

Pola yang dipakai selama extension ini dibangun, dan layak kamu minta ke AI mana pun:

1. **Laporkan keadaan persis.** Pesan error utuh, halaman apa yang terbuka, bahasa antarmuka, rentang tanggal, dan langkah terakhir sebelum error. Tangkapan layar disensor dulu.
2. **Minta analisa akar masalah sebelum kode diubah.** Dugaan harus menyebut bukti, bukan tebakan. Kalau buktinya kurang, AI minta data tambahan yang aman, bukan langsung menulis perbaikan.
3. **Setujui rencana perbaikannya.** Berkas apa saja yang berubah, apakah Apps Script ikut berubah, apakah deployment perlu dinaikkan, apakah extension perlu dipasang ulang.
4. **Uji lokal sebelum dipasang.** Repo ini punya `npm test` dengan fixture sintetis. Perbaikan yang baik menambah uji untuk bug yang baru ketemu, dan uji lama tetap lulus semua.
5. **Pasang, lalu buktikan di halaman dan Sheet asli.** Cek sekarang atau sinkron rentang, lalu cocokkan baris di tab akun dan Rekap Semua Akun. Klaim "sudah beres" tanpa bukti lapangan belum selesai.

```text
Bug-nya sudah ketemu akar masalahnya. Sekarang buat perbaikannya,
tambah uji lokal untuk kasus ini, jalankan npm test sampai lulus
semua, lalu laporkan berkas yang berubah dan langkah pasangnya.
Jangan push atau deploy apa pun sebelum aku setujui.
```

## Batasan yang perlu diingat

- Muse AI bisa salah, termasuk salah membaca tangkapan layar dan salah menebak penyebab error. Hasil akhir tetap diverifikasi di Sheet dan halaman BigSeller asli.
- AI tidak bisa membuktikan sesuatu yang tidak terlihat. Kalau AI menyebut angka baris, status, atau isi sel, minta sumber bacanya. Angka tanpa sumber patut dicurigai.
- Parser extension ini membaca tampilan BigSeller, bukan API resmi. Kalau BigSeller mengubah tampilan lagi, extension bisa perlu penyesuaian, dan alur perbaikan bug di atas adalah cara menanganinya.
- Keputusan tetap di tanganmu: fitur apa yang dibangun, kapan versi baru dipasang, dan apakah hasil uji lapangan sudah cukup. AI yang baik menyampaikan pilihan dan risikonya, bukan memutuskan sendiri.

## Perintah siap salin lainnya

Menambah akun baru:

```text
Aku mau menambah akun BigSeller lain ke dokumen Sheet yang sama.
Pandu aku: profil Chrome baru, pasang extension, nama tab akun baru,
alamat Apps Script dan token yang sama, aktifkan Product Title,
sinkron pertama, lalu setupSheet sekali lagi supaya rekap memuatnya.
Kode Apps Script tidak perlu diubah, ingatkan aku kalau aku mulai
mengutak-atiknya.
```

Memeriksa kesehatan pencatatan berkala:

```text
Bantu aku memeriksa pencatatan minggu ini dari Sheet: baris terbaru
di tiap tab akun, status yang berubah, dan apakah ada nama produk
kosong atau nilai order yang tidak cocok harga satuan kali qty.
Baca dari Sheet-nya langsung dan sebutkan angkanya apa adanya.
```

Meminta fitur baru:

```text
Aku ingin extension ini bisa [fitur]. Analisa dulu: apakah bisa
dilakukan read-only, berkas apa saja yang berubah, risiko ke data
yang sudah tercatat, dan alternatif yang lebih sederhana. Sampaikan
rekomendasimu, aku yang memutuskan sebelum dibangun.
```
