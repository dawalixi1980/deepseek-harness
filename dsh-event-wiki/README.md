# dsh-event-wiki

把一个本地的「事件中心经验库」MCP 服务接进 DeepSeek Harness，让智能体直接读写你自己的经验库：事件树、子事件、结果签收，以及从过往工作里沉淀下来的技能。

本目录**只是连接层**（一个配置型 bundle，无构建、无依赖）。服务本体是零依赖的 Node 程序 `event-wiki-mcp`，走 stdio 通信；它单独放在 `renmeatten` 仓库里（`server.mjs` / `core.mjs` / `ingest.mjs` / `cli.mjs`）。

```
DSH ──(stdio)──> event-wiki-mcp/server.mjs ──> 经验库目录（事件/*.md + index.md + _router.jsonl）
```

## 安装

1. 先把服务端放到本机某个固定目录（例如 `D:\...\renmeatten`），确认 `node server.mjs` 能起来。
2. 改 `cordis.patch.yml` 里三处本机路径（见下）。
3. 在 DSH 里安装本目录：

```
dsh plugin --profile <profile> add <本目录绝对路径>
```

或者：设置 → 插件 → 添加插件（本地目录）。装完重启 DSH Web 并刷新页面。

`cordis.patch.yml` 需要改的三行：

```yaml
command: '<node 可执行文件的绝对路径>'          # 建议写绝对路径：各 agent 的 PATH 不同
args:
  - '<renmeatten>/server.mjs'                   # 服务端脚本
cwd: '<renmeatten>'                             # 服务端工作目录
```

路径写死后，**移动或删除服务端目录插件会启动失败**（`failOnStartupError: true`，报错直接可见，不会静默）。

## 提供的工具

接入后模型看到 6 个工具，命名 `mcp__eventwiki__<原名>`：

| 工具 | 作用 |
|---|---|
| `bind` | 选择或切换经验库根目录 |
| `write` | 唯一写入入口，按参数自动判断：建事件 / 建子事件 / 追加 / 签收 |
| `show` | 无参看事件树；`query` 按任务检索；`event` 看某事件明细（含 raw 清单） |
| `ingest` | 把某个窗口的完整对话导出到该事件的 `raw/`，作为不截断的细节层 |
| `skill` | 列出事件里沉淀的技能；`read=true` 返回正文 |
| `undo` | 按记录 id 撤销一条写入 |

## 库在哪

插件不写死库路径：优先读环境变量 `EVENT_WIKI_ROOT`，否则读 `~/.event-wiki/config.json` 里的 `workspace`。装好后在 DSH 里调一次 `bind` 就能换库；面板插件（[`dsh-event-wiki-panel`](../dsh-event-wiki-panel/)）改的是同一个 `config.json`，两边共用。

写入只追加：每次写一行 `_router.jsonl`，所以 `undo` 能撤回；`index.md` 的 `AUTO` 区块是生成的，不要手改。

## 实测踩到的坑

- **只支持本机**：stdio 启动本地进程，不能连远程 HTTP MCP。
- **`ingest` 依赖 OpenCode 的库**：从 `~/.local/share/opencode/opencode.db` 读会话记录。没装 OpenCode 时其它 5 个工具正常，`ingest` 报错。
- **技能是启动时快照**：服务启动时扫 `事件/*/skill/*/SKILL.md`，新增技能文件要重连（重载插件或重启 DSH）才出现。
- **签收要人来给**：设计上「签收」表示这事真有结果了，不该让模型自己把事件标成已成。
- **`node` 的路径**：Electron 进程里的 PATH 不一定是你的 PATH，`node` 写成绝对路径最稳。

## 相关

- 服务端代码：`renmeatten`（私有仓库）
- 经验库数据：`shijianwiki`（私有仓库，事件 Markdown 都在这里）
- 左侧事件树面板：[`dsh-event-wiki-panel`](../dsh-event-wiki-panel/)
