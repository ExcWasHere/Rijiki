# Dokumentasi API Rijiki

Seluruh endpoint backend (83 path, 96 operasi) didokumentasikan sebagai **OpenAPI 3.1** dan
disajikan langsung oleh Worker:

| URL | Isi |
|---|---|
| `GET /docs` | Scalar API Reference (UI interaktif, publik) |
| `GET /openapi.json` | Dokumen OpenAPI mentah untuk Postman/Insomnia/generator klien |

Produksi: <https://rijiki-backend.excellchriatian12.workers.dev/docs>

## Mencoba endpoint yang butuh login

Dokumennya publik, tetapi setiap endpoint yang dilindungi tetap menolak tanpa token. Alurnya:

1. `POST /api/auth/login` dengan email & password.
   ```bash
   curl -s -X POST https://rijiki-backend.excellchriatian12.workers.dev/api/auth/login \
     -H 'Content-Type: application/json' \
     -d '{"email":"owner@rijiki.id","password":"rahasia123"}'
   ```
2. Salin `access_token` dari respons.
3. Di `/docs`, tekan **Authorize** dan tempel token itu (tanpa kata `Bearer`).
   Untuk curl, kirim `-H 'Authorization: Bearer <access_token>'`.
4. Token berlaku ±1 jam; perbarui lewat `POST /api/auth/refresh` dengan `refresh_token`.

Akun customer baru: `POST /api/auth/register` → kode 6 digit ke email →
`POST /api/auth/verify-email` (respons ini sudah berisi token).

## Menjalankan lokal

```bash
cd backend
npm install
npm run dev          # http://localhost:8787
```

- <http://localhost:8787/docs>
- <http://localhost:8787/openapi.json>

`npm run dev` memakai `.dev.vars` (tidak ikut repo). Tanpa `SUPABASE_*` yang valid, endpoint
autentikasi gagal, tetapi `/docs`, `/openapi.json`, dan `/` tetap jalan.

## Menjaga dokumen tetap sinkron

Dokumen ditulis tangan di `backend/src/docs/`:

| Berkas | Isi |
|---|---|
| `openapi.ts` | Info, server, tag, security scheme |
| `openapi.paths.ts` | Semua operasi per path (parameter, body, respons) |
| `openapi.schemas.ts` | Skema komponen (`components.schemas`) |

`backend/test/docs.test.ts` membaca sumber yang sebenarnya — `app.route(...)` di `src/app.ts` dan
setiap `<router>.<method>('<path>')` di `src/modules/**/*.routes.ts` — lalu gagal bila:

- ada rute yang belum didokumentasikan (atau sebaliknya, dokumen memuat rute yang tidak ada),
- ada `$ref` yang menunjuk skema tak dikenal,
- ada operasi tanpa `summary`/`tag`, atau tag yang tidak terdaftar.

Jadi saat menambah endpoint: daftarkan rutenya **dan** tambahkan entri di `openapi.paths.ts`.
`npm test` akan menolak PR yang lupa salah satunya.

## Konvensi yang dipakai dokumen ini

- Galat selalu `{ "error": { "code": "...", "message": "..." } }`; `message` siap ditampilkan ke
  pengguna (Bahasa Indonesia).
- Paginasi `?page=1&limit=20` → `{ items, page, limit, total }`.
- Uang: rupiah bilangan bulat. Tanggal kalender `YYYY-MM-DD`; waktu ISO-8601 UTC.
- Periode hari/minggu/bulan memakai WIB (UTC+7).
- `Idempotency-Key` (8–64 karakter `[A-Za-z0-9_-]`) diterima `POST /api/orders`,
  `POST /api/orders/offline`, `POST /api/promos`; replay dijawab `200` + `Idempotent-Replayed: true`.
- Peran: `customer` (data sendiri), `worker` (sesuai izin yang didelegasikan owner), `owner`
  (semua izin). Order milik orang lain dijawab `404` agar id tidak bisa ditebak.

## Temuan audit

Lihat [AUDIT.md](./AUDIT.md).
