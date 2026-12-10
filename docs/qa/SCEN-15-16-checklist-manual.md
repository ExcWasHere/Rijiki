# Checklist Manual — SCEN-15 (Usability/UAT) & SCEN-16 (Compatibility/Resource)

Skenario yang **tidak bisa diotomatisasi** karena butuh manusia memakai aplikasi di
perangkat. Isi kolom *Hasil* dan *Catatan* saat uji, lalu lampirkan ke laporan QA.

- Aplikasi: build release/debug Flutter (`frontend/`)
- Akun uji: customer `jexlyn40@gmail.com`, worker `gaesteamtok123@gmail.com`,
  owner `excellchriatian12@gmail.com`
- Backend: `https://rijiki-backend.excellchriatian12.workers.dev`

## SCEN-15 — Usability & User Acceptance

| TC | Skenario | Langkah | Data uji | Hasil | Catatan |
|---|---|---|---|---|---|
| TC-UX-01 | Customer memahami alur utama | Login → Scan → Recommendation → Order → Payment | akun customer; 1 layanan | ☐ Pass ☐ Fail | |
| TC-UX-02 | Customer memahami tracking | Buka Tracking, minta user menjelaskan arti status + GPS | order status `delivery` | ☐ Pass ☐ Fail | |
| TC-UX-03 | Worker memahami workflow | Terima order → update status → foto before/after → delivery | akun worker; 1 order aktif | ☐ Pass ☐ Fail | |
| TC-UX-04 | Owner memahami management & finance | Buka Dashboard, Worker Management, Finance, CMS, Analytics | akun owner | ☐ Pass ☐ Fail | |
| TC-UAT-01 | Validasi workflow customer oleh Rijiki | register → OTP → order → QRIS → completed → rating | akun baru | ☐ Pass ☐ Fail | |
| TC-UAT-02 | Validasi workflow worker/owner oleh Rijiki | status, dokumentasi, finance, CMS, permission | akun worker + owner | ☐ Pass ☐ Fail | |

### Panduan pengamatan TC-UX-01

Catat hambatan yang muncul, bukan hanya berhasil/tidak:

- Berapa kali user salah tekan sebelum menemukan tombol Scan?
- Apakah arti "Rekomendasi layanan" dipahami sebagai saran, bukan keputusan final?
- Apakah total harga (termasuk ongkir) terlihat sebelum submit?
- Apakah user tahu harus membayar sebelum sepatu dijemput?

## SCEN-16 — Compatibility & Resource (manual)

| TC | Skenario | Langkah | Data uji | Hasil | Catatan |
|---|---|---|---|---|---|
| TC-NFT-04 | Compatibility lintas perangkat | Jalankan alur utama di beberapa perangkat Android | Android 11, 13, 15; layar kecil & besar | ☐ Pass ☐ Fail | Catat versi OS + resolusi |
| TC-NFT-05 | Resource usage | Pakai app normal 10–15 menit sambil memantau CPU/memory | login, scan, order, tracking | ☐ Pass ☐ Fail | Catat CPU % dan memory MB puncak |

### Prosedur TC-NFT-04

1. Pasang APK yang sama di tiap perangkat.
2. Jalankan: login → beranda → detail order → scan → QRIS.
3. Periksa: tidak ada overflow layout, tombol tetap bisa dijangkau, teks tidak terpotong.
4. Catat perangkat yang gagal dan langkah persisnya.

### Prosedur TC-NFT-05

1. Buka Android Studio → **Profiler** (atau `flutter run --profile` + DevTools).
2. Rekam sesi 10–15 menit: login, scan, buat order, buka tracking.
3. Catat CPU rata-rata/puncak dan memory setelah GC.
4. Kriteria wajar: UI tidak tersendat (frame > 16 ms sesekali boleh), memory tidak
   tumbuh terus setelah layar ditutup.

## Hasil otomatis yang mendukung skenario ini

Dijalankan otomatis oleh suite (`npm run test:qa:live`):

- TC-NFT-01 (waktu respons endpoint utama) — ambang 5 detik per interaksi
- TC-NFT-02 (latensi AI parsing) — ambang 15 detik
- TC-NFT-03 (penanganan kegagalan layanan, tanpa 5xx)
- TC-NFT-06 (rate limit endpoint tanpa autentikasi)

Lihat `backend/test/qa/README.md` untuk peta lengkap TC → berkas test.
