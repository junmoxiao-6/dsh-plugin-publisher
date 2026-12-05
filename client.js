/**
 * Client half of `dsh-plugin-publisher`.
 *
 * A page inside Settings → Plugins ("开源发布"): lists the plugins installed on
 * this machine, shows what still keeps each one from being open-sourced,
 * previews the fix-ups, and runs the publish pipeline (git commit → create
 * repository → push → optional Release).
 *
 * The Host half owns every filesystem/git/GitHub operation; this file only
 * renders state and calls the same-origin API under /api/plugin-publisher.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-publisher',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useState } = React;

    /** Locale namespace owned by this plugin. */
    const NS = 'pluginPublisher';
    const API = '/api/plugin-publisher';

    const ZH = {
      nav: '开源发布',
      title: '把插件发布成 GitHub 仓库',
      desc: '扫描本机已安装的插件，补齐 LICENSE / README 徽章 / .gitignore 等发布要素，然后一次完成 git 提交、建仓库、推送和 Release。',
      githubUser: 'GitHub 用户名',
      githubUserHint: '用于生成仓库地址；填了 Token 时以 Token 所属账号为准。',
      save: '保存',
      saved: '已保存',
      token: 'GitHub Token（可选）',
      tokenPlaceholder: 'ghp_…（只写不读，留空清除）',
      tokenMissing: '未配置：只能本地准备与提交，建仓库需手动',
      tokenEnv: '已从环境变量 GITHUB_TOKEN 读取',
      tokenFile: '已保存到本机（$DSH_HOME/plugin-publisher/token）',
      tokenHint: '需要 repo 权限的 classic token，或 fine-grained token（含 Contents/Administration 写权限）。Token 只存在本机，不写进任何仓库。',
      roots: '额外扫描目录（可选）',
      rootsPlaceholder: 'F:/AI',
      rootsHint: '插件源码没装进当前 profile 时，把它的目录或上级目录填在这里（换行/逗号分隔）；已安装的插件会自动出现。',
      refresh: '重新扫描',
      scanning: '扫描中…',
      plugins: '插件',
      ready: '已就绪',
      fixable: '可自动修',
      manual: '需手动',
      noPlugins: '没有发现本地插件目录。安装一个 bundle（link 或 file 安装）后再扫描。',
      previewPrepare: '预览准备',
      prepare: '准备',
      publish: '发布',
      publishConfirm: '确认发布到 GitHub？会在你的账号下创建公开仓库、提交并推送当前内容。',
      publishRelease: '同时打 tag 并建 Release',
      privacyAuto: '发布前自动脱敏',
      privacyRemaining: '还有 {n} 处敏感信息无法自动处理，发布会阻止推送',
      'check:secrets': '敏感信息',
      'check:privacy-history': '历史提交敏感信息',
      working: '处理中…',
      details: '检查项',
      changes: '改动',
      steps: '发布步骤',
      repoUrl: '仓库地址',
      dryRun: '预览（不写文件）',
      lastRun: '上次发布',
      none: '无',
      noChanges: '无需改动',
      failed: '失败',
      done: '完成',
      scanFailed: '扫描失败',
      saveFailed: '保存失败',
      gitState: 'Git',
      notRepo: '还不是仓库',
      installHint: '发布前建议先在 DSH 里把插件跑通一遍。',
      'check:license-field': 'package.json 协议字段',
      'check:license-file': 'LICENSE 全文',
      'check:manifest-files': 'files 覆盖运行时文件',
      'check:manifest-exports': 'exports 入口',
      'check:repo-links': 'repository / homepage / bugs',
      'check:gitignore': '.gitignore',
      'check:readme': 'README',
      'check:readme-badge': 'README 徽章',
      'check:readme-license': 'README 协议段',
      'check:changelog': 'CHANGELOG',
      'check:locale-meta': 'locale 标题/描述',
      'check:icon': '图标',
      'check:secrets': '敏感信息扫描',
      'check:git-repo': 'git 仓库',
      'check:git-clean': '工作区干净',
      'check:git-remote': 'origin 远程',
      'check:git-pushed': '已推送',
      'step:prepare': '准备文件',
      'step:git': 'git 初始化',
      'step:commit': '提交改动',
      'step:identity': '确认 GitHub 账号',
      'step:repo': '创建仓库',
      'step:remote': '设置 origin',
      'step:push': '推送',
      'step:tag': '打 tag',
      'step:release': 'Release',
    };

    const EN = {
      nav: 'Open source',
      title: 'Publish a plugin as a GitHub repository',
      desc: 'Scan the plugins installed on this machine, fix the release essentials (LICENSE, README badge, .gitignore), then commit, create the repository, push and release in one run.',
      githubUser: 'GitHub user',
      githubUserHint: 'Used for the repository URLs; a token, when present, decides the owner.',
      save: 'Save',
      saved: 'Saved',
      token: 'GitHub token (optional)',
      tokenPlaceholder: 'ghp_… (write-only, empty clears)',
      tokenMissing: 'Not set: local prepare and commit only, repository creation stays manual',
      tokenEnv: 'Read from the GITHUB_TOKEN environment variable',
      tokenFile: 'Saved on this machine ($DSH_HOME/plugin-publisher/token)',
      tokenHint: 'Classic token with repo scope, or a fine-grained token with Contents/Administration write. Stored locally, never written into a repository.',
      roots: 'Extra scan roots (optional)',
      rootsPlaceholder: 'F:/AI',
      rootsHint: 'When a plugin source is not installed into this profile, list its directory (or a container of plugins) here, newline or comma separated. Installed plugins appear automatically.',
      refresh: 'Rescan',
      scanning: 'Scanning…',
      plugins: 'plugins',
      ready: 'Ready',
      fixable: 'fixable',
      manual: 'manual',
      noPlugins: 'No local plugin directories found. Install a bundle (link or file install) and rescan.',
      previewPrepare: 'Preview fix-ups',
      prepare: 'Prepare',
      publish: 'Publish',
      publishConfirm: 'Publish to GitHub? This creates a public repository in your account and pushes the current content.',
      publishRelease: 'Also tag and create a Release',
      privacyAuto: 'Redact secrets before publishing',
      privacyRemaining: '{n} sensitive finding(s) cannot be redacted automatically; publishing will be blocked',
      'check:secrets': 'sensitive data',
      'check:privacy-history': 'sensitive data in history',
      working: 'Working…',
      details: 'Checks',
      changes: 'Changes',
      steps: 'Steps',
      repoUrl: 'Repository',
      dryRun: 'Preview (no files written)',
      lastRun: 'Last publish',
      none: 'none',
      noChanges: 'Nothing to change',
      failed: 'Failed',
      done: 'Done',
      scanFailed: 'Scan failed',
      saveFailed: 'Save failed',
      gitState: 'Git',
      notRepo: 'not a repository yet',
      installHint: 'Run the plugin in DSH once before publishing.',
      'check:license-field': 'package.json license',
      'check:license-file': 'full LICENSE text',
      'check:manifest-files': 'files covers runtime files',
      'check:manifest-exports': 'exports entries',
      'check:repo-links': 'repository / homepage / bugs',
      'check:gitignore': '.gitignore',
      'check:readme': 'README',
      'check:readme-badge': 'README badge',
      'check:readme-license': 'README license section',
      'check:changelog': 'CHANGELOG',
      'check:locale-meta': 'locale title/description',
      'check:icon': 'icon',
      'check:secrets': 'secret scan',
      'check:git-repo': 'git repository',
      'check:git-clean': 'clean working tree',
      'check:git-remote': 'origin remote',
      'check:git-pushed': 'pushed',
      'step:prepare': 'Prepare files',
      'step:git': 'git init',
      'step:commit': 'Commit',
      'step:identity': 'Resolve GitHub account',
      'step:repo': 'Create repository',
      'step:remote': 'Set origin',
      'step:push': 'Push',
      'step:tag': 'Tag',
      'step:release': 'Release',
    };

    // ── Floating plugin board ────────────────────────────────────────────────
    const BOARD_ZH = {
      'board.title': '插件开源看板',
      'board.subtitle': '哪些已开源、哪些还在做，一览；点开任意插件看详情。',
      'board.tabMine': '我的插件',
      'board.tabAll': '全部插件',
      'board.refresh': '刷新',
      'board.refreshing': '刷新中…',
      'board.close': '关闭',
      'board.settings': '打开发布页',
      'board.search': '搜索插件…',
      'board.emptyMine': '还没有本地插件源码。',
      'board.emptyAll': '没有可显示的插件。',
      'board.summaryOpen': '已开源',
      'board.summaryWip': '开发中',
      'board.summaryNone': '未开源',
      'board.detail': '详情',
      'board.back': '返回列表',
      'board.repo': '仓库',
      'board.copyPath': '复制目录',
      'board.copied': '已复制',
      'board.readme': 'README',
      'board.readmeEmpty': '没有 README。',
      'board.builtins': '显示 DSH 内置插件',
      'board.onlyMine': '开源发布仅支持自制的本地插件',
      'board.checking': '正在检查 GitHub 仓库…',
      'board.loading': '加载中…',
      'board.error': '加载失败：{message}',
      'board.version': '版本',
      'board.dir': '目录',
      'board.source': '来源',
      'board.spec': '安装方式',
      'board.license': '许可证',
      'board.repository': '仓库',
      'board.remote': 'git 远程',
      'board.branch': '分支',
      'board.ahead': '未推送提交',
      'board.dirty': '工作区',
      'board.dirtyYes': '有未提交改动',
      'board.dirtyNo': '干净',
      'board.phase': '运行状态',
      'board.entries': 'Loader 条目',
      'board.readiness': '发布就绪度',
      'board.checks': '发布检查',
      'board.release': '最新 Release',
      'board.releaseNone': '无',
      'board.pushedAt': '最近推送',
      'board.stars': 'Star',
      'board.mine': '自制',
      'board.third': '第三方',
      'board.editable': '可发布',
      'board.readonly': '只读查看',
      'board.installed': '已安装',
      'board.notInstalled': '未安装',
      'board.builtin': '官方内建',
      'board.groupMine': '本地插件（可发布）',
      'board.groupOther': '其他已安装插件（只读）',
      'board.groupBuiltin': 'DSH 内置插件',
      'board.private': '私有仓库',
      'board.missing': '仓库不存在（未推送）',
      'board.unknown': '状态未知',
      'board.checkingStatus': '检查中…',
      'board.noRemote': '未关联远程仓库',
      'board.lastRun': '上次发布',
      'board.publish': '发布',
      'board.publishTitle': '发布 / 更新插件',
      'board.publishOnlyMine': '开源发布只对自制的本地插件开放；第三方插件仅可查看。',
      'board.githubUser': 'GitHub 用户',
      'board.token': 'Token',
      'board.tokenSet': '已配置',
      'board.tokenNone': '未配置',
      'board.tokenHint': '无 Token 时只能本地准备并提交，建仓库需在 GitHub 网页手动完成；在「设置 → 插件 → 开源发布」里可配置。',
      'board.repoPlaceholder': '仓库名（默认用包名）',
      'board.releaseToggle': '同时打 tag / Release',
      'board.sanitize': '发布前自动脱敏',
      'board.previewPrepare': '预览准备',
      'board.prepare': '准备文件',
      'board.publishButton': '发布到 GitHub',
      'board.publishHint': '发布前会跑隐私闸门与就绪检查；失败步骤会显示原始报错，不会强行推送。',
      'board.working': '处理中…',
      'board.none': '无',
      'status.synced': '已开源',
      'status.ahead': '有未发布更新',
      'status.dirty': '有未提交改动',
      'status.none': '未开源',
      'status.missing': '仓库不存在',
      'status.private': '私有仓库',
      'status.checking': '检查中…',
      'status.unknown': '状态未知',
      'phase.active': '运行中',
      'phase.disabled': '已禁用',
      'phase.failed': '失败',
      'phase.pending': '等待中',
      'phase.loading': '加载中',
      'phase.unloading': '卸载中',
      'phase.none': '未加载',
      'source.local': '本地源码',
      'source.npm': 'npm',
      'source.github': 'github',
      'source.builtin': '内建',
      'source.entry': 'Loader 条目',
      'source.notInstalled': '未安装',
      'check.ok': '通过',
      'check.fix': '可自动修',
      'check.manual': '需手动',
    };

    const BOARD_EN = {
      'board.title': 'Plugin open-source board',
      'board.subtitle': 'Which plugins are open-sourced, which are still in progress — click any plugin for details.',
      'board.tabMine': 'My plugins',
      'board.tabAll': 'All plugins',
      'board.refresh': 'Refresh',
      'board.refreshing': 'Refreshing…',
      'board.close': 'Close',
      'board.settings': 'Open publish page',
      'board.search': 'Search plugins…',
      'board.emptyMine': 'No local plugin sources yet.',
      'board.emptyAll': 'Nothing to show.',
      'board.summaryOpen': 'Open sourced',
      'board.summaryWip': 'In progress',
      'board.summaryNone': 'Not open sourced',
      'board.detail': 'Details',
      'board.back': 'Back',
      'board.repo': 'Repository',
      'board.copyPath': 'Copy folder',
      'board.copied': 'Copied',
      'board.readme': 'README',
      'board.readmeEmpty': 'No README.',
      'board.builtins': 'Show DSH built-in plugins',
      'board.onlyMine': 'Publishing is supported for self-made local plugins only',
      'board.checking': 'Checking GitHub repositories…',
      'board.loading': 'Loading…',
      'board.error': 'Load failed: {message}',
      'board.version': 'Version',
      'board.dir': 'Folder',
      'board.source': 'Source',
      'board.spec': 'Install spec',
      'board.license': 'License',
      'board.repository': 'Repository',
      'board.remote': 'git remote',
      'board.branch': 'Branch',
      'board.ahead': 'Unpushed commits',
      'board.dirty': 'Working tree',
      'board.dirtyYes': 'Uncommitted changes',
      'board.dirtyNo': 'Clean',
      'board.phase': 'State',
      'board.entries': 'Loader entries',
      'board.readiness': 'Publish readiness',
      'board.checks': 'Publish checks',
      'board.release': 'Latest release',
      'board.releaseNone': 'none',
      'board.pushedAt': 'Last push',
      'board.stars': 'Stars',
      'board.mine': 'Self-made',
      'board.third': 'Third-party',
      'board.editable': 'Publishable',
      'board.readonly': 'Read-only',
      'board.installed': 'Installed',
      'board.notInstalled': 'Not installed',
      'board.builtin': 'Built-in',
      'board.groupMine': 'Local plugins (publishable)',
      'board.groupOther': 'Other installed plugins (read-only)',
      'board.groupBuiltin': 'DSH built-in plugins',
      'board.private': 'Private repository',
      'board.missing': 'Repository missing (not pushed)',
      'board.unknown': 'Unknown',
      'board.checkingStatus': 'Checking…',
      'board.noRemote': 'No remote repository',
      'board.lastRun': 'Last publish',
      'board.publish': 'Publish',
      'board.publishTitle': 'Publish / update plugin',
      'board.publishOnlyMine': 'Publishing is available for self-made local plugins only; third-party plugins are read-only here.',
      'board.githubUser': 'GitHub user',
      'board.token': 'Token',
      'board.tokenSet': 'configured',
      'board.tokenNone': 'not configured',
      'board.tokenHint': 'Without a token the plugin prepares and commits locally only; create the repository manually on GitHub. Configure it in Settings → Plugins → Open source.',
      'board.repoPlaceholder': 'Repository name (defaults to package name)',
      'board.releaseToggle': 'Also tag and create a Release',
      'board.sanitize': 'Redact secrets before publishing',
      'board.previewPrepare': 'Preview fix-ups',
      'board.prepare': 'Prepare files',
      'board.publishButton': 'Publish to GitHub',
      'board.publishHint': 'A privacy gate and readiness checks run first; a failed step shows the raw error and never force-pushes.',
      'board.working': 'Working…',
      'board.none': 'none',
      'status.synced': 'Open sourced',
      'status.ahead': 'Unpublished changes',
      'status.dirty': 'Uncommitted changes',
      'status.none': 'Not open sourced',
      'status.missing': 'Repository missing',
      'status.private': 'Private repository',
      'status.checking': 'Checking…',
      'status.unknown': 'Unknown',
      'phase.active': 'Running',
      'phase.disabled': 'Disabled',
      'phase.failed': 'Failed',
      'phase.pending': 'Pending',
      'phase.loading': 'Loading',
      'phase.unloading': 'Unloading',
      'phase.none': 'Not loaded',
      'source.local': 'Local source',
      'source.npm': 'npm',
      'source.github': 'github',
      'source.builtin': 'Built-in',
      'source.entry': 'Loader entry',
      'source.notInstalled': 'Not installed',
      'board.installedSpec': 'installed locally',
      'check.ok': 'ok',
      'check.fix': 'fixable',
      'check.manual': 'manual',
    };

    const BOARD_CSS = `
      .dsh-ppb-launcher { position: fixed; right: 22px; bottom: 96px; z-index: 60; width: 46px; height: 46px; border-radius: 50%; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); display: flex; align-items: center; justify-content: center; cursor: pointer; box-shadow: 0 6px 22px rgba(0,0,0,.18); }
      .dsh-ppb-launcher:hover { background: var(--dsw-alias-bg-layer-2); }
      .dsh-ppb-launcherBadge { position: absolute; top: -4px; right: -4px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: var(--dsw-alias-brand-primary); color: #fff; font-size: 10px; line-height: 18px; text-align: center; }
      .dsh-ppb-panel { position: fixed; right: 22px; bottom: 152px; z-index: 61; width: min(760px, calc(100vw - 44px)); height: min(580px, calc(100vh - 200px)); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); box-shadow: 0 18px 48px rgba(0,0,0,.28); font-size: 13px; }
      .dsh-ppb-head { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .dsh-ppb-title { margin: 0; font-size: 14px; font-weight: 600; }
      .dsh-ppb-sub { font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .dsh-ppb-spacer { flex: 1; }
      .dsh-ppb-x { border: none; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 18px; line-height: 1; padding: 4px 6px; border-radius: 6px; }
      .dsh-ppb-x:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .dsh-ppb-summary { display: flex; align-items: center; gap: 8px; padding: 8px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); flex-wrap: wrap; }
      .dsh-ppb-count { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); }
      .dsh-ppb-countOk { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
      .dsh-ppb-countWarn { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
      .dsh-ppb-countErr { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .dsh-ppb-toolbar { display: flex; align-items: center; gap: 8px; padding: 8px 14px; }
      .dsh-ppb-tab { border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font: inherit; font-size: 12px; padding: 4px 10px; border-radius: 8px; }
      .dsh-ppb-tabActive { border-color: var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
      .dsh-ppb-search { flex: 1; min-width: 100px; font: inherit; font-size: 12px; padding: 5px 9px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
      .dsh-ppb-btn { font: inherit; font-size: 11px; padding: 4px 10px; border-radius: 7px; border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-primary); cursor: pointer; white-space: nowrap; }
      .dsh-ppb-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
      .dsh-ppb-btn:disabled { opacity: .45; cursor: default; }
      .dsh-ppb-btnPrimary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: #fff; }
      .dsh-ppb-body { flex: 1; overflow: auto; padding: 6px 14px 14px; }
      .dsh-ppb-group { margin: 10px 0 4px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); text-transform: uppercase; letter-spacing: .04em; }
      .dsh-ppb-row { display: flex; gap: 10px; align-items: flex-start; padding: 9px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; margin-bottom: 8px; background: var(--dsw-alias-bg-base); cursor: pointer; }
      .dsh-ppb-row:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
      .dsh-ppb-rowMain { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .dsh-ppb-rowTitle { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 13px; font-weight: 600; }
      .dsh-ppb-ver { font-size: 10px; font-weight: 400; color: var(--dsw-alias-label-secondary); }
      .dsh-ppb-desc { font-size: 11px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dsh-ppb-dir { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dsh-ppb-tag { font-size: 10px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-weight: 400; }
      .dsh-ppb-ok { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
      .dsh-ppb-warn { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
      .dsh-ppb-err { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .dsh-ppb-muted { color: var(--dsw-alias-label-secondary); }
      .dsh-ppb-rowActions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
      .dsh-ppb-kv { display: grid; grid-template-columns: 120px 1fr; gap: 4px 10px; font-size: 12px; margin: 8px 0; }
      .dsh-ppb-k { color: var(--dsw-alias-label-secondary); }
      .dsh-ppb-v { color: var(--dsw-alias-label-primary); word-break: break-all; }
      .dsh-ppb-actions { display: flex; gap: 8px; flex-wrap: wrap; margin: 10px 0; }
      .dsh-ppb-checks { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 3px 12px; font-size: 11px; margin: 6px 0; }
      .dsh-ppb-check { display: flex; gap: 6px; align-items: baseline; }
      .dsh-ppb-readme { max-height: 260px; overflow: auto; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; margin: 8px 0; }
      .dsh-ppb-hint { font-size: 11px; color: var(--dsw-alias-label-secondary); padding: 6px 14px 12px; }
      .dsh-ppb-errText { color: var(--dsw-alias-state-error-primary); font-size: 11px; padding: 4px 0; }
      @media (max-width: 640px) {
        .dsh-ppb-panel { right: 10px; bottom: 90px; width: calc(100vw - 20px); height: calc(100vh - 130px); }
        .dsh-ppb-launcher { right: 14px; bottom: 80px; }
      }
    `;

    /** Normalize a Windows/posix path for comparisons. */
    function normPath(value) {
      return typeof value === 'string' ? value.replace(/\\/g, '/').toLowerCase() : '';
    }

    /** GitHub `owner/name` from a remote URL or repository field. */
    function boardSlugOf(input) {
      const text = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : '');
      const match = /github\.com[:/]+([^/]+)\/([^/.#]+)/i.exec(text);
      return match === null ? null : `${match[1]}/${match[2]}`;
    }

    /** Status of one local plugin: open source state + repository slug. */
    function boardStatus(plugin, inventoryItem, github) {
      const remote = plugin.git && plugin.git.repo === true && typeof plugin.git.remote === 'string' && plugin.git.remote !== ''
        ? plugin.git.remote
        : null;
      const declared = inventoryItem && typeof inventoryItem.repository === 'string' ? inventoryItem.repository : null;
      const slug = remote === null ? declared : boardSlugOf(remote) ?? declared;
      if (slug === null) return { key: 'none', slug: null, remote };
      if (github === undefined) return { key: 'checking', slug, remote };
      if (github === null) return { key: 'unknown', slug, remote };
      if (github.exists === false) return { key: 'missing', slug, remote };
      if (github.exists !== true) return { key: 'unknown', slug, remote };
      if (github.private === true) return { key: 'private', slug, remote };
      if (remote === null) return { key: 'synced', slug, remote };
      if (typeof plugin.git.ahead === 'number' && plugin.git.ahead > 0) return { key: 'ahead', slug, remote };
      if (plugin.git.dirty === true) return { key: 'dirty', slug, remote };
      return { key: 'synced', slug, remote };
    }

    function boardOwnerOf(plugin, inventoryItem) {
      const remote = plugin && plugin.git && typeof plugin.git.remote === 'string' ? plugin.git.remote : null;
      const slug = boardSlugOf(remote)
        ?? (inventoryItem && typeof inventoryItem.repository === 'string' ? inventoryItem.repository : null);
      return slug === null ? null : slug.split('/')[0].toLowerCase();
    }

    function boardIsMine(plugin, inventoryItem, githubUser) {
      const user = typeof githubUser === 'string' ? githubUser.toLowerCase() : '';
      const owner = boardOwnerOf(plugin, inventoryItem);
      if (owner !== null) return user !== '' && owner === user;
      const author = inventoryItem && typeof inventoryItem.author === 'string' ? inventoryItem.author.toLowerCase() : '';
      if (author !== '' && user !== '') return author.includes(user);
      return true;
    }

    function boardItemIsMine(item, githubUser) {
      const user = typeof githubUser === 'string' ? githubUser.toLowerCase() : '';
      const owner = typeof item.repository === 'string' && item.repository.includes('/')
        ? item.repository.split('/')[0].toLowerCase()
        : null;
      if (owner !== null) return user !== '' && owner === user;
      const author = typeof item.author === 'string' ? item.author.toLowerCase() : '';
      if (author !== '' && user !== '') return author.includes(user);
      return true;
    }

    function boardFormatDate(value) {
      if (typeof value !== 'string' || value === '') return '';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
    }

    function boardCounts(rows) {
      const counts = { synced: 0, wip: 0, none: 0 };
      for (const row of rows) {
        const key = row.status.key;
        if (key === 'synced') counts.synced += 1;
        else if (key === 'ahead' || key === 'dirty') counts.wip += 1;
        else if (key === 'none' || key === 'missing' || key === 'private') counts.none += 1;
      }
      return counts;
    }

    /** Launcher + floating dashboard over the whole page. */
    function PluginBoard(props) {
      const tr = props.t;
      const [open, setOpen] = useState(false);
      const [tab, setTab] = useState('mine');
      const [query, setQuery] = useState('');
      const [scan, setScan] = useState(null);
      const [inventoryData, setInventoryData] = useState(null);
      const [github, setGithub] = useState({});
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [selected, setSelected] = useState(null);
      const [readme, setReadme] = useState(null);
      const [copied, setCopied] = useState('');
      const [showBuiltins, setShowBuiltins] = useState(false);
      const [publishForm, setPublishForm] = useState(null);

      const refresh = useCallback(async (withBuiltins = false) => {
        setBusy(true);
        setError('');
        try {
          const [scanData, inventoryResult] = await Promise.all([
            api('/scan'),
            api(`/inventory${withBuiltins ? '?builtins=1' : ''}`),
          ]);
          if (scanData && scanData.error) setError(scanData.error);
          if (inventoryResult && inventoryResult.error) setError(inventoryResult.error);
          const plugins = scanData && Array.isArray(scanData.plugins) ? scanData.plugins : [];
          const items = inventoryResult && Array.isArray(inventoryResult.items) ? inventoryResult.items : [];
          setScan({ ...(scanData || {}), plugins });
          setInventoryData({ ...(inventoryResult || {}), items });
          setBusy(false);
          // GitHub lookups stream in afterwards, so the list is usable immediately.
          const repos = new Set();
          for (const plugin of plugins) {
            const item = items.find((entry) => normPath(entry.dir) === normPath(plugin.dir));
            const remote = plugin.git && typeof plugin.git.remote === 'string' ? plugin.git.remote : null;
            const slug = boardSlugOf(remote) ?? (item && item.repository) ?? null;
            if (slug !== null) repos.add(slug);
          }
          for (const item of items) {
            if (item.editable && item.repository) repos.add(item.repository);
          }
          const list = [...repos].slice(0, 25);
          for (let index = 0; index < list.length; index += 3) {
            const batch = list.slice(index, index + 3);
            const results = await Promise.all(batch.map(async (repo) => {
              const info = await api(`/github?repo=${encodeURIComponent(repo)}`);
              return [repo.toLowerCase(), info && !info.error ? info : null];
            }));
            const updates = {};
            for (const [repo, info] of results) updates[repo] = info;
            setGithub((previous) => ({ ...previous, ...updates }));
          }
        } catch (cause) {
          setError(String((cause && cause.message) || cause));
          setBusy(false);
        }
      }, []);

      useEffect(() => {
        if (open && scan === null && !busy) void refresh(showBuiltins);
      }, [open, scan, busy, refresh, showBuiltins]);

      useEffect(() => {
        if (!open) return undefined;
        const onKey = (event) => {
          if (event.key !== 'Escape') return;
          if (selected !== null) setSelected(null);
          else setOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [open, selected]);

      const copy = (value) => {
        const done = () => {
          setCopied(value);
          window.setTimeout(() => setCopied(''), 1500);
        };
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(value).then(done).catch(() => {});
            return;
          }
        } catch { /* fall through */ }
      };

      const openUrl = (url) => {
        try { window.open(url, '_blank', 'noopener,noreferrer'); } catch { /* ignore */ }
      };

      const close = () => { setOpen(false); setSelected(null); };

      const plugins = scan !== null && Array.isArray(scan.plugins) ? scan.plugins : [];
      const items = inventoryData !== null && Array.isArray(inventoryData.items) ? inventoryData.items : [];
      const inventoryByDir = new Map();
      for (const item of items) {
        if (item.dir) inventoryByDir.set(normPath(item.dir), item);
      }
      const githubUser = (inventoryData && inventoryData.githubUser) || (scan && scan.githubUser) || '';
      const rows = plugins.map((plugin) => {
        const item = inventoryByDir.get(normPath(plugin.dir)) || null;
        const remote = plugin.git && plugin.git.repo === true && typeof plugin.git.remote === 'string' && plugin.git.remote !== ''
          ? plugin.git.remote
          : null;
        const slug = boardSlugOf(remote) ?? (item && typeof item.repository === 'string' ? item.repository : null);
        const githubInfo = slug !== null ? github[slug.toLowerCase()] : undefined;
        const status = boardStatus(plugin, item, githubInfo);
        const mine = boardIsMine(plugin, item, githubUser);
        return { plugin, item, status, mine, githubInfo };
      });
      const mineRows = rows.filter((row) => row.mine);
      const counts = boardCounts(mineRows);
      const pending = counts.wip + counts.none;
      const needle = query.trim().toLowerCase();
      const matches = (text) => needle === '' || text.toLowerCase().includes(needle);

      const visibleLocal = rows.filter((row) => {
        const info = row.plugin;
        return matches(`${info.name} ${info.description ?? ''} ${info.dir}`) || matches(String(row.item && row.item.title ? row.item.title : ''));
      });

      const installedItems = items.filter((item) => {
        if (item.builtin && !showBuiltins) return false;
        return matches(`${item.name} ${item.title ?? ''} ${item.description ?? ''}`);
      });
      const localOnly = installedItems.filter((item) => item.editable);
      const otherItems = installedItems.filter((item) => !item.editable && !item.builtin);
      const builtinItems = installedItems.filter((item) => item.builtin);

      const selectPlugin = (row) => {
        setSelected({ kind: 'local', row });
        setReadme(null);
      };
      const selectItem = (item) => {
        setSelected({ kind: 'installed', item });
        setReadme(null);
        if (item.dir) {
          void api(`/readme?dir=${encodeURIComponent(item.dir)}`).then((result) => {
            setReadme(result && !result.error ? result.text : '');
          });
        } else {
          setReadme('');
        }
      };

      const openPublish = (row) => {
        setSelected({ kind: 'publish', row });
        setPublishForm({ repo: '', release: false, sanitize: true, busy: false, run: null, error: '', settings: null });
        void api('/state').then((state) => {
          if (state && !state.error) setPublishForm((previous) => (previous === null ? previous : { ...previous, settings: state }));
        });
      };

      const runPublishAction = async (kind) => {
        if (publishForm === null || publishForm.busy) return;
        const row = selected && selected.kind === 'publish' ? selected.row : null;
        if (row === null) return;
        const dir = row.plugin.dir;
        const isPrepare = kind === 'prepare' || kind === 'preparePreview';
        const body = isPrepare
          ? { dir, dryRun: kind === 'preparePreview', repo: publishForm.repo || undefined, sanitize: publishForm.sanitize }
          : { dir, dryRun: kind === 'publishPreview', repo: publishForm.repo || undefined, release: publishForm.release, sanitize: publishForm.sanitize, prepare: true };
        setPublishForm({ ...publishForm, busy: true, error: '', run: null });
        const result = await api(isPrepare ? '/prepare' : '/publish', { method: 'POST', body: JSON.stringify(body) });
        if (result === null || result.error) {
          setPublishForm((previous) => (previous === null ? previous : { ...previous, busy: false, error: (result && result.error) || 'request failed' }));
          return;
        }
        setPublishForm((previous) => (previous === null ? previous : {
          ...previous,
          busy: false,
          run: { ...result, kind: isPrepare ? 'prepare' : 'publish', dir },
        }));
        if (kind === 'prepare' || kind === 'publish') void refresh();
      };

      const statusChip = (key) => h('span', {
        className: `dsh-ppb-tag ${key === 'synced' ? 'dsh-ppb-ok' : (key === 'ahead' || key === 'dirty' || key === 'private') ? 'dsh-ppb-warn' : (key === 'missing' ? 'dsh-ppb-err' : 'dsh-ppb-muted')}`,
      }, tr(`status.${key}`));

      const rowActions = (row) => [
        h('button', { key: 'detail', className: 'dsh-ppb-btn', onClick: (event) => { event.stopPropagation(); selectPlugin(row); } }, tr('board.detail')),
        row.status.slug !== null
          ? h('button', {
            key: 'repo',
            className: 'dsh-ppb-btn',
            onClick: (event) => {
              event.stopPropagation();
              const info = row.githubInfo;
              openUrl(info && info.htmlUrl ? info.htmlUrl : `https://github.com/${row.status.slug}`);
            },
          }, tr('board.repo'))
          : null,
        row.mine
          ? h('button', {
            key: 'publish',
            className: 'dsh-ppb-btn',
            onClick: (event) => { event.stopPropagation(); openPublish(row); },
          }, tr('board.publish'))
          : null,
      ];

      const renderLocalRow = (row) => {
        const info = row.plugin;
        const title = (row.item && row.item.title) || info.name;
        return h('div', {
          key: info.dir,
          className: 'dsh-ppb-row',
          role: 'button',
          tabIndex: 0,
          onClick: () => selectPlugin(row),
          onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectPlugin(row); } },
        }, [
          h('div', { key: 'main', className: 'dsh-ppb-rowMain' }, [
            h('div', { key: 'title', className: 'dsh-ppb-rowTitle' }, [
              title,
              h('span', { key: 'v', className: 'dsh-ppb-ver' }, `v${info.version}`),
              statusChip(row.status.key),
              h('span', { key: 'own', className: 'dsh-ppb-tag' }, row.mine ? tr('board.mine') : tr('board.third')),
              info.ready === true ? h('span', { key: 'ready', className: 'dsh-ppb-tag dsh-ppb-ok' }, tr('check.ok')) : null,
            ]),
            h('div', { key: 'desc', className: 'dsh-ppb-desc' }, info.description || info.dir),
            h('div', { key: 'dir', className: 'dsh-ppb-dir' }, info.dir),
          ]),
          h('div', { key: 'actions', className: 'dsh-ppb-rowActions' }, rowActions(row)),
        ]);
      };

      const renderItem = (item) => {
        const phaseClass = item.phase === 'active' ? 'dsh-ppb-ok' : item.phase === 'failed' ? 'dsh-ppb-err' : 'dsh-ppb-muted';
        const mine = item.source === 'local' && boardItemIsMine(item, githubUser);
        return h('div', {
          key: `${item.name}:${item.dir ?? ''}`,
          className: 'dsh-ppb-row',
          role: 'button',
          tabIndex: 0,
          onClick: () => selectItem(item),
          onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectItem(item); } },
        }, [
          h('div', { key: 'main', className: 'dsh-ppb-rowMain' }, [
            h('div', { key: 'title', className: 'dsh-ppb-rowTitle' }, [
              item.title || item.name,
              h('span', { key: 'v', className: 'dsh-ppb-ver' }, item.version ? `v${item.version}` : item.name),
              h('span', { key: 'src', className: 'dsh-ppb-tag' }, tr(`source.${item.source === 'local' ? 'local' : item.source === 'builtin' ? 'builtin' : item.source === 'github' ? 'github' : item.source === 'entry' ? 'entry' : 'npm'}`)),
              h('span', { key: 'phase', className: `dsh-ppb-tag ${phaseClass}` }, tr(`phase.${item.phase ?? 'none'}`)),
              mine ? h('span', { key: 'mine', className: 'dsh-ppb-tag' }, tr('board.mine')) : null,
            ]),
            h('div', { key: 'desc', className: 'dsh-ppb-desc' }, item.description || item.dir || item.spec || ''),
            item.dir ? h('div', { key: 'dir', className: 'dsh-ppb-dir' }, item.dir) : null,
          ]),
          h('div', { key: 'actions', className: 'dsh-ppb-rowActions' }, [
            h('button', { key: 'detail', className: 'dsh-ppb-btn', onClick: (event) => { event.stopPropagation(); selectItem(item); } }, tr('board.detail')),
            item.repository
              ? h('button', { key: 'repo', className: 'dsh-ppb-btn', onClick: (event) => { event.stopPropagation(); openUrl(`https://github.com/${item.repository}`); } }, tr('board.repo'))
              : null,
          ]),
        ]);
      };

      const detail = () => {
        if (selected === null) return null;
        if (selected.kind === 'local') {
          const row = selected.row;
          const info = row.plugin;
          const infoGh = row.githubInfo;
          const checks = Array.isArray(info.checks) ? info.checks : [];
          return h('div', null, [
            h('button', { key: 'back', className: 'dsh-ppb-btn', onClick: () => setSelected(null) }, `← ${tr('board.back')}`),
            h('h3', { key: 'h', style: { margin: '10px 0 2px', fontSize: '14px' } }, [
              (row.item && row.item.title) || info.name,
              h('span', { key: 'v', className: 'dsh-ppb-ver', style: { marginLeft: '8px' } }, `v${info.version}`),
              h('span', { key: 'st', style: { marginLeft: '8px' } }, statusChip(row.status.key)),
            ]),
            h('div', { key: 'desc', className: 'dsh-ppb-muted', style: { fontSize: '12px' } }, info.description || ''),
            h('div', { key: 'kv', className: 'dsh-ppb-kv' }, [
              h('span', { key: 'k1', className: 'dsh-ppb-k' }, tr('board.dir')),
              h('span', { key: 'v1', className: 'dsh-ppb-v dsh-ppb-dir' }, info.dir),
              h('span', { key: 'k2', className: 'dsh-ppb-k' }, tr('board.remote')),
              h('span', { key: 'v2', className: 'dsh-ppb-v' }, row.status.remote || tr('board.noRemote')),
              h('span', { key: 'k3', className: 'dsh-ppb-k' }, tr('board.branch')),
              h('span', { key: 'v3', className: 'dsh-ppb-v' }, info.git && info.git.branch ? info.git.branch : '—'),
              h('span', { key: 'k4', className: 'dsh-ppb-k' }, tr('board.ahead')),
              h('span', { key: 'v4', className: 'dsh-ppb-v' }, info.git && typeof info.git.ahead === 'number' ? String(info.git.ahead) : '—'),
              h('span', { key: 'k5', className: 'dsh-ppb-k' }, tr('board.dirty')),
              h('span', { key: 'v5', className: 'dsh-ppb-v' }, info.git && info.git.dirty ? tr('board.dirtyYes') : tr('board.dirtyNo')),
              h('span', { key: 'k6', className: 'dsh-ppb-k' }, tr('board.readiness')),
              h('span', { key: 'v6', className: 'dsh-ppb-v' }, `${info.summary.ok}/${info.summary.total} · ${info.summary.fix} ${tr('check.fix')} · ${info.summary.manual} ${tr('check.manual')}`),
              h('span', { key: 'k7', className: 'dsh-ppb-k' }, tr('board.repository')),
              h('span', { key: 'v7', className: 'dsh-ppb-v' }, row.status.slug || tr('board.none')),
            ]),
            h('div', { key: 'actions', className: 'dsh-ppb-actions' }, [
              row.status.slug !== null
                ? h('button', { key: 'repo', className: 'dsh-ppb-btn', onClick: () => openUrl((infoGh && infoGh.htmlUrl) || `https://github.com/${row.status.slug}`) }, tr('board.repo'))
                : null,
              h('button', { key: 'copy', className: 'dsh-ppb-btn', onClick: () => copy(info.dir) }, copied === info.dir ? tr('board.copied') : tr('board.copyPath')),
              row.mine
                ? h('button', { key: 'pub', className: 'dsh-ppb-btn dsh-ppb-btnPrimary', onClick: () => openPublish(row) }, tr('board.publish'))
                : null,
            ]),
            infoGh && infoGh.exists === true
              ? h('div', { key: 'gh', className: 'dsh-ppb-kv' }, [
                h('span', { key: 'k1', className: 'dsh-ppb-k' }, 'GitHub'),
                h('span', { key: 'v1', className: 'dsh-ppb-v' }, `${infoGh.private ? tr('board.private') : 'public'} · ${infoGh.license || '—'} · ★ ${infoGh.stars ?? '—'}`),
                h('span', { key: 'k2', className: 'dsh-ppb-k' }, tr('board.release')),
                h('span', { key: 'v2', className: 'dsh-ppb-v' }, infoGh.latestRelease ? `${infoGh.latestRelease.tag}${infoGh.latestRelease.prerelease ? ' (pre)' : ''}` : tr('board.releaseNone')),
                h('span', { key: 'k3', className: 'dsh-ppb-k' }, tr('board.pushedAt')),
                h('span', { key: 'v3', className: 'dsh-ppb-v' }, boardFormatDate(infoGh.pushedAt)),
              ])
              : null,
            h('div', { key: 'checksTitle', className: 'dsh-ppb-group' }, tr('board.checks')),
            h('div', { key: 'checks', className: 'dsh-ppb-checks' }, checks.map((check) => h('div', { key: check.id, className: 'dsh-ppb-check' }, [
              h('span', { key: 's', className: check.status === 'ok' ? 'dsh-ppb-ok' : check.status === 'fix' ? 'dsh-ppb-warn' : 'dsh-ppb-err' }, check.status === 'ok' ? '✓' : check.status === 'fix' ? '!' : '×'),
              h('span', { key: 'l' }, tr(`check:${check.id}`) !== `check:${check.id}` ? tr(`check:${check.id}`) : check.id),
              h('span', { key: 'd', className: 'dsh-ppb-muted' }, check.detail || ''),
            ]))),
          ]);
        }
        if (selected.kind === 'publish') {
          const row = selected.row;
          const info = row.plugin;
          const form = publishForm;
          const settings = form === null || form.settings === null ? null : form.settings;
          return h('div', null, [
            h('button', { key: 'back', className: 'dsh-ppb-btn', onClick: () => setSelected({ kind: 'local', row }) }, `← ${tr('board.back')}`),
            h('h3', { key: 'h', style: { margin: '10px 0 2px', fontSize: '14px' } }, `${tr('board.publishTitle')} · ${(row.item && row.item.title) || info.name}`),
            h('div', { key: 'desc', className: 'dsh-ppb-muted', style: { fontSize: '12px' } }, tr('board.publishOnlyMine')),
            settings !== null
              ? h('div', { key: 'acct', className: 'dsh-ppb-hint', style: { padding: '4px 0' } }, [
                `${tr('board.githubUser')}: ${settings.githubUser || '—'} · `,
                settings.tokenConfigured
                  ? `${tr('board.token')}: ${tr('board.tokenSet')} (${settings.tokenSource})`
                  : `${tr('board.token')}: ${tr('board.tokenNone')} — ${tr('board.tokenHint')}`,
              ])
              : null,
            h('div', { key: 'kv', className: 'dsh-ppb-kv' }, [
              h('span', { key: 'k1', className: 'dsh-ppb-k' }, tr('board.readiness')),
              h('span', { key: 'v1', className: 'dsh-ppb-v' }, `${info.summary.ok}/${info.summary.total} · ${info.summary.fix} ${tr('check.fix')} · ${info.summary.manual} ${tr('check.manual')}`),
              h('span', { key: 'k2', className: 'dsh-ppb-k' }, tr('board.dir')),
              h('span', { key: 'v2', className: 'dsh-ppb-v dsh-ppb-dir' }, info.dir),
            ]),
            h('div', { key: 'repoRow', className: 'dsh-ppb-actions' }, [
              h('input', {
                key: 'repo',
                className: 'dsh-ppb-search',
                style: { flex: '0 1 240px' },
                value: form === null ? '' : form.repo,
                placeholder: tr('board.repoPlaceholder'),
                onChange: (event) => setPublishForm((previous) => (previous === null ? previous : { ...previous, repo: event.target.value })),
              }),
              h('label', { key: 'release', className: 'dsh-ppb-tag', style: { cursor: 'pointer' } }, [
                h('input', {
                  key: 'c',
                  type: 'checkbox',
                  checked: form !== null && form.release,
                  onChange: (event) => setPublishForm((previous) => (previous === null ? previous : { ...previous, release: event.target.checked })),
                }),
                ` ${tr('board.releaseToggle')}`,
              ]),
              h('label', { key: 'sanitize', className: 'dsh-ppb-tag', style: { cursor: 'pointer' } }, [
                h('input', {
                  key: 'c',
                  type: 'checkbox',
                  checked: form === null || form.sanitize,
                  onChange: (event) => setPublishForm((previous) => (previous === null ? previous : { ...previous, sanitize: event.target.checked })),
                }),
                ` ${tr('board.sanitize')}`,
              ]),
            ]),
            h('div', { key: 'actions', className: 'dsh-ppb-actions' }, [
              h('button', { key: 'preview', className: 'dsh-ppb-btn', disabled: form === null || form.busy, onClick: () => { void runPublishAction('preparePreview'); } }, tr('board.previewPrepare')),
              h('button', { key: 'prepare', className: 'dsh-ppb-btn', disabled: form === null || form.busy, onClick: () => { void runPublishAction('prepare'); } }, tr('board.prepare')),
              h('button', { key: 'pub', className: 'dsh-ppb-btn dsh-ppb-btnPrimary', disabled: form === null || form.busy, onClick: () => { void runPublishAction('publish'); } }, form !== null && form.busy ? tr('board.working') : tr('board.publishButton')),
            ]),
            h('div', { key: 'hint', className: 'dsh-ppb-hint' }, tr('board.publishHint')),
            form !== null && form.error !== '' ? h('div', { key: 'err', className: 'dsh-ppb-errText' }, form.error) : null,
            form !== null && form.run !== null ? h('div', { key: 'run' }, h(RunPanel, { run: form.run, t: tr })) : null,
          ]);
        }
        const item = selected.item;
        return h('div', null, [
          h('button', { key: 'back', className: 'dsh-ppb-btn', onClick: () => setSelected(null) }, `← ${tr('board.back')}`),
          h('h3', { key: 'h', style: { margin: '10px 0 2px', fontSize: '14px' } }, [
            item.title || item.name,
            h('span', { key: 'v', className: 'dsh-ppb-ver', style: { marginLeft: '8px' } }, item.version ? `v${item.version}` : ''),
          ]),
          h('div', { key: 'desc', className: 'dsh-ppb-muted', style: { fontSize: '12px' } }, item.description || ''),
          h('div', { key: 'kv', className: 'dsh-ppb-kv' }, [
            h('span', { key: 'k1', className: 'dsh-ppb-k' }, tr('board.dir')),
            h('span', { key: 'v1', className: 'dsh-ppb-v dsh-ppb-dir' }, item.dir || '—'),
            h('span', { key: 'k2', className: 'dsh-ppb-k' }, tr('board.spec')),
            h('span', { key: 'v2', className: 'dsh-ppb-v' }, item.installed && (item.spec === 'not installed' || item.spec === undefined) ? tr('board.installedSpec') : (item.spec || '—')),
            h('span', { key: 'k3', className: 'dsh-ppb-k' }, tr('board.phase')),
            h('span', { key: 'v3', className: 'dsh-ppb-v' }, tr(`phase.${item.phase ?? 'none'}`)),
            h('span', { key: 'k4', className: 'dsh-ppb-k' }, tr('board.license')),
            h('span', { key: 'v4', className: 'dsh-ppb-v' }, item.license || '—'),
            h('span', { key: 'k5', className: 'dsh-ppb-k' }, tr('board.repository')),
            h('span', { key: 'v5', className: 'dsh-ppb-v' }, item.repository || '—'),
            h('span', { key: 'k6', className: 'dsh-ppb-k' }, tr('board.entries')),
            h('span', { key: 'v6', className: 'dsh-ppb-v' }, (item.entries || []).map((entry) => `${entry.entryId} (${entry.fiberPhase ?? '—'})`).join(' · ') || '—'),
          ]),
          h('div', { key: 'actions', className: 'dsh-ppb-actions' }, [
            item.repository
              ? h('button', { key: 'repo', className: 'dsh-ppb-btn', onClick: () => openUrl(`https://github.com/${item.repository}`) }, tr('board.repo'))
              : null,
            item.dir
              ? h('button', { key: 'copy', className: 'dsh-ppb-btn', onClick: () => copy(item.dir) }, copied === item.dir ? tr('board.copied') : tr('board.copyPath'))
              : null,
          ]),
          item.dir
            ? h('div', null, [
              h('div', { key: 't', className: 'dsh-ppb-group' }, tr('board.readme')),
              readme === null
                ? h('div', { key: 'l', className: 'dsh-ppb-muted' }, tr('board.loading'))
                : readme === ''
                  ? h('div', { key: 'e', className: 'dsh-ppb-muted' }, tr('board.readmeEmpty'))
                  : h('pre', { key: 'p', className: 'dsh-ppb-readme' }, readme),
            ])
            : null,
        ]);
      };

      const list = () => {
        if (scan === null || inventoryData === null) return h('div', { className: 'dsh-ppb-muted' }, tr('board.loading'));
        if (tab === 'mine') {
          const localMine = visibleLocal.filter((row) => row.mine);
          const localThird = visibleLocal.filter((row) => !row.mine);
          return h('div', null, [
            localMine.length > 0 ? h('div', { key: 'g1', className: 'dsh-ppb-group' }, tr('board.groupMine')) : null,
            ...localMine.map(renderLocalRow),
            localThird.length > 0 ? h('div', { key: 'g2', className: 'dsh-ppb-group' }, tr('board.groupOther')) : null,
            ...localThird.map(renderLocalRow),
            visibleLocal.length === 0 ? h('div', { key: 'e', className: 'dsh-ppb-muted' }, tr('board.emptyMine')) : null,
          ]);
        }
        const localMineItems = localOnly.filter((item) => boardItemIsMine(item, githubUser));
        const localOtherItems = localOnly.filter((item) => !boardItemIsMine(item, githubUser));
        const readOnlyItems = [...localOtherItems, ...otherItems];
        return h('div', null, [
          localMineItems.length > 0 ? h('div', { key: 'g1', className: 'dsh-ppb-group' }, tr('board.groupMine')) : null,
          ...localMineItems.map(renderItem),
          readOnlyItems.length > 0 ? h('div', { key: 'g2', className: 'dsh-ppb-group' }, tr('board.groupOther')) : null,
          ...readOnlyItems.map(renderItem),
          builtinItems.length > 0 ? h('div', { key: 'g3', className: 'dsh-ppb-group' }, tr('board.groupBuiltin')) : null,
          ...builtinItems.map(renderItem),
          installedItems.length === 0 ? h('div', { key: 'e', className: 'dsh-ppb-muted' }, tr('board.emptyAll')) : null,
        ]);
      };

      return h('div', { className: 'dsh-ppb-root' }, [
        !open
          ? h('button', {
            key: 'launcher',
            type: 'button',
            className: 'dsh-ppb-launcher',
            title: tr('board.title'),
            'aria-label': tr('board.title'),
            onClick: () => setOpen(true),
          }, [
            h('svg', { key: 'icon', viewBox: '0 0 24 24', width: 22, height: 22, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true }, [
              h('rect', { key: 'a', x: 3.5, y: 3.5, width: 7, height: 7, rx: 1.6 }),
              h('rect', { key: 'b', x: 13.5, y: 3.5, width: 7, height: 7, rx: 1.6 }),
              h('rect', { key: 'c', x: 3.5, y: 13.5, width: 7, height: 7, rx: 1.6 }),
              h('path', { key: 'd', d: 'M17 13v4.5M14.8 15.2h4.4M14 20.5h6' }),
            ]),
            pending > 0 ? h('span', { key: 'badge', className: 'dsh-ppb-launcherBadge' }, String(pending)) : null,
          ])
          : h('section', {
            key: 'panel',
            className: 'dsh-ppb-panel',
            role: 'dialog',
            'aria-label': tr('board.title'),
          }, [
            h('header', { key: 'head', className: 'dsh-ppb-head' }, [
              h('div', { key: 'titles' }, [
                h('h2', { key: 't', className: 'dsh-ppb-title' }, tr('board.title')),
                h('div', { key: 's', className: 'dsh-ppb-sub' }, tr('board.subtitle')),
              ]),
              h('div', { key: 'spacer', className: 'dsh-ppb-spacer' }),
              h('button', { key: 'close', className: 'dsh-ppb-x', onClick: close, 'aria-label': tr('board.close'), title: tr('board.close') }, '×'),
            ]),
            h('div', { key: 'summary', className: 'dsh-ppb-summary' }, [
              h('span', { key: 'a', className: 'dsh-ppb-count dsh-ppb-countOk' }, `${tr('board.summaryOpen')} ${counts.synced}`),
              h('span', { key: 'b', className: 'dsh-ppb-count dsh-ppb-countWarn' }, `${tr('board.summaryWip')} ${counts.wip}`),
              h('span', { key: 'c', className: 'dsh-ppb-count dsh-ppb-countErr' }, `${tr('board.summaryNone')} ${counts.none}`),
              h('span', { key: 'd', className: 'dsh-ppb-spacer' }),
              busy ? h('span', { key: 'busy', className: 'dsh-ppb-muted', style: { fontSize: '11px' } }, tr('board.refreshing')) : null,
              h('button', {
                key: 'refresh',
                className: 'dsh-ppb-btn',
                disabled: busy,
                onClick: () => { void refresh(showBuiltins); },
              }, tr('board.refresh')),
            ]),
            h('div', { key: 'toolbar', className: 'dsh-ppb-toolbar' }, [
              h('button', {
                key: 'mine',
                className: `dsh-ppb-tab ${tab === 'mine' ? 'dsh-ppb-tabActive' : ''}`,
                onClick: () => { setTab('mine'); setSelected(null); },
              }, `${tr('board.tabMine')} ${mineRows.length}`),
              h('button', {
                key: 'all',
                className: `dsh-ppb-tab ${tab === 'all' ? 'dsh-ppb-tabActive' : ''}`,
                onClick: () => { setTab('all'); setSelected(null); },
              }, `${tr('board.tabAll')} ${items.filter((item) => !item.builtin || showBuiltins).length}`),
              h('input', {
                key: 'search',
                className: 'dsh-ppb-search',
                value: query,
                placeholder: tr('board.search'),
                onChange: (event) => setQuery(event.target.value),
              }),
              tab === 'all'
                ? h('label', { key: 'builtins', className: 'dsh-ppb-tag', style: { cursor: 'pointer' } }, [
                  h('input', {
                    key: 'c',
                    type: 'checkbox',
                    checked: showBuiltins,
                    onChange: (event) => {
                      setShowBuiltins(event.target.checked);
                    },
                  }),
                  ` ${tr('board.builtins')}`,
                ])
                : null,
            ]),
            h('div', { key: 'body', className: 'dsh-ppb-body' }, [
              error !== '' ? h('div', { key: 'err', className: 'dsh-ppb-errText' }, tr('board.error', { message: error })) : null,
              selected !== null ? detail() : list(),
            ]),
            h('div', { key: 'hint', className: 'dsh-ppb-hint' }, tr('board.onlyMine')),
          ]),
      ]);
    }

    const CSS = `
      .dsh-pp-page { display: flex; flex-direction: column; gap: 14px; padding: 20px 22px 40px; min-height: 100%; box-sizing: border-box; }
      .dsh-pp-head { display: flex; flex-direction: column; gap: 4px; }
      .dsh-pp-title { margin: 0; font-size: 18px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .dsh-pp-desc { margin: 0; font-size: 13px; line-height: 1.55; color: var(--dsw-alias-label-secondary); max-width: 760px; }
      .dsh-pp-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; background: var(--dsw-alias-bg-layer-1); }
      .dsh-pp-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .dsh-pp-label { font-size: 12px; color: var(--dsw-alias-label-secondary); min-width: 118px; }
      .dsh-pp-input { flex: 1 1 240px; min-width: 180px; font: inherit; font-size: 13px; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
      .dsh-pp-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .dsh-pp-btn { font: inherit; font-size: 12px; padding: 5px 12px; border-radius: 8px; cursor: pointer; border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-primary); white-space: nowrap; }
      .dsh-pp-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
      .dsh-pp-btn:disabled { opacity: 0.45; cursor: default; }
      .dsh-pp-btnPrimary { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: #fff; }
      .dsh-pp-btnPrimary:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); filter: brightness(1.08); }
      .dsh-pp-hint { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .dsh-pp-chip { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); }
      .dsh-pp-chipOk { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
      .dsh-pp-chipFix { color: var(--dsw-alias-state-warn-primary); border-color: var(--dsw-alias-state-warn-primary); }
      .dsh-pp-chipManual { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .dsh-pp-list { display: flex; flex-direction: column; gap: 10px; }
      .dsh-pp-plugin { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; background: var(--dsw-alias-bg-layer-1); }
      .dsh-pp-pluginHead { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .dsh-pp-name { font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .dsh-pp-version { font-size: 11px; color: var(--dsw-alias-label-secondary); }
      .dsh-pp-dir { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
      .dsh-pp-actions { display: flex; gap: 8px; flex-wrap: wrap; }
      .dsh-pp-checks { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 4px 14px; font-size: 12px; }
      .dsh-pp-check { display: flex; gap: 6px; align-items: baseline; color: var(--dsw-alias-label-secondary); }
      .dsh-pp-checkOk { color: var(--dsw-alias-state-success-primary); }
      .dsh-pp-checkFix { color: var(--dsw-alias-state-warn-primary); }
      .dsh-pp-checkManual { color: var(--dsw-alias-state-error-primary); }
      .dsh-pp-detail { font-size: 11px; color: var(--dsw-alias-label-secondary); opacity: 0.85; }
      .dsh-pp-steps { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
      .dsh-pp-step { display: grid; grid-template-columns: 18px 130px 1fr; gap: 6px; align-items: baseline; }
      .dsh-pp-ok { color: var(--dsw-alias-state-success-primary); }
      .dsh-pp-warn { color: var(--dsw-alias-state-warn-primary); }
      .dsh-pp-err { color: var(--dsw-alias-state-error-primary); }
      .dsh-pp-code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11px; word-break: break-all; }
      .dsh-pp-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .dsh-pp-alert { font-size: 12px; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); }
      .dsh-pp-alertErr { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
      .dsh-pp-alertOk { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
      .dsh-pp-muted { color: var(--dsw-alias-label-secondary); }
    `;

    /** Call one Host route and fold transport/HTTP failures into `{ error }`. */
    async function api(path, init) {
      try {
        const response = await fetch(API + path, {
          headers: { 'content-type': 'application/json' },
          ...init,
        });
        const text = await response.text();
        let data = null;
        if (text !== '') {
          try {
            data = JSON.parse(text);
          } catch {
            return { error: `HTTP ${response.status}` };
          }
        }
        if (!response.ok) return { error: (data && data.error) || `HTTP ${response.status}` };
        return data;
      } catch (error) {
        return { error: (error && error.message) || String(error) };
      }
    }

    function countTone(plugin) {
      if (plugin.error !== undefined) return 'Manual';
      if (plugin.ready === true) return 'Ok';
      if (plugin.summary.fix > 0) return 'Fix';
      return 'Manual';
    }

    /** One plugin card: status, checks and the three actions. */
    function PluginCard(props) {
      const { plugin, t, busy, onPrepare, onPublish, run } = props;
      const [open, setOpen] = useState(false);
      const tone = countTone(plugin);
      const toneClass = `dsh-pp-chip dsh-pp-chip${tone}`;
      const toneText = tone === 'Ok' ? t('ready') : tone === 'Fix' ? `${plugin.summary.fix} ${t('fixable')}` : `${plugin.summary.manual} ${t('manual')}`;
      const pending = run !== null && run.dir === plugin.dir;
      return h('div', { className: 'dsh-pp-plugin' },
        h('div', { className: 'dsh-pp-pluginHead' },
          h('span', { className: 'dsh-pp-name' }, plugin.name),
          h('span', { className: 'dsh-pp-version' }, `v${plugin.version}`),
          h('span', { className: toneClass }, toneText),
          plugin.files && plugin.files.hasClient ? h('span', { className: 'dsh-pp-chip' }, 'client') : null,
          plugin.files && plugin.files.hasHost ? h('span', { className: 'dsh-pp-chip' }, 'host') : null,
        ),
        h('div', { className: 'dsh-pp-dir' }, plugin.dir),
        plugin.error !== undefined
          ? h('div', { className: 'dsh-pp-alert dsh-pp-alertErr' }, plugin.error)
          : null,
        h('div', { className: 'dsh-pp-row' },
          h('button', { type: 'button', className: 'dsh-pp-btn', onClick: () => setOpen((value) => !value) },
            `${open ? '▾' : '▸'} ${t('details')} (${plugin.summary.ok}/${plugin.summary.total})`),
          h('button', {
            type: 'button',
            className: 'dsh-pp-btn',
            disabled: busy !== null,
            onClick: () => onPrepare(plugin.dir, true),
          }, t('previewPrepare')),
          h('button', {
            type: 'button',
            className: 'dsh-pp-btn',
            disabled: busy !== null || tone === 'Ok',
            onClick: () => onPrepare(plugin.dir, false),
          }, t('prepare')),
          h('button', {
            type: 'button',
            className: 'dsh-pp-btn dsh-pp-btnPrimary',
            disabled: busy !== null,
            onClick: () => onPublish(plugin.dir, false),
          }, pending ? t('working') : t('publish')),
          h('span', { className: 'dsh-pp-hint' },
            plugin.git && plugin.git.repo === true
              ? `${t('gitState')}: ${plugin.git.branch}${plugin.git.dirty ? ' · dirty' : ''}${plugin.git.remote ? ` → ${plugin.git.remote}` : ''}`
              : `${t('gitState')}: ${t('notRepo')}`),
        ),
        open
          ? h('div', { className: 'dsh-pp-checks' }, plugin.checks.map((item) => h('div', {
            key: item.id,
            className: `dsh-pp-check dsh-pp-check${item.status === 'ok' ? 'Ok' : item.status === 'fix' ? 'Fix' : 'Manual'}`,
          },
          h('span', null, item.status === 'ok' ? '✓' : item.status === 'fix' ? '✎' : '!'),
          h('span', null, t(`check:${item.id}`)),
          item.detail !== '' ? h('span', { className: 'dsh-pp-detail' }, item.detail) : null,
          )))
          : null,
      );
    }

    function RunPanel(props) {
      const { run, t } = props;
      if (run === null) return null;
      const failed = run.ok === false;
      return h('div', { className: 'dsh-pp-card' },
        h('div', { className: 'dsh-pp-row' },
          h('strong', null, `${run.kind === 'publish' ? t('steps') : t('changes')} · ${run.dir}`),
          h('span', { className: failed ? 'dsh-pp-err' : 'dsh-pp-ok' }, failed ? t('failed') : t('done')),
        ),
        run.changes !== undefined
          ? h('div', { className: 'dsh-pp-steps' },
            run.changes.length === 0
              ? h('div', { className: 'dsh-pp-muted' }, t('noChanges'))
              : run.changes.map((change, index) => h('div', { className: 'dsh-pp-step', key: `${change.file}-${index}` },
                h('span', { className: 'dsh-pp-ok' }, '✓'),
                h('span', { className: 'dsh-pp-code' }, change.file),
                h('span', { className: 'dsh-pp-muted' }, `${change.action}${change.detail !== '' ? ` · ${change.detail}` : ''}`),
              )))
          : null,
        run.steps !== undefined
          ? h('div', { className: 'dsh-pp-steps' }, run.steps.map((step) => h('div', { className: 'dsh-pp-step', key: step.id },
            h('span', { className: step.status === 'error' ? 'dsh-pp-err' : step.status === 'skipped' ? 'dsh-pp-warn' : 'dsh-pp-ok' },
              step.status === 'error' ? '✗' : step.status === 'skipped' ? '·' : '✓'),
            h('span', null, t(`step:${step.id}`)),
            h('span', { className: 'dsh-pp-muted' }, step.detail),
          )))
          : null,
        run.repoUrl !== undefined && run.repoUrl !== null
          ? h('div', { className: 'dsh-pp-hint' }, `${t('repoUrl')}: `,
            h('a', { href: run.repoUrl, target: '_blank', rel: 'noreferrer', className: 'dsh-pp-code' }, run.repoUrl))
          : null,
        run.dryRun === true ? h('div', { className: 'dsh-pp-hint' }, t('dryRun')) : null,
      );
    }

    /** Settings → Plugins → 开源发布. */
    function PublisherPage(props) {
      const tr = typeof props.t === 'function' ? props.t : (key) => key;
      const [snapshot, setSnapshot] = useState(null);
      const [plugins, setPlugins] = useState([]);
      const [user, setUser] = useState('');
      const [tokenDraft, setTokenDraft] = useState('');
      const [rootsDraft, setRootsDraft] = useState('');
      const [busy, setBusy] = useState(null);
      const [alert, setAlert] = useState(null);
      const [run, setRun] = useState(null);
      const [release, setRelease] = useState(false);
      const [autoSanitize, setAutoSanitize] = useState(true);

      const loadState = useCallback(async () => {
        const data = await api('/state');
        if (data.error !== undefined) {
          setAlert({ kind: 'error', text: data.error });
          return;
        }
        setSnapshot(data);
        setUser(data.githubUser || '');
        setRootsDraft(Array.isArray(data.roots) ? data.roots.join('\n') : '');
      }, []);

      const scan = useCallback(async (githubUser) => {
        setBusy('scan');
        const data = await api(`/scan?githubUser=${encodeURIComponent(githubUser ?? '')}`);
        setBusy(null);
        if (data.error !== undefined) {
          setAlert({ kind: 'error', text: `${tr('scanFailed')}: ${data.error}` });
          return;
        }
        setSnapshot(data);
        setPlugins(Array.isArray(data.plugins) ? data.plugins : []);
      }, [tr]);

      useEffect(() => {
        void (async () => {
          await loadState();
          await scan('');
        })();
      }, [loadState, scan]);

      const saveSettings = useCallback(async () => {
        setBusy('settings');
        const data = await api('/settings', {
          method: 'POST',
          body: JSON.stringify({ githubUser: user, roots: rootsDraft }),
        });
        setBusy(null);
        if (data.error !== undefined) {
          setAlert({ kind: 'error', text: `${tr('saveFailed')}: ${data.error}` });
          return;
        }
        setSnapshot(data);
        setAlert({ kind: 'ok', text: tr('saved') });
        await scan(user);
      }, [user, rootsDraft, scan, tr]);

      const saveToken = useCallback(async () => {
        setBusy('token');
        const data = await api('/token', { method: 'POST', body: JSON.stringify({ token: tokenDraft }) });
        setBusy(null);
        setTokenDraft('');
        if (data.error !== undefined) {
          setAlert({ kind: 'error', text: `${tr('saveFailed')}: ${data.error}` });
          return;
        }
        setSnapshot(data);
        setAlert({ kind: 'ok', text: tr('saved') });
        await scan(user);
      }, [tokenDraft, user, scan, tr]);

      const prepare = useCallback(async (dir, dryRun) => {
        setBusy(`prepare:${dir}`);
        setRun(null);
        const data = await api('/prepare', {
          method: 'POST',
          body: JSON.stringify({ dir, dryRun, githubUser: user, sanitize: autoSanitize }),
        });
        setBusy(null);
        if (data.error !== undefined) {
          setAlert({ kind: 'error', text: data.error });
          return;
        }
        setRun({ kind: 'prepare', dir, changes: data.changes ?? [], ok: true, dryRun });
        const remaining = data.privacy?.remaining ?? 0;
        setAlert(remaining > 0
          ? { kind: 'error', text: tr('privacyRemaining').replace('{n}', String(remaining)) }
          : { kind: 'ok', text: dryRun ? tr('dryRun') : tr('done') });
        await scan(user);
      }, [user, autoSanitize, scan, tr]);

      const publish = useCallback(async (dir) => {
        if (typeof window.confirm === 'function' && !window.confirm(tr('publishConfirm'))) return;
        setBusy(`publish:${dir}`);
        setRun(null);
        const data = await api('/publish', {
          method: 'POST',
          body: JSON.stringify({ dir, githubUser: user, release, sanitize: autoSanitize }),
        });
        setBusy(null);
        if (data.error !== undefined) {
          setAlert({ kind: 'error', text: data.error });
          return;
        }
        setRun({ kind: 'publish', dir, steps: data.steps ?? [], ok: data.ok === true, repoUrl: data.repoUrl, dryRun: data.dryRun });
        setAlert({ kind: data.ok === true ? 'ok' : 'error', text: data.ok === true ? tr('done') : tr('failed') });
        await scan(user);
      }, [user, release, autoSanitize, scan, tr]);

      const tokenStatus = snapshot === null
        ? ''
        : snapshot.tokenConfigured
          ? (snapshot.tokenSource === 'env' ? tr('tokenEnv') : tr('tokenFile'))
          : tr('tokenMissing');

      return h('div', { className: 'dsh-pp-page' },
        h('div', { className: 'dsh-pp-head' },
          h('h2', { className: 'dsh-pp-title' }, tr('title')),
          h('p', { className: 'dsh-pp-desc' }, tr('desc')),
        ),
        alert !== null
          ? h('div', { className: `dsh-pp-alert ${alert.kind === 'error' ? 'dsh-pp-alertErr' : 'dsh-pp-alertOk'}` }, alert.text)
          : null,
        h('div', { className: 'dsh-pp-card' },
          h('div', { className: 'dsh-pp-row' },
            h('span', { className: 'dsh-pp-label' }, tr('githubUser')),
            h('input', {
              className: 'dsh-pp-input',
              value: user,
              placeholder: 'junmoxiao-6',
              spellCheck: false,
              onChange: (event) => setUser(event.target.value),
            }),
            h('button', { type: 'button', className: 'dsh-pp-btn', disabled: busy !== null, onClick: saveSettings }, tr('save')),
          ),
          h('div', { className: 'dsh-pp-hint' }, tr('githubUserHint')),
          h('div', { className: 'dsh-pp-row' },
            h('span', { className: 'dsh-pp-label' }, tr('roots')),
            h('input', {
              className: 'dsh-pp-input',
              value: rootsDraft,
              placeholder: tr('rootsPlaceholder'),
              spellCheck: false,
              onChange: (event) => setRootsDraft(event.target.value),
            }),
            h('button', { type: 'button', className: 'dsh-pp-btn', disabled: busy !== null, onClick: saveSettings }, tr('save')),
          ),
          h('div', { className: 'dsh-pp-hint' }, tr('rootsHint')),
          h('div', { className: 'dsh-pp-row' },
            h('span', { className: 'dsh-pp-label' }, tr('token')),
            h('input', {
              className: 'dsh-pp-input',
              type: 'password',
              value: tokenDraft,
              placeholder: tr('tokenPlaceholder'),
              spellCheck: false,
              autoComplete: 'off',
              onChange: (event) => setTokenDraft(event.target.value),
            }),
            h('button', { type: 'button', className: 'dsh-pp-btn', disabled: busy !== null, onClick: saveToken }, tr('save')),
          ),
          h('div', { className: 'dsh-pp-hint' }, tokenStatus),
          h('div', { className: 'dsh-pp-hint' }, tr('tokenHint')),
        ),
        h('div', { className: 'dsh-pp-toolbar' },
          h('button', {
            type: 'button',
            className: 'dsh-pp-btn',
            disabled: busy !== null,
            onClick: () => void scan(user),
          }, busy === 'scan' ? tr('scanning') : tr('refresh')),
          h('span', { className: 'dsh-pp-muted' }, `${plugins.length} ${tr('plugins')}`),
          h('label', { className: 'dsh-pp-hint' },
            h('input', {
              type: 'checkbox',
              checked: release,
              onChange: (event) => setRelease(event.target.checked),
              style: { marginRight: '6px' },
            }),
            tr('publishRelease'),
          ),
          h('label', { className: 'dsh-pp-hint' },
            h('input', {
              type: 'checkbox',
              checked: autoSanitize,
              onChange: (event) => setAutoSanitize(event.target.checked),
              style: { marginRight: '6px' },
            }),
            tr('privacyAuto'),
          ),
        ),
        plugins.length === 0
          ? h('div', { className: 'dsh-pp-hint' }, tr('noPlugins'))
          : h('div', { className: 'dsh-pp-list' }, plugins.map((plugin) => h(PluginCard, {
            key: plugin.dir,
            plugin,
            t: tr,
            busy,
            run,
            onPrepare: (dir, dryRun) => void prepare(dir, dryRun),
            onPublish: (dir) => void publish(dir),
          }))),
        h('div', { className: 'dsh-pp-hint' }, tr('installHint')),
        h(RunPanel, { run, t: tr }),
      );
    }

    function apply(ctx) {
      const t = typeof ctx.locale.bind === 'function' ? ctx.locale.bind(NS) : (key) => key;

      ctx.effect(() => {
        const style = document.createElement('style');
        style.setAttribute('data-plugin', 'dsh-plugin-publisher');
        style.textContent = CSS + '\n' + BOARD_CSS;
        document.head.appendChild(style);
        return () => style.remove();
      }, 'dsh-plugin-publisher: styles');

      ctx.effect(() => ctx.locale.register(NS, 'zh', { ...ZH, ...BOARD_ZH }), 'dsh-plugin-publisher: zh dictionary');
      ctx.effect(() => ctx.locale.register(NS, 'en', { ...EN, ...BOARD_EN }), 'dsh-plugin-publisher: en dictionary');

      ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
        name: 'settings.plugins.tab',
        id: 'dsh-plugin-publisher',
        order: 80,
        label: () => t('nav'),
        locale: NS,
        inject: () => ({ t }),
      }, PublisherPage));

      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'plugin-publisher-board',
        order: 85,
        locale: NS,
        inject: () => ({ t }),
      }, PluginBoard));
    }

    return {
      inject: ['slots', 'locale'],
      apply,
      name: 'dsh-plugin-publisher',
    };
  },
});
