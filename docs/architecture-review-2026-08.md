# Converloop 产品设计与架构审计报告

> 审计时间：2026-08-01
> 审计范围：产品设计完整性、架构安全性、性能表现、可维护性
> 状态：仅分析，未修改代码

> 注：本报告写于 Tauri/Rust 时期。项目此后已迁移到 Electron，文中的 `src-tauri/**` 路径与 Rust 细节仅作历史参考，对应实现现位于 `electron/**`。

---

## 一、产品设计改进建议（PM 视角）

### 1.1 学习循环闭环不完整

**现状**：核心循环「表达→注意→记住→复用」在"注意"环节缺少用户反馈通道。

| 问题 | 影响 | 建议 |
|------|------|------|
| Tutor 纠错无"误判"反馈入口 | 错误 evidence 会永久污染 mastery 状态，FSRS 调度失准 | 在纠错卡片增加「标记误判」→ 写入 evidence override + 反馈日志 |
| 无 AI 回复质量评价 | 无法迭代 conversation agent prompt | 轻量 👍/👎 或可选原因标签，写入 agent_job 审计 |
| 学习数据页无"为什么出现这条"溯源 | 用户信任度低，不敢手动调整 | mastery item 展开时显示最近 3 条 evidence event 的 turn 链接 |

### 1.2 冷启动与留存机制薄弱

- **Onboarding 仅覆盖语言+Provider 设置**，缺少核心概念引导（mastery、evidence、复习循环）。建议增加 3 步交互式引导：发送第一条消息 → 看到纠错 → 查看学习数据页。
- **dailyGoal 存在但无提醒机制**：桌面端可利用 Tauri notification plugin 在每日首次打开时显示进度；若连续 N 天未练习，新对话开始页显示温和的"回来练习"提示。
- **无学习里程碑/成就系统**：连续练习天数、首次 mastery 晋升、100 条 evidence 等节点缺少正反馈。

### 1.3 对话体验可改进点

| 场景 | 现状 | 建议 |
|------|------|------|
| 长对话导航 | 只有滚动，无 turn 锚点 | 侧边 mini-map 或"跳转到第 N 轮"快捷键 |
| 对话归档 | 只能删除或 pin | 增加 archive 状态，从主列表隐藏但可搜索 |
| 多轮纠错累积 | 每条消息独立显示纠错 | 会话结束时生成"本次练习总结"卡片（已有 DrillSessionReport 但普通对话无） |
| 输入辅助 | 仅一条轻提示 | 可选"显示 3 条候选"模式，降低选择焦虑 |

### 1.4 训练与复练的产品缺口

- **自定义训练导入后默认禁用**（安全正确），但缺少"一键试用"沙盒模式——用户无法在启用前体验效果。
- **听写/复听无进度持久化**：中途退出后队列状态丢失，需从头开始。建议将队列 watermark 写入 app_state。
- **弱项训练单项最多 3 次尝试**后停止，但无"稍后再试"调度——失败的 item 应自动进入下次 review due。

### 1.5 数据可移植性与用户控制

- Portable backup 设计完善，但 **UI 层缺少自动备份提醒**：超过 30 天未备份时，设置页显示温和提示。
- 无 **学习数据仪表盘导出**（PDF/CSV）：用户想分享进步或给老师看时缺少途径。
- **GDPR 式数据删除**：设计禁止持久化个人信息，但用户无法主动"清除所有学习记录"重新开始——建议设置页增加"重置学习数据"（保留设置，清除 mastery/turns/conversations）。

---

## 二、架构漏洞与风险（架构师视角）

### 2.1 安全风险

#### 🔴 P0：Tauri identifier 与产品名不一致

```json
// tauri.conf.json
"identifier": "com.langagent.app"
```

- Keychain service 使用 `"lang-agent"`，数据库文件名为 `lang-agent.db`。
- **风险**：若未来更名或 fork，旧 identifier 会导致 Keychain 条目无法被新构建访问（设计文档已提及此问题但未解决）。
- **建议**：在 v1.0 发布前统一为 `com.converloop.desktop`，并提供一次性迁移脚本（读旧 Keychain → 写新 Keychain → 删旧条目）。

#### 🔴 P0：CSP 中 `style-src 'unsafe-inline'`

```json
"csp": "... style-src 'self' 'unsafe-inline'; ..."
```

