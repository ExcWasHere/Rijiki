/**
 * Fixture alur order untuk skenario live.
 *
 * Beberapa TC (tracking, dokumentasi, rating) butuh order yang **sudah lunas**
 * dan bisa diproses worker. Membayar QRIS sungguhan tidak mungkin otomatis,
 * jadi suite membuat order dengan dua promo 100% (potongan layanan + ongkir)
 * sehingga totalnya Rp 0. Backend menandai order Rp 0 sebagai lunas saat dibuat
 * (`markOrderPaidIfFree`), sehingga alur status bisa diuji penuh.
 *
 * Promo uji memakai kode berawalan `QA` + timestamp; pemanggil menonaktifkannya
 * lagi setelah selesai.
 */
import { setTimeout as setTimeoutPromise } from 'node:timers/promises';
import { expectStatus } from './assert';
import { shoePhoto, toFile } from './fixtures';
import { get, patch, post, postForm } from './http';
import {
  assertOk,
  listSchema,
  orderSchema,
  parseBody,
  promoIdSchema,
  serviceSchema,
  type OrderBody,
  type ServiceItem,
} from './parse';
import { remember } from './state';

export async function activeServices(): Promise<ServiceItem[]> {
  const response = await get('/api/services');
  assertOk(response, 'GET /api/services');
  return parseBody(response, listSchema(serviceSchema), 'GET /api/services').items;
}

/** Layanan aktif termurah — cukup untuk order uji. */
export async function cheapestService(): Promise<ServiceItem> {
  const services = await activeServices();
  if (services.length === 0) throw new Error('Tidak ada layanan aktif untuk data uji');
  return [...services].sort((a, b) => a.base_price - b.base_price)[0]!;
}

