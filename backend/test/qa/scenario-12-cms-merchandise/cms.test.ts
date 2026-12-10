/**
 * SCEN-12 — CMS Content & Merchandise
 *
 * Quality metric: Functional Suitability & Security.
 *
 * Live: user berizin mengelola layanan/event/promo/merchandise, worker tanpa
 * izin CMS ditolak, dan customer melihat katalog merchandise tanpa alur
 * checkout (merchandise bukan bagian MVP penjualan).
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { z } from 'zod';
import { expectError, expectStatus, itemsOf, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get, patch, post } from '../lib/http';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

const serviceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  base_price: z.number(),
  is_active: z.boolean(),
});

const eventSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  is_published: z.boolean(),
  event_type: z.string(),
});

const promoIdSchema = z.object({ id: z.string().uuid(), code: z.string() });

const merchandiseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  price: z.number(),
  stock_quantity: z.number().nullable(),
  is_active: z.boolean(),
});

function dateWib(offsetDays = 0): string {
  return new Date(Date.now() + 7 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

describe('SCEN-12 CMS Content & Merchandise', () => {
  tc(
    'TC-CMS-01',
    'Layanan/pricelist dapat dibuat dan tampil di katalog',
    async () => {
      const stamp = String(Date.now()).slice(-6);
      const created = await post('/api/services', 'owner', {
        name: `QA Deep Cleaning ${stamp}`,
        category: 'cuci_sepatu',
        base_price: 75_000,
        description: 'Layanan uji QA',
        estimated_duration_minutes: 60,
        is_active: true,
      });
      expectStatus(created, 201, 'buat layanan');
      const service = serviceSchema.parse(created.body);
      assert.equal(service.base_price, 75_000);
      assert.equal(service.is_active, true);

      const catalog = await get('/api/services');
      expectStatus(catalog, 200, 'katalog customer');
      const names = itemsOf<{ name: string }>(catalog, 'katalog').map((item) => item.name);
      assert.ok(names.includes(service.name), 'layanan baru tidak muncul di katalog customer');

      // Nonaktifkan lagi: katalog customer tidak boleh memuat layanan nonaktif.
      const updated = await patch(`/api/services/${service.id}`, 'owner', { is_active: false });
      expectStatus(updated, 200, 'nonaktifkan layanan');
      const after = await get('/api/services');
      const afterNames = itemsOf<{ name: string }>(after, 'katalog').map((item) => item.name);
      assert.ok(!afterNames.includes(service.name), 'layanan nonaktif masih tampil di katalog');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-CMS-02',
    'Event dapat dibuat dan mengikuti status publish',
    async () => {
      const stamp = String(Date.now()).slice(-6);
      const created = await post('/api/management/events', 'owner', {
        title: `QA Weekend Promo ${stamp}`,
        event_type: 'announcement',
        description: 'Event uji QA',
        start_date: dateWib(0),
        end_date: dateWib(7),
        is_published: true,
      });
      expectStatus(created, 201, 'buat event');
      const event = eventSchema.parse(created.body);
      assert.equal(event.is_published, true);

      const customerEvents = await get('/api/events', 'customer');
      const titles = itemsOf<{ title: string }>(customerEvents, 'event customer').map((item) => item.title);
      assert.ok(titles.includes(event.title), 'event terbit tidak tampil untuk customer');

      // Sembunyikan: tidak lagi muncul di sisi customer.
      const hidden = await patch(`/api/management/events/${event.id}`, 'owner', {
        is_published: false,
      });
      expectStatus(hidden, 200, 'sembunyikan event');
      const after = await get('/api/events', 'customer');
      const afterTitles = itemsOf<{ title: string }>(after, 'event customer').map((item) => item.title);
      assert.ok(!afterTitles.includes(event.title), 'event tersembunyi masih tampil');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-CMS-03',
    'Promo dapat dibuat dan dipakai sesuai periode',
    async () => {
      const stamp = String(Date.now()).slice(-6);
      const created = await post('/api/promos', 'owner', {
        code: `QAPRM${stamp}`,
        title: 'QA Promo 10%',
        discount_type: 'percentage',
        discount_value: 10,
        start_date: dateWib(0),
        end_date: dateWib(7),
        is_active: true,
        applies_to: 'subtotal',
      });
      expectStatus(created, 201, 'buat promo');
      const promo = promoIdSchema.parse(created.body);

      const quote = await post('/api/orders/quote', 'customer', {
        items: [],
        promo_codes: [promo.code],
      });
      // Keranjang kosong ditolak promo; yang penting promo dikenali (bukan
      // "kode tidak ditemukan").
      if (quote.status === 400) {
        const message = (quote.body as { error?: { message?: string } }).error?.message ?? '';
        assert.ok(
          !/tidak ditemukan/i.test(message),
          `promo aktif tidak dikenali: ${message}`,
        );
      }

      const deactivated = await patch(`/api/promos/${promo.id}`, 'owner', { is_active: false });
      expectStatus(deactivated, 200, 'nonaktifkan promo');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-CMS-04',
    'Merchandise dapat dibuat dan tampil di katalog',
    async () => {
      const stamp = String(Date.now()).slice(-6);
      const created = await post('/api/management/merchandise', 'owner', {
        name: `Sikat Sepatu Premium ${stamp}`,
        price: 35_000,
        points_cost: 50,
        stock_quantity: 20,
        is_active: true,
      });
      expectStatus(created, 201, 'buat merchandise');
      const item = merchandiseSchema.parse(created.body);
      assert.equal(item.price, 35_000);
      assert.equal(item.stock_quantity, 20);

      const rewards = await get('/api/points/rewards', 'customer');
      expectStatus(rewards, 200, 'katalog reward customer');
      const names = itemsOf<{ name: string }>(rewards, 'reward').map((reward) => reward.name);
      assert.ok(names.includes(item.name), 'merchandise baru tidak tampil di katalog customer');

      const deactivated = await patch(`/api/management/merchandise/${item.id}`, 'owner', {
        is_active: false,
      });
      expectStatus(deactivated, 200, 'nonaktifkan merchandise');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-CMS-05',
    'Worker tanpa izin CMS ditolak backend',
    async () => {
      const me = await get('/api/auth/me', 'worker');
      expectStatus(me, 200, 'konteks worker');
      const permissions = (me.body as { permissions: string[] }).permissions;

      const checks: Array<[string, string, string]> = [
        ['GET', '/api/management/merchandise', 'manage_cms_merchandise'],
        ['POST', '/api/services', 'manage_cms_services'],
        ['POST', '/api/management/merchandise', 'manage_cms_merchandise'],
      ];
      for (const [method, path, permission] of checks) {
        if (permissions.includes(permission)) continue;
        const response =
          method === 'GET' ? await get(path, 'worker') : await post(path, 'worker', {});
        assert.equal(response.status, 403, `${method} ${path} tanpa ${permission}: ${response.status}`);
      }
    },
    { skip: offline, timeout: 60_000 },
  );

  tc(
    'TC-CMS-06',
    'Customer melihat merchandise sebagai katalog, bukan checkout',
    async () => {
      const rewards = await get('/api/points/rewards', 'customer');
      expectStatus(rewards, 200, 'katalog merchandise customer');
      for (const reward of itemsOf<{ points_cost: number; in_stock: boolean }>(rewards, 'reward')) {
        assert.ok(reward.points_cost > 0, 'reward tanpa harga poin');
        assert.equal(typeof reward.in_stock, 'boolean');
      }

      // Tidak ada endpoint pembelian merchandise dengan uang.
      const checkout = await post('/api/orders', 'customer', {
        items: [{ service_id: crypto.randomUUID(), shoe_brand: 'Merchandise', quantity: 1 }],
        pickup_address: 'Jl. Contoh No. 10, Malang',
        delivery_address: 'Jl. Contoh No. 10, Malang',
        promo_codes: [],
      });
      expectError(checkout, 400, 'service_unavailable', 'order merchandise sebagai layanan');
    },
    { skip: offline, timeout: 60_000 },
  );
});
