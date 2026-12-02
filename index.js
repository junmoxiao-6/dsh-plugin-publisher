/**
 * Host half of `dsh-plugin-publisher`.
 *
 * Owns the same-origin JSON API the Settings page uses, the local state file
 * (GitHub login, target license, last run) and the optional GitHub token:
 *
 *   GET  /api/plugin-publisher/state
 *        → { githubUser, license, tokenConfigured, tokenSource, lastRun }
 *   POST /api/plugin-publisher/settings   { githubUser?, license? }
 *   POST /api/plugin-publisher/token      { token }        empty token clears it
 *   GET  /api/plugin-publisher/scan?githubUser=<login>
 *        → { plugins: [ readiness report ... ] }
 *   POST /api/plugin-publisher/prepare    { dir, dryRun?, githubUser?, license? }
 *   POST /api/plugin-publisher/publish    { dir, dryRun?, githubUser?, repo?, isTemplate?, release? }
 *
 * State lives under `$DSH_HOME/plugin-publisher/` and never stores file
 * contents or the token inside the JSON state (the token is a separate file
 * with user-only permissions, or comes from `GITHUB_TOKEN`).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { inspectPlugin, discover, readCandidate, snapshotGit } from './lib/inspect.js';
import { listPublishableFilesFs } from './lib/sanitize.js';
import { preparePlugin } from './lib/prepare.js';
import { publishPlugin } from './lib/publish.js';
import { brief } from './lib/util.js';

const ROUTE_PREFIX = '/api/plugin-publisher';
const STATE_VERSION = 1;
const MAX_BODY = 256 * 1024;
const DEFAULT_LICENSE = 'AGPL-3.0-or-later';
const SCAN_CACHE_MS = 8_000;

/** Short-lived scan cache: a scan spawns git per plugin, which is the slow part. */
let scanCache = { key: null, at: 0, data: null };
function invalidateScanCache() {
  scanCache = { key: null, at: 0, data: null };
}

function stateDir() {
  const home = process.env.DSH_HOME && process.env.DSH_HOME.length > 0
    ? process.env.DSH_HOME
    : join(homedir(), '.dsh');
  return join(home, 'plugin-publisher');
}

const statePath = () => join(stateDir(), 'state.json');
const tokenPath = () => join(stateDir(), 'token');

function emptyState() {
  return { version: STATE_VERSION, githubUser: '', license: DEFAULT_LICENSE, roots: [], lastRun: null };
}

function normaliseRoots(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string' && item.trim() !== '').map((item) => item.trim());
  if (typeof value === 'string') {
    return value.split(/[\n,;]+/).map((item) => item.trim()).filter((item) => item !== '');
  }
  return [];
}

function loadState() {
  try {
    const raw = JSON.parse(readFileSync(statePath(), 'utf8'));
    if (raw === null || typeof raw !== 'object' || raw.version !== STATE_VERSION) return emptyState();
    return {
      version: STATE_VERSION,
      githubUser: typeof raw.githubUser === 'string' ? raw.githubUser : '',
      license: typeof raw.license === 'string' && raw.license !== '' ? raw.license : DEFAULT_LICENSE,
      roots: normaliseRoots(raw.roots),
      lastRun: raw.lastRun !== null && typeof raw.lastRun === 'object' ? raw.lastRun : null,
    };
  } catch {
    return emptyState();
  }
}

