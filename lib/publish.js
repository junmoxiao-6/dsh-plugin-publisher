/**
 * The publish pipeline: git init/commit, GitHub repo creation, push, tag and
 * Release. Every step is recorded with a status so the UI can show exactly
 * where a run stopped instead of a single opaque failure.
 *
 * A GitHub token is optional. Without one the pipeline still prepares the
 * repository and commits locally, then tells the user which manual step
 * remains (create the repo in the browser and push).
 */
import { join } from 'node:path';
import { preparePlugin } from './prepare.js';
import { githubSlug, inspectPlugin, packageOf, repoNameOf } from './inspect.js';
import { isSensitiveFileName, scanHistory, scanSensitive, summariseFindings } from './sanitize.js';
import { brief, git, readText } from './util.js';

const API = 'https://api.github.com';
const USER_AGENT = 'dsh-plugin-publisher';

async function github(method, path, options = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': USER_AGENT,
  };
  if (typeof options.token === 'string' && options.token !== '') headers.Authorization = `Bearer ${options.token}`;
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    return { ok: false, status: 0, data: null, error: brief(error) };
  }
  const text = await response.text().catch(() => '');
  let data = null;
  if (text !== '') {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text.slice(0, 400) };
    }
  }
  return {
    ok: response.ok,
    status: response.status,
    data,
    error: response.ok ? undefined : (data?.message ?? `HTTP ${response.status}`),
  };
}

/** Resolve the GitHub login (from the token when present, else the option). */
async function resolveLogin(token, githubUser) {
  if (typeof token === 'string' && token !== '') {
    const me = await github('GET', '/user', { token });
    if (!me.ok) throw new Error(`GitHub token 无效：${me.error ?? me.status}`);
    const login = me.data?.login;
    if (typeof login !== 'string' || login === '') throw new Error('GitHub token 有效但没有返回 login');
    return { login, fromToken: true };
  }
  const login = typeof githubUser === 'string' ? githubUser.trim() : '';
  if (login === '') throw new Error('还缺 GitHub 用户名（或 Token），无法确定仓库所属账号');
  return { login, fromToken: false };
}

async function ensureRepo({ token, login, repo, description, isTemplate, privateRepo, steps }) {
  const step = { id: 'repo', status: 'running', detail: '' };
  steps.push(step);
  if (typeof token !== 'string' || token === '') {
    step.status = 'skipped';
    step.detail = `没有 Token，跳过自动建仓库。请先在 GitHub 手动新建 ${login}/${repo}（不要勾 README），再点发布。`;
    return { created: false };
  }
  const created = await github('POST', '/user/repos', {
    token,
    body: {
      name: repo,
      description: description.slice(0, 350),
      private: privateRepo === true,
      is_template: isTemplate === true,
      has_issues: true,
      has_wiki: false,
      auto_init: false,
    },
  });
  if (created.ok) {
    step.status = 'ok';
    step.detail = `已创建 ${created.data?.full_name ?? `${login}/${repo}`}`;
    return { created: true, htmlUrl: created.data?.html_url };
  }
  if (created.status === 422) {
    const existing = await github('GET', `/repos/${login}/${repo}`, { token });
    if (existing.ok) {
      step.status = 'ok';
      step.detail = `仓库已存在，复用 ${existing.data?.full_name ?? `${login}/${repo}`}`;
      return { created: false, htmlUrl: existing.data?.html_url };
    }
  }
  step.status = 'error';
  step.detail = `建仓库失败：${created.error ?? created.status}`;
  return { created: false, error: true };
}

function extractChangelog(dir, version) {
  const text = readText(join(dir, 'CHANGELOG.md')) ?? '';
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^##\\s+${escaped}[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|\\s*$)`, 'm').exec(text);
  return match === null ? '' : match[1].trim().slice(0, 6000);
}

function expectedPushUrl(login, repo) {
  return `git@github.com:${login}/${repo}.git`;
}

function remoteMatches(url, login, repo) {
  const slug = githubSlug(url);
  return slug !== null && slug.toLowerCase() === `${login}/${repo}`.toLowerCase();
}

/**
 * Run the whole publication for one plugin directory.
 * @returns {Promise<{ok:boolean, steps:Array, repoUrl?:string, summary:object}>}
 */
