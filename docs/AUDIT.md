# Audit Backend & Frontend Rijiki

Tanggal: 2026-12-10
Cakupan: seluruh `backend/` (Cloudflare Worker, Hono, Supabase) dan `frontend/` (Flutter).
Sifat: **laporan temuan** — kode non-dokumentasi tidak diubah di PR ini.

## Ringkasan

Backend sudah melewati satu putaran pengerasan (`refactor: harden authorization, payment integrity,
and release config`). Yang diperiksa ulang: otorisasi per peran, integritas pembayaran & poin,
idempotensi, validasi input, batas ukuran body, penyimpanan rahasia, dan konfigurasi rilis Android.

Hasil: **tidak ada temuan kritis**. Ada 3 temuan sedang dan 8 temuan rendah, semuanya pengerasan
tambahan — bukan kebocoran data atau bypass otorisasi yang bisa dipakai sekarang.

| # | Severity | Area | Temuan |
|---|----------|------|--------|
| 1 | Sedang | Android | Auto Backup aktif: token sesi ikut ter-backup, dan restore ke perangkat lain membuat `flutter_secure_storage` gagal didekripsi |
| 2 | Sedang | Backend / DoS | `POST /api/finance/expenses/ai-parse` membaca `multipart/form-data` tanpa batas `Content-Length` |
| 3 | Sedang | Backend / kuota | Tidak ada pembatas laju pada endpoint tulis terautentikasi (order, pembayaran, scan ML, chat) |
| 4 | Rendah | Backend / 404 | `GET /api/scans/:id` dan `POST /api/notifications/:id/read` menjawab 500 untuk id non-UUID |
| 5 | Rendah | Backend / privasi | `POST /api/auth/register` menjawab 409 `email_already_registered` → enumerasi email |
| 6 | Rendah | Backend / memori | `GET /api/finance/export` memuat seluruh rentang tanggal ke memori tanpa plafon baris |
| 7 | Rendah | Frontend | `refreshOrders` menelan semua galat → pull-to-refresh yang gagal tanpa umpan balik |
| 8 | Rendah | Frontend | `use_build_context_synchronously` di `worker_order_detail_page.dart:692` |
| 9 | Rendah | Frontend | `ApiClient._decode` mengubah body 2xx non-JSON menjadi `{}` |
| 10 | Rendah | Backend / web | Tidak ada middleware CORS; build Flutter web tidak bisa memanggil API |
| 11 | Info | Dev/CI | `compatibility_date = 2026-09-01` di luar dukungan `wrangler` 3.114 yang dipakai dev |

---

## 1. Auto Backup Android membawa token sesi (Sedang)

`frontend/android/app/src/main/AndroidManifest.xml:9-13` — elemen `<application>` tidak menetapkan
`android:allowBackup`, jadi default-nya `true`. `flutter_secure_storage` 10.x di Android menyimpan
token di `SharedPreferences` (terenkripsi dengan kunci Keystore, lihat
`flutter_secure_storage/android/.../FlutterSecureStorage.java`), dan Auto Backup menyertakan
direktori `shared_prefs/` ke Google Drive.

Dua dampak:

1. Token access/refresh meninggalkan perangkat lewat jalur backup.
2. Setelah restore ke perangkat atau install baru, kunci Keystore tidak ikut kembali sehingga
   dekripsi gagal. Gejalanya: aplikasi tampak punya sesi (refresh token terbaca) tetapi setiap
   request berakhir 401 sampai storage dibersihkan.

Saran: `android:allowBackup="false"` (paling sederhana), atau `android:dataExtractionRules` +
`android:fullBackupContent` yang mengecualikan `shared_prefs/FlutterSecureStorage*.xml`.

## 2. `ai-parse` tanpa batas ukuran body (Sedang)

`backend/src/modules/finance/finance.controller.ts:43-45` memanggil `c.req.formData()` langsung.
Semua handler multipart lain memasang penjaga `Content-Length` lebih dulu
(`media.routes.ts:19`, `orders.controller.ts:103`, `scans.controller.ts:16`,
`ratings.controller.ts:27`), sedangkan `ai-parse` baru membatasi ukuran setelah body di-buffer
(`readImageFile` di `finance.service.ts`; `input_text` dibatasi zod setelah parse).

Efek: request besar memaksa Worker mem-buffer seluruh payload sebelum ditolak. Butuh izin
`manage_finance`, jadi dampaknya terbatas pada staf — tetap layak disamakan dengan handler lain
(`RECEIPT_MAX_BYTES + 64 KB`).

