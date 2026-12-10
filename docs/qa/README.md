# Dokumentasi QA

Panduan pengujian SikatBosku/Rijiki sesuai `QA_SikatBosku_v0_6_dengan_data_uji.pdf`.

| Berkas | Isi |
|---|---|
| [`../../backend/test/qa/README.md`](../../backend/test/qa/README.md) | Peta skenario → berkas test, cara menjalankan, data uji yang dibuat |
| [SCEN-15-16-checklist-manual.md](./SCEN-15-16-checklist-manual.md) | Checklist manual usability/UAT + compatibility/resource |
| [LAPORAN-HASIL.md](./LAPORAN-HASIL.md) | Hasil eksekusi terakhir: per TC, Pass/Fail/Skip + temuan |

## Ringkas perintah

```bash
cd backend
npm run test:qa          # offline, tanpa jaringan (deterministik)
npm run test:qa:live     # live ke Worker, memakai akun uji di test/qa/.env.qa
npm run typecheck:test   # tsc untuk src + test/qa
```

## Cara membaca hasil

Nama test di output sama dengan ID di PDF (`TC-AUTH-01`, `TC-ORD-05`, …), jadi laporan
bisa diisi dengan menyalin status dari terminal. Status yang mungkin muncul:

| Status | Arti |
|---|---|
| ✔ | TC lulus |
| ✖ | TC gagal — ada bug atau kontrak yang tidak sesuai PDF |
| ﹣ (skipped) | Tidak dijalankan: butuh jaringan (mode offline), layar/perangkat (manual), atau prasyarat lingkungan mati (mis. layanan ML tidak aktif) |

## Prasyarat live

- `backend/test/qa/.env.qa` berisi akun uji (contoh di `.env.qa.example`; berkas asli di-gitignore).
- Akun worker sebaiknya **tanpa** izin `manage_finance` / `view_analytics` /
  `manage_testimonials` saat mulai: SCEN-09 dan SCEN-13 memberi lalu mencabut izin
  sendiri untuk membuktikan efeknya.
- Suite menulis data (order, promo uji, worker uji) — lihat tabel di README suite.
