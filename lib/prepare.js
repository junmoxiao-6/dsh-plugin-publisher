/**
 * Fix the fixable: write the license, README skeleton, badge, .gitignore,
 * CHANGELOG, locale metadata and icon, then complete the manifest entries that
 * describe those files.
 *
 * The step never deletes files and never rewrites source code. Everything it
 * does is listed in `changes`, and `dryRun` reports the same list without
 * touching the disk. Running it twice is a no-op.
 */
import { join } from 'node:path';
import {
  exists,
  isFile,
  listFiles,
  matchesEntry,
  readJson,
  readText,
  sizeOf,
  writeJsonIfChanged,
  writeTextIfChanged,
} from './util.js';
import { repoNameOf } from './inspect.js';
import {
  ASSETS_DIR,
  BADGE,
  FALLBACK_ICON,
  GITIGNORE,
  GITIGNORE_REQUIRED,
  LICENSES,
  changelogSkeleton,
  localeMeta,
  readmeSkeleton,
} from './templates.js';
import { sanitize, scanSensitive, scanSensitiveNames } from './sanitize.js';

function hasFilesEntry(files, file) {
  if (!Array.isArray(files)) return false;
  return files.some((entry) => matchesEntry(entry, file));
}

function findIcon(dir) {
  for (const name of ['icon.svg', 'icon.png', 'icon.jpg', 'icon.jpeg', 'icon.webp']) {
    if (isFile(join(dir, name))) return name;
  }
  return null;
}

function isPlaceholder(value) {
  return typeof value === 'string' && /YOUR_GITHUB_USER|<your[-_]?name>|example\.com/i.test(value);
}

function githubLinks(githubUser, repo) {
  return {
    repository: { type: 'git', url: `git+https://github.com/${githubUser}/${repo}.git` },
    homepage: `https://github.com/${githubUser}/${repo}#readme`,
    bugs: { url: `https://github.com/${githubUser}/${repo}/issues` },
  };
}

/**
 * Complete `license` / `files` / `exports` / repository links from the files
 * that actually exist now. Runs last so newly written files are included.
 */
function finalizeManifest(dir, pkg, options) {
  const { licenseId, githubUser, repo } = options;
  const next = JSON.parse(JSON.stringify(pkg));
  const details = [];
  if (next.license !== licenseId) {
    next.license = licenseId;
    details.push(`license=${licenseId}`);
  }

  const icon = findIcon(dir);
  const runtime = [];
  if (isFile(join(dir, 'index.js'))) runtime.push('index.js');
  if (isFile(join(dir, 'client.js'))) runtime.push('client.js');
  if (isFile(join(dir, 'cordis.patch.yml'))) runtime.push('cordis.patch.yml');
  if (exists(join(dir, 'locale'))) runtime.push('locale/*.json');
  if (exists(join(dir, 'lib'))) runtime.push('lib/*.js');
  if (exists(join(dir, 'assets'))) runtime.push('assets/*');
  if (icon !== null) runtime.push(icon);
  for (const extra of ['README.md', 'LICENSE', 'CHANGELOG.md']) {
    if (isFile(join(dir, extra))) runtime.push(extra);
  }
  if (!Array.isArray(next.files)) next.files = [];
  const added = runtime.filter((file) => !hasFilesEntry(next.files, file));
  if (added.length > 0) {
    next.files = [...next.files, ...added];
    details.push(`files += ${added.join(', ')}`);
  }

  if (next.exports === undefined || next.exports === null || typeof next.exports !== 'object') next.exports = {};
  const wantedExports = {};
  if (isFile(join(dir, 'index.js'))) wantedExports['.'] = './index.js';
  if (isFile(join(dir, 'client.js'))) wantedExports['./client'] = './client.js';
  if (icon !== null) wantedExports['./icon'] = `./${icon}`;
  if (exists(join(dir, 'locale'))) wantedExports['./locale/*.json'] = './locale/*.json';
  for (const [key, value] of Object.entries(wantedExports)) {
    if (typeof next.exports[key] !== 'string') {
      next.exports[key] = value;
      details.push(`exports["${key}"]`);
    }
  }

  if (githubUser !== null) {
    const links = githubLinks(githubUser, repo);
    const currentRepo = typeof next.repository === 'string' ? next.repository : next.repository?.url;
    if (typeof currentRepo !== 'string' || currentRepo === '' || isPlaceholder(currentRepo)) {
      next.repository = links.repository;
      details.push('repository');
    }
    if (typeof next.homepage !== 'string' || next.homepage === '' || isPlaceholder(next.homepage)) {
      next.homepage = links.homepage;
      details.push('homepage');
    }
    const currentBugs = typeof next.bugs === 'string' ? next.bugs : next.bugs?.url;
    if (typeof currentBugs !== 'string' || currentBugs === '' || isPlaceholder(currentBugs)) {
      next.bugs = links.bugs;
      details.push('bugs');
    }
    if (next.author === undefined || next.author === '') {
      next.author = githubUser;
      details.push('author');
    }
  }

  if (JSON.stringify(next) === JSON.stringify(pkg)) return null;
  return { next, details };
}

