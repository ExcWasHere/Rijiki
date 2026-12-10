/**
 * Seluruh operasi API Rijiki dalam bentuk OpenAPI 3.1.
 *
 * Konvensi yang berlaku di semua endpoint:
 * - Body JSON divalidasi `zod`; field tak dikenal dibuang (kecuali disebut
 *   `.strict()`), sehingga klien boleh mengirim objek yang lebih kaya.
 * - Galat selalu berbentuk `{ error: { code, message } }`.
 * - Autentikasi memakai JWT Supabase: `Authorization: Bearer <access_token>`.
 *   Token didapat dari `POST /api/auth/login` (atau `/register` -> `/verify-email`).
 * - Owner otomatis punya semua izin (`owner_bypass`). Worker hanya boleh pada
 *   endpoint yang izinnya ia miliki; customer ditolak 403 pada endpoint staf.
 */

import type { Schema } from './openapi.schemas';

type Operation = Record<string, unknown>;
type PathItem = Record<string, Operation>;

const BEARER: Operation[] = [{ bearerAuth: [] }];

const json = (schema: Schema) => ({ 'application/json': { schema } });

const ok = (schema: Schema, description = 'Berhasil') => ({
  description,
  content: json(schema),
});

const created = (schema: Schema, description = 'Dibuat') => ({
  description,
  content: json(schema),
});

const errorResponse = (description: string) => ({
  description,
  content: json({ $ref: '#/components/schemas/Error' }),
});

const publicErrors: Record<string, unknown> = {
  400: errorResponse('Input tidak valid (`validation_error` / `invalid_json`).'),
  404: errorResponse('Data tidak ditemukan (`not_found`).'),
  500: errorResponse('Kesalahan server (`internal_error`).'),
};

const errors: Record<string, unknown> = {
  ...publicErrors,
  401: errorResponse('Token tidak ada atau tidak valid (`unauthorized`).'),
  403: errorResponse('Tidak punya izin untuk aksi ini (`forbidden`).'),
  409: errorResponse('Konflik state (`conflict`, `already_rated`, `*_taken`, dst).'),
};

const authErrors: Record<string, unknown> = {
  400: errorResponse('Input tidak valid (`validation_error`).'),
  401: errorResponse('Kredensial salah (`invalid_credentials`) atau sesi tidak valid.'),
  403: errorResponse('Email belum diverifikasi (`email_not_verified`) / akun dinonaktifkan.'),
  409: errorResponse('Email sudah terdaftar (`email_already_registered`).'),
  429: errorResponse('Terlalu banyak percobaan (`rate_limited`).'),
  500: errorResponse('Kesalahan server (`internal_error`).'),
};

const pathId = (name = 'id', description = 'UUID sumber daya.') => ({
  name,
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
  description,
});

const query = (name: string, schema: Schema, description?: string, required = false) => ({
  name,
  in: 'query',
  required,
  schema,
  ...(description ? { description } : {}),
});

const pageQuery = [
  query('page', { type: 'integer', minimum: 1, default: 1 }),
  query('limit', { type: 'integer', minimum: 1, maximum: 50, default: 20 }),
];

const bearerNote =
  'Butuh `Authorization: Bearer <access_token>` dari `POST /api/auth/login`.';

const ORDER_STATUS_SCHEMA: Schema = {
  type: 'string',
  enum: ['order', 'pickup', 'waiting', 'cleaning', 'delivery', 'completed', 'cancelled'],
};

