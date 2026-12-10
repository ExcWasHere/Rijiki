/**
 * Skema komponen OpenAPI 3.1 untuk seluruh respons backend Rijiki.
 *
 * Ditulis tangan (bukan digenerate) karena Hono di repo ini memakai `zod` hanya
 * untuk validasi input; bentuk respons dijaga oleh tipe `*View` di tiap modul.
 * Test `test/docs.test.ts` memastikan setiap rute yang terdaftar di
 * `src/modules/**\/*routes.ts` punya entri di `openapi.paths`, sehingga dokumen
 * tidak pernah ketinggalan saat endpoint baru ditambahkan.
 */

export type Schema = Record<string, unknown>;

const str = (extra: Schema = {}): Schema => ({ type: 'string', ...extra });
const num = (extra: Schema = {}): Schema => ({ type: 'number', ...extra });
const int = (extra: Schema = {}): Schema => ({ type: 'integer', ...extra });
const bool = (extra: Schema = {}): Schema => ({ type: 'boolean', ...extra });
const arr = (items: Schema, extra: Schema = {}): Schema => ({ type: 'array', items, ...extra });
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });

/** Nullable bergaya OpenAPI 3.1: tipe union dengan `null`. */
function nullable(schema: Schema): Schema {
  if (typeof schema['$ref'] === 'string') {
    return { anyOf: [schema, { type: 'null' }] };
  }
  const type = schema['type'];
  const types = Array.isArray(type) ? [...type] : type ? [type] : [];
  return { ...schema, type: [...types, 'null'] };
}

function obj(properties: Record<string, Schema>, required?: string[]): Schema {
  return {
    type: 'object',
    properties,
    ...(required && required.length > 0 ? { required } : {}),
  };
}

const dateTime = (extra: Schema = {}): Schema => str({ format: 'date-time', ...extra });
const dateOnly = (extra: Schema = {}): Schema => str({ format: 'date', example: '2026-01-31', ...extra });
const id = (extra: Schema = {}): Schema => str({ description: 'UUID.', ...extra });
const money = (extra: Schema = {}): Schema =>
  num({ description: 'Rupiah, bilangan bulat.', example: 50000, ...extra });
const message = (): Schema => obj({ message: str() }, ['message']);

const ORDER_STATUS = [
  'order',
  'pickup',
  'waiting',
  'cleaning',
  'delivery',
  'completed',
  'cancelled',
];

const PERMISSIONS = [
  'manage_orders_all',
  'manage_cms_services',
  'manage_cms_events',
  'manage_cms_promos',
  'manage_cms_merchandise',
  'manage_testimonials',
  'manage_finance',
  'manage_workers',
  'manage_points',
  'view_analytics',
];

/** Halaman berpaginasi standar: `{ items, page, limit, total }`. */
function page(items: Schema): Schema {
  return obj(
    { items: arr(items), page: int(), limit: int(), total: int() },
    ['items', 'page', 'limit', 'total'],
  );
}

