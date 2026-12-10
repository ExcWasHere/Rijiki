/**
 * SCEN-16 — Non-Functional Testing
 *
 * Quality metric: Performance Efficiency, Reliability & Compatibility.
 *
 * Otomatis di sini: waktu respons endpoint utama (TC-NFT-01), latensi AI
 * parsing (TC-NFT-02), dan perilaku saat layanan gagal (TC-NFT-03).
 * Compatibility antar perangkat (TC-NFT-04) dan penggunaan resource (TC-NFT-05)
 * tetap manual — lihat `docs/qa/SCEN-15-16-checklist-manual.md`.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { expectStatus, tc } from '../lib/assert';
import { aliasEmail, config } from '../lib/config';
import { get, post, postForm, request } from '../lib/http';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

/** Ambang PRD v0.6: interaksi biasa beberapa detik; AI ±15 detik. */
const INTERACTION_BUDGET_MS = 5_000;
const AI_BUDGET_MS = 15_000;

function report(label: string, ms: number, budget: number): void {
  const status = ms <= budget ? 'OK' : 'LEWAT TARGET';
  console.log(`  ${label}: ${ms} ms (target ≤ ${budget} ms) — ${status}`);
}

describe('SCEN-16 Non-Functional Testing', () => {
  tc(
    'TC-NFT-01',
    'Waktu respons endpoint utama dalam batas',
    async () => {
      const measurements: Array<[string, number]> = [];

      const me = await get('/api/auth/me', 'customer');
      expectStatus(me, 200, 'GET /api/auth/me');
      measurements.push(['GET /api/auth/me', me.ms]);

      const orders = await get('/api/orders?limit=10', 'customer');
      expectStatus(orders, 200, 'GET /api/orders');
      measurements.push(['GET /api/orders', orders.ms]);

      const services = await get('/api/services');
      expectStatus(services, 200, 'GET /api/services');
      measurements.push(['GET /api/services', services.ms]);

      const dashboard = await get('/api/management/analytics/dashboard', 'owner');
      expectStatus(dashboard, 200, 'GET analytics dashboard');
      measurements.push(['GET analytics dashboard', dashboard.ms]);

      const orderId = (orders.body as { items: Array<{ id: string }> }).items[0]?.id;
      if (orderId) {
        const tracking = await get(`/api/orders/${orderId}/tracking`, 'customer');
        if (tracking.status === 200) measurements.push(['GET tracking', tracking.ms]);
      }

      for (const [label, ms] of measurements) report(label, ms, INTERACTION_BUDGET_MS);
      const slow = measurements.filter(([, ms]) => ms > INTERACTION_BUDGET_MS);
      assert.deepEqual(
        slow.map(([label, ms]) => `${label} ${ms}ms`),
        [],
        `melebihi target ${INTERACTION_BUDGET_MS} ms`,
      );
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-NFT-02',
    'Latensi AI parsing pengeluaran ≤ 15 detik',
    async () => {
      const form = new FormData();
      form.set('input_text', 'beli sabun 2 botol 45rb');
      const response = await postForm('/api/finance/expenses/ai-parse', 'owner', form);
      expectStatus(response, 200, 'AI parse');
      report('POST ai-parse', response.ms, AI_BUDGET_MS);

      const draft = response.body as { status: string; warnings: string[] };
      if (draft.status === 'failed' && draft.warnings.includes('ai_unavailable')) {
        // Tanpa AI, endpoint harus tetap cepat dan memberi tahu pengguna.
        assert.ok(response.ms <= AI_BUDGET_MS, 'kegagalan AI tidak dilaporkan cepat');
        return;
      }
      assert.ok(
        response.ms <= AI_BUDGET_MS,
        `AI parsing ${response.ms} ms, melewati target ${AI_BUDGET_MS} ms`,
      );
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-NFT-03',
    'Kegagalan layanan ditangani tanpa 500 dan input tidak hilang',
    async () => {
      // 1. Endpoint dengan token tidak valid: 401 yang jelas.
      const badToken = await request('GET', '/api/orders', { token: 'token-palsu' });
      assert.equal(badToken.status, 401, `token palsu: ${badToken.status}`);

      // 2. Body bukan JSON: 400, bukan 500.
      const badJson = await request('POST', '/api/auth/login', {
        headers: { 'Content-Type': 'application/json' },
        body: undefined,
      });
      assert.equal(badJson.status, 400, `body kosong: ${badJson.status}`);

      // 3. Order untuk layanan yang tidak ada: 400 dengan pesan, bukan 500.
      const missingService = await post('/api/orders', 'customer', {
        items: [{ service_id: crypto.randomUUID(), shoe_brand: 'Nike', quantity: 1 }],
        pickup_address: 'Jl. Contoh No. 10, Malang',
        delivery_address: 'Jl. Contoh No. 10, Malang',
        promo_codes: [],
      });
      assert.equal(missingService.status, 400, `layanan tidak ada: ${missingService.status}`);

      // 4. Scan tanpa berkas: 4xx, bukan 500.
      const scan = await postForm('/api/scans', 'customer', new FormData());
      assert.ok(scan.status >= 400 && scan.status < 500, `scan tanpa berkas: ${scan.status}`);

      // 5. Payload webhook raksasa: 413.
      const huge = await request('POST', '/api/webhooks/midtrans', {
        body: { pad: 'x'.repeat(9_000) },
      });
      assert.equal(huge.status, 413, `payload raksasa: ${huge.status}`);

      // Tidak ada satu pun respons 5xx di atas.
      for (const response of [badToken, badJson, missingService, scan, huge]) {
        assert.ok(response.status < 500, `server error ${response.status}: ${response.text.slice(0, 160)}`);
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-NFT-04',
    'Compatibility lintas perangkat Android',
    () => {},
    { skip: 'Manual — uji di Android 11/13/15, catat di docs/qa/SCEN-15-16-checklist-manual.md' },
  );

  tc(
    'TC-NFT-05',
    'Penggunaan CPU/memory wajar selama sesi normal',
    () => {},
    { skip: 'Manual — pantau lewat Android Studio Profiler selama 10-15 menit' },
  );

  tc(
    'TC-NFT-06',
    'Rate limit endpoint tanpa autentikasi bekerja',
    async () => {
      // Batas 20 permintaan/menit per IP untuk /api/auth/*. Rate Limiting
      // Cloudflare dihitung per-colo dan bisa telat beberapa detik, jadi
      // percobaan dibuat sampai 40 kali sebelum menyimpulkan tidak aktif.
      const statuses: number[] = [];
      for (let index = 0; index < 40; index += 1) {
        const response = await request('POST', '/api/auth/login', {
          body: { email: aliasEmail('ratelimit'), password: 'salah' },
        });
        statuses.push(response.status);
        if (statuses.filter((status) => status === 429).length >= 3) break;
      }
      const limited = statuses.filter((status) => status === 429);
      assert.ok(
        limited.length > 0,
        `tidak ada 429 setelah ${statuses.length} percobaan — rate limit auth tidak aktif di lingkungan ini`,
      );

      // Batas di atas hanya untuk `/api/auth/*` (termasuk `/api/auth/me`).
      // Endpoint lain harus tetap melayani: buktikan lewat katalog publik.
      const stillWorks = await get('/api/services');
      expectStatus(stillWorks, 200, 'API lain tetap jalan setelah rate limit auth');
    },
    { skip: offline, timeout: 120_000 },
  );
});
