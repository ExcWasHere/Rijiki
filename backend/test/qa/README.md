# QA Suite — SikatBosku / Rijiki

Implementasi otomatis dari test scenario **QA_SikatBosku_v0_6_dengan_data_uji.pdf**
(16 skenario, 95 test case). Setiap test diberi nama `TC-XXX-NN` persis seperti di PDF,
sehingga output terminal bisa dicocokkan langsung dengan tabel laporan QA.

```
test/qa/
  run-qa.mjs                     runner (esbuild + node --test)
  .env.qa.example                contoh kredensial akun uji (salin ke .env.qa)
  lib/                           config, klien HTTP, fixture, helper, batas validasi
  scenario-01-authentication-profile/   … scenario-16-non-functional/
```

Satu folder per skenario; satu berkas test per skenario berisi semua TC-nya.

## Menjalankan

```bash
cd backend
npm run test:qa          # offline — deterministik, tanpa jaringan
npm run test:qa:live     # live — menembak Worker memakai akun uji
npm run typecheck:test   # tsc untuk src + test/qa
```

Offline butuh nol konfigurasi. Live butuh `test/qa/.env.qa`:

```bash
cp test/qa/.env.qa.example test/qa/.env.qa   # lalu isi password
```

`.env.qa` di-gitignore (password tidak masuk repo). Tanpa berkas itu, nilai default
di `lib/config.ts` (akun uji yang sama) dipakai.

## Peta skenario → berkas → cara uji

| Scenario | Berkas | Offline (otomatis) | Live (Worker) | Manual |
|---|---|---|---|---|
| 01 Authentication & Profile | `scenario-01-authentication-profile/auth.test.ts` | TC-AUTH-02 | TC-AUTH-01, 03, 04, 05, 06, 07 | — |
| 02 Customer & Owner Dashboard | `scenario-02-dashboard/dashboard.test.ts` | — | TC-DASH-01 … 04 | — |
| 03 Shoe Scan & ML Recommendation | `scenario-03-scan-ml/scan.test.ts` | TC-ML-05, 06 | TC-ML-01, 03, 04 | — |
| 04 Order Management | `scenario-04-order-management/order.test.ts` | TC-ORD-05 | TC-ORD-01, 02, 03, 04, 06 | — |
| 05 QRIS Payment | `scenario-05-qris-payment/payment.test.ts` | TC-PAY-03, 04 | TC-PAY-01, 02, 04b, 03b, 05 | — |
| 06 Tracking & Delivery | `scenario-06-tracking-delivery/tracking.test.ts` | TC-TRK-01, 05 | TC-TRK-01b, 02, 03, 04, 05b | — |
| 07 Documentation | `scenario-07-documentation/documentation.test.ts` | — | TC-DOC-01, 02, 03, 04, 04b | — |
| 08 Rating & Testimoni | `scenario-08-rating-testimonial/rating.test.ts` | — | TC-RAT-01 … 05 | — |
| 09 Worker & Delegated Permission | `scenario-09-worker-permission/permission.test.ts` | — | TC-PERM-01 … 05 | — |
| 10 Financial & Expense AI | `scenario-10-finance-ai/finance.test.ts` | — | TC-FIN-01 … 08 | — |
| 11 Event, Promo & Poin | `scenario-11-event-promo-points/points.test.ts` | — | TC-POINT-01 … 05 | — |
| 12 CMS & Merchandise | `scenario-12-cms-merchandise/cms.test.ts` | — | TC-CMS-01 … 06 | — |
| 13 Owner Analytics | `scenario-13-owner-analytics/analytics.test.ts` | — | TC-ANL-01 … 04 | — |
| 14 Role-Based Access & Isolation | `scenario-14-security-isolation/security.test.ts` | TC-SEC-01, 06 | TC-SEC-01b, 02 … 06b | — |
| 15 Usability & UAT | `scenario-15-usability-uat/usability.test.ts` | — | — | semua (TC-UX-01…04, TC-UAT-01…02) |
| 16 Non-Functional | `scenario-16-non-functional/nonfunctional.test.ts` | — | TC-NFT-01, 02, 03, 06 | TC-NFT-04, 05 |

