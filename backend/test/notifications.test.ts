import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import { getFcmConfig, sendPush } from '../src/modules/notifications/fcm.client.ts';
import {
  deleteDeviceTokenSchema,
  deviceTokenSchema,
  listNotificationsQuerySchema,
} from '../src/modules/notifications/notifications.schema.ts';
import { notifyUser, readNotification } from '../src/modules/notifications/notifications.service.ts';
import {
  notifyNewMessage,
  notifyNewOrder,
  notifyOfflineOrder,
  notifyOrderAssigned,
  notifyOrderStatus,
  notifyPaymentExpired,
  notifyPaymentPaid,
  notifyRedemptionProcessed,
  notifyRedemptionRequested,
} from '../src/modules/notifications/notifications.events.ts';
import { AppError } from '../src/shared/errors.ts';
import type { Bindings } from '../src/shared/types/env.ts';
import type { OrderStatus } from '../src/modules/orders/orders.types.ts';

const TEST_PRIVATE_KEY = String(
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  }).privateKey,
);

function fakeEnv(overrides: Partial<Bindings> = {}): Bindings {
  return {
    SUPABASE_URL: 'https://fake.supabase.test',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    PUBLIC_ASSET_BASE_URL: 'https://assets.test',
    PUBLIC_BUCKET: {},
    PRIVATE_BUCKET: {},
    ...overrides,
  } as unknown as Bindings;
}

function firebaseEnv(suffix: string, overrides: Partial<Bindings> = {}): Bindings {
  return fakeEnv({
    FIREBASE_PROJECT_ID: `rijiki-test-${suffix}`,
    FIREBASE_CLIENT_EMAIL: `fcm-${suffix}@test.iam.gserviceaccount.com`,
    FIREBASE_PRIVATE_KEY: TEST_PRIVATE_KEY,
    ...overrides,
  });
}

interface NotificationRecord {
  user_id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
}

interface SentPush {
  token: string;
  notification: { title: string; body: string };
  data?: Record<string, string>;
  android: {
    priority: string;
    notification: {
      channel_id: string;
      icon: string;
      color: string;
      sound: string;
    };
  };
}

interface FakeState {
  requests: Array<{ method: string; url: string; body?: Record<string, unknown> }>;
  notifications: NotificationRecord[];
  deletedTokens: string[];
  customers: Record<string, string>;
  workers: Record<string, string>;
  activeWorkers: string[];
  owners: string[];
  tokens: Record<string, string[]>;
  failInsert: boolean;
  oauthFail: boolean;
  oauthCalls: number;
  fcmCalls: SentPush[];
  fcmResponses: Record<string, { status: number; body: string }>;
}

