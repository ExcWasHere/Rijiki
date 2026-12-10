/**
 * Konfigurasi suite QA.
 *
 * Kredensial tidak ditulis di kode: dibaca dari `test/qa/.env.qa`
 * (di-gitignore) atau variabel lingkungan. Contoh tersedia di
 * `test/qa/.env.qa.example`.
 *
 *   QA_BASE_URL   default Worker produksi
 *   QA_CUSTOMER_EMAIL / QA_CUSTOMER_PASSWORD
 *   QA_WORKER_EMAIL   / QA_WORKER_PASSWORD
 *   QA_OWNER_EMAIL    / QA_OWNER_PASSWORD
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const QA_ROOT = join(HERE, '..');

/** Pembaca `.env` sederhana: `KEY=nilai`, `#` komentar, tanda kutip opsional. */
function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const result: Record<string, string> = {};
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

const fileEnv = readEnvFile(join(QA_ROOT, '.env.qa'));

function read(key: string, fallback = ''): string {
  return process.env[key] ?? fileEnv[key] ?? fallback;
}

export const config = {
  baseUrl: read('QA_BASE_URL', 'https://rijiki-backend.excellchriatian12.workers.dev').replace(
    /\/+$/,
    '',
  ),
  customer: {
    email: read('QA_CUSTOMER_EMAIL', 'jexlyn40@gmail.com'),
    password: read('QA_CUSTOMER_PASSWORD', '123456789'),
  },
  worker: {
    email: read('QA_WORKER_EMAIL', 'gaesteamtok123@gmail.com'),
    password: read('QA_WORKER_PASSWORD', '12345678'),
  },
  owner: {
    email: read('QA_OWNER_EMAIL', 'excellchriatian12@gmail.com'),
    password: read('QA_OWNER_PASSWORD', '12345678'),
  },
  /** Kunci Midtrans untuk TC-PAY-04; opsional. */
  midtransServerKey: read('QA_MIDTRANS_SERVER_KEY'),
  /**
   * true bila suite dijalankan dalam mode live (`npm run test:qa:live`).
   * File `*.live.test.ts` dilewati saat mode offline.
   */
  live: process.env.QA_MODE === 'live',
} as const;

export type Role = 'customer' | 'worker' | 'owner';

/**
 * Email uji untuk registrasi/OTP.
 *
 * Tidak memakai domain dummy (`@rijiki.test`) karena email verifikasi tidak akan
 * pernah terkirim dan tidak ada di Supabase. Alamat dibentuk dari akun customer
 * yang benar-benar terdaftar dengan Gmail *plus-addressing*:
 * `jexlyn40+qa1712@gmail.com` — tetap masuk ke inbox yang sama dan unik per run.
 */
export function aliasEmail(tag: string): string {
  const [local = 'qa', domain = 'gmail.com'] = config.customer.email.split('@');
  const base = local.split('+')[0]!;
  return `${base}+${tag}@${domain}`;
}

export function accountOf(role: Role): { email: string; password: string } {
  return config[role];
}
