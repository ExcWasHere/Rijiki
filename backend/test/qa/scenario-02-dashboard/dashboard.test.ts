/**
 * SCEN-02 — Customer & Owner Dashboard
 *
 * Quality metric: Functional Suitability & Usability.
 *
 * Yang diuji di sini adalah data yang menyusun dashboard tiap role, bukan
 * tampilan Flutter-nya (UI diuji manual di SCEN-15): endpoint ringkasan,
 * testimoni featured, repeat customer, dan menu manajemen sesuai izin worker.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { expectStatus, itemsOf, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get } from '../lib/http';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

interface DashboardSummary {
  period: string;
  income: number;
  expense: number;
  previous_income: number;
  active_orders: number;
  series: Array<{ label: string; amount: number }>;
}

describe('SCEN-02 Customer & Owner Dashboard', () => {
  tc(
    'TC-DASH-01',
    'Customer dashboard memuat layanan, event, dan order aktif',
    async () => {
      const services = itemsOf<{ id: string; name: string; base_price: number }>(
        await get('/api/services'),
        'katalog layanan',
      );
      assert.ok(services.length > 0, 'katalog layanan kosong — beranda customer akan kosong');

      const events = await get('/api/events', 'customer');
      expectStatus(events, 200, 'event customer');
      assert.ok(Array.isArray((events.body as { items?: unknown[] }).items));

      const orders = await get('/api/orders?limit=5', 'customer');
      expectStatus(orders, 200, 'order customer');
      const orderItems = itemsOf<{ status: string }>(orders, 'order customer');
      for (const order of orderItems) {
        assert.ok(order.status.length > 0, 'order tanpa status');
      }
    },
    { skip: offline },
  );

  tc(
    'TC-DASH-02',
    'Hanya testimoni featured yang tampil di home customer',
    async () => {
      const response = await get('/api/testimonials/featured', 'customer');
      expectStatus(response, 200, 'testimoni featured');
      const items = itemsOf<{ id: string; customer_name: string; rating_value: number; photo_url: string | null }>(
        response,
        'testimoni featured',
      );
      for (const item of items) {
        assert.ok(item.rating_value >= 1 && item.rating_value <= 5, 'rating di luar 1..5');
        // Nama disamarkan: minimal ada inisial, bukan nama lengkap mentah.
        assert.ok(item.customer_name.length > 0, 'nama customer kosong');
      }

      // Panel staf menandai featured; daftar publik tidak boleh memuat yang
      // tidak ditandai. Bandingkan id-nya dengan daftar staf bila ada.
      const managed = await get('/api/management/testimonials?featured=false&limit=50', 'owner');
      if (managed.status === 200) {
        const notFeatured = itemsOf<{ id: string }>(managed, 'testimoni non-featured');
        const featuredIds = new Set(items.map((item) => item.id));
        for (const item of notFeatured) {
          assert.ok(
            !featuredIds.has(item.id),
            `testimoni ${item.id} tidak featured tetapi muncul di daftar publik`,
          );
        }
      }
    },
    { skip: offline },
  );

  tc(
    'TC-DASH-03',
    'Owner dashboard menampilkan repeat customer',
    async () => {
      const summary = await get('/api/management/analytics/dashboard?period=month', 'owner');
      expectStatus(summary, 200, 'ringkasan dashboard owner');
      const body = summary.body as DashboardSummary;
      assert.equal(body.period, 'month');
      assert.equal(typeof body.income, 'number');
      assert.equal(typeof body.active_orders, 'number');
      assert.ok(Array.isArray(body.series), 'series grafik tidak ada');

      const recent = await get('/api/management/analytics/recent-orders?limit=5', 'owner');
      expectStatus(recent, 200, 'order terbaru');
      for (const order of itemsOf<{ order_number: string; total: number }>(recent, 'order terbaru')) {
        assert.ok(order.order_number.length > 0);
        assert.ok(order.total >= 0);
      }

      const repeat = await get('/api/management/customers/repeat?min_orders=2&limit=20', 'owner');
      expectStatus(repeat, 200, 'repeat customer');
      for (const customer of itemsOf<{ completed_orders: number; total_spent: number }>(
        repeat,
        'repeat customer',
      )) {
        assert.ok(
          customer.completed_orders >= 2,
          `repeat customer ${customer.completed_orders} order, seharusnya >= 2`,
        );
        assert.ok(customer.total_spent >= 0);
      }
    },
    { skip: offline },
  );

  tc(
    'TC-DASH-04',
    'Menu manajemen worker mengikuti izin yang aktif',
    async () => {
      const me = await get('/api/auth/me', 'worker');
      expectStatus(me, 200, 'konteks worker');
      const permissions = (me.body as { permissions: string[] }).permissions;

      const finance = await get('/api/finance/summary', 'worker');
      const analytics = await get('/api/management/analytics/dashboard', 'worker');
      const cmsEvents = await get('/api/management/events', 'worker');

      const cases: Array<[string, number, string]> = [
        ['manage_finance', finance.status, 'finance'],
        ['view_analytics', analytics.status, 'analytics'],
        ['manage_cms_events', cmsEvents.status, 'CMS event'],
      ];
      for (const [permission, status, label] of cases) {
        const has = permissions.includes(permission);
        assert.equal(
          status,
          has ? 200 : 403,
          `${label}: worker ${has ? 'punya' : 'tidak punya'} ${permission}, endpoint menjawab ${status}`,
        );
      }
    },
    { skip: offline },
  );
});
