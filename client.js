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
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => style.remove();
      }, 'dsh-plugin-publisher: styles');

      ctx.effect(() => ctx.locale.register(NS, 'zh', ZH), 'dsh-plugin-publisher: zh dictionary');
      ctx.effect(() => ctx.locale.register(NS, 'en', EN), 'dsh-plugin-publisher: en dictionary');

      ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
        name: 'settings.plugins.tab',
        id: 'dsh-plugin-publisher',
        order: 80,
        label: () => t('nav'),
        locale: NS,
        inject: () => ({ t }),
      }, PublisherPage));
    }

    return {
      inject: ['slots', 'locale'],
      apply,
      name: 'dsh-plugin-publisher',
    };
  },
});
