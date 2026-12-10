import { AppError } from '../../shared/errors';
import type { ValidatedImage } from '../../shared/storage/image';
import type { Bindings } from '../../shared/types/env';
import type { MlPredictResult } from './scans.types';

/**
 * Timeout total ke layanan ML. Prediksi ~0,3 detik di VM 2 vCPU, tetapi bila VM
 * baru dinyalakan (auto-shutdown) atau model dimuat ulang, perlu waktu lebih.
 * 20 detik memberi ruang tanpa membuat request Flutter menggantung terlalu lama.
 */
const ML_TIMEOUT_MS = 20_000;

/**
 * Kirim foto ke layanan ML dan kembalikan hasil kedua model.
 *
 * Hono tetap satu-satunya gateway: Flutter tidak pernah memanggil ML langsung,
 * sehingga API key tidak pernah bocor ke aplikasi.
 */
export async function predictShoe(
  env: Bindings,
  image: ValidatedImage,
  conf: number,
): Promise<MlPredictResult> {
  if (!env.ML_SERVICE_URL) {
    console.error('scans: ML_SERVICE_URL belum diset');
    throw new AppError(503, 'ml_not_configured', 'Layanan analisis sepatu belum dikonfigurasi');
  }

  const form = new FormData();
  form.append('image', new File([image.bytes], `scan.${image.ext}`, { type: image.mime }));

  let response: Response;
  try {
    response = await fetch(`${env.ML_SERVICE_URL.replace(/\/+$/, '')}/predict?conf=${conf}`, {
      method: 'POST',
      headers: env.ML_API_KEY ? { 'X-API-Key': env.ML_API_KEY } : {},
      body: form,
      signal: AbortSignal.timeout(ML_TIMEOUT_MS),
    });
  } catch (e) {
    // Timeout, DNS, atau koneksi ditolak: bagi pengguna semuanya sama saja.
    console.error('scans: gagal memanggil layanan ML', e instanceof Error ? e.message : e);
    throw new AppError(502, 'ml_unavailable', 'Analisis sepatu sedang tidak tersedia. Coba lagi ya.');
  }

  if (!response.ok) {
    console.error(
      'scans: layanan ML membalas',
      response.status,
      await response.text().catch(() => ''),
    );
    throw new AppError(502, 'ml_unavailable', 'Analisis sepatu sedang tidak tersedia. Coba lagi ya.');
  }

  const payload = (await response.json().catch(() => null)) as MlPredictResult | null;
  if (!payload?.condition || !payload.material) {
    console.error('scans: bentuk respons ML tidak sesuai');
    throw new AppError(502, 'ml_unavailable', 'Analisis sepatu sedang tidak tersedia. Coba lagi ya.');
  }
  return payload;
}