Skenario 15 (usability/UAT) dan dua TC compatibility/resource memang hanya bisa dinilai
manusia di perangkat. Berkas test-nya tetap ada dan muncul sebagai *skipped* dengan alasan,
supaya cakupan 16 skenario terlihat utuh; hasilnya dicatat di
[`docs/qa/SCEN-15-16-checklist-manual.md`](../../../docs/qa/SCEN-15-16-checklist-manual.md).

## Kenapa ada test offline dan live

- **Offline** menguji aturan yang murni di kode (rumus total, alur status, signature
  webhook, aturan rekomendasi ML, isolasi data). Deterministik, tidak butuh akun, dan
  bisa dijalankan saat presentasi tanpa internet.
- **Live** membuktikan perilaku sistem nyata: otorisasi per peran, status HTTP, bentuk
  respons, dan efek samping di database. Butuh akun uji dan menulis data (lihat di bawah).

Beberapa TC punya dua versi (`TC-TRK-01` offline + `TC-TRK-01b` live) karena aturannya
diuji sebagai fungsi **dan** sebagai perilaku endpoint.

## Data uji yang dibuat suite live

| Data | Dibuat oleh | Dibersihkan? |
|---|---|---|
| Order baru (`RJK-…`) | SCEN-04, 05, 06, 07, 08 | tidak (tidak ada endpoint hapus order) |
| Promo `QAALL…` / `QASHIP…` 100% | `lib/live-flow.ts` | dinonaktifkan (`is_active: false`) |
| Promo/layanan/event/merchandise `QA…` | SCEN-12 | dinonaktifkan |
| Worker `Andi QA` | TC-PERM-01 | dinonaktifkan (`is_active: false`) |
| Izin worker | TC-PERM-02/03, TC-ANL-02/03 | dikembalikan ke keadaan semula |
| Draft + transaksi pengeluaran AI | SCEN-10 | tidak (bukti TC-FIN-06) |
| Akun alias Gmail (`jexlyn40+qa…@gmail.com`) | SCEN-01, SCEN-09 | tidak bisa dihapus lewat API |

Order Rp 0 dibuat dengan dua promo 100% (potongan layanan + ongkir) karena pembayaran QRIS
sungguhan tidak bisa dilakukan otomatis; backend menandai order Rp 0 sebagai lunas saat
dibuat, sehingga alur status/dokumentasi/rating bisa diuji penuh.

## Helper penting

| Berkas | Isi |
|---|---|
| `lib/config.ts` | baca `.env.qa`, akun per peran, `QA_MODE` |
| `lib/http.ts` | `get/post/patch/put/postForm`, cache token, hitung durasi |
| `lib/assert.ts` | `tc()` (nama test = ID TC), `expectStatus`, `expectError`, `itemsOf` |
| `lib/parse.ts` | skema zod respons backend (validasi bentuk, bukan cast) |
| `lib/fixtures.ts` | JPEG/PNG/PDF/TXT sintetis (tanpa berkas biner di repo) |
| `lib/live-flow.ts` | order lunas, unggah dokumentasi, naikkan status, `waitUntil` |
| `lib/state.ts` | token & id antar-berkas test (`.state.json`, di-gitignore) |

## Menambah test case baru

1. Tambahkan `tc('TC-XXX-NN', 'judul dari PDF', fn)` di berkas skenario terkait.
2. Bila perlu endpoint baru, tambahkan pembungkus di `lib/http.ts` dan skemanya di
   `lib/parse.ts` — jangan cast body mentah.
3. Jalankan `npm run test:qa` (offline) lalu `npm run test:qa:live`.
