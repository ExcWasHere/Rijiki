import type { Context } from 'hono';
import { AppError } from '../../shared/errors';
import type { AppEnv } from '../../shared/types/env';
import { parseInput } from '../../shared/utils/validate';
import { createScanSchema } from './scans.schema';
import { SCAN_IMAGE_MAX_BYTES, createScan, getScan } from './scans.service';

const MULTIPART_OVERHEAD = 64 * 1024;
const MAX_SCAN_REQUEST_BYTES = SCAN_IMAGE_MAX_BYTES + MULTIPART_OVERHEAD;

/** POST /api/scans (multipart: image, shoe_id?, conf?). */
export async function createScanHandler(c: Context<AppEnv>) {
  const declaredLength = Number(c.req.header('Content-Length') ?? 0);
  if (declaredLength > MAX_SCAN_REQUEST_BYTES) {
    throw new AppError(413, 'file_too_large', 'Ukuran gambar maksimal 5 MB');
  }

  const body = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
  const input = parseInput(createScanSchema, {
    shoe_id: typeof body['shoe_id'] === 'string' ? body['shoe_id'] : undefined,
    conf: typeof body['conf'] === 'string' ? body['conf'] : undefined,
  });

  const result = await createScan(c.env, c.get('user'), body, input.conf);
  return c.json(result, 201);
}

/** GET /api/scans/:id */
export async function getScanHandler(c: Context<AppEnv>) {
  return c.json(await getScan(c.env, c.get('user'), c.req.param('id') ?? ''));
}
