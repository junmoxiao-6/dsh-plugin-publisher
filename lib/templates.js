/**
 * Text templates and license assets used by the prepare step.
 *
 * The plugin only bundles the licenses whose full text it ships in `assets/`;
 * adding another license is a matter of dropping its text next to AGPL-3.0.txt
 * and adding an entry to LICENSES.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const ASSETS_DIR = join(PKG_ROOT, 'assets');

/** Full-text assets keyed by the SPDX id we write into package.json. */
export const LICENSES = {
  'AGPL-3.0-or-later': {
    name: 'GNU Affero General Public License v3.0 or later',
    file: 'AGPL-3.0.txt',
    marker: 'GNU AFFERO GENERAL PUBLIC LICENSE',
    readme: [
      '本项目采用 **GNU Affero General Public License v3.0 or later（AGPL-3.0-or-later）**：',
      '强制公开源码的强 copyleft 协议。分发、修改，或把它作为网络服务提供时，',
      '都必须以同一协议公开对应源码。详见 [LICENSE](LICENSE)。',
    ].join('\n'),
  },
};

export const BADGE =
  '[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)';

export const GITIGNORE = [
  'node_modules/',
  '*.log',
  '*.tgz',
  '.DS_Store',
  'Thumbs.db',
  '.dsh-*',
  '.env',
  '.env.*',
  '.npmrc',
  '.git-credentials',
  '.netrc',
  '*.pem',
  '*.key',
  '*.p12',
  '*.pfx',
  '*.sqlite',
  '*.sqlite3',
  '*.db',
  'cookies.txt',
  'token',
  '',
].join('\n');

/** Entries the publisher insists on: anything missing is appended to .gitignore. */
export const GITIGNORE_REQUIRED = [
  'node_modules/',
  '*.log',
  '.dsh-*',
  '.env',
  '.env.*',
  '*.pem',
  '*.key',
  '.npmrc',
  'cookies.txt',
];

export const FALLBACK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect x="3" y="3" width="58" height="58" rx="14" fill="#5b6472"/>
  <path d="M26 18c-3 0-5 2-5 5 0 2 1 3 2 4v6h-4v7h7v4c-1 1-2 2-2 4 0 3 2 5 5 5s5-2 5-5c0-2-1-3-2-4v-4h7v-7h-4v-6c1-1 2-2 2-4 0-3-2-5-5-5z" fill="#d0d7e2"/>
</svg>
`;

export function readmeSkeleton({ name, description, licenseId, repoUrl }) {
  const license = LICENSES[licenseId] ?? LICENSES['AGPL-3.0-or-later'];
  const repo = repoUrl ?? `https://github.com/<your-name>/${name}`;
  return `# ${name}

> ${description || '一句话说明这个插件做什么。'}

${BADGE}

## 功能

- 在这里写清楚它解决什么问题、怎么触发、有什么可观察的效果。

## 安装

这是一个 DSH **bundle** 包（\`package.json\` 里有 \`dsh.bundle.patch\`）。

1. 克隆到本地任意目录，例如 \`F:/AI/dsh-plugins/${name}\`：

   \`\`\`bash
   git clone ${repo}.git F:/AI/dsh-plugins/${name}
   \`\`\`

2. 在 DSH 里安装这个目录（任选其一）：
   - 让 DSH 智能体执行：\`安装 F:/AI/dsh-plugins/${name} 这个 bundle\`；
   - 或使用插件管理器 API：\`plugin_manager({ action: "install_bundle", target: "F:/AI/dsh-plugins/${name}" })\`。

3. 首次安装后界面没变化时，重开一次窗口或在插件管理器里把插件行关一次再打开。

## 工作原理

- **bundle**：npm 包 + \`cordis.patch.yml\` 往 profile 的 Loader 里插入一行。
- **Host 半身**（\`index.js\`）：\`export function apply(ctx)\` 里注册工具/服务/HTTP 路由/持久化。
- **Client 半身**（\`client.js\`）：\`window.__ModuleLoader__.load({ id, factory })\`，\`id\` 必须等于包名。
- 资源（样式/监听/定时器）都在 \`ctx.effect\` 里注册并返回 cleanup。

## 已知限制

- 写清楚它做不到什么、在哪些条件下会降级。

## 开发

\`\`\`bash
node --check index.js && node --check client.js
\`\`\`

## 许可证

${license.readme}

---

${BADGE}
`;
}

export function changelogSkeleton({ version, licenseId }) {
  const license = LICENSES[licenseId] ?? LICENSES['AGPL-3.0-or-later'];
  const today = new Date().toISOString().slice(0, 10);
  return `# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/) 与
[Semantic Versioning](https://semver.org/)。

## ${version} — ${today}

### Added

- 首个公开版本。

## 许可证

${license.name}（${licenseId}），详见 [LICENSE](LICENSE)。
`;
}

export function localeMeta(title, description) {
  return `${JSON.stringify({ meta: { title, description } }, null, 2)}\n`;
}
