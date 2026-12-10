/**
 * Klien HTTP untuk suite QA live.
 *
 * Semua request mencatat durasi (dipakai TC-NFT-01/02) dan mengembalikan body
 * yang sudah di-parse bila JSON. Token per peran di-cache di `test/qa/.state.json`
 * oleh `live-setup.ts`, jadi suite tidak menembak `/api/auth/login` berkali-kali
 * (batasnya 20 permintaan/menit per IP).
 */
import { config, type Role } from './config';
import { readState, writeState } from './state';

export interface QaResponse<T = unknown> {
  status: number;
  ok: boolean;
  body: T;
  text: string;
  headers: Headers;
  ms: number;
}

export class QaHttpError extends Error {
  constructor(
    message: string,
    readonly response: QaResponse,
  ) {
    super(message);
    this.name = 'QaHttpError';
  }
}

function urlOf(path: string): string {
  return path.startsWith('http') ? path : `${config.baseUrl}${path}`;
}

export async function request<T = unknown>(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; form?: FormData; headers?: Record<string, string> } = {},
): Promise<QaResponse<T>> {
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const started = Date.now();
  const response = await fetch(urlOf(path), {
    method,
    headers,
    body:
      options.form !== undefined
        ? options.form
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined,
  });
  const text = await response.text();
  const ms = Date.now() - started;

  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  return {
    status: response.status,
    ok: response.ok,
    body: body as T,
    text,
    headers: response.headers,
    ms,
  };
}

/** Kode galat dari amplop `{ error: { code, message } }`, null bila bukan galat. */
export function errorCode(response: QaResponse): string | null {
  const body = response.body as { error?: { code?: string } } | null;
  return body?.error?.code ?? null;
}

export function errorMessage(response: QaResponse): string {
  const body = response.body as { error?: { message?: string } } | null;
  return body?.error?.message ?? response.text.slice(0, 200);
}

const tokenCache = new Map<Role, string>();

export async function login(role: Role): Promise<string> {
  const account = config[role];
  const response = await request<{ access_token?: string; error?: { code: string; message: string } }>(
    'POST',
    '/api/auth/login',
    { body: account },
  );
  if (response.status !== 200 || typeof response.body?.access_token !== 'string') {
    throw new QaHttpError(
      `Login ${role} (${account.email}) gagal: ${response.status} ${errorMessage(response)}`,
      response,
    );
  }
  tokenCache.set(role, response.body.access_token);
  return response.body.access_token;
}

/**
 * Token dari state hasil login sebelumnya, atau login baru.
 *
 * Token TIDAK diverifikasi lewat `/api/auth/me` setiap kali: seluruh
 * `/api/auth/*` dibatasi 20 permintaan/menit per IP, dan setiap berkas test
 * berjalan di proses sendiri. Bila token kedaluwarsa, `withToken` mendeteksi
 * 401 lalu login ulang sekali.
 */
export async function token(role: Role): Promise<string> {
  const cached = tokenCache.get(role);
  if (cached) return cached;

  const stored = readState().tokens?.[role];
  if (stored) {
    tokenCache.set(role, stored);
    return stored;
  }
  return login(role);
}

/** `get('/api/orders', 'customer')` */
export function get<T = unknown>(path: string, role?: Role, headers?: Record<string, string>) {
  return withToken('GET', path, role, { headers });
}

export function post<T = unknown>(path: string, role?: Role, body?: unknown, headers?: Record<string, string>) {
  return withToken('POST', path, role, { body, headers });
}

export function patch<T = unknown>(path: string, role?: Role, body?: unknown) {
  return withToken('PATCH', path, role, { body });
}

export function put<T = unknown>(path: string, role?: Role, body?: unknown) {
  return withToken('PUT', path, role, { body });
}

export function del<T = unknown>(path: string, role?: Role, body?: unknown) {
  return withToken('DELETE', path, role, { body });
}

/** Unggah multipart (foto scan, dokumentasi, rating, nota AI). */
export function postForm<T = unknown>(path: string, role: Role | undefined, form: FormData) {
  return withToken<T>('POST', path, role, { form });
}

async function withToken<T>(
  method: string,
  path: string,
  role: Role | undefined,
  options: { body?: unknown; form?: FormData; headers?: Record<string, string> },
): Promise<QaResponse<T>> {
  if (!role) return request<T>(method, path, options);

  const first = await request<T>(method, path, { ...options, token: await token(role) });
  if (first.status !== 401) return first;

  // Token di state bisa sudah dicabut/kedaluwarsa: login ulang sekali lalu ulangi.
  tokenCache.delete(role);
  const refreshed = await login(role);
  return request<T>(method, path, { ...options, token: refreshed });
}
