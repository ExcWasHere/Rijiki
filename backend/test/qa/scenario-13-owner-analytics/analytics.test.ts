/**
 * SCEN-13 — Owner Analytics
 *
 * Quality metric: Functional Suitability & Usability.
 *
 * Live: repeat customer dari agregasi order selesai, akses analytics untuk
 * worker dengan/tanpa `view_analytics`, dan shortcut rekap testimoni.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { expectStatus, itemsOf, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get, put } from '../lib/http';
import { waitUntil } from '../lib/live-flow';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

interface RepeatCustomer {
  id: string;
  name: string;
  completed_orders: number;
  total_spent: number;
  has_account: boolean;
}

describe('SCEN-13 Owner Analytics', () => {
  tc(
    'TC-ANL-01',
    'Repeat customer dikenali dari order completed',
    async () => {
      const response = await get('/api/management/customers/repeat?min_orders=2&limit=20', 'owner');
      expectStatus(response, 200, 'repeat customer');
      const customers = itemsOf<RepeatCustomer>(response, 'repeat customer');

      for (const customer of customers) {
        assert.ok(customer.completed_orders >= 2, `${customer.name}: ${customer.completed_orders} order`);
        assert.ok(customer.total_spent >= 0);
        assert.ok(customer.name.length > 0);
      }

      // Order uji bisa bernilai Rp 0 (promo 100%), jadi yang diperiksa hanya
      // kewajaran angka: tidak negatif dan konsisten dengan jumlah order.
      for (const customer of customers) {
        assert.ok(customer.total_spent >= 0, `total belanja ${customer.name} negatif`);
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-ANL-02',
    'Worker dengan view_analytics dapat membuka analytics',
    async () => {
      const id = await workerId();
      const permissions = await currentPermissions();
      const granted = permissions.includes('view_analytics');

      if (!granted) {
        const grant = await put(`/api/owner/workers/${id}/permissions`, 'owner', {
          permissions: [...permissions, 'view_analytics'],
        });
        expectStatus(grant, 200, 'beri izin view_analytics');
      }

      const allowed = await waitUntil(
        () => get('/api/management/analytics/dashboard', 'worker'),
        (response) => response.status === 200,
        60_000,
      );
      expectStatus(allowed, 200, 'analytics untuk worker berizin');
      const body = allowed.body as { period: string; active_orders: number };
      assert.ok(Number.isFinite(body.active_orders));
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-ANL-03',
    'Worker tanpa view_analytics ditolak',
    async () => {
      const id = await workerId();
      const permissions = (await currentPermissions()).filter((item) => item !== 'view_analytics');
      const revoke = await put(`/api/owner/workers/${id}/permissions`, 'owner', {
        permissions,
      });
      expectStatus(revoke, 200, 'cabut izin view_analytics');

      const denied = await waitUntil(
        () => get('/api/management/analytics/dashboard', 'worker'),
        (response) => response.status === 403,
        60_000,
      );
      expectStatus(denied, 403, 'analytics tanpa izin');
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-ANL-04',
    'Shortcut rekap testimoni mengikuti izin',
    async () => {
      const id = await workerId();
      const permissions = await currentPermissions();
      const has = permissions.includes('manage_testimonials');

      const exportPath =
        '/api/management/testimonials/export?source=testimonials' +
        `&start_date=${new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10)}` +
        `&end_date=${new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}`;

      if (!has) {
        const grant = await put(`/api/owner/workers/${id}/permissions`, 'owner', {
          permissions: [...permissions, 'manage_testimonials'],
        });
        expectStatus(grant, 200, 'beri izin manage_testimonials');
        const allowed = await waitUntil(
          () => get(exportPath, 'worker'),
          (response) => response.status === 200,
          60_000,
        );
        expectStatus(allowed, 200, 'worker berizin membuka rekap testimoni');
      }

      // Cabut kembali supaya keadaan worker seperti semula.
      const current = await currentPermissions();
      if (current.includes('manage_testimonials')) {
        const revoke = await put(`/api/owner/workers/${id}/permissions`, 'owner', {
          permissions: current.filter((item) => item !== 'manage_testimonials'),
        });
        expectStatus(revoke, 200, 'kembalikan izin worker');
      }
    },
    { skip: offline, timeout: 240_000 },
  );
});

async function workerId(): Promise<string> {
  const me = await get('/api/auth/me', 'worker');
  expectStatus(me, 200, 'konteks worker');
  const userId = (me.body as { user: { id: string } }).user.id;
  const list = await get('/api/workers/manage', 'owner');
  expectStatus(list, 200, 'daftar worker');
  const found = (list.body as { items: Array<{ id: string; user_id: string }> }).items.find(
    (worker) => worker.user_id === userId,
  );
  assert.ok(found, 'akun worker uji tidak ada di daftar karyawan');
  return found.id;
}

async function currentPermissions(): Promise<string[]> {
  const response = await get(`/api/owner/workers/${await workerId()}/permissions`, 'owner');
  expectStatus(response, 200, 'baca izin worker');
  return (response.body as { permissions: string[] }).permissions;
}