export const schemas: Record<string, Schema> = {
  // -------------------------------------------------------------------------
  // Amplop galat
  // -------------------------------------------------------------------------
  Error: obj(
    {
      error: obj(
        {
          code: str({
            description: 'Kode galat yang stabil, mis. `validation_error`, `not_found`, `forbidden`.',
            example: 'validation_error',
          }),
          message: str({ description: 'Pesan siap tampil (Bahasa Indonesia).' }),
        },
        ['code', 'message'],
      ),
    },
    ['error'],
  ),

  // -------------------------------------------------------------------------
  // Auth & pengguna
  // -------------------------------------------------------------------------
  User: obj(
    {
      id: id(),
      email: str({ format: 'email' }),
      role: str({ enum: ['customer', 'worker', 'owner'] }),
      full_name: nullable(str()),
      phone_number: nullable(str({ description: 'Format `628xxxxxxxxxx`.' })),
      avatar_url: nullable(str({ format: 'uri' })),
      profile_completed: bool(),
      is_active: bool(),
    },
    [
      'id',
      'email',
      'role',
      'full_name',
      'phone_number',
      'avatar_url',
      'profile_completed',
      'is_active',
    ],
  ),

  CustomerProfile: obj({
    default_address: nullable(str()),
    default_lat: nullable(num()),
    default_lng: nullable(num()),
  }),

  AuthContext: obj(
    {
      user: ref('User'),
      permissions: arr(str({ enum: PERMISSIONS })),
      owner_bypass: bool({ description: 'true bila role `owner` (semua izin otomatis).' } as Schema),
      customer_profile: nullable(ref('CustomerProfile')),
    },
    ['user', 'permissions', 'owner_bypass', 'customer_profile'],
  ),

  AuthSession: obj(
    {
      user: ref('User'),
      permissions: arr(str({ enum: PERMISSIONS })),
      owner_bypass: bool(),
      customer_profile: nullable(ref('CustomerProfile')),
      access_token: str({ description: 'JWT Supabase; kirim sebagai `Authorization: Bearer <token>`.' }),
      refresh_token: str(),
    },
    [
      'user',
      'permissions',
      'owner_bypass',
      'customer_profile',
      'access_token',
      'refresh_token',
    ],
  ),

  // -------------------------------------------------------------------------
  // Katalog
  // -------------------------------------------------------------------------
  Service: obj(
    {
      id: id(),
      name: str({ example: 'Deep Clean' }),
      description: nullable(str()),
      category: nullable(str({ enum: ['cuci_sepatu', 'reparasi'] })),
      base_price: money(),
      estimated_duration_minutes: nullable(int()),
      is_active: bool(),
    },
    [
      'id',
      'name',
      'description',
      'category',
      'base_price',
      'estimated_duration_minutes',
      'is_active',
    ],
  ),

  Merchandise: obj(
    {
      id: id(),
      name: str(),
      description: nullable(str()),
      price: money(),
      points_cost: nullable(int({ description: 'null = belum bisa ditukar dengan poin.' })),
      stock_quantity: nullable(int({ description: 'null = stok tidak dikelola.' })),
      image_url: nullable(str({ format: 'uri' })),
      is_active: bool(),
      created_at: dateTime(),
      updated_at: dateTime(),
    },
    [
      'id',
      'name',
      'description',
      'price',
      'points_cost',
      'stock_quantity',
      'image_url',
      'is_active',
      'created_at',
      'updated_at',
    ],
  ),

  Promo: obj(
    {
      id: id(),
      code: str({ example: 'HEMAT10' }),
      title: str(),
      description: nullable(str()),
      discount_type: str({ enum: ['percentage', 'fixed'] }),
      discount_value: int({ description: 'Persen (1-100) atau rupiah, tergantung `discount_type`.' }),
      start_date: dateOnly(),
      end_date: dateOnly(),
      is_active: bool(),
      applies_to: str({ enum: ['subtotal', 'shipping'] }),
      min_subtotal: nullable(int()),
      max_discount_amount: nullable(int()),
      usage_limit: nullable(int()),
      usage_limit_per_customer: nullable(int()),
      first_order_only: bool(),
      service_ids: arr(id()),
      usage_count: int(),
      created_at: dateTime(),
    },
    [
      'id',
      'code',
      'title',
      'description',
      'discount_type',
      'discount_value',
      'start_date',
      'end_date',
      'is_active',
      'applies_to',
      'min_subtotal',
      'max_discount_amount',
      'usage_limit',
      'usage_limit_per_customer',
      'first_order_only',
      'service_ids',
      'usage_count',
      'created_at',
    ],
  ),

  EventPromo: obj(
    {
      id: id(),
      code: str(),
      title: str(),
      description: nullable(str()),
      discount_type: str({ enum: ['percentage', 'fixed'] }),
      discount_value: num(),
      applies_to: str({ enum: ['subtotal', 'shipping'] }),
      min_subtotal: nullable(num()),
      max_discount_amount: nullable(num()),
      first_order_only: bool(),
      start_date: dateOnly(),
      end_date: dateOnly(),
      is_active: bool(),
      usage_limit_per_customer: nullable(int()),
      service_ids: arr(id()),
      service_names: arr(str()),
      quota_left: nullable(int({ description: 'Sisa kuota total; null = tanpa batas.' })),
      available: bool({ description: 'Aktif, dalam periode WIB, dan kuota belum habis.' } as Schema),
    },
    [
      'id',
      'code',
      'title',
      'description',
      'discount_type',
      'discount_value',
      'applies_to',
      'min_subtotal',
      'max_discount_amount',
      'first_order_only',
      'start_date',
      'end_date',
      'is_active',
      'usage_limit_per_customer',
      'service_ids',
      'service_names',
      'quota_left',
      'available',
    ],
  ),

  Event: obj(
    {
      id: id(),
      title: str(),
      description: nullable(str()),
      banner_image_url: nullable(str({ format: 'uri' })),
      event_type: str({ enum: ['promo', 'collaboration', 'announcement'] }),
      related_promo_id: nullable(id()),
      start_date: nullable(dateOnly()),
      end_date: nullable(dateOnly()),
      is_published: bool(),
      created_at: dateTime(),
      promo: nullable(ref('EventPromo')),
    },
    [
      'id',
      'title',
      'description',
      'banner_image_url',
      'event_type',
      'related_promo_id',
      'start_date',
      'end_date',
      'is_published',
      'created_at',
      'promo',
    ],
  ),

  PromoOption: obj(
    {
      id: id(),
      code: str(),
      title: str(),
      is_active: bool(),
      start_date: dateOnly(),
      end_date: dateOnly(),
    },
    ['id', 'code', 'title', 'is_active', 'start_date', 'end_date'],
  ),

  // -------------------------------------------------------------------------
  // Order
  // -------------------------------------------------------------------------
  OrderItem: obj(
    {
      id: id(),
      item_code: str(),
      shoe_name: str(),
      service_name: str(),
      price: money(),
      quantity: int(),
      notes: nullable(str()),
    },
    ['id', 'item_code', 'shoe_name', 'service_name', 'price', 'quantity', 'notes'],
  ),

  OrderStatusHistory: obj(
    {
      status: str({ enum: ORDER_STATUS }),
      changed_at: dateTime(),
      note: nullable(str()),
    },
    ['status', 'changed_at', 'note'],
  ),

  OrderDocumentation: obj(
    {
      id: id(),
      type: str({ enum: ['before', 'after', 'proof_of_delivery'] }),
      order_item_id: nullable(id()),
      image_url: str({
        description:
          'Key objek di bucket privat (bukan URL). Muat gambarnya lewat `GET /api/media/private/{key}`.',
      }),
    },
    ['id', 'type', 'order_item_id', 'image_url'],
  ),

  AppliedPromo: obj(
    {
      code: str(),
      applies_to: str({ enum: ['subtotal', 'shipping'] }),
      discount_amount: int(),
      description: str({ description: 'Hanya ada di kutipan harga.' }),
    },
    ['code', 'applies_to', 'discount_amount'],
  ),

  StaffActions: obj(
    {
      next_status: nullable(str({ enum: ORDER_STATUS })),
      can_claim: bool(),
      can_advance: bool(),
      can_assign: bool(),
      can_cancel: bool(),
      can_correct: bool(),
      can_upload: obj(
        {
          before: bool(),
          after: bool(),
          proof_of_delivery: bool(),
        },
        ['before', 'after', 'proof_of_delivery'],
      ),
    },
    ['next_status', 'can_claim', 'can_advance', 'can_assign', 'can_cancel', 'can_correct', 'can_upload'],
  ),

  Order: obj(
    {
      id: id(),
      order_number: str({ example: 'RJK-000123' }),
      status: str({ enum: ORDER_STATUS }),
      payment_status: str({ enum: ['unpaid', 'paid'] }),
      channel: str({ enum: ['app', 'staff_manual'] }),
      delivery_method: str({ enum: ['delivery', 'self_pickup'] }),
      subtotal: money(),
      discount_amount: money(),
      shipping_fee: money(),
      total_price: money(),
      promos: arr(ref('AppliedPromo')),
      pickup_address: nullable(str()),
      delivery_address: nullable(str()),
      customer_name: nullable(str()),
      customer_phone: nullable(str()),
      assigned_worker_id: nullable(id()),
      assigned_to_me: bool(),
      worker_name: nullable(str()),
      scheduled_pickup_at: nullable(dateTime()),
      completed_at: nullable(dateTime()),
      created_at: dateTime(),
      is_rated: bool(),
      items: arr(ref('OrderItem')),
      status_history: arr(ref('OrderStatusHistory')),
      documentation: arr(ref('OrderDocumentation')),
      staff: nullable(ref('StaffActions')),
    },
    [
      'id',
      'order_number',
      'status',
      'payment_status',
      'channel',
      'delivery_method',
      'subtotal',
      'discount_amount',
      'shipping_fee',
      'total_price',
      'promos',
      'pickup_address',
      'delivery_address',
      'customer_name',
      'customer_phone',
      'assigned_worker_id',
      'assigned_to_me',
      'worker_name',
      'scheduled_pickup_at',
      'completed_at',
      'created_at',
      'is_rated',
      'items',
      'status_history',
      'documentation',
      'staff',
    ],
  ),

  PriceQuote: obj(
    {
      subtotal: money(),
      discount_amount: money(),
      shipping_fee: money(),
      total_price: money(),
      promos: arr(ref('AppliedPromo')),
      distance_km: num({ example: 4.32 }),
    },
    ['subtotal', 'discount_amount', 'shipping_fee', 'total_price', 'promos', 'distance_km'],
  ),

  Payment: obj(
    {
      id: id(),
      order_id: id(),
      order_number: str(),
      amount: money(),
      qr_payload: str({ description: 'Payload QRIS mentah untuk digambar aplikasi.' }),
      qr_image_url: nullable(str({ format: 'uri' })),
      status: str({ enum: ['pending', 'paid', 'failed', 'expired'] }),
      created_at: dateTime(),
      expires_at: nullable(dateTime()),
    },
    [
      'id',
      'order_id',
      'order_number',
      'amount',
      'qr_payload',
      'qr_image_url',
      'status',
      'created_at',
      'expires_at',
    ],
  ),

  // -------------------------------------------------------------------------
  // Chat order
  // -------------------------------------------------------------------------
  Message: obj(
    {
      id: id(),
      order_id: id(),
      sender_id: id(),
      sender_role: str({ enum: ['customer', 'worker', 'owner'] }),
      body: str(),
      created_at: dateTime(),
      mine: bool({ description: 'true bila dikirim oleh pemanggil.' } as Schema),
    },
    ['id', 'order_id', 'sender_id', 'sender_role', 'body', 'created_at', 'mine'],
  ),

  Thread: obj(
    {
      items: arr(ref('Message')),
      unread: int({ description: 'Pesan lawan bicara yang belum dibaca pemanggil.' }),
      closed: bool({
        description: 'true bila order sudah selesai/dibatalkan; kirim pesan baru ditolak 403.',
      } as Schema),
    },
    ['items', 'unread', 'closed'],
  ),

  // -------------------------------------------------------------------------
  // Pelacakan pengantaran
  // -------------------------------------------------------------------------
  Tracking: obj(
    {
      active: bool({ description: 'false bila order tidak sedang `delivery`.' } as Schema),
      point: nullable(
        obj(
          {
            latitude: num(),
            longitude: num(),
            heading: num(),
            recorded_at: dateTime(),
          },
          ['latitude', 'longitude', 'heading', 'recorded_at'],
        ),
      ),
      destination: nullable(obj({ latitude: num(), longitude: num() }, ['latitude', 'longitude'])),
      route: nullable(
        arr(arr(num()), { description: 'Polyline `[lat, lng]`.' }),
      ),
      route_source: nullable(str({ enum: ['osrm', 'estimate'] })),
      distance_km: nullable(num()),
      eta_minutes: nullable(num()),
      queue_position: int({ description: '1 = sedang diantar sekarang.' }),
      queue_size: int(),
    },
    [
      'active',
      'point',
      'destination',
      'route',
      'route_source',
      'distance_km',
      'eta_minutes',
      'queue_position',
      'queue_size',
    ],
  ),

  // -------------------------------------------------------------------------
  // Rating & testimoni
  // -------------------------------------------------------------------------
  RatingCreated: obj(
    {
      id: id(),
      order_id: id(),
      rating_value: int({ minimum: 1, maximum: 5 }),
      comment: nullable(str()),
      photo_key: nullable(str()),
      created_at: dateTime(),
      points_awarded: int({ description: '0 bila aturan poin rating nonaktif.' }),
    },
    [
      'id',
      'order_id',
      'rating_value',
      'comment',
      'photo_key',
      'created_at',
      'points_awarded',
    ],
  ),

  FeaturedTestimonial: obj(
    {
      id: id(),
      customer_name: str({ description: 'Disamarkan, mis. `Rina A.`' }),
      rating_value: int(),
      service_name: nullable(str()),
      comment: nullable(str()),
      photo_url: nullable(str({ format: 'uri' })),
      created_at: dateTime(),
    },
    ['id', 'customer_name', 'rating_value', 'service_name', 'comment', 'photo_url', 'created_at'],
  ),

  ManagedRating: obj(
    {
      id: id(),
      order_id: id(),
      order_number: nullable(str()),
      customer_name: nullable(str()),
      worker_name: nullable(str()),
      service_names: arr(str()),
      rating_value: int(),
      comment: nullable(str()),
      photo_key: nullable(str()),
      is_featured: bool(),
      created_at: dateTime(),
    },
    [
      'id',
      'order_id',
      'order_number',
      'customer_name',
      'worker_name',
      'service_names',
      'rating_value',
      'comment',
      'photo_key',
      'is_featured',
      'created_at',
    ],
  ),

  RatingSummary: obj(
    {
      total: int(),
      average: nullable(num()),
      featured: int(),
    },
    ['total', 'average', 'featured'],
  ),

  MyShoe: obj(
    {
      id: id({ description: '`order_items.id`.' } as Schema),
      order_id: id(),
      order_number: str(),
      order_status: str({ enum: ORDER_STATUS }),
      service_name: nullable(str()),
      shoe_brand: nullable(str()),
      quantity: int(),
      item_code: str(),
      notes: nullable(str()),
      order_date: dateTime(),
    },
    [
      'id',
      'order_id',
      'order_number',
      'order_status',
      'service_name',
      'shoe_brand',
      'quantity',
      'item_code',
      'notes',
      'order_date',
    ],
  ),

  CustomerRating: obj(
    {
      id: id(),
      order_id: id(),
      order_number: nullable(str()),
      worker_name: nullable(str()),
      rating_value: int(),
      comment: nullable(str()),
      photo_key: nullable(str()),
      is_featured: bool(),
      created_at: dateTime(),
    },
    [
      'id',
      'order_id',
      'order_number',
      'worker_name',
      'rating_value',
      'comment',
      'photo_key',
      'is_featured',
      'created_at',
    ],
  ),

  // -------------------------------------------------------------------------
  // Poin & reward
  // -------------------------------------------------------------------------
  PointRule: obj(
    {
      id: id(),
      source: str({ enum: ['order_completed', 'give_rating', 'referral', 'promo_bonus', 'manual'] }),
      calculation_type: str({ enum: ['fixed', 'per_amount'] }),
      points_value: int(),
      amount_unit: nullable(num()),
      is_active: bool(),
      updated_at: dateTime(),
    },
    ['id', 'source', 'calculation_type', 'points_value', 'amount_unit', 'is_active', 'updated_at'],
  ),

  LedgerEntry: obj(
    {
      id: id(),
      type: str({ enum: ['earn', 'redeem', 'adjustment', 'expire'] }),
      points_amount: int({ description: 'Positif = masuk, negatif = keluar.' }),
      description: nullable(str()),
      order_number: nullable(str()),
      created_at: dateTime(),
    },
    ['id', 'type', 'points_amount', 'description', 'order_number', 'created_at'],
  ),

  PointBalance: obj(
    {
      points_balance: int(),
      recent: arr(ref('LedgerEntry')),
    },
    ['points_balance', 'recent'],
  ),

  Redemption: obj(
    {
      id: id(),
      customer_id: id({ description: '`customer_profiles.id`.' } as Schema),
      customer_name: nullable(str()),
      customer_phone: nullable(str()),
      customer_balance: int({ description: 'Saldo saat ini, bukan saat diajukan.' }),
      reward_name: str(),
      merchandise_id: nullable(id()),
      points_used: int(),
      status: str({ enum: ['pending', 'approved', 'rejected', 'fulfilled'] }),
      notes: nullable(str()),
      requested_at: dateTime(),
      processed_at: nullable(dateTime()),
      processed_by_name: nullable(str()),
    },
    [
      'id',
      'customer_id',
      'customer_name',
      'customer_phone',
      'customer_balance',
      'reward_name',
      'merchandise_id',
      'points_used',
      'status',
      'notes',
      'requested_at',
      'processed_at',
      'processed_by_name',
    ],
  ),

  Reward: obj(
    {
      id: id(),
      name: str(),
      description: nullable(str()),
      image_url: nullable(str({ format: 'uri' })),
      points_cost: int(),
      in_stock: bool(),
    },
    ['id', 'name', 'description', 'image_url', 'points_cost', 'in_stock'],
  ),

  PointCustomer: obj(
    {
      id: id({ description: '`customer_profiles.id`.' } as Schema),
      name: nullable(str()),
      email: str({ format: 'email' }),
      phone: nullable(str()),
      avatar_url: nullable(str({ format: 'uri' })),
      points_balance: int(),
    },
    ['id', 'name', 'email', 'phone', 'avatar_url', 'points_balance'],
  ),

  AdjustResult: obj(
    {
      customer_id: id(),
      points_amount: int(),
      points_balance: int(),
    },
    ['customer_id', 'points_amount', 'points_balance'],
  ),

  // -------------------------------------------------------------------------
  // Notifikasi
  // -------------------------------------------------------------------------
  Notification: obj(
    {
      id: id(),
      type: str({ example: 'order_status' }),
      title: str(),
      body: str(),
      data: nullable(obj({}, [])),
      read: bool(),
      created_at: dateTime(),
    },
    ['id', 'type', 'title', 'body', 'data', 'read', 'created_at'],
  ),

  // -------------------------------------------------------------------------
  // Keuangan
  // -------------------------------------------------------------------------
  Transaction: obj(
    {
      id: id(),
      type: str({ enum: ['income', 'expense'] }),
      expense_type: nullable(str({ enum: ['material', 'equipment', 'external_service', 'other'] })),
      category: nullable(str()),
      amount: num(),
      description: nullable(str()),
      related_order_id: nullable(id()),
      transaction_date: dateOnly(),
      item_name: nullable(str()),
      quantity: nullable(num()),
      unit: nullable(str()),
      vendor_name: nullable(str()),
      input_source: str({ enum: ['manual', 'ai'] }),
      receipt_image_url: nullable(str()),
      payment_method: nullable(str({ enum: ['qris', 'cash'] })),
    },
    [
      'id',
      'type',
      'expense_type',
      'category',
      'amount',
      'description',
      'related_order_id',
      'transaction_date',
      'item_name',
      'quantity',
      'unit',
      'vendor_name',
      'input_source',
      'receipt_image_url',
      'payment_method',
    ],
  ),

  SeriesPoint: obj({ label: str(), amount: num() }, ['label', 'amount']),

  FinanceSummary: obj(
    {
      period: str({ enum: ['today', 'week', 'month'] }),
      income: num(),
      expense: num(),
      previous_income: num(),
      series: arr(ref('SeriesPoint')),
      expense_by_type: obj(
        {
          material: num(),
          equipment: num(),
          external_service: num(),
          other: num(),
        },
        ['material', 'equipment', 'external_service', 'other'],
      ),
    },
    ['period', 'income', 'expense', 'previous_income', 'series', 'expense_by_type'],
  ),

  ExpenseDraftItem: obj(
    {
      id: str(),
      expense_type: str({ enum: ['material', 'equipment', 'external_service', 'other'] }),
      item_name: str(),
      amount: num(),
      transaction_date: dateOnly(),
      quantity: nullable(num()),
      unit: nullable(str()),
      vendor_name: nullable(str()),
      confidence: num(),
      needs_review: bool(),
    },
    [
      'id',
      'expense_type',
      'item_name',
      'amount',
      'transaction_date',
      'quantity',
      'unit',
      'vendor_name',
      'confidence',
      'needs_review',
    ],
  ),

  ExpenseDraft: obj(
    {
      input_id: id(),
      status: str({ enum: ['draft', 'failed'] }),
      items: arr(ref('ExpenseDraftItem')),
      warnings: arr(str({ enum: ['ai_unavailable', 'receipt_total_mismatch'] })),
    },
    ['input_id', 'status', 'items', 'warnings'],
  ),

  DashboardSummary: obj(
    {
      period: str({ enum: ['today', 'week', 'month'] }),
      income: num(),
      expense: num(),
      previous_income: num(),
      active_orders: int(),
      series: arr(ref('SeriesPoint')),
    },
    ['period', 'income', 'expense', 'previous_income', 'active_orders', 'series'],
  ),

  RecentOrder: obj(
    {
      id: id(),
      order_number: str(),
      customer_name: str(),
      item_count: int(),
      total: num(),
      status: str({ enum: ORDER_STATUS }),
      created_at: dateTime(),
    },
    ['id', 'order_number', 'customer_name', 'item_count', 'total', 'status', 'created_at'],
  ),

  RepeatCustomer: obj(
    {
      id: str({
        description: 'Kunci kelompok: `c:<customer_profile_id>` atau `p:<nomor HP>`.',
      }),
      name: str(),
      phone: nullable(str()),
      avatar_url: nullable(str({ format: 'uri' })),
      completed_orders: int(),
      total_spent: num(),
      last_order_at: nullable(dateTime()),
      has_account: bool(),
    },
    [
      'id',
      'name',
      'phone',
      'avatar_url',
      'completed_orders',
      'total_spent',
      'last_order_at',
      'has_account',
    ],
  ),

  // -------------------------------------------------------------------------
  // Karyawan
  // -------------------------------------------------------------------------
  AssignableWorker: obj(
    {
      id: id({ description: '`worker_profiles.id`.' } as Schema),
      full_name: str(),
      employee_code: str(),
      division: str(),
      avatar_url: nullable(str({ format: 'uri' })),
    },
    ['id', 'full_name', 'employee_code', 'division', 'avatar_url'],
  ),

  ManagedWorker: obj(
    {
      id: id({ description: '`worker_profiles.id`.' } as Schema),
      user_id: id(),
      full_name: str(),
      email: str({ format: 'email' }),
      phone_number: str(),
      employee_code: str(),
      division: str(),
      join_date: dateOnly(),
      avatar_url: nullable(str({ format: 'uri' })),
      is_active: bool(),
      avg_rating: nullable(num()),
      rating_count: int(),
    },
    [
      'id',
      'user_id',
      'full_name',
      'email',
      'phone_number',
      'employee_code',
      'division',
      'join_date',
      'avatar_url',
      'is_active',
      'avg_rating',
      'rating_count',
    ],
  ),

  PermissionGrant: obj(
    {
      permission: str({ enum: PERMISSIONS }),
      granted_at: dateTime(),
      granted_by_name: nullable(str()),
    },
    ['permission', 'granted_at', 'granted_by_name'],
  ),

  WorkerPermissions: obj(
    {
      permissions: arr(str({ enum: PERMISSIONS })),
      grants: arr(ref('PermissionGrant')),
    },
    ['permissions', 'grants'],
  ),

  WorkerKpi: obj(
    {
      worker_id: id(),
      period_month: int({ minimum: 1, maximum: 12 }),
      period_year: int(),
      total_orders_handled: int(),
      avg_rating: nullable(num()),
      on_time_completion_pct: nullable(num({ description: 'Selalu null: formula belum ditetapkan.' })),
      assessment: nullable(
        obj(
          {
            scores: obj(
              { quality: int(), timeliness: int(), neatness: int(), attitude: int() },
              ['quality', 'timeliness', 'neatness', 'attitude'],
            ),
            note: nullable(str()),
            updated_at: dateTime(),
          },
          ['scores', 'note', 'updated_at'],
        ),
      ),
    },
    [
      'worker_id',
      'period_month',
      'period_year',
      'total_orders_handled',
      'avg_rating',
      'on_time_completion_pct',
      'assessment',
    ],
  ),

  WorkerReview: obj(
    {
      id: id(),
      customer_name: str(),
      rating_value: int(),
      created_at: dateTime(),
      order_number: str(),
      comment: nullable(str()),
      service_name: nullable(str()),
    },
    ['id', 'customer_name', 'rating_value', 'created_at', 'order_number', 'comment', 'service_name'],
  ),

  // -------------------------------------------------------------------------
  // Scan ML
  // -------------------------------------------------------------------------
  MlClassResult: obj(
    {
      model: str(),
      model_version: str(),
      classes: arr(str()),
      label: nullable(str()),
      confidence: num(),
      scores: obj({}, []),
      coverage: obj({}, []),
      instances: arr(
        obj({ class: str(), confidence: num(), box: arr(num()) }, [
          'class',
          'confidence',
          'box',
        ]),
      ),
    },
    ['model', 'model_version', 'classes', 'label', 'confidence', 'scores', 'coverage', 'instances'],
  ),

  ScanSummary: obj(
    {
      id: id(),
      image_url: str({ description: 'Key objek privat; muat lewat `/api/media/private/{key}`.' }),
      predicted_shoe_type: nullable(str()),
      shoe_type_confidence: nullable(num()),
      predicted_material: nullable(str()),
      material_confidence: nullable(num()),
      predicted_condition: nullable(str()),
      condition_confidence: nullable(num()),
      recommended_service: nullable(
        obj(
          { id: id(), name: str(), category: nullable(str()), base_price: money() },
          ['id', 'name', 'category', 'base_price'],
        ),
      ),
      recommendation_reason: nullable(str({ description: 'Hanya terisi pada respons POST.' })),
      model_version: nullable(str()),
      created_at: dateTime(),
    },
    [
      'id',
      'image_url',
      'predicted_shoe_type',
      'shoe_type_confidence',
      'predicted_material',
      'material_confidence',
      'predicted_condition',
      'condition_confidence',
      'recommended_service',
      'recommendation_reason',
      'model_version',
      'created_at',
    ],
  ),

  ScanResult: obj(
    {
      id: id(),
      image_url: str(),
      predicted_shoe_type: nullable(str()),
      shoe_type_confidence: nullable(num()),
      predicted_material: nullable(str()),
      material_confidence: nullable(num()),
      predicted_condition: nullable(str()),
      condition_confidence: nullable(num()),
      recommended_service: nullable(
        obj(
          { id: id(), name: str(), category: nullable(str()), base_price: money() },
          ['id', 'name', 'category', 'base_price'],
        ),
      ),
      recommendation_reason: nullable(str()),
      model_version: nullable(str()),
      created_at: dateTime(),
      analysis: obj(
        {
          condition: ref('MlClassResult'),
          material: ref('MlClassResult'),
          warnings: arr(str()),
        },
        ['condition', 'material', 'warnings'],
      ),
    },
    [
      'id',
      'image_url',
      'predicted_shoe_type',
      'shoe_type_confidence',
      'predicted_material',
      'material_confidence',
      'predicted_condition',
      'condition_confidence',
      'recommended_service',
      'recommendation_reason',
      'model_version',
      'created_at',
      'analysis',
    ],
  ),

  // -------------------------------------------------------------------------
  // Pembungkus kecil yang sering dipakai
  // -------------------------------------------------------------------------
  MessageOnly: message(),
  UnreadCount: obj({ unread: int() }, ['unread']),
  ReadAllResult: obj({ updated: int(), unread: int() }, ['updated', 'unread']),
  AvatarUpload: obj({ avatar_url: str({ format: 'uri' }) }, ['avatar_url']),
  ImageUpload: obj({ image_url: str({ format: 'uri' }) }, ['image_url']),
  ServiceList: obj({ items: arr(ref('Service')) }, ['items']),
  PromoList: obj({ items: arr(ref('Promo')) }, ['items']),
  EventList: obj({ items: arr(ref('Event')) }, ['items']),
  PromoOptionList: obj({ items: arr(ref('PromoOption')) }, ['items']),
  MerchandiseList: obj({ items: arr(ref('Merchandise')) }, ['items']),
  RewardList: obj({ items: arr(ref('Reward')) }, ['items']),
  PointRuleList: obj({ items: arr(ref('PointRule')) }, ['items']),
  PointCustomerList: obj({ items: arr(ref('PointCustomer')) }, ['items']),
  AssignableWorkerList: obj({ items: arr(ref('AssignableWorker')) }, ['items']),
  ManagedWorkerList: obj({ items: arr(ref('ManagedWorker')) }, ['items']),
  WorkerKpiList: obj({ items: arr(ref('WorkerKpi')) }, ['items']),
  FeaturedTestimonialList: obj({ items: arr(ref('FeaturedTestimonial')) }, ['items']),
  RecentOrderList: obj({ items: arr(ref('RecentOrder')) }, ['items']),
  OrderPage: page(ref('Order')),
  MessageList: obj({ items: arr(ref('Message')) }, ['items']),
  NotificationPage: obj(
    {
      items: arr(ref('Notification')),
      page: int(),
      limit: int(),
      total: int(),
      unread: int(),
    },
    ['items', 'page', 'limit', 'total', 'unread'],
  ),
  LedgerPage: page(ref('LedgerEntry')),
  RedemptionPage: page(ref('Redemption')),
  ManagedRedemptionPage: obj(
    {
      items: arr(ref('Redemption')),
      page: int(),
      limit: int(),
      total: int(),
      summary: obj({ pending: int() }, ['pending']),
    },
    ['items', 'page', 'limit', 'total', 'summary'],
  ),
  ManagedRatingPage: obj(
    {
      items: arr(ref('ManagedRating')),
      page: int(),
      limit: int(),
      total: int(),
      summary: ref('RatingSummary'),
    },
    ['items', 'page', 'limit', 'total', 'summary'],
  ),
  WorkerReviewPage: page(ref('WorkerReview')),
  RepeatCustomerPage: page(ref('RepeatCustomer')),
  MyShoePage: page(ref('MyShoe')),
  CustomerRatingPage: obj(
    {
      items: arr(ref('CustomerRating')),
      page: int(),
      limit: int(),
      total: int(),
      average: nullable(num()),
    },
    ['items', 'page', 'limit', 'total', 'average'],
  ),
  TransactionPage: obj(
    {
      items: arr(ref('Transaction')),
      total: int(),
      page: int(),
      limit: int(),
      income: num(),
      expense: num(),
    },
    ['items', 'total', 'page', 'limit', 'income', 'expense'],
  ),
  TransactionList: obj({ items: arr(ref('Transaction')) }, ['items']),
  WebhookAck: obj({ ok: bool() }, ['ok']),
  TrackingAck: obj({ recorded_at: dateTime(), skipped: bool() }, ['recorded_at', 'skipped']),
};
