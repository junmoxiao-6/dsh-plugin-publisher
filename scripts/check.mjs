#!/usr/bin/env node
/**
 * Static checks for this bundle — no dependencies, no network.
 * Run: node scripts/check.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const passes = [];
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const readJson = (file) => JSON.parse(read(file));

function check(label, fn) {
  try {
    fn();
    passes.push(label);
  } catch (error) {
    failures.push(`${label}: ${error?.message ?? String(error)}`);
  }
}
function expect(condition, message) {
  if (!condition) throw new Error(message);
}

const pkg = readJson('package.json');
const files = pkg.files ?? [];
const packed = (file) => files.some((entry) => {
  if (typeof entry !== 'string') return false;
  const pattern = entry.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${pattern}$`).test(file);
});

check('manifest', () => {
  expect(/^[a-z0-9][a-z0-9._-]*$/.test(pkg.name), 'invalid package name');
  expect(pkg.license === 'AGPL-3.0-or-later', 'license must be AGPL-3.0-or-later');
  expect(pkg.type === 'module', 'type must be module');
  expect(pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'dsh.bundle.patch missing');
  expect(Array.isArray(pkg.dsh?.client?.inject) && pkg.dsh.client.inject.length > 0, 'dsh.client.inject missing');
});

check('patch row matches the package', () => {
  const patch = read('cordis.patch.yml');
  expect(patch.includes(`name: '${pkg.name}'`), `patch must insert name: '${pkg.name}'`);
});

check('client module id matches the package', () => {
  const source = read('client.js');
  const loaded = /__ModuleLoader__\.load\(\{\s*id:\s*'([^']+)'/.exec(source);
  expect(loaded !== null, '__ModuleLoader__.load id missing');
  expect(loaded[1] === pkg.name, `client id ${loaded[1]} !== ${pkg.name}`);
  expect(source.includes(`name: '${pkg.name}'`), 'client name export missing');
});

check('exported files exist and are packed', () => {
  for (const target of Object.values(pkg.exports ?? {})) {
    if (target.includes('*')) {
      const dir = target.slice(0, target.lastIndexOf('/'));
      expect(existsSync(join(ROOT, dir)), `missing export directory ${dir}`);
      expect(readdirSync(join(ROOT, dir)).length > 0, `${dir} is empty`);
      continue;
    }
    expect(existsSync(join(ROOT, target)), `missing export target ${target}`);
  }
  for (const entry of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'LICENSE', 'README.md', 'locale/en.json', 'lib/inspect.js']) {
    expect(packed(entry), `${entry} must be in files`);
  }
});

check('JavaScript syntax', () => {
  for (const file of ['index.js', 'client.js', 'lib/inspect.js', 'lib/prepare.js', 'lib/publish.js', 'lib/sanitize.js', 'lib/templates.js', 'lib/util.js']) {
    try {
      execFileSync(process.execPath, ['--check', join(ROOT, file)], { stdio: 'pipe' });
    } catch (error) {
      if (error?.code === 'EPERM' || error?.code === 'EACCES') continue;
      throw error;
    }
  }
});

check('locale metadata', () => {
  for (const file of readdirSync(join(ROOT, 'locale'))) {
    if (!file.endsWith('.json')) continue;
    const data = readJson(`locale/${file}`);
    expect(typeof data.meta?.title === 'string' && typeof data.meta?.description === 'string', `locale/${file} meta incomplete`);
  }
});

check('icon', () => {
  const size = statSync(join(ROOT, 'icon.svg')).size;
  expect(size < 256 * 1024, 'icon too large');
  expect(read('icon.svg').trimStart().startsWith('<svg'), 'icon.svg is not SVG');
});

check('LICENSE', () => {
  const text = read('LICENSE');
  expect(text.includes('GNU AFFERO GENERAL PUBLIC LICENSE'), 'LICENSE text missing');
  expect(text.length > 30_000, 'LICENSE looks truncated');
});

check('README badge', () => {
  expect(read('README.md').includes('powered_by-dsh'), 'README must keep the powered-by-dsh badge');
});

for (const label of passes) console.log(`  ok    ${label}`);
for (const failure of failures) console.log(`  FAIL  ${failure}`);
console.log(`\n${passes.length} passed, ${failures.length} failed\n`);
process.exit(failures.length === 0 ? 0 : 1);
