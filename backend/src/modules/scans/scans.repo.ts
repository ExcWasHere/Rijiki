import { getSupabaseAdmin } from '../../config/supabase';
import { AppError } from '../../shared/errors';
import type { Bindings } from '../../shared/types/env';
import { toNumberOrNull } from '../../shared/utils/number';

const SCAN_COLUMNS =
  'id, image_url, predicted_shoe_type, shoe_type_confidence, predicted_material, ' +
  'material_confidence, predicted_condition, condition_confidence, recommended_service_id, ' +
  'model_version, created_at, service:services(id, name, category, base_price)';

export interface ScanRow {
  id: string;
  image_url: string;
  predicted_shoe_type: string | null;
  shoe_type_confidence: number | null;
  predicted_material: string | null;
  material_confidence: number | null;
  predicted_condition: string | null;
  condition_confidence: number | null;
  recommended_service_id: string | null;
  model_version: string | null;
  created_at: string;
  service: { id: string; name: string; category: string | null; base_price: number } | null;
}

/** Supabase mengembalikan numeric sebagai string; samakan tipe untuk Flutter. */
function normalize(row: Record<string, unknown>): ScanRow {
  const service = row['service'] as Record<string, unknown> | null;
  return {
    id: row['id'] as string,
    image_url: row['image_url'] as string,
    predicted_shoe_type: (row['predicted_shoe_type'] as string | null) ?? null,
    shoe_type_confidence: toNumberOrNull(row['shoe_type_confidence']),
    predicted_material: (row['predicted_material'] as string | null) ?? null,
    material_confidence: toNumberOrNull(row['material_confidence']),
    predicted_condition: (row['predicted_condition'] as string | null) ?? null,
    condition_confidence: toNumberOrNull(row['condition_confidence']),
    recommended_service_id: (row['recommended_service_id'] as string | null) ?? null,
    model_version: (row['model_version'] as string | null) ?? null,
    created_at: row['created_at'] as string,
    service: service
      ? {
          id: service['id'] as string,
          name: service['name'] as string,
          category: (service['category'] as string | null) ?? null,
          base_price: toNumberOrNull(service['base_price']) ?? 0,
        }
      : null,
  };
}

export async function findCustomerProfileId(
  env: Bindings,
  userId: string,
): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin(env)
    .from('customer_profiles')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    console.error('scans: gagal memuat customer_profiles', error.message);
    throw new AppError(500, 'scan_failed', 'Gagal memuat profil customer');
  }
  return (data as { id: string } | null)?.id ?? null;
}

/** Layanan aktif berdasarkan nama; null bila CMS belum punya layanan itu. */
export async function findServiceIdByName(env: Bindings, name: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin(env)
    .from('services')
    .select('id')
    .eq('name', name)
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    // Tidak fatal: hasil scan tetap disimpan, rekomendasi dibiarkan kosong.
    console.error('scans: gagal memuat services', error.message);
    return null;
  }
  return (data as { id: string } | null)?.id ?? null;
}

export async function insertScanRow(
  env: Bindings,
  params: {
    customerId: string;
    shoeId: string | null;
    imageKey: string;
    predictedMaterial: string | null;
    materialConfidence: number | null;
    predictedCondition: string | null;
    conditionConfidence: number | null;
    recommendedServiceId: string | null;
    modelVersion: string;
  },
): Promise<ScanRow> {
  const { data, error } = await getSupabaseAdmin(env)
    .from('scan_results')
    .insert({
      customer_id: params.customerId,
      shoe_id: params.shoeId,
      image_url: params.imageKey,
      // Model tipe sepatu belum ada; kolomnya NULLABLE jadi dibiarkan kosong.
      predicted_shoe_type: null,
      shoe_type_confidence: null,
      predicted_material: params.predictedMaterial,
      material_confidence: params.materialConfidence,
      predicted_condition: params.predictedCondition,
      condition_confidence: params.conditionConfidence,
      recommended_service_id: params.recommendedServiceId,
      model_version: params.modelVersion,
    })
    .select(SCAN_COLUMNS)
    .single();

  if (error || !data) {
    console.error('scans: gagal menyimpan scan_results', error?.message);
    throw new AppError(500, 'scan_failed', 'Gagal menyimpan hasil scan. Coba lagi ya.');
  }
  return normalize(data as unknown as Record<string, unknown>);
}

export async function findScanRow(env: Bindings, id: string): Promise<ScanRow | null> {
  const { data, error } = await getSupabaseAdmin(env)
    .from('scan_results')
    .select(SCAN_COLUMNS)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('scans: gagal memuat scan_results', error.message);
    throw new AppError(500, 'scan_failed', 'Gagal memuat hasil scan');
  }
  return data ? normalize(data as unknown as Record<string, unknown>) : null;
}

/** Pemilik scan (customer_profiles.id) untuk pemeriksaan akses. */
export async function findScanOwner(env: Bindings, id: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin(env)
    .from('scan_results')
    .select('customer_id')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('scans: gagal memeriksa pemilik scan', error.message);
    throw new AppError(500, 'scan_failed', 'Gagal memuat hasil scan');
  }
  return (data as { customer_id: string } | null)?.customer_id ?? null;
}
