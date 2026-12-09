/**
 * Host half of the event-wiki panel.
 *
 * Routes (all same-origin, all behind the loopback trust check):
 *   GET  /event-wiki/tree      事件树 JSON
 *   GET  /event-wiki/settings  当前库目录 + 各 agent 接入状态
 *   POST /event-wiki/settings  { workspace } 写入 ~/.event-wiki/config.json
 *   POST /event-wiki/agents    { id, action: 'connect' | 'disconnect' }
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const ROUTE_TREE = '/event-wiki/tree';
const ROUTE_SETTINGS = '/event-wiki/settings';
const ROUTE_AGENTS = '/event-wiki/agents';
const ROUTE_GIT = '/event-wiki/git';
const ROUTE_COLLECT = '/event-wiki/collect';
const ROUTE_MERGE = '/event-wiki/merge';

const CFG_DIR = path.join(os.homedir(), '.event-wiki');
const CFG_PATH = path.join(CFG_DIR, 'config.json');

/** event-wiki-mcp 的服务端入口（stdio MCP） */
const SERVER_PATH = 'D:\\桌面\\50-agent空间\\renmeatten\\server.mjs';

/**
 * 真正的 node 可执行文件。
 * 不能用 process.execPath —— 在 DSH 里它是 Electron 主程序（DeepSeek Harness.exe），
 * 拿去当 command 会让别的 agent 启动 DSH 客户端而不是 MCP 服务。
 * 顺序：显式环境变量 → PATH 里的 node.exe → 裸 node。
 */
function resolveNode() {
  const fromEnv = process.env.EVENT_WIKI_NODE;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const names = process.platform === 'win32' ? ['node.exe'] : ['node'];
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const full = path.join(dir, name);
      try {
        if (fs.statSync(full).isFile()) return full;
      } catch {
        /* 该目录没有，继续找 */
      }
    }
  }
  return 'node';
}

