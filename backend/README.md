# Rijiki Backend

Cloudflare Worker (Hono + zod) di atas Supabase, R2, Midtrans, dan layanan ML sepatu.

```
npm install
npm run dev      # http://localhost:8787
npm test         # node --test (dibundel esbuild)
npm run typecheck
```

Konfigurasi lokal ada di `.dev.vars` (tidak ikut repo). Variabel yang wajib: `SUPABASE_URL`,
`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PUBLIC_ASSET_BASE_URL`. Sisanya opsional dan
fitur terkait akan menolak dengan jelas bila kosong (`MIDTRANS_SERVER_KEY`, `FIREBASE_*`,
`AI_API_KEY`, `ML_SERVICE_URL`).

## Dokumentasi API

Seluruh endpoint tersedia sebagai OpenAPI 3.1 dan dirender Scalar:

- `GET /docs` — Scalar API Reference (publik)
- `GET /openapi.json` — dokumen OpenAPI mentah

Sumber dokumen di `src/docs/` (`openapi.ts`, `openapi.paths.ts`, `openapi.schemas.ts`).
`test/docs.test.ts` membandingkannya dengan rute yang benar-benar terdaftar, jadi endpoint baru
tanpa entri di `openapi.paths.ts` membuat `npm test` gagal. Panduan lokal berada di `docs/` (tidak ikut repo).

Endpoint yang butuh login: ambil `access_token` dari `POST /api/auth/login`, lalu kirim
`Authorization: Bearer <access_token>` (di Scalar: tombol **Authorize**).

## Struktur

```
src/
  app.ts                 # mount semua router + penanganan galat
  docs/                  # dokumen OpenAPI + Scalar
  middleware/            # auth (cache 30 dtk), izin, rate limit
  modules/<fitur>/       # routes, schema (zod), controller, service, repo, types
  shared/                # galat, storage R2, util (xlsx, zip, idempotency)
```

Pola per modul: `routes` mendaftarkan path + middleware → `controller` memvalidasi input dengan zod
(`parseInput`) → `service` memegang aturan bisnis dan otorisasi → `repo` satu-satunya yang menyentuh
Supabase/R2. Galat bisnis dilempar sebagai `AppError(status, code, message)` dan diubah `app.onError`
menjadi `{ error: { code, message } }`.
