# dsh-plugin-publisher

> 把本地 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件整理并发布成公开 GitHub 仓库：
> **就绪检查 → 补 LICENSE/README 徽章/.gitignore/CHANGELOG/图标 → git 提交 → 建仓库 → push → tag + Release**。
>
> Turn local DSH plugins into public GitHub repositories: readiness checks, release fix-ups, git commit, repo creation, push and Release.

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

## 功能

- **扫描本机插件**：从当前 profile 的 `link:` / `file:` 依赖里找出所有本地插件目录，逐个检查发布要素。
- **就绪检查（17 项）**：协议字段、LICENSE 全文、`files`/`exports`、仓库链接、`.gitignore`、README 与徽章、
  CHANGELOG、locale 标题/描述、图标、敏感信息扫描、git 仓库/工作区/origin/已推送状态。
  每项标为 `ok` / `fix`（可自动修）/ `manual`（需人工处理，比如代码里有 token 或本地绝对路径）。
- **一键准备**：只补文件、不改源码——写 LICENSE 全文、README 骨架（含协议段与徽章）、`.gitignore`、
  CHANGELOG、locale `meta`、通用图标，并补全 `package.json` 的 `license` / `files` / `exports` /
  `repository` / `homepage` / `bugs`。支持**预览**（`dryRun`，不写任何文件）。
- **隐私闸门（硬性）**：每次准备/发布前先扫一遍并**自动脱敏**——GitHub token、私钥、URL 里的账号密码、
  看起来是密钥的字面量、本机用户路径（`C:\\Users\\…`）、邮箱地址、手机号；`.gitignore` 会强制补齐
  `env / 密钥 / 日志 / 数据库` 忽略项。**脱敏后仍有残留（历史提交里的敏感信息、敏感文件名）就拒绝提交与推送**，
  不会把隐私带进仓库。发布前还会再查一次暂存区，防止被已跟踪的 `.env`、`*.pem` 混进去。
- **一键发布**：`git init` → `git add/commit` → 校验 GitHub 账号 → 建仓库（有 Token 时自动，无 Token 则提示手动建）
  → 设置 `origin` → `push -u` →（可选）打 tag 推送并创建 Release。每一步都有状态与详情。
- **Token 可选、只存本机**：从 `GITHUB_TOKEN` 环境变量或 `$DSH_HOME/plugin-publisher/token` 读取；
  只写不读，不写进任何仓库。没有 Token 也能完成「准备 + 本地提交」，只差建仓库这一步。
- 中英文案、跟随宿主主题变量、原生 SVG 图标。

## 截图

![插件开源发布页](docs/images/publisher.png)

> 截图放在 `docs/images/`；发布前记得裁掉侧栏、会话标题等个人信息。

## 安装

这是一个 DSH **bundle** 包（`package.json` 里有 `dsh.bundle.patch` 与 `dsh.client`）。

1. 克隆到本地任意目录，例如 `F:/AI/dsh-plugins/dsh-plugin-publisher`：

   ```bash
   git clone <本仓库地址> F:/AI/dsh-plugins/dsh-plugin-publisher
   ```

2. 在 DSH 里安装这个目录（任选其一）：
   - 让 DSH 智能体执行：`安装 F:/AI/dsh-plugins/dsh-plugin-publisher 这个 bundle`；
   - 或使用插件管理器 API：`plugin_manager({ action: "install_bundle", target: "F:/AI/dsh-plugins/dsh-plugin-publisher" })`。

3. 首次安装后界面没变化时，重开一次窗口。

4. 打开 **设置 → 插件 → 开源发布**，先填 GitHub 用户名；想让插件自动建仓库再填一个 Token。

## 使用

1. 页面会列出本机所有本地插件，点开「检查项」看缺什么。
2. **预览准备**：只列出将要写入/修改的文件，不落盘。
3. **准备**：执行修复，然后复查（`fix` 项应归零，剩下的 `manual` 需要你处理，例如代码里的绝对路径）。
4. **发布**：
   - 有 Token：自动建公开仓库、设置 `origin`、推送；勾选「同时打 tag 并建 Release」会按 `CHANGELOG.md` 建 Release。
   - 无 Token：先把能做的做完并本地提交，然后按提示在 GitHub 网页新建同名空仓库（不要勾 README），
     再点一次发布即可推送。
5. 页面底部会显示这次发布每一步的结果；失败步骤会带上 git/GitHub 的原始报错。

## 工作原理

- **Host 半身**（`index.js` + `lib/`）：扫描 profile 依赖、检查目录内容、写文件、跑 `git`、调 GitHub REST API，
  并把「GitHub 用户名 / 目标协议 / 上次发布结果」存到 `$DSH_HOME/plugin-publisher/state.json`。
  Token 单独放在 `$DSH_HOME/plugin-publisher/token`（或环境变量）。
- **Client 半身**（`client.js`）：注册 `settings.plugins.tab` 的一页，调同源接口
  `/api/plugin-publisher/*` 渲染列表、检查项、准备与发布结果。
- **安全边界**：只处理 `package.json` 里带 `dsh` 字段（或 `dsh-` 前缀 / `dsh-plugin` 关键词）的目录；
  准备阶段只新增/补全文件，不删文件、不重写插件源码；发布阶段不改写已有的 `origin`（指向别的仓库时直接报错停下）。
- **隐私边界**：发布前必须通过隐私闸门（见上）。脱敏只改工作区文件、不改历史；历史里有敏感信息时插件会拒绝发布，
  需要你自己用 `git filter-repo` 改写历史、或换一个新仓库重新发布。脱敏是启发式规则，发布前仍建议
  `git diff` 过一眼。

## 已知限制

- 自动建仓库需要 Token；没有 Token 时建仓库只能手动（推送仍走本机 SSH key）。
- 内置协议全文目前只有 AGPL-3.0（DSH 插件统一协议）；要用别的协议，需要把全文放进 `assets/`。
- 脱敏是启发式规则：能识别 token / 私钥 / URL 凭据 / 本机路径 / 邮箱 / 手机号，但不能保证覆盖所有自定义格式；
  历史提交里的敏感信息不会被自动改写，只做拦截。
- 只处理本机目录型插件（`link:` / `file:` 安装）；npm 安装的包没有可编辑源码，不在列表里。
- 发布只涉及 git/GitHub，不做 npm publish。

## 开发

```bash
node --check index.js && node --check client.js
node --check lib/inspect.js && node --check lib/prepare.js && node --check lib/publish.js && node --check lib/util.js && node --check lib/templates.js
node scripts/check.mjs
```

## 许可证

本项目采用 **GNU Affero General Public License v3.0 or later（AGPL-3.0-or-later）**：
强制公开源码的强 copyleft 协议。分发、修改，或把它作为网络服务提供时，
都必须以同一协议公开对应源码。详见 [LICENSE](LICENSE)。

---

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