- Tailwind CSS 4 的 runtime 注入需要 `unsafe-inline`，但这削弱了 XSS 防护。
- **建议**：迁移到 Tailwind 的 build-time 提取（`@tailwindcss/vite` 已支持），移除 `unsafe-inline`；若无法移除，至少增加 `nonce` 机制。

#### 🟡 P1：LLM 请求无速率限制

- 用户快速连续发送消息、切换对话触发 auto-title、maintainer 后台运行、reply-ideas 生成——所有路径独立调用 `getProvider().stream()`。
- **风险**：触发 provider 429，影响主对话流。
- **建议**：在 `withPlugins` 层增加全局 token-bucket 限流（按 provider 分桶），429 时指数退避并通知 UI。

#### 🟡 P1：Prompt injection 边界依赖运行时生成

设计文档要求"类型化 JSON 或运行时生成的不可碰撞边界"，但实际实现中：
- `profileSliceForConversation` 和 `buildLearningDataContext` 的输出以 Markdown/文本形式拼入 system prompt。
- 自定义 agent 的 `prompt` 字段直接作为 system message 发送。
- **建议**：对所有不可信数据（profile、用户输入、自定义 prompt）使用结构化 XML/JSON tag 包裹，并在 provider adapter 层统一注入 boundary marker。

#### 🟡 P1：OAuth token 刷新无并发保护

`oauth.rs` 的 `resolve_oauth_access` 在多个并发 LLM 请求时可能同时触发 refresh：
- 两个请求同时检测到 token 过期 → 同时 refresh → 一个成功一个失败（refresh token 单次使用）。
- **建议**：在 Rust 层对每个 OAuth provider 使用 `tokio::sync::Mutex` 保护 refresh 路径（类似 `VAULT_READ_LOCK` 模式）。

### 2.2 数据完整性风险

#### 🔴 P0：写链无事务保护

```typescript
// db/client.ts
let writeChain: Promise<unknown> = Promise.resolve();
// 每个 run 独立执行，无 BEGIN/COMMIT 包裹
```

- `recordAnalysisIdempotent` 先写 mastery_event 再更新 mastery_item，若中间崩溃（WebView 进程被杀），event 写入但 item 未更新 → 状态不一致。
- **建议**：
  1. 短期：在关键多步写入路径手动包裹 `BEGIN IMMEDIATE; ... COMMIT;`（通过 `sqlite.execute` 直接发送）。
  2. 中期：在 drizzle-proxy 层增加 `transaction()` API，自动管理 BEGIN/COMMIT/ROLLBACK。

#### 🟡 P1：SQLite 未配置 WAL 模式

- 默认 journal mode 为 DELETE，读写互斥。
- 后台 maintainer、auto-title、tutor analysis 并发写入时，读操作（UI 渲染 mastery 列表）会被阻塞。
- **建议**：在 Rust migration 中增加 `PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;`。

#### 🟡 P1：mastery_event 无分页清理机制

- 每条 evidence 永久保留，长期使用后 event 表可达数万行。
- `getReviewDueList` 等查询虽走索引，但 `payload_json` 的 LIKE 查询（如有）会全表扫描。
- **建议**：对超过 180 天且已被 fold 的 event 归档到 `mastery_event_archive`（或直接删除 payload_json 保留元数据）。

### 2.3 架构设计问题

#### 🔴 P0：App.tsx 上帝组件（1390 行）

**职责混杂**：
- 窗口管理（small window、resize、position）
- 导航状态（back/forward stack、view routing）
- 会话生命周期（draft、materialize、delete）
- 布局计算（sidebar、reply-ideas panel）
- 快捷键绑定
- 启动流程编排

**风险**：任何单一功能修改都可能引入回归；无法独立测试导航逻辑。

**建议拆分**：
```
App.tsx (shell layout, <100 行)
├── hooks/useNavigation.ts (back/forward, view routing)
├── hooks/useWindowMode.ts (small window, resize)
├── hooks/useStartup.ts (startup sequence)
├── hooks/useSidebarLayout.ts (sidebar + reply-ideas 宽度)
├── components/AppTopbar.tsx
└── components/AppShell.tsx (grid layout)
```

#### 🔴 P0：turn-runner.ts 过度耦合（1473 行）

单文件承载：
- 普通对话 turn 编排
- 弱项训练状态机
- 独立侧问 (/btw)
- Drill kickoff/opening
- Tutor 并行调度
- Evidence 记录
- Hint 生成触发
- Observer 分发

