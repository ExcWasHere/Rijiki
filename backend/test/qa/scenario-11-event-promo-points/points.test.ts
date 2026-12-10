/**
 * SCEN-11 — Event, Promo & Poin
 *
 * Quality metric: Functional Suitability.
 *
 * Live: customer melihat event/promo, saldo & riwayat poin, mengajukan redeem,
 * dan approval oleh owner. Direct write ke ledger dari sisi klien harus
 * ditolak karena tidak ada endpoint-nya (penulisan hanya lewat backend).
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { z } from 'zod';
import { expectStatus, itemsOf, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get, patch, post } from '../lib/http';
import { parseBody, redemptionSchema } from '../lib/parse';
import { recall } from '../lib/state';
import { remember } from '../lib/state';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

const balanceSchema = z.object({
  points_balance: z.number(),
  recent: z.array(
    z.object({
      id: z.string(),
      type: z.string(),
      points_amount: z.number(),
      description: z.string().nullable(),
    }),
  ),
});

const rewardSchema = z.object({
  id: z.string(),
  name: z.string(),
  points_cost: z.number(),
  in_stock: z.boolean(),
});

describe('SCEN-11 Event, Promo & Poin', () => {
  tc(
    'TC-POINT-01',
    'Customer melihat event dan promo yang tayang',
    async () => {
      const events = await get('/api/events', 'customer');
      expectStatus(events, 200, 'event customer');
      const items = itemsOf<{ title: string; event_type: string; is_published: boolean }>(
        events,
        'event customer',
      );
      for (const event of items) {
        assert.ok(event.title.length > 0);
        assert.equal(event.is_published, true, 'event belum terbit ikut tampil');
        assert.ok(['promo', 'collaboration', 'announcement'].includes(event.event_type));
      }

      // Promo aktif untuk customer (yang dipakai saat checkout).
      const promos = await get('/api/promos', 'owner');
      expectStatus(promos, 200, 'daftar promo');
    },
    { skip: offline },
  );

  tc(
    'TC-POINT-02',
    'Saldo dan riwayat poin tampil konsisten',
    async () => {
      const balance = await get('/api/points/balance', 'customer');
      expectStatus(balance, 200, 'saldo poin');
      const body = parseBody(balance, balanceSchema, 'GET /api/points/balance');
      assert.ok(Number.isFinite(body.points_balance));
      assert.ok(body.recent.length <= 5, 'ringkasan memuat lebih dari 5 mutasi');

      const ledger = await get('/api/points/ledger?limit=20', 'customer');
      expectStatus(ledger, 200, 'riwayat poin');
      const page = parseBody(
        ledger,
        z.object({ items: z.array(balanceSchema.shape.recent.element), page: z.number(), limit: z.number(), total: z.number() }),
        'GET /api/points/ledger',
      );
      const sum = page.items.reduce((total, entry) => total + entry.points_amount, 0);
      if (page.items.length === page.total && page.total > 0) {
        assert.equal(
          sum,
          body.points_balance,
          `jumlah mutasi (${sum}) tidak sama dengan saldo (${body.points_balance})`,
        );
      }
    },
    { skip: offline },
  );

  tc(
    'TC-POINT-03',
    'Customer mengajukan redeem poin menjadi pending',
    async () => {
      const rewards = await get('/api/points/rewards', 'customer');
      expectStatus(rewards, 200, 'katalog reward');
      const available = itemsOf<z.infer<typeof rewardSchema>>(rewards, 'reward').filter(
        (reward) => reward.in_stock,
      );
      if (available.length === 0) {
        console.warn('TEMUAN TC-POINT-03: tidak ada reward berstok, redeem tidak bisa diuji.');
        return;
      }

      const balance = await get('/api/points/balance', 'customer');
      const current = parseBody(balance, balanceSchema, 'saldo poin').points_balance;
      const affordable = available.filter((reward) => reward.points_cost <= current);
      if (affordable.length === 0) {
        console.warn(
          `TEMUAN TC-POINT-03: saldo ${current} belum cukup untuk reward termurah (${Math.min(...available.map((r) => r.points_cost))}).`,
        );
        return;
      }

      const reward = affordable[0]!;
      const response = await post('/api/points/redemptions', 'customer', {
        merchandise_id: reward.id,
      });
      expectStatus(response, 201, 'ajukan redeem');
      const redemption = parseBody(response, redemptionSchema, 'POST /api/points/redemptions');
      assert.equal(redemption.status, 'pending');
      assert.equal(redemption.points_used, reward.points_cost);
      remember('qaRedemptionId', redemption.id);

      // Poin ditahan saat pengajuan.
      const after = await get('/api/points/balance', 'customer');
      const newBalance = parseBody(after, balanceSchema, 'saldo setelah redeem').points_balance;
      assert.equal(newBalance, current - reward.points_cost, 'saldo tidak berkurang saat redeem');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-POINT-04',
    'Approval redeem oleh owner mengubah status',
    async () => {
      const id = recall('qaRedemptionId');
      if (!id) return;

      const approved = await patch(`/api/management/points/redemptions/${id}`, 'owner', {
        status: 'approved',
        notes: 'Disetujui QA',
      });
      expectStatus(approved, 200, 'approve redeem');
      const body = approved.body as { status: string };
      assert.equal(body.status, 'approved');

      const listed = await get('/api/management/points/redemptions?status=approved&limit=5', 'owner');
      expectStatus(listed, 200, 'daftar redemption approved');
      const summary = listed.body as { summary: { pending: number } };
      assert.ok(Number.isFinite(summary.summary.pending));
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-POINT-05',
    'Customer tidak dapat menulis ke ledger poin langsung',
    async () => {
      // Tidak ada endpoint tulis ledger untuk customer: semua jalur yang
      // mungkin dicoba klien harus ditolak, bukan diam-diam diterima.
      const attempts = [
        await post('/api/points/ledger', 'customer', { points_amount: 1000 }),
        await post('/api/points/adjust', 'customer', { customer_id: 'x', points_amount: 1000, description: 'qa' }),
        await patch('/api/management/points/adjust', 'customer', { points_amount: 1000 }),
      ];
      for (const attempt of attempts) {
        assert.ok(
          attempt.status === 404 || attempt.status === 403 || attempt.status === 405,
          `tulis ledger customer menjawab ${attempt.status}: ${attempt.text.slice(0, 160)}`,
        );
      }
    },
    { skip: offline },
  );
});