export function preparePlugin(dir, options = {}) {
  const dryRun = options.dryRun === true;
  const pkg = readJson(join(dir, 'package.json'));
  if (pkg === null || typeof pkg.name !== 'string') {
    throw new Error('not a plugin directory: package.json is missing or unreadable');
  }
  const licenseId = options.license ?? 'AGPL-3.0-or-later';
  const license = LICENSES[licenseId] ?? LICENSES['AGPL-3.0-or-later'];
  const githubUser = typeof options.githubUser === 'string' && options.githubUser.trim() !== ''
    ? options.githubUser.trim()
    : null;
  const repo = options.repo ?? repoNameOf(pkg.name);
  const changes = [];
  const record = (file, action, detail = '') => changes.push({ file, action, detail });

  const writeText = (file, content) => {
    if (!dryRun) writeTextIfChanged(join(dir, file), content);
  };
  const writeJson = (file, value) => {
    if (!dryRun) writeJsonIfChanged(join(dir, file), value);
  };

  // 1. LICENSE full text
  const licenseText = readText(join(dir, 'LICENSE'));
  if (licenseText === null || !licenseText.includes(license.marker) || licenseText.length < 10_000) {
    const asset = readText(join(ASSETS_DIR, license.file));
    if (asset === null) throw new Error(`bundled license text missing: assets/${license.file}`);
    writeText('LICENSE', asset);
    record('LICENSE', licenseText === null ? 'created' : 'updated', licenseId);
  }

  // 2. .gitignore: create it, or append the entries the privacy gate requires.
  const ignoreText = readText(join(dir, '.gitignore'));
  if (ignoreText === null) {
    writeText('.gitignore', GITIGNORE);
    record('.gitignore', 'created', '含日志 / env / 密钥 / 数据库忽略项');
  } else {
    const present = new Set(ignoreText.split(/\r?\n/).map((line) => line.trim()));
    const missing = GITIGNORE_REQUIRED.filter((line) => !present.has(line));
    if (missing.length > 0) {
      writeText('.gitignore', `${ignoreText.replace(/\n*$/, '\n')}${missing.join('\n')}\n`);
      record('.gitignore', 'updated', `补充忽略项：${missing.join(', ')}`);
    }
  }

  // 3. README (create, or append the missing protocol pieces)
  const readmeText = readText(join(dir, 'README.md'));
  if (readmeText === null) {
    const links = githubUser !== null ? githubLinks(githubUser, repo) : null;
    writeText('README.md', readmeSkeleton({
      name: pkg.name,
      description: typeof pkg.description === 'string' ? pkg.description : '',
      licenseId,
      repoUrl: links === null ? undefined : links.homepage.replace(/#readme$/, ''),
    }));
    record('README.md', 'created');
  } else {
    let text = readmeText;
    const appended = [];
    if (!text.includes('powered_by-dsh')) {
      text = `${text.replace(/\n*$/, '\n')}\n---\n\n${BADGE}\n`;
      appended.push('badge');
    }
    if (!/(AGPL-3\.0-or-later|GNU Affero|MIT License|Apache License)/.test(text)) {
      text = `${text.replace(/\n*$/, '\n')}\n## 许可证\n\n${license.readme}\n`;
      appended.push('许可证段');
    }
    if (appended.length > 0) {
      writeText('README.md', text);
      record('README.md', 'updated', `补充 ${appended.join('、')}`);
    }
  }

  // 4. CHANGELOG
  if (!isFile(join(dir, 'CHANGELOG.md'))) {
    writeText('CHANGELOG.md', changelogSkeleton({
      version: typeof pkg.version === 'string' ? pkg.version : '0.1.0',
      licenseId,
    }));
    record('CHANGELOG.md', 'created');
  }

  // 5. locale metadata (plugin list title/description)
  for (const name of ['zh.json', 'en.json']) {
    const path = join(dir, 'locale', name);
    const data = readJson(path);
    if (data === null || typeof data !== 'object') {
      writeText(`locale/${name}`, localeMeta(pkg.name, typeof pkg.description === 'string' ? pkg.description : pkg.name));
      record(`locale/${name}`, 'created', 'meta.title / meta.description');
      continue;
    }
    const meta = data.meta !== null && typeof data.meta === 'object' ? data.meta : {};
    if (typeof meta.title !== 'string' || typeof meta.description !== 'string') {
      writeJson(`locale/${name}`, {
        ...data,
        meta: {
          ...meta,
          title: typeof meta.title === 'string' && meta.title !== '' ? meta.title : pkg.name,
          description: typeof meta.description === 'string' && meta.description !== ''
            ? meta.description
            : (typeof pkg.description === 'string' ? pkg.description : pkg.name),
        },
      });
      record(`locale/${name}`, 'updated', 'meta.title / meta.description');
    }
  }

  // 6. Icon fallback
  if (findIcon(dir) === null) {
    writeText('icon.svg', FALLBACK_ICON);
    record('icon.svg', 'created', '通用占位图标，发布前建议换成原创图标');
  }

  // 7. Manifest last: it must see the files created above.
  const manifest = finalizeManifest(dir, pkg, { licenseId, githubUser, repo });
  if (manifest !== null) {
    writeJson('package.json', manifest.next);
    record('package.json', 'updated', manifest.details.join('; '));
  }

  // 8. Privacy: redact tokens, keys, local paths, e-mails and phone numbers so
  // nothing sensitive can be committed by the following publish step.
  const privacy = options.sanitize === false
    ? { findings: [...scanSensitive(dir), ...scanSensitiveNames(dir)], changes: [], remaining: [] }
    : sanitize(dir, { dryRun });
  for (const change of privacy.changes) changes.push(change);

  const runtimeFiles = listFiles(dir, { max: 300 });
  return {
    ok: true,
    dir,
    dryRun,
    changes,
    privacy: {
      findings: privacy.findings.length,
      redacted: privacy.changes.reduce((total, change) => total + (change.count ?? 0), 0),
      remaining: privacy.remaining.length,
    },
    fileCount: runtimeFiles.length,
    ignoreBytes: sizeOf(join(dir, '.gitignore')),
  };
}
