import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { parseImageModelCatalog } from '../shared/imageModelCatalog.mjs';

const deriveKey = promisify(scrypt);
const BODY_LIMIT = 64 * 1024;
const SESSION_LIFETIME = 12 * 60 * 60 * 1000;
const AUTH_WINDOW = 15 * 60 * 1000;
const COOKIE_NAME = 'model_catalog_admin';
const COOKIE_PATH = '/model-admin-api';
const hash = value => createHash('sha256').update(value).digest('hex');
const randomToken = () => randomBytes(32).toString('base64url');
const integer = value => Number.isSafeInteger(value) && value >= 0;
const clone = value => structuredClone(value);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
function equalSecret(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left), b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
function requireFields(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value, key))) {
    fail(400, 'Invalid request fields');
  }
}
function requirePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    fail(400, 'Password must contain 12 to 256 characters');
  }
}
function normalizeOrigin(origin) {
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || url.pathname !== '/' || url.search || url.hash) throw new Error('MODEL_ADMIN_ORIGIN must be an http(s) origin');
  return url.origin;
}
async function readJsonFile(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function atomicJson(path, value) {
  const temporary = `${path}.${randomBytes(8).toString('hex')}.tmp`;
  let file;
  try {
    file = await open(temporary, 'wx', 0o600);
    await file.writeFile(JSON.stringify(value) + '\n', 'utf8');
    await file.sync();
    await file.close();
    file = null;
    await rename(temporary, path);
  } finally {
    await file?.close();
    await rm(temporary, { force: true });
  }
}
function readBody(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
    fail(415, 'Content-Type must be application/json');
  }
  if (Number(req.headers['content-length']) > BODY_LIMIT) fail(413, 'Request body is too large');
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => finish(new HttpError(408, 'Request body timed out')), 15_000);
    function finish(error, value) {
      clearTimeout(timer);
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
      if (error) { req.resume(); reject(error); } else resolveBody(value);
    }
    function onData(chunk) {
      size += Buffer.byteLength(chunk);
      if (size > BODY_LIMIT) { finish(new HttpError(413, 'Request body is too large')); return; }
      chunks.push(Buffer.from(chunk));
    }
    function onEnd() {
      try { finish(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { finish(new HttpError(400, 'Request body must be valid JSON')); }
    }
    function onError() { finish(new HttpError(400, 'Unable to read request body')); }
    function onAborted() { finish(new HttpError(400, 'Request was aborted')); }
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}
function validateSavedState(value) {
  const draft = parseImageModelCatalog(value?.draft);
  const published = parseImageModelCatalog(value?.published);
  const history = Array.isArray(value?.history)
    ? value.history.map(entry => ({ ...entry, catalog: parseImageModelCatalog(entry?.catalog) })) : null;
  if (!value || value.schemaVersion !== 1 || !integer(value.draftVersion) || !integer(value.publishedRevision)
    || !draft || !published || !history?.length
    || history.length !== value.publishedRevision + 1
    || !history.every(entry => integer(entry.revision) && entry.revision <= value.publishedRevision
      && typeof entry.at === 'string' && Number.isFinite(Date.parse(entry.at)) && entry.catalog)
    || new Set(history.map(entry => entry.revision)).size !== history.length
    || JSON.stringify(history.find(entry => entry.revision === value.publishedRevision)?.catalog) !== JSON.stringify(published)
    || (value.credentials !== null && (!value.credentials || !/^[a-f0-9]{32}$/.test(value.credentials.salt)
      || !/^[a-f0-9]{128}$/.test(value.credentials.hash)))) {
    throw new Error('Invalid model catalog admin data; refusing to replace saved state');
  }
  return { ...value, draft, published, history };
}

function legacyPublicCatalog(catalog) {
  return { ...catalog, families: catalog.families.filter(family => family.id !== 'nano-banana-3').map(family => ({
    ...family, lines: family.lines.filter(line => line.model !== 'Midjourney-v8.2-Fast'),
  })) };
}

/** One service instance owns a data directory; run setup separately to issue a bootstrap link. */
export async function createModelCatalogAdmin({ dataDir = resolve('.local/model-catalog-admin'), origin, secureCookies, trustProxy = false } = {}) {
  const allowedOrigin = normalizeOrigin(origin ?? process.env.MODEL_ADMIN_ORIGIN ?? 'http://127.0.0.1:5173');
  const secure = secureCookies ?? allowedOrigin.startsWith('https:');
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const statePath = join(dataDir, 'admin.json');
  const bootstrapPath = join(dataDir, 'bootstrap.json');
  const defaults = parseImageModelCatalog(JSON.parse(await readFile(new URL('../src/lib/imageModelCatalog.json', import.meta.url), 'utf8')));
  if (!defaults) throw new Error('Invalid bundled model catalog');
  const existing = await readJsonFile(statePath);
  let state = existing ? validateSavedState(existing) : {
    schemaVersion: 1, credentials: null, draft: clone(defaults), draftVersion: 0,
    published: clone(defaults), publishedRevision: 0,
    history: [{ revision: 0, at: new Date().toISOString(), catalog: clone(defaults) }],
  };
  // Validate every revision before writing anything, then persist the complete normalized state in one replacement.
  if (existing && JSON.stringify(existing) !== JSON.stringify(state)) await atomicJson(statePath, state);
  let pending = Promise.resolve();
  let closed = false;
  const sessions = new Map();
  const attempts = new Map();
  const publicState = () => ({
    draft: clone(state.draft), draftVersion: state.draftVersion,
    published: clone(state.published), publishedRevision: state.publishedRevision,
    history: state.history.map(({ revision, at }) => ({ revision, at })),
  });
  function serialize(work) {
    const operation = pending.then(work);
    pending = operation.catch(() => {});
    return operation;
  }
  async function save(next) { await atomicJson(statePath, next); state = next; }
  function sessionFor(req) {
    const cookie = (req.headers.cookie ?? '').split(';').map(part => part.trim())
      .find(part => part.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1);
    const key = cookie && cookie.length < 100 ? hash(cookie) : null;
    const session = key ? sessions.get(key) : null;
    if (!session || session.expiresAt <= Date.now()) { if (key) sessions.delete(key); return null; }
    return { ...session, key };
  }
  function setCookie(res, value, maxAge) {
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${value}; Path=${COOKIE_PATH}; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
  }
  function login(req, res) {
    const old = sessionFor(req);
    if (old) sessions.delete(old.key);
    const now = Date.now();
    for (const [key, value] of sessions) if (value.expiresAt <= now) sessions.delete(key);
    while (sessions.size >= 50) sessions.delete(sessions.keys().next().value);
    const token = randomToken();
    const csrfToken = randomToken();
    sessions.set(hash(token), { csrfToken, expiresAt: now + SESSION_LIFETIME });
    setCookie(res, token, SESSION_LIFETIME / 1000);
    return { authenticated: true, configured: true, csrfToken };
  }
  function rateLimit(req) {
    const now = Date.now();
    for (const [key, value] of attempts) if (value.resetAt <= now) attempts.delete(key);
    // Only opt in behind a private proxy that overwrites this header. Never infer trust from X-Forwarded-For.
    const proxyClientIp = req.headers['x-model-admin-client-ip'];
    const ip = trustProxy && typeof proxyClientIp === 'string' && isIP(proxyClientIp)
      ? proxyClientIp : req.socket.remoteAddress ?? 'unknown';
    const record = attempts.get(ip) ?? { count: 0, resetAt: now + AUTH_WINDOW };
    if (record.count >= 10 || attempts.size >= 1000 && !attempts.has(ip)) fail(429, 'Too many authentication attempts; try again later');
    record.count++;
    attempts.set(ip, record);
  }
  function send(res, status, value, publicResponse = false, headOnly = false) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': publicResponse ? 'no-cache' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(publicResponse ? { 'Access-Control-Allow-Origin': '*' } : {}),
    });
    res.end(headOnly ? undefined : JSON.stringify(value));
  }
  return {
    async handle(req, res) {
      const path = (req.url ?? '').split('?')[0];
      const publicRoute = path === '/image-model-catalog.json';
      if (!publicRoute && !path.startsWith('/model-admin-api/')) return false;
      try {
        if (closed) fail(503, 'Model catalog service is closed');
        if (publicRoute) {
          if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Method not allowed');
          const fullCatalog = new URL(req.url, allowedOrigin).searchParams.get('catalogVersion') === '2';
          send(res, 200, fullCatalog ? state.published : legacyPublicCatalog(state.published), true, req.method === 'HEAD');
          return true;
        }
        const route = path.slice('/model-admin-api/'.length);
        const methods = { session: 'GET', setup: 'POST', login: 'POST', logout: 'POST', state: 'GET', draft: 'PUT', publish: 'POST', rollback: 'POST' };
        if (!Object.hasOwn(methods, route)) fail(404, 'Unknown admin endpoint');
        if (req.method !== methods[route]) fail(405, 'Method not allowed');
        if (req.method !== 'GET' && req.headers.origin !== allowedOrigin) fail(403, 'Origin is not allowed');
        const session = sessionFor(req);
        if (route === 'session') {
          send(res, 200, { authenticated: !!session, configured: !!state.credentials, ...(session ? { csrfToken: session.csrfToken } : {}) });
          return true;
        }
        if (!['setup', 'login'].includes(route) && !session) fail(401, 'Administrator login required');
        if (!['setup', 'login'].includes(route) && req.method !== 'GET'
          && !equalSecret(req.headers['x-model-catalog-csrf'], session.csrfToken)) fail(403, 'Invalid CSRF token');
        if (route === 'state') { send(res, 200, publicState()); return true; }
        if (route === 'logout') {
          sessions.delete(session.key);
          setCookie(res, '', 0);
          send(res, 200, { authenticated: false, configured: !!state.credentials });
          return true;
        }
        if (route === 'setup' || route === 'login') rateLimit(req);
        const body = await readBody(req);
        const result = await serialize(async () => {
          if (route === 'setup') {
            requireFields(body, ['token', 'password']);
            if (state.credentials) fail(409, 'Administrator is already configured');
            requirePassword(body.password);
            if (typeof body.token !== 'string' || body.token.length > 256) fail(403, 'Invalid or expired setup link');
            // Re-read so a CLI setup issued after this server started works immediately.
            const bootstrap = await readJsonFile(bootstrapPath);
            if (!bootstrap || !Number.isFinite(bootstrap.expiresAt) || bootstrap.expiresAt <= Date.now()
              || !equalSecret(hash(body.token), bootstrap.hash)) fail(403, 'Invalid or expired setup link');
            const salt = randomBytes(16).toString('hex');
            const passwordHash = (await deriveKey(body.password, salt, 64)).toString('hex');
            await save({ ...state, credentials: { salt, hash: passwordHash } });
            await rm(bootstrapPath, { force: true }).catch(() => {});
            return login(req, res);
          }
          if (route === 'login') {
            requireFields(body, ['password']);
            if (typeof body.password !== 'string' || body.password.length > 256) fail(400, 'Invalid password');
            if (!state.credentials) fail(409, 'Administrator is not configured');
            const actual = (await deriveKey(body.password, state.credentials.salt, 64)).toString('hex');
            if (!equalSecret(actual, state.credentials.hash)) fail(401, 'Invalid password');
            return login(req, res);
          }
          // A queued request must still have a live session when its turn starts.
          if (!sessionFor(req)) fail(401, 'Administrator login required');
          const next = clone(state);
          if (route === 'draft') {
            requireFields(body, ['catalog', 'draftVersion']);
            if (!integer(body.draftVersion)) fail(400, 'Invalid draft version');
            const catalog = parseImageModelCatalog(body.catalog);
            if (!catalog) fail(400, 'Invalid image model catalog');
            if (body.draftVersion !== state.draftVersion) fail(409, 'Draft has changed; reload before saving');
            next.draft = catalog;
            next.draftVersion++;
          } else if (route === 'publish') {
            requireFields(body, ['draftVersion']);
            if (!integer(body.draftVersion)) fail(400, 'Invalid draft version');
            if (body.draftVersion !== state.draftVersion) fail(409, 'Draft has changed; reload before publishing');
            next.published = clone(state.draft);
            next.publishedRevision++;
            next.history.unshift({ revision: next.publishedRevision, at: new Date().toISOString(), catalog: clone(next.published) });
          } else if (route === 'rollback') {
            requireFields(body, ['revision', 'expectedPublishedRevision']);
            if (!integer(body.revision) || !integer(body.expectedPublishedRevision)) fail(400, 'Invalid published revision');
            if (body.expectedPublishedRevision !== state.publishedRevision) fail(409, 'Published catalog has changed; reload before rolling back');
            const previous = state.history.find(entry => entry.revision === body.revision);
            if (!previous) fail(404, 'Published revision was not found');
            next.published = clone(previous.catalog);
            next.draft = clone(previous.catalog);
            next.draftVersion++;
            next.publishedRevision++;
            next.history.unshift({ revision: next.publishedRevision, at: new Date().toISOString(), catalog: clone(next.published) });
          }
          await save(next);
          return publicState();
        });
        send(res, 200, result);
      } catch (error) {
        req.resume();
        if (!res.headersSent && !res.destroyed) send(res, error instanceof HttpError ? error.status : 500,
          { error: error instanceof HttpError ? error.message : 'Unable to process model catalog request' });
      }
      return true;
    },
    async close() { closed = true; await pending; sessions.clear(); attempts.clear(); },
  };
}