**建议**：按会话类型拆分为策略模式：
```
orchestrator/
├── turn-runner.ts (入口分发, <200 行)
├── strategies/practice-turn.ts
├── strategies/weak-items-turn.ts
├── strategies/drill-turn.ts
├── strategies/side-question.ts
└── shared.ts (已有)
```

#### 🟡 P1：配置系统无版本化

```typescript
// config.ts
const STORAGE_KEY = "lang-agent.config";
// 迁移逻辑散布在 migrateProviders / migrateNativeLanguage 中
```

- 无 `configVersion` 字段，每次 schema 变更依赖 ad-hoc 兼容代码。
- **建议**：增加 `version: number` 字段 + 有序迁移函数数组（类似 Rust migration 模式）。

#### 🟡 P1：模块级可变状态

| 模块 | 可变状态 | 风险 |
|------|----------|------|
| `runtime/registry.ts` | `observers[]`, `actions[]`, `transformers[]` | HMR 重复注册（已有 upsert 缓解）；测试隔离困难 |
| `profile/maintainer-runner.ts` | `running`, `dirty`, `idleTimer` | 多窗口场景下状态不共享 |
| `db/client.ts` | `writeChain`, `sqlitePromise` | 连接断开后无法重连 |
| `config.ts` | `cached`, `listeners` | 测试需手动 reset |

**建议**：将关键状态封装为 class 实例或 React context provider，支持生命周期管理和测试注入。

#### 🟡 P1：无代码分割

- 15+ 视图组件全部在 App.tsx 静态 import。
- i18n 两个语言包（en: 1805 行, zh: 1704 行）同时打包。
- **建议**：
  - 视图组件使用 `React.lazy()` + `Suspense` 按需加载。
  - i18n 按当前 locale 动态 import（`import(`./i18n/${locale}.ts`)`）。

### 2.4 错误处理与可观测性

#### 🟡 P1：错误处理不一致

- `describeError` 通过字符串匹配（`lower.includes("timeout")`）分类错误——脆弱且不可扩展。
- Rust 层返回 `String` 错误（`"secret_not_found"`），无结构化错误码。
- **建议**：
  1. 定义统一错误码枚举（`ErrorCode.AUTH_FAILED | ErrorCode.RATE_LIMITED | ...`）。
  2. Rust command 返回 `{ code, message, retryable }` 结构。
  3. TS 层按 code 映射 i18n 文案，message 仅作 debug detail。

#### 🟡 P1：日志系统过于简陋

```typescript
// lib/log.ts — 全部实现
export function logError(scope: string, msg: string, err?: unknown): void {
  console.error(`[${scope}] ${msg}`, err);
}
```

- 无持久化（用户报告 bug 时无法提供日志）。
- 无结构化字段（turnId、conversationId、agentId）。
- 无日志级别过滤（生产环境只有 error，缺少 warn/info 用于诊断）。
- **建议**：
  1. 写入 SQLite `log_entry` 表（ring buffer，保留最近 1000 条）。
  2. 设置页"日志"视图（已有 LogsView）从 DB 读取而非 console。
  3. 增加 `logWarn`、结构化 context 参数。

#### 🟡 P1：ErrorBoundary 覆盖不足

- 仅一个根级 ErrorBoundary，任何视图崩溃都显示同一个全页错误。
- **建议**：在 ChatView、SettingsView、MasteryView 等关键区域增加局部 ErrorBoundary，崩溃时只影响局部区域并保留导航能力。

### 2.5 性能问题

#### 🟡 P1：会话列表全量刷新

```typescript
const refresh = useCallback(
  () => listConversations().then(setConversations),
  [],
);
// 每次 turn 完成后调用 onActivity → refresh()
```

- 每次对话活动都重新查询全部会话并触发整个 Sidebar 重渲染。
- 会话数量增长后（100+），这成为热路径瓶颈。
- **建议**：
  1. 增量更新：`onActivity` 只更新当前会话的 `updatedAt` 和 `title`。
  2. Sidebar 使用虚拟列表（会话 > 50 时）。
  3. 将 `conversations` 状态提升到 context + useReducer，避免 prop drilling。

#### 🟡 P1：Mastery 查询无缓存层

- `getWeakList`、`getReviewDueList`、`getComfortableList` 在每次 turn 准备阶段独立查询。
- 同一 turn 内可能重复调用（conversation agent context + tutor context + reply-ideas）。
- **建议**：在 turn-runner 入口一次性加载 mastery snapshot，通过参数传递给各 agent。

#### 🟡 P2：estimateTokens 热路径重复计算

