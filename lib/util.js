/**
 * Small shared helpers: subprocess, filesystem, JSON and text scanning.
 *
 * Everything here is intentionally dependency-free so the bundle works in a
 * plain DSH profile without any install or build step.
 */
import { execFile, execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Run a command without a shell and fold failures into a result object. */
export async function run(command, args, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd: options.cwd,
      timeout: options.timeout ?? 120_000,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: 'echo',
        ...(options.env ?? {}),
      },
    });
    return { ok: true, code: 0, stdout: String(stdout).trim(), stderr: String(stderr).trim() };
  } catch (error) {
    return {
      ok: false,
      code: typeof error?.code === 'number' ? error.code : -1,
      stdout: String(error?.stdout ?? '').trim(),
      stderr: String(error?.stderr ?? error?.message ?? '').trim(),
    };
  }
}

/** Run git in a directory. */
export function git(cwd, ...args) {
  return run('git', args, { cwd });
}

/**
 * Synchronous git for cheap read-only probes used by the readiness scan.
 * The write path (publish) uses the asynchronous `git` on purpose.
 */
export function gitSync(cwd, ...args) {
  try {
    const stdout = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: 30_000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return { ok: true, code: 0, stdout: String(stdout).trim(), stderr: '' };
  } catch (error) {
    return {
      ok: false,
      code: typeof error?.status === 'number' ? error.status : -1,
      stdout: String(error?.stdout ?? '').trim(),
      stderr: String(error?.stderr ?? error?.message ?? '').trim(),
    };
  }
}

export function exists(path) {
  try {
    return existsSync(path);
  } catch {
    return false;
  }
}

export function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

export function readJson(path) {
  const text = readText(path);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function ensureDir(path) {
  mkdirSync(path, { recursive: true });
}

/** Write a file only when its content would change; returns true when written. */
export function writeTextIfChanged(path, content) {
  if (readText(path) === content) return false;
  ensureDir(dirname(path));
  writeFileSync(path, content, 'utf8');
  return true;
}

/** Write pretty JSON only when it would change. */
export function writeJsonIfChanged(path, value) {
  return writeTextIfChanged(`${path}`, `${JSON.stringify(value, null, 2)}\n`);
}

/** List files below a directory, skipping heavy/irrelevant directories. */
export function listFiles(root, options = {}) {
  const max = options.max ?? 4000;
  const skip = new Set(['node_modules', '.git', 'dist', 'build', '.cache', 'vendor', 'coverage']);
  const out = [];
  const walk = (dir) => {
    if (out.length >= max) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= max) return;
      if (entry.name.startsWith('.') && entry.name !== '.gitignore' && entry.name !== '.github') {
        if (entry.isDirectory()) continue;
      }
      const absolute = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (skip.has(entry.name)) continue;
        walk(absolute);
      } else if (entry.isFile()) {
        out.push(relative(root, absolute).split(sep).join('/'));
      }
    }
  };
  walk(root);
  return out;
}

/** File size in bytes, or 0. */
export function sizeOf(path) {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}

/** First line of a multi-line error message, capped for UI display. */
export function brief(error) {
  const message = error instanceof Error ? error.message : String(error ?? 'unknown error');
  return message.split('\n')[0].slice(0, 500);
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Read `remote.origin.url` straight from .git/config (no subprocess). */
export function gitRemoteFromConfig(dir) {
  const text = readText(join(dir, '.git', 'config'));
  if (text === null) return null;
  const block = /\[remote "origin"\]([\s\S]*?)(?=\n\[|$)/.exec(text);
  if (block === null) return null;
  const url = /^\s*url\s*=\s*(.+)$/m.exec(block[1]);
  return url === null ? null : url[1].trim();
}

/** Match one `files` / `exports` entry (which may contain `*`) against a path. */
export function matchesEntry(entry, file) {
  if (typeof entry !== 'string') return false;
  const pattern = entry.split('*').map(escapeRegExp).join('.*');
  return new RegExp(`^${pattern}$`).test(file);
}
