/**
 * Privacy gate: find machine-local and sensitive text, then redact what can be
 * redacted safely.
 *
 * The publisher never pushes a commit while a finding is still standing:
 *   - redactable findings (tokens, private keys, URL credentials, local user
 *     paths, e-mail addresses, mobile numbers) are rewritten in place;
 *   - history findings and sensitive file names cannot be fixed safely here,
 *     so `publish` stops before the commit/push and explains why.
 *
 * Redaction changes file contents in the working tree; the user can always
 * inspect the changes (`dryRun`) and their own git diff before publishing.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { gitSync, listFiles, readText, sizeOf, writeTextIfChanged } from './util.js';

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.json', '.jsonc', '.md', '.mdx',
  '.yml', '.yaml', '.toml', '.ini', '.cfg', '.conf', '.txt', '.html', '.css', '.svg', '.sh', '.ps1', '.bat',
]);
const DOC_EXTENSIONS = new Set(['.md', '.mdx', '.txt']);
const MAX_FILE_BYTES = 400_000;

/** File names that must never be published, even if the user stages them. */
const SENSITIVE_BASENAME = /^(\.env(\..*)?|\.npmrc|\.git-credentials|\.netrc|id_rsa.*|id_ed25519.*|credentials|secrets|token|cookies)$/i;
const SENSITIVE_EXTENSION = /\.(pem|key|p12|pfx|log|sqlite|sqlite3|db)$/i;

/**
 * Rules are applied in this order. `redactable` drives the readiness status:
 * a redactable finding is a `fix`, anything else stays `manual`.
 */
