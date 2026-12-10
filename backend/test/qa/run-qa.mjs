/**
 * Runner suite QA.
 *
 * Berkas test ada di tiap folder `test/qa/scenario-*` dan memakai `node:test`. Skrip ini
 * membundel semuanya dengan esbuild (sumber TS memakai import tanpa ekstensi,
 * gaya bundler Cloudflare) lalu menjalankannya berurutan:
 *
 *   node test/qa/run-qa.mjs          # offline: hanya test deterministik
 *   node test/qa/run-qa.mjs --live   # ikut menembak Worker (QA_MODE=live)
 *
 * `--test-concurrency=1` penting: skenario live membuat data dan mengubah izin
 * worker, jadi tidak boleh berjalan paralel.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const OUT_DIR = 'test-build/qa';
const LIVE = process.argv.includes('--live');

function collect(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'lib' ? [] : collect(full);
    return name.endsWith('.test.ts') ? [full] : [];
  });
}

const entries = collect('test/qa');
if (entries.length === 0) {
  console.error('Tidak ada berkas test di test/qa/**/*.test.ts');
  process.exit(1);
}

rmSync(OUT_DIR, { recursive: true, force: true });

await build({
  entryPoints: entries,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@supabase/supabase-js'],
  outdir: OUT_DIR,
  outExtension: { '.js': '.mjs' },
  logLevel: 'warning',
});

const bundles = readdirSync(OUT_DIR, { recursive: true })
  .filter((name) => typeof name === 'string' && name.endsWith('.mjs'))
  .map((name) => `${OUT_DIR}/${name}`)
  .sort();

console.log(`\nQA suite — mode ${LIVE ? 'LIVE (Worker nyata)' : 'OFFLINE (deterministik)'}`);
console.log(`${bundles.length} berkas skenario\n`);

const result = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1', ...bundles],
  {
    stdio: 'inherit',
    env: { ...process.env, QA_MODE: LIVE ? 'live' : 'offline' },
  },
);

process.exit(result.status ?? 1);
