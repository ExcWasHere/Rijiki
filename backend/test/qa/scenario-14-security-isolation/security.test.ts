/**
 * SCEN-14 — Role-Based Access & Data Isolation
 *
 * Quality Metric: Security.
 *
 * Offline: aturan isolasi data (siapa boleh melihat order apa, siapa boleh
 * membaca folder privat) diuji pada fungsi murni `canViewOrder` dan
 * `canReadPrivate` — tanpa jaringan.
 * Live: matriks role x endpoint, order milik customer lain, dan akses setelah
 * logout.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { canViewOrder } from '../../../src/modules/orders/orders.access';
import { canReadPrivate } from '../../../src/modules/media/media.policy';
import type { OrderRow } from '../../../src/modules/orders/orders.types';
import { expectError, expectStatus, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get, request } from '../lib/http';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

const orderRow = {
  id: 'order-1',
  status: 'order',
  channel: 'customer_app',
  delivery_method: 'delivery',
  payment_status: 'unpaid',
  assigned_worker_id: null,
  customer_id: 'customer-a',
} as unknown as OrderRow;

describe('SCEN-14 Role-Based Access & Data Isolation', () => {
  tc('TC-SEC-01', 'Aturan scope order memisahkan data antar peran', () => {
    const customerA = {
      scope: { kind: 'customer', customerProfileId: 'customer-a' },
      viewer: { role: 'customer', manageAll: false, workerProfileId: null },
    } as never;
    const customerB = {
      scope: { kind: 'customer', customerProfileId: 'customer-b' },
      viewer: { role: 'customer', manageAll: false, workerProfileId: null },
    } as never;
    const worker = {
      scope: { kind: 'worker', workerProfileId: 'worker-1' },
      viewer: { role: 'worker', manageAll: false, workerProfileId: 'worker-1' },
    } as never;
    const owner = {
      scope: { kind: 'all' },
      viewer: { role: 'owner', manageAll: true, workerProfileId: null },
    } as never;

    assert.equal(canViewOrder(orderRow, customerA), true, 'pemilik harus bisa melihat');
    assert.equal(canViewOrder(orderRow, customerB), false, 'customer lain tidak boleh');
    assert.equal(canViewOrder(orderRow, worker), true, 'order belum diambil boleh dilihat worker');
    assert.equal(
      canViewOrder({ ...orderRow, status: 'cleaning' } as OrderRow, worker),
      false,
      'worker tidak boleh melihat order customer lain yang sedang dikerjakan',
    );
    assert.equal(canViewOrder(orderRow, owner), true);
  });

  tc('TC-SEC-06', 'Folder privat menolak folder tak dikenal dan pemilik yang salah', async () => {
    const customer = {
      user: { id: 'user-1', role: 'customer' },
      permissions: [],
      ownerBypass: false,
    } as never;
    const worker = {
      user: { id: 'user-2', role: 'worker' },
      permissions: [],
      ownerBypass: false,
    } as never;
    const owner = {
      user: { id: 'user-3', role: 'owner' },
      permissions: [],
      ownerBypass: true,
    } as never;
    const env = {} as never;

    assert.equal(await canReadPrivate(env, customer, 'scans/user-1/scan.jpg'), true);
    assert.equal(await canReadPrivate(env, customer, 'scans/user-9/scan.jpg'), false);
    assert.equal(await canReadPrivate(env, worker, 'receipts/user-2/nota.jpg'), false);
    assert.equal(await canReadPrivate(env, customer, 'receipts/user-2/nota.jpg'), false);
    assert.equal(await canReadPrivate(env, customer, 'folder-baru/rahasia.jpg'), false);
    assert.equal(await canReadPrivate(env, owner, 'folder-baru/rahasia.jpg'), true, 'owner lolos semua');
  });

  tc(
    'TC-SEC-01b',
    'Customer tidak bisa membuka endpoint manajemen',
    async () => {
      const targets = [
        '/api/finance/summary',
        '/api/workers/manage',
        '/api/management/merchandise',
        '/api/management/analytics/dashboard',
        '/api/management/testimonials',
        '/api/owner/workers/00000000-0000-0000-0000-000000000000/permissions',
      ];
      for (const path of targets) {
        const response = await get(path, 'customer');
        assert.equal(
          response.status,
          403,
          `customer membuka ${path}: ${response.status} ${response.text.slice(0, 140)}`,
        );
      }
    },
    { skip: offline },
  );

  tc(
    'TC-SEC-02',
    'Worker tanpa manage_finance ditolak dari finance',
    async () => {
      const me = await get('/api/auth/me', 'worker');
      expectStatus(me, 200, 'konteks worker');
      const permissions = (me.body as { permissions: string[] }).permissions;
      if (permissions.includes('manage_finance')) return; // diuji di TC-PERM-03

      const response = await get('/api/finance/summary', 'worker');
      expectError(response, 403, 'forbidden', 'finance tanpa izin');
    },
    { skip: offline },
  );

  tc(
    'TC-SEC-03',
    'Worker dengan manage_finance dapat mengakses finance',
    async () => {
      const me = await get('/api/auth/me', 'worker');
      const permissions = (me.body as { permissions: string[] }).permissions;
      if (!permissions.includes('manage_finance')) return; // alur grant diuji di TC-PERM-02

      const response = await get('/api/finance/summary', 'worker');
      expectStatus(response, 200, 'finance untuk worker berizin');
    },
    { skip: offline },
  );

  tc(
    'TC-SEC-04',
    'Customer tidak bisa membuka order milik customer lain',
    async () => {
      // Order milik akun owner (bukan customer) tidak terlihat dari akun customer.
      const ownerOrders = await get('/api/orders?limit=5', 'owner');
      expectStatus(ownerOrders, 200, 'daftar order owner');
      const candidate = (
        ownerOrders.body as { items: Array<{ id: string; customer_name: string | null }> }
      ).items.find((order) => order.customer_name !== null);
      if (!candidate) return;

      const response = await get(`/api/orders/${candidate.id}`, 'customer');
      const me = await get('/api/auth/me', 'customer');
      const myName = (me.body as { user: { full_name: string | null } }).user.full_name;
      if (candidate.customer_name === myName) return; // order milik customer uji sendiri

      assert.equal(
        response.status,
        404,
        `order customer lain terbuka untuk customer: ${response.status}`,
      );
      assert.equal((response.body as { error?: { code?: string } }).error?.code, 'order_not_found');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-SEC-05',
    'Akses setelah logout ditolak',
    async () => {
      const login = await request('POST', '/api/auth/login', { body: config.customer });
      expectStatus(login, 200, 'login customer');
      const accessToken = (login.body as { access_token: string }).access_token;

      const before = await request('GET', '/api/orders?limit=1', { token: accessToken });
      expectStatus(before, 200, 'akses sebelum logout');

      const logout = await request('POST', '/api/auth/logout', { token: accessToken });
      expectStatus(logout, 200, 'logout');

      const after = await request('GET', '/api/orders?limit=1', { token: accessToken });
      assert.equal(after.status, 401, `akses setelah logout: ${after.status}`);
    },
    { skip: offline },
  );

  tc(
    'TC-SEC-06b',
    'Objek privat tidak dapat diakses tanpa token',
    async () => {
      const response = await request('GET', '/api/media/private/scans/any/scan.jpg');
      expectError(response, 401, 'unauthorized', 'objek privat tanpa token');

      const receipts = await get('/api/media/private/receipts/any/nota.jpg', 'customer');
      assert.equal(receipts.status, 403, `customer membaca nota keuangan: ${receipts.status}`);
    },
    { skip: offline },
  );
});
