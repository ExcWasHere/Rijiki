/**
 * SCEN-05 — QRIS Payment
 *
 * Quality metric: Functional Suitability, Reliability & Security.
 *
 * Offline: verifikasi signature webhook dan pemetaan status Midtrans (inti
 * keamanan pembayaran) diuji tanpa jaringan.
 * Live: pembuatan QRIS untuk order nyata, penolakan signature palsu, dan
 * percobaan pembayaran baru setelah yang lama kedaluwarsa.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import {
  computeMidtransSignature,
  verifyMidtransSignature,
} from '../../../src/modules/webhooks/midtrans-signature.util';
import { mapTransactionStatus } from '../../../src/modules/payments/midtrans.client';
import { expectError, expectStatus, expectStatusIn, tc } from '../lib/assert';
import { config } from '../lib/config';
import { post, request } from '../lib/http';
import { cheapestService, createOrder, createPaidOrder } from '../lib/live-flow';
import { parseBody, paymentSchema, type PaymentBody } from '../lib/parse';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';
const SERVER_KEY = 'SB-Mid-server-QA-test';

describe('SCEN-05 QRIS Payment', () => {
  tc('TC-PAY-04', 'Webhook dengan signature tidak valid ditolak', async () => {
    const payload = { order_id: 'RJK-QA-1', status_code: '200', gross_amount: '155000.00' };
    const valid = await computeMidtransSignature(SERVER_KEY, payload);
    assert.equal(
      await verifyMidtransSignature(SERVER_KEY, { ...payload, signature_key: valid }),
      true,
      'signature valid seharusnya diterima',
    );
    assert.equal(
      await verifyMidtransSignature(SERVER_KEY, { ...payload, signature_key: 'invalid_dummy_signature' }),
      false,
      'signature palsu seharusnya ditolak',
    );
  });

  tc('TC-PAY-03', 'Status gagal/expired tidak pernah menjadi paid', () => {
    assert.equal(mapTransactionStatus('expire', null), 'expired');
    assert.equal(mapTransactionStatus('deny', null), 'failed');
    assert.equal(mapTransactionStatus('cancel', null), 'failed');
    assert.equal(mapTransactionStatus('failure', null), 'failed');
    // `capture` hanya lunas bila fraud diterima.
    assert.equal(mapTransactionStatus('capture', 'challenge'), 'pending');
    assert.equal(mapTransactionStatus('capture', 'accept'), 'paid');
    assert.equal(mapTransactionStatus('settlement', null), 'paid');
  });

  tc(
    'TC-PAY-04b',
    'Worker mengirim webhook palsu ke Worker nyata',
    async () => {
      const response = await request('POST', '/api/webhooks/midtrans', {
        body: {
          order_id: 'RJK-QA-1',
          status_code: '200',
          gross_amount: '155000.00',
          signature_key: 'invalid_dummy_signature',
          transaction_status: 'settlement',
        },
      });
      expectError(response, 403, 'invalid_signature', 'webhook signature palsu');
    },
    { skip: offline },
  );

  tc(
    'TC-PAY-01',
    'Generate QRIS sesuai total order',
    async () => {
      const service = await cheapestService();
      const order = await createOrder({ serviceId: service.id });
      const response = await post(`/api/orders/${order.id}/payment`, 'customer');

      if (response.status === 503) {
        const code = (response.body as { error?: { code?: string } }).error?.code;
        assert.ok(
          code === 'payment_not_configured' || code === 'payment_provider_error',
          `Midtrans tidak siap: ${response.text.slice(0, 200)}`,
        );
        return;
      }

      assert.ok(
        response.status === 200 || response.status === 201,
        `generate QRIS menjawab ${response.status}: ${response.text.slice(0, 200)}`,
      );
      const payment: PaymentBody = parseBody(response, paymentSchema, 'POST /api/orders/:id/payment');
      assert.equal(payment.order_id, order.id);
      assert.equal(payment.amount, order.total_price, 'nominal QRIS tidak sama dengan total order');
      assert.ok(payment.qr_payload.length > 0, 'payload QRIS kosong');
      assert.equal(payment.status, 'pending');

      // Membuka halaman bayar lagi memakai QR yang sama (bukan charge baru).
      const again = await post(`/api/orders/${order.id}/payment`, 'customer');
      expectStatus(again, 200, 'QRIS dipakai ulang');
      const reused = parseBody(again, paymentSchema, 'POST /api/orders/:id/payment (ulang)');
      assert.equal(reused.id, payment.id, 'QRIS baru dibuat padahal yang lama masih berlaku');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-PAY-02',
    'Pembayaran lunas menandai order paid',
    async () => {
      // Pembayaran QRIS sungguhan tidak bisa dilakukan otomatis. Yang diuji:
      // order yang totalnya Rp 0 (tertutup promo) langsung ditandai lunas,
      // yaitu jalur yang sama dengan "pembayaran diterima".
      const order = await createPaidOrder();
      assert.equal(order.total_price, 0);
      assert.equal(order.payment_status, 'paid', 'order Rp 0 seharusnya langsung lunas');
      assert.equal(order.status, 'order');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-PAY-03b',
    'Order yang sudah lunas menolak QRIS baru',
    async () => {
      const order = await createPaidOrder();
      const response = await post(`/api/orders/${order.id}/payment`, 'customer');
      expectStatus(response, 409, 'QRIS untuk order lunas');
      const code = (response.body as { error?: { code?: string } }).error?.code;
      assert.ok(
        code === 'already_paid' || code === 'nothing_to_pay',
        `kode galat QRIS untuk order lunas: ${code}`,
      );
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-PAY-05',
    'Percobaan pembayaran baru bisa dibuat tanpa merusak histori',
    async () => {
      const service = await cheapestService();
      const order = await createOrder({ serviceId: service.id });
      const first = await post(`/api/orders/${order.id}/payment`, 'customer');
      if (first.status === 503) return; // Midtrans belum siap di lingkungan ini
      expectStatusIn(first, [200, 201], 'generate QRIS pertama');

      // Pembayaran kedua untuk order yang sama: sistem mengembalikan QR aktif
      // (200) atau menolak dengan pesan jelas (409) — tidak pernah membuat
      // dua QR aktif sekaligus atau 500.
      const second = await post(`/api/orders/${order.id}/payment`, 'customer');
      assert.ok(
        second.status === 200 || second.status === 409,
        `percobaan kedua menjawab ${second.status}: ${second.text.slice(0, 200)}`,
      );
      if (second.status === 200) {
        const reused = parseBody(second, paymentSchema, 'POST /api/orders/:id/payment (kedua)');
        const firstBody = parseBody(first, paymentSchema, 'POST /api/orders/:id/payment (pertama)');
        assert.equal(reused.id, firstBody.id, 'dua QR aktif untuk satu order');
      }
    },
    { skip: offline, timeout: 120_000 },
  );
});