const NODE_PATH = resolveNode();

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function backup(file) {
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.event-wiki.bak`);
  } catch {
    /* 备份失败不阻断写入，但下面会把错误报上去 */
  }
}

export function workspaceRoot() {
  const env = process.env.EVENT_WIKI_ROOT;
  if (env && fs.existsSync(env)) return env;
  const cfg = readJson(CFG_PATH);
  if (typeof cfg.workspace === 'string' && fs.existsSync(cfg.workspace)) return cfg.workspace;
  return null;
}

/* ---------------------------------------------------------------- 事件树 */

function splitFm(text) {
  if (!text.startsWith('---\n')) return { fm: {}, body: text };
  const end = text.indexOf('\n---', 4);
  if (end < 0) return { fm: {}, body: text };
  const fm = {};
  for (const line of text.slice(4, end).split('\n')) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    fm[k] = v;
  }
  return { fm, body: text.slice(end + 4) };
}

function readPages(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .sort()
      .map((f) => {
        const file = path.join(dir, f);
        const { fm } = splitFm(fs.readFileSync(file, 'utf8'));
        return { id: path.basename(f, '.md'), file, fm };
      });
  } catch {
    return [];
  }
}

export function buildTree() {
  const root = workspaceRoot();
  if (!root) {
    return { ok: false, reason: '没有找到事件库。先选一个目录，或在 ~/.event-wiki/config.json 里设置 workspace。' };
  }
  const eventsDir = path.join(root, '事件');
  let entries;
  try {
    entries = fs.readdirSync(eventsDir, { withFileTypes: true });
  } catch {
    return { ok: false, reason: `这个目录里没有「事件」文件夹：${eventsDir}` };
  }

  const events = entries
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => {
      const dir = path.join(eventsDir, d.name);
      const pages = readPages(path.join(dir, 'wiki'));
      const ev = pages.find((p) => p.fm.type === 'event');
      const subevents = pages
        .filter((p) => p.fm.type === 'subevent')
        .map((p) => ({
          id: p.id,
          title: String(p.fm.title || p.id).replace(/^子事件\s*·\s*/, ''),
          status: p.fm.status || '',
          output: p.fm.outcome || '',
        }));
      return {
        id: d.name,
        title: ev?.fm.title || d.name,
        status: ev?.fm.status || '未闭环',
        outcome: ev?.fm.outcome || '',
        mergedInto: ev?.fm.mergedInto || '',
        subevents,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    ok: true,
    workspace: root,
    generatedAt: new Date().toISOString(),
    counts: {
      events: events.length,
      open: events.filter((e) => e.status === '未闭环').length,
      subevents: events.reduce((n, e) => n + e.subevents.length, 0),
    },
    events,
  };
}

/* ------------------------------------------------------------ agent 适配 */

const AGENTS = [
  {
    id: 'opencode',
    name: 'OpenCode',
    file: path.join(os.homedir(), '.config', 'opencode', 'opencode.json'),
    status() {
      const cfg = readJson(this.file);
      const e = cfg?.mcp?.['event-wiki'];
      if (!e) return { connected: false };
      const cmd = Array.isArray(e.command) ? e.command.join(' ') : String(e.command ?? '');
      return { connected: true, detail: cmd };
    },
    connect(root) {
      backup(this.file);
      const cfg = readJson(this.file);
      cfg.mcp = cfg.mcp ?? {};
      cfg.mcp['event-wiki'] = {
        type: 'local',
        command: [NODE_PATH, SERVER_PATH],
        environment: { EVENT_WIKI_ROOT: root },
        enabled: true,
      };
      fs.writeFileSync(this.file, JSON.stringify(cfg, null, 2), 'utf8');
    },
    disconnect() {
      backup(this.file);
      const cfg = readJson(this.file);
      if (cfg?.mcp) delete cfg.mcp['event-wiki'];
      fs.writeFileSync(this.file, JSON.stringify(cfg, null, 2), 'utf8');
    },
  },
  {
    id: 'claude',
    name: 'Claude Code',
    file: path.join(os.homedir(), '.claude.json'),
    status() {
      const cfg = readJson(this.file);
      const e = cfg?.mcpServers?.['event-wiki'];
      if (!e) return { connected: false };
      return { connected: true, detail: [e.command, ...(e.args ?? [])].filter(Boolean).join(' ') };
    },
    connect(root) {
      backup(this.file);
      const cfg = readJson(this.file);
      cfg.mcpServers = cfg.mcpServers ?? {};
      cfg.mcpServers['event-wiki'] = {
        command: NODE_PATH,
        args: [SERVER_PATH],
        env: { EVENT_WIKI_ROOT: root },
      };
      fs.writeFileSync(this.file, JSON.stringify(cfg, null, 2), 'utf8');
    },
    disconnect() {
      backup(this.file);
      const cfg = readJson(this.file);
      if (cfg?.mcpServers) delete cfg.mcpServers['event-wiki'];
      fs.writeFileSync(this.file, JSON.stringify(cfg, null, 2), 'utf8');
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    file: path.join(os.homedir(), '.codex', 'config.toml'),
    status() {
      const text = safeRead(this.file);
      if (text === null) return { connected: false };
      return { connected: /^\[mcp_servers\.event-wiki\]/m.test(text) };
    },
    connect(root) {
      backup(this.file);
      const text = safeRead(this.file) ?? '';
      const block = [
        '[mcp_servers.event-wiki]',
        `command = ${tomlStr(NODE_PATH)}`,
        `args = [${tomlStr(SERVER_PATH)}]`,
        `env = { EVENT_WIKI_ROOT = ${tomlStr(root)} }`,
        '',
      ].join('\n');
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, stripSection(text) + (stripSection(text).endsWith('\n') ? '' : '\n') + block, 'utf8');
    },
    disconnect() {
      backup(this.file);
      const text = safeRead(this.file);
      if (text === null) return;
      fs.writeFileSync(this.file, stripSection(text), 'utf8');
    },
  },
  {
    id: 'gemini',
    name: 'Gemini',
    file: path.join(os.homedir(), '.gemini', 'settings.json'),
    status() {
      const cfg = readJson(this.file);
      const e = cfg?.mcpServers?.['event-wiki'];
      if (!e) return { connected: false };
      return { connected: true, detail: [e.command, ...(e.args ?? [])].filter(Boolean).join(' ') };
    },
    connect(root) {
      backup(this.file);
      const cfg = readJson(this.file);
      cfg.mcpServers = cfg.mcpServers ?? {};
      cfg.mcpServers['event-wiki'] = {
        command: NODE_PATH,
        args: [SERVER_PATH],
        env: { EVENT_WIKI_ROOT: root },
      };
      fs.writeFileSync(this.file, JSON.stringify(cfg, null, 2), 'utf8');
    },
    disconnect() {
      backup(this.file);
      const cfg = readJson(this.file);
      if (cfg?.mcpServers) delete cfg.mcpServers['event-wiki'];
      fs.writeFileSync(this.file, JSON.stringify(cfg, null, 2), 'utf8');
    },
  },
];

function safeRead(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function tomlStr(s) {
  return JSON.stringify(String(s));
}

/** 删掉 [mcp_servers.event-wiki] 段（到下一个表头为止） */
function stripSection(text) {
  const lines = text.split('\n');
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (/^\[mcp_servers\.event-wiki\]\s*$/.test(line)) {
      skipping = true;
      continue;
    }
    if (skipping && /^\s*\[/.test(line)) skipping = false;
    if (!skipping) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

function agentStatuses() {
  return AGENTS.map((a) => {
    let info = { connected: false };
    let error;
    try {
      info = a.status();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    return {
      id: a.id,
      name: a.name,
      file: a.file,
      exists: fs.existsSync(a.file),
      connected: Boolean(info.connected),
      // 已接入但指向的不是当前这份 server.mjs（比如仓库搬过家）→ 提示重配
      stale: Boolean(info.connected && info.detail && !String(info.detail).includes(SERVER_PATH)),
      detail: info.detail || '',
      error: error || info.error || '',
    };
  });
}

/* --------------------------------------------------------------- 设置页 */

function readSettings() {
  const root = workspaceRoot();
  return {
    ok: true,
    workspace: root || '',
    fallback: readJson(CFG_PATH).workspace || '',
    configPath: CFG_PATH,
    serverPath: SERVER_PATH,
    nodePath: NODE_PATH,
    agents: agentStatuses(),
  };
}

function saveWorkspace(next) {
  if (typeof next !== 'string' || next.trim() === '') throw new Error('路径不能为空');
  const abs = path.resolve(next.trim());
  if (!fs.existsSync(abs)) throw new Error(`目录不存在：${abs}`);
  if (!fs.existsSync(path.join(abs, '事件')) && !fs.existsSync(path.join(abs, 'index.md'))) {
    // 允许空目录，但提示一下：这不是一个现成的事件库
  }
  const cfg = readJson(CFG_PATH);
  cfg.workspace = abs;
  fs.mkdirSync(CFG_DIR, { recursive: true });
  fs.writeFileSync(CFG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
  return abs;
}

function toggleAgent(id, action) {
  const agent = AGENTS.find((a) => a.id === id);
  if (!agent) throw new Error(`未知 agent：${id}`);
  const root = workspaceRoot();
  if (action === 'connect') {
    if (!root) throw new Error('还没有选定事件库目录，先选目录再接入');
    agent.connect(root);
    return { id, connected: true };
  }
  if (action === 'disconnect') {
    agent.disconnect();
    return { id, connected: false };
  }
  throw new Error(`未知操作：${action}`);
}

/* -------------------------------------------------------------- 合并事件 */

const MARK_EV = ['<!-- AUTO:SUBEVENTS -->', '<!-- /AUTO:SUBEVENTS -->'];
const MARK_ROOT = ['<!-- AUTO:EVENTS -->', '<!-- /AUTO:EVENTS -->'];

function slugify(s) {
  return String(s)
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 60);
}

/** 改 frontmatter 的若干字段（没有就新建页面头） */
function setFm(text, fields) {
  if (!text.startsWith('---\n')) {
    return `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n${text}`;
  }
  const end = text.indexOf('\n---', 4);
  if (end < 0) return text;
  const lines = text.slice(4, end).split('\n');
  const rest = text.slice(end + 4);
  for (const [k, v] of Object.entries(fields)) {
    const i = lines.findIndex((l) => l.trim().startsWith(`${k}:`));
    if (i >= 0) lines[i] = `${k}: ${v}`;
    else lines.push(`${k}: ${v}`);
  }
  return `---\n${lines.join('\n')}\n---${rest}`;
}

function writeAutoBlock(file, mark, content) {
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const [open, close] = mark;
  const block = `${open}\n\n${content}\n\n${close}`;
  if (text.includes(open) && text.includes(close)) {
    const a = text.indexOf(open);
    const b = text.indexOf(close) + close.length;
    text = text.slice(0, a) + block + text.slice(b);
  } else {
    text = `${text.replace(/\s*$/, '')}\n\n${block}\n`;
  }
  fs.writeFileSync(file, text, 'utf8');
}

/** 列出事件（含目录与子事件文件），供合并使用 */
function listEventRecords(root) {
  const eventsDir = path.join(root, '事件');
  let entries = [];
  try {
    entries = fs.readdirSync(eventsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
    .map((d) => {
      const dir = path.join(eventsDir, d.name);
      const pages = readPages(path.join(dir, 'wiki'));
      const ev = pages.find((p) => p.fm.type === 'event');
      return {
        id: d.name,
        dir,
        title: ev?.fm.title || d.name,
        status: ev?.fm.status || '未闭环',
        eventPage: ev ? ev.id : null,
        pages,
      };
    });
}

function syncEventIndex(record) {
  const subs = record.pages.filter((p) => p.fm.type === 'subevent');
  const rows = subs
    .filter((p) => p.fm.status !== '已合并')
    .map((p, i) => `| ${i + 1} | [${String(p.fm.title || p.id).replace(/^子事件\s*·\s*/, '')}](./wiki/${p.id}.md) | ${String(p.fm.outcome || '').replace(/\|/g, '/')} | ${p.fm.status || ''} |`);
  writeAutoBlock(
    path.join(record.dir, 'index.md'),
    MARK_EV,
    subs.length ? ['| # | 子事件 | 产出 | 状态 |', '|---|---|---|---|', ...rows].join('\n') : '（暂无子事件）',
  );
}

function syncRootIndex(root) {
  const all = listEventRecords(root);
  const rows = all.map((e, i) => {
    const subs = e.pages.filter((p) => p.fm.type === 'subevent' && p.fm.status !== '已合并').length;
    return `| ${i + 1} | [${e.title}](./事件/${e.id}/index.md) | ${e.status} | ${subs} | \`${e.id}\` |`;
  });
  writeAutoBlock(
    path.join(root, 'index.md'),
    MARK_ROOT,
    all.length ? ['| # | 事件 | 状态 | 子事件 | 目录 |', '|---|---|---|---|---|', ...rows].join('\n') : '（暂无事件）',
  );
}

