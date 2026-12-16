import { z } from 'zod';
import { AppError } from '../../shared/errors';
import type { ValidatedImage } from '../../shared/storage/image';
import type { AiConfig } from '../../shared/ai/config';
import { extractJsonObject } from '../../shared/ai/json';
import { arrayBufferToBase64 } from '../../shared/utils/base64';
import type { MlClassResult, MlPredictResult } from './scans.types';

/** Batas waktu fallback InferHub; ML utama punya batas 20 detik. */
const AI_TIMEOUT_MS = 20_000;

const rawObjectSchema = z.record(z.unknown());
const completionSchema = z
  .object({
    choices: z
      .array(
        z.object({
          message: z.object({ content: z.unknown() }).passthrough(),
        }).passthrough(),
      )
      .optional(),
  })
  .passthrough();
const contentPartsSchema = z.array(z.object({ text: z.string().optional() }).passthrough());

const CONDITION_CLASSES = [
  'color_change',
  'detached',
  'dirty',
  'normal',
  'rip',
  'yellowing',
] as const;
const MATERIAL_CLASSES = ['canvas', 'leather', 'mesh', 'suede'] as const;

const CONDITION_ALIASES: Record<string, string> = {
  clean: 'normal',
  torn: 'rip',
  tear: 'rip',
  stained: 'dirty',
  stain: 'dirty',
  yellow: 'yellowing',
  faded: 'color_change',
  detached_sole: 'detached',
  sole_detached: 'detached',
};

const SYSTEM_PROMPT = [
  'Kamu analis kondisi sepatu untuk layanan cuci sepatu Rijiki.',
  'Lihat foto sepatu lalu tentukan material dan kondisi yang paling terlihat.',
  'Balas HANYA JSON valid tanpa penjelasan atau blok kode, dengan bentuk:',
  '{"material":{"label":"canvas|leather|mesh|suede","confidence":0.0},"condition":{"label":"color_change|detached|dirty|normal|rip|yellowing","confidence":0.0,"coverage":0.0}}',
  'Aturan:',
  '- label material wajib salah satu dari: canvas, leather, mesh, suede.',
  '- label condition wajib salah satu dari: color_change, detached, dirty, normal, rip, yellowing.',
  '- confidence berupa angka 0 sampai 1.',
  '- coverage berupa angka 0 sampai 1: perkiraan porsi luas sepatu yang menunjukkan kondisi tersebut; 0 untuk normal.',
  '- Pilih satu label kondisi yang paling menonjol; dahulukan kerusakan (rip, detached, yellowing) daripada noda.',
].join('\n');

function normalizeLabel(
  value: unknown,
  allowed: readonly string[],
  aliases: Record<string, string> = {},
): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim().toLowerCase();
  if (allowed.includes(raw)) return raw;
  const aliased = aliases[raw];
  return aliased && allowed.includes(aliased) ? aliased : null;
}

function unitNumber(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  // Sebagian model mengirim persentase 0..100 alih-alih 0..1.
  const normalized = n > 1 && n <= 100 ? n / 100 : n;
  return Math.min(Math.max(normalized, 0), 1);
}

function contentText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  const parsed = contentPartsSchema.safeParse(value);
  if (!parsed.success) return null;
  const parts = parsed.data.map((part) => part.text ?? '').filter(Boolean);
  return parts.length > 0 ? parts.join('\n') : null;
}

function toClassResult(
  model: 'condition' | 'material',
  modelVersion: string,
  classes: readonly string[],
  raw: unknown,
  fallbackLabel: unknown,
  fallbackConfidence: unknown,
): MlClassResult {
  const parsed = rawObjectSchema.safeParse(raw);
  const obj = parsed.success ? parsed.data : {};
  const isCondition = model === 'condition';
  const allowed = isCondition ? CONDITION_CLASSES : MATERIAL_CLASSES;
  const aliases = isCondition ? CONDITION_ALIASES : {};
  const label =
    normalizeLabel(obj['label'], allowed, aliases) ??
    normalizeLabel(raw, allowed, aliases) ??
    normalizeLabel(fallbackLabel, allowed, aliases);
  const confidence =
    unitNumber(obj['confidence'] ?? fallbackConfidence) ?? (label ? 0.5 : 0);
  const coverage = isCondition ? (unitNumber(obj['coverage']) ?? 0) : 0;

  return {
    model,
    model_version: modelVersion,
    classes: [...classes],
    label,
    confidence,
    scores: label ? { [label]: confidence } : {},
    coverage: label && isCondition ? { [label]: coverage } : {},
    instances: label ? [{ class: label, confidence, box: [] }] : [],
  };
}

/**
 * Ubah balasan JSON model vision menjadi bentuk yang sama dengan layanan ML.
 * Dipisah dari pemanggilan jaringan supaya bisa diuji tanpa InferHub.
 */
export function parseScanAiContent(content: string, modelVersion: string): MlPredictResult {
  const parsed = rawObjectSchema.safeParse(extractJsonObject(content));
  if (!parsed.success) {
    throw new Error('Balasan AI scan bukan JSON yang diharapkan');
  }

  const condition = toClassResult(
    'condition',
    modelVersion,
    CONDITION_CLASSES,
    parsed.data['condition'],
    parsed.data['condition_label'],
    parsed.data['condition_confidence'],
  );
  const material = toClassResult(
    'material',
    modelVersion,
    MATERIAL_CLASSES,
    parsed.data['material'],
    parsed.data['material_label'],
    parsed.data['material_confidence'],
  );

  return {
    condition,
    material,
    image: { width: 0, height: 0 },
    timings_ms: { total: 0 },
  };
}

/**
 * Fallback analisis sepatu lewat InferHub (model vision) bila layanan ML utama
 * tidak tersedia. Pengguna tidak perlu tahu penyedia mana yang menjawab.
 */
export async function predictShoeWithAi(
  config: AiConfig,
  image: ValidatedImage,
): Promise<MlPredictResult> {
  const startedAt = Date.now();
  const imageUrl = `data:${image.mime};base64,${arrayBufferToBase64(image.bytes)}`;

  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0,
        max_tokens: 300,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Analisis foto sepatu ini.' },
              { type: 'image_url', image_url: { url: imageUrl } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
  } catch (error) {
    console.error('scans.ai: gagal memanggil InferHub', error instanceof Error ? error.message : error);
    throw new AppError(502, 'ml_unavailable', 'Analisis sepatu sedang tidak tersedia. Coba lagi ya.');
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.error('scans.ai: InferHub membalas', response.status, detail.slice(0, 300));
    throw new AppError(502, 'ml_unavailable', 'Analisis sepatu sedang tidak tersedia. Coba lagi ya.');
  }

  const payload = completionSchema.safeParse(await response.json().catch(() => null));
  const content = payload.success
    ? contentText(payload.data.choices?.[0]?.message.content)
    : null;
  if (!content) {
    console.error('scans.ai: InferHub tidak mengembalikan konten');
    throw new AppError(502, 'ml_unavailable', 'Analisis sepatu sedang tidak tersedia. Coba lagi ya.');
  }

  try {
    const result = parseScanAiContent(content, `inferhub:${config.model}`);
    result.timings_ms.total = Date.now() - startedAt;
    return result;
  } catch (error) {
    console.error('scans.ai: balasan InferHub tidak valid', error instanceof Error ? error.message : error);
    throw new AppError(502, 'ml_unavailable', 'Analisis sepatu sedang tidak tersedia. Coba lagi ya.');
  }
}
