# CAS Laundry — Aplikasi Laundry Berbasis Web dengan Timbangan Digital

Web app untuk Tugas Akhir *"Implementasi Timbangan Digital Dalam Rancang Bangun Aplikasi Laundry
Berbasis Web di CAS Laundry"*. Berat dibaca secara real-time dari ESP8266 + HX711 (+ GPS NEO-6M)
melalui Firebase Realtime Database.

**Teknologi:** HTML, CSS, dan JavaScript biasa (ES modules, tanpa proses build) · Firebase JS SDK
modular v10 (dimuat dari CDN) · Firebase Authentication · Firebase Realtime Database · Firebase Hosting.

---

## 1. Struktur folder

```
Wibsite Timbangan/
├── firebase.json            # konfigurasi Hosting + lokasi file rules
├── .firebaserc              # ID project Firebase (default: test-96044)
├── database.rules.json      # Security Rules Realtime Database
└── public/                  # ← folder ini yang di-deploy
    ├── index.html           # shell aplikasi (sidebar + halaman)
    ├── login.html           # halaman login
    ├── css/style.css
    └── js/
        ├── firebaseConfig.js    # ← ISI KONFIGURASI FIREBASE DI SINI
        ├── firebase.js          # inisialisasi SDK
        ├── scale.js             # listener real-time timbangan/terkini (onValue)
        ├── utils.js             # tarif default, format, modal, toast, CSV
        ├── app.js               # auth guard + router (#/dashboard, #/member, …)
        ├── login.js
        └── pages/
            ├── dashboard.js     # berat real-time, status perangkat, penimbangan terbaru
            ├── member.js        # CRUD member
            ├── transaksi.js     # transaksi baru + "Ambil dari Timbangan" + daftar
            ├── antarjemput.js   # jadwal, alamat, status, petugas
            ├── riwayat.js       # riwayat transaksi & penimbangan (filter tanggal)
            ├── laporan.js       # rekap harian/mingguan/bulanan
            └── pengaturan.js    # tarif per kg + daftar petugas
```

## 2. Kenapa Realtime Database (bukan Firestore)?

| Pertimbangan | Keputusan |
|---|---|
| Data timbangan **sudah** di Realtime Database (`timbangan/terkini`) dan firmware tidak boleh diubah | Memakai database yang sama → satu SDK, satu file rules, satu koneksi. |
| Firestore dan RTDB adalah dua produk terpisah dengan rules terpisah | Memakai keduanya akan menambah kerumitan tanpa manfaat berarti untuk skala satu outlet laundry. |
| Volume data kecil (puluhan transaksi/hari) | Query RTDB (`orderByChild` + rentang tanggal) sudah cukup untuk riwayat dan laporan. |
| Kebutuhan real-time (berat, daftar transaksi, status antar-jemput) | RTDB memang dirancang untuk sinkronisasi real-time dengan latensi rendah. |

Firestore baru lebih unggul jika butuh query majemuk yang kompleks (mis. filter status + member +
rentang tanggal sekaligus) atau data berskala sangat besar. Keduanya di luar batasan masalah TA ini.

## 3. Struktur data

```
timbangan/terkini          ← ditulis ESP8266 (TIDAK diubah oleh web)
  { berat, gps_valid, lat, lng, waktu }

members/{id}               { nama, noHp, alamat, createdAt, updatedAt }

transaksi/{id}             { kode, memberId, namaPelanggan, noHp, alamat,
                             layanan: "cuci" | "cuci_kering" | "setrika",
                             tarif, beratKg, beratGram, sumberBerat: "timbangan" | "manual",
                             total, status: "baru" | "diproses" | "selesai",
                             catatan, createdAt, updatedAt, selesaiPada, dibuatOleh }

penimbangan/{id}           { beratGram, gps_valid, lat, lng, waktuAlat, dicatatPada,
                             sumber: "transaksi" | "dashboard", transaksiId, keterangan, dicatatOleh }

jemput/{id}                { memberId, nama, noHp, alamat, jadwal, petugas,
                             status: "dijemput" | "diantar" | "selesai",
                             transaksiId, kodeTransaksi, catatan, createdAt, updatedAt }

pengaturan/tarif           { cuci, cuci_kering, setrika, updatedAt, updatedBy }
pengaturan/petugas/{id}    { nama }
```

Catatan:

