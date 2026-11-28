/**
 * Discover local plugin sources and score their "ready to open source" state.
 *
 * Discovery prefers the profile's own dependency table, because that is the
 * exact set of plugins installed on this machine with a usable source path
 * (`link:` and `file:` specs point at real directories).
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gitSync, isFile, listFiles, matchesEntry, readJson, readText, sizeOf } from './util.js';
import { LICENSES } from './templates.js';

const PLACEHOLDER = /YOUR_GITHUB_USER|<your[-_]?name>|example\.com/i;
const TEXT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.json', '.md', '.yml', '.yaml', '.html', '.css', '.txt', '.toml']);
/** Documentation may legitimately contain machine paths in install examples. */
const DOC_EXTENSIONS = new Set(['.md', '.txt']);

/** Absolute directories of locally installed bundles, from every known profile. */
export function profilePluginDirs() {
  const home = process.env.DSH_HOME && process.env.DSH_HOME.length > 0
    ? process.env.DSH_HOME
    : join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh');
  const profiles = [];
  if (typeof process.env.DSH_PROFILE_DIR === 'string' && process.env.DSH_PROFILE_DIR !== '') {
    profiles.push(process.env.DSH_PROFILE_DIR);
  }
  try {
    for (const entry of readdirSync(join(home, 'profiles'), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = join(home, 'profiles', entry.name);
      if (!profiles.includes(dir)) profiles.push(dir);
    }
  } catch {
    // No profiles directory: only the env-provided profile (if any) is scanned.
  }
  const dirs = [];
  const seen = new Set();
  for (const profileDir of profiles) {
    const pkg = readJson(join(profileDir, 'package.json'));
    const deps = pkg?.dependencies ?? {};
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec !== 'string') continue;
      if (!spec.startsWith('link:') && !spec.startsWith('file:')) continue;
      let path = spec.slice(5);
      if (!/^[A-Za-z]:[\\/]/.test(path) && !path.startsWith('/') && !path.startsWith('\\\\')) {
        path = resolve(profileDir, path);
      }
      const absolute = resolve(path);
      const key = absolute.toLowerCase();
      if (seen.has(key)) continue;
      if (!existsSync(join(absolute, 'package.json'))) continue;
      seen.add(key);
      dirs.push({ dir: absolute, source: `${name} · ${path.replace(/\\/g, '/')}` });
    }
  }
  return dirs;
}

export function repoNameOf(packageName) {
  return String(packageName ?? '').split('/').pop() ?? '';
}