## 3. Tidak ada pembatas laju pada endpoint tulis terautentikasi (Sedang)

`backend/src/app.ts:51-59` hanya memasang `rateLimit` pada `/api/auth/*` dan `/api/webhooks/*`.
Endpoint berikut tidak punya batas per pengguna:

| Endpoint | Dampak bila disalahgunakan |
|---|---|
| `POST /api/scans` | setiap panggilan memakai layanan ML berbayar (Azure VM) |
| `POST /api/orders` | banjir order + notifikasi FCM ke semua owner |
| `POST /api/orders/:id/payment` | setiap percobaan membuat charge QRIS baru di Midtrans |
| `POST /api/orders/:id/messages` | spam chat + push ke lawan bicara |
| `POST /api/orders/:id/tracking` | tulis baris pelacakan tanpa batas |

Saran: binding Rate Limiting kedua berkunci `user.id` (mis. 60/menit untuk endpoint tulis umum,
5/menit untuk `scans` dan `payment`). `POST /api/orders` dan `/payment` sudah dilindungi
idempotensi serta pemakaian ulang QR aktif, jadi ini soal kuota, bukan duplikasi.

## 4. Id non-UUID menjawab 500, bukan 404 (Rendah)

Sebagian besar service memvalidasi `:id` dengan `UUID_RE` sebelum menyentuh database, tetapi dua
jalur tidak:

- `backend/src/modules/scans/scans.service.ts:136` → `findScanOwner` memakai `id` apa adanya
  (`scans.repo.ts:141-153`).
- `backend/src/modules/notifications/notifications.repo.ts:98-112` → `markReadRow` memakai `id`
  apa adanya.

PostgREST menolak cast `uuid` yang tidak valid dengan HTTP 400 (diverifikasi langsung ke instance
Supabase proyek ini: `GET /rest/v1/scan_results?select=id&id=abc` → `400`), lalu repo memetakannya
menjadi `AppError(500, 'scan_failed' | 'notifications_failed')`. Akibatnya klien menerima 500 untuk
kesalahan input, dan log produksi terisi galat palsu. Tambahkan pemeriksaan UUID (atau `.maybeSingle()`
dengan guard) di kedua jalur agar konsisten 404.

## 5. Enumerasi email lewat registrasi (Rendah)

`backend/src/modules/auth/auth.service.ts` (`register` + `mapAuthError`) menjawab
`409 email_already_registered` untuk email yang sudah ada. Dengan batas 20 permintaan/menit per IP,
penyerang masih bisa memetakan email pelanggan secara perlahan. Bila pesan spesifik ini tidak
dibutuhkan untuk UX, balasan seragam ("cek email kamu") lebih aman. Bila dipertahankan, catat di PRD
sebagai keputusan sadar.

## 6. Ekspor keuangan tanpa plafon baris (Rendah)

`backend/src/modules/finance/finance.service.ts:398-420` mengambil seluruh transaksi pada rentang
`start_date`–`end_date` lalu menyusun XLSX di memori (ZIP metode STORE, jadi ukuran ≈ isi). Rentang
dua tahun dengan ribuan baris masih aman, tetapi tidak ada batas. Ekspor testimoni sudah dibatasi
`MAX_RECAP_PHOTOS = 200` (`ratings.export.ts:17`); ekspor keuangan sebaiknya diberi batas serupa
atau dipindah ke job.

Catatan: penulisan sel teks memakai `t="inlineStr"` (`shared/utils/xlsx.ts:153-159`), jadi tidak ada
risiko formula injection dari nama item/vendor.

## 7. `refreshOrders` menelan galat (Rendah)

`frontend/lib/features/order/presentation/controllers/order_list_controller.dart:34-40`:

```dart
Future<void> refreshOrders(WidgetRef ref) async {
  try {
    await ref.refresh(ordersProvider.future);
  } catch (_) {
  }
}
```

Pull-to-refresh saat jaringan mati selesai tanpa pesan apa pun; pengguna mengira datanya sudah
terbaru. Saran: biarkan galat naik ke `AsyncValue.error` (provider sudah memakai `retry: _noRetry`)
atau tampilkan snackbar.

## 8. `BuildContext` dipakai setelah `await` (Rendah)

`frontend/lib/features/order/presentation/pages/worker/worker_order_detail_page.dart:692` —
`showDialog(context: context)` dijalankan setelah `await _ensureLocationReady()`. Bila widget sudah
di-unmount (mis. order di-refresh dari push notification), ini melempar
`use_build_context_synchronously`. Tambahkan `if (!mounted) return;`.

