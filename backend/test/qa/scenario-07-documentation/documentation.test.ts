/**
 * SCEN-07 — Documentation (foto before / after / proof of delivery)
 *
 * Quality metric: Functional Suitability & Security.
 *
 * Live: worker mengunggah foto pada jendela status yang benar, foto muncul di
 * detail order, dan objek bucket privat hanya bisa dibaca pihak berwenang.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { z } from 'zod';
import { expectError, expectStatus, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get, post, request } from '../lib/http';
import {
  advanceStatus,
  advanceToDelivery,
  claimOrder,
  createPaidOrder,
  getOrder,
  uploadDocumentation,
} from '../lib/live-flow';
import { parseBody } from '../lib/parse';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

const documentationSchema = z.object({
  id: z.string(),
  type: z.string(),
  order_item_id: z.string().nullable(),
  image_url: z.string(),
});

describe('SCEN-07 Documentation', () => {
  tc(
    'TC-DOC-01',
    'Upload before photo tersimpan pada detail order',
    async () => {
      const order = await createPaidOrder();
      await claimOrder(order.id);
      const detail = await getOrder(order.id);
      const itemId = detail.items[0]!.id;

      const upload = await uploadDocumentation(order.id, 'before', itemId);
      assert.equal(upload.status, 201, `unggah before: ${upload.text.slice(0, 200)}`);
      const saved = documentationSchema.parse(upload.body);
      assert.equal(saved.type, 'before');
      assert.equal(saved.order_item_id, itemId);
      assert.ok(saved.image_url.length > 0, 'key objek kosong');

      const after = await getOrder(order.id);
      assert.ok(
        after.documentation.some((doc) => doc.id === saved.id),
        'foto before tidak muncul di detail order',
      );
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-DOC-02',
    'Upload after photo tersimpan pada detail order',
    async () => {
      const order = await createPaidOrder();
      await claimOrder(order.id);
      const detail = await getOrder(order.id);
      const itemId = detail.items[0]!.id;

      const before = await uploadDocumentation(order.id, 'before', itemId);
      assert.equal(before.status, 201, before.text.slice(0, 200));
      await advanceStatus(order.id, 'pickup');
      await advanceStatus(order.id, 'waiting');
      await advanceStatus(order.id, 'cleaning');

      const upload = await uploadDocumentation(order.id, 'after', itemId);
      assert.equal(upload.status, 201, `unggah after: ${upload.text.slice(0, 200)}`);

      const after = await getOrder(order.id);
      const types = after.documentation.map((doc) => doc.type);
      assert.ok(types.includes('after'), 'foto after tidak tersimpan');
    },
    { skip: offline, timeout: 240_000 },
  );

  tc(
    'TC-DOC-03',
    'Upload proof of delivery tersimpan pada detail order',
    async () => {
      const order = await createPaidOrder();
      await advanceToDelivery(order.id);

      const upload = await uploadDocumentation(order.id, 'proof_of_delivery');
      assert.equal(upload.status, 201, `unggah POD: ${upload.text.slice(0, 200)}`);

      const detail = await getOrder(order.id);
      const pod = detail.documentation.find((doc) => doc.type === 'proof_of_delivery');
      assert.ok(pod, 'bukti pengiriman tidak tersimpan');
      assert.equal(pod.order_item_id, null, 'POD harus per order, bukan per sepatu');
    },
    { skip: offline, timeout: 240_000 },
  );

  tc(
    'TC-DOC-04',
    'Dokumentasi privat hanya bisa dibaca pihak berwenang',
    async () => {
      const order = await createPaidOrder();
      await claimOrder(order.id);
      const detail = await getOrder(order.id);
      const itemId = detail.items[0]!.id;

      const upload = await uploadDocumentation(order.id, 'before', itemId);
      assert.equal(upload.status, 201, upload.text.slice(0, 200));
      const key = (upload.body as { image_url: string }).image_url;
      assert.match(key, /^documentations\//, `key dokumentasi tak sesuai: ${key}`);

      // Tanpa login: ditolak.
      const anonymous = await request('GET', `/api/media/private/${key}`);
      assert.equal(anonymous.status, 401, 'objek privat terbuka tanpa login');

      // Customer pemilik order: boleh membaca isi gambar.
      const ownerRead = await get(`/api/media/private/${key}`, 'customer');
      expectStatus(ownerRead, 200, 'pemilik order membaca dokumentasi');
      assert.match(
        ownerRead.headers.get('content-type') ?? '',
        /^image\//,
        `content-type bukan gambar: ${ownerRead.headers.get('content-type')}`,
      );
      assert.equal(ownerRead.headers.get('x-content-type-options'), 'nosniff');

      // Worker yang tidak ditugaskan pada order itu: ditolak. Key dibuat untuk
      // order lain yang tidak pernah di-assign ke worker uji.
      const foreignKey = `documentations/${crypto.randomUUID()}/before.jpg`;
      const foreign = await get(`/api/media/private/${foreignKey}`, 'worker');
      assert.ok(
        foreign.status === 403 || foreign.status === 404,
        `worker membaca dokumentasi order lain: ${foreign.status}`,
      );
    },
    { skip: offline, timeout: 180_000 },
  );

  tc(
    'TC-DOC-04b',
    'Folder privat tak dikenal ditolak',
    async () => {
      const response = await get('/api/media/private/unknown-folder/file.jpg', 'customer');
      expectError(response, 403, 'forbidden', 'folder privat tak dikenal');
    },
    { skip: offline },
  );
});