function saveState(state) {
  mkdirSync(stateDir(), { recursive: true });
  const temporary = `${statePath()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  renameSync(temporary, statePath());
}

function readTokenFile() {
  try {
    const value = readFileSync(tokenPath(), 'utf8').trim();
    return value === '' ? null : value;
  } catch {
    return null;
  }
}

function tokenInfo() {
  const fromEnv = typeof process.env.GITHUB_TOKEN === 'string' && process.env.GITHUB_TOKEN.trim() !== ''
    ? process.env.GITHUB_TOKEN.trim()
    : null;
  if (fromEnv !== null) return { token: fromEnv, source: 'env' };
  const fromFile = readTokenFile();
  if (fromFile !== null) return { token: fromFile, source: 'file' };
  return { token: '', source: 'none' };
}

function writeTokenFile(token) {
  mkdirSync(stateDir(), { recursive: true });
  if (token === '') {
    if (existsSync(tokenPath())) rmSync(tokenPath(), { force: true });
    return;
  }
  writeFileSync(tokenPath(), token, { encoding: 'utf8', mode: 0o600 });
}

function sendJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY) throw new Error('request body too large');
    chunks.push(chunk);
  }
  if (total === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  const value = JSON.parse(text);
  return value !== null && typeof value === 'object' ? value : {};
}

function normaliseDir(dir) {
  if (typeof dir !== 'string' || dir.trim() === '') throw new Error('dir is required');
  const candidate = readCandidate(dir.trim());
  if (candidate === null) throw new Error(`不是可发布的 DSH 插件目录：${dir}`);
  return candidate.dir;
}

function settings(state, token) {
  return {
    githubUser: state.githubUser,
    license: state.license,
    roots: state.roots,
    tokenConfigured: token.token !== '',
    tokenSource: token.source,
    lastRun: state.lastRun,
  };
}

function runReport(dir, options) {
  const token = tokenInfo();
  const state = loadState();
  const report = inspectPlugin(dir, {
    license: options.license ?? state.license,
    githubUser: options.githubUser ?? state.githubUser,
  });
  if (report === null) throw new Error(`不是可发布的 DSH 插件目录：${dir}`);
  return { report, state, token };
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const route = url.pathname.slice(ROUTE_PREFIX.length) || '/';
  const method = req.method ?? 'GET';
  const token = tokenInfo();
  const state = loadState();

  if (route === '/state' && method === 'GET') {
    return sendJson(res, 200, settings(state, token));
  }

  if (route === '/settings' && method === 'POST') {
    const body = await readBody(req);
    if (typeof body.githubUser === 'string') state.githubUser = body.githubUser.trim();
    if (typeof body.license === 'string' && body.license.trim() !== '') state.license = body.license.trim();
    if (body.roots !== undefined) state.roots = normaliseRoots(body.roots);
    saveState(state);
    invalidateScanCache();
    return sendJson(res, 200, settings(state, tokenInfo()));
  }

  if (route === '/token' && method === 'POST') {
    const body = await readBody(req);
    if (typeof body.token !== 'string') return sendJson(res, 400, { error: 'token must be a string' });
    writeTokenFile(body.token.trim());
    invalidateScanCache();
    return sendJson(res, 200, settings(state, tokenInfo()));
  }

  if (route === '/scan' && method === 'GET') {
    const githubUser = url.searchParams.get('githubUser') ?? state.githubUser;
    const deep = url.searchParams.get('deep') === '1';
    const extraRoots = [...state.roots, ...url.searchParams.getAll('root')].filter((value) => value !== '');
    const cacheKey = JSON.stringify({ githubUser, deep, roots: extraRoots, license: state.license });
    if (scanCache.key === cacheKey && Date.now() - scanCache.at < SCAN_CACHE_MS) {
      return sendJson(res, 200, scanCache.data);
    }
    const candidates = discover(extraRoots);
    // One git probe per plugin, all in parallel: the per-process spawn cost is
    // the dominant part of a scan on Windows.
    const snapshots = await Promise.all(candidates.map((candidate) => snapshotGit(candidate.dir).catch(() => ({ repo: false }))));
    const plugins = [];
    for (const [index, candidate] of candidates.entries()) {
      try {
        const report = inspectPlugin(candidate.dir, {
          license: state.license,
          githubUser,
          files: listPublishableFilesFs(candidate.dir),
          deep,
        }, snapshots[index]);
        if (report !== null) plugins.push({ ...report, source: candidate.source });
      } catch (error) {
        plugins.push({
          dir: candidate.dir,
          name: candidate.name,
          version: candidate.version,
          description: candidate.description,
          source: candidate.source,
          error: brief(error),
        });
      }
    }
    const payload = {
      ...settings(state, token),
      githubUser,
      plugins,
    };
    scanCache = { key: cacheKey, at: Date.now(), data: payload };
    return sendJson(res, 200, payload);
  }

  if (route === '/prepare' && method === 'POST') {
    const body = await readBody(req);
    const dir = normaliseDir(body.dir);
    const report = inspectPlugin(dir, {
      license: body.license ?? state.license,
      githubUser: body.githubUser ?? state.githubUser,
    });
    const prepared = preparePlugin(dir, {
      dryRun: body.dryRun === true,
      license: body.license ?? state.license,
      githubUser: body.githubUser ?? state.githubUser,
      repo: typeof body.repo === 'string' && body.repo !== '' ? body.repo : undefined,
      sanitize: body.sanitize !== false,
    });
    const after = inspectPlugin(dir, {
      license: body.license ?? state.license,
      githubUser: body.githubUser ?? state.githubUser,
    });
    invalidateScanCache();
    return sendJson(res, 200, { ok: true, before: report, after, ...prepared });
  }

  if (route === '/publish' && method === 'POST') {
    const body = await readBody(req);
    const dir = normaliseDir(body.dir);
    const options = {
      token: token.token,
      githubUser: body.githubUser ?? state.githubUser,
      license: body.license ?? state.license,
      repo: typeof body.repo === 'string' && body.repo !== '' ? body.repo : undefined,
      isTemplate: body.isTemplate === true,
      private: body.private === true,
      release: body.release === true,
      dryRun: body.dryRun === true,
      sanitize: body.sanitize !== false,
      prepare: body.prepare !== false,
      message: typeof body.message === 'string' ? body.message : undefined,
    };
    const result = await publishPlugin(dir, options);
    invalidateScanCache();
    if (body.dryRun !== true) {
      state.lastRun = {
        dir,
        repo: result.repo,
        ok: result.ok,
        at: new Date().toISOString(),
        steps: result.steps,
        repoUrl: result.repoUrl ?? null,
      };
      saveState(state);
    }
    return sendJson(res, 200, result);
  }

  return sendJson(res, 404, { error: 'not found' });
}

export function apply(ctx) {
  try {
    ctx.inject(['webServer'], (scoped) => {
      scoped.effect(() => scoped.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: (req, res) => {
          void handle(req, res).catch((error) => {
            try {
              sendJson(res, 400, { error: brief(error) });
            } catch {
              // response already sent
            }
          });
        },
      }), 'dsh-plugin-publisher: API routes');
    });
  } catch {
    // A Host without webServer simply has no Settings page; nothing else to do.
  }
}
