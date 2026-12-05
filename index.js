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

/** Fiber state numbers mirror the Loader's const enum. */
const FIBER_PHASE = { 0: 'pending', 1: 'loading', 2: 'active', 3: 'failed', 4: null, 5: 'unloading' };

/** The profile directory this Host was booted from. */
/** Every profile directory this Host can discover. */
function profileDirectories() {
  const home = process.env.DSH_HOME && process.env.DSH_HOME.length > 0
    ? process.env.DSH_HOME
    : join(homedir(), '.dsh');
  const dirs = [];
  if (typeof process.env.DSH_PROFILE_DIR === 'string' && process.env.DSH_PROFILE_DIR !== '') dirs.push(process.env.DSH_PROFILE_DIR);
  try {
    for (const entry of readdirSync(join(home, 'profiles'), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = join(home, 'profiles', entry.name);
      if (!dirs.includes(dir)) dirs.push(dir);
    }
  } catch {
    // Only the env-provided profile (if any) is known.
  }
  return dirs;
}

/** Merge every profile's dependency table (first spelling wins). */
function collectDependencies(profileDirs) {
  const deps = {};
  for (const dir of profileDirs) {
    const pkg = readJsonAt(join(dir, 'package.json'));
    const table = pkg && pkg.dependencies !== undefined && pkg.dependencies !== null ? pkg.dependencies : {};
    for (const [name, spec] of Object.entries(table)) {
      if (!(name in deps)) deps[name] = spec;
    }
  }
  return deps;
}

function readJsonAt(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function samePath(left, right) {
  return typeof left === 'string' && typeof right === 'string'
    && left.replace(/\\/g, '/').toLowerCase() === right.replace(/\\/g, '/').toLowerCase();
}

/** `package.json` dependency spec → where it is installed from. */
function dependencyInfo(spec, profileDir) {
  const value = typeof spec === 'string' ? spec : '';
  if (value.startsWith('link:') || value.startsWith('file:')) {
    let path = value.slice(5);
    if (!/^[A-Za-z]:[\\/]/.test(path) && !path.startsWith('/') && !path.startsWith('\\\\')) path = resolve(profileDir ?? '.', path);
    return { kind: 'local', dir: resolve(path) };
  }
  if (value.startsWith('github:')) return { kind: 'github' };
  return { kind: 'npm' };
}

/** Resolve an installed package manifest without loading the plugin. */
function resolvePackageManifest(name, profileDir) {
  const requireFrom = [];
  if (profileDir !== null && profileDir !== undefined) {
    try { requireFrom.push(createRequire(join(profileDir, 'package.json'))); } catch { /* ignore */ }
  }
  try { requireFrom.push(createRequire(import.meta.url)); } catch { /* ignore */ }
  for (const req of requireFrom) {
    try { return req.resolve(`${name}/package.json`); } catch { /* try next */ }
  }
  if (profileDir !== null && profileDir !== undefined) {
    const fallback = join(profileDir, 'node_modules', name, 'package.json');
    if (existsSync(fallback)) return fallback;
  }
  return null;
}

/** Display title/description from a plugin's own locale files. */
function localeMeta(dir) {
  const read = (lang) => readJsonAt(join(dir, 'locale', `${lang}.json`))?.meta ?? null;
  const zh = read('zh');
  const en = read('en');
  return {
    title: (zh && typeof zh.title === 'string' ? zh.title : null) ?? (en && typeof en.title === 'string' ? en.title : null),
    description: (zh && typeof zh.description === 'string' ? zh.description : null) ?? (en && typeof en.description === 'string' ? en.description : null),
  };
}

/** GitHub `owner/name` from a manifest repository field or a git remote URL. */
function githubSlugOf(input) {
  const text = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : '');
  const match = /github\.com[:/]+([^/]+)\/([^/.#]+)/i.exec(text);
  return match === null ? null : `${match[1]}/${match[2]}`;
}

/** Package name of a Loader module specifier (`@scope/name` or `name`). */
function packageNameOf(moduleName) {
  if (typeof moduleName !== 'string') return null;
  if (moduleName.startsWith('@')) {
    const parts = moduleName.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
  }
  if (moduleName.includes(':') || moduleName.includes('/')) return null;
  return moduleName;
}

/** Every non-group Loader entry in load order. */
function loaderRows(ctx) {
  const rows = [];
  try {
    const loader = typeof ctx.get === 'function' ? ctx.get('loader') : undefined;
    if (loader === undefined || typeof loader.entries !== 'function') return rows;
    for (const entry of loader.entries()) {
      const options = entry && entry.options;
      if (options === undefined || options.group) continue;
      rows.push({
        entryId: entry.id,
        moduleName: options.name,
        enabled: entry.disabled !== true,
        fiberPhase: entry.fiber === undefined ? null : (FIBER_PHASE[entry.fiber.state] ?? null),
      });
    }
  } catch {
    // Loader unavailable: the board still lists the profile's dependencies.
  }
  return rows;
}

function entriesFor(entries, name) {
  return entries.filter((entry) => entry.moduleName === name || (typeof entry.moduleName === 'string' && entry.moduleName.startsWith(`${name}/`)));
}

/** Phase that best describes a plugin with several Loader rows. */
function aggregatePhase(entries) {
  if (entries.length === 0) return null;
  if (entries.some((entry) => entry.fiberPhase === 'failed')) return 'failed';
  if (entries.some((entry) => entry.fiberPhase === 'active')) return 'active';
  if (entries.every((entry) => entry.enabled === false)) return 'disabled';
  const pending = entries.find((entry) => entry.fiberPhase === 'pending' || entry.fiberPhase === 'loading');
  return pending === undefined ? null : pending.fiberPhase;
}

/** Read the plugin's README (bounded) for the inspection drawer. */
function readmeOf(dir) {
  for (const file of ['README.md', 'readme.md']) {
    try {
      const path = join(dir, file);
      if (!existsSync(path)) continue;
      const text = readFileSync(path, 'utf8');
      return {
        text: text.length > 200_000 ? `${text.slice(0, 200_000)}\n\n…` : text,
        truncated: text.length > 200_000,
        file,
      };
    } catch { /* try the next spelling */ }
  }
  return null;
}

/** Inventory of installed plugins and local plugin sources (read-only). */
function inventory(ctx, includeBuiltins) {
  const profileDirs = profileDirectories();
  const profileDir = profileDirs.length > 0 ? profileDirs[0] : null;
  const deps = collectDependencies(profileDirs);
  const entries = loaderRows(ctx);
  const state = loadState();
  const items = [];
  const byName = new Map();
  const locals = discover(state.roots);
  const localByName = new Map(locals.map((candidate) => [candidate.name, candidate]));
  const entryGroups = new Map();
  for (const entry of entries) {
    const name = packageNameOf(entry.moduleName) ?? entry.moduleName;
    if (!entryGroups.has(name)) entryGroups.set(name, []);
    entryGroups.get(name).push(entry);
  }
  const authorOf = (pkg) => pkg === null || pkg === undefined
    ? null
    : (typeof pkg.author === 'string' ? pkg.author : (pkg.author && typeof pkg.author.name === 'string' ? pkg.author.name : null));
  const buildItem = (name, options) => {
    const local = localByName.get(name) ?? null;
    const dir = options.dir ?? (local === null ? null : local.dir);
    const manifestPath = dir !== null ? join(dir, 'package.json') : resolvePackageManifest(name, profileDir);
    const pkg = manifestPath === null ? null : readJsonAt(manifestPath);
    const resolvedDir = dir ?? (manifestPath === null ? null : dirname(manifestPath));
    const meta = resolvedDir === null ? { title: null, description: null } : localeMeta(resolvedDir);
    const rows = entryGroups.get(name) ?? [];
    const source = options.source ?? (local !== null ? 'local' : (name.startsWith('@deepseek-ai/') ? 'builtin' : 'entry'));
    return {
      name,
      title: meta.title ?? name,
      version: pkg !== null && typeof pkg.version === 'string' ? pkg.version : (local === null ? null : local.version),
      description: meta.description ?? (pkg !== null && typeof pkg.description === 'string' ? pkg.description : (local === null ? '' : local.description)),
      license: pkg !== null && typeof pkg.license === 'string' ? pkg.license : null,
      author: authorOf(pkg),
      repository: pkg === null ? null : githubSlugOf(pkg.repository),
      spec: options.spec ?? 'not installed',
      source,
      dir: resolvedDir,
      editable: local !== null && options.editable !== false,
      builtin: source === 'builtin',
      installed: rows.length > 0,
      phase: aggregatePhase(rows),
      entries: rows,
      readme: resolvedDir !== null && existsSync(join(resolvedDir, 'README.md')),
    };
  };
  const push = (item) => {
    if (byName.has(item.name)) return byName.get(item.name);
    byName.set(item.name, item);
    items.push(item);
    return item;
  };
  for (const [name, spec] of Object.entries(deps)) {
    const info = dependencyInfo(spec, profileDir);
    const item = buildItem(name, {
      spec,
      dir: info.kind === 'local' ? info.dir : null,
      editable: info.kind === 'local',
      source: info.kind === 'local' ? 'local' : (name.startsWith('@deepseek-ai/') ? 'builtin' : 'npm'),
    });
    push(item);
  }
  for (const candidate of locals) {
    if (byName.has(candidate.name)) continue;
    push(buildItem(candidate.name, { spec: 'not installed', source: 'local' }));
  }
  for (const [name, rows] of entryGroups) {
    if (byName.has(name)) continue;
    const item = buildItem(name, { spec: name.startsWith('@deepseek-ai/') ? 'builtin' : 'entry' });
    item.entries = rows;
    item.installed = true;
    item.phase = aggregatePhase(rows);
    push(item);
  }
  return {
    generatedAt: new Date().toISOString(),
    profileDir,
    profiles: profileDirs,
    githubUser: state.githubUser,
    builtinsLoaded: true,
    items,
  };
}

const GITHUB_CACHE = new Map();
const GITHUB_CACHE_MS = 5 * 60_000;

/** Cached GitHub repository snapshot (public data only). */
async function githubSnapshot(repo, token) {
  const key = repo.toLowerCase();
  const cached = GITHUB_CACHE.get(key);
  if (cached !== undefined && Date.now() - cached.at < GITHUB_CACHE_MS) return cached.value;
  const headers = { 'user-agent': 'dsh-plugin-publisher', accept: 'application/vnd.github+json' };
  if (typeof token === 'string' && token !== '') headers.authorization = `Bearer ${token}`;
  const get = async (path) => {
    const response = await fetch(`https://api.github.com${path}`, { headers, signal: AbortSignal.timeout(8000) });
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    return { status: response.status, data };
  };
  let value;
  try {
    const repoResult = await get(`/repos/${repo}`);
    if (repoResult.status !== 200 || repoResult.data === null) {
      value = { exists: false, status: repoResult.status };
    } else {
      const data = repoResult.data;
      const release = await get(`/repos/${repo}/releases/latest`);
      value = {
        exists: true,
        status: 200,
        private: data.private === true,
        archived: data.archived === true,
        htmlUrl: typeof data.html_url === 'string' ? data.html_url : `https://github.com/${repo}`,
        defaultBranch: typeof data.default_branch === 'string' ? data.default_branch : null,
        pushedAt: typeof data.pushed_at === 'string' ? data.pushed_at : null,
        license: data.license !== null && data.license !== undefined ? data.license.spdx_id ?? null : null,
        stars: typeof data.stargazers_count === 'number' ? data.stargazers_count : null,
        latestRelease: release.status === 200 && release.data !== null && typeof release.data.tag_name === 'string'
          ? {
            tag: release.data.tag_name,
            name: typeof release.data.name === 'string' ? release.data.name : null,
            url: typeof release.data.html_url === 'string' ? release.data.html_url : null,
            publishedAt: typeof release.data.published_at === 'string' ? release.data.published_at : null,
            prerelease: release.data.prerelease === true,
          }
          : null,
      };
    }
  } catch (error) {
    value = { exists: null, error: brief(error) };
  }
  GITHUB_CACHE.set(key, { at: Date.now(), value });
  return value;
}

async function handle(req, res, ctx) {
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

  if (route === '/inventory' && method === 'GET') {
    return sendJson(res, 200, inventory(ctx, url.searchParams.get('builtins') === '1'));
  }

  if (route === '/github' && method === 'GET') {
    const repo = url.searchParams.get('repo') ?? '';
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) return sendJson(res, 400, { error: 'repo must be owner/name' });
    return sendJson(res, 200, await githubSnapshot(repo, token.token));
  }

  if (route === '/readme' && method === 'GET') {
    const dir = normaliseDir(url.searchParams.get('dir') ?? '');
    const known = inventory(ctx, false).items.some((item) => samePath(item.dir, dir));
    if (!known) return sendJson(res, 403, { error: 'unknown plugin directory' });
    const doc = readmeOf(dir);
    if (doc === null) return sendJson(res, 404, { error: 'README not found' });
    return sendJson(res, 200, doc);
  }

  return sendJson(res, 404, { error: 'not found' });
}

export function apply(ctx) {  try {
    ctx.inject(['webServer'], (scoped) => {
      scoped.effect(() => scoped.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: (req, res) => {
          void handle(req, res, scoped).catch((error) => {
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
