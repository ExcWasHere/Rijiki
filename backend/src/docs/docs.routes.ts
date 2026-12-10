import { Scalar } from '@scalar/hono-api-reference';
import { Hono } from 'hono';
import type { AppEnv } from '../shared/types/env';
import { openApiDocument } from './openapi';

/**
 * Dokumentasi API.
 *
 * - `GET /openapi.json` — dokumen OpenAPI 3.1 mentah (bisa diimpor Postman,
 *   Insomnia, atau generator klien).
 * - `GET /docs` — Scalar API Reference yang membaca dokumen di atas.
 *
 * Keduanya publik: dokumen hanya berisi bentuk kontrak, tanpa data atau kunci.
 * Endpoint yang dilindungi tetap menolak tanpa Bearer, jadi "Try it" harus
 * diawali `POST /api/auth/login` untuk mendapatkan `access_token`.
 */
export const docsRoutes = new Hono<AppEnv>();

docsRoutes.get('/openapi.json', (c) => {
  c.header('Cache-Control', 'public, max-age=300');
  return c.json(openApiDocument);
});

docsRoutes.get(
  '/docs',
  Scalar({
    url: '/openapi.json',
    pageTitle: 'Rijiki API Reference',
    theme: 'default',
    layout: 'modern',
    // Token diisi sekali lewat tombol Authorize, lalu dipakai semua request.
    authentication: {
      preferredSecurityScheme: 'bearerAuth',
    },
    defaultHttpClient: {
      targetKey: 'shell',
      clientKey: 'curl',
    },
    metaData: {
      title: 'Rijiki API Reference',
      description: 'Dokumentasi seluruh endpoint backend Rijiki.',
    },
  }),
);