export async function publishPlugin(dir, options = {}) {
  const pkg = packageOf(dir);
  if (pkg === null || typeof pkg.name !== 'string') throw new Error('不是插件目录：package.json 缺失或不可读');
  const repo = options.repo ?? repoNameOf(pkg.name);
  const version = typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  const dryRun = options.dryRun === true;
  const steps = [];
  const add = (id, status, detail = '') => {
    const step = { id, status, detail };
    steps.push(step);
    return step;
  };

  // 1. Prepare fixable files.
  if (options.prepare === false) {
    add('prepare', 'skipped', '按要求跳过');
  } else {
    try {
      const prepared = preparePlugin(dir, {
        dryRun,
        license: options.license,
        githubUser: options.githubUser,
        repo,
        sanitize: options.sanitize !== false,
      });
      add('prepare', prepared.changes.length === 0 ? 'ok' : 'ok',
        prepared.changes.length === 0
          ? '已经就绪，无改动'
          : `${dryRun ? '将修改' : '已修改'} ${prepared.changes.length} 个文件：${prepared.changes.map((item) => item.file).join(', ')}`);
    } catch (error) {
      add('prepare', 'error', brief(error));
      return { ok: false, steps, repo };
    }
  }

  // 2. Privacy gate: nothing sensitive may reach the commit or the push.
  const sensitive = scanSensitive(dir);
  const history = scanHistory(dir);
  const privacyFindings = [...sensitive, ...history];
  if (privacyFindings.length > 0) {
    if (dryRun) {
      add('privacy', 'ok', `预览：${sensitive.length} 处文本敏感信息将被打码${history.length > 0 ? `；历史提交里有 ${history.length} 处会阻止发布` : ''}`);
    } else {
      add('privacy', 'error', `已阻止发布：仍有 ${privacyFindings.length} 处敏感信息。${summariseFindings(privacyFindings, 6)}`);
      return { ok: false, steps, repo };
    }
  } else {
    add('privacy', 'ok', '未发现敏感文本；提交前还会再查一次敏感文件名');
  }

  // 3. git init.
  const inside = await git(dir, 'rev-parse', '--is-inside-work-tree');
  let branch = 'main';
  if (inside.ok && inside.stdout === 'true') {
    const current = await git(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
    if (current.ok && current.stdout !== '' && current.stdout !== 'HEAD') branch = current.stdout;
    add('git', 'ok', `已有仓库（${branch}）`);
  } else if (dryRun) {
    add('git', 'ok', '将执行 git init -b main');
  } else {
    const init = await git(dir, 'init', '-b', 'main');
    if (!init.ok) {
      add('git', 'error', `git init 失败：${brief(init.stderr)}`);
      return { ok: false, steps, repo };
    }
    branch = 'main';
    add('git', 'ok', '已初始化 main 分支');
  }

  // 3. commit.
  if (dryRun) {
    add('commit', 'ok', '将提交所有改动');
  } else {
    const staged = await git(dir, 'add', '-A');
    const pending = await git(dir, 'status', '--porcelain');
    if (!staged.ok) {
      add('commit', 'error', `git add 失败：${brief(staged.stderr)}`);
      return { ok: false, steps, repo };
    }
    const stagedFiles = await git(dir, 'ls-files', '--cached');
    const blocked = stagedFiles.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((file) => file !== '')
      .filter(isSensitiveFileName);
    if (blocked.length > 0) {
      add('commit', 'error', `暂存区有敏感文件，已阻止提交：${blocked.slice(0, 8).join(', ')}（加进 .gitignore 或删除后重试）`);
      return { ok: false, steps, repo };
    }
    if (pending.ok && pending.stdout === '') {
      add('commit', 'ok', '没有需要提交的改动');
    } else {
      const message = typeof options.message === 'string' && options.message !== ''
        ? options.message
        : `chore: prepare ${pkg.name} v${version} for open source`;
      const commit = await git(dir, 'commit', '-m', message);
      if (!commit.ok) {
        add('commit', 'error', `git commit 失败：${brief(commit.stderr)}（检查 git 全局 user.name / user.email）`);
        return { ok: false, steps, repo };
      }
      add('commit', 'ok', message);
    }
  }

  // 4. identity.
  const token = typeof options.token === 'string' ? options.token : '';
  let identity;
  try {
    identity = await resolveLogin(token, options.githubUser);
    add('identity', 'ok', `${identity.login}${identity.fromToken ? '（来自 Token）' : '（手填用户名）'}`);
  } catch (error) {
    add('identity', 'error', brief(error));
    return { ok: false, steps, repo };
  }

  // 5. repository.
  if (dryRun) {
    add('repo', 'ok', `将在 ${identity.login}/${repo} ${token === '' ? '由你手动创建' : '自动创建'}`);
  } else {
    const repoResult = await ensureRepo({
      token,
      login: identity.login,
      repo,
      description: typeof pkg.description === 'string' ? pkg.description : pkg.name,
      isTemplate: options.isTemplate === true,
      privateRepo: options.private === true,
      steps,
    });
    if (repoResult.error === true) return { ok: false, steps, repo };
  }

  // 6. origin remote.
  const expected = expectedPushUrl(identity.login, repo);
  const existingRemote = await git(dir, 'remote', 'get-url', 'origin');
  if (!existingRemote.ok || existingRemote.stdout === '') {
    if (dryRun) {
      add('remote', 'ok', `将设置 origin=${expected}`);
    } else {
      const added = await git(dir, 'remote', 'add', 'origin', expected);
      if (!added.ok) {
        add('remote', 'error', `添加 origin 失败：${brief(added.stderr)}`);
        return { ok: false, steps, repo };
      }
      add('remote', 'ok', expected);
    }
  } else if (remoteMatches(existingRemote.stdout, identity.login, repo)) {
    const url = existingRemote.stdout;
    if (/^https?:\/\/[^/]*@/.test(url)) {
      const clean = url.replace(/^(https?:\/\/)[^/]*@/, '$1');
      await git(dir, 'remote', 'set-url', 'origin', clean);
      add('remote', 'ok', `${clean}（已去掉 URL 里的账号密码）`);
    } else {
      add('remote', 'ok', url);
    }
  } else {
    add('remote', 'error', `origin 已指向别的仓库：${existingRemote.stdout}；不会自动改写，请手动确认`);
    return { ok: false, steps, repo };
  }

  // 7. push.
  if (dryRun) {
    add('push', 'ok', `将执行 git push -u origin HEAD:${branch}`);
  } else {
    const push = await git(dir, 'push', '-u', 'origin', `HEAD:${branch}`);
    if (!push.ok) {
      add('push', 'error', `push 失败：${brief(push.stderr)}（确认 SSH key 可用：ssh -T git@github.com）`);
      return { ok: false, steps, repo };
    }
    add('push', 'ok', `${branch} 已推送`);
  }

  // 8. tag + Release (optional).
  const repoUrl = `https://github.com/${identity.login}/${repo}`;
  if (options.release === true) {
    const tag = `v${version}`;
    if (dryRun) {
      add('tag', 'ok', `将打 tag ${tag}`);
      add('release', 'ok', '将创建 GitHub Release');
    } else {
      const existingTag = await git(dir, 'tag', '-l', tag);
      if (existingTag.ok && existingTag.stdout === '') {
        const tagged = await git(dir, 'tag', tag);
        if (!tagged.ok) add('tag', 'error', `打 tag 失败：${brief(tagged.stderr)}`);
        else add('tag', 'ok', tag);
      } else {
        add('tag', 'ok', `${tag} 已存在`);
      }
      if (steps.at(-1)?.status === 'error') return { ok: false, steps, repo, repoUrl };
      const pushedTag = await git(dir, 'push', 'origin', tag);
      if (!pushedTag.ok) {
        add('release', 'error', `推送 tag 失败：${brief(pushedTag.stderr)}`);
        return { ok: false, steps, repo, repoUrl };
      }
      if (token === '') {
        add('release', 'skipped', '没有 Token，请在网页上基于该 tag 建 Release');
      } else {
        const body = extractChangelog(dir, version);
        const released = await github('POST', `/repos/${identity.login}/${repo}/releases`, {
          token,
          body: { tag_name: tag, name: tag, body, draft: false, prerelease: false },
        });
        if (released.ok) add('release', 'ok', tag);
        else if (released.status === 422) add('release', 'ok', `Release 已存在（${tag}）`);
        else add('release', 'error', `创建 Release 失败：${released.error ?? released.status}`);
      }
    }
  }

  const ok = steps.every((step) => step.status !== 'error');
  return { ok, steps, repo, repoUrl, dryRun };
}

/** Convenience wrapper used by the UI to show what a publish would do. */
export async function planPlugin(dir, options = {}) {
  const report = inspectPlugin(dir, options);
  if (report === null) throw new Error('不是插件目录');
  return {
    ...report,
    plan: report.checks.filter((item) => item.status !== 'ok').map((item) => `${item.id}: ${item.detail}`),
  };
}