export function githubSlug(url) {
  const match = /github\.com[:/]+([^/]+)\/([^/.#]+)/i.exec(String(url ?? ''));
  return match === null ? null : `${match[1]}/${match[2]}`;
}

function isPluginPackage(pkg) {
  if (pkg === null || typeof pkg !== 'object' || typeof pkg.name !== 'string') return false;
  if (pkg.dsh !== undefined && pkg.dsh !== null) return true;
  if (typeof pkg.name === 'string' && pkg.name.startsWith('dsh-')) return true;
  const keywords = Array.isArray(pkg.keywords) ? pkg.keywords : [];
  return keywords.includes('dsh-plugin');
}

/** Read one directory into a candidate record, or null when it is not a plugin. */
export function readCandidate(dir) {
  const pkg = readJson(join(dir, 'package.json'));
  if (!isPluginPackage(pkg)) return null;
  let gitRepo = false;
  try {
    gitRepo = existsSync(join(dir, '.git'));
  } catch {
    gitRepo = false;
  }
  return {
    dir,
    name: pkg.name,
    version: typeof pkg.version === 'string' ? pkg.version : '0.0.0',
    description: typeof pkg.description === 'string' ? pkg.description : '',
    repo: repoNameOf(pkg.name),
    gitRepo,
    packageJson: pkg,
  };
}

/** List candidates from the profile plus any extra roots. */
export function discover(extraRoots = []) {
  const seen = new Set();
  const out = [];
  const push = (dir, source) => {
    const absolute = resolve(dir);
    if (seen.has(absolute.toLowerCase())) return;
    const candidate = readCandidate(absolute);
    if (candidate === null) return;
    seen.add(absolute.toLowerCase());
    out.push({ ...candidate, source });
  };
  for (const entry of profilePluginDirs()) push(entry.dir, entry.source);
  for (const root of extraRoots) {
    const trimmed = typeof root === 'string' ? root.trim() : '';
    if (trimmed === '') continue;
    const candidate = readCandidate(resolve(trimmed));
    if (candidate !== null) {
      push(candidate.dir, 'extra root');
      continue;
    }
    // Otherwise treat the root as a container with one level of plugin folders.
    try {
      for (const entry of readdirSync(trimmed, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const child = resolve(trimmed, entry.name);
        const childCandidate = readCandidate(child);
        if (childCandidate !== null) push(child, `extra root: ${entry.name}`);
      }
    } catch {
      // Not a readable directory: ignore this root.
    }
  }
  return out;
}

function hasEntry(files, file) {
  if (!Array.isArray(files)) return false;
  return files.some((entry) => matchesEntry(entry, file));
}

function check(id, status, detail) {
  return { id, status, detail: detail ?? '' };
}

function licenseCheck(dir, pkg, licenseId) {
  const license = LICENSES[licenseId] ?? LICENSES['AGPL-3.0-or-later'];
  const checks = [];
  checks.push(pkg.license === licenseId
    ? check('license-field', 'ok', licenseId)
    : check('license-field', 'fix', `当前 ${pkg.license ?? '（未声明）'} → ${licenseId}`));
  const text = readText(join(dir, 'LICENSE'));
  if (text === null) {
    checks.push(check('license-file', 'fix', '缺少 LICENSE 文件'));
  } else if (!text.includes(license.marker)) {
    checks.push(check('license-file', 'fix', 'LICENSE 内容不是目标协议全文'));
  } else if (text.length < 10_000) {
    checks.push(check('license-file', 'fix', 'LICENSE 看起来被截断了'));
  } else {
    checks.push(check('license-file', 'ok', `${text.length} 字节`));
  }
  return checks;
}

function manifestChecks(dir, pkg) {
  const checks = [];
  const runtime = [];
  if (isFile(join(dir, 'index.js'))) runtime.push('index.js');
  if (isFile(join(dir, 'client.js'))) runtime.push('client.js');
  if (isFile(join(dir, 'cordis.patch.yml'))) runtime.push('cordis.patch.yml');
  if (existsSync(join(dir, 'locale')) && isFile(join(dir, 'locale/en.json'))) runtime.push('locale/en.json');
  const icon = findIcon(dir);
  if (icon !== null) runtime.push(icon);

  const missing = runtime.filter((file) => !hasEntry(pkg.files, file));
  checks.push(missing.length === 0
    ? check('manifest-files', 'ok', runtime.join(', '))
    : check('manifest-files', 'fix', `files 缺少：${missing.join(', ')}`));

  const exportsMap = pkg.exports !== null && typeof pkg.exports === 'object' ? pkg.exports : {};
  const wanted = [];
  if (isFile(join(dir, 'client.js'))) wanted.push(['./client', './client.js']);
  if (icon !== null) wanted.push(['./icon', `./${icon}`]);
  if (existsSync(join(dir, 'locale'))) wanted.push(['./locale/*.json', './locale/*.json']);
  const missingExports = wanted.filter(([key]) => typeof exportsMap[key] !== 'string');
  checks.push(missingExports.length === 0
    ? check('manifest-exports', 'ok', wanted.map(([key]) => key).join(', '))
    : check('manifest-exports', 'fix', `exports 缺少：${missingExports.map(([key]) => key).join(', ')}`));
  return checks;
}

function findIcon(dir) {
  for (const name of ['icon.svg', 'icon.png', 'icon.jpg', 'icon.jpeg', 'icon.webp']) {
    if (isFile(join(dir, name))) return name;
  }
  return null;
}

function repoLinkChecks(pkg, candidate, githubUser) {
  const repository = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  const homepage = pkg.homepage;
  const bugs = typeof pkg.bugs === 'string' ? pkg.bugs : pkg.bugs?.url;
  const values = [repository, homepage, bugs].filter((value) => typeof value === 'string' && value !== '');
  if (values.length === 0) return [check('repo-links', 'fix', githubUser ? '将写入仓库地址' : '需要先填 GitHub 用户名')];
  const placeholder = values.find((value) => PLACEHOLDER.test(value));
  if (placeholder !== undefined) return [check('repo-links', 'fix', `占位地址：${placeholder}`)];
  const slug = githubSlug(repository ?? '');
  if (slug === null) return [check('repo-links', 'manual', 'repository 不是 GitHub 地址')];
  return [check('repo-links', 'ok', slug)];
}

function readmeChecks(dir, pkg, licenseId) {
  const checks = [];
  const text = readText(join(dir, 'README.md'));
  if (text === null) {
    checks.push(check('readme', 'fix', '缺少 README.md'));
    checks.push(check('readme-badge', 'fix', 'README 不存在'));
    checks.push(check('readme-license', 'fix', 'README 不存在'));
    return checks;
  }
  checks.push(check('readme', 'ok', `${text.length} 字符`));
  checks.push(text.includes('powered_by-dsh')
    ? check('readme-badge', 'ok')
    : check('readme-badge', 'fix', '缺少 powered by dsh 徽章'));
  const license = LICENSES[licenseId] ?? LICENSES['AGPL-3.0-or-later'];
  const mentionsLicense = text.includes(licenseId) || text.includes(license.name) || /GNU Affero|MIT License|Apache License/.test(text);
  const linksLicense = /\[LICENSE\]\(LICENSE\)/i.test(text);
  checks.push(mentionsLicense && linksLicense
    ? check('readme-license', 'ok')
    : check('readme-license', 'fix', '缺少许可证说明段'));
  return checks;
}

function localeChecks(dir, pkg) {
  const dirPath = join(dir, 'locale');
  const problems = [];
  const names = ['en.json', 'zh.json'];
  for (const name of names) {
    const path = join(dirPath, name);
    if (!isFile(path)) {
      problems.push(`locale/${name}`);
      continue;
    }
    const data = readJson(path);
    if (data?.meta === undefined || typeof data.meta.title !== 'string' || typeof data.meta.description !== 'string') {
      problems.push(`locale/${name} 缺 meta`);
    }
  }
  return [problems.length === 0
    ? check('locale-meta', 'ok', names.map((name) => `locale/${name}`).join(', '))
    : check('locale-meta', 'fix', `待补：${problems.join(', ')}`)];
}

function iconChecks(dir) {
  const icon = findIcon(dir);
  if (icon === null) return [check('icon', 'fix', '缺少图标，将写入通用图标')];
  const size = sizeOf(join(dir, icon));
  if (size === 0) return [check('icon', 'fix', `${icon} 为空`)];
  if (size > 256 * 1024) return [check('icon', 'manual', `${icon} 超过 256 KiB`)];
  if (icon.endsWith('.svg')) {
    const text = readText(join(dir, icon)) ?? '';
    if (!text.trimStart().startsWith('<svg')) return [check('icon', 'manual', `${icon} 不是有效 SVG`)];
  }
  return [check('icon', 'ok', `${icon} · ${size} 字节`)];
}

function changelogChecks(dir) {
  return isFile(join(dir, 'CHANGELOG.md'))
    ? [check('changelog', 'ok')]
    : [check('changelog', 'fix', '缺少 CHANGELOG.md')];
}

function gitignoreChecks(dir) {
  const text = readText(join(dir, '.gitignore'));
  if (text === null) return [check('gitignore', 'fix', '缺少 .gitignore')];
  return text.includes('node_modules')
    ? [check('gitignore', 'ok')]
    : [check('gitignore', 'fix', '.gitignore 没有忽略 node_modules')];
}

/** Scan shipped text files for secrets and machine-local paths. */
export function scanSecrets(dir) {
  const hits = [];
  const files = listFiles(dir, { max: 1500 });
  for (const file of files) {
    if (hits.length >= 20) break;
    const extension = file.slice(file.lastIndexOf('.')).toLowerCase();
    if (!TEXT_EXTENSIONS.has(extension)) continue;
    if (file.startsWith('assets/') && file.endsWith('.txt')) continue;
    const text = readText(join(dir, file));
    if (text === null || text.length > 400_000) continue;
    const add = (kind) => hits.push({ file, kind });
    if (/ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/.test(text)) add('github-token');
    if (/(api[_-]?key|secret|password|access[_-]?token)\s*[:=]\s*['"][^'"\s]{8,}['"]/i.test(text)) add('secret-literal');
    if (!DOC_EXTENSIONS.has(extension) && /[A-Za-z]:[\\/]Users[\\/]|\/home\/[^/\s]+\/|\/Users\/[^/\s]+\//.test(text)) add('local-path');
    if (/-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----/.test(text)) add('private-key');
  }
  return hits;
}

function gitChecks(dir) {
  const repo = gitSync(dir, 'rev-parse', '--is-inside-work-tree');
  if (!repo.ok || repo.stdout !== 'true') {
    return {
      checks: [
        check('git-repo', 'fix', '还不是 git 仓库，发布时会 git init'),
        check('git-clean', 'fix', '仓库未初始化'),
        check('git-remote', 'fix', '仓库未初始化'),
        check('git-pushed', 'fix', '仓库未初始化'),
      ],
      git: { repo: false },
    };
  }
  const branch = gitSync(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
  const status = gitSync(dir, 'status', '--porcelain');
  const dirty = status.ok && status.stdout !== '';
  const remote = gitSync(dir, 'remote', 'get-url', 'origin');
  const hasRemote = remote.ok && remote.stdout !== '';
  const upstream = gitSync(dir, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}');
  let ahead = null;
  if (upstream.ok && upstream.stdout !== '') {
    const count = gitSync(dir, 'rev-list', '--count', '@{u}..HEAD');
    ahead = count.ok ? Number.parseInt(count.stdout, 10) : null;
  }
  const checks = [
    check('git-repo', 'ok', `${branch.ok ? branch.stdout : '?'}${hasRemote ? ` → ${remote.stdout}` : ''}`),
    dirty
      ? check('git-clean', 'fix', `${status.stdout.split('\n').length} 个未提交改动`)
      : check('git-clean', 'ok'),
    hasRemote
      ? check('git-remote', 'ok', remote.stdout)
      : check('git-remote', 'fix', '没有 origin，发布时添加'),
    ahead === null
      ? check('git-pushed', 'fix', '还没有上游分支，发布时 push')
      : ahead === 0
        ? check('git-pushed', 'ok')
        : check('git-pushed', 'fix', `${ahead} 个提交未推送`),
  ];
  return {
    checks,
    git: {
      repo: true,
      branch: branch.ok ? branch.stdout : 'main',
      dirty,
      remote: hasRemote ? remote.stdout : null,
      upstream: upstream.ok ? upstream.stdout : null,
      ahead,
    },
  };
}

/** Full readiness report for one plugin directory. */
export function inspectPlugin(dir, options = {}) {
  const candidate = readCandidate(dir);
  if (candidate === null) return null;
  const licenseId = options.license ?? 'AGPL-3.0-or-later';
  const pkg = candidate.packageJson;
  const checks = [
    ...licenseCheck(dir, pkg, licenseId),
    ...manifestChecks(dir, pkg),
    ...repoLinkChecks(pkg, candidate, options.githubUser),
    ...gitignoreChecks(dir),
    ...readmeChecks(dir, pkg, licenseId),
    ...changelogChecks(dir),
    ...localeChecks(dir, pkg),
    ...iconChecks(dir),
  ];
  const secrets = scanSecrets(dir);
  checks.push(secrets.length === 0
    ? check('secrets', 'ok')
    : check('secrets', 'manual', secrets.slice(0, 6).map((hit) => `${hit.file} (${hit.kind})`).join(', ')));
  const gitInfo = gitChecks(dir);
  checks.push(...gitInfo.checks);
  const summary = {
    total: checks.length,
    ok: checks.filter((item) => item.status === 'ok').length,
    fix: checks.filter((item) => item.status === 'fix').length,
    manual: checks.filter((item) => item.status === 'manual').length,
  };
  return {
    ...candidate,
    packageJson: undefined,
    checks,
    summary,
    ready: summary.fix === 0 && summary.manual === 0,
    secrets,
    git: gitInfo.git,
    files: {
      hasHost: isFile(join(dir, 'index.js')),
      hasClient: isFile(join(dir, 'client.js')),
      hasLocale: existsSync(join(dir, 'locale')),
      hasIcon: findIcon(dir) !== null,
      hasReadme: isFile(join(dir, 'README.md')),
      hasLicense: isFile(join(dir, 'LICENSE')),
      hasChangelog: isFile(join(dir, 'CHANGELOG.md')),
      hasGitignore: isFile(join(dir, '.gitignore')),
    },
  };
}

/** Read the raw package.json of a directory (used by the pipeline). */
export function packageOf(dir) {
  return readJson(join(dir, 'package.json'));
}

/** Read a package file's text (used for changelog extraction). */
export function textOf(dir, file) {
  return readFileSync(join(dir, file), 'utf8');
}