const RULES = [
  {
    kind: 'github-token',
    redactable: true,
    label: 'GitHub token',
    pattern: /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    replace: () => '***REDACTED-GITHUB-TOKEN***',
    mask: (match) => `${match.slice(0, 4)}…(${match.length})`,
  },
  {
    kind: 'private-key',
    redactable: true,
    label: '私钥',
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g,
    replace: () => '[REDACTED PRIVATE KEY]',
    mask: () => '[PRIVATE KEY]',
  },
  {
    kind: 'url-credentials',
    redactable: true,
    label: 'URL 里的账号密码',
    pattern: /\b(https?:\/\/)[^\s/:@]+(?::[^\s/@]*)?@/g,
    replace: (match, scheme) => scheme,
    mask: () => 'https://***@',
    skip: (match) => /\*\*\*|REDACTED/.test(match),
  },
  {
    kind: 'secret-literal',
    redactable: true,
    label: '看起来是密钥的字面量',
    pattern: /((?:api[_-]?key|apikey|access[_-]?token|auth[_-]?token|client[_-]?secret|private[_-]?key|secret|password|passwd|pwd)\s*[:=]\s*['"])([^'"\s]{8,})(['"])/gi,
    replace: (match, head, value, tail) => `${head}***REDACTED***${tail}`,
    mask: (match) => match.replace(/['"][^'"]{8,}['"]/, '"***"'),
    skip: (match) => /REDACTED/.test(match),
  },
  {
    kind: 'local-user-path',
    redactable: true,
    label: '本机用户路径',
    pattern: /([A-Za-z]:(?:[\\/]){1,2}Users(?:[\\/]){1,2})([^\\/\s'"`]+)/g,
    replace: (match, head) => `${head}***`,
    mask: (match) => match.replace(/Users(?:[\\/]){1,2}[^\\/\s'"`]+$/, 'Users/***'),
    skip: (match) => isPlaceholderUser(match.replace(/^.*Users(?:[\\/]){1,2}/, '')),
  },
  {
    kind: 'home-path',
    redactable: true,
    label: '家目录路径',
    pattern: /(\/home\/|\/Users\/)([^/\s'"`]+)/g,
    replace: (match, head) => `${head}***`,
    mask: (match) => match.replace(/(\/home\/|\/Users\/)[^/\s'"`]+$/, '$1***'),
    skip: (match) => isPlaceholderUser(match.replace(/^\/(?:home|Users)\//, '')),
  },
  {
    kind: 'email',
    redactable: true,
    label: '邮箱地址',
    // `git@github.com` and noreply addresses are protocol/identity, not personal data.
    pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    replace: (match) => (isSafeEmail(match) ? match : '***@***.***'),
    mask: (match) => (isSafeEmail(match) ? match : '***@***.***'),
    skip: (match) => isSafeEmail(match),
  },
  {
    kind: 'phone-cn',
    redactable: true,
    label: '手机号',
    pattern: /(?<!\d)1[3-9]\d{9}(?!\d)/g,
    replace: () => '1**********',
    mask: () => '1**********',
  },
];

function isSafeEmail(value) {
  return /^(git|noreply|users)@/i.test(value) || /@users\.noreply\.github\.com$/i.test(value);
}

/** Placeholder user names used by docs/masks must not be treated as leaks again. */
function isPlaceholderUser(value) {
  return /^(\*\*\*|…|\.\.\.|<[^>]*>|\$\{?[A-Za-z_]+\}?)$/.test(value.trim());
}

function isTextFile(file) {
  const at = file.lastIndexOf('.');
  return at !== -1 && TEXT_EXTENSIONS.has(file.slice(at).toLowerCase());
}

function isDocFile(file) {
  const at = file.lastIndexOf('.');
  return at !== -1 && DOC_EXTENSIONS.has(file.slice(at).toLowerCase());
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

/** Collect findings and the redacted text for one file. */
export function scanText(file, text) {
  const findings = [];
  let redacted = text;
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    const matches = [...redacted.matchAll(rule.pattern)].filter((match) => rule.skip === undefined || !rule.skip(match[0]));
    for (const match of matches) {
      findings.push({
        file,
        kind: rule.kind,
        label: rule.label,
        line: lineOf(redacted, match.index ?? 0),
        preview: rule.mask(match[0]),
        redactable: rule.redactable,
      });
    }
    if (matches.length > 0 && rule.redactable) {
      rule.pattern.lastIndex = 0;
      redacted = redacted.replace(rule.pattern, (...args) => {
        if (rule.skip !== undefined && rule.skip(args[0])) return args[0];
        return rule.replace(...args);
      });
    }
  }
  return { findings, redacted: redacted === text ? null : redacted };
}

/** Minimal .gitignore matcher for directories that are not git repositories yet. */
function ignoreMatcher(dir) {
  const text = readText(join(dir, '.gitignore'));
  if (text === null) return () => false;
  const rules = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#') || line.startsWith('!')) continue;
    const anchored = line.includes('/');
    const dirOnly = line.endsWith('/');
    const body = line.replace(/^\.?\//, '').replace(/\/$/, '');
    if (body === '') continue;
    const regex = new RegExp(`^${body.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);
    rules.push({ regex, anchored, dirOnly });
  }
  if (rules.length === 0) return () => false;
  return (file) => {
    const parts = file.split('/');
    return rules.some((rule) => {
      const candidates = rule.anchored ? [file] : [...parts, ...parts.slice(0, -1)];
      if (rule.dirOnly) {
        return candidates.some((candidate, index) => rule.regex.test(candidate) && index < candidates.length - 1);
      }
      return candidates.some((candidate) => rule.regex.test(candidate));
    });
  };
}

/** Fast listing for scans: filesystem walk + .gitignore, no git subprocess. */
export function listPublishableFilesFs(dir) {
  const ignored = ignoreMatcher(dir);
  return listFiles(dir, { max: 3000 }).filter((file) => !ignored(file));
}

/** Files that would be published: git's own view when possible. */
export function publishableFiles(dir) {
  if (existsSync(join(dir, '.git'))) {
    const cached = gitSync(dir, 'ls-files', '--cached');
    const untracked = gitSync(dir, 'ls-files', '--others', '--exclude-standard');
    const files = new Set();
    for (const stdout of [cached.stdout, untracked.stdout]) {
      for (const line of stdout.split('\n')) {
        const file = line.trim();
        if (file !== '') files.add(file.replace(/\\/g, '/'));
      }
    }
    if (files.size > 0) return [...files];
  }
  return listPublishableFilesFs(dir);
}

export function isSensitiveFileName(file) {
  const base = file.split(/[\\/]/).pop() ?? file;
  return SENSITIVE_BASENAME.test(base) || SENSITIVE_EXTENSION.test(base);
}

/** Scan the working tree (or a given file list) for sensitive text. */
export function scanSensitive(dir, options = {}) {
  const files = options.files ?? publishableFiles(dir);
  const findings = [];
  for (const file of files) {
    if (findings.length >= 200) break;
    if (!isTextFile(file)) continue;
    if (sizeOf(join(dir, file)) > MAX_FILE_BYTES) continue;
    const text = readText(join(dir, file));
    if (text === null) continue;
    findings.push(...scanText(file, text).findings);
  }
  return findings;
}

/** Sensitive *file names* that would be committed. */
export function scanSensitiveNames(dir, files) {
  const list = files ?? publishableFiles(dir);
  return list
    .filter((file) => isSensitiveFileName(file))
    .map((file) => ({
      file,
      kind: 'sensitive-file',
      label: '敏感文件名',
      line: 0,
      preview: file,
      redactable: false,
    }));
}

const HISTORY_COMMITS = 20;
const HISTORY_PATTERN = [
  'gh[pousr]_[A-Za-z0-9]{20,}',
  'github_pat_[A-Za-z0-9_]{20,}',
  'BEGIN [A-Z ]*PRIVATE KEY',
  '[A-Za-z]:[/\\\\]Users[/\\\\]',
  'https?://[^ /\\\\:@]+:[^ /\\\\@]+@',
].join('|');

/** Look for the highest-signal secrets in existing commits (cannot be auto-fixed). */
export function scanHistory(dir) {
  if (!existsSync(join(dir, '.git'))) return [];
  const commits = gitSync(dir, 'rev-list', '--all', '-n', String(HISTORY_COMMITS));
  const hashes = commits.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  if (hashes.length === 0) return [];
  const grep = gitSync(dir, 'grep', '-I', '-n', '-E', HISTORY_PATTERN, ...hashes);
  if (grep.stdout === '') return [];
  const findings = [];
  for (const line of grep.stdout.split('\n')) {
    if (line.trim() === '' || findings.length >= 20) continue;
    const parts = line.split(':');
    const commit = parts.shift() ?? '';
    const file = parts.shift() ?? '';
    const number = Number.parseInt(parts.shift() ?? '0', 10);
    const text = parts.join(':').trim();
    const kind = /PRIVATE KEY/.test(text)
      ? 'history-private-key'
      : /gh[pousr]_|github_pat_/.test(text)
        ? 'history-token'
        : /Users[/\\\\]/.test(text)
          ? 'history-local-path'
          : 'history-credentials';
    findings.push({
      file,
      kind,
      label: '历史提交里的敏感信息',
      line: Number.isNaN(number) ? 0 : number,
      preview: `${commit.slice(0, 8)} ${text.slice(0, 80)}`,
      redactable: false,
    });
  }
  return findings;
}

/**
 * Redact every redactable finding in the working tree.
 * @returns {{findings:Array, changes:Array, remaining:Array, dryRun:boolean}}
 */
export function sanitize(dir, options = {}) {
  const dryRun = options.dryRun === true;
  const findings = scanSensitive(dir);
  const changes = [];
  const byFile = new Map();
  for (const finding of findings) {
    if (!finding.redactable) continue;
    if (!byFile.has(finding.file)) byFile.set(finding.file, []);
    byFile.get(finding.file).push(finding);
  }
  for (const [file, fileFindings] of byFile) {
    const text = readText(join(dir, file));
    if (text === null) continue;
    const result = scanText(file, text);
    if (result.redacted === null) continue;
    if (!dryRun) writeTextIfChanged(join(dir, file), result.redacted);
    changes.push({
      file,
      action: 'redacted',
      detail: `${fileFindings.length} 处：${[...new Set(fileFindings.map((item) => item.label))].join('、')}`,
      count: fileFindings.length,
    });
  }
  const remaining = dryRun ? findings.filter((finding) => !finding.redactable) : scanSensitive(dir).filter((finding) => !finding.redactable);
  return { findings, changes, remaining, dryRun };
}

/** Human-readable one-line summary for logs/errors. */
export function summariseFindings(findings, limit = 8) {
  return findings
    .slice(0, limit)
    .map((finding) => `${finding.file}${finding.line > 0 ? `:${finding.line}` : ''} ${finding.label} ${finding.preview}`)
    .join('; ');
}

export { isDocFile };
