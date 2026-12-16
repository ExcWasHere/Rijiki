import { AppError } from '../../shared/errors';
import { getAiConfig } from '../../shared/ai/config';
import { readImageFile } from '../../shared/storage/image';
import { buildKey, deleteObject, putImage } from '../../shared/storage/r2';
import type { Bindings } from '../../shared/types/env';
import type { AuthContextUser } from '../../shared/types/user';
import { predictShoeWithAi } from './scans.ai';
import { predictShoe } from './scans.ml';
import { recommendService } from './scans.recommendation';
import {
  findCustomerProfileId,
  findScanOwner,
  findScanRow,
  findServiceIdByName,
  insertScanRow,
} from './scans.repo';
import type { ScanRow } from './scans.repo';
import type { MlPredictResult, ScanResultView } from './scans.types';

/** Foto scan disimpan di bucket privat (`scans/`), sesuai PRD Bagian 22. */
export const SCAN_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const DEFAULT_CONF = 0.25;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ScanSummary = Omit<ScanResultView, 'analysis'>;

function toSummary(row: ScanRow): ScanSummary {
  return {
    id: row.id,
    image_url: row.image_url,
    predicted_shoe_type: row.predicted_shoe_type,
    shoe_type_confidence: row.shoe_type_confidence,
    predicted_material: row.predicted_material,
    material_confidence: row.material_confidence,
    predicted_condition: row.predicted_condition,
    condition_confidence: row.condition_confidence,
    recommended_service: row.service,
    recommendation_reason: null,
    model_version: row.model_version,
    created_at: row.created_at,
  };
}

/**
 * POST /api/scans — minta analisis ke layanan ML, simpan foto, simpan hasil.
 *
 * Urutan: ML lebih dulu (supaya foto yang gagal dianalisis tidak perlu disimpan),
 * lalu unggah ke R2, lalu insert. Bila insert gagal, objek R2 yang baru diunggah
 * dihapus agar tidak menjadi sampah — pola yang sama dengan modul media.
 */
export async function createScan(
  env: Bindings,
  ctx: AuthContextUser,
  body: Record<string, unknown>,
  conf: number | undefined,
): Promise<ScanResultView> {
  if (ctx.user.role !== 'customer') {
    throw new AppError(403, 'forbidden', 'Scan hanya untuk akun customer');
  }

  const customerId = await findCustomerProfileId(env, ctx.user.id);
  if (!customerId) {
    throw new AppError(409, 'profile_incomplete', 'Lengkapi profil dulu sebelum scan sepatu');
  }

  const image = await readImageFile(body['image'], SCAN_IMAGE_MAX_BYTES);
  const shoeId = typeof body['shoe_id'] === 'string' && body['shoe_id'] ? body['shoe_id'] : null;

  let analysis: MlPredictResult;
  try {
    analysis = await predictShoe(env, image, conf ?? DEFAULT_CONF);
  } catch (mlError) {
    const aiConfig = getAiConfig(env);
    if (!aiConfig) throw mlError;

    console.warn(
      'scans: layanan ML gagal, beralih ke InferHub',
      mlError instanceof Error ? mlError.message : mlError,
    );
    try {
      analysis = await predictShoeWithAi(aiConfig, image);
    } catch (aiError) {
      console.error(
        'scans: fallback InferHub juga gagal',
        aiError instanceof Error ? aiError.message : aiError,
      );
      throw new AppError(502, 'ml_unavailable', 'Analisis sepatu sedang tidak tersedia. Coba lagi ya.');
    }
  }

  const key = buildKey('scans', ctx.user.id, image.ext);
  await putImage(env, 'private', key, image);

  const warnings: string[] = [];
  if (analysis.condition.label === null) {
    warnings.push('model tidak menemukan kondisi sepatu di foto');
  }

  let recommendedServiceId: string | null = null;
  const recommendation = recommendService(analysis.condition);
  if (recommendation) {
    recommendedServiceId = await findServiceIdByName(env, recommendation.serviceName);
    if (!recommendedServiceId) {
      warnings.push(`layanan "${recommendation.serviceName}" belum ada di CMS`);
    }
  } else {
    warnings.push('kondisi tidak dikenali; pilih layanan manual');
  }

  try {
    const row = await insertScanRow(env, {
      customerId,
      shoeId,
      imageKey: key,
      predictedMaterial: analysis.material.label,
      materialConfidence: analysis.material.confidence,
      predictedCondition: analysis.condition.label,
      conditionConfidence: analysis.condition.confidence,
      recommendedServiceId,
      modelVersion: analysis.condition.model_version,
    });

    return {
      ...toSummary(row),
      // Alasan hanya tersedia saat POST; kolomnya tidak disimpan di database.
      recommendation_reason: recommendation?.reason ?? null,
      analysis: { condition: analysis.condition, material: analysis.material, warnings },
    };
  } catch (e) {
    await deleteObject(env, 'private', key).catch(() => undefined);
    throw e;
  }
}

/**
 * GET /api/scans/:id — customer pemilik scan atau Owner (PRD Bagian 22).
 * Balasan 404 (bukan 403) untuk scan orang lain, agar keberadaan data tidak bocor.
 */
export async function getScan(
  env: Bindings,
  ctx: AuthContextUser,
  id: string,
): Promise<ScanSummary> {
  if (!UUID_RE.test(id)) throw new AppError(404, 'scan_not_found', 'Hasil scan tidak ditemukan');

  const owner = await findScanOwner(env, id);
  if (!owner) throw new AppError(404, 'scan_not_found', 'Hasil scan tidak ditemukan');

  if (!ctx.ownerBypass) {
    const customerId = await findCustomerProfileId(env, ctx.user.id);
    if (!customerId || customerId !== owner) {
      throw new AppError(404, 'scan_not_found', 'Hasil scan tidak ditemukan');
    }
  }

  const row = await findScanRow(env, id);
  if (!row) throw new AppError(404, 'scan_not_found', 'Hasil scan tidak ditemukan');
  return toSummary(row);
}