function dateWib(offsetDays = 0): string {
  return new Date(Date.now() + 7 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

export interface PromoBundle {
  subtotalCode: string;
  shippingCode: string;
  subtotalPromoId: string;
  shippingPromoId: string;
}

/**
 * Promo 100% layanan + 100% ongkir. Dua-duanya wajib: tanpa promo ongkir,
 * total masih sebesar ongkir sehingga order tidak otomatis lunas.
 */
export async function createFreePromos(): Promise<PromoBundle> {
  const stamp = String(Date.now()).slice(-7);
  const shared = {
    title: 'QA 100% (otomatis)',
    discount_type: 'percentage',
    discount_value: 100,
    start_date: dateWib(-1),
    end_date: dateWib(2),
    is_active: true,
  };

  const subtotal = await post('/api/promos', 'owner', {
    ...shared,
    code: `QAALL${stamp}`,
    applies_to: 'subtotal',
  });
  expectStatus(subtotal, 201, 'buat promo potongan 100%');
  const subtotalBody = parseBody(subtotal, promoIdSchema, 'POST /api/promos (subtotal)');

  const shipping = await post('/api/promos', 'owner', {
    ...shared,
    code: `QASHIP${stamp}`,
    applies_to: 'shipping',
  });
  expectStatus(shipping, 201, 'buat promo ongkir 100%');
  const shippingBody = parseBody(shipping, promoIdSchema, 'POST /api/promos (shipping)');

  const bundle: PromoBundle = {
    subtotalCode: `QAALL${stamp}`,
    shippingCode: `QASHIP${stamp}`,
    subtotalPromoId: subtotalBody.id,
    shippingPromoId: shippingBody.id,
  };
  remember('qaSubtotalPromoId', bundle.subtotalPromoId);
  remember('qaShippingPromoId', bundle.shippingPromoId);
  return bundle;
}

export async function deactivatePromo(promoId: string): Promise<void> {
  const response = await patch(`/api/promos/${promoId}`, 'owner', { is_active: false });
  expectStatus(response, 200, `nonaktifkan promo ${promoId}`);
}

export interface CreateOrderOptions {
  serviceId?: string;
  quantity?: number;
  notes?: string;
  promoCodes?: string[];
  /** Override mentah untuk TC-ORD-03 (mengosongkan field wajib). */
  overrides?: Record<string, unknown>;
}

export async function createOrder(options: CreateOrderOptions = {}) {
  const serviceId = options.serviceId ?? (await cheapestService()).id;
  const address = 'Jl. Contoh No. 10, Malang';

  const payload: Record<string, unknown> = {
    items: [
      {
        service_id: serviceId,
        shoe_brand: 'Nike',
        quantity: options.quantity ?? 1,
        notes: options.notes ?? null,
      },
    ],
    pickup_address: address,
    delivery_address: address,
    promo_codes: options.promoCodes ?? [],
    ...options.overrides,
  };

  const response = await post('/api/orders', 'customer', payload, {
    'Idempotency-Key': `qa-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
  });
  expectStatus(response, 201, 'buat order');
  return parseBody(response, orderSchema, 'POST /api/orders');
}

/** Order lunas (total Rp 0) yang siap diproses worker. */
export async function createPaidOrder(): Promise<OrderBody> {
  const promos = await createFreePromos();
  const order = await createOrder({ promoCodes: [promos.subtotalCode, promos.shippingCode] });
  remember('paidOrderId', order.id);
  remember('paidOrderNumber', order.order_number);
  return order;
}

export async function getOrder(orderId: string): Promise<OrderBody> {
  const response = await get(`/api/orders/${orderId}`, 'owner');
  expectStatus(response, 200, 'muat order');
  return parseBody(response, orderSchema, `GET /api/orders/${orderId}`);
}

/** Worker mengambil order dari antrean. */
export async function claimOrder(orderId: string): Promise<OrderBody> {
  const response = await post(`/api/orders/${orderId}/claim`, 'worker');
  expectStatus(response, 200, 'worker mengambil order');
  return parseBody(response, orderSchema, 'POST /api/orders/:id/claim');
}

export async function advanceStatus(orderId: string, newStatus: string): Promise<OrderBody> {
  const response = await patch(`/api/orders/${orderId}/status`, 'worker', {
    new_status: newStatus,
  });
  expectStatus(response, 200, `ubah status ke ${newStatus}`);
  return parseBody(response, orderSchema, `PATCH /api/orders/:id/status (${newStatus})`);
}

export function delay(ms: number): Promise<void> {
  return setTimeoutPromise(ms).then(() => undefined);
}

/** Tunggu sampai predikat terpenuhi (mis. cache auth 30 dtk sudah kedaluwarsa). */
export async function waitUntil<T>(
  probe: () => Promise<T>,
  predicate: (value: T) => boolean,
  timeoutMs = 60_000,
  intervalMs = 4_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last = await probe();
  while (!predicate(last) && Date.now() < deadline) {
    await delay(intervalMs);
    last = await probe();
  }
  return last;
}

/**
 * Unggah dokumentasi order (multipart) sebagai worker.
 * `type`: before | after | proof_of_delivery. Foto: `shoePhoto`.
 */
export async function uploadDocumentation(
  orderId: string,
  type: 'before' | 'after' | 'proof_of_delivery',
  orderItemId?: string,
): Promise<{ status: number; body: unknown; text: string }> {
  const form = new FormData();
  form.set('type', type);
  if (orderItemId) form.set('order_item_id', orderItemId);
  form.set('image', toFile(shoePhoto));

  const response = await postForm(`/api/orders/${orderId}/documentations`, 'worker', form);
  return { status: response.status, body: response.body, text: response.text };
}

/**
 * Bawa order lunas dari `order` sampai `delivery` lengkap dengan dokumentasi
 * wajib (foto before semua sepatu, lalu foto after). Dipakai skenario yang
 * butuh status delivery (tracking, proof of delivery, rating).
 */
export async function advanceToDelivery(orderId: string): Promise<OrderBody> {
  const detail = await getOrder(orderId);
  const itemIds = detail.items.map((item) => item.id);

  if (detail.status === 'order') await claimOrder(orderId);

  // Foto before bisa diunggah pada status order/pickup/waiting.
  for (const itemId of itemIds) {
    const upload = await uploadDocumentation(orderId, 'before', itemId);
    if (upload.status !== 201) {
      throw new Error(`unggah foto before gagal (${upload.status}): ${upload.text.slice(0, 200)}`);
    }
  }

  let current = (await getOrder(orderId)).status;
  for (const next of ['pickup', 'waiting', 'cleaning']) {
    if (current === next) continue;
    const updated = await advanceStatus(orderId, next);
    current = updated.status;
  }

  // Foto after wajib sebelum meninggalkan cleaning.
  for (const itemId of itemIds) {
    const upload = await uploadDocumentation(orderId, 'after', itemId);
    if (upload.status !== 201) {
      throw new Error(`unggah foto after gagal (${upload.status}): ${upload.text.slice(0, 200)}`);
    }
  }

  return advanceStatus(orderId, 'delivery');
}