- 每次构建 context 时对相同的历史 turns 重复估算 token 数。
- **建议**：在 turn 持久化时缓存 `estimatedTokens` 到 turn 表（或使用 WeakMap 内存缓存）。

#### 🟡 P2：Markdown 渲染无 memoization

- ChatView 中每条 AI 回复使用 `react-markdown` + 自定义 remark 插件渲染。
- 长对话滚动时，已渲染的消息在 state 变化时重新渲染。
- **建议**：
  1. 消息组件使用 `React.memo` + 稳定 key。
  2. 对已完成的 turn 缓存渲染结果（useMemo by turn.id + reply content hash）。

---

## 三、优先级排序与行动建议

### 立即修复（v0.2 前）

| # | 类别 | 项目 | 工作量 |
|---|------|------|--------|
| 1 | 安全 | OAuth refresh 并发保护 | 0.5d |
| 2 | 数据 | 关键写入路径增加事务 | 1d |
| 3 | 安全 | LLM 请求全局限流 | 1d |
| 4 | 性能 | SQLite WAL + busy_timeout | 0.5d |
| 5 | 产品 | Tutor 纠错误判反馈 | 1d |

### 短期优化（v0.3）

| # | 类别 | 项目 | 工作量 |
|---|------|------|--------|
| 6 | 架构 | App.tsx 拆分 | 2d |
| 7 | 架构 | turn-runner 策略拆分 | 3d |
| 8 | 架构 | 统一错误码体系 | 2d |
| 9 | 性能 | 会话列表增量更新 | 1d |
| 10 | 产品 | 普通对话练习总结卡片 | 2d |

### 中期规划（v1.0 前）

| # | 类别 | 项目 | 工作量 |
|---|------|------|--------|
| 11 | 安全 | Tauri identifier 统一迁移 | 1d |
| 12 | 安全 | CSP 移除 unsafe-inline | 2d |
| 13 | 架构 | 配置版本化 + 迁移框架 | 1d |
| 14 | 架构 | 代码分割 + i18n 按需加载 | 1d |
| 15 | 性能 | Mastery 查询快照缓存 | 1d |
| 16 | 产品 | 学习数据溯源 UI | 2d |
| 17 | 产品 | 自动备份提醒 + 数据重置 | 1d |
| 18 | 可观测 | 结构化日志持久化 | 2d |

---

## 四、架构演进建议

### 4.1 状态管理升级路径

当前：`useState` + prop drilling + module-level mutable state

建议分阶段：
1. **Phase 1**（当前可做）：将 conversations、config、mastery snapshot 提取为 React Context + useReducer。
2. **Phase 2**：引入轻量状态库（如 Zustand），替代 module-level 单例，获得 devtools 和测试支持。
3. **Phase 3**：对 DB 查询层引入 React Query 模式（stale-while-revalidate、自动 refetch、乐观更新）。

### 4.2 测试覆盖建议

当前测试集中在纯函数（mastery-logic、dictation-diff、schema 验证），缺少：
- **集成测试**：turn-runner 完整流程（mock provider → persist → evidence → maintainer）。
- **组件测试**：ChatView 消息渲染、纠错交互、训练状态机 UI。
- **E2E 冒烟**：Tauri WebDriver 覆盖启动 → 发送消息 → 看到纠错 → 查看 mastery。

### 4.3 模块边界清晰化

```
建议的目标依赖方向（单向）：

UI Components → Hooks → Orchestrator → Agents → Providers
                    ↓         ↓
                  DB Layer ← Mastery Logic
                    ↓
              Tauri IPC (Rust)
```

当前违反：
- `orchestrator/turn-runner.ts` 直接 import UI 层的 `staticT`（i18n）。
- `db/mastery.ts` import `agents/schema` 类型（应通过共享 types 包解耦）。
- `config.ts` 同时承担配置存储、provider 工厂、React hook 三重职责。

---

## 五、总结

Converloop 的产品设计在**学习证据化、隐私边界、跨平台数据语义**方面展现了深思熟虑的架构判断。核心铁律（LLM 只观察、代码记账）执行到位。主要改进空间在于：

1. **产品侧**：闭环反馈（误判、质量评价）和留存机制（提醒、里程碑）是 v1 用户留存的必要条件。
2. **架构侧**：上帝组件拆分、事务保护、错误码统一是技术债的主要来源，应在 v1.0 前系统性解决。
3. **性能侧**：当前瓶颈不在算法而在**不必要的全量重算和重渲染**，增量更新 + 缓存层可显著改善长对话体验。