- Firmware hanya **menimpa** `timbangan/terkini` (tidak ada riwayat). Karena itu web menyimpan
  riwayat penimbangan ke `penimbangan/`, yaitu setiap kali tombol **Ambil dari Timbangan**
  dipakai lalu transaksinya disimpan, atau tombol **Catat Pembacaan Saat Ini** di Dashboard ditekan.
- Transaksi menyimpan salinan nama, no. HP, alamat, dan tarif saat itu. Jadi jika member dihapus
  atau tarif diubah, transaksi lama tetap benar.
- Menyimpan transaksi dilakukan dalam **satu operasi atomik** (member baru, transaksi, dan
  penimbangan sekaligus).
- Status perangkat dihitung dari selisih jam server Firebase dengan field `waktu`. Jika lebih
  dari **15 detik** tidak ada update, perangkat dianggap **Offline** (ubah `OFFLINE_MS` di
  `js/utils.js`). Karena itu firmware harus mengirim `waktu` dalam **epoch milidetik yang benar**
  (dari NTP atau GPS) dan mengirim ulang secara berkala, walaupun beratnya tidak berubah.

## 4. Mengisi konfigurasi Firebase

1. Buka [Firebase Console](https://console.firebase.google.com) → project Anda.
2. Klik ikon gerigi → **Project settings** → tab **General**.
3. Di bagian **Your apps**, jika belum ada Web app, klik ikon **`</>`** (Add app → Web).
   Beri nama (mis. `cas-laundry-web`). Tidak perlu mencentang Hosting di langkah ini.
4. Salin objek `firebaseConfig` yang ditampilkan, lalu tempel nilainya ke
   **`public/js/firebaseConfig.js`**, gantikan semua nilai yang diawali `ISI_`.
   Pastikan `databaseURL` tetap
   `https://test-96044-default-rtdb.asia-southeast1.firebasedatabase.app`.
5. Jika ID project Anda **bukan** `test-96044`, ubah juga `.firebaserc`.

> `apiKey` Firebase Web **bukan rahasia**. Yang melindungi data adalah Security Rules (langkah 5).

## 5. Langkah manual di Firebase Console

### a. Aktifkan Authentication (Email/Password)
1. **Build → Authentication → Get started**.
2. Tab **Sign-in method** → **Email/Password** → **Enable** → Save.
3. Tab **Users** → **Add user**. Buat akun admin/petugas, mis. `admin@caslaundry.id` + password
   (minimal 6 karakter). Buat satu akun untuk setiap petugas yang perlu login.
4. Tab **Settings → Authorized domains**: `localhost` sudah ada secara default. Domain
   `*.web.app` / `*.firebaseapp.com` otomatis ditambahkan setelah deploy.
   Jika memakai Live Server dengan `127.0.0.1`, tambahkan `127.0.0.1` di sini.

### b. Pasang Security Rules Realtime Database
Pilih salah satu cara:

- **Lewat Console:** **Build → Realtime Database → tab Rules** → hapus isi lama → tempel seluruh
  isi file [`database.rules.json`](database.rules.json) → **Publish**.
- **Lewat CLI:** `firebase deploy --only database` (lihat bagian 7).

Isi rules:

| Path | Baca | Tulis |
|---|---|---|
| `timbangan/terkini` | hanya user login | **siapa saja** (ESP8266 tanpa login). Tetap divalidasi: `berat` dan `waktu` wajib berupa angka, `gps_valid` boolean, `lat`/`lng` dalam rentang koordinat. |
| `members`, `transaksi`, `jemput`, `penimbangan`, `pengaturan` | hanya user login | hanya user login, dengan validasi field wajib dan nilai status/layanan |
| path lain | ditolak | ditolak |

`.indexOn` di rules **wajib** ada. Rules ini dipakai oleh query tanggal (Riwayat & Laporan) dan
query status (Dashboard). Tanpa itu, Firebase akan memberi peringatan dan mengunduh seluruh data.

Setelah publish, cek bahwa ESP8266 masih bisa mengirim (angka di Dashboard terus berubah).
Jika firmware mengirim field **tambahan** di luar 5 field di atas, rules ini tetap mengizinkannya.

> **Catatan keamanan untuk bab pembahasan:** `.write: true` pada `timbangan/terkini` berarti
> siapa pun yang tahu URL database bisa menulis data berat palsu ke path itu (tetapi **tidak** bisa
> membaca atau mengubah data lain). Ini kompromi yang dipilih karena firmware menulis tanpa
> autentikasi. Peningkatan untuk ke depan: buat akun khusus perangkat di Firebase Auth, lalu
> firmware login lewat REST API (`identitytoolkit` → `idToken`), kirim dengan `?auth=<idToken>`,
> dan ubah rules menjadi `"auth.uid === '<UID_PERANGKAT>'"`.

### c. (Opsional) Isi data awal
Setelah login pertama:
1. **Pengaturan** → atur tarif per kg (default Cuci Rp5.000, Cuci+Kering Rp7.000, Setrika Rp4.000)
   → **Simpan Tarif**.
2. **Pengaturan** → tambahkan nama petugas antar-jemput.

## 6. Menjalankan di komputer (lokal)

Karena memakai ES modules, file **tidak bisa** dibuka dengan klik ganda (`file://`). Aplikasi harus
dijalankan lewat web server lokal. Pilih salah satu cara:

**A. VS Code Live Server** (paling mudah)
1. Pasang ekstensi *Live Server* (Ritwick Dey).
2. Klik kanan `public/login.html` → **Open with Live Server**.
3. Jika alamatnya `127.0.0.1`, tambahkan `127.0.0.1` ke Authorized domains (5a langkah 4),
   atau ganti manual menjadi `http://localhost:5500/public/login.html`.

**B. Node.js (npx)**
```bash
npx serve public
# buka http://localhost:3000/login.html
```

**C. Firebase CLI** (setelah langkah 7.1)
```bash
firebase serve --only hosting
# buka http://localhost:5000
```

Perlu koneksi internet karena SDK Firebase dan font dimuat dari CDN.

## 7. Deploy ke Firebase Hosting

1. Pasang Node.js (LTS), lalu Firebase CLI dan login:
   ```bash
   npm install -g firebase-tools
   firebase login
   ```
2. Dari folder project (yang berisi `firebase.json`), pastikan project benar:
   ```bash
   firebase use test-96044      # atau ID project Anda
   ```
   `firebase.json` dan `.firebaserc` sudah disiapkan, jadi **tidak perlu** `firebase init`.
   Jika `firebase init` tetap dijalankan, **jangan** menimpa `public/index.html`.
3. Deploy hosting dan rules sekaligus:
   ```bash
   firebase deploy --only hosting,database
   ```
4. Aplikasi bisa diakses di `https://<project-id>.web.app` (mis. `https://test-96044.web.app`),
   lalu login dengan akun dari langkah 5a.

Untuk update berikutnya cukup jalankan `firebase deploy --only hosting`. File JS/CSS dikirim
dengan header `no-cache`, jadi perangkat petugas langsung mendapat versi terbaru.

## 8. Alur penggunaan singkat

1. **Login** dengan akun admin/petugas.
2. **Dashboard**: cek berat real-time, status perangkat (Online/Offline), waktu dan lokasi GPS
   pembacaan terakhir, serta ringkasan hari ini.
3. **Data Transaksi**: pilih member (atau *Pelanggan Baru*) → pilih layanan → letakkan cucian →
   **Ambil dari Timbangan** (atau ketik berat manual jika perangkat offline) → total terhitung
   otomatis → **Simpan**. Status bisa diubah dari tabel (Baru → Diproses → Selesai).
4. **Antar Jemput**: tombol *Antar-Jemput* di baris transaksi langsung membuka form yang sudah
   terisi nama dan alamat. Atur jadwal dan petugas, lalu perbarui status
   (Dijemput → Diantar → Selesai).
5. **Riwayat Data** dan **Laporan**: pilih rentang tanggal. Laporan bisa **dicetak/disimpan PDF**
   atau **diunduh CSV** (bisa dibuka di Excel).

## 9. Pemecahan masalah

| Gejala | Penyebab / solusi |
|---|---|
| Banner "Konfigurasi Firebase belum diisi" | Isi `public/js/firebaseConfig.js` (bagian 4). |
| "Login Email/Password belum diaktifkan" | Aktifkan provider Email/Password (5a). |
| `auth/unauthorized-domain` | Tambahkan domain/IP ke Authorized domains. |
| Toast "permission_denied" | Rules belum dipublish, atau sesi login habis (login ulang). |
| Berat tampil tetapi status selalu **Offline** | Jam di ESP8266 (`waktu`) salah, bukan epoch **milidetik**, atau firmware hanya mengirim saat berat berubah. |
| Dashboard "Belum ada data dari perangkat" | ESP8266 belum menulis ke `timbangan/terkini`, atau rules menolak (cek tipe data field). |
| Peringatan "Using an unspecified index" di console | Rules dengan `.indexOn` belum dipublish. |
