# dsh-today-usage

DeepSeek Harness（DSH）插件：在 Web 侧边栏以汉字化单位（万/亿，两位小数）展示今日大模型 token 总量与缓存用量，并可展开查看按模型细分。

**English summary:** A DeepSeek Harness plugin that shows today's LLM token total and cache usage in the Web sidebar using Chinese magnitude units (万/亿), with a per-model breakdown. Usage is recorded locally from live session events; the plugin sends no data over the network.

![侧边栏中的「今日 AI 用量」卡片：标题、今日总量/缓存和展开后的按模型明细](./docs/sidebar-card.png)

*截图为卡片展开状态（示例数据）。*

## 功能

- 顶部今日总量按 `总量/缓存` 展示：如 `1.15亿/2944.26万 tokens`；缓存为 0 时只显示总量
- 点击卡片展开/收起按模型明细，每行显示 `总量/缓存`；展开时列表上方显示图例「总量 / 缓存」，按总量降序；超过 8 个模型时折叠为「其余 N 个模型」，该行同样显示 `总量/缓存`
- 数量级规则：1 万以下显示原数，1 万～1 亿用「万」，1 亿以上用「亿」，保留两位小数并去掉尾零；紧凑格式不加「约」
- 每 60 秒自动刷新，点击卡片立即刷新；刷新失败时保留上次数据并显示「刷新失败」角标
- 自带本地用量账本，不依赖其他插件：监听 DSH `session/event`，把每次 `assistant/message` 的 usage 按本地日期 / provider / model 累加
- 首次启动时若自己的账本不存在，会一次性从旧版 `dsh-usage` 账本 `$DSH_HOME/dsh-usage/usage-ledger.json` 导入已有数据；之后只读写自己的账本

## 环境要求

- DeepSeek Harness `>=0.3.0-rc.2`
- Node.js `^24.22.3 || >=26.13.1`（与 DSH 一致）

## 安装

安装到启动 Web 界面时使用的 profile：

```sh
# 从 GitHub 安装（可在仓库地址后加 #<commit> 固定版本）
dsh plugin --profile <profile> add github:huangminxx/dsh-today-usage

# 从 npm 安装（npm 发布后可用）
dsh plugin --profile <profile> add dsh-today-usage

# 从本地目录安装（在仓库上一级目录执行）
dsh plugin --profile <profile> add ./dsh-today-usage
```

安装后重新启动 DSH，在 Web 界面侧边栏底部即可看到「今日 AI 用量」卡片。点击卡片展开模型明细；卡片挂载在 `sidebar.footer.action` 槽位。

## 数据与隐私

- 账本路径：`$DSH_HOME/dsh-today-usage/usage-ledger.json`
- 账本结构：`{ version: 1, days: { 'YYYY-MM-DD': { provider: { model: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens, calls, cost } } } } }`
- 统计口径：总量（A）= input + cacheRead + cacheWrite + output（不含 reasoning）；缓存（B）= cacheRead + cacheWrite；展示为 `A/B`，B 为 0 时只显示 A
- 明细按 `provider + model` 聚合；卡片每行只显示模型名，provider 见悬停提示，同名模型来自不同 provider 时会显示为两行
- 只记录插件运行期间收到的实时会话事件，不回填历史会话；provider / model 来自 `request/header` / `request/context`，若这些事件发生在插件启动前，则回退读取会话当前的请求状态
- 日期按本机时区划分；账本保留 180 天，过旧日期在加载或新事件到达时清理
- 写盘方式：3 秒防抖 + 临时文件 `fsync` + `rename` 原子替换
- 插件不发起外部网络请求，也不包含遥测；Host 面只注册只读路由 `GET /api/dsh-today-usage/today.json`，走 DSH 路由准入（`auth: 'required'`），只有通过 DSH 会话认证的页面可访问
- 关闭 / 卸载插件后不再记录新事件，已有账本文件保留在本地

## 空态与错误

| 情形 | 表现 |
|---|---|
| 今天无记录 | 今天还没有模型调用记录 |
| 账本损坏 | 用量数据读取失败（下一次真实调用记录到达后自动恢复；损坏的文件不会被空账本覆盖） |
| 刷新失败 | 保留上次数据 + 「刷新失败」角标 |

## 常见问题

### 安装后看不到卡片？

- 确认安装到了启动 Web 界面时使用的 profile，并在 Plugins → Installed 中确认插件已启用；
- 重启 DSH 后再打开 Web 界面；
- 确认 DSH 版本满足 `>=0.3.0-rc.2`；
- 侧边栏处于折叠或过窄布局时卡片会隐藏，展开侧边栏后可见。

### 为什么今天没有数据？

- 插件只统计运行期间收到的 `assistant/message` 事件；安装或启用之前的调用不会回填；
- 需要至少完成一次带 usage 的模型调用；
- 首次启用且自己还没有账本时，会尝试导入旧版 `dsh-usage` 账本；如果没有旧账本，从空账本开始。

### 为什么显示「用量数据读取失败」？

账本 JSON 损坏或结构非法时出现。下一次真实调用记录到达后，插件会用新数据重写账本并自动恢复。若想保留损坏文件，请先备份 `$DSH_HOME/dsh-today-usage/usage-ledger.json`。

### 为什么显示「刷新失败」？

Host 路由无响应或超时会显示该角标，并保留上次数据。只读路由走 DSH 路由准入，需要用已登录 DSH 的页面访问；用 `--host` 绑定局域网地址访问 DSH Web 时同样可用。

### 如何清空本地用量数据？

关闭 DSH 后删除 `$DSH_HOME/dsh-today-usage/usage-ledger.json`。如果仍保留旧版 `$DSH_HOME/dsh-usage/usage-ledger.json`，下次启动会再次从旧账本导入；不需要旧数据时请一并移走。

## 已知限制

- 仅记录插件运行期间的实时事件，不回填历史会话
- 仅支持 Web 界面的侧边栏槽位；窄布局下卡片不渲染
- 只读 API 走 DSH 路由准入（`auth: 'required'`）；需已通过 DSH 会话认证的页面访问，用 `--host` 绑定局域网地址时也能用
- 当前只展示 token 用量与缓存用量，不展示缓存命中率或费用；新记录的 `cost` 固定为 0（从旧账本导入的数据会保留原值）
- 模型明细最多展示 8 行，其余合并为「其余 N 个模型」

## 开发

无需构建、无第三方运行时依赖。测试使用 Node 内置 `node:test`，覆盖格式化、账本聚合与清理、事件记录与写盘、旧账本迁移和损坏恢复。

```sh
npm test
npm pack --dry-run
```

问题或建议请通过 [Issues](https://github.com/huangminxx/dsh-today-usage/issues) 反馈；提交 PR 前请先运行 `npm test`。

## 变更记录

见 [CHANGELOG.md](./CHANGELOG.md)。

## License

MIT，见 [LICENSE](./LICENSE)。
