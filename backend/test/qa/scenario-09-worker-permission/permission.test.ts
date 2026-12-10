/**
 * SCEN-09 — Worker Management & Delegated Permission
 *
 * Quality metric: Security & Functional Suitability.
 *
 * Live: owner membuat worker, memberi/mencabut izin, dan worker hanya
 * memperoleh akses selama izinnya aktif. Karena cache konteks auth berumur
 * 30 detik, pencabutan izin diverifikasi dengan menunggu sampai berlaku.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { expectError, expectStatus, tc } from '../lib/assert';
import { aliasEmail, config } from '../lib/config';
import { get, patch, post, put } from '../lib/http';
import { waitUntil } from '../lib/live-flow';
import { parseBody, permissionPayloadSchema, workerSchema } from '../lib/parse';
import { remember } from '../lib/state';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

const PERMISSION = 'manage_finance';

function todayWib(): string {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
}

describe('SCEN-09 Worker Management & Delegated Permission', () => {
  tc(
    'TC-PERM-01',
    'Owner menambahkan worker tanpa registrasi mandiri',
    async () => {
      const stamp = String(Date.now()).slice(-8);
      const payload = {
        full_name: 'Andi QA',
        email: aliasEmail(`worker${stamp}`),
        phone_number: '081234567890',
        employee_code: `QA-${stamp}`,
        division: 'Cleaning',
        join_date: todayWib(),
        password: '12345678',
      };

      const response = await post('/api/workers', 'owner', payload);
      assert.equal(response.status, 201, `buat worker: ${response.text.slice(0, 240)}`);
      const worker = parseBody(response, workerSchema, 'POST /api/workers');
      assert.equal(worker.email, payload.email);
      assert.equal(worker.employee_code, payload.employee_code);
      assert.equal(worker.is_active, true);
      remember('qaWorkerId', worker.id);

      // Worker baru bisa login dengan password yang diberikan owner.
      const login = await post('/api/auth/login', undefined, {
        email: payload.email,
        password: payload.password,
      });
      expectStatus(login, 200, 'login worker baru');

      // Bersihkan: nonaktifkan supaya tidak menumpuk di daftar karyawan aktif.
      const deactivated = await patch(`/api/workers/${worker.id}`, 'owner', { is_active: false });
      if (deactivated.status === 200) {
        remember('qaWorkerId', null);
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-PERM-02',
    'Owner memberi izin dan akses langsung berlaku',
    async () => {
      const before = await get('/api/finance/summary', 'worker');
      const alreadyHas = before.status === 200;

      if (!alreadyHas) {
        const grant = await put(
          `/api/owner/workers/${await workerId()}/permissions`,
          'owner',
          { permissions: [...(await currentPermissions()), PERMISSION] },
        );
        expectStatus(grant, 200, 'beri izin manage_finance');
        const payload = parseBody(grant, permissionPayloadSchema, 'PUT permissions');
        assert.ok(payload.permissions.includes(PERMISSION), 'izin tidak tercatat');

        // Cache auth 30 detik: tunggu sampai izin berlaku pada request berikutnya.
        const allowed = await waitUntil(
          () => get('/api/finance/summary', 'worker'),
          (response) => response.status === 200,
          60_000,
        );
        expectStatus(allowed, 200, 'akses finance setelah izin diberikan');
      }

      remember('qaFinanceWasGranted', alreadyHas ? 'false' : 'true');
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-PERM-03',
    'Owner mencabut izin dan akses dicabut',
    async () => {
      const id = await workerId();
      const remaining = (await currentPermissions()).filter((item) => item !== PERMISSION);
      const revoke = await put(`/api/owner/workers/${id}/permissions`, 'owner', {
        permissions: remaining,
      });
      expectStatus(revoke, 200, 'cabut izin manage_finance');
      const payload = parseBody(revoke, permissionPayloadSchema, 'PUT permissions (revoke)');
      assert.ok(!payload.permissions.includes(PERMISSION), 'izin masih tercatat setelah dicabut');

      const denied = await waitUntil(
        () => get('/api/finance/summary', 'worker'),
        (response) => response.status === 403,
        60_000,
      );
      expectError(denied, 403, 'forbidden', 'akses finance setelah dicabut');
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-PERM-04',
    'Worker tanpa izin ditolak backend pada fitur terbatas',
    async () => {
      const targets: Array<[string, string]> = [
        ['/api/finance/summary', 'manage_finance'],
        ['/api/management/analytics/dashboard', 'view_analytics'],
        ['/api/management/merchandise', 'manage_cms_merchandise'],
        ['/api/management/points/redemptions', 'manage_points'],
      ];
      const me = await get('/api/auth/me', 'worker');
      expectStatus(me, 200, 'konteks worker');
      const permissions = (me.body as { permissions: string[] }).permissions;

      for (const [path, permission] of targets) {
        if (permissions.includes(permission)) continue; // diuji di TC lain
        const response = await get(path, 'worker');
        assert.equal(
          response.status,
          403,
          `${path} tanpa ${permission} menjawab ${response.status}: ${response.text.slice(0, 160)}`,
        );
        assert.equal((response.body as { error?: { code?: string } }).error?.code, 'forbidden');
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-PERM-05',
    'Worker tidak bisa memberi atau mencabut izin',
    async () => {
      const id = await workerId();
      const attempt = await put(`/api/owner/workers/${id}/permissions`, 'worker', {
        permissions: [PERMISSION],
      });
      expectError(attempt, 403, 'forbidden', 'worker mengubah izin');

      const read = await get(`/api/owner/workers/${id}/permissions`, 'worker');
      expectError(read, 403, 'forbidden', 'worker membaca izin worker lain');

      // Pastikan izin tidak berubah.
      const after = await get(`/api/owner/workers/${id}/permissions`, 'owner');
      expectStatus(after, 200, 'izin setelah percobaan worker');
      const payload = parseBody(after, permissionPayloadSchema, 'GET permissions');
      assert.ok(!payload.permissions.includes(PERMISSION), 'izin berubah oleh worker');
    },
    { skip: offline, timeout: 120_000 },
  );
});

/** `worker_profiles.id` akun worker uji (bukan worker baru). */
async function workerId(): Promise<string> {
  const me = await get('/api/auth/me', 'worker');
  expectStatus(me, 200, 'konteks worker');
  const userId = (me.body as { user: { id: string } }).user.id;

  const list = await get('/api/workers/manage', 'owner');
  expectStatus(list, 200, 'daftar worker');
  const workers = (list.body as { items: Array<{ id: string; user_id: string }> }).items;
  const found = workers.find((worker) => worker.user_id === userId);
  assert.ok(found, 'akun worker uji tidak ada di daftar karyawan');
  return found.id;
}

async function currentPermissions(): Promise<string[]> {
  const id = await workerId();
  const response = await get(`/api/owner/workers/${id}/permissions`, 'owner');
  expectStatus(response, 200, 'baca izin worker');
  return parseBody(response, permissionPayloadSchema, 'GET permissions').permissions;
}
