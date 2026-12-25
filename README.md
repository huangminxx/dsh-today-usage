# dsh-today-usage

DeepSeek Harness（DSH）插件：在 Web 侧边栏以汉字化单位（万/亿，两位小数）展示今日大模型 token 用量，并可展开查看按模型细分。

**English summary:** A DeepSeek Harness plugin that shows today's LLM token usage in the Web sidebar using Chinese magnitude units (万/亿), with a per-model breakdown. Usage is recorded locally from live session events; the plugin sends no data over the network.

## 功能

- 今日总量大字展示：如 `约 1.15 亿 tokens`；1 万以下显示原数，1 万～1 亿用「万」，1 亿以上用「亿」，保留两位小数并去掉尾零
- 点击卡片展开/收起按模型细分，按 token 数降序；超过 8 个模型时折叠为「其余 N 个模型」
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

安装后重新启动 DSH，在 Web 界面侧边栏底部即可看到「今日 AI 用量」卡片。卡片挂载在 `sidebar.footer.action` 槽位，点击卡片展开模型明细。

## 数据与隐私

- 账本路径：`$DSH_HOME/dsh-today-usage/usage-ledger.json`
- 账本结构：`{ version: 1, days: { 'YYYY-MM-DD': { provider: { model: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens, calls, cost } } } } }`
- 统计口径：总量 = input + cacheRead + cacheWrite + output（不含 reasoning）
- 只记录插件运行期间收到的实时会话事件，不回填历史会话；provider / model 来自 `request/header` / `request/context`，若这些事件发生在插件启动前，则回退读取会话当前的请求状态
- 保留 180 天，过旧日期在加载或新事件到达时清理
- 写盘方式：3 秒防抖 + 临时文件 `fsync` + `rename` 原子替换
- 插件不发起外部网络请求，也不包含遥测；Host 面只注册只读路由 `GET /api/dsh-today-usage/today.json`，且只允许本机回环访问
- 关闭 / 卸载插件后不再记录新事件，已有账本文件保留在本地

## 空态与错误

| 情形 | 表现 |
|---|---|
| 今天无记录 | 今天还没有模型调用记录 |
| 账本损坏 | 用量数据读取失败（下一次真实调用记录到达后自动恢复；损坏的文件不会被空账本覆盖） |
| 刷新失败 | 保留上次数据 + 「刷新失败」角标 |

## 开发

无需构建、无第三方运行时依赖。

```sh
npm test        # node:test，共 20 项
npm pack --dry-run
```

## 变更记录

见 [CHANGELOG.md](./CHANGELOG.md)。

## License

MIT，见 [LICENSE](./LICENSE)。
