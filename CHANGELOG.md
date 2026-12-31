# Changelog

## 0.3.0 (2026-12-31)

- **缓存数量展示（第二期）**：顶部今日总量与每个模型行改为 `总量/缓存`（缓存 = 缓存读 + 缓存写）；缓存为 0 时只显示总量。
- **折叠行聚合**：「其余 N 个模型」行同样聚合缓存量并显示 `A/B`。
- **图例与紧凑格式**：展开明细时在列表上方右对齐显示「总量 / 缓存」（英文 `total / cache`）；紧凑格式去掉「约」，A/B 同色，不使用「缓存命中」文案。
- **聚合与测试**：`ledger.js` 的 `summarizeToday` 新增每行 `cacheTokens`、`totalCache`、`restCacheTokens`；补充聚合与格式化测试。
- 账本结构不变，历史数据无需迁移。

## 0.2.1 (2026-12-29)

- **修复局域网访问 403**：路由从 `auth: 'anonymous'` + 手写 loopback 判断改为 DSH 路由准入 `auth: 'required'`。用 `--host <局域网 IP>` 启动 DSH 时，`req.socket.remoteAddress` 是绑定地址而不是回环，原判断会把每次轮询 403 掉，卡片显示「刷新失败」。
- `engines.dsh` 移到 `package.json` 顶层 `engines.dsh`（此前误放在 `dsh.engines.dsh`，DSH 自身安装检查读不到）。

## 0.2.0 (2026-12-24)

- **自有账本**：新增 `recorder.js`（`UsageRecorder`），监听 `session/event` 自行把 `assistant/message` 的 usage 累加并写入 `$DSH_HOME/dsh-today-usage/usage-ledger.json`；不再读取 `@linxin666/dsh-usage` 的账本。
- **一次性迁移**：自有账本不存在时，从 `$DSH_HOME/dsh-usage/usage-ledger.json` 导入已有数据一次；之后只读写自己的账本。
- **路由回退**：若会话的 `request/header` / `request/context` 发生在插件启动前，回退读取 `session.requestContext()` 或 `session.requestHeader().config` 获取 provider/model。
- **健壮性**：3 秒防抖、串行 flush、临时文件 `fsync` + `rename` 原子写盘、180 天保留；账本损坏时不覆盖原文件，等下一次真实调用记录后恢复。
- **Client**：移除「需安装用量统计插件」提示；保留 footer 动作行条件性纵向堆叠规则，避免被同槽位的全宽按钮挤占。
- **测试**：`ledger.js` 补齐 fold/deserialize/prune 纯函数，新增 `tests/recorder.test.js`；测试总数 20/20 通过。
- **打包**：`package.json` 的 `files` 加入 `recorder.js`。

## 0.1.0 (2026-12-24)

- 最初版本：按实施计划实现 DSH 双面 bundle（Host 路由 + Client 侧边栏卡片）。
- `formatTokensCn` 汉字化数量级（<1 万原数、万、亿，两位小数、尾零省略、进位亿）。
- `summarizeToday` 账本聚合（不含 reasoningTokens，8 行封顶 + 其余聚合）。
- 卡片挂载 `sidebar.footer.action`，60 秒轮询 + 点击展开/刷新、空态与错误态。
- locale 元数据 `meta.title` / `meta.description`、`icon.svg`、MIT LICENSE 与 README。