## 9. `_decode` mengubah body 2xx non-JSON menjadi `{}` (Rendah)

`frontend/lib/core/network/api_client.dart:283-290` mengembalikan `{}` untuk body yang bukan objek
JSON. Kontrak backend yang berubah (atau halaman error HTML dari proxy) akan terlihat seperti "data
kosong" alih-alih galat. Saran: lempar `AppException(code: 'invalid_response')`.

## 10. Tidak ada CORS (Rendah)

Tidak ada middleware CORS di `backend/src/app.ts`. Aplikasi Android/iOS tidak terpengaruh, tetapi
`frontend/web/` ada dan build web akan diblokir preflight. Bila web memang tidak dirilis, cukup
dicatat; bila nanti dirilis, tambahkan `hono/cors` dengan origin eksplisit.

## 11. `compatibility_date` di luar dukungan wrangler lokal (Info)

`backend/wrangler.toml:3` memakai `2026-09-01`, sedangkan `wrangler` 3.114 di `devDependencies`
hanya mendukung sampai `2025-07-18` (peringatan saat `npm run dev`: *"Falling back to 2025-07-18"*).
Deploy produksi memakai runtime terbaru sehingga aman, tetapi `wrangler dev` tidak identik dengan
produksi. Naikkan `wrangler` ke v4 atau turunkan tanggal kompatibilitas.

---

## Yang sudah baik (diverifikasi dari kode, bukan asumsi)

- **Otorisasi order** terpusat di `orders.access.ts` + `orders.transitions.ts`; order milik orang
  lain dijawab 404, bukan 403. Aksi staf dihitung server (`staff.can_*`) sehingga UI tidak menebak.
- **Integritas pembayaran**: status tidak bisa mundur dari `paid`; klaim `settlement` dari webhook
  dikonfirmasi ulang ke API Midtrans karena `transaction_status` tidak ikut ditandatangani; pembayaran
  untuk order `cancelled` dicatat untuk refund manual, bukan diterapkan.
- **Idempotensi**: `POST /api/orders`, `POST /api/orders/offline`, `POST /api/promos` memakai
  `Idempotency-Key` + sidik jari isi, termasuk penanganan balapan (yang kalah dianggap replay).
- **Poin**: penukaran, penyesuaian, dan pemberian poin otomatis berjalan di fungsi SQL atomik dan
  idempoten; kegagalan poin tidak menggagalkan aksi utama.
- **Harga & promo**: subtotal selalu dihitung dari harga di database (bukan dari klien), promo
  dievaluasi per bagian harga sehingga urutan kode tidak mengubah hasil, dan potongan nol ditolak
  agar kuota tidak terbuang.
- **Media privat**: `canReadPrivate` default menolak, aturan per folder eksplisit, dan `await` pada
  pemanggilan async-nya benar (`media.service.ts:94-98`).
- **Rahasia tidak masuk repo**: `.dev.vars` dan `android/key.properties` di-ignore dan tidak ada di
  riwayat git; build release menolak jalan tanpa keystore (`android/app/build.gradle.kts:63-72`).
- **Chat order**: worker yang belum memegang order tidak boleh membaca percakapan (kanal phishing
  ditutup di `messages.service.ts:26-38`).
- **Rate limit** untuk endpoint tanpa autentikasi (login/OTP/webhook) dengan fallback per-isolate.

## Baseline pemeriksaan

Dijalankan pada branch `feat/scan-ml-and-chat-fixes` (commit `a6df93f`), tanpa device/emulator:

| Perintah | Hasil |
|---|---|
| `cd backend && npm run typecheck` | bersih (0 error) |
| `cd backend && npm test` | 48 tes: 46 lulus, 0 gagal, 2 dilewati (butuh `ML_TEST_URL`) |
| `cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings` | 24 temuan: 0 error, 3 warning, 21 info |
| `cd frontend && flutter test` | 73 tes lulus, 0 gagal |

Temuan analyzer yang perlu dibereskan sebelum gate CI bisa diketatkan: `unused_result` (#7),
`use_build_context_synchronously` (#8), 4× `unnecessary_non_null_assertion` di halaman QRIS, dan
5× `empty_catches` (termasuk `_decode` di #9).

## Di luar cakupan

- Uji beban/kapasitas Worker dan batas kuota Supabase.
- Pentest dinamis terhadap Midtrans sandbox (hanya kontrak statis + unit test yang diperiksa).
- Kebijakan RLS Supabase (skema database tidak ada di repo; folder `sql/` kosong).
