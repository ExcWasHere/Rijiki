import { paths } from './openapi.paths';
import { schemas } from './openapi.schemas';

/**
 * Dokumen OpenAPI 3.1 Rijiki.
 *
 * Disajikan apa adanya di `GET /openapi.json` dan dirender Scalar di `GET /docs`.
 * `test/docs.test.ts` memastikan dokumen ini selalu memuat setiap rute yang
 * benar-benar terdaftar di Worker.
 */
export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Rijiki Backend API',
    version: '1.0.0',
    summary: 'API aplikasi Rijiki Shoe & Care (customer, worker, owner).',
    description: [
      'Dokumen ini mencakup **seluruh** endpoint backend Rijiki yang berjalan di Cloudflare Worker.',
      '',
      '## Cara mencoba endpoint yang butuh login',
      '1. `POST /api/auth/login` dengan email & password (atau daftar lalu verifikasi email).',
      '2. Salin `access_token` dari respons.',
      '3. Tekan **Authorize** di panel Scalar dan tempel token itu (tanpa kata `Bearer`).',
      '4. Token berlaku ±1 jam; perbarui lewat `POST /api/auth/refresh`.',
      '',
      '## Konvensi',
      '- Autentikasi: `Authorization: Bearer <access_token>` (JWT Supabase).',
      '- Galat selalu `{ "error": { "code": "...", "message": "..." } }`; `message` siap ditampilkan.',
      '- Paginasi: `?page=1&limit=20` -> `{ items, page, limit, total }`.',
      '- Uang dalam rupiah bilangan bulat; tanggal kalender `YYYY-MM-DD`; waktu ISO-8601 UTC.',
      '- Perhitungan periode (hari/minggu/bulan) memakai WIB (UTC+7).',
      '- Endpoint `POST /api/orders`, `POST /api/orders/offline`, dan `POST /api/promos` menerima',
      '  header `Idempotency-Key`; replay dijawab `200` + `Idempotent-Replayed: true`.',
      '',
      '## Peran & izin',
      '- `customer`: hanya data miliknya sendiri.',
      '- `worker`: hanya endpoint dengan izin yang diberikan owner (lihat `GET /api/owner/workers/{id}/permissions`).',
      '- `owner`: otomatis punya semua izin (`owner_bypass: true`).',
      '',
      'Endpoint milik orang lain dijawab `404` (bukan `403`) agar keberadaan data tidak bocor.',
    ].join('\n'),
  },
  servers: [
    { url: '/', description: 'Worker yang sedang menyajikan dokumen ini (same-origin).' },
    { url: 'http://localhost:8787', description: '`npm run dev` (wrangler dev).' },
  ],
  tags: [
    { name: 'Umum', description: 'Info Worker.' },
    { name: 'Auth', description: 'Registrasi, login, token, dan keamanan akun.' },
    { name: 'Profil', description: 'Profil customer: alamat, riwayat sepatu, rating.' },
    { name: 'Layanan', description: 'Katalog layanan cuci & reparasi.' },
    { name: 'Scan', description: 'Analisis foto sepatu dengan model ML.' },
    { name: 'Promo', description: 'CMS promo dan aturan potongannya.' },
    { name: 'Event', description: 'Event/promo/kolaborasi untuk customer.' },
    { name: 'Event (CMS)', description: 'Pengelolaan event oleh owner/worker.' },
    { name: 'Merchandise (CMS)', description: 'Barang yang bisa ditukar poin.' },
    { name: 'Media', description: 'Unggah dan baca gambar (bucket publik & privat).' },
    { name: 'Order', description: 'Pemesanan, status, dokumentasi, dan chat order.' },
    { name: 'Chat order', description: 'Percakapan customer dengan staf per order.' },
    { name: 'Pembayaran', description: 'QRIS lewat Midtrans.' },
    { name: 'Pelacakan', description: 'Posisi kurir dan ETA pengantaran.' },
    { name: 'Poin', description: 'Saldo, mutasi, dan penukaran poin customer.' },
    { name: 'Poin (CMS)', description: 'Aturan poin, penukaran, dan penyesuaian manual.' },
    { name: 'Notifikasi', description: 'Inbox notifikasi dan token FCM.' },
    { name: 'Testimoni', description: 'Testimoni unggulan untuk home customer.' },
    { name: 'Testimoni (CMS)', description: 'Moderasi testimoni dan ekspor rekap.' },
    { name: 'Pelanggan (CMS)', description: 'Analisis pelanggan berulang.' },
    { name: 'Keuangan', description: 'Buku besar, pengeluaran AI, dan ekspor XLSX.' },
    { name: 'Analitik', description: 'Dashboard owner.' },
    { name: 'Karyawan', description: 'Manajemen worker, KPI, dan ulasan.' },
    { name: 'Karyawan (Owner)', description: 'Delegasi izin worker (owner saja).' },
    { name: 'Webhook', description: 'Callback pihak ketiga (Midtrans).' },
  ],
  paths,
  components: {
    schemas,
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description:
          'JWT Supabase dari `POST /api/auth/login` -> `access_token`. ' +
          'Di Scalar: tekan Authorize lalu tempel tokennya saja.',
      },
    },
  },
};
