/**
 * SCEN-03 — Shoe Scan & ML Recommendation
 *
 * Quality metric: Functional Suitability, ML Integration & Business Rule.
 *
 * Offline: aturan rekomendasi (kondisi -> layanan) dan prinsip "hasil ML bukan
 * keputusan final" diuji langsung pada fungsi murni `recommendService`.
 * Live: unggah foto ke layanan ML, penolakan berkas non-gambar, dan kelengkapan
 * tiga output (tipe, material, kondisi).
 */
import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { recommendService } from '../../../src/modules/scans/scans.recommendation';
import type { MlClassResult } from '../../../src/modules/scans/scans.types';
import { expectError, expectStatus, tc } from '../lib/assert';
import { config } from '../lib/config';
import { post, postForm } from '../lib/http';
import { formWith, pdfDocument, shoePhoto, textDocument } from '../lib/fixtures';
import { parseBody, scanSchema, type ScanBody } from '../lib/parse';

const live = config.live;
const offline = live ? undefined : 'Butuh jaringan (mode offline)';

function condition(
  scores: Record<string, number>,
  coverage: Record<string, number> = {},
): MlClassResult {
  return {
    model: 'condition',
    model_version: 'qa-test',
    classes: Object.keys(scores),
    label: null,
    confidence: Math.max(0, ...Object.values(scores)),
    scores,
    coverage,
    instances: [],
  };
}

describe('SCEN-03 Shoe Scan & ML Recommendation', () => {
  tc(
    'TC-ML-03',
    'Berkas non-gambar ditolak sebelum dikirim ke ML',
    async () => {
      const pdf = await post('/api/scans', 'customer');
      // POST tanpa body: harus 400/415, bukan 500.
      assert.ok(
        pdf.status === 400 || pdf.status === 415 || pdf.status === 422,
        `scan tanpa berkas menjawab ${pdf.status}`,
      );
    },
    { skip: offline },
  );

  tc(
    'TC-ML-03b',
    'Berkas PDF dan TXT ditolak dengan unsupported_media_type',
    async () => {
      for (const fixture of [pdfDocument, textDocument]) {
        const response = await postForm('/api/scans', 'customer', formWith(fixture));
        expectError(response, 415, 'unsupported_media_type', `scan ${fixture.name}`);
      }
    },
    { skip: offline },
  );

  tc(
    'TC-ML-01',
    'Upload foto sepatu valid diproses layanan ML',
    async (t) => {
      const response = await postForm('/api/scans', 'customer', formWith(shoePhoto));
      if (response.status === 503 || response.status === 502) {
        const code = (response.body as { error?: { code?: string } }).error?.code;
        console.warn(`TEMUAN TC-ML-01: layanan ML tidak tersedia (${code}).`);
        t.skip(`Layanan ML tidak tersedia (${code}) — Azure VM mati atau timeout`);
        return;
      }
      expectStatus(response, 201, 'scan foto valid');
      const scan = parseBody(response, scanSchema, 'POST /api/scans');
      assert.ok(scan.id.length > 0);
      assert.ok(scan.image_url.length > 0, 'foto scan tidak disimpan');
      assert.ok(scan.model_version, 'model_version kosong');
    },
    { skip: offline, timeout: 120_000 },
  );

  tc(
    'TC-ML-04',
    'Recognition menghasilkan tipe, material, dan kondisi',
    async (t) => {
      const response = await postForm('/api/scans', 'customer', formWith(shoePhoto));
      if (response.status === 503 || response.status === 502) {
        const code = (response.body as { error?: { code?: string } }).error?.code;
        t.skip(`Layanan ML tidak tersedia (${code})`);
        return;
      }
      expectStatus(response, 201, 'scan tiga output');
      const scan: ScanBody = parseBody(response, scanSchema, 'POST /api/scans');
      assert.ok('predicted_shoe_type' in scan, 'shoe type tidak ada di respons');
      assert.ok('predicted_material' in scan, 'material tidak ada di respons');
      assert.ok('predicted_condition' in scan, 'condition tidak ada di respons');
      assert.ok(scan.analysis, 'rincian analysis tidak dikirim pada POST');
      assert.ok(Array.isArray(scan.analysis!.warnings));
      // Foto sintetis bisa saja tidak dikenali; yang penting kontraknya utuh
      // dan hasil kosong dilaporkan lewat warnings, bukan galat 500.
      if (scan.predicted_condition === null) {
        assert.ok(
          scan.analysis!.warnings.some((warning) => /kondisi/i.test(warning)),
          'kondisi null tanpa peringatan ke pengguna',
        );
      }
    },
    { skip: offline, timeout: 120_000 },
  );

  tc('TC-ML-05', 'Rekomendasi layanan mengikuti aturan kondisi', () => {
    // Aturan yang dikonfigurasi (scans.recommendation.ts):
    // sobek > noda luas > noda sempit > yellowing > sol lepas > bersih.
    assert.equal(recommendService(condition({ rip: 0.7, dirty: 0.9 }))?.serviceName, 'Jahit Sepatu');
    assert.equal(
      recommendService(condition({ dirty: 0.8 }, { dirty: 0.35 }))?.serviceName,
      'Deep Clean',
    );
    assert.equal(
      recommendService(condition({ dirty: 0.8 }, { dirty: 0.05 }))?.serviceName,
      'Reguler Treatment',
    );
    assert.equal(recommendService(condition({ yellowing: 0.6 }))?.serviceName, 'Unyellowing');
    assert.equal(recommendService(condition({ detached: 0.6 }))?.serviceName, 'Glue Repair Plus');
    assert.equal(recommendService(condition({ normal: 0.9 }))?.serviceName, 'Reguler Treatment');
  });

  tc('TC-ML-06', 'Hasil ML bukan keputusan final (di bawah ambang = pilih manual)', () => {
    const weak = recommendService(condition({ dirty: 0.12, normal: 0.2 }));
    assert.equal(weak, null, 'kondisi tidak yakin seharusnya tidak memaksa rekomendasi');

    // Order yang dibuat dari rekomendasi tetap berupa order biasa yang bisa
    // dikoreksi worker (layanan dipilih customer, bukan dikunci sistem).
    const reason = recommendService(condition({ dirty: 0.8 }, { dirty: 0.4 }))?.reason;
    assert.ok(reason && reason.length > 0, 'rekomendasi tanpa alasan untuk ditampilkan');
  });
});
