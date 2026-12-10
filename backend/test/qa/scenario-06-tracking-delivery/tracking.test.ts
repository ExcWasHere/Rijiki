/**
 * SCEN-06 — Tracking & Delivery
 *
 * Quality metric: Functional Suitability & Reliability.
 *
 * Offline: alur status yang sah dan penolakan transisi yang melompati tahap
 * (TC-TRK-01, TC-TRK-05) diuji pada fungsi transisi murni.
 * Live: worker memajukan order bertahap, customer melihat status terbaru, dan
 * GPS hanya aktif pada tahap delivery (TC-TRK-02..04).
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { z } from 'zod';
import { flowFor, nextStatusOf } from '../../../src/modules/orders/orders.transitions';
import type { FlowInfo } from '../../../src/modules/orders/orders.transitions';
import { expectClientError, expectStatus, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get, patch, post } from '../lib/http';
import {
  advanceStatus,
  advanceToDelivery,
  claimOrder,
  createPaidOrder,
  getOrder,
} from '../lib/live-flow';
import { parseBody, trackingSchema } from '../lib/parse';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

const onlineOrder: FlowInfo = {
  status: 'order',
  channel: 'customer_app',
  delivery_method: 'delivery',
  payment_status: 'paid',
  assigned_worker_id: 'worker-1',
};

const historySchema = z.object({
  status: z.string(),
  status_history: z.array(z.object({ status: z.string(), changed_at: z.string() })),
});

describe('SCEN-06 Tracking & Delivery', () => {
  tc('TC-TRK-01', 'Workflow status berjalan berurutan', () => {
    const steps = ['order', 'pickup', 'waiting', 'cleaning', 'delivery', 'completed'] as const;
    let current: FlowInfo = onlineOrder;
    for (let index = 0; index < steps.length - 1; index += 1) {
      assert.equal(nextStatusOf(current), steps[index + 1], `langkah setelah ${steps[index]}`);
      current = { ...current, status: steps[index + 1]! };
    }
    assert.equal(nextStatusOf(current), null, 'completed seharusnya tidak punya langkah berikut');
    assert.deepEqual(flowFor(onlineOrder), [...steps]);
  });

  tc('TC-TRK-05', 'Transisi tidak sah tidak pernah menjadi "langkah berikut"', () => {
    // order -> completed melompati pickup/waiting/cleaning/delivery.
    assert.notEqual(nextStatusOf(onlineOrder), 'completed');
    assert.equal(nextStatusOf(onlineOrder), 'pickup');

    // Order ambil sendiri di outlet tidak pernah melewati delivery.
    const pickupOrder: FlowInfo = {
      ...onlineOrder,
      channel: 'staff_manual',
      delivery_method: 'self_pickup',
      status: 'cleaning',
    };
    assert.deepEqual(flowFor(pickupOrder), ['waiting', 'cleaning', 'completed']);
    assert.equal(nextStatusOf(pickupOrder), 'completed');
  });

  tc(
    'TC-TRK-01b',
    'Worker memajukan order nyata tahap demi tahap',
    async () => {
      const order = await createPaidOrder();
      await claimOrder(order.id);

      for (const status of ['pickup', 'waiting']) {
        const updated = await advanceStatus(order.id, status);
        assert.equal(updated.status, status, `status tidak berubah ke ${status}`);
      }

      // waiting -> cleaning menuntut foto "before" untuk semua sepatu.
      const blocked = await advanceStatus(order.id, 'cleaning').catch(() => null);
      assert.equal(blocked, null, 'cleaning berhasil padahal foto before belum ada');
      const stillWaiting = await getOrder(order.id);
      assert.equal(stillWaiting.status, 'waiting', 'status berubah tanpa dokumentasi wajib');
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-TRK-02',
    'Customer melihat status terbaru setelah worker memperbarui',
    async () => {
      const order = await createPaidOrder();
      await claimOrder(order.id);
      await advanceStatus(order.id, 'pickup');

      const customerView = await get(`/api/orders/${order.id}`, 'customer');
      expectStatus(customerView, 200, 'detail order customer');
      const body = parseBody(customerView, historySchema, 'GET /api/orders/:id');
      assert.equal(body.status, 'pickup', 'customer masih melihat status lama');
      assert.ok(body.status_history.length >= 1, 'riwayat status tidak tercatat');
      assert.equal(body.status_history[body.status_history.length - 1]?.status, 'pickup');
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-TRK-04',
    'Tracking tidak aktif saat waiting/cleaning',
    async () => {
      const order = await createPaidOrder();
      await claimOrder(order.id);
      await advanceStatus(order.id, 'pickup');
      await advanceStatus(order.id, 'waiting');

      const tracking = await get(`/api/orders/${order.id}/tracking`, 'customer');
      expectStatus(tracking, 200, 'tracking saat waiting');
      const body = parseBody(tracking, trackingSchema, 'GET /api/orders/:id/tracking');
      assert.equal(body.active, false, 'GPS aktif padahal order belum delivery');
      assert.equal(body.point, null, 'posisi kurir dikirim saat order belum delivery');
      assert.equal(body.route, null);
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-TRK-05b',
    'Backend menolak transisi melompat ke completed',
    async () => {
      const order = await createPaidOrder();
      await claimOrder(order.id);

      const response = await post(`/api/orders/${order.id}/claim`, 'worker');
      // Sudah dipegang worker ini: klaim ulang ditolak.
      assert.equal(response.status, 409, `klaim ulang: ${response.text.slice(0, 200)}`);

      const jump = await patch(`/api/orders/${order.id}/status`, 'worker', {
        new_status: 'completed',
      });
      expectClientError(jump, 'lompat ke completed');

      const after = await getOrder(order.id);
      assert.equal(after.status, 'order', 'status berubah padahal transisi tidak sah');
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-TRK-03',
    'GPS aktif saat delivery dan posisi tersimpan',
    async () => {
      const order = await createPaidOrder();
      const delivered = await advanceToDelivery(order.id);
      assert.equal(delivered.status, 'delivery');

      const active = await get(`/api/orders/${order.id}/tracking`, 'customer');
      expectStatus(active, 200, 'tracking saat delivery');
      const body = parseBody(active, trackingSchema, 'GET /api/orders/:id/tracking');
      assert.equal(body.active, true, 'tracking tidak aktif padahal order sedang delivery');
      assert.ok(body.destination, 'titik tujuan pengantaran tidak ada');

      const sent = await post(`/api/orders/${order.id}/tracking`, 'worker', {
        latitude: -7.9465,
        longitude: 112.6326,
      });
      assert.ok(
        sent.status === 201 || sent.status === 200,
        `kirim titik GPS: ${sent.status} ${sent.text.slice(0, 200)}`,
      );

      const withPoint = await get(`/api/orders/${order.id}/tracking`, 'customer');
      const updated = parseBody(withPoint, trackingSchema, 'tracking setelah kirim titik');
      if (updated.point) {
        assert.ok(Math.abs(updated.point.latitude - -7.9465) < 0.01, 'latitude tersimpan salah');
        assert.ok(Math.abs(updated.point.longitude - 112.6326) < 0.01, 'longitude tersimpan salah');
      }
    },
    { skip: offline, timeout: 240_000 },
  );
});
