/**
 * Batas validasi respons backend.
 *
 * Suite QA membaca body JSON dari Worker (data eksternal). Alih-alih melakukan
 * cast inline, setiap bentuk yang dipakai test diparse zod sekali di sini —
 * bila backend berubah bentuk, test gagal dengan pesan jelas, bukan `undefined`.
 */
import { z } from 'zod';
import { QaHttpError, type QaResponse } from './http';

export class ShapeMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShapeMismatchError';
  }
}

export function parseBody<S extends z.ZodTypeAny>(
  response: QaResponse,
  schema: S,
  label: string,
): z.infer<S> {
  const result = schema.safeParse(response.body);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new ShapeMismatchError(
      `${label}: bentuk respons tidak sesuai (${detail}) — ${response.text.slice(0, 240)}`,
    );
  }
  return result.data;
}

/** `{ items: [...] }` generik. */
export function listSchema<T extends z.ZodTypeAny>(item: T) {
  return z.object({ items: z.array(item) });
}

export const serviceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  base_price: z.number(),
  is_active: z.boolean(),
});
export type ServiceItem = z.infer<typeof serviceSchema>;

export const orderItemSchema = z.object({
  id: z.string().uuid(),
  item_code: z.string(),
  service_name: z.string(),
  price: z.number(),
  quantity: z.number(),
  notes: z.string().nullable(),
});

export const orderSchema = z.object({
  id: z.string().uuid(),
  order_number: z.string(),
  status: z.string(),
  payment_status: z.string(),
  total_price: z.number(),
  subtotal: z.number(),
  discount_amount: z.number(),
  shipping_fee: z.number(),
  items: z.array(orderItemSchema),
  documentation: z
    .array(
      z.object({
        id: z.string(),
        type: z.string(),
        image_url: z.string(),
        order_item_id: z.string().nullable(),
      }),
    )
    .default([]),
  staff: z
    .object({
      next_status: z.string().nullable(),
      can_claim: z.boolean(),
      can_upload: z.record(z.boolean()).optional(),
    })
    .nullable()
    .default(null),
});
export type OrderBody = z.infer<typeof orderSchema>;

export const promoIdSchema = z.object({ id: z.string().uuid() });

export const paymentSchema = z.object({
  id: z.string().uuid(),
  order_id: z.string().uuid(),
  status: z.string(),
  amount: z.number(),
  qr_payload: z.string(),
  expires_at: z.string().nullable(),
});
export type PaymentBody = z.infer<typeof paymentSchema>;

export const threadSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      body: z.string(),
      sender_role: z.string(),
      mine: z.boolean(),
    }),
  ),
  unread: z.number(),
  closed: z.boolean(),
});

export const trackingSchema = z.object({
  active: z.boolean(),
  point: z
    .object({
      latitude: z.number(),
      longitude: z.number(),
      heading: z.number(),
      recorded_at: z.string(),
    })
    .nullable(),
  destination: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
  route: z.array(z.array(z.number())).nullable(),
  distance_km: z.number().nullable(),
  eta_minutes: z.number().nullable(),
  queue_position: z.number(),
  queue_size: z.number(),
});

export const scanSchema = z.object({
  id: z.string().uuid(),
  image_url: z.string(),
  predicted_shoe_type: z.string().nullable(),
  predicted_material: z.string().nullable(),
  predicted_condition: z.string().nullable(),
  recommended_service: z
    .object({ id: z.string(), name: z.string(), base_price: z.number() })
    .nullable(),
  recommendation_reason: z.string().nullable(),
  model_version: z.string().nullable(),
  analysis: z
    .object({
      condition: z.object({ label: z.string().nullable(), confidence: z.number() }),
      material: z.object({ label: z.string().nullable(), confidence: z.number() }),
      warnings: z.array(z.string()),
    })
    .optional(),
});
export type ScanBody = z.infer<typeof scanSchema>;

export const redemptionSchema = z.object({
  id: z.string().uuid(),
  status: z.string(),
  points_used: z.number(),
  reward_name: z.string(),
});

export const expenseDraftSchema = z.object({
  input_id: z.string(),
  status: z.enum(['draft', 'failed']),
  items: z.array(
    z.object({
      expense_type: z.string(),
      item_name: z.string(),
      amount: z.number(),
      confidence: z.number(),
      needs_review: z.boolean(),
    }),
  ),
  warnings: z.array(z.string()),
});
export type ExpenseDraftBody = z.infer<typeof expenseDraftSchema>;

export const workerSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  full_name: z.string(),
  email: z.string(),
  employee_code: z.string(),
  is_active: z.boolean(),
});

export const permissionPayloadSchema = z.object({
  permissions: z.array(z.string()),
  grants: z.array(
    z.object({
      permission: z.string(),
      granted_at: z.string(),
      granted_by_name: z.string().nullable(),
    }),
  ),
});

/** Pastikan respons bukan galat sebelum diparse bentuknya. */
export function assertOk(response: QaResponse, label: string): void {
  if (!response.ok) {
    throw new QaHttpError(`${label}: HTTP ${response.status} — ${response.text.slice(0, 240)}`, response);
  }
}
