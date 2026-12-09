# deepseek-harness (dawalixi1980)

本仓库存放 DeepSeek Harness 相关的独立插件/工具。

每个目录都是一个可以独立安装的 DSH 插件或技能包，各自有 README 说明细节。

## 内容

| 目录 | 说明 |
|---|---|
| [`dsh-skill-url/`](dsh-skill-url/README.md) | **从网址装技能**：粘贴一个 GitHub 网址，自动递归找出仓库里所有 `SKILL.md`，在设置面板里逐个安装 / 卸载，并可保存常用仓库网址。零第三方依赖，含预构建 `lib/` 与 bundle 补丁层。README 里记录了 DSH 插件开发的 **6 个致命坑**（TDZ、codec 形状、slot props、挂载护栏、方法名禁用名单、host/client 版本错位）与两个从 `app.asar` 抠真实校验源码的回归测试。 |
| [`dsh-plugin-url/`](dsh-plugin-url/README.md) | **从网址装插件**：社区搜索、快速发现与后台安装任务，安装进度就地显示在点击处，支持取消。安装走官方 `pluginManager.installBundle`（tarball 形式），失败由管理器自己回滚 `package.json` / `pnpm-lock.yaml`。 |
| [`dsh-lexiang/`](dsh-lexiang/README.md) | **乐享知识库面板**：在 DSH 设置里浏览乐享知识库与目录树、读正文、关键词/语义检索、**上传整个文件夹**（保留子目录层级，单文件不设大小上限）、新建/重命名/删除条目。**凭证由使用者在界面上自填**（存本机 ~/.dsh，不进仓库）。host 端直连乐享 MCP（JSON-RPC over SSE），零第三方依赖。也修掉了一批 Electron 里静默失效的交互（`window.prompt/confirm` 恒返回 null/false 导致按钮全哑）。 |
| [`dsh-restart/`](dsh-restart/README.md) | **一键重启 DSH**：侧栏底部一个按钮，关掉应用并重新打开。因为 host 进程拿不到 `app.relaunch()`、也没有给第三方的重启 IPC，只能另起一个脱离进程组的帮手来杀进程并重新拉起可执行文件（用 `wscript` 当跳板）。 |
| [`dsh-chat-background/`](dsh-chat-background/README.md) | 聊天背景插件：在 Web GUI 设置中选择本地图片作为聊天窗口背景。独立分发的 bundle，含预构建 `lib/` 和 `dsh.bundle` 补丁层，可通过 `dsh plugin add` 安装。 |
| [`dsh-ogodingyue/`](dsh-ogodingyue/README.md) | **OpenCode Go 用量常驻条**（黑白配色版）：输入框下方常驻显示套餐余量（滚动 5 小时 / 周 / 月）与重置倒计时，并按模型统计 token 消耗与花费。数据源是官方 `https://opencode.ai/zen/go/v1/usage` + DSH 会话日志，零外部依赖。fork 自 `OK-wx/dsh-ocgo-lite`，**只改配色** —— 去掉全部品牌色改为纯灰阶、不跟主题、去掉字重与光晕。 |
| [`dsh-event-wiki/`](dsh-event-wiki/README.md) | **事件中心经验库接进 DSH**：把本地零依赖的 `event-wiki-mcp` 服务以 stdio 接进 DSH，模型直接拿到 6 个工具 —— 事件树、唯一写入入口、检索、把对话原文导出到事件 `raw/`、读事件里沉淀的技能、按记录 id 撤销。库路径不写死（`EVENT_WIKI_ROOT` → `~/.event-wiki/config.json`），写入只追加所以可撤销。配套服务端在 `renmeatten` 仓库。 |
| [`dsh-event-wiki-panel/`](dsh-event-wiki-panel/README.md) | **左侧事件树面板**：只读事件树（状态圆点 / 子事件 / 产出）、库路径切换、**一键把 MCP 接入 OpenCode / Claude Code / Codex / Gemini**（写前备份、断开只删自己那条）、GitHub 连接 / 拉取 / 上传三键、**扫描本机 OpenCode / Claude Code / DSH 对话**落到 `_inbox/` 交给 agent 总结（`.gitignore` 已排除）、**拖动卡片合并事件**（加法合并，源事件原样保留，可反悔）。DSH 会话是「多帧 zstd」，这里按帧魔数逐帧解压再拼接。 |
| [`dsh-im/`](dsh-im/README.md) | **把 IM 平台接到 DSH**：钉钉 / 飞书 / Lark / 微信 / 企业微信 / QQ / Slack / Telegram / Discord / WhatsApp / iMessage / Matrix 共 12 个渠道。在手机上给本机 DSH 下任务、读回复、回答选择题、**批准或拒绝工具执行**。每个机器人**独立**配工作区 / 模型 / 思考强度 / Agent Preset / 访问白名单，**同一渠道可接多个机器人**（各自扫码）。微信走腾讯官方 **iLink（ClawBot）** 协议。⚠️ **这是 [xmanrui/dsh-im](https://github.com/xmanrui/dsh-im) 的镜像**（MIT，上游约 1.8k★），**不会自动跟上游更新**。 |
| `[lexiang/](lexiang/)` | 腾讯乐享官方 MCP 技能包（@lexiang/skills v1.1.2，MIT），6 个 skill：配置向导 / 搜索阅读 / 文档写入 / Block 编辑 / 文件上传 / 外部数据源导入。 |
| [`.agents/skills/harnessmaker/`](.agents/skills/harnessmaker/SKILL.md) | 插件开发 skill：完整开发/分发/安装/验证框架，含实测踩坑（tarball vs git/link 安装、Web 白名单 `settings-not-exposed`、运行时验证清单）。 |


## 关于这些插件

分两类：

**① 本仓库自己写的** —— 为自用而写，所以：

- **不含遥测**，不向外发数据；
- 凭证一律**不进仓库**，由使用者在本机界面上填；
- 每个插件的 README 都记录了**实测踩到的坑**，以及当时是怎么定位的 —— 这部分往往比功能本身更有参考价值。

**② 第三方项目的镜像**（表格里标了 ⚠️）—— 是上游代码的原样副本，**不跟上游更新**：

- 想拿最新修复 → 从 npm 装，例如 `dsh plugin --profile <profile> add @xmanrui/dsh-im`
- 想保留自己的改动又能同步 → 直接在 GitHub 上 **fork 上游**，别放这里
- 上游许可证与署名保留在各自目录的 `LICENSE` / `THIRD_PARTY_NOTICES.md` 里
