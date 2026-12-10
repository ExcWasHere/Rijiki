/**
 * Helper bersama untuk berkas test QA.
 *
 * `tc()` hanya membungkus `it()` dari node:test supaya nama test selalu diawali
 * ID dari PDF QA (TC-XXX-NN) — dosen bisa mencocokkan output terminal dengan
 * tabel test case tanpa membuka kode.
 */
import assert from 'node:assert/strict';
import { it, type TestContext } from 'node:test';
import { errorCode, errorMessage, type QaResponse } from './http';

export interface TcOptions {
  /** Lewati test dengan alasan (mis. butuh data prasyarat). */
  skip?: string;
  timeout?: number;
}

/**
 * `tc('TC-ORD-01', 'Membuat order dengan data lengkap', fn)`
 *
 * `fn` menerima context node:test, sehingga test bisa memanggil `t.skip('alasan')`
 * saat prasyarat lingkungan tidak terpenuhi (mis. layanan ML sedang mati) —
 * hasilnya "skipped", bukan "fail" yang menyesatkan.
 */
export function tc(
  id: string,
  title: string,
  fn: (t: TestContext) => Promise<void> | void,
  options: TcOptions = {},
): void {
  it(`${id} ${title}`, { skip: options.skip, timeout: options.timeout ?? 60_000 }, fn);
}

/** Status harus sama; pesan galat memuat body respons agar mudah dilaporkan. */
export function expectStatus(response: QaResponse, expected: number, context = ''): void {
  assert.equal(
    response.status,
    expected,
    `${context}${context ? ': ' : ''}diharapkan ${expected}, dapat ${response.status} — ${response.text.slice(0, 300)}`,
  );
}

/** Status harus di antara daftar (dipakai untuk endpoint yang boleh 200/201). */
export function expectStatusIn(response: QaResponse, expected: number[], context = ''): void {
  assert.ok(
    expected.includes(response.status),
    `${context}${context ? ': ' : ''}diharapkan salah satu ${expected.join('/')}, dapat ${response.status} — ${response.text.slice(0, 300)}`,
  );
}

/** Galat harus berbentuk amplop dengan kode tertentu. */
export function expectError(response: QaResponse, status: number, code: string, context = ''): void {
  expectStatus(response, status, context);
  assert.equal(errorCode(response), code, `${context}: kode galat — ${errorMessage(response)}`);
}

/** Galat 4xx apa pun, dengan kode yang dicatat untuk laporan. */
export function expectClientError(response: QaResponse, context = ''): string {
  assert.ok(
    response.status >= 400 && response.status < 500,
    `${context}: diharapkan 4xx, dapat ${response.status} — ${response.text.slice(0, 300)}`,
  );
  return errorCode(response) ?? 'unknown';
}

/** Ambil array `items` dari respons list, dengan pesan jelas bila kosong. */
export function itemsOf<T>(response: QaResponse, context = ''): T[] {
  expectStatus(response, 200, context);
  const body = response.body as { items?: T[] } | null;
  assert.ok(Array.isArray(body?.items), `${context}: respons tidak memuat array items`);
  return body.items;
}
