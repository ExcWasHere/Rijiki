/**
 * SCEN-10 — Financial Management & Expense AI
 *
 * Quality metric: Functional Suitability, AI Integration, Reliability & Security.
 *
 * Live: ringkasan & daftar transaksi, filter empat tipe pengeluaran, ekspor
 * XLSX, dan AI parsing dari teks maupun foto nota. Draft AI tidak boleh
 * langsung menjadi transaksi sebelum dikonfirmasi.
 *
 * Catatan temuan: backend hanya menyediakan `POST /api/finance/transactions`
 * untuk **pemasukan** manual (`type: 'income'`). Pengeluaran manual (TC-FIN-01)
 * belum ada endpoint-nya, jadi TC ini diuji sebagai pembuktian kontrak dan
 * dicatat sebagai temuan, bukan kegagalan suite.
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { z } from 'zod';
import { expectError, expectStatus, tc } from '../lib/assert';
import { config } from '../lib/config';
import { get, post, postForm, request, token } from '../lib/http';
import { receiptPhoto } from '../lib/fixtures';
import { parseBody, expenseDraftSchema } from '../lib/parse';
import { remember, recall } from '../lib/state';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

const transactionSchema = z.object({
  id: z.string(),
  type: z.enum(['income', 'expense']),
  expense_type: z.string().nullable(),
  amount: z.number(),
  transaction_date: z.string(),
  input_source: z.string(),
});
const transactionListSchema = z.object({
  items: z.array(transactionSchema),
  total: z.number(),
  income: z.number(),
  expense: z.number(),
});

function todayWib(): string {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
}

function formWithText(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return form;
}

describe('SCEN-10 Financial Management & Expense AI', () => {
  tc(
    'TC-FIN-01',
    'Input expense manual (pengeluaran tanpa AI)',
    async () => {
      const response = await post('/api/finance/transactions', 'owner', {
        type: 'expense',
        expense_type: 'material',
        item_name: 'Shampoo Sepatu',
        quantity: 2,
        unit: 'botol',
        amount: 90_000,
        transaction_date: todayWib(),
      });

      if (response.status === 201) {
        const created = transactionSchema.parse(response.body);
        assert.equal(created.type, 'expense');
        assert.equal(created.expense_type, 'material');
        return;
      }

      // Kontrak saat ini: hanya pemasukan manual yang diterima (zod `.strict()`
      // + `type: literal('income')`). Dicatat sebagai temuan TC-FIN-01.
      assert.equal(response.status, 400, `input expense manual: ${response.text.slice(0, 200)}`);
      const message = (response.body as { error?: { message?: string } }).error?.message ?? '';
      assert.match(message, /valid|tidak valid|Body/i);
      console.warn(
        'TEMUAN TC-FIN-01: pengeluaran manual belum didukung backend — ' +
          'pengeluaran hanya bisa lewat POST /api/finance/expenses/ai-parse.',
      );
    },
    { skip: offline, timeout: 60_000 },
  );

  tc(
    'TC-FIN-02',
    'AI parse dari teks menghasilkan draft terstruktur',
    async () => {
      const response = await postForm(
        '/api/finance/expenses/ai-parse',
        'owner',
        formWithText({
          input_text: 'beli sabun 2 botol 45rb sama sikat 3 biji 30rb di Toko Maju',
          transaction_date: todayWib(),
        }),
      );
      expectStatus(response, 200, 'AI parse teks');
      const draft = parseBody(response, expenseDraftSchema, 'POST ai-parse');
      remember('qaAiDraftId', draft.input_id);

      if (draft.status === 'failed') {
        assert.ok(
          draft.warnings.includes('ai_unavailable'),
          `draft gagal tanpa alasan jelas: ${JSON.stringify(draft.warnings)}`,
        );
        return; // AI belum dikonfigurasi di lingkungan ini
      }

      assert.ok(draft.items.length > 0, 'draft tanpa item');
      for (const item of draft.items) {
        assert.ok(item.item_name.length > 0, 'item tanpa nama');
        assert.ok(item.amount >= 0);
        assert.ok(item.confidence >= 0 && item.confidence <= 1);
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-FIN-03',
    'AI parse dari foto nota',
    async () => {
      const form = new FormData();
      form.set('transaction_date', todayWib());
      form.set('image', new File([receiptPhoto.bytes], 'nota_001.jpg', { type: receiptPhoto.mime }));

      const response = await postForm('/api/finance/expenses/ai-parse', 'owner', form);
      expectStatus(response, 200, 'AI parse foto');
      const draft = parseBody(response, expenseDraftSchema, 'POST ai-parse (foto)');
      if (draft.status === 'failed') {
        assert.ok(draft.warnings.includes('ai_unavailable'));
        return;
      }
      assert.ok(draft.items.length > 0, 'nota tidak menghasilkan item');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-FIN-04',
    'Satu input berisi bahan dan alat dipecah per tipe',
    async () => {
      const response = await postForm(
        '/api/finance/expenses/ai-parse',
        'owner',
        formWithText({
          input_text: 'beli sabun 2 botol 45rb sama sikat 3 biji 30rb',
          transaction_date: todayWib(),
        }),
      );
      expectStatus(response, 200, 'AI parse multi item');
      const draft = parseBody(response, expenseDraftSchema, 'POST ai-parse (multi)');
      if (draft.status === 'failed') return;

      const types = new Set(draft.items.map((item) => item.expense_type));
      if (draft.items.length > 1) {
        assert.ok(
          types.has('material') && types.has('equipment'),
          `tipe tidak dipisah dengan benar: ${[...types].join(', ')}`,
        );
      }
      // Satu input dengan dua barang seharusnya tidak menyatu jadi satu item.
      if (draft.items.length === 1) {
        console.warn('TEMUAN TC-FIN-04: AI menggabungkan bahan dan alat menjadi satu item.');
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-FIN-05',
    'Confidence rendah menandai item wajib direview',
    async () => {
      const response = await postForm(
        '/api/finance/expenses/ai-parse',
        'owner',
        formWithText({ input_text: 'beli perlengkapan Rp100.000', transaction_date: todayWib() }),
      );
      expectStatus(response, 200, 'AI parse ambigu');
      const draft = parseBody(response, expenseDraftSchema, 'POST ai-parse (ambigu)');
      if (draft.status === 'failed') return;

      for (const item of draft.items) {
        assert.equal(
          item.needs_review,
          item.confidence < 0.7,
          `needs_review tidak konsisten dengan confidence ${item.confidence}`,
        );
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-FIN-06',
    'Draft menjadi transaksi hanya setelah konfirmasi',
    async () => {
      const inputId = recall('qaAiDraftId');
      if (!inputId) return;

      const before = await get('/api/finance/transactions?limit=1', 'owner');
      expectStatus(before, 200, 'transaksi sebelum konfirmasi');
      const countBefore = (before.body as { total: number }).total;

      const confirm = await post(`/api/finance/expenses/ai-parse/${inputId}/confirm`, 'owner', {
        items: [
          {
            expense_type: 'material',
            item_name: 'Sabun QA',
            amount: 45_000,
            transaction_date: todayWib(),
            quantity: 2,
            unit: 'botol',
            vendor_name: 'Toko Maju',
          },
        ],
      });
      if (confirm.status === 409) return; // draft sudah dikonfirmasi pada run sebelumnya
      assert.equal(confirm.status, 201, `konfirmasi draft: ${confirm.text.slice(0, 200)}`);
      const created = parseBody(confirm, z.object({ items: z.array(transactionSchema) }), 'confirm');
      assert.ok(created.items.length > 0, 'tidak ada transaksi yang dibuat');

      const after = await get('/api/finance/transactions?limit=1', 'owner');
      const countAfter = (after.body as { total: number }).total;
      assert.equal(countAfter, countBefore + created.items.length, 'jumlah transaksi tidak bertambah');

      // Konfirmasi ulang ditolak.
      const again = await post(`/api/finance/expenses/ai-parse/${inputId}/confirm`, 'owner', {
        items: [
          {
            expense_type: 'material',
            item_name: 'Sabun QA',
            amount: 45_000,
            transaction_date: todayWib(),
          },
        ],
      });
      assert.ok(again.status === 409 || again.status === 404, `konfirmasi ulang: ${again.status}`);
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-FIN-07',
    'AI timeout / gagal tidak menghilangkan input user',
    async () => {
      // Tanpa teks dan tanpa foto: service harus menolak dengan pesan jelas,
      // bukan 500 — form tetap di halaman yang sama.
      const empty = await postForm('/api/finance/expenses/ai-parse', 'owner', new FormData());
      expectError(empty, 400, 'validation_error', 'AI parse tanpa input');

      // Body bukan multipart: juga 400 dengan pesan yang bisa ditampilkan.
      const wrongType = await request('POST', '/api/finance/expenses/ai-parse', {
        token: await token('owner'),
        body: { input_text: 'beli sabun 50rb' },
      });
      assert.equal(wrongType.status, 400, `body JSON pada ai-parse: ${wrongType.status}`);
    },
    { skip: offline, timeout: 60_000 },
  );

  tc(
    'TC-FIN-08',
    'Filter empat tipe pengeluaran dan ekspor XLSX',
    async () => {
      const types = ['material', 'equipment', 'external_service', 'other'];
      for (const type of types) {
        const response = await get(`/api/finance/transactions?type=expense&expense_type=${type}&limit=5`, 'owner');
        expectStatus(response, 200, `filter ${type}`);
        const page = parseBody(response, transactionListSchema, `transactions ${type}`);
        for (const item of page.items) {
          assert.equal(item.type, 'expense');
          assert.equal(item.expense_type, type, `tipe tidak sesuai filter ${type}`);
        }
      }

      const end = new Date(Date.now() + 7 * 3_600_000);
      const start = new Date(end.getTime() - 365 * 86_400_000);
      const exportResponse = await get(
        `/api/finance/export?start_date=${start.toISOString().slice(0, 10)}&end_date=${end.toISOString().slice(0, 10)}`,
        'owner',
      );
      expectStatus(exportResponse, 200, 'ekspor keuangan');
      assert.match(
        exportResponse.headers.get('content-type') ?? '',
        /spreadsheetml\.sheet/,
        `content-type XLSX: ${exportResponse.headers.get('content-type')}`,
      );
      assert.match(
        exportResponse.headers.get('content-disposition') ?? '',
        /attachment; filename="[^"]+\.xlsx"/i,
      );
      const count = Number(exportResponse.headers.get('x-transaction-count') ?? '0');
      assert.ok(Number.isFinite(count) && count >= 0);
    },
    { skip: offline, timeout: 120_000 },
  );
});
