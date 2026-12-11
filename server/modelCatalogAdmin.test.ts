// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createModelCatalogAdmin } from './modelCatalogAdmin.mjs';
import defaults from '../src/lib/imageModelCatalog.json';
import { parseImageModelCatalog } from '../shared/imageModelCatalog.mjs';

const run = promisify(execFile);
const origin = 'http://localhost:5190';
const password = 'a sufficiently long password';
const cleanups: Array<() => Promise<unknown>> = [];
const fastModel = 'Midjourney-v8.2-Fast';
const legacyCatalog = (catalog = defaults) => ({ ...structuredClone(catalog), families: catalog.families
  .filter(family => family.id !== 'nano-banana-3')
  .map(family => ({ ...structuredClone(family), lines: structuredClone(family.lines.filter(line => line.model !== fastModel)) })) });
afterEach(async () => { vi.useRealTimers(); for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

async function fixture(dataDir?: string, secureCookies?: boolean, trustProxy = false) {
  const dir = dataDir ?? await mkdtemp(join(tmpdir(), 'catalog-admin-'));
  if (!dataDir) cleanups.push(() => rm(dir, { recursive: true, force: true }));
  const admin = await createModelCatalogAdmin({ dataDir: dir, origin, secureCookies, trustProxy });
  const server: Server = createServer(async (req, res) => {
    if (!await admin.handle(req, res)) { res.writeHead(404); res.end(); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No server address');
  const base = `http://127.0.0.1:${address.port}`;
  let cookie = '';
  let csrf = '';
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await admin.close();
  }
  cleanups.push(close);
  async function request(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(base + path, { method, headers: {
      ...(method !== 'GET' ? { Origin: origin, 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(csrf ? { 'X-Model-Catalog-CSRF': csrf } : {}), ...headers,
    }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { response, status: response.status, data: text ? JSON.parse(text) : null };
  }
  async function bootstrap() {
    const { stdout } = await run(process.execPath, ['server/modelCatalogAdmin.mjs', 'setup'], {
      cwd: process.cwd(), env: { ...process.env, MODEL_CATALOG_DATA_DIR: dir, MODEL_ADMIN_ORIGIN: origin },
    });
    return new URL(stdout.trim()).hash.slice('#setup='.length);
  }
  async function setup() {
    const token = await bootstrap();
    const result = await request('/model-admin-api/setup', 'POST', { token, password });
    expect(result.status).toBe(200);
    cookie = result.response.headers.get('set-cookie')!.split(';')[0];
    csrf = result.data.csrfToken;
    return { token, result };
  }
  return { dir, base, request, setup, bootstrap, close };
}

describe('model catalog admin HTTP service', () => {
  it('serves the bundled public catalog before setup, without exposing admin state', async () => {
    const f = await fixture();
    const publicResult = await f.request('/image-model-catalog.json');
    expect(publicResult.status).toBe(200);
    expect(publicResult.response.headers.get('access-control-allow-origin')).toBe('*');
    expect(publicResult.response.headers.has('access-control-allow-credentials')).toBe(false);
    expect(publicResult.response.headers.has('set-cookie')).toBe(false);
    const head = await fetch(f.base + '/image-model-catalog.json', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect(head.headers.get('access-control-allow-origin')).toBe('*');
    expect(publicResult.data.families).toHaveLength(7);
    expect(publicResult.data.families.flatMap((family: any) => family.lines)).toHaveLength(24);
    expect(publicResult.data).toEqual(legacyCatalog());
    const full = (await f.request('/image-model-catalog.json?catalogVersion=2')).data;
    expect(full).toEqual(defaults);
    expect(full.families.flatMap((family: any) => family.lines)).toHaveLength(27);
    expect(full.families.find((family: any) => family.id === 'nano-banana-3').lines.map((line: any) => line.model)).toEqual([
      'gemini-nano-banana-3-offical', 'gemini-nano-banana-3',
    ]);
    expect((await f.request('/image-model-catalog.json?catalogVersion=1')).data).toEqual(publicResult.data);
    const fullHead = await fetch(f.base + '/image-model-catalog.json?catalogVersion=2', { method: 'HEAD' });
    expect(fullHead.status).toBe(200);
    expect(await fullHead.text()).toBe('');
    expect((await f.request('/model-admin-api/session')).data).toEqual({ authenticated: false, configured: false });
    expect((await f.request('/model-admin-api/state')).status).toBe(401);
    expect((await f.request('/unrelated')).status).toBe(404);
  });

  it('migrates stored admin catalogs by adding the new family without replacing current presentation choices', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'catalog-admin-legacy-'));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const legacy = structuredClone(defaults);
    legacy.families = legacy.families.filter(family => family.id !== 'nano-banana-3');
    const pro = legacy.families.find(family => family.id === 'nano-banana-pro')!;
    pro.label = 'Saved Pro label';
    pro.lines[0].visibleIn = { gallery: false, agent: true };
    await writeFile(join(dir, 'admin.json'), JSON.stringify({
      schemaVersion: 1, credentials: null,
      draft: legacy, draftVersion: 0,
      published: legacy, publishedRevision: 0,
      history: [{ revision: 0, at: new Date().toISOString(), catalog: legacy }],
    }));

    const restarted = await fixture(dir);
    await restarted.setup();
    const state = (await restarted.request('/model-admin-api/state')).data;
    const migratedPro = state.published.families.find((family: any) => family.id === 'nano-banana-pro');
    expect(migratedPro.label).toBe('Saved Pro label');
    expect(migratedPro.lines[0].visibleIn).toEqual({ gallery: false, agent: true });
    expect(state.published.families.find((family: any) => family.id === 'nano-banana-3')).toMatchObject({
      visibleIn: { gallery: true, agent: true },
      lines: [{ model: 'gemini-nano-banana-3-offical' }, { model: 'gemini-nano-banana-3' }],
    });
  });

  it('bootstraps a running server once, sets protected cookies, and enforces Origin/CSRF', async () => {
    const f = await fixture();
    expect((await f.request('/model-admin-api/setup', 'POST', { token: 'none', password })).status).toBe(403);
    const { token, result } = await f.setup();
    expect(result.response.headers.get('set-cookie')).toContain('HttpOnly');
    expect(result.response.headers.get('set-cookie')).toContain('SameSite=Strict');
    expect(result.response.headers.get('set-cookie')).toContain('Path=/model-admin-api');
    expect((await f.request('/model-admin-api/session')).data.authenticated).toBe(true);
    expect((await f.request('/model-admin-api/setup', 'POST', { token, password })).status).toBe(409);
    expect((await f.request('/model-admin-api/publish', 'POST', { draftVersion: 0 }, { Origin: 'http://evil.test' })).status).toBe(403);
    expect((await f.request('/model-admin-api/publish', 'POST', { draftVersion: 0 }, { 'X-Model-Catalog-CSRF': '' })).status).toBe(403);
    expect((await f.request('/model-admin-api/logout', 'POST')).status).toBe(200);
    expect((await f.request('/model-admin-api/state')).status).toBe(401);
    expect((await f.request('/model-admin-api/login', 'POST', { password: 'bad password' })).status).toBe(401);
    expect((await f.request('/model-admin-api/login', 'POST', { password })).status).toBe(200);
    const persisted = await readFile(join(f.dir, 'admin.json'), 'utf8');
    expect(persisted).not.toContain(password);
    expect(persisted).not.toContain(token);
  });

  it('isolates drafts, serializes conflicting saves, publishes and rolls back as a new revision across restarts', async () => {
    const f = await fixture();
    await f.setup();
    const initial = (await f.request('/model-admin-api/state')).data;
    expect(initial.publishedRevision).toBe(0);
    expect(initial.history.map((item: any) => item.revision)).toEqual([0]);
    const catalog = structuredClone(initial.draft);
    catalog.families[0].label = 'My renamed image family';
    const saves = await Promise.all([
      f.request('/model-admin-api/draft', 'PUT', { catalog, draftVersion: initial.draftVersion }),
      f.request('/model-admin-api/draft', 'PUT', { catalog, draftVersion: initial.draftVersion }),
    ]);
    expect(saves.map(item => item.status).sort()).toEqual([200, 409]);
    expect((await f.request('/image-model-catalog.json?catalogVersion=2')).data).toEqual(initial.published);
    expect((await f.request('/model-admin-api/publish', 'POST', { draftVersion: initial.draftVersion })).status).toBe(409);
    const saved = saves.find(item => item.status === 200)!.data;
    const published = await f.request('/model-admin-api/publish', 'POST', { draftVersion: saved.draftVersion });
    expect(published.data.publishedRevision).toBe(1);
    expect((await f.request('/image-model-catalog.json?catalogVersion=2')).data).toEqual(catalog);
    expect((await f.request('/image-model-catalog.json')).data).toEqual(legacyCatalog(catalog));
    expect((await f.request('/model-admin-api/rollback', 'POST', { revision: 0, expectedPublishedRevision: 0 })).status).toBe(409);
    const rollback = await f.request('/model-admin-api/rollback', 'POST', { revision: 0, expectedPublishedRevision: 1 });
    expect(rollback.data.publishedRevision).toBe(2);
    expect(rollback.data.published).toEqual(initial.published);
    expect(rollback.data.draft).toEqual(initial.published);
    expect(rollback.data.draftVersion).toBe(saved.draftVersion + 1);
    await f.close();
    const restarted = await fixture(f.dir);
    expect((await restarted.request('/image-model-catalog.json?catalogVersion=2')).data).toEqual(initial.published);
    const login = await restarted.request('/model-admin-api/login', 'POST', { password });
    expect(login.status).toBe(200);
    const recovered = (await restarted.request('/model-admin-api/state', 'GET', undefined, {
      Cookie: login.response.headers.get('set-cookie')!.split(';')[0],
    })).data;
    expect(recovered).toEqual(rollback.data);
  });

  it('persists migration of legacy drafts, publications and every historical revision without changing administrator data', async () => {
    const f = await fixture();
    await f.setup();
    await f.close();
    const file = join(f.dir, 'admin.json');
    const original = JSON.parse(await readFile(file, 'utf8'));
    const revisionZero = legacyCatalog();
    revisionZero.families.reverse();
    revisionZero.families[0].label = '历史 MJ 名称';
    const published = legacyCatalog();
    published.families[0].label = '已发布自定义名称';
    published.families[0].lines.reverse();
    const t3 = published.families[0].lines.find(line => line.model === 'nano-banana-pro-official-t3')!;
    t3.label = '保留的 T3 名称'; t3.shortLabel = '旧简称'; t3.visibleIn = { gallery: false, agent: false };
    const draft = structuredClone(published);
    draft.families[0].label = '未发布草稿名称';
    const legacy = { ...original, draft, draftVersion: 7, published, publishedRevision: 1, history: [
      { revision: 1, at: '2026-11-28T01:00:00Z', catalog: published },
      { revision: 0, at: '2026-11-27T01:00:00Z', catalog: revisionZero },
    ] };
    await writeFile(file, JSON.stringify(legacy));
    const migrated = await fixture(f.dir);
    const normalized = JSON.parse(await readFile(file, 'utf8'));
    expect(normalized).toEqual({ ...legacy, draft: parseImageModelCatalog(draft), published: parseImageModelCatalog(published),
      history: legacy.history.map(entry => ({ ...entry, catalog: parseImageModelCatalog(entry.catalog) })),
    });
    expect(normalized.credentials).toEqual(original.credentials);
    for (const catalog of [normalized.draft, normalized.published, ...normalized.history.map((entry: any) => entry.catalog)]) {
      expect(catalog.families.flatMap((family: any) => family.lines)).toHaveLength(27);
      expect(catalog.families.find((family: any) => family.id === 'midjourney-v82').lines.at(-1)).toMatchObject({
        model: fastModel, visibleIn: { gallery: false, agent: false },
      });
    }
    expect((await migrated.request('/image-model-catalog.json')).data).toEqual(published);
    expect((await migrated.request('/image-model-catalog.json?catalogVersion=2')).data).toEqual(normalized.published);
    const login = await migrated.request('/model-admin-api/login', 'POST', { password });
    expect(login.status).toBe(200);
    const headers = { Cookie: login.response.headers.get('set-cookie')!.split(';')[0], 'X-Model-Catalog-CSRF': login.data.csrfToken };
    const state = (await migrated.request('/model-admin-api/state', 'GET', undefined, headers)).data;
    expect(state.draft).toEqual(normalized.draft);
    expect(state.draftVersion).toBe(7);
    expect(state.publishedRevision).toBe(1);
    const rollback = await migrated.request('/model-admin-api/rollback', 'POST', { revision: 0, expectedPublishedRevision: 1 }, headers);
    expect(rollback.status).toBe(200);
    expect(rollback.data.published).toEqual(normalized.history[1].catalog);
    expect(rollback.data.history.map((entry: any) => entry.revision)).toEqual([2, 1, 0]);
    await migrated.close();
    const saved = await readFile(file, 'utf8');
    const restarted = await fixture(f.dir);
    expect((await restarted.request('/image-model-catalog.json?catalogVersion=2')).data).toEqual(normalized.history[1].catalog);
    expect(await readFile(file, 'utf8')).toBe(saved);
    expect((await restarted.request('/model-admin-api/login', 'POST', { password })).status).toBe(200);
  });

  it.each(['draft', 'published', 'history'] as const)('refuses invalid saved %s identities without overwriting the file', async target => {
    const f = await fixture();
    await f.setup();
    await f.close();
    const file = join(f.dir, 'admin.json');
    const saved = JSON.parse(await readFile(file, 'utf8'));
    const catalog = target === 'history' ? saved.history[0].catalog : saved[target];
    catalog.families[0].lines[0].model = 'unknown-full-schema-model';
    const invalid = JSON.stringify(saved);
    await writeFile(file, invalid);
    await expect(createModelCatalogAdmin({ dataDir: f.dir, origin })).rejects.toThrow('refusing to replace saved state');
    expect(await readFile(file, 'utf8')).toBe(invalid);
  });

  it('publishes Fast visibility in the full catalog and excludes only Fast for older clients', async () => {
    const f = await fixture();
    await f.setup();
    const catalog = structuredClone(defaults);
    const family = catalog.families.find(family => family.id === 'midjourney-v82')!;
    family.lines.reverse();
    const fast = family.lines.find(line => line.model === fastModel)!;
    fast.label = '自定义 Fast 名称'; fast.visibleIn = { gallery: false, agent: true };
    family.lines.find(line => line.model === 'Midjourney-全系列')!.label = '保留的原线路名称';
    const saved = await f.request('/model-admin-api/draft', 'PUT', { catalog, draftVersion: 0 });
    expect(saved.status).toBe(200);
    expect((await f.request('/model-admin-api/publish', 'POST', { draftVersion: saved.data.draftVersion })).status).toBe(200);
    expect((await f.request('/image-model-catalog.json?catalogVersion=2')).data).toEqual(catalog);
    expect((await f.request('/image-model-catalog.json')).data).toEqual(legacyCatalog(catalog));
    expect((await f.request('/model-admin-api/state')).data.published).toEqual(catalog);
  });

  it('rejects invalid input and oversized bodies without corrupting the saved catalog', async () => {
    const f = await fixture();
    await f.setup();
    const initial = (await f.request('/model-admin-api/state')).data;
    const invalid = structuredClone(initial.draft);
    invalid.families[0].lines.pop();
    expect((await f.request('/model-admin-api/draft', 'PUT', { catalog: invalid, draftVersion: 0 })).status).toBe(400);
    expect((await f.request('/model-admin-api/draft', 'PUT', { catalog: initial.draft, draftVersion: -1 })).status).toBe(400);
    expect((await f.request('/model-admin-api/publish', 'POST', { draftVersion: 0, surprise: true })).status).toBe(400);
    expect((await f.request('/model-admin-api/draft', 'PUT', { catalog: 'x'.repeat(70_000), draftVersion: 0 })).status).toBe(413);
    expect((await f.request('/model-admin-api/state')).data).toEqual(initial);
  });

  it('rate limits password guessing', async () => {
    const f = await fixture();
    await f.setup();
    for (let count = 0; count < 10; count++) await f.request('/model-admin-api/login', 'POST', { password: 'incorrect password' });
    expect((await f.request('/model-admin-api/login', 'POST', { password: 'incorrect password' })).status).toBe(429);
  });

  it('expires bootstrap links and rejects invalid password lengths before consuming the link', async () => {
    const f = await fixture();
    const token = await f.bootstrap();
    const file = join(f.dir, 'bootstrap.json');
    const bootstrap = JSON.parse(await readFile(file, 'utf8'));
    expect(bootstrap.hash).not.toBe(token);
    expect(bootstrap.expiresAt - Date.now()).toBeLessThanOrEqual(15 * 60 * 1000);
    expect((await f.request('/model-admin-api/setup', 'POST', { token, password: 'short' })).status).toBe(400);
    expect((await f.request('/model-admin-api/setup', 'POST', { token, password: 'a'.repeat(257) })).status).toBe(400);
    await writeFile(file, JSON.stringify({ ...bootstrap, expiresAt: Date.now() - 1 }));
    expect((await f.request('/model-admin-api/setup', 'POST', { token, password })).status).toBe(403);
    expect((await f.request('/model-admin-api/session')).data.configured).toBe(false);
    await f.setup();
    await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('expires sessions after twelve hours and protects admin responses from caching', async () => {
    const f = await fixture();
    await f.setup();
    const state = await f.request('/model-admin-api/state');
    expect(state.response.headers.get('cache-control')).toBe('no-store');
    expect(state.response.headers.get('x-content-type-options')).toBe('nosniff');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 12 * 60 * 60 * 1000 + 1);
    expect((await f.request('/model-admin-api/state')).status).toBe(401);
    expect((await f.request('/model-admin-api/session')).data).toEqual({ authenticated: false, configured: true });
    expect((await f.request('/model-admin-api/login', 'POST', { password })).status).toBe(200);
  });

  it('returns JSON errors for malformed bodies and incorrect methods or content types', async () => {
    const f = await fixture();
    const malformed = await fetch(f.base + '/model-admin-api/login', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{not json',
    });
    expect(malformed.status).toBe(400);
    expect(typeof (await malformed.json()).error).toBe('string');
    expect((await f.request('/model-admin-api/login', 'POST', { password }, { 'Content-Type': 'text/plain' })).status).toBe(415);
    expect((await f.request('/model-admin-api/login')).status).toBe(405);
    expect((await f.request('/model-admin-api/unknown')).status).toBe(404);
    expect((await f.request('/model-admin-api/login', 'POST', { password }, { Origin: '' })).status).toBe(403);
  });

  it('enforces the body limit on streamed requests without Content-Length', async () => {
    const f = await fixture();
    const result = await new Promise<{ status: number; data: { error: string } }>((resolveResult, reject) => {
      const req = httpRequest(f.base + '/model-admin-api/login', {
        method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      }, response => {
        let body = '';
        response.on('data', chunk => { body += chunk; });
        response.on('end', () => resolveResult({ status: response.statusCode!, data: JSON.parse(body) }));
      });
      req.on('error', reject);
      req.write('{"password":"');
      req.end('x'.repeat(70_000) + '"}');
    });
    expect(result.status).toBe(413);
    expect(typeof result.data.error).toBe('string');
  });

  it('marks the session cookie Secure when configured for HTTPS deployment', async () => {
    const f = await fixture(undefined, true);
    const { result } = await f.setup();
    expect(result.response.headers.get('set-cookie')).toContain('; Secure');
    await expect(f.bootstrap()).rejects.toMatchObject({ code: 1 });
  });

  it('ignores spoofed proxy client headers by default when limiting login attempts', async () => {
    const f = await fixture();
    await f.setup();
    for (let count = 1; count <= 9; count++) {
      const result = await f.request('/model-admin-api/login', 'POST', { password: 'incorrect password' }, {
        'X-Model-Admin-Client-IP': `192.0.2.${count}`,
        'X-Forwarded-For': `198.51.100.${count}`,
      });
      expect(result.status).toBe(401);
    }
    expect((await f.request('/model-admin-api/login', 'POST', { password }, {
      'X-Model-Admin-Client-IP': '192.0.2.100',
    })).status).toBe(429);
  });

  it('separates login limits by validated client IP only when the private proxy is explicitly trusted', async () => {
    const f = await fixture(undefined, undefined, true);
    await f.setup();
    for (let count = 0; count < 10; count++) {
      expect((await f.request('/model-admin-api/login', 'POST', { password: 'incorrect password' }, {
        'X-Model-Admin-Client-IP': '192.0.2.1',
      })).status).toBe(401);
    }
    expect((await f.request('/model-admin-api/login', 'POST', { password }, {
      'X-Model-Admin-Client-IP': '192.0.2.1',
    })).status).toBe(429);
    expect((await f.request('/model-admin-api/login', 'POST', { password }, {
      'X-Model-Admin-Client-IP': '192.0.2.2',
    })).status).toBe(200);
    expect((await f.request('/model-admin-api/login', 'POST', { password }, {
      'X-Model-Admin-Client-IP': '2001:db8::1',
    })).status).toBe(200);
    // Invalid or multiple client addresses fall back to the actual socket peer.
    for (let count = 0; count < 9; count++) {
      expect((await f.request('/model-admin-api/login', 'POST', { password: 'incorrect password' }, {
        'X-Model-Admin-Client-IP': count % 2 ? 'not-an-ip' : '192.0.2.3, 192.0.2.4',
      })).status).toBe(401);
    }
    expect((await f.request('/model-admin-api/login', 'POST', { password }, {
      'X-Forwarded-For': '192.0.2.5',
    })).status).toBe(429);
  });
});
