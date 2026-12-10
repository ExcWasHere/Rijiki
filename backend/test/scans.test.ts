import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError } from '../src/shared/errors.ts';
import type { ValidatedImage } from '../src/shared/storage/image.ts';
import { predictShoe } from '../src/modules/scans/scans.ml.ts';
import { recommendService } from '../src/modules/scans/scans.recommendation.ts';
import type { MlClassResult } from '../src/modules/scans/scans.types.ts';

function condition(
  scores: Record<string, number>,
  coverage: Record<string, number> = {},
): MlClassResult {
  return {
    model: 'condition',
    model_version: 'condition-test',
    classes: Object.keys(scores),
    label: null,
    confidence: Math.max(0, ...Object.values(scores)),
    scores,
    coverage,
    instances: [],
  };
}

describe('recommendService', () => {
  it('prioritaskan sobek di atas noda', () => {
    const result = recommendService(condition({ rip: 0.61, dirty: 0.72 }));
    assert.equal(result?.serviceName, 'Jahit Sepatu');
  });

  it('noda luas jadi Deep Clean, noda sempit Reguler Treatment', () => {
    const heavy = recommendService(condition({ dirty: 0.8 }, { dirty: 0.3 }));
    const light = recommendService(condition({ dirty: 0.8 }, { dirty: 0.05 }));
    assert.equal(heavy?.serviceName, 'Deep Clean');
    assert.equal(light?.serviceName, 'Reguler Treatment');
  });

  it('yellowing dan sole terlepas punya layanan sendiri', () => {
    assert.equal(recommendService(condition({ yellowing: 0.5 }))?.serviceName, 'Unyellowing');
    assert.equal(recommendService(condition({ detached: 0.5 }))?.serviceName, 'Glue Repair Plus');
  });

  it('sepatu bersih jadi Reguler Treatment', () => {
    assert.equal(recommendService(condition({ normal: 0.9 }))?.serviceName, 'Reguler Treatment');
  });

  it('di bawah ambang semua -> null supaya UI minta pilih manual', () => {
    assert.equal(recommendService(condition({ dirty: 0.1, normal: 0.2 })), null);
  });
});

const PNG_1PX: ValidatedImage = {
  bytes: new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82,
  ]).buffer as ArrayBuffer,
  mime: 'image/png',
  ext: 'png',
};

const baseEnv = {
  SUPABASE_URL: 'http://localhost',
  SUPABASE_ANON_KEY: 'x',
  SUPABASE_SERVICE_ROLE_KEY: 'x',
  PUBLIC_ASSET_BASE_URL: 'http://localhost',
  ML_SERVICE_URL: process.env.ML_TEST_URL,
  ML_API_KEY: process.env.ML_TEST_KEY ?? 'testkey',
} as never;

/**
 * Test yang memanggil layanan ML sungguhan hanya jalan bila ML_TEST_URL diset,
 * mis. ML_TEST_URL=https://158.23.61.24.sslip.io ML_TEST_KEY=... npm test.
 * Tanpa itu CI tetap hijau karena runner tidak punya layanan ML.
 */
const liveUrl = process.env.ML_TEST_URL;

describe('predictShoe', () => {
  it('tanpa ML_SERVICE_URL -> 503 ml_not_configured', async () => {
    await assert.rejects(
      () =>
        predictShoe(
          { ...(baseEnv as object), ML_SERVICE_URL: undefined } as never,
          PNG_1PX,
          0.25,
        ),
      (e: unknown) => e instanceof AppError && e.status === 503 && e.code === 'ml_not_configured',
    );
  });

  it('layanan mati -> 502 ml_unavailable', async () => {
    await assert.rejects(
      () =>
        predictShoe(
          { ...(baseEnv as object), ML_SERVICE_URL: 'http://127.0.0.1:9' } as never,
          PNG_1PX,
          0.25,
        ),
      (e: unknown) => e instanceof AppError && e.status === 502 && e.code === 'ml_unavailable',
    );
  });

  it('API key salah -> 502 ml_unavailable', { skip: !liveUrl && 'ML_TEST_URL tidak diset' }, async () => {
    await assert.rejects(
      () => predictShoe({ ...(baseEnv as object), ML_API_KEY: 'salah' } as never, PNG_1PX, 0.25),
      (e: unknown) => e instanceof AppError && e.status === 502 && e.code === 'ml_unavailable',
    );
  });

  it('menerima hasil kedua model dari layanan ML', { skip: !liveUrl && 'ML_TEST_URL tidak diset' }, async () => {
    const result = await predictShoe(baseEnv, PNG_1PX, 0.25);
    assert.ok(result.condition.classes.includes('dirty'));
    assert.ok(result.material.classes.includes('canvas'));
    assert.match(result.condition.model_version, /^condition-[0-9a-f]{12}$/);
    assert.ok(result.timings_ms.total > 0);
  });
});