/**
 * 合并：把 source 的子事件并进 target。
 * 只做加法 —— 目标新增页面，源目录原样保留，只把源事件标记成「已合并」。
 */
function mergeEvents(sourceKey, targetKey) {
  const root = workspaceRoot();
  if (!root) throw new Error('还没有选定事件库目录');
  if (!sourceKey || !targetKey) throw new Error('缺少 source / target');
  if (sourceKey === targetKey) throw new Error('不能把事件合并到它自己');

  const all = listEventRecords(root);
  const source = all.find((e) => e.id === sourceKey || e.title === sourceKey);
  const target = all.find((e) => e.id === targetKey || e.title === targetKey);
  if (!source) throw new Error(`找不到源事件：${sourceKey}`);
  if (!target) throw new Error(`找不到目标事件：${targetKey}`);

  const subPages = source.pages.filter((p) => p.fm.type === 'subevent');
  const tag = slugify(source.title);
  const moved = [];

  for (const p of subPages) {
    const raw = fs.readFileSync(p.file, 'utf8');
    const title = String(p.fm.title || p.id).replace(/^子事件\s*·\s*/, '');
    let text = setFm(raw, {
      title: `子事件 · ${title}`,
      parent: target.id,
      origin: source.id,
      updated: new Date().toISOString().slice(0, 10),
    });
    text += `\n\n## 合并来源\n\n- 原事件：${source.title}（\`${source.id}\`）\n- 合并时间：${new Date().toISOString().slice(0, 16).replace('T', ' ')}\n`;

    const base = `合并-${tag}-${p.id}`.slice(0, 120);
    let file = `${base}.md`;
    let n = 2;
    while (fs.existsSync(path.join(target.dir, 'wiki', file))) {
      file = `${base}-${n}.md`;
      n += 1;
    }
    fs.writeFileSync(path.join(target.dir, 'wiki', file), text, 'utf8');
    moved.push(file);
  }

  // 目标下留一条合并记录（已合并状态，不进索引表）
  const recordFile = `合并记录-${tag}.md`.slice(0, 120);
  const recordPath = path.join(target.dir, 'wiki', recordFile);
  if (!fs.existsSync(recordPath)) {
    fs.writeFileSync(
      recordPath,
      [
        '---',
        `title: 子事件 · 合并自 ${source.title}`,
        'type: subevent',
        `parent: ${target.id}`,
        `origin: ${source.id}`,
        `created: ${new Date().toISOString().slice(0, 10)}`,
        `updated: ${new Date().toISOString().slice(0, 10)}`,
        'status: 已合并',
        `outcome: 并入 ${moved.length} 个子事件，源事件保留归档`,
        '---',
        '',
        `# 合并自「${source.title}」`,
        '',
        `- 源事件：\`${source.id}\``,
        `- 并入子事件：${moved.length} 个`,
        `- 时间：${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
        '',
        '源事件的目录与页面均未删除，只标记为「已合并」。',
        '',
      ].join('\n'),
      'utf8',
    );
  }

  // 源事件标记为已合并（目录保留）
  if (source.eventPage) {
    const fp = path.join(source.dir, 'wiki', `${source.eventPage}.md`);
    if (fs.existsSync(fp)) {
      let text = fs.readFileSync(fp, 'utf8');
      text = setFm(text, {
        status: '已合并',
        mergedInto: target.id,
        updated: new Date().toISOString().slice(0, 10),
      });
      text += `\n\n## 合并去向\n\n- 已并入：${target.title}（\`${target.id}\`）\n- 时间：${new Date().toISOString().slice(0, 16).replace('T', ' ')}\n`;
      fs.writeFileSync(fp, text, 'utf8');
    }
  }

  // 重建索引
  syncEventIndex(listEventRecords(root).find((e) => e.id === source.id));
  syncEventIndex(listEventRecords(root).find((e) => e.id === target.id));
  syncRootIndex(root);

  // 路由日志（与 event-wiki-mcp 共用一个文件，便于追溯）
  try {
    const routerPath = path.join(root, '_router.jsonl');
    const n = fs.existsSync(routerPath) ? fs.readFileSync(routerPath, 'utf8').split('\n').filter(Boolean).length + 1 : 1;
    fs.appendFileSync(
      routerPath,
      `${JSON.stringify({
        id: `r-${String(n).padStart(4, '0')}`,
        ts: new Date().toISOString().slice(0, 16).replace('T', ' '),
        action: 'merge',
        from: source.id,
        target: target.id,
        moved: moved.length,
      })}\n`,
      'utf8',
    );
  } catch {
    /* 日志失败不影响合并结果 */
  }

  return { from: source.id, into: target.id, moved: moved.length };
}

/* -------------------------------------------------------------- 合并事件 */

function git(root, args, timeout = 60000) {
  return new Promise((resolve) => {
    execFile(
      'git',
      args,
      { cwd: root, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) =>
        resolve({
          ok: !err,
          stdout: String(stdout || '').trim(),
          stderr: String(stderr || '').trim() || (err ? String(err.message) : ''),
        }),
    );
  });
}

async function gitStatus() {
  const root = workspaceRoot();
  if (!root) return { ok: false, reason: '还没有选定事件库目录' };

  const inside = await git(root, ['rev-parse', '--is-inside-work-tree']);
  const isRepo = inside.ok && inside.stdout === 'true';
  if (!isRepo) return { ok: true, workspace: root, isRepo: false, remote: '', branch: '', dirty: 0, ahead: 0, behind: 0 };

  const [remote, branch, status, log] = await Promise.all([
    git(root, ['remote', 'get-url', 'origin']),
    git(root, ['branch', '--show-current']),
    git(root, ['status', '--porcelain']),
    git(root, ['log', '-1', '--pretty=%h %s (%cr)']),
  ]);
  const br = branch.stdout || 'main';
  let ahead = 0;
  let behind = 0;
  const counts = await git(root, ['rev-list', '--left-right', '--count', `origin/${br}...HEAD`]);
  if (counts.ok) {
    const [l, r] = counts.stdout.split(/\s+/).map(Number);
    behind = Number.isFinite(l) ? l : 0;
    ahead = Number.isFinite(r) ? r : 0;
  }
  return {
    ok: true,
    workspace: root,
    isRepo: true,
    remote: remote.ok ? remote.stdout : '',
    branch: br,
    dirty: status.ok ? status.stdout.split('\n').filter(Boolean).length : 0,
    ahead,
    behind,
    lastCommit: log.ok ? log.stdout : '',
  };
}

async function gitAction(action, payload) {
  const root = workspaceRoot();
  if (!root) throw new Error('还没有选定事件库目录');

  if (action === 'set-remote') {
    const url = String(payload.url || '').trim();
    if (!/^(https:\/\/|git@)/.test(url)) throw new Error('仓库地址必须以 https:// 或 git@ 开头');
    const inside = await git(root, ['rev-parse', '--is-inside-work-tree']);
    if (!(inside.ok && inside.stdout === 'true')) {
      const init = await git(root, ['init']);
      if (!init.ok) throw new Error(`git init 失败：${init.stderr}`);
    }
    const hasOrigin = await git(root, ['remote', 'get-url', 'origin']);
    const cmd = hasOrigin.ok ? ['remote', 'set-url', 'origin', url] : ['remote', 'add', 'origin', url];
    const r = await git(root, cmd);
    if (!r.ok) throw new Error(`设置远端失败：${r.stderr}`);
    return { url };
  }

  if (action === 'pull') {
    const r = await git(root, ['pull', '--rebase', '--autostash']);
    if (!r.ok) throw new Error(`拉取失败（可能有冲突，需要人工处理）：${r.stderr}`);
    return { output: r.stdout };
  }

  if (action === 'push') {
    const add = await git(root, ['add', '-A']);
    if (!add.ok) throw new Error(`git add 失败：${add.stderr}`);
    const staged = await git(root, ['diff', '--cached', '--name-only']);
    let committed = false;
    if (staged.ok && staged.stdout.trim() !== '') {
      const message = String(payload.message || '').trim() || `event-wiki: 更新 ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      const c = await git(root, ['commit', '-m', message]);
      if (!c.ok) throw new Error(`提交失败：${c.stderr}`);
      committed = true;
    }
    const p = await git(root, ['push', '-u', 'origin', 'HEAD']);
    if (!p.ok) throw new Error(`推送失败：${p.stderr}`);
    return { committed, output: p.stdout || p.stderr };
  }

  throw new Error(`未知 git 操作：${action}`);
}

/* ------------------------------------------------------------- 收集对话 */

const INBOX_DIR = (root) => path.join(root, '_inbox');

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function clip(text, max = 4000) {
  const s = String(text || '').trim();
  return s.length > max ? `${s.slice(0, max)}\n…（后略）` : s;
}

function writeInbox(source, body, stats) {
  const root = workspaceRoot();
  const dir = INBOX_DIR(root);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${stamp()}-${source}.md`;
  const file = path.join(dir, name);
  const head = [
    '---',
    `source: ${source}`,
    `collected: ${new Date().toISOString()}`,
    'status: unprocessed',
    `sessions: ${stats.sessions}`,
    `messages: ${stats.messages}`,
    '---',
    '',
    `# 收件箱 · ${source}`,
    '',
    '> 从对话记录自动抓取。原文不截断结论、不改写；请据此建立/补充事件与子事件。',
    '',
  ].join('\n');
  fs.writeFileSync(file, `${head}\n${body}\n`, 'utf8');
  return name;
}

/** opencode：sqlite（session_v2 / session_message / session_part） */
function collectOpencode(since) {
  const dbPath = path.join(os.homedir(), '.local', 'share', 'opencode', 'opencode.db');
  if (!fs.existsSync(dbPath)) return null;
  const db = new DatabaseSync(dbPath, { readOnly: true });
  let sessions = [];
  try {
    sessions = db
      .prepare('select id,title,directory,time_created from session_v2 where time_created > ? order by time_created asc')
      .all(since);
  } catch {
    return null;
  }
  if (!sessions.length) return { sessions: 0, messages: 0, body: '' };

  const textOf = (raw) => {
    let d;
    try {
      d = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      return '';
    }
    if (d?.metadata?.displayText) return String(d.metadata.displayText);
    if (typeof d?.text === 'string') return d.text;
    if (Array.isArray(d?.content)) return d.content.filter((p) => p?.type === 'text' && p.text).map((p) => p.text).join('\n');
    return '';
  };
  const partText = (mid) => {
    try {
      return db
        .prepare('select type,data from session_part where message_id=? order by ordinal asc')
        .all(mid)
        .filter((p) => p.type === 'text')
        .map((p) => {
          try {
            return JSON.parse(p.data).text || '';
          } catch {
            return '';
          }
        })
        .join('\n');
    } catch {
      return '';
    }
  };
  const ts = (ms) => new Date(Number(ms)).toISOString().slice(0, 16).replace('T', ' ');

  const out = [];
  let messages = 0;
  for (const s of sessions.slice(-40)) {
    const msgs = db
      .prepare("select id,type,data,time_created from session_message where session_id=? and type in ('user','assistant') order by seq asc")
      .all(s.id);
    const picked = [];
    for (const m of msgs) {
      if (Number(m.time_created) <= since) continue;
      let t = textOf(m.data);
      if (!t && m.type === 'assistant') t = partText(m.id);
      t = clip(t, 2000);
      if (t.length < 2) continue;
      picked.push(`### [${ts(m.time_created)}] ${m.type === 'user' ? '用户' : '助手'}\n\n${t}`);
      if (picked.length >= 60) break;
    }
    if (!picked.length) continue;
    messages += picked.length;
    out.push(`\n---\n\n## 会话：${s.title || s.id}\n\n目录：${s.directory || '-'} · ${picked.length} 条\n\n${picked.join('\n\n')}`);
  }
  return { sessions: out.length, messages, body: out.join('\n') };
}

/** Claude Code：~/.claude/projects/**\/*.jsonl */
function collectClaude(since) {
  const root = path.join(os.homedir(), '.claude', 'projects');
  if (!fs.existsSync(root)) return null;
  const files = [];
  const walk = (p) => {
    let entries = [];
    try {
      entries = fs.readdirSync(p, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const q = path.join(p, e.name);
      if (e.isDirectory()) walk(q);
      else if (e.name.endsWith('.jsonl')) files.push(q);
    }
  };
  walk(root);

  const out = [];
  let messages = 0;
  for (const file of files.slice(0, 40)) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const picked = [];
    for (const line of text.split('\n')) {
      if (!line) continue;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        continue;
      }
      const when = Number(o.timestamp) || Date.parse(o.timestamp) || 0;
      if (when && when <= since) continue;
      let body = '';
      if (typeof o.content === 'string') body = o.content;
      else if (o.message && Array.isArray(o.message.content)) {
        body = o.message.content.filter((b) => b && b.type === 'text' && b.text).map((b) => b.text).join('\n');
      } else if (o.message && typeof o.message.content === 'string') body = o.message.content;
      body = clip(body, 2000);
      if (body.length < 2) continue;
      const role = o.type === 'assistant' || o.message?.role === 'assistant' ? '助手' : '用户';
      picked.push(`### [${when ? new Date(when).toISOString().slice(0, 16).replace('T', ' ') : '-'}] ${role}\n\n${body}`);
      if (picked.length >= 60) break;
    }
    if (!picked.length) continue;
    messages += picked.length;
    out.push(`\n---\n\n## 会话文件：${path.basename(file)}\n\n${picked.join('\n\n')}`);
  }
  return { sessions: out.length, messages, body: out.join('\n') };
}

/**
 * DSH 自己的会话：~/.dsh/sessions/**\/session.v4.jsonl.zstd
 * 文件是「多帧 zstd」——Node 的解压器只吃第一帧，所以按魔数切段逐帧解。
 */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

function readZstdFrames(file) {
  const buf = fs.readFileSync(file);
  const offsets = [];
  let i = 0;
  while ((i = buf.indexOf(ZSTD_MAGIC, i)) !== -1) {
    offsets.push(i);
    i += 4;
  }
  if (!offsets.length) return '';
  const parts = [];
  for (let k = 0; k < offsets.length; k++) {
    const start = offsets[k];
    const end = k + 1 < offsets.length ? offsets[k + 1] : buf.length;
    try {
      parts.push(zlib.zstdDecompressSync(buf.subarray(start, end)));
    } catch {
      /* 伪造魔数或损坏帧，跳过 */
    }
  }
  return Buffer.concat(parts).toString('utf8');
}

function collectDsh(since) {
  const root = path.join(os.homedir(), '.dsh', 'sessions');
  if (!fs.existsSync(root)) return null;

  const files = [];
  const walk = (p) => {
    let entries = [];
    try {
      entries = fs.readdirSync(p, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const q = path.join(p, e.name);
      if (e.isDirectory()) walk(q);
      else if (e.name.endsWith('.zstd')) {
        try {
          files.push({ file: q, mtime: fs.statSync(q).mtimeMs });
        } catch {
          /* 读不到就算了 */
        }
      }
    }
  };
  walk(root);
  if (!files.length) return { sessions: 0, messages: 0, body: '' };

  files.sort((a, b) => b.mtime - a.mtime);
  const picked = files.filter((f) => !since || f.mtime >= since).slice(0, 30);
  if (!picked.length) return { sessions: 0, messages: 0, body: '' };

  const textBlocks = (content) =>
    Array.isArray(content)
      ? content.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n')
      : '';
  const ts = (ms) => new Date(Number(ms)).toISOString().slice(0, 16).replace('T', ' ');

  const out = [];
  let messages = 0;
  for (const entry of picked) {
    let text;
    try {
      text = readZstdFrames(entry.file);
    } catch {
      continue;
    }
    if (!text) continue;

    let title = '';
    let cwd = '';
    const turns = [];
    for (const line of text.split('\n')) {
      if (!line) continue;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        continue;
      }
      if (o.type === 'session') {
        cwd = o.cwd || '';
        if (!title) title = path.basename(cwd || '') || o.id || '';
        continue;
      }
      if (o.type === 'session/title' && o.data && o.data.title) {
        title = String(o.data.title);
        continue;
      }
      const when = Number(o.time) || 0;
      if (when && since && when <= since) continue;
      if (o.type === 'user/message') {
        const t = clip(textBlocks(o.data?.content), 2000);
        if (t.length > 1) turns.push(`### [${ts(when)}] 用户\n\n${t}`);
      } else if (o.type === 'assistant/message') {
        const t = clip(textBlocks(o.data?.message?.content), 2000);
        if (t.length > 1) turns.push(`### [${ts(when)}] 助手\n\n${t}`);
      }
      if (turns.length >= 60) break;
    }
    if (!turns.length) continue;
    messages += turns.length;
    out.push(`\n---\n\n## 会话：${title || path.basename(entry.file)}\n\n目录：${cwd || '-'} · ${turns.length} 条\n\n${turns.join('\n\n')}`);
  }
  return { sessions: out.length, messages, body: out.join('\n') };
}

function collectAll(payload) {
  const root = workspaceRoot();
  if (!root) throw new Error('还没有选定事件库目录');
  const cfg = readJson(CFG_PATH);
  const full = Boolean(payload && payload.full);
  const since = full ? 0 : Number(payload && payload.since) || Number(cfg.lastCollectTs) || 0;

  const results = [];
  const skipped = [];
  for (const [source, fn] of [
    ['opencode', collectOpencode],
    ['claude', collectClaude],
    ['dsh', collectDsh],
  ]) {
    let r;
    try {
      r = fn(since);
    } catch (e) {
      skipped.push({ source, reason: e instanceof Error ? e.message : String(e) });
      continue;
    }
    if (r === null) {
      skipped.push({ source, reason: '本机没有这个 agent 的数据目录' });
      continue;
    }
    if (!r.body) {
      results.push({ source, file: '', sessions: 0, messages: 0, empty: true });
      continue;
    }
    const file = writeInbox(source, r.body, r);
    results.push({ source, file, sessions: r.sessions, messages: r.messages });
  }
  skipped.push({ source: 'codex', reason: '会话存在 sqlite，结构未摸清，v1 未支持' });

  cfg.lastCollectTs = Date.now();
  fs.mkdirSync(CFG_DIR, { recursive: true });
  fs.writeFileSync(CFG_PATH, JSON.stringify(cfg, null, 2), 'utf8');

  return { ok: true, since, full, inbox: INBOX_DIR(root), results, skipped };
}

/* ---------------------------------------------------------------- HTTP */

function trusted(req) {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    const host = new URL(origin).host;
    if (host === req.headers.host) return true;
    const loopback = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
    const name = (v) => String(v ?? '').replace(/:\d+$/, '');
    const port = (v) => (String(v ?? '').match(/:(\d+)$/) ?? [])[1] ?? '';
    return loopback.has(name(host)) && loopback.has(name(req.headers.host)) && port(host) === port(req.headers.host);
  } catch {
    return false;
  }
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req, limit = 64 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('请求体过大');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function apply(ctx) {
  ctx.inject(['webServer'], (scoped) => {
    const webServer = scoped.webServer;
    if (webServer === undefined || typeof webServer.register !== 'function') return;

    const guard = (handler) => async (req, res) => {
      if (!trusted(req)) return send(res, 403, { ok: false, reason: 'forbidden' });
      try {
        await handler(req, res);
      } catch (e) {
        send(res, 200, { ok: false, reason: e instanceof Error ? e.message : String(e) });
      }
    };

    const disposeTree = webServer.register({
      kind: 'exact',
      path: ROUTE_TREE,
      handler: guard((req, res) => {
        if (req.method !== 'GET') return send(res, 405, { ok: false, reason: 'GET only' });
        send(res, 200, buildTree());
      }),
    });

    const disposeSettings = webServer.register({
      kind: 'exact',
      path: ROUTE_SETTINGS,
      handler: guard(async (req, res) => {
        if (req.method === 'POST') {
          const body = await readBody(req);
          const saved = saveWorkspace(body.workspace);
          return send(res, 200, { ok: true, workspace: saved, ...readSettings() });
        }
        send(res, 200, readSettings());
      }),
    });

    const disposeAgents = webServer.register({
      kind: 'exact',
      path: ROUTE_AGENTS,
      handler: guard(async (req, res) => {
        if (req.method !== 'POST') return send(res, 405, { ok: false, reason: 'POST only' });
        const body = await readBody(req);
        toggleAgent(String(body.id || ''), String(body.action || ''));
        send(res, 200, { ok: true, agents: agentStatuses() });
      }),
    });

    const disposeGit = webServer.register({
      kind: 'exact',
      path: ROUTE_GIT,
      handler: guard(async (req, res) => {
        if (req.method === 'POST') {
          const body = await readBody(req);
          const result = await gitAction(String(body.action || ''), body);
          return send(res, 200, { ok: true, ...result, status: await gitStatus() });
        }
        send(res, 200, await gitStatus());
      }),
    });

    const disposeCollect = webServer.register({
      kind: 'exact',
      path: ROUTE_COLLECT,
      handler: guard(async (req, res) => {
        if (req.method !== 'POST') return send(res, 405, { ok: false, reason: 'POST only' });
        const body = await readBody(req);
        send(res, 200, collectAll(body));
      }),
    });

    const disposeMerge = webServer.register({
      kind: 'exact',
      path: ROUTE_MERGE,
      handler: guard(async (req, res) => {
        if (req.method !== 'POST') return send(res, 405, { ok: false, reason: 'POST only' });
        const body = await readBody(req);
        send(res, 200, { ok: true, ...mergeEvents(String(body.source || ''), String(body.target || '')) });
      }),
    });

    scoped.effect(
      () => () => {
        disposeTree();
        disposeSettings();
        disposeAgents();
        disposeGit();
        disposeCollect();
        disposeMerge();
      },
      'event-wiki-panel.routes',
    );
  });
}
