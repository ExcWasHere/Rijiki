import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { openApiDocument } from '../src/docs/openapi.ts';

/**
 * Penjaga dokumen OpenAPI.
 *
 * Dokumen ditulis tangan, jadi tanpa test ini endpoint baru bisa lolos tanpa
 * dokumentasi. Test membaca sumber yang sebenarnya — `app.route(...)` di
 * `src/app.ts` dan pemanggilan `<router>.<method>('<path>')` di setiap file
 * `*.routes.ts` — lalu membandingkannya dengan `openApiDocument.paths`.
 */

const APP_FILE = 'src/app.ts';
const MODULES_DIR = 'src/modules';
const METHODS: Record<string, true> = {
  get: true,
  post: true,
  put: true,
  patch: true,
  delete: true,
};

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name.endsWith('.routes.ts') ? [full] : [];
  });
}

/** `:id` -> `{id}`, `:key{.+}` -> `{key}`; sisanya apa adanya. */
function toOpenApiPath(path: string): string {
  return path
    .replace(/:(\w+)\{[^}]*\}/g, '{$1}')
    .replace(/:(\w+)/g, '{$1}')
    .replace(/\/$/, '') || '/';
}

function joinPath(prefix: string, path: string): string {
  const combined = `${prefix}/${path}`.replace(/\/{2,}/g, '/');
  return toOpenApiPath(combined);
}

function mountedPrefixes(): Map<string, string> {
  const source = readFileSync(APP_FILE, 'utf8');
  const prefixes = new Map<string, string>();
  for (const match of source.matchAll(/app\.route\(\s*'([^']+)'\s*,\s*(\w+)\s*\)/g)) {
    prefixes.set(match[2]!, match[1]!);
  }
  return prefixes;
}

interface RegisteredRoute {
  method: string;
  path: string;
  source: string;
}

function registeredRoutes(): RegisteredRoute[] {
  const prefixes = mountedPrefixes();
  const routes: RegisteredRoute[] = [];

  // Rute yang didaftarkan langsung di app (`app.get('/')`).
  const appSource = readFileSync(APP_FILE, 'utf8');
  for (const match of appSource.matchAll(/app\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)) {
    routes.push({
      method: match[1]!.toLowerCase(),
      path: toOpenApiPath(match[2]!),
      source: APP_FILE,
    });
  }

  for (const file of routeFiles(MODULES_DIR)) {
    const source = readFileSync(file, 'utf8');

    // Setiap router yang dideklarasikan wajib di-mount, agar rute baru tidak
    // diam-diam tidak pernah dipasang ke Worker.
    for (const match of source.matchAll(/export const (\w+Routes)\s*=\s*new Hono/g)) {
      assert.ok(
        prefixes.has(match[1]!),
        `${file}: router '${match[1]}' tidak di-mount di ${APP_FILE}`,
      );
    }

    // Nama router berakhiran `Routes`; `c.get('user')` dan sejenisnya bukan rute.
    for (const match of source.matchAll(
      /(\w+Routes)\.(get|post|put|patch|delete)\(\s*\n?\s*'([^']+)'/g,
    )) {
      const [, router, method, path] = match;
      const prefix = prefixes.get(router!);
      assert.ok(
        prefix !== undefined,
        `${file}: router '${router}' dipakai tetapi tidak di-mount di ${APP_FILE}`,
      );
      assert.ok(METHODS[method!] === true, `metode tak dikenal: ${method}`);
      routes.push({ method: method!, path: joinPath(prefix, path!), source: file });
    }
  }

  return routes;
}

function documentedOperations(): Array<{ method: string; path: string }> {
  return Object.entries(openApiDocument.paths).flatMap(([path, item]) =>
    Object.keys(item as Record<string, unknown>)
      .filter((key) => METHODS[key] === true)
      .map((method) => ({ method, path })),
  );
}

describe('dokumen OpenAPI', () => {
  it('mendokumentasikan setiap rute yang terdaftar di Worker', () => {
    const documented = new Set(
      documentedOperations().map((op) => `${op.method.toUpperCase()} ${op.path}`),
    );

    const missing = registeredRoutes()
      .map((route) => `${route.method.toUpperCase()} ${route.path}  (${route.source})`)
      .filter((key) => !documented.has(key.split('  ')[0]!));

    assert.deepEqual(missing, [], 'Rute berikut belum ada di src/docs/openapi.paths.ts');
  });

  it('tidak mendokumentasikan rute yang tidak ada', () => {
    const registered = new Set(
      registeredRoutes().map((route) => `${route.method.toUpperCase()} ${route.path}`),
    );

    const extra = documentedOperations()
      .map((op) => `${op.method.toUpperCase()} ${op.path}`)
      .filter((key) => !registered.has(key));

    assert.deepEqual(extra, [], 'Dokumen memuat rute yang tidak terdaftar di Worker');
  });

  it('semua $ref menunjuk skema yang ada', () => {
    const available = new Set(Object.keys(openApiDocument.components.schemas));
    const dangling: string[] = [];

    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (node === null || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (key === '$ref' && typeof value === 'string') {
          const name = value.replace('#/components/schemas/', '');
          if (!available.has(name)) dangling.push(value);
        } else {
          walk(value);
        }
      }
    };

    walk(openApiDocument.paths);
    walk(openApiDocument.components);
    assert.deepEqual([...new Set(dangling)], [], 'Ada $ref yang tidak menunjuk skema apa pun');
  });

  it('setiap operasi punya ringkasan dan tag yang terdaftar', () => {
    const tags = new Set(openApiDocument.tags.map((tag) => tag.name));
    const problems: string[] = [];

    for (const [path, item] of Object.entries(openApiDocument.paths)) {
      for (const [method, operation] of Object.entries(item as Record<string, unknown>)) {
        if (METHODS[method] !== true) continue;
        const op = operation as { tags?: string[]; summary?: string };
        if (!op.summary) problems.push(`${method.toUpperCase()} ${path}: tanpa summary`);
        for (const tag of op.tags ?? []) {
          if (!tags.has(tag)) problems.push(`${method.toUpperCase()} ${path}: tag '${tag}' tak dikenal`);
        }
        if ((op.tags ?? []).length === 0) problems.push(`${method.toUpperCase()} ${path}: tanpa tag`);
      }
    }

    assert.deepEqual(problems, []);
  });
});
