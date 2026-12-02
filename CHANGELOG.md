# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/) 与 [Semantic Versioning](https://semver.org/)。

## 0.2.1 — 2026-12-02

### Changed

- 本地插件源码统一放到  下；README 与生成的新插件安装示例都改成新路径。

## 0.2.0 — 2026-11-29

### Added — 隐私闸门（发布前硬性检查 + 自动脱敏）

- **自动脱敏**：GitHub token、私钥、URL 里的账号密码、疑似密钥字面量、本机用户路径（`C:\Users\…` / `/home/…`）、
  邮箱地址、手机号，在准备/发布时直接改写为占位符（`git@github.com` 等协议地址保留）。
- **硬闸门**：脱敏后仍有残留（历史提交里的敏感信息、敏感文件名如 `.env` / `*.pem` / `*.log` / 数据库文件）时，
  发布会在提交前停止并给出具体位置，不 push。
- **提交前二次检查**：`git add` 之后扫描暂存区，防止已跟踪的敏感文件混进提交。
- **`.gitignore` 强制补齐**：`node_modules/`、`*.log`、`.dsh-*`、`.env*`、`*.pem`、`*.key`、`.npmrc`、
  `cookies.txt` 等忽略项缺失时自动补上。
- **远端清理**：已有 `origin` 是带账号密码的 HTTPS 地址时，自动去掉 URL 里的凭据。
- 新增就绪检查 `privacy-history`（历史提交敏感信息）与更细的 `secrets` 结果；UI 增加「发布前自动脱敏」开关，
  状态页会显示可脱敏 / 需手动 / 历史泄露的数量与位置。

## 0.1.0 — 2026-11-29

### Added

- **扫描**：从 profile 的 `link:` / `file:` 依赖发现本地插件，输出 17 项发布就绪检查。
- **准备**：补齐 LICENSE（AGPL-3.0 全文）、README 骨架/徽章/协议段、`.gitignore`、CHANGELOG、
  locale `meta`、通用图标，补全 `package.json` 的 `license` / `files` / `exports` / `repository` /
  `homepage` / `bugs`；支持 dryRun 预览。
- **发布**：git init/commit、GitHub 账号校验、自动建仓库（需 Token）、origin 设置、push、可选 tag + Release；
  每一步带状态与原始错误。
- **设置页**：设置 → 插件 → 开源发布；GitHub 用户名与 Token 本地保存，中英文案，主题变量样式。
- **状态与安全**：结果存 `$DSH_HOME/plugin-publisher/state.json`，Token 单独存文件或读环境变量；
  不删除文件、不重写插件源码、不改写已有的 origin。

## 许可证

GNU Affero General Public License v3.0 or later（AGPL-3.0-or-later），详见 [LICENSE](LICENSE)。