function fakeState(overrides: Partial<FakeState> = {}): FakeState {
  return {
    requests: [],
    notifications: [],
    deletedTokens: [],
    customers: {},
    workers: {},
    activeWorkers: [],
    owners: [],
    tokens: {},
    failInsert: false,
    oauthFail: false,
    oauthCalls: 0,
    fcmCalls: [],
    fcmResponses: {},
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeFetch(state: FakeState) {
  return async (input: unknown, init: { method?: string; body?: unknown } = {}): Promise<Response> => {
    const url = String(input);
    const method = (init.method ?? 'GET').toUpperCase();
    const rawBody = typeof init.body === 'string' ? init.body : '';
    let body: Record<string, unknown> | undefined;
    if (rawBody && !url.includes('oauth2.googleapis.com')) {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    }

    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      state.oauthCalls += 1;
      if (state.oauthFail) {
        return jsonResponse({ error_description: 'invalid_grant' }, 400);
      }
      return jsonResponse({ access_token: 'ya29.test', expires_in: 3600 });
    }

    if (url.startsWith('https://fcm.googleapis.com/')) {
      // Body FCM berasal dari JSON yang dikirim sendPush; bentuknya dijaga SentPush.
      const message = body?.['message'] as SentPush | undefined;
      if (!message) return jsonResponse({ error: 'invalid_message' }, 400);
      state.fcmCalls.push(message);
      const response = state.fcmResponses[message.token] ?? {
        status: 200,
        body: JSON.stringify({ name: 'projects/test/messages/1' }),
      };
      return new Response(response.body, {
        status: response.status,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (!url.startsWith('https://fake.supabase.test/rest/v1/')) {
      throw new Error(`URL tidak terduga di test: ${url}`);
    }

    const parsed = new URL(url);
    const table = parsed.pathname.replace('/rest/v1/', '');
    state.requests.push({ method, url, body });

    if (table === 'notifications' && method === 'POST') {
      if (state.failInsert) return jsonResponse({ message: 'boom', code: 'XX000' }, 500);
      // Body insert dibuat oleh notifyUser; record ini mewakili baris yang tersimpan.
      state.notifications.push((body ?? {}) as unknown as NotificationRecord);
      return jsonResponse({ id: `notif-${state.notifications.length}` }, 201);
    }

    if (table === 'device_tokens') {
      if (method === 'GET') {
        const userId = (parsed.searchParams.get('user_id') ?? '').replace(/^eq\./, '');
        const tokens = state.tokens[userId] ?? [];
        return jsonResponse(tokens.map((token) => ({ token })));
      }
      if (method === 'DELETE') {
        const token = (parsed.searchParams.get('token') ?? '').replace(/^eq\./, '');
        state.deletedTokens.push(token);
        return new Response(null, { status: 204 });
      }
      return jsonResponse([], 201);
    }

    if (table === 'customer_profiles') {
      const id = (parsed.searchParams.get('id') ?? '').replace(/^eq\./, '');
      const userId = state.customers[id];
      return jsonResponse(userId ? { user_id: userId } : null);
    }

    if (table === 'worker_profiles') {
      if (parsed.searchParams.has('status')) {
        return jsonResponse(state.activeWorkers.map((user_id) => ({ user_id })));
      }
      const id = (parsed.searchParams.get('id') ?? '').replace(/^eq\./, '');
      const userId = state.workers[id];
      return jsonResponse(userId ? { user_id: userId } : null);
    }

    if (table === 'users') {
      return jsonResponse(state.owners.map((id) => ({ id })));
    }

    return jsonResponse({ message: 'not found' }, 404);
  };
}

async function withFakeFetch<T>(state: FakeState, fn: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = makeFetch(state) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

function sortedNotifications(state: FakeState): NotificationRecord[] {
  return [...state.notifications].sort((a, b) =>
    `${a.user_id}:${a.type}:${a.title}`.localeCompare(`${b.user_id}:${b.type}:${b.title}`),
  );
}

describe('skema notifikasi', () => {
  it('paginasi default page 1 limit 20', () => {
    assert.deepEqual(listNotificationsQuerySchema.parse({}), { page: 1, limit: 20 });
  });

  it('mengubah string query menjadi angka dan membatasi limit 50', () => {
    assert.deepEqual(listNotificationsQuerySchema.parse({ page: '3', limit: '50' }), {
      page: 3,
      limit: 50,
    });
    assert.equal(listNotificationsQuerySchema.safeParse({ limit: '51' }).success, false);
    assert.equal(listNotificationsQuerySchema.safeParse({ page: '0' }).success, false);
    assert.equal(listNotificationsQuerySchema.safeParse({ page: 'x' }).success, false);
  });

  it('token perangkat wajib panjang, dan platform hanya android/ios', () => {
    const parsed = deviceTokenSchema.parse({
      token: `  ${'a'.repeat(24)}  `,
      platform: 'android',
    });
    assert.equal(parsed.token.length, 24);
    assert.equal(deviceTokenSchema.safeParse({ token: 'pendek', platform: 'android' }).success, false);
    assert.equal(
      deviceTokenSchema.safeParse({ token: 'a'.repeat(24), platform: 'web' }).success,
      false,
    );
  });

  it('token hapus tidak boleh kosong setelah trim', () => {
    assert.equal(deleteDeviceTokenSchema.parse({ token: '  abc  ' }).token, 'abc');
    assert.equal(deleteDeviceTokenSchema.safeParse({ token: '   ' }).success, false);
  });
});

describe('konfigurasi FCM', () => {
  it('null bila service account belum lengkap', () => {
    assert.equal(getFcmConfig(fakeEnv()), null);
    assert.equal(
      getFcmConfig(fakeEnv({ FIREBASE_PROJECT_ID: 'p', FIREBASE_CLIENT_EMAIL: 'e' })),
      null,
    );
  });

  it('mengubah \\n literal dari secret menjadi newline dan memangkas spasi', () => {
    const config = getFcmConfig(
      fakeEnv({
        FIREBASE_PROJECT_ID: '  proyek-1  ',
        FIREBASE_CLIENT_EMAIL: '  fcm@test.iam.gserviceaccount.com  ',
        FIREBASE_PRIVATE_KEY: '  -----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----  ',
      }),
    );
    assert.ok(config);
    assert.equal(config!.projectId, 'proyek-1');
    assert.equal(config!.clientEmail, 'fcm@test.iam.gserviceaccount.com');
    assert.ok(config!.privateKey.includes('\n'));
    assert.ok(!config!.privateKey.includes('\\n'));
  });
});

describe('sendPush', () => {
  it('tanpa konfigurasi Firebase, push dilewati tanpa memanggil jaringan', async () => {
    const state = fakeState();
    await withFakeFetch(state, async () => {
      const stale = await sendPush(fakeEnv(), ['token-1'], {
        title: 'Judul',
        body: 'Isi',
        data: { type: 'order_status' },
      });
      assert.deepEqual(stale, []);
    });
    assert.equal(state.oauthCalls, 0);
    assert.equal(state.fcmCalls.length, 0);
  });

  it('mengirim payload FCM HTTP v1 lengkap dan mengembalikan token basi', async () => {
    const state = fakeState({
      fcmResponses: {
        'token-stale': { status: 404, body: '{"error":{"details":{"errorCode":"UNREGISTERED"}}}' },
        'token-invalid': { status: 400, body: 'INVALID_ARGUMENT' },
        'token-error': { status: 500, body: 'INTERNAL' },
      },
    });
    await withFakeFetch(state, async () => {
      const stale = await sendPush(
        firebaseEnv('send-ok'),
        ['token-ok', 'token-stale', 'token-invalid', 'token-error'],
        {
          title: 'Status order',
          body: 'Sepatu sedang dibersihkan',
          data: { order_id: 'order-1', type: 'order_status' },
        },
      );
      stale.sort();
      assert.deepEqual(stale, ['token-invalid', 'token-stale']);
    });

    assert.equal(state.oauthCalls, 1);
    assert.equal(state.fcmCalls.length, 4);
    const sent = state.fcmCalls.find((message) => message.token === 'token-ok');
    assert.ok(sent);
    assert.equal(sent.notification.title, 'Status order');
    assert.equal(sent.notification.body, 'Sepatu sedang dibersihkan');
    assert.deepEqual(sent.data, { order_id: 'order-1', type: 'order_status' });
    assert.equal(sent.android.priority, 'high');
    assert.equal(sent.android.notification.channel_id, 'rijiki_default');
    assert.equal(sent.android.notification.icon, 'ic_notification');
    assert.equal(sent.android.notification.color, '#2EB4F2');
    assert.equal(sent.android.notification.sound, 'default');
  });

  it('gagal menukar service account tidak melempar dan tidak mengirim pesan', async () => {
    const state = fakeState({ oauthFail: true });
    await withFakeFetch(state, async () => {
      const stale = await sendPush(firebaseEnv('send-oauth-fail'), ['token-ok'], {
        title: 'Judul',
        body: 'Isi',
      });
      assert.deepEqual(stale, []);
    });
    assert.equal(state.oauthCalls, 1);
    assert.equal(state.fcmCalls.length, 0);
  });

  it('private key tidak valid dilewati dengan aman', async () => {
    const state = fakeState();
    await withFakeFetch(state, async () => {
      const stale = await sendPush(
        fakeEnv({
          FIREBASE_PROJECT_ID: 'rijiki-test-invalid-key',
          FIREBASE_CLIENT_EMAIL: 'fcm-invalid@test.iam.gserviceaccount.com',
          FIREBASE_PRIVATE_KEY: 'bukan-pem',
        }),
        ['token-ok'],
        { title: 'Judul', body: 'Isi' },
      );
      assert.deepEqual(stale, []);
    });
    assert.equal(state.fcmCalls.length, 0);
  });
});

describe('notifyUser', () => {
  it('melewati semua proses bila userId kosong', async () => {
    const state = fakeState();
    await withFakeFetch(state, async () => {
      await notifyUser(fakeEnv(), { userId: null, type: 'order_status', title: 'T', body: 'B' });
    });
    assert.equal(state.requests.length, 0);
  });

  it('menyimpan inbox dan melewati push bila Firebase belum dikonfigurasi', async () => {
    const state = fakeState({ tokens: { 'user-1': ['token-1'] } });
    await withFakeFetch(state, async () => {
      await notifyUser(fakeEnv(), {
        userId: 'user-1',
        type: 'order_status',
        title: 'Judul',
        body: 'Isi',
      });
    });
    assert.deepEqual(state.notifications, [
      {
        user_id: 'user-1',
        type: 'order_status',
        title: 'Judul',
        body: 'Isi',
        data: null,
      },
    ]);
    assert.equal(state.oauthCalls, 0);
    assert.equal(state.fcmCalls.length, 0);
    assert.ok(state.requests.some((request) => request.url.includes('/rest/v1/device_tokens')));
  });

  it('menyimpan inbox lalu mengirim push dengan data string dan menghapus token basi', async () => {
    const state = fakeState({
      tokens: { 'user-1': ['token-ok', 'token-stale'] },
      fcmResponses: {
        'token-stale': { status: 404, body: 'UNREGISTERED' },
      },
    });
    await withFakeFetch(state, async () => {
      await notifyUser(firebaseEnv('notify-user'), {
        userId: 'user-1',
        type: 'order_status',
        title: 'Judul',
        body: 'Isi',
        data: { order_id: 'order-1', status: 'cleaning', kosong: null, angka: 7 },
      });
    });

    assert.deepEqual(state.notifications[0].data, {
      order_id: 'order-1',
      status: 'cleaning',
      kosong: null,
      angka: 7,
    });
    assert.equal(state.fcmCalls.length, 2);
    const sent = state.fcmCalls.find((message) => message.token === 'token-ok');
    assert.deepEqual(sent?.data, {
      order_id: 'order-1',
      status: 'cleaning',
      angka: '7',
      type: 'order_status',
    });
    assert.deepEqual(state.deletedTokens, ['token-stale']);
  });

  it('galat penyimpanan inbox hanya dicatat dan tidak melempar', async () => {
    const state = fakeState({ failInsert: true, tokens: { 'user-1': ['token-1'] } });
    await withFakeFetch(state, async () => {
      await notifyUser(fakeEnv(), {
        userId: 'user-1',
        type: 'order_status',
        title: 'Judul',
        body: 'Isi',
      });
    });
    assert.equal(state.notifications.length, 0);
    assert.equal(
      state.requests.some((request) => request.url.includes('/rest/v1/device_tokens')),
      false,
    );
  });

  it('galat push tidak menggagalkan notifikasi yang sudah tersimpan', async () => {
    const state = fakeState({
      tokens: { 'user-1': ['token-1'] },
      fcmResponses: { 'token-1': { status: 500, body: 'INTERNAL' } },
    });
    await withFakeFetch(state, async () => {
      await notifyUser(firebaseEnv('notify-push-fail'), {
        userId: 'user-1',
        type: 'order_status',
        title: 'Judul',
        body: 'Isi',
      });
    });
    assert.equal(state.notifications.length, 1);
    assert.equal(state.fcmCalls.length, 1);
  });

  it('readNotification menolak id yang bukan UUID', async () => {
    await assert.rejects(
      () => readNotification(fakeEnv(), 'user-1', 'bukan-uuid'),
      (error: unknown) =>
        error instanceof AppError && error.status === 404 && error.code === 'not_found',
    );
  });
});

describe('notifikasi status order', () => {
  const expected: Array<[OrderStatus, string]> = [
    ['order', 'Pesanan diterima'],
    ['pickup', 'Sepatu sedang dijemput'],
    ['waiting', 'Sepatu sudah di outlet'],
    ['cleaning', 'Sepatu sedang dibersihkan'],
    ['delivery', 'Sepatu sedang diantar'],
    ['completed', 'Order selesai'],
    ['cancelled', 'Order dibatalkan'],
  ];

  it('customer menerima satu notifikasi untuk setiap status dengan judul dan data status', async () => {
    const state = fakeState({ customers: { 'cust-1': 'user-cust' } });
    await withFakeFetch(state, async () => {
      for (const [status] of expected) {
        await notifyOrderStatus(
          fakeEnv(),
          {
            id: 'order-1',
            order_number: 'RJK-1',
            customer_id: 'cust-1',
            assigned_worker_id: null,
          },
          status,
        );
      }
    });

    assert.equal(state.notifications.length, expected.length);
    for (const [status, title] of expected) {
      const row = state.notifications.find(
        (notification) => notification.data?.['status'] === status,
      );
      assert.ok(row, `notifikasi status ${status} tidak ditemukan`);
      assert.equal(row.user_id, 'user-cust');
      assert.equal(row.type, 'order_status');
      assert.equal(row.title, `${title} · RJK-1`);
      assert.ok(row.body.length > 0);
      assert.deepEqual(row.data, { order_id: 'order-1', status });
    }
  });

  it('customer_id null tidak mengirim notifikasi', async () => {
    const state = fakeState();
    await withFakeFetch(state, async () => {
      await notifyOrderStatus(
        fakeEnv(),
        { id: 'order-1', order_number: 'RJK-1', customer_id: null, assigned_worker_id: null },
        'cleaning',
      );
    });
    assert.equal(state.notifications.length, 0);
  });
});

describe('notifikasi penugasan dan order baru', () => {
  it('notifyOrderAssigned memberi tahu worker yang ditunjuk', async () => {
    const state = fakeState({ workers: { 'w-1': 'user-worker' } });
    await withFakeFetch(state, async () => {
      await notifyOrderAssigned(fakeEnv(), {
        id: 'order-1',
        order_number: 'RJK-1',
        customer_id: null,
        assigned_worker_id: 'w-1',
      });
    });
    assert.deepEqual(state.notifications, [
      {
        user_id: 'user-worker',
        type: 'order_assigned',
        title: 'Order baru untukmu · RJK-1',
        body: 'Order ini sudah ditugaskan ke kamu. Buka detail untuk melihat jadwal jemput.',
        data: { order_id: 'order-1' },
      },
    ]);
  });

  it('notifyNewOrder memberi tahu semua worker aktif dan semua owner', async () => {
    const state = fakeState({
      activeWorkers: ['user-w1', 'user-w2'],
      owners: ['owner-1', 'owner-2'],
    });
    await withFakeFetch(state, async () => {
      await notifyNewOrder(fakeEnv(), { id: 'order-2', order_number: 'RJK-2' });
    });
    const rows = sortedNotifications(state);
    assert.equal(rows.length, 4);
    assert.deepEqual(
      rows.map((row) => row.user_id),
      ['owner-1', 'owner-2', 'user-w1', 'user-w2'],
    );
    for (const row of rows) {
      assert.equal(row.type, 'order_new');
      assert.equal(row.title, 'Order baru masuk · RJK-2');
      assert.deepEqual(row.data, { order_id: 'order-2' });
    }
    assert.equal(rows[0].body, 'Customer membuat order baru lewat aplikasi.');
    assert.equal(rows[2].body, 'Ada order baru di antrean. Ambil order bila kamu siap menjemput.');
  });

  it('notifyOfflineOrder memberi tahu owner kecuali pembuat order', async () => {
    const state = fakeState({ owners: ['owner-1', 'owner-2'] });
    await withFakeFetch(state, async () => {
      await notifyOfflineOrder(
        fakeEnv(),
        { id: 'order-3', order_number: 'RJK-3', customer_name: 'Budi Walk-in' },
        'owner-1',
      );
    });
    assert.deepEqual(state.notifications, [
      {
        user_id: 'owner-2',
        type: 'order_new',
        title: 'Order offline baru · RJK-3',
        body: 'Order offline atas nama Budi Walk-in dicatat di outlet.',
        data: { order_id: 'order-3' },
      },
    ]);
  });
});

describe('notifikasi pembayaran', () => {
  it('notifyPaymentPaid memberi tahu customer dan semua owner', async () => {
    const state = fakeState({ customers: { 'cust-1': 'user-cust' }, owners: ['owner-1'] });
    await withFakeFetch(state, async () => {
      await notifyPaymentPaid(fakeEnv(), {
        id: 'order-1',
        order_number: 'RJK-1',
        customer_id: 'cust-1',
      });
    });
    const rows = sortedNotifications(state);
    assert.equal(rows.length, 2);
    const customer = rows.find((row) => row.user_id === 'user-cust');
    const owner = rows.find((row) => row.user_id === 'owner-1');
    assert.deepEqual(customer, {
      user_id: 'user-cust',
      type: 'payment_paid',
      title: 'Pembayaran berhasil · RJK-1',
      body: 'Pembayaranmu sudah kami terima. Kurir akan menjemput sepatu sesuai jadwal.',
      data: { order_id: 'order-1' },
    });
    assert.deepEqual(owner, {
      user_id: 'owner-1',
      type: 'payment_paid',
      title: 'QRIS lunas · RJK-1',
      body: 'Pembayaran QRIS untuk order ini sudah diterima.',
      data: { order_id: 'order-1' },
    });
  });

  it('notifyPaymentPaid tanpa customer tetap memberi tahu owner', async () => {
    const state = fakeState({ owners: ['owner-1'] });
    await withFakeFetch(state, async () => {
      await notifyPaymentPaid(fakeEnv(), {
        id: 'order-1',
        order_number: 'RJK-1',
        customer_id: null,
      });
    });
    assert.equal(state.notifications.length, 1);
    assert.equal(state.notifications[0].user_id, 'owner-1');
  });

  it('notifyPaymentExpired hanya memberi tahu customer', async () => {
    const state = fakeState({ customers: { 'cust-1': 'user-cust' }, owners: ['owner-1'] });
    await withFakeFetch(state, async () => {
      await notifyPaymentExpired(fakeEnv(), {
        id: 'order-1',
        order_number: 'RJK-1',
        customer_id: 'cust-1',
      });
    });
    assert.deepEqual(state.notifications, [
      {
        user_id: 'user-cust',
        type: 'payment_expired',
        title: 'QR kedaluwarsa · RJK-1',
        body: 'Waktu pembayaran habis. Buka detail order untuk membuat QR baru.',
        data: { order_id: 'order-1' },
      },
    ]);
  });
});

describe('notifikasi poin', () => {
  it('notifyRedemptionRequested memberi tahu owner dengan nama customer atau fallback', async () => {
    const state = fakeState({ owners: ['owner-1'] });
    await withFakeFetch(state, async () => {
      await notifyRedemptionRequested(fakeEnv(), {
        redemptionId: 'red-1',
        customerName: null,
        rewardName: 'Mug Rijiki',
        pointsUsed: 250,
      });
    });
    assert.deepEqual(state.notifications, [
      {
        user_id: 'owner-1',
        type: 'point_redemption_request',
        title: 'Pengajuan tukar poin · Mug Rijiki',
        body: 'Customer mengajukan tukar 250 poin. Tinjau pengajuannya.',
        data: { redemption_id: 'red-1' },
      },
    ]);
  });

  it('notifyRedemptionProcessed membedakan status approved, fulfilled, dan rejected', async () => {
    const state = fakeState({ customers: { 'cust-1': 'user-cust' } });
    await withFakeFetch(state, async () => {
      await notifyRedemptionProcessed(fakeEnv(), {
        customerProfileId: 'cust-1',
        status: 'approved',
        rewardName: 'Mug Rijiki',
        notes: null,
      });
      await notifyRedemptionProcessed(fakeEnv(), {
        customerProfileId: 'cust-1',
        status: 'fulfilled',
        rewardName: 'Mug Rijiki',
        notes: null,
      });
      await notifyRedemptionProcessed(fakeEnv(), {
        customerProfileId: 'cust-1',
        status: 'rejected',
        rewardName: 'Mug Rijiki',
        notes: '  Stok habis  ',
      });
      await notifyRedemptionProcessed(fakeEnv(), {
        customerProfileId: 'cust-1',
        status: 'rejected',
        rewardName: 'Mug Rijiki',
        notes: null,
      });
    });

    assert.equal(state.notifications.length, 4);
    const approved = state.notifications.find(
      (row) => row.title === 'Tukar poin disetujui · Mug Rijiki' && row.data?.['status'] === 'approved',
    );
    assert.equal(approved?.body, 'Poin sudah dipotong. Hadiah akan disiapkan oleh tim Rijiki.');
    const fulfilled = state.notifications.find(
      (row) => row.title === 'Hadiah siap · Mug Rijiki' && row.data?.['status'] === 'fulfilled',
    );
    assert.equal(
      fulfilled?.body,
      'Hadiah bisa diambil di outlet atau dibawa bersama order berikutnya.',
    );
    const rejected = state.notifications.filter((row) => row.title === 'Tukar poin ditolak · Mug Rijiki');
    assert.equal(rejected.length, 2);
    assert.deepEqual(
      rejected.map((row) => row.body).sort(),
      ['Pengajuan tukar poinmu belum bisa kami proses.', 'Stok habis'].sort(),
    );
    for (const row of state.notifications) {
      assert.equal(row.user_id, 'user-cust');
      assert.equal(row.type, 'point_redemption');
    }
  });
});

describe('notifikasi chat order', () => {
  it('customer mengirim pesan: worker penangan menerima pesannya', async () => {
    const state = fakeState({ workers: { 'w-1': 'user-worker' } });
    await withFakeFetch(state, async () => {
      await notifyNewMessage(
        fakeEnv(),
        {
          id: 'order-4',
          order_number: 'RJK-4',
          customer_id: 'cust-1',
          assigned_worker_id: 'w-1',
        },
        { senderId: 'user-cust', senderRole: 'customer', preview: 'Halo, kapan selesai?' },
      );
    });
    assert.deepEqual(state.notifications, [
      {
        user_id: 'user-worker',
        type: 'order_message',
        title: 'Pesan baru · RJK-4',
        body: 'Halo, kapan selesai?',
        data: { order_id: 'order-4' },
      },
    ]);
  });

  it('customer mengirim pesan saat belum ada worker: owner menerima', async () => {
    const state = fakeState({ owners: ['owner-1'] });
    await withFakeFetch(state, async () => {
      await notifyNewMessage(
        fakeEnv(),
        {
          id: 'order-4',
          order_number: 'RJK-4',
          customer_id: 'cust-1',
          assigned_worker_id: null,
        },
        { senderId: 'user-cust', senderRole: 'customer', preview: 'Halo' },
      );
    });
    assert.deepEqual(state.notifications, [
      {
        user_id: 'owner-1',
        type: 'order_message',
        title: 'Pesan baru · RJK-4',
        body: 'Halo',
        data: { order_id: 'order-4' },
      },
    ]);
  });

  it('worker/owner membalas: customer menerima dengan judul Pesan dari Rijiki', async () => {
    const state = fakeState({ customers: { 'cust-1': 'user-cust' } });
    await withFakeFetch(state, async () => {
      await notifyNewMessage(
        fakeEnv(),
        {
          id: 'order-4',
          order_number: 'RJK-4',
          customer_id: 'cust-1',
          assigned_worker_id: 'w-1',
        },
        { senderId: 'user-worker', senderRole: 'worker', preview: 'Sedang dikerjakan ya' },
      );
    });
    assert.deepEqual(state.notifications, [
      {
        user_id: 'user-cust',
        type: 'order_message',
        title: 'Pesan dari Rijiki · RJK-4',
        body: 'Sedang dikerjakan ya',
        data: { order_id: 'order-4' },
      },
    ]);
  });

  it('cuplikan pesan lebih dari 120 karakter dipotong dengan elipsis', async () => {
    const state = fakeState({ customers: { 'cust-1': 'user-cust' } });
    const longText = 'x'.repeat(130);
    await withFakeFetch(state, async () => {
      await notifyNewMessage(
        fakeEnv(),
        {
          id: 'order-4',
          order_number: 'RJK-4',
          customer_id: 'cust-1',
          assigned_worker_id: null,
        },
        { senderId: 'owner-1', senderRole: 'owner', preview: longText },
      );
    });
    const body = state.notifications[0].body as string;
    assert.equal(body.length, 120);
    assert.equal(body, `${'x'.repeat(117)}...`);
  });
});