export const paths: Record<string, PathItem> = {
  '/': {
    get: {
      tags: ['Umum'],
      summary: 'Cek Worker hidup',
      description: 'Tanpa autentikasi. Dipakai monitoring/uptime check.',
      responses: {
        200: ok({
          type: 'object',
          required: ['name', 'status'],
          properties: {
            name: { type: 'string', example: 'rijiki-backend' },
            status: { type: 'string', example: 'ok' },
          },
        }),
      },
    },
  },
  // ===========================================================================
  // Auth
  // ===========================================================================
  '/api/auth/register': {
    post: {
      tags: ['Auth'],
      summary: 'Daftar akun customer',
      description:
        'Membuat akun Supabase lalu mengirim kode verifikasi 6 digit ke email. ' +
        'Sesi belum aktif sampai `POST /api/auth/verify-email` berhasil. ' +
        'Dibatasi 20 permintaan/menit per IP.',
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 8, maxLength: 72 },
          },
        }),
      },
      responses: {
        201: created({
          type: 'object',
          required: ['email', 'message'],
          properties: {
            email: { type: 'string', format: 'email' },
            message: { type: 'string' },
          },
        }),
        ...authErrors,
      },
    },
  },

  '/api/auth/verify-email': {
    post: {
      tags: ['Auth'],
      summary: 'Verifikasi email dengan kode 6 digit',
      description: 'Menukar kode OTP dengan sesi. Respons berisi token siap pakai.',
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['email', 'code'],
          properties: {
            email: { type: 'string', format: 'email' },
            code: { type: 'string', pattern: '^\\d{6}$' },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/AuthSession' }),
        ...authErrors,
      },
    },
  },

  '/api/auth/resend-verification': {
    post: {
      tags: ['Auth'],
      summary: 'Kirim ulang kode verifikasi',
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['email'],
          properties: { email: { type: 'string', format: 'email' } },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/MessageOnly' }),
        ...authErrors,
      },
    },
  },

  '/api/auth/login': {
    post: {
      tags: ['Auth'],
      summary: 'Masuk dengan email & password',
      description:
        'Endpoint pertama yang dipanggil untuk mencoba API lain: ambil `access_token` ' +
        'dari respons ini, lalu tekan tombol **Authorize** di Scalar (atau kirim header ' +
        '`Authorization: Bearer <access_token>`).',
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email', example: 'owner@rijiki.id' },
            password: { type: 'string', example: 'rahasia123' },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/AuthSession' }),
        ...authErrors,
      },
    },
  },

  '/api/auth/google': {
    post: {
      tags: ['Auth'],
      summary: 'Masuk dengan Google ID token',
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['id_token'],
          properties: { id_token: { type: 'string', minLength: 20 } },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/AuthSession' }),
        ...authErrors,
      },
    },
  },

  '/api/auth/refresh': {
    post: {
      tags: ['Auth'],
      summary: 'Perbarui access token',
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['refresh_token'],
          properties: { refresh_token: { type: 'string' } },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/AuthSession' }),
        ...authErrors,
      },
    },
  },

  '/api/auth/me': {
    get: {
      tags: ['Auth'],
      summary: 'Konteks pengguna yang sedang login',
      description: bearerNote,
      security: BEARER,
      responses: {
        200: ok({ $ref: '#/components/schemas/AuthContext' }),
        ...errors,
      },
    },
  },

  '/api/auth/logout': {
    post: {
      tags: ['Auth'],
      summary: 'Keluar (cabut token)',
      description: `${bearerNote} Cache konteks auth 30 detik milik token ini ikut dibuang.`,
      security: BEARER,
      responses: {
        200: ok({ $ref: '#/components/schemas/MessageOnly' }),
        ...errors,
      },
    },
  },

  '/api/auth/change-password': {
    post: {
      tags: ['Auth'],
      summary: 'Ganti kata sandi',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['current_password', 'new_password'],
          properties: {
            current_password: { type: 'string' },
            new_password: { type: 'string', minLength: 8, maxLength: 72 },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/MessageOnly' }),
        ...errors,
      },
    },
  },

  '/api/auth/change-email': {
    post: {
      tags: ['Auth'],
      summary: 'Ajukan ganti email',
      description: 'Mengirim kode verifikasi ke email baru. Belum mengubah apa pun.',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['new_email', 'password'],
          properties: {
            new_email: { type: 'string', format: 'email' },
            password: { type: 'string' },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/MessageOnly' }),
        ...errors,
      },
    },
  },

  '/api/auth/confirm-email-change': {
    post: {
      tags: ['Auth'],
      summary: 'Konfirmasi ganti email',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['new_email', 'code'],
          properties: {
            new_email: { type: 'string', format: 'email' },
            code: { type: 'string', pattern: '^\\d{6}$' },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/AuthContext' }),
        ...errors,
      },
    },
  },

  // ===========================================================================
  // Profil
  // ===========================================================================
  '/api/profile': {
    patch: {
      tags: ['Profil'],
      summary: 'Simpan profil',
      description:
        'Nama & nomor HP untuk semua role. Customer juga mengirim alamat + titik ' +
        '(`default_address`, `default_lat`, `default_lng` sekaligus). Titik harus berada ' +
        'di dalam area layanan. Respons memuat konteks auth terbaru.',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['full_name', 'phone_number'],
          properties: {
            full_name: { type: 'string', minLength: 1, maxLength: 100 },
            phone_number: {
              type: 'string',
              description: '`08xx`, `628xx`, atau `+628xx`; dinormalisasi ke `628xx`.',
            },
            default_address: { type: 'string', minLength: 5, maxLength: 300 },
            default_lat: { type: 'number' },
            default_lng: { type: 'number' },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/AuthContext' }),
        ...errors,
      },
    },
  },

  '/api/profile/shoes': {
    get: {
      tags: ['Profil'],
      summary: 'Riwayat sepatu customer',
      description: 'Satu baris = satu item order (sepatu), terbaru dulu. Customer saja.',
      security: BEARER,
      parameters: pageQuery,
      responses: {
        200: ok({ $ref: '#/components/schemas/MyShoePage' }),
        ...errors,
      },
    },
  },

  '/api/profile/ratings': {
    get: {
      tags: ['Profil'],
      summary: 'Rating yang pernah saya berikan',
      security: BEARER,
      parameters: pageQuery,
      responses: {
        200: ok({ $ref: '#/components/schemas/CustomerRatingPage' }),
        ...errors,
      },
    },
  },

  // ===========================================================================
  // Katalog layanan
  // ===========================================================================
  '/api/services': {
    get: {
      tags: ['Layanan'],
      summary: 'Katalog layanan aktif (publik)',
      description: 'Tanpa autentikasi. `Cache-Control: public, max-age=60`.',
      responses: {
        200: ok({ $ref: '#/components/schemas/ServiceList' }),
        ...publicErrors,
      },
    },
    post: {
      tags: ['Layanan'],
      summary: 'Tambah layanan (CMS)',
      description: 'Izin `manage_cms_services`.',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['name', 'category', 'base_price'],
          properties: {
            name: { type: 'string', maxLength: 60 },
            category: { type: 'string', enum: ['cuci_sepatu', 'reparasi'] },
            base_price: { type: 'integer', minimum: 1, maximum: 100000000 },
            description: { type: ['string', 'null'], maxLength: 200 },
            estimated_duration_minutes: { type: ['integer', 'null'], minimum: 1 },
            is_active: { type: 'boolean', default: true },
          },
        }),
      },
      responses: {
        201: created({ $ref: '#/components/schemas/Service' }),
        ...errors,
      },
    },
  },

  '/api/services/manage': {
    get: {
      tags: ['Layanan'],
      summary: 'Semua layanan termasuk nonaktif (CMS)',
      description: 'Izin `manage_cms_services`.',
      security: BEARER,
      responses: {
        200: ok({ $ref: '#/components/schemas/ServiceList' }),
        ...errors,
      },
    },
  },

  '/api/services/{id}': {
    patch: {
      tags: ['Layanan'],
      summary: 'Ubah layanan (CMS)',
      description: 'Izin `manage_cms_services`. Minimal satu field harus dikirim.',
      security: BEARER,
      parameters: [pathId('id', 'UUID layanan.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          minProperties: 1,
          properties: {
            name: { type: 'string', maxLength: 60 },
            category: { type: 'string', enum: ['cuci_sepatu', 'reparasi'] },
            base_price: { type: 'integer', minimum: 1, maximum: 100000000 },
            description: { type: ['string', 'null'], maxLength: 200 },
            estimated_duration_minutes: { type: ['integer', 'null'], minimum: 1 },
            is_active: { type: 'boolean' },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/Service' }),
        ...errors,
      },
    },
  },

  // ===========================================================================
  // Scan ML
  // ===========================================================================
  '/api/scans': {
    post: {
      tags: ['Scan'],
      summary: 'Analisis foto sepatu (multipart)',
      description:
        'Mengirim foto ke layanan ML (YOLO26-seg), menyimpannya di bucket privat, ' +
        'lalu mengembalikan kondisi/material/material terdeteksi + rekomendasi layanan. ' +
        'Customer saja. Bila `ML_SERVICE_URL` belum diset -> 503 `ml_not_configured`.',
      security: BEARER,
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['image'],
              properties: {
                image: { type: 'string', format: 'binary', description: 'Maksimal 5 MB.' },
                shoe_id: { type: 'string', format: 'uuid', description: 'Bila scan atas sepatu tersimpan.' },
                conf: { type: 'number', minimum: 0.05, maximum: 0.95, default: 0.25 },
              },
            },
          },
        },
      },
      responses: {
        201: created({ $ref: '#/components/schemas/ScanResult' }),
        413: errorResponse('Gambar melebihi 5 MB (`file_too_large`).'),
        503: errorResponse('Layanan ML belum dikonfigurasi (`ml_not_configured`).'),
        ...errors,
      },
    },
  },

  '/api/scans/{id}': {
    get: {
      tags: ['Scan'],
      summary: 'Ambil hasil scan',
      description:
        'Hanya pemilik scan atau owner. Scan milik orang lain dijawab 404 agar id tidak bocor.',
      security: BEARER,
      parameters: [pathId('id', 'UUID hasil scan.')],
      responses: {
        200: ok({ $ref: '#/components/schemas/ScanSummary' }),
        ...errors,
      },
    },
  },

  // ===========================================================================
  // Promo
  // ===========================================================================
  '/api/promos': {
    get: {
      tags: ['Promo'],
      summary: 'Daftar promo (CMS)',
      description: 'Izin `manage_cms_promos`.',
      security: BEARER,
      responses: {
        200: ok({ $ref: '#/components/schemas/PromoList' }),
        ...errors,
      },
    },
    post: {
      tags: ['Promo'],
      summary: 'Buat promo',
      description:
        'Izin `manage_cms_promos`. Kirim header `Idempotency-Key` agar klik ganda tidak ' +
        'membuat dua promo; replay mengembalikan 200 dengan header `Idempotent-Replayed: true`.',
      security: BEARER,
      parameters: [
        {
          name: 'Idempotency-Key',
          in: 'header',
          required: false,
          schema: { type: 'string', maxLength: 128 },
          description: 'Kunci unik per percobaan; isi sama = dianggap request yang sama.',
        },
      ],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['code', 'title', 'discount_type', 'discount_value', 'start_date', 'end_date'],
          properties: {
            code: { type: 'string', minLength: 3, maxLength: 20, pattern: '^[A-Za-z0-9]+$' },
            title: { type: 'string', maxLength: 60 },
            description: { type: ['string', 'null'], maxLength: 200 },
            discount_type: { type: 'string', enum: ['percentage', 'fixed'] },
            discount_value: { type: 'integer', minimum: 1, maximum: 100000000 },
            start_date: { type: 'string', format: 'date' },
            end_date: { type: 'string', format: 'date' },
            is_active: { type: 'boolean', default: true },
            applies_to: { type: 'string', enum: ['subtotal', 'shipping'], default: 'subtotal' },
            min_subtotal: { type: ['integer', 'null'], minimum: 0 },
            max_discount_amount: { type: ['integer', 'null'], minimum: 1 },
            usage_limit: { type: ['integer', 'null'], minimum: 1 },
            usage_limit_per_customer: { type: ['integer', 'null'], minimum: 1 },
            first_order_only: { type: 'boolean', default: false },
            service_ids: { type: 'array', items: { type: 'string', format: 'uuid' }, maxItems: 50 },
          },
        }),
      },
      responses: {
        201: created({ $ref: '#/components/schemas/Promo' }),
        200: ok({ $ref: '#/components/schemas/Promo' }, 'Replay idempotensi.'),
        ...errors,
      },
    },
  },

  '/api/promos/{id}': {
    patch: {
      tags: ['Promo'],
      summary: 'Ubah promo',
      description: 'Izin `manage_cms_promos`. Minimal satu field harus dikirim.',
      security: BEARER,
      parameters: [pathId('id', 'UUID promo.')],
      requestBody: {
        required: true,
        content: json({ type: 'object', minProperties: 1, additionalProperties: true }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/Promo' }),
        ...errors,
      },
    },
  },

  // ===========================================================================
  // Event
  // ===========================================================================
  '/api/events': {
    get: {
      tags: ['Event'],
      summary: 'Event & promo yang tayang (customer)',
      description:
        'Event terbit + promo aktif dalam periode WIB. Promo yang menempel pada event ' +
        'disaring bila kuotanya habis.',
      security: BEARER,
      parameters: [
        query('event_type', {
          type: 'string',
          enum: ['promo', 'collaboration', 'announcement'],
        }),
      ],
      responses: {
        200: ok({ $ref: '#/components/schemas/EventList' }),
        ...errors,
      },
    },
  },

  '/api/management/events': {
    get: {
      tags: ['Event (CMS)'],
      summary: 'Semua event (CMS)',
      description: 'Izin `manage_cms_events`.',
      security: BEARER,
      responses: { 200: ok({ $ref: '#/components/schemas/EventList' }), ...errors },
    },
    post: {
      tags: ['Event (CMS)'],
      summary: 'Buat event',
      description: 'Izin `manage_cms_events`.',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['title', 'event_type'],
          properties: {
            title: { type: 'string', maxLength: 80 },
            event_type: { type: 'string', enum: ['promo', 'collaboration', 'announcement'] },
            description: { type: ['string', 'null'], maxLength: 300 },
            banner_image_url: { type: ['string', 'null'], format: 'uri', maxLength: 500 },
            related_promo_id: { type: ['string', 'null'], format: 'uuid' },
            start_date: { type: ['string', 'null'], format: 'date' },
            end_date: { type: ['string', 'null'], format: 'date' },
            is_published: { type: 'boolean', default: true },
          },
        }),
      },
      responses: { 201: created({ $ref: '#/components/schemas/Event' }), ...errors },
    },
  },

  '/api/management/events/promo-options': {
    get: {
      tags: ['Event (CMS)'],
      summary: 'Pilihan promo untuk ditempel ke event',
      description: 'Izin `manage_cms_events`.',
      security: BEARER,
      responses: { 200: ok({ $ref: '#/components/schemas/PromoOptionList' }), ...errors },
    },
  },

  '/api/management/events/{id}': {
    patch: {
      tags: ['Event (CMS)'],
      summary: 'Ubah event (termasuk sembunyikan)',
      description:
        'Izin `manage_cms_events`. Event tidak dihapus; sembunyikan lewat `is_published: false`.',
      security: BEARER,
      parameters: [pathId('id', 'UUID event.')],
      requestBody: {
        required: true,
        content: json({ type: 'object', minProperties: 1, additionalProperties: true }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/Event' }), ...errors },
    },
  },

  // ===========================================================================
  // Merchandise
  // ===========================================================================
  '/api/management/merchandise': {
    get: {
      tags: ['Merchandise (CMS)'],
      summary: 'Semua merchandise (CMS)',
      description: 'Izin `manage_cms_merchandise`. Katalog customer ada di `/api/points/rewards`.',
      security: BEARER,
      responses: { 200: ok({ $ref: '#/components/schemas/MerchandiseList' }), ...errors },
    },
    post: {
      tags: ['Merchandise (CMS)'],
      summary: 'Tambah merchandise',
      description: 'Izin `manage_cms_merchandise`.',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['name', 'price'],
          properties: {
            name: { type: 'string', maxLength: 60 },
            description: { type: ['string', 'null'], maxLength: 200 },
            price: { type: 'integer', minimum: 1, maximum: 100000000 },
            points_cost: { type: ['integer', 'null'], minimum: 1, maximum: 1000000 },
            stock_quantity: { type: ['integer', 'null'], minimum: 0, maximum: 1000000 },
            image_url: { type: ['string', 'null'], format: 'uri', maxLength: 500 },
            is_active: { type: 'boolean', default: true },
          },
        }),
      },
      responses: { 201: created({ $ref: '#/components/schemas/Merchandise' }), ...errors },
    },
  },

  '/api/management/merchandise/{id}': {
    patch: {
      tags: ['Merchandise (CMS)'],
      summary: 'Ubah merchandise',
      description:
        'Izin `manage_cms_merchandise`. Merchandise tidak dihapus (rujukan penukaran poin); ' +
        'nonaktifkan lewat `is_active: false`.',
      security: BEARER,
      parameters: [pathId('id', 'UUID merchandise.')],
      requestBody: {
        required: true,
        content: json({ type: 'object', minProperties: 1, additionalProperties: true }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/Merchandise' }), ...errors },
    },
  },

  // ===========================================================================
  // Media
  // ===========================================================================
  '/api/media/avatar': {
    post: {
      tags: ['Media'],
      summary: 'Unggah foto profil',
      description:
        'multipart/form-data, field `image`. Maksimal 2 MB. Avatar lama dihapus setelah sukses.',
      security: BEARER,
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['image'],
              properties: { image: { type: 'string', format: 'binary' } },
            },
          },
        },
      },
      responses: {
        201: created({ $ref: '#/components/schemas/AvatarUpload' }),
        413: errorResponse('Ukuran gambar terlalu besar (`file_too_large`).'),
        ...errors,
      },
    },
  },

  '/api/media/event-banner': {
    post: {
      tags: ['Media'],
      summary: 'Unggah banner event',
      description:
        'Izin `manage_cms_events`. Maksimal 3 MB. Hanya mengunggah; URL disimpan lewat event.',
      security: BEARER,
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['image'],
              properties: { image: { type: 'string', format: 'binary' } },
            },
          },
        },
      },
      responses: {
        201: created({ $ref: '#/components/schemas/ImageUpload' }),
        413: errorResponse('Ukuran gambar terlalu besar (`file_too_large`).'),
        ...errors,
      },
    },
  },

  '/api/media/merchandise-image': {
    post: {
      tags: ['Media'],
      summary: 'Unggah foto merchandise',
      description: 'Izin `manage_cms_merchandise`. Maksimal 3 MB.',
      security: BEARER,
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['image'],
              properties: { image: { type: 'string', format: 'binary' } },
            },
          },
        },
      },
      responses: {
        201: created({ $ref: '#/components/schemas/ImageUpload' }),
        413: errorResponse('Ukuran gambar terlalu besar (`file_too_large`).'),
        ...errors,
      },
    },
  },

  '/api/media/private/{key}': {
    get: {
      tags: ['Media'],
      summary: 'Baca objek bucket privat',
      description:
        'Aturan baca per folder (default menolak): `scans/<user_id>/` pemilik scan; ' +
        '`receipts/` worker berizin `manage_finance`; `documentations/<order_id>/` customer ' +
        'pemilik order, worker yang di-assign, atau `manage_orders_all`; ' +
        '`testimonials/<user_id>/` pemilik atau `manage_testimonials`. Owner lolos semua.',
      security: BEARER,
      parameters: [
        {
          name: 'key',
          in: 'path',
          required: true,
          schema: { type: 'string' },
          description: 'Key objek, mis. `scans/<user_id>/<uuid>.jpg`.',
        },
      ],
      responses: {
        200: {
          description: 'Biner gambar.',
          content: { 'image/*': { schema: { type: 'string', format: 'binary' } } },
        },
        403: errorResponse('Tidak berhak membaca objek ini (`forbidden`).'),
        ...publicErrors,
      },
    },
  },

  // ===========================================================================
  // Order
  // ===========================================================================
  '/api/orders/quote': {
    post: {
      tags: ['Order'],
      summary: 'Kutipan harga (subtotal, ongkir, promo)',
      description:
        'Subtotal dihitung server dari harga layanan di database, bukan dari klien. ' +
        'Customer saja. Butuh alamat + titik di profil (`profile_incomplete` bila kosong).',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          properties: {
            items: {
              type: 'array',
              maxItems: 5,
              items: {
                type: 'object',
                required: ['service_id', 'quantity'],
                properties: {
                  service_id: { type: 'string', format: 'uuid' },
                  quantity: { type: 'integer', minimum: 1, maximum: 10 },
                },
              },
            },
            promo_codes: {
              type: 'array',
              maxItems: 2,
              items: { type: 'string', maxLength: 32, pattern: '^[A-Za-z0-9_-]+$' },
              default: [],
            },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/PriceQuote' }),
        400: errorResponse('Layanan tidak tersedia / profil belum lengkap (`service_unavailable`, `profile_incomplete`).'),
        ...errors,
      },
    },
  },

  '/api/orders': {
    post: {
      tags: ['Order'],
      summary: 'Buat order dari aplikasi',
      description:
        'Customer saja. Nama & nomor HP diambil dari profil akun. Kirim `Idempotency-Key` ' +
        'agar retry tidak membuat order ganda: isi order yang berbeda dengan kunci sama ' +
        'dijawab 409 `idempotency_conflict`.',
      security: BEARER,
      parameters: [
        {
          name: 'Idempotency-Key',
          in: 'header',
          required: false,
          schema: { type: 'string', maxLength: 128 },
        },
      ],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['items', 'pickup_address', 'delivery_address'],
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              maxItems: 5,
              items: {
                type: 'object',
                required: ['service_id', 'shoe_brand', 'quantity'],
                properties: {
                  service_id: { type: 'string', format: 'uuid' },
                  shoe_brand: { type: 'string', maxLength: 60 },
                  quantity: { type: 'integer', minimum: 1, maximum: 10 },
                  notes: { type: ['string', 'null'], maxLength: 300 },
                },
              },
            },
            pickup_address: { type: 'string', minLength: 5, maxLength: 300 },
            delivery_address: { type: 'string', minLength: 5, maxLength: 300 },
            promo_codes: { type: 'array', maxItems: 2, items: { type: 'string' }, default: [] },
          },
        }),
      },
      responses: {
        201: created({ $ref: '#/components/schemas/Order' }),
        200: ok({ $ref: '#/components/schemas/Order' }, 'Replay idempotensi (`Idempotent-Replayed: true`).'),
        ...errors,
      },
    },
    get: {
      tags: ['Order'],
      summary: 'Daftar order sesuai peran',
      description:
        'Customer: order miliknya. Worker: order yang di-assign + antrean belum di-assign ' +
        '(bila berizin). Owner: semua. `active=true` menyaring order yang belum selesai/batal.',
      security: BEARER,
      parameters: [
        query('status', ORDER_STATUS_SCHEMA),
        query('active', { type: 'string', enum: ['true', 'false'] }),
        query('unassigned', {
          type: 'string',
          enum: ['true', 'false'],
          description: 'true = order aktif tanpa worker (antrean).',
        }),
        ...pageQuery,
      ],
      responses: {
        200: ok({ $ref: '#/components/schemas/OrderPage' }),
        ...errors,
      },
    },
  },

  '/api/orders/offline': {
    post: {
      tags: ['Order'],
      summary: 'Order offline di outlet (POS)',
      description:
        'Worker/owner saja. Customer tanpa akun, status awal `waiting`, tanpa ongkir. ' +
        '`payment_method: cash` langsung lunas; `qris` tetap `unpaid` sampai QR dibayar. ' +
        '`delivery_method: delivery` saat ini ditolak (`delivery_unavailable`).',
      security: BEARER,
      parameters: [
        {
          name: 'Idempotency-Key',
          in: 'header',
          required: false,
          schema: { type: 'string', maxLength: 128 },
        },
      ],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: [
            'walk_in_customer_name',
            'walk_in_customer_phone',
            'items',
            'payment_method',
          ],
          properties: {
            walk_in_customer_name: { type: 'string', minLength: 2, maxLength: 80 },
            walk_in_customer_phone: {
              type: 'string',
              description: '`08xx` / `628xx` / `+628xx`; dinormalisasi ke `+628xx`.',
            },
            items: {
              type: 'array',
              minItems: 1,
              maxItems: 5,
              items: {
                type: 'object',
                required: ['service_id', 'shoe_brand', 'quantity'],
                properties: {
                  service_id: { type: 'string', format: 'uuid' },
                  shoe_brand: { type: 'string', maxLength: 60 },
                  quantity: { type: 'integer', minimum: 1, maximum: 10 },
                  notes: { type: ['string', 'null'], maxLength: 300 },
                },
              },
            },
            promo_codes: { type: 'array', maxItems: 2, items: { type: 'string' }, default: [] },
            assigned_worker_id: {
              type: ['string', 'null'],
              format: 'uuid',
              description: '`worker_profiles.id`; kosong = worker yang login.',
            },
            payment_method: { type: 'string', enum: ['qris', 'cash'] },
            delivery_method: {
              type: 'string',
              enum: ['self_pickup', 'delivery'],
              default: 'self_pickup',
            },
          },
        }),
      },
      responses: {
        201: created({ $ref: '#/components/schemas/Order' }),
        200: ok({ $ref: '#/components/schemas/Order' }, 'Replay idempotensi.'),
        ...errors,
      },
    },
  },

  '/api/orders/{id}': {
    get: {
      tags: ['Order'],
      summary: 'Detail order',
      description:
        'Order milik orang lain dijawab 404 (bukan 403) agar id tidak bisa ditebak. ' +
        '`staff` berisi aksi yang boleh dilakukan pemanggil; null untuk customer.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      responses: {
        200: ok({ $ref: '#/components/schemas/Order' }),
        ...errors,
      },
    },
  },

  '/api/orders/{id}/rating': {
    post: {
      tags: ['Order'],
      summary: 'Beri rating & testimoni',
      description:
        'Customer pemilik order, hanya setelah order `completed`, sekali per order. ' +
        'multipart/form-data: `rating_value` (1-5), `comment?`, `photo?` (maks 5 MB). ' +
        'Poin rating diberikan bila aturannya aktif (`points_awarded`).',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['rating_value'],
              properties: {
                rating_value: { type: 'integer', minimum: 1, maximum: 5 },
                comment: { type: 'string', maxLength: 500 },
                photo: { type: 'string', format: 'binary' },
              },
            },
          },
        },
      },
      responses: {
        201: created({ $ref: '#/components/schemas/RatingCreated' }),
        409: errorResponse('`order_not_completed` atau `already_rated`.'),
        413: errorResponse('Foto melebihi 5 MB (`file_too_large`).'),
        ...errors,
      },
    },
  },

  '/api/orders/{id}/payment': {
    post: {
      tags: ['Pembayaran'],
      summary: 'Buat / ambil pembayaran QRIS',
      description:
        'Customer pemilik order (order aplikasi), atau worker/owner untuk order offline. ' +
        'Order Rp 0 langsung ditandai lunas. Respons 201 bila QR baru dibuat, 200 bila ' +
        'mengembalikan QR yang masih berlaku. Total > 0 tanpa Midtrans dikonfigurasi -> 503.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      responses: {
        201: created({ $ref: '#/components/schemas/Payment' }),
        200: ok({ $ref: '#/components/schemas/Payment' }, 'Pembayaran yang sudah ada.'),
        ...errors,
      },
    },
  },

  '/api/orders/{id}/claim': {
    post: {
      tags: ['Order'],
      summary: 'Ambil order dari antrean',
      description:
        'Worker mengambil order aktif yang belum punya worker. Owner/`manage_orders_all` ' +
        'mengambil alih. Order yang sudah dipegang orang lain -> 409.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      responses: { 200: ok({ $ref: '#/components/schemas/Order' }), ...errors },
    },
  },

  '/api/orders/{id}/assign': {
    patch: {
      tags: ['Order'],
      summary: 'Assign / lepas worker',
      description:
        'Owner atau worker berizin `manage_orders_all`. `worker_id: null` melepas assign.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['worker_id'],
          properties: {
            worker_id: { type: ['string', 'null'], format: 'uuid', description: '`worker_profiles.id`.' },
          },
        }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/Order' }), ...errors },
    },
  },

  '/api/orders/{id}/status': {
    patch: {
      tags: ['Order'],
      summary: 'Ubah status order',
      description:
        'Worker/owner. Hanya transisi yang sah: `order -> pickup -> waiting -> cleaning -> ' +
        'delivery -> completed`, atau `cancelled` dari status non-final. Transisi lain -> 409.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['new_status'],
          properties: {
            new_status: ORDER_STATUS_SCHEMA,
            notes: { type: ['string', 'null'], maxLength: 300 },
          },
        }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/Order' }), ...errors },
    },
  },

  '/api/orders/{id}/documentations': {
    post: {
      tags: ['Order'],
      summary: 'Unggah dokumentasi order',
      description:
        'multipart/form-data: `type` (`before` / `after` / `proof_of_delivery`), `image` ' +
        '(maks 5 MB), `order_item_id` (wajib untuk before/after, dilarang untuk bukti kirim). ' +
        'Izin unggah dihitung server dan tersedia di `order.staff.can_upload`.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['type', 'image'],
              properties: {
                type: { type: 'string', enum: ['before', 'after', 'proof_of_delivery'] },
                image: { type: 'string', format: 'binary' },
                order_item_id: { type: 'string', format: 'uuid' },
              },
            },
          },
        },
      },
      responses: {
        201: created({ $ref: '#/components/schemas/OrderDocumentation' }),
        413: errorResponse('Ukuran gambar terlalu besar (`file_too_large`).'),
        ...errors,
      },
    },
  },

  '/api/orders/{id}/documentations/{docId}': {
    delete: {
      tags: ['Order'],
      summary: 'Hapus dokumentasi order',
      description: 'Worker/owner berwenang. Objek R2 ikut dihapus.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.'), pathId('docId', 'UUID dokumentasi.')],
      responses: {
        204: { description: 'Terhapus, tanpa body.' },
        ...errors,
      },
    },
  },

  '/api/orders/{id}/tracking': {
    get: {
      tags: ['Pelacakan'],
      summary: 'Posisi & ETA kurir',
      description:
        'Customer pemilik order, worker yang ditugaskan, atau owner. `active=false` bila ' +
        'order tidak sedang `delivery`.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      responses: { 200: ok({ $ref: '#/components/schemas/Tracking' }), ...errors },
    },
    post: {
      tags: ['Pelacakan'],
      summary: 'Kirim titik lokasi kurir',
      description:
        'Worker saja, hanya untuk order yang di-assign kepadanya dan berstatus `delivery`. ' +
        'Titik yang terlalu dekat dengan titik terakhir dilewati (`skipped: true`).',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['latitude', 'longitude'],
          properties: {
            latitude: { type: 'number', minimum: -90, maximum: 90 },
            longitude: { type: 'number', minimum: -180, maximum: 180 },
          },
        }),
      },
      responses: { 201: created({ $ref: '#/components/schemas/TrackingAck' }), ...errors },
    },
  },

  '/api/orders/{id}/messages': {
    get: {
      tags: ['Chat order'],
      summary: 'Ambil percakapan order',
      description: 'Siapa pun yang boleh melihat order boleh membaca percakapannya.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      responses: { 200: ok({ $ref: '#/components/schemas/Thread' }), ...errors },
    },
    post: {
      tags: ['Chat order'],
      summary: 'Kirim pesan',
      description: 'Order selesai/dibatalkan menutup percakapan -> 403 `chat_closed`.',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['body'],
          properties: { body: { type: 'string', minLength: 1, maxLength: 1000 } },
        }),
      },
      responses: { 201: created({ $ref: '#/components/schemas/Message' }), ...errors },
    },
  },

  '/api/orders/{id}/messages/read': {
    post: {
      tags: ['Chat order'],
      summary: 'Tandai percakapan sudah dibaca',
      security: BEARER,
      parameters: [pathId('id', 'UUID order.')],
      responses: { 200: ok({ $ref: '#/components/schemas/UnreadCount' }), ...errors },
    },
  },

  // ===========================================================================
  // Pembayaran
  // ===========================================================================
  '/api/payments/{id}': {
    get: {
      tags: ['Pembayaran'],
      summary: 'Status pembayaran',
      description:
        'Pemilik order / staf berwenang. Bila masih `pending`, status disegarkan dari ' +
        'Midtrans paling sering sekali per 10 detik.',
      security: BEARER,
      parameters: [pathId('id', 'UUID pembayaran.')],
      responses: { 200: ok({ $ref: '#/components/schemas/Payment' }), ...errors },
    },
  },

  // ===========================================================================
  // Poin
  // ===========================================================================
  '/api/points/balance': {
    get: {
      tags: ['Poin'],
      summary: 'Saldo poin + 5 mutasi terakhir',
      description: 'Customer saja.',
      security: BEARER,
      responses: { 200: ok({ $ref: '#/components/schemas/PointBalance' }), ...errors },
    },
  },

  '/api/points/ledger': {
    get: {
      tags: ['Poin'],
      summary: 'Mutasi poin',
      security: BEARER,
      parameters: pageQuery,
      responses: { 200: ok({ $ref: '#/components/schemas/LedgerPage' }), ...errors },
    },
  },

  '/api/points/rewards': {
    get: {
      tags: ['Poin'],
      summary: 'Katalog reward yang bisa ditukar',
      security: BEARER,
      responses: { 200: ok({ $ref: '#/components/schemas/RewardList' }), ...errors },
    },
  },

  '/api/points/redemptions': {
    get: {
      tags: ['Poin'],
      summary: 'Penukaran poin milik saya',
      security: BEARER,
      parameters: [
        query('status', { type: 'string', enum: ['pending', 'approved', 'rejected', 'fulfilled'] }),
        ...pageQuery,
      ],
      responses: { 200: ok({ $ref: '#/components/schemas/RedemptionPage' }), ...errors },
    },
    post: {
      tags: ['Poin'],
      summary: 'Ajukan tukar poin',
      description:
        'Harga poin diambil server dari merchandise, bukan dari klien. Saldo kurang / stok ' +
        'habis -> 409. Poin ditahan saat pengajuan.',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['merchandise_id'],
          properties: { merchandise_id: { type: 'string', format: 'uuid' } },
        }),
      },
      responses: { 201: created({ $ref: '#/components/schemas/Redemption' }), ...errors },
    },
  },

  '/api/management/point-rules': {
    get: {
      tags: ['Poin (CMS)'],
      summary: 'Aturan perolehan poin',
      description: 'Izin `manage_points`.',
      security: BEARER,
      responses: { 200: ok({ $ref: '#/components/schemas/PointRuleList' }), ...errors },
    },
  },

  '/api/management/point-rules/{id}': {
    patch: {
      tags: ['Poin (CMS)'],
      summary: 'Ubah aturan poin',
      description:
        'Izin `manage_points`. Hanya nilai yang bisa diubah; aturan tidak dibuat/dihapus ' +
        'lewat aplikasi. Minimal satu field harus dikirim.',
      security: BEARER,
      parameters: [pathId('id', 'UUID aturan.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          minProperties: 1,
          properties: {
            points_value: { type: 'integer', minimum: 0, maximum: 100000 },
            amount_unit: { type: ['number', 'null'], exclusiveMinimum: 0, maximum: 100000000 },
            is_active: { type: 'boolean' },
          },
        }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/PointRule' }), ...errors },
    },
  },

  '/api/management/points/redemptions': {
    get: {
      tags: ['Poin (CMS)'],
      summary: 'Semua penukaran poin',
      description: 'Izin `manage_points`. `summary.pending` untuk badge antrean.',
      security: BEARER,
      parameters: [
        query('status', { type: 'string', enum: ['pending', 'approved', 'rejected', 'fulfilled'] }),
        ...pageQuery,
      ],
      responses: {
        200: ok({ $ref: '#/components/schemas/ManagedRedemptionPage' }),
        ...errors,
      },
    },
  },

  '/api/management/points/redemptions/{id}': {
    patch: {
      tags: ['Poin (CMS)'],
      summary: 'Proses penukaran poin',
      description:
        'Izin `manage_points`. `approved` / `rejected` / `fulfilled`. Poin dikembalikan ' +
        'bila ditolak; stok dikurangi saat `fulfilled`.',
      security: BEARER,
      parameters: [pathId('id', 'UUID penukaran.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['status'],
          properties: {
            status: { type: 'string', enum: ['approved', 'rejected', 'fulfilled'] },
            notes: { type: ['string', 'null'], maxLength: 300 },
          },
        }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/Redemption' }), ...errors },
    },
  },

  '/api/management/points/customers': {
    get: {
      tags: ['Poin (CMS)'],
      summary: 'Cari customer untuk penyesuaian poin',
      description: 'Izin `manage_points`. Minimal 2 karakter.',
      security: BEARER,
      parameters: [query('q', { type: 'string', minLength: 2, maxLength: 60 }, undefined, true)],
      responses: { 200: ok({ $ref: '#/components/schemas/PointCustomerList' }), ...errors },
    },
  },

  '/api/management/points/adjust': {
    post: {
      tags: ['Poin (CMS)'],
      summary: 'Penyesuaian poin manual',
      description: 'Izin `manage_points`. Nominal boleh negatif (tidak boleh 0).',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['customer_id', 'points_amount', 'description'],
          properties: {
            customer_id: { type: 'string', format: 'uuid', description: '`customer_profiles.id`.' },
            points_amount: { type: 'integer', minimum: -100000, maximum: 100000 },
            description: { type: 'string', minLength: 3, maxLength: 200 },
          },
        }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/AdjustResult' }), ...errors },
    },
  },

  // ===========================================================================
  // Notifikasi & perangkat
  // ===========================================================================
  '/api/notifications': {
    get: {
      tags: ['Notifikasi'],
      summary: 'Inbox notifikasi',
      description: 'Semua role. `unread` dihitung atas seluruh inbox, bukan halaman ini.',
      security: BEARER,
      parameters: pageQuery,
      responses: { 200: ok({ $ref: '#/components/schemas/NotificationPage' }), ...errors },
    },
  },

  '/api/notifications/unread-count': {
    get: {
      tags: ['Notifikasi'],
      summary: 'Jumlah notifikasi belum dibaca',
      security: BEARER,
      responses: { 200: ok({ $ref: '#/components/schemas/UnreadCount' }), ...errors },
    },
  },

  '/api/notifications/read-all': {
    post: {
      tags: ['Notifikasi'],
      summary: 'Tandai semua sudah dibaca',
      security: BEARER,
      responses: { 200: ok({ $ref: '#/components/schemas/ReadAllResult' }), ...errors },
    },
  },

  '/api/notifications/{id}/read': {
    post: {
      tags: ['Notifikasi'],
      summary: 'Tandai satu notifikasi dibaca',
      security: BEARER,
      parameters: [pathId('id', 'UUID notifikasi.')],
      responses: { 200: ok({ $ref: '#/components/schemas/UnreadCount' }), ...errors },
    },
  },

  '/api/devices': {
    post: {
      tags: ['Notifikasi'],
      summary: 'Daftarkan token FCM',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['token', 'platform'],
          properties: {
            token: { type: 'string', minLength: 20, maxLength: 4096 },
            platform: { type: 'string', enum: ['android', 'ios'] },
          },
        }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/MessageOnly' }), ...errors },
    },
    delete: {
      tags: ['Notifikasi'],
      summary: 'Hapus token FCM (saat logout)',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['token'],
          properties: { token: { type: 'string', maxLength: 4096 } },
        }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/MessageOnly' }), ...errors },
    },
  },

  // ===========================================================================
  // Testimoni
  // ===========================================================================
  '/api/testimonials/featured': {
    get: {
      tags: ['Testimoni'],
      summary: 'Testimoni pilihan untuk home customer',
      description: 'Nama disamarkan; foto berupa URL publik.',
      security: BEARER,
      responses: {
        200: ok({ $ref: '#/components/schemas/FeaturedTestimonialList' }),
        ...errors,
      },
    },
  },

  '/api/management/testimonials': {
    get: {
      tags: ['Testimoni (CMS)'],
      summary: 'Semua rating untuk staf',
      description: 'Izin `manage_testimonials`. `summary` dihitung atas seluruh data.',
      security: BEARER,
      parameters: [
        query('featured', { type: 'string', enum: ['true', 'false'] }),
        query('has_photo', { type: 'string', enum: ['true', 'false'] }),
        query('start_date', { type: 'string', format: 'date' }),
        query('end_date', { type: 'string', format: 'date' }),
        ...pageQuery,
      ],
      responses: {
        200: ok({ $ref: '#/components/schemas/ManagedRatingPage' }),
        ...errors,
      },
    },
  },

  '/api/management/testimonials/{id}/featured': {
    patch: {
      tags: ['Testimoni (CMS)'],
      summary: 'Tandai testimoni unggulan',
      description: 'Izin `manage_testimonials`.',
      security: BEARER,
      parameters: [pathId('id', 'UUID rating.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['is_featured'],
          properties: { is_featured: { type: 'boolean' } },
        }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/ManagedRating' }), ...errors },
    },
  },

  '/api/management/testimonials/export': {
    get: {
      tags: ['Testimoni (CMS)'],
      summary: 'Ekspor rekap testimoni / foto before-after (ZIP)',
      description:
        'Izin `manage_testimonials`. Respons ZIP berisi XLSX + foto. Header `X-Export-Total`, ' +
        '`X-Export-Included`, `X-Export-Truncated` menjelaskan cakupannya.',
      security: BEARER,
      parameters: [
        query('source', { type: 'string', enum: ['testimonials', 'before_after'] }, undefined, true),
        query('start_date', { type: 'string', format: 'date' }),
        query('end_date', { type: 'string', format: 'date' }),
      ],
      responses: {
        200: {
          description: 'Berkas ZIP.',
          content: { 'application/zip': { schema: { type: 'string', format: 'binary' } } },
        },
        ...errors,
      },
    },
  },

  // ===========================================================================
  // Pelanggan
  // ===========================================================================
  '/api/management/customers/repeat': {
    get: {
      tags: ['Pelanggan (CMS)'],
      summary: 'Pelanggan dengan order selesai berulang',
      description:
        'Izin `view_analytics`. Order offline ikut dihitung per nomor HP dan digabung ke akun ' +
        'bila nomornya sama. `min_orders` minimal 2.',
      security: BEARER,
      parameters: [
        query('min_orders', { type: 'integer', minimum: 2, maximum: 100, default: 2 }),
        ...pageQuery,
      ],
      responses: { 200: ok({ $ref: '#/components/schemas/RepeatCustomerPage' }), ...errors },
    },
  },

  // ===========================================================================
  // Keuangan
  // ===========================================================================
  '/api/finance/summary': {
    get: {
      tags: ['Keuangan'],
      summary: 'Ringkasan pemasukan/pengeluaran',
      description: 'Izin `manage_finance`. Tanggal dihitung dalam WIB (UTC+7).',
      security: BEARER,
      parameters: [
        query('period', { type: 'string', enum: ['today', 'week', 'month'], default: 'month' }),
      ],
      responses: { 200: ok({ $ref: '#/components/schemas/FinanceSummary' }), ...errors },
    },
  },

  '/api/finance/transactions': {
    get: {
      tags: ['Keuangan'],
      summary: 'Daftar transaksi',
      description:
        'Izin `manage_finance`. `income`/`expense` di respons mencakup seluruh rentang ' +
        'filter, bukan hanya halaman ini.',
      security: BEARER,
      parameters: [
        query('type', { type: 'string', enum: ['income', 'expense'] }),
        query('expense_type', {
          type: 'string',
          enum: ['material', 'equipment', 'external_service', 'other'],
        }),
        query('start_date', { type: 'string', format: 'date' }),
        query('end_date', { type: 'string', format: 'date' }),
        query('page', { type: 'integer', minimum: 1, default: 1 }),
        query('limit', { type: 'integer', minimum: 1, maximum: 200, default: 50 }),
      ],
      responses: { 200: ok({ $ref: '#/components/schemas/TransactionPage' }), ...errors },
    },
    post: {
      tags: ['Keuangan'],
      summary: 'Catat pemasukan manual',
      description: 'Izin `manage_finance`. Pemasukan dari order dicatat sistem, bukan di sini.',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['amount', 'transaction_date'],
          properties: {
            type: { type: 'string', enum: ['income'], default: 'income' },
            amount: { type: 'number', exclusiveMinimum: 0 },
            transaction_date: { type: 'string', format: 'date' },
            item_name: { type: 'string', maxLength: 120 },
            category: { type: 'string', maxLength: 60 },
            description: { type: 'string', maxLength: 500 },
          },
        }),
      },
      responses: { 201: created({ $ref: '#/components/schemas/Transaction' }), ...errors },
    },
  },

  '/api/finance/expenses/ai-parse': {
    post: {
      tags: ['Keuangan'],
      summary: 'Parsing pengeluaran dari teks / foto nota (AI)',
      description:
        'Izin `manage_finance`. multipart/form-data: `input_text` dan/atau `image`; minimal ' +
        'salah satu. Hasilnya **draft** — belum masuk buku sampai dikonfirmasi. Bila AI belum ' +
        'dikonfigurasi, status `failed` dengan `warnings: ["ai_unavailable"]`.',
      security: BEARER,
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              properties: {
                input_text: { type: 'string', maxLength: 2000 },
                transaction_date: { type: 'string', format: 'date' },
                image: { type: 'string', format: 'binary', description: 'Foto nota.' },
              },
            },
          },
        },
      },
      responses: { 200: ok({ $ref: '#/components/schemas/ExpenseDraft' }), ...errors },
    },
  },

  '/api/finance/expenses/ai-parse/{id}/confirm': {
    post: {
      tags: ['Keuangan'],
      summary: 'Konfirmasi draft pengeluaran',
      description:
        'Izin `manage_finance`. Menulis item draft ke buku besar sebagai pengeluaran. ' +
        'Draft yang sudah dikonfirmasi tidak bisa dikonfirmasi ulang (409).',
      security: BEARER,
      parameters: [pathId('id', 'UUID input AI (`input_id` dari hasil parse).')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['items'],
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                required: ['expense_type', 'item_name', 'amount', 'transaction_date'],
                properties: {
                  expense_type: {
                    type: 'string',
                    enum: ['material', 'equipment', 'external_service', 'other'],
                  },
                  item_name: { type: 'string', maxLength: 120 },
                  amount: { type: 'number', minimum: 0 },
                  transaction_date: { type: 'string', format: 'date' },
                  quantity: { type: ['number', 'null'] },
                  unit: { type: ['string', 'null'], maxLength: 20 },
                  vendor_name: { type: ['string', 'null'], maxLength: 120 },
                },
              },
            },
          },
        }),
      },
      responses: { 201: created({ $ref: '#/components/schemas/TransactionList' }), ...errors },
    },
  },

  '/api/finance/expenses/ai-parse/{id}': {
    delete: {
      tags: ['Keuangan'],
      summary: 'Batalkan draft pengeluaran',
      description: 'Izin `manage_finance`.',
      security: BEARER,
      parameters: [pathId('id', 'UUID input AI.')],
      responses: { 200: ok({ $ref: '#/components/schemas/MessageOnly' }), ...errors },
    },
  },

  '/api/finance/export': {
    get: {
      tags: ['Keuangan'],
      summary: 'Ekspor transaksi ke XLSX',
      description:
        'Izin `manage_finance`. `X-Transaction-Count` berisi jumlah baris yang diekspor.',
      security: BEARER,
      parameters: [
        query('start_date', { type: 'string', format: 'date' }, undefined, true),
        query('end_date', { type: 'string', format: 'date' }, undefined, true),
        query('expense_type', {
          type: 'string',
          enum: ['material', 'equipment', 'external_service', 'other'],
        }),
      ],
      responses: {
        200: {
          description: 'Berkas XLSX.',
          content: {
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
              schema: { type: 'string', format: 'binary' },
            },
          },
        },
        ...errors,
      },
    },
  },

  // ===========================================================================
  // Analitik
  // ===========================================================================
  '/api/management/analytics/dashboard': {
    get: {
      tags: ['Analitik'],
      summary: 'Ringkasan dashboard owner',
      description: 'Izin `view_analytics`. Angka sama dengan halaman Keuangan.',
      security: BEARER,
      parameters: [
        query('period', { type: 'string', enum: ['today', 'week', 'month'], default: 'today' }),
      ],
      responses: { 200: ok({ $ref: '#/components/schemas/DashboardSummary' }), ...errors },
    },
  },

  '/api/management/analytics/recent-orders': {
    get: {
      tags: ['Analitik'],
      summary: 'Order terbaru untuk dashboard',
      description: 'Izin `view_analytics`.',
      security: BEARER,
      parameters: [query('limit', { type: 'integer', minimum: 1, maximum: 20, default: 5 })],
      responses: { 200: ok({ $ref: '#/components/schemas/RecentOrderList' }), ...errors },
    },
  },

  // ===========================================================================
  // Karyawan
  // ===========================================================================
  '/api/workers': {
    get: {
      tags: ['Karyawan'],
      summary: 'Worker aktif untuk assign order',
      description: 'Owner, atau worker berizin `manage_orders_all` / `manage_workers`.',
      security: BEARER,
      responses: {
        200: ok({ $ref: '#/components/schemas/AssignableWorkerList' }),
        ...errors,
      },
    },
    post: {
      tags: ['Karyawan'],
      summary: 'Buat akun worker',
      description: 'Izin `manage_workers`. Email & kode pegawai harus unik.',
      security: BEARER,
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: [
            'full_name',
            'email',
            'phone_number',
            'employee_code',
            'division',
            'join_date',
            'password',
          ],
          properties: {
            full_name: { type: 'string', maxLength: 80 },
            email: { type: 'string', format: 'email', maxLength: 120 },
            phone_number: { type: 'string', pattern: '^\\+?[0-9][0-9\\s-]{6,17}$' },
            employee_code: { type: 'string', minLength: 2, maxLength: 20 },
            division: { type: 'string', maxLength: 40 },
            join_date: { type: 'string', format: 'date' },
            password: { type: 'string', minLength: 8, maxLength: 72 },
          },
        }),
      },
      responses: {
        201: created({ $ref: '#/components/schemas/ManagedWorker' }),
        409: errorResponse('`email_taken` atau `employee_code_taken`.'),
        ...errors,
      },
    },
  },

  '/api/workers/manage': {
    get: {
      tags: ['Karyawan'],
      summary: 'Semua worker (CMS)',
      description: 'Izin `manage_workers`.',
      security: BEARER,
      responses: { 200: ok({ $ref: '#/components/schemas/ManagedWorkerList' }), ...errors },
    },
  },

  '/api/workers/{id}': {
    patch: {
      tags: ['Karyawan'],
      summary: 'Ubah data worker',
      description:
        'Izin `manage_workers`. Minimal satu field. `is_active: false` menonaktifkan akun ' +
        'dan mencabut aksesnya pada request berikutnya (cache auth 30 detik).',
      security: BEARER,
      parameters: [pathId('id', '`worker_profiles.id`.')],
      requestBody: {
        required: true,
        content: json({ type: 'object', minProperties: 1, additionalProperties: true }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/ManagedWorker' }), ...errors },
    },
  },

  '/api/workers/kpi-overview': {
    get: {
      tags: ['Karyawan'],
      summary: 'KPI semua worker',
      description: 'Izin `manage_workers`. Tanpa `month`/`year` = bulan berjalan WIB.',
      security: BEARER,
      parameters: [
        query('month', { type: 'integer', minimum: 1, maximum: 12 }),
        query('year', { type: 'integer', minimum: 2020, maximum: 2100 }),
      ],
      responses: { 200: ok({ $ref: '#/components/schemas/WorkerKpiList' }), ...errors },
    },
  },

  '/api/workers/{id}/reviews': {
    get: {
      tags: ['Karyawan'],
      summary: 'Ulasan customer untuk worker',
      description: 'Izin `manage_workers`.',
      security: BEARER,
      parameters: [
        pathId('id', '`worker_profiles.id`.'),
        query('page', { type: 'integer', minimum: 1, default: 1 }),
        query('limit', { type: 'integer', minimum: 1, maximum: 100, default: 20 }),
      ],
      responses: { 200: ok({ $ref: '#/components/schemas/WorkerReviewPage' }), ...errors },
    },
  },

  '/api/workers/{id}/kpi': {
    get: {
      tags: ['Karyawan'],
      summary: 'KPI satu worker',
      description: 'Izin `manage_workers`.',
      security: BEARER,
      parameters: [
        pathId('id', '`worker_profiles.id`.'),
        query('month', { type: 'integer', minimum: 1, maximum: 12 }),
        query('year', { type: 'integer', minimum: 2020, maximum: 2100 }),
      ],
      responses: { 200: ok({ $ref: '#/components/schemas/WorkerKpi' }), ...errors },
    },
    put: {
      tags: ['Karyawan'],
      summary: 'Simpan penilaian KPI',
      description:
        'Owner saja. Worker berizin `manage_workers` tidak boleh menilai (termasuk dirinya).',
      security: BEARER,
      parameters: [pathId('id', '`worker_profiles.id`.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['month', 'year', 'scores'],
          properties: {
            month: { type: 'integer', minimum: 1, maximum: 12 },
            year: { type: 'integer', minimum: 2020, maximum: 2100 },
            scores: {
              type: 'object',
              required: ['quality', 'timeliness', 'neatness', 'attitude'],
              properties: {
                quality: { type: 'integer', minimum: 1, maximum: 5 },
                timeliness: { type: 'integer', minimum: 1, maximum: 5 },
                neatness: { type: 'integer', minimum: 1, maximum: 5 },
                attitude: { type: 'integer', minimum: 1, maximum: 5 },
              },
            },
            note: { type: ['string', 'null'], maxLength: 300 },
          },
        }),
      },
      responses: { 200: ok({ $ref: '#/components/schemas/WorkerKpi' }), ...errors },
    },
  },

  '/api/owner/workers/{id}/permissions': {
    get: {
      tags: ['Karyawan (Owner)'],
      summary: 'Izin aktif seorang worker',
      description: 'Owner saja. `grants` memuat waktu pemberian dan pemberinya.',
      security: BEARER,
      parameters: [pathId('id', '`worker_profiles.id`.')],
      responses: {
        200: ok({ $ref: '#/components/schemas/WorkerPermissions' }),
        ...errors,
      },
    },
    put: {
      tags: ['Karyawan (Owner)'],
      summary: 'Set izin worker (delegasi)',
      description:
        'Owner saja. Kirim daftar lengkap izin yang diinginkan; backend menghitung selisih ' +
        'pemberian dan pencabutan.',
      security: BEARER,
      parameters: [pathId('id', '`worker_profiles.id`.')],
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['permissions'],
          properties: {
            permissions: {
              type: 'array',
              maxItems: 10,
              items: {
                type: 'string',
                enum: [
                  'manage_orders_all',
                  'manage_cms_services',
                  'manage_cms_events',
                  'manage_cms_promos',
                  'manage_cms_merchandise',
                  'manage_testimonials',
                  'manage_finance',
                  'manage_workers',
                  'manage_points',
                  'view_analytics',
                ],
              },
            },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/WorkerPermissions' }),
        ...errors,
      },
    },
  },

  // ===========================================================================
  // Webhook
  // ===========================================================================
  '/api/webhooks/midtrans': {
    post: {
      tags: ['Webhook'],
      summary: 'Notifikasi pembayaran Midtrans',
      description:
        'Tanpa Bearer; keabsahan dijaga `signature_key` (SHA-512 order_id+status_code+' +
        'gross_amount+server key). Body maksimal 8 KB. Dibatasi 120 permintaan/menit per IP. ' +
        'Selalu dijawab `{ ok: true }` agar Midtrans tidak mengulang tanpa henti; galat ' +
        'internal hanya dicatat.',
      requestBody: {
        required: true,
        content: json({
          type: 'object',
          required: ['order_id', 'status_code', 'gross_amount', 'signature_key'],
          properties: {
            order_id: { type: 'string', example: 'RJK-1-P1' },
            status_code: { type: 'string', example: '200' },
            gross_amount: { type: 'string', example: '50000.00' },
            signature_key: { type: 'string' },
            transaction_status: { type: 'string' },
            fraud_status: { type: 'string' },
            transaction_id: { type: 'string' },
            settlement_time: { type: 'string' },
          },
        }),
      },
      responses: {
        200: ok({ $ref: '#/components/schemas/WebhookAck' }),
        413: errorResponse('Body melebihi 8 KB (`payload_too_large`).'),
        ...publicErrors,
      },
    },
  },
};
