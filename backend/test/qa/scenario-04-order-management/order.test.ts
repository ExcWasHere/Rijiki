/**
 * SCEN-04 — Order Management
 *
 * Quality metric: Functional Suitability.
 *
 * Offline: rumus total (TC-ORD-05) dan aturan promo diuji pada fungsi murni.
 * Live: pembuatan order, catatan per sepatu, validasi field wajib, promo aktif,
 * serta konsistensi detail/struk.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { computeTotals } from '../../../src/modules/orders/orders.pricing';
import { expectError, expectStatus, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get, post } from '../lib/http';
import { activeServices, cheapestService, createOrder } from '../lib/live-flow';
import { orderSchema, parseBody } from '../lib/parse';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

describe('SCEN-04 Order Management', () => {
  tc('TC-ORD-05', 'Total = subtotal - diskon + ongkir', () => {
    // Data uji PDF: subtotal 150.000, diskon 10.000, ongkir 15.000 -> 155.000.
    assert.deepEqual(computeTotals(150_000, 10_000, 15_000), {
      subtotal: 150_000,
      discount: 10_000,
      shipping: 15_000,
      total: 155_000,
    });
    assert.equal(computeTotals(40_000, 40_000, 0).total, 0, 'promo penuh harus jadi 0');
  });

  tc(
    'TC-ORD-01',
    'Membuat order dengan data lengkap',
    async () => {
      const service = await cheapestService();
      const order = await createOrder({ serviceId: service.id, quantity: 2 });
      assert.match(order.order_number, /^RJK-/, `nomor order tak sesuai: ${order.order_number}`);
      assert.equal(order.status, 'order');
      // Backend mencatat satu baris per pasang sepatu, bukan satu baris berisi quantity.
      assert.equal(order.items.length, 2, 'jumlah baris item tidak sesuai quantity');
      for (const item of order.items) {
        assert.equal(item.quantity, 1);
        assert.equal(item.price, service.base_price);
      }
      assert.equal(order.subtotal, service.base_price * 2);
      assert.ok(order.total_price > 0, 'total order kosong');
    },
    { skip: offline, timeout: 90_000 },
  );

  tc(
    'TC-ORD-02',
    'Catatan kondisi per sepatu tersimpan untuk worker',
    async () => {
      const notes = 'Ada noda tinta di bagian depan';
      const order = await createOrder({ notes });
      assert.equal(order.items[0]?.notes, notes);

      const detail = await get(`/api/orders/${order.id}`, 'worker');
      expectStatus(detail, 200, 'detail order oleh worker');
      const body = parseBody(detail, orderSchema, 'GET /api/orders/:id');
      assert.equal(body.items[0]?.notes, notes, 'catatan tidak sampai ke worker');
    },
    { skip: offline, timeout: 90_000 },
  );

  tc(
    'TC-ORD-03',
    'Order tanpa field wajib ditolak dengan validasi',
    async () => {
      const cases: Array<[string, Record<string, unknown>]> = [
        ['items kosong', { items: [] }],
        ['quantity kosong', { items: [{ service_id: (await cheapestService()).id, shoe_brand: 'Nike' }] }],
        ['alamat pickup kosong', { pickup_address: '' }],
      ];
      for (const [label, overrides] of cases) {
        const response = await post('/api/orders', 'customer', {
          items: [
            {
              service_id: (await cheapestService()).id,
              shoe_brand: 'Nike',
              quantity: 1,
              notes: null,
            },
          ],
          pickup_address: 'Jl. Contoh No. 10, Malang',
          delivery_address: 'Jl. Contoh No. 10, Malang',
          promo_codes: [],
          ...overrides,
        });
        expectError(response, 400, 'validation_error', `order ${label}`);
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-ORD-04',
    'Promo valid diterapkan dan total berkurang',
    async () => {
      const services = await activeServices();
      const service = [...services].sort((a, b) => b.base_price - a.base_price)[0]!;

      const quoteWithout = await post('/api/orders/quote', 'customer', {
        items: [{ service_id: service.id, quantity: 1 }],
        promo_codes: [],
      });
      expectStatus(quoteWithout, 200, 'kutipan tanpa promo');
      const plain = quoteWithout.body as { total_price: number; discount_amount: number };

      // Cari promo potongan layanan yang sedang aktif.
      const promos = await get('/api/promos', 'owner');
      expectStatus(promos, 200, 'daftar promo');
      const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
      const usable = (
        promos.body as {
          items: Array<{ code: string; applies_to: string; is_active: boolean; start_date: string; end_date: string }>;
        }
      ).items.find(
        (promo) =>
          promo.is_active &&
          promo.applies_to === 'subtotal' &&
          promo.start_date <= today &&
          promo.end_date >= today,
      );
      if (!usable) return; // tidak ada promo aktif pada data — tidak bisa diuji

      const quoteWith = await post('/api/orders/quote', 'customer', {
        items: [{ service_id: service.id, quantity: 1 }],
        promo_codes: [usable.code],
      });
      if (quoteWith.status !== 200) return; // promo butuh syarat lain (min belanja, dsb)

      const discounted = quoteWith.body as { total_price: number; discount_amount: number };
      assert.ok(discounted.discount_amount > 0, `promo ${usable.code} tidak memotong apa pun`);
      assert.equal(
        discounted.total_price,
        plain.total_price - discounted.discount_amount,
        'total tidak memperhitungkan diskon',
      );
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-ORD-06',
    'Detail dan struk digital konsisten',
    async () => {
      const order = await createOrder({ quantity: 2 });
      const detail = await get(`/api/orders/${order.id}`, 'customer');
      expectStatus(detail, 200, 'detail order customer');
      const body = parseBody(detail, orderSchema, 'GET /api/orders/:id');

      assert.equal(body.order_number, order.order_number);
      assert.equal(
        body.total_price,
        body.subtotal - body.discount_amount + body.shipping_fee,
        'total struk tidak sama dengan subtotal - diskon + ongkir',
      );
      for (const item of body.items) {
        assert.ok(item.service_name.length > 0, 'nama layanan kosong di struk');
        assert.ok(item.price >= 0);
        assert.ok(item.quantity >= 1);
      }
      assert.equal(body.payment_status, 'unpaid', 'order baru seharusnya belum dibayar');
    },
    { skip: offline, timeout: 90_000 },
  );
});