async function main() {
  const command = process.argv[2];
  const dataDir = resolve(process.env.MODEL_CATALOG_DATA_DIR ?? '.local/model-catalog-admin');
  const origin = normalizeOrigin(process.env.MODEL_ADMIN_ORIGIN ?? 'http://127.0.0.1:5173');
  if (command === 'setup') {
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    const existing = await readJsonFile(join(dataDir, 'admin.json'));
    if (existing?.credentials) throw new Error('Administrator is already configured');
    const token = randomToken();
    await atomicJson(join(dataDir, 'bootstrap.json'), { hash: hash(token), expiresAt: Date.now() + AUTH_WINDOW });
    // This one-time URL is the only intentional secret output. The token is never stored in plaintext.
    process.stdout.write(`${origin}/model-admin/#setup=${token}\n`);
    return;
  }
  if (command !== 'serve') throw new Error('Usage: node server/modelCatalogAdmin.mjs setup|serve');
  const secureOverride = process.env.MODEL_ADMIN_SECURE_COOKIES;
  if (secureOverride !== undefined && !['true', 'false'].includes(secureOverride)) throw new Error('MODEL_ADMIN_SECURE_COOKIES must be true or false');
  const trustProxyOverride = process.env.MODEL_ADMIN_TRUST_PROXY;
  if (trustProxyOverride !== undefined && !['true', 'false'].includes(trustProxyOverride)) throw new Error('MODEL_ADMIN_TRUST_PROXY must be true or false');
  const admin = await createModelCatalogAdmin({
    dataDir, origin, secureCookies: secureOverride === undefined ? undefined : secureOverride === 'true',
    trustProxy: trustProxyOverride === 'true',
  });
  const server = createServer(async (req, res) => {
    if (!await admin.handle(req, res)) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Not found' }));
    }
  });
  const port = Number(process.env.MODEL_ADMIN_PORT ?? 5190);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid MODEL_ADMIN_PORT');
  server.requestTimeout = 20_000;
  server.headersTimeout = 10_000;
  await new Promise((resolveServer, reject) => {
    server.once('error', reject);
    server.listen(port, process.env.MODEL_ADMIN_HOST ?? '127.0.0.1', resolveServer);
  });
  process.stdout.write(`Model catalog service listening on port ${port}\n`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    server.close(() => { void admin.close(); });
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
}
