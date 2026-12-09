# dsh-event-wiki-panel

左侧边栏的事件库面板：上面是操作条，下面是事件树。配套服务端与连接插件见 [`dsh-event-wiki`](../dsh-event-wiki/)。

## 能力

**① 事件树（只读）**：状态圆点 + 标题 + 状态 +「待办 / 子事件」计数；点开展开子事件与已有产出。颜色：橙 = 未闭环，绿 = 已成，灰 = 其它（如「已废」）。

**② 事件库目录**：操作条第一行的路径框 + [选择] + [保存]，写进 `~/.event-wiki/config.json` 的 `workspace`，与 MCP 服务共用同一个库根。系统目录选择框拿不到时手填永远可用。

**③ 接入其他 agent**：四个开关（绿 = 已接入，橙 = 已接入但路径失效，点「重配」修）：

| agent | 写入位置 |
|---|---|
| OpenCode | `~/.config/opencode/opencode.json` → `mcp.event-wiki` |
| Claude Code | `~/.claude.json` → `mcpServers.event-wiki` |
| Codex | `~/.codex/config.toml` → `[mcp_servers.event-wiki]` |
| Gemini | `~/.gemini/settings.json` → `mcpServers.event-wiki` |

每次写入前备份为 `<文件名>.event-wiki.bak`；断开只删 `event-wiki` 这一条，不动文件里其它内容。

**④ GitHub 三键**：仓库地址 + [连接] / [拉取] / [上传]。连接即设为 `origin`（非仓库先 `git init`）；拉取是 `git pull --rebase --autostash`，冲突不自动解决；上传是 `git add -A` → 有改动自动提交 → `git push -u origin HEAD`。

**⑤ 扫描对话**：[扫描新增] 只抓水位线之后的（时间戳在 `~/.event-wiki/config.json` 的 `lastCollectTs`），[全量扫描] 忽略水位线。结果落成 Markdown 到 `_inbox/`（已在 `.gitignore`）。

| 来源 | 数据位置 | 状态 |
|---|---|---|
| OpenCode | `~/.local/share/opencode/opencode.db` | ✅ |
| Claude Code | `~/.claude/projects/**/*.jsonl` | ✅ |
| DSH | `~/.dsh/sessions/**/session.v4.jsonl.zstd` | ✅ |
| Codex | `~/.codex/*.sqlite` | ❌ 结构未摸清 |

它只负责收集，不负责总结；落完 `_inbox/` 后到聊天里说「处理收件箱」，由 agent 建事件、补子事件 —— 这样总结过程可复查、可撤销。

**⑥ 拖动合并事件**：把事件卡片拖到另一张卡片上，确认后执行合并。合并是**加法**：源事件的子事件复制一份到目标（文件名加 `合并-<源名>-` 前缀），被并入页面改写 `parent` 并追加「合并来源」，目标下留 `合并记录-<源名>.md`，源事件 `status: 已合并` + `mergedInto`，但**目录与页面原样保留**。所以合并可反悔：删掉 `合并-*`、把源状态改回「未闭环」即可。

## 安装

```
dsh plugin --profile <profile> add <本目录绝对路径>
```

本插件依赖服务端脚本的绝对路径，装之前改 `index.js` 里这一行：

```js
const SERVER_PATH = 'D:\\...\\renmeatten\\server.mjs';   // 改成你自己的
```

Node 可执行文件路径优先取环境变量 `EVENT_WIKI_NODE`，没设则从 `PATH` 里找一个可用的。

## 实测踩到的坑

- **DSH 会话文件是「多帧 zstd」**：一个文件套了几千个独立压缩帧，Node 自带解压器只吃第一帧（5MB 文件解出 200 字节就 `Unknown frame descriptor`）。这里按帧魔数 `28 B5 2F FD` 切段、逐帧解压再拼接。实测 5MB 文件切出 3405 帧全部成功，得到 17.5MB 明文、6006 条记录；单次全量 67 会话 / 1765 条消息 / 约 1.3MB，3.2 秒。
- **只找到 4 个 agent 的接入位**，要加得改代码。
- **Codex 的 TOML 是文本级改写**：只按表头定位、不解析整个 TOML，先看备份；格式与官方略有差异（`env` 写成行内表），不认就改成分段表 `[mcp_servers.event-wiki.env]`。
- **不自动刷新**：磁盘变了点「刷新」。
- **上传是自动提交**：一次点击会把工作区所有改动提交并推走，上传前看一眼「N 改动」。
- **面板名固定中文**，不跟界面语言。

## 细节文档

完整操作说明见 [`docs/DETAIL.md`](docs/DETAIL.md)。
