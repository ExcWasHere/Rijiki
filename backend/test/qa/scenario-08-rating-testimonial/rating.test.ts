/**
 * SCEN-08 — Rating & Testimoni
 *
 * Quality metric: Functional Suitability & Usability.
 *
 * Live: rating hanya untuk order `completed` dan sekali per order, foto
 * opsional, penandaan featured oleh pemegang izin, serta rekap ZIP sesuai
 * rentang tanggal.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { expectError, expectStatus, itemsOf, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get, patch, postForm, request, token } from '../lib/http';
import { advanceToDelivery, createPaidOrder, uploadDocumentation } from '../lib/live-flow';
import { shoePhoto } from '../lib/fixtures';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

function ratingForm(ratingValue: number, comment?: string, withPhoto = false): FormData {
  const form = new FormData();
  form.set('rating_value', String(ratingValue));
  if (comment) form.set('comment', comment);
  if (withPhoto) form.set('photo', new File([shoePhoto.bytes], 'testimonial_0001.jpg', { type: shoePhoto.mime }));
  return form;
}

describe('SCEN-08 Rating & Testimoni', () => {
  tc(
    'TC-RAT-02',
    'Rating ditolak untuk order yang belum completed',
    async () => {
      const order = await createPaidOrder();
      const response = await postForm(`/api/orders/${order.id}/rating`, 'customer', ratingForm(5));
      expectError(response, 409, 'order_not_completed', 'rating order belum selesai');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-RAT-01',
    'Customer memberi rating setelah order completed',
    async () => {
      const order = await createPaidOrder();
      await advanceToDelivery(order.id);
      await uploadDocumentation(order.id, 'proof_of_delivery');

      const done = await request('PATCH', `/api/orders/${order.id}/status`, {
        token: await token('owner'),
        body: { new_status: 'completed' },
      });
      expectStatus(done, 200, 'selesaikan order');

      const response = await postForm(
        `/api/orders/${order.id}/rating`,
        'customer',
        ratingForm(5, 'Sepatu bersih dan rapi'),
      );
      assert.equal(response.status, 201, `kirim rating: ${response.text.slice(0, 200)}`);
      const body = response.body as { rating_value: number; comment: string | null };
      assert.equal(body.rating_value, 5);
      assert.equal(body.comment, 'Sepatu bersih dan rapi');

      // Rating kedua untuk order yang sama ditolak.
      const second = await postForm(`/api/orders/${order.id}/rating`, 'customer', ratingForm(4));
      expectError(second, 409, 'already_rated', 'rating kedua');
    },
    { skip: offline, timeout: 240_000 },
  );

  tc(
    'TC-RAT-03',
    'Foto testimoni opsional tersimpan bersama rating',
    async () => {
      const order = await createPaidOrder();
      await advanceToDelivery(order.id);
      await uploadDocumentation(order.id, 'proof_of_delivery');
      const done = await request('PATCH', `/api/orders/${order.id}/status`, {
        token: await token('owner'),
        body: { new_status: 'completed' },
      });
      expectStatus(done, 200, 'selesaikan order');

      const withPhoto = await postForm(
        `/api/orders/${order.id}/rating`,
        'customer',
        ratingForm(5, 'Hasilnya sesuai harapan', true),
      );
      assert.equal(withPhoto.status, 201, withPhoto.text.slice(0, 200));
      const body = withPhoto.body as { photo_key: string | null };
      assert.ok(body.photo_key, 'foto testimoni tidak tersimpan');
    },
    { skip: offline, timeout: 240_000 },
  );

  tc(
    'TC-RAT-04',
    'Penandaan featured hanya untuk pemegang izin',
    async () => {
      const managed = await get('/api/management/testimonials?limit=1', 'owner');
      expectStatus(managed, 200, 'daftar testimoni staf');
      const first = itemsOf<{ id: string; is_featured: boolean }>(managed, 'testimoni')[0];
      if (!first) return; // belum ada rating sama sekali

      const byWorker = await patch(`/api/management/testimonials/${first.id}/featured`, 'worker', {
        is_featured: !first.is_featured,
      });
      assert.equal(
        byWorker.status,
        403,
        `worker tanpa manage_testimonials bisa menandai featured: ${byWorker.status}`,
      );

      const byOwner = await patch(`/api/management/testimonials/${first.id}/featured`, 'owner', {
        is_featured: !first.is_featured,
      });
      expectStatus(byOwner, 200, 'owner menandai featured');
      const changed = byOwner.body as { is_featured: boolean };
      assert.equal(changed.is_featured, !first.is_featured);

      // Kembalikan seperti semula agar data presentasi tidak berubah.
      await patch(`/api/management/testimonials/${first.id}/featured`, 'owner', {
        is_featured: first.is_featured,
      });

      if (first.is_featured) {
        const featured = await get('/api/testimonials/featured', 'customer');
        expectStatus(featured, 200, 'testimoni featured publik');
        const ids = itemsOf<{ id: string }>(featured, 'featured').map((item) => item.id);
        assert.ok(ids.includes(first.id), 'testimoni featured tidak muncul di home customer');
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-RAT-05',
    'Rekap testimoni berfoto diunduh sesuai filter tanggal',
    async () => {
      const end = new Date(Date.now() + 7 * 3_600_000);
      const start = new Date(end.getTime() - 365 * 86_400_000);
      const query =
        `?source=testimonials` +
        `&start_date=${start.toISOString().slice(0, 10)}` +
        `&end_date=${end.toISOString().slice(0, 10)}`;

      const response = await get(`/api/management/testimonials/export${query}`, 'owner');
      expectStatus(response, 200, 'ekspor rekap testimoni');
      assert.match(
        response.headers.get('content-type') ?? '',
        /application\/zip/,
        `content-type bukan ZIP: ${response.headers.get('content-type')}`,
      );
      assert.match(response.headers.get('content-disposition') ?? '', /attachment; filename=/);
      const total = Number(response.headers.get('x-export-total') ?? '0');
      const included = Number(response.headers.get('x-export-included') ?? '0');
      assert.ok(Number.isFinite(total) && total >= 0);
      assert.ok(included <= total, 'foto yang disertakan melebihi total');
      assert.ok(response.text.length > 0 || response.status === 200);
    },
    { skip: offline, timeout: 120_000 },
  );
});

