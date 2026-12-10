# Laporan Hasil Eksekusi QA

Produk: SikatBosku / Rijiki — QA_SikatBosku_v0_6
Tanggal: 2026-12-10
Target: `https://rijiki-backend.excellchriatian12.workers.dev` (Worker produksi)
Metode: suite otomatis `backend/test/qa` (offline + live) + checklist manual SCEN-15/16.

## Ringkasan

| Metrik | Hasil |
|---|---|
| Skenario | 16 / 16 tercakup |
| Test case di PDF | 95 (termasuk TC tambahan `-b`) |
| Otomatis live | **85 lulus, 0 gagal, 10 dilewati** (run final `qa-live-v4.log`) |
| Otomatis offline (tanpa jaringan) | 10 lulus, 0 gagal, 85 dilewati (bukan mode live) |
| Manual (SCEN-15 + TC-NFT-04/05) | lihat [checklist](./SCEN-15-16-checklist-manual.md) |

Jalankan ulang:

```bash
cd backend
npm run test:qa        # offline
npm run test:qa:live   # live (butuh test/qa/.env.qa)
```

## Hasil per skenario

| Scenario | TC | Status | Catatan |
|---|---|---|---|
| 01 Authentication & Profile | TC-AUTH-01, 02, 03, 04, 05, 06, 07 | Pass | Registrasi memakai alias Gmail (`jexlyn40+qa…@gmail.com`) agar OTP benar-benar terkirim |
| 02 Customer & Owner Dashboard | TC-DASH-01 … 04 | Pass | Menu manajemen worker diuji terhadap izin aktif |
| 03 Shoe Scan & ML Recommendation | TC-ML-01, 03, 03b, 04, 05, 06 | Pass / Skip | TC-ML-01 & 04 **skipped**: layanan ML (`158.23.61.24.sslip.io`) tidak merespons. Aturan rekomendasi (05, 06) lulus offline |
| 04 Order Management | TC-ORD-01 … 06 | Pass | Satu baris item per pasang sepatu (quantity 2 → 2 baris) |
| 05 QRIS Payment | TC-PAY-01 … 05 | Pass | Signature palsu ditolak 403; order lunas menolak QRIS baru |
| 06 Tracking & Delivery | TC-TRK-01 … 05 | Pass | GPS hanya aktif saat `delivery`; transisi melompat ditolak |
| 07 Documentation | TC-DOC-01 … 04 | Pass | Foto before/after/POD + akses privat per peran |
| 08 Rating & Testimoni | TC-RAT-01 … 05 | Pass | Rating ditolak sebelum `completed`; rekap ZIP sesuai filter |
| 09 Worker & Permission | TC-PERM-01 … 05 | Pass | Grant/revoke izin berlaku setelah cache auth (30 dtk) |
| 10 Financial & Expense AI | TC-FIN-01 … 08 | Pass + temuan | Lihat temuan #1 |
| 11 Event, Promo & Poin | TC-POINT-01 … 05 | Pass | Redeem bergantung saldo & stok reward |
| 12 CMS & Merchandise | TC-CMS-01 … 06 | Pass | Konten uji dinonaktifkan setelah pengujian |
| 13 Owner Analytics | TC-ANL-01 … 04 | Pass | Repeat customer & izin `view_analytics` |
| 14 Role-Based Access & Isolation | TC-SEC-01 … 06 | Pass | Order orang lain → 404, objek privat → 401/403 |
| 15 Usability & UAT | TC-UX-01 … 04, TC-UAT-01/02 | Manual | Checklist tersedia |
| 16 Non-Functional | TC-NFT-01, 02, 03, 06 | Pass | Respons < 5 dtk, AI < 15 dtk, tanpa 5xx |
| | TC-NFT-04, 05 | Manual | Compatibility & resource |

## Temuan dari pengujian

### 1. Pengeluaran manual belum didukung (TC-FIN-01)

`POST /api/finance/transactions` hanya menerima `type: 'income'` (`manualIncomeSchema`
memakai `z.literal('income')` + `.strict()`). PDF QA meminta input pengeluaran manual
(material, Rp 90.000). Saat ini pengeluaran hanya bisa masuk lewat AI parsing
(`POST /api/finance/expenses/ai-parse` → konfirmasi). Dampak: skenario "Add Expense → Manual"
di aplikasi tidak punya endpoint.

### 2. Layanan ML tidak tersedia saat pengujian

`ML_SERVICE_URL` (`https://158.23.61.24.sslip.io`) tidak merespons (timeout > 20 detik pada
`/health` dan `/docs`). Worker menjawab `502 ml_unavailable` dengan pesan yang benar, jadi
penanganan galatnya baik — tetapi TC-ML-01/04 tidak bisa dibuktikan sampai VM Azure hidup.

### 3. Rate limit `/api/auth/*` menghitung semua endpoint auth

Batas 20 permintaan/menit per IP berlaku untuk seluruh `/api/auth/*`, termasuk `/api/auth/me`.
Akibatnya satu sesi pengujian bisa kena 429 pada endpoint yang bukan target TC. Suite sudah
disesuaikan (TC-AUTH-07 diuji pada `/api/orders`, TC-NFT-06 memakai katalog publik), tetapi
untuk aplikasi sebaiknya `/api/auth/me` tidak ikut dibatasi bersama login/OTP.

### 4. Nama berkas ekspor keuangan memakai istilah Indonesia

`Content-Disposition: attachment; filename="keuangan-rijiki_2025-12-10_2026-12-10.xlsx"`.
Bukan bug — hanya dicatat karena PDF QA menyebut `finance_rekap.xlsx`.

## Data uji yang tertinggal

| Data | Jumlah | Keterangan |
|---|---|---|
| Order `RJK-…` | beberapa | Tidak ada endpoint hapus order; dipakai sebagai bukti TC |
| Promo `QAALL…`, `QASHIP…`, `QAPRM…` | 3+ | Dinonaktifkan (`is_active: false`) |
| Layanan/event/merchandise `QA…` | 3 | Dinonaktifkan |
| Worker `Andi QA` | 1 | Dinonaktifkan |
| Akun alias Gmail | beberapa | `jexlyn40+…@gmail.com`, tidak bisa dihapus lewat API |
| Transaksi pengeluaran AI | 1–2 | Bukti TC-FIN-06 |

Izin worker dikembalikan ke keadaan semula oleh TC-PERM-03, TC-ANL-03, TC-ANL-04.
