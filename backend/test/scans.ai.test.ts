import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseScanAiContent } from '../src/modules/scans/scans.ai';
import { getAiConfig } from '../src/shared/ai/config';

describe('scan AI fallback', () => {
  it('memetakan balasan JSON model vision ke bentuk MlPredictResult', () => {
    const result = parseScanAiContent(
      JSON.stringify({
        material: { label: 'leather', confidence: 0.82 },
        condition: { label: 'dirty', confidence: 91, coverage: 24 },
      }),
      'inferhub:cbcn/deepseek-v4.1-flash',
    );

    assert.equal(result.material.label, 'leather');
    assert.equal(result.material.confidence, 0.82);
    assert.equal(result.condition.label, 'dirty');
    assert.equal(result.condition.confidence, 0.91);
    assert.equal(result.condition.coverage['dirty'], 0.24);
    assert.equal(result.condition.model_version, 'inferhub:cbcn/deepseek-v4.1-flash');
  });

  it('menerima alias label dan membungkus blok kode', () => {
    const result = parseScanAiContent(
      '```json\n{"material":"suede","condition":"torn"}\n```',
      'test',
    );

    assert.equal(result.material.label, 'suede');
    assert.equal(result.condition.label, 'rip');
    assert.equal(result.condition.confidence > 0, true);
  });

  it('menolak balasan yang bukan JSON terstruktur', () => {
    assert.throws(() => parseScanAiContent('maaf, bukan json', 'test'));
  });

  it('memakai model cbcn default dan memetakan model lama cb/', () => {
    const base = {
      AI_API_KEY: 'test-key',
    } as never;
    const fallback = getAiConfig({ ...base, AI_MODEL: 'cb/deepseek-v4.1-flash' } as never);
    const defaultValue = getAiConfig(base);
    const custom = getAiConfig({ ...base, AI_MODEL: 'cbcn/other' } as never);

    assert.equal(fallback?.model, 'cbcn/deepseek-v4.1-flash');
    assert.equal(defaultValue?.model, 'cbcn/deepseek-v4.1-flash');
    assert.equal(custom?.model, 'cbcn/other');
  });
});
