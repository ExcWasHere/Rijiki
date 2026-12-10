/**
 * State kecil antar-berkas test (token hasil login, id data yang dibuat suite).
 *
 * Ditulis ke `test/qa/.state.json` yang di-gitignore. Tujuannya: suite tidak
 * menembak `/api/auth/login` berulang kali (batasnya 20 permintaan/menit per IP)
 * dan test kedua bisa memakai data yang dibuat test pertama.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { QA_ROOT } from './config';
import type { Role } from './config';

const STATE_FILE = join(QA_ROOT, '.state.json');

export interface QaState {
  tokens?: Partial<Record<Role, string>>;
  /** Id data uji yang dibuat suite, dipakai lintas skenario. */
  ids?: Record<string, string | null>;
  /** Catatan hasil untuk laporan: TC -> 'pass' | 'fail' | 'blocked' + alasan. */
  results?: Record<string, { status: string; note?: string }>;
}

export function readState(): QaState {
  if (!existsSync(STATE_FILE)) return {};
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as QaState;
  } catch {
    return {};
  }
}

export function writeState(next: QaState): void {
  writeFileSync(STATE_FILE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
}

/** Simpan id data uji: `remember('orderId', order.id)`. */
export function remember(key: string, value: string | null): void {
  const state = readState();
  writeState({ ...state, ids: { ...state.ids, [key]: value } });
}

export function recall(key: string): string | null {
  return readState().ids?.[key] ?? null;
}
