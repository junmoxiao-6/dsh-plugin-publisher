# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/) 与 [Semantic Versioning](https://semver.org/)。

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
