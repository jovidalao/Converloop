# Converloop 改进方案（基于 2026-08 审计）

> 输入：[architecture-review-2026-08.md](architecture-review-2026-08.md)
> 原则：遵守 AGENTS.md 的「小步增量 / 一次一个改动 / 每步自带可验证验收标准」
> 状态：方案待确认，未开工

> 注：本报告写于 Tauri/Rust 时期。项目此后已迁移到 Electron，文中的 `src-tauri/**` 路径与 Rust 细节仅作历史参考，对应实现现位于 `electron/**`。

---

## 0. 先修正审计报告里的四条结论

在排期之前，我按代码复核了报告的 P0/P1，有四条需要改判——按原报告排期会浪费或做错。

| 原结论 | 复核结果 | 处理 |
|--------|----------|------|
| 🔴 P0 OAuth refresh 无并发保护 | **已实现**。`OAUTH_REFRESH_LOCK`（`src-tauri/src/oauth.rs:44`）在 `resolve_oauth_access` 入口处加锁（`:186`），注释已说明是为了避免会话 agent 与 Tutor 同时刷新 | 从计划中删除 |
| 🟡 P1 SQLite 缺 WAL + busy_timeout | busy_timeout **已经是 5s**（sqlx 默认，`sqlx-sqlite-0.8.6/src/options/mod.rs:201`）；WAL **确实缺失**——sqlx 0.8 明确注释「Don't set journal_mode unless the user requested it」（`:177`） | 只补 WAL，见 A1 |
| 建议在 JS 层用 `sqlite.execute("BEGIN IMMEDIATE")` 包裹写链 | **不可行**。`tauri-plugin-sql` 持有的是连接池（`DbPool::Sqlite(Pool<Sqlite>)`），每次 `execute` 可能拿到不同连接，BEGIN 和后续写入会落在不同连接上 | 改为 Rust 侧单连接事务，见 A2 |
| 🟡 P1 日志无持久化 | 部分不成立。`recordAiServiceFailure`（`src/lib/ai-service-log.ts`）已把 LLM 失败写入 `agent_jobs`，`LogsView` 从 DB 读 | 缩小范围到「非 LLM 错误无落库、无结构化字段」，降级为 P2 |

另外一条需要重新定性：报告称 `recordAnalysisIdempotent` 崩溃会导致状态不一致。实际该函数已按「append event → 从事件时间线重建 item」设计（`src/db/mastery.ts:252-258` 的注释），**重放不会重复计数**。真正的缺口是：崩溃后 item 快照落后于事件，且**没有任何自动修复触发点**（只有同一 turn 重试时才会重建）。这把 A2 从「加事务」改成了更便宜的「启动时对账」，见 A2。

---

## 前置：先把手上的改动落地

当前工作区有 64 个未提交文件（CoachPanel → ReplyIdeasPanel 的重构 + 新增 reply-ideas 链路）。**Phase B 的两个拆分会碰到 `App.tsx` 和 `turn-runner.ts`，必须等这批改动 commit 后再开始**，否则冲突不可控。

Phase A 的四项都不碰这两个文件，可以并行进行。

---

## Phase A — 数据正确性与稳定性（v0.2 前，约 3 天）

### A1. 开启 WAL

- **问题**：默认 journal mode 为 DELETE，读写互斥。后台 maintainer、auto-title、tutor 分析写入时，UI 渲染 mastery 列表的读会被阻塞。
- **做法**：`Database.load()` 之后、返回连接之前执行一次 `PRAGMA journal_mode=WAL`（`src/db/client.ts:7-13` 的 `getSqlite`）。
  - 不能放进 sqlx migration：migration 跑在事务里，`PRAGMA journal_mode` 在事务内是 no-op。
  - WAL 是**写进数据库文件的持久属性**，设一次永久生效，重复执行无副作用。
  - `synchronous` 不动——它是 per-connection 的，在连接池上设不可靠，且 FULL 更安全。
- **验收**：启动后 `PRAGMA journal_mode` 返回 `wal`；应用目录出现 `lang-agent.db-wal`；一次完整对话（含后台 tutor 分析）期间 mastery 列表无可感知卡顿。
- **工作量**：0.5d｜**风险**：低（备份/恢复流程需回归一次，`backup_restore.rs` 直接操作同一个 pool）

### A2. mastery 快照启动对账

- **问题**：`recordAnalysisIdempotent` 崩溃后，事件已 append 但 item 快照未重建，且无修复触发点。
- **做法**：复用已有的 `rebuildMasteryInner(key, scope)`。启动时查出「最新事件时间 > item.lastSeenAt」的 key，只重建这些 key。
  - 不用 `rebuildAllMastery()`——它遍历全部 key，长期使用后代价过大。
  - 若 `lastSeenAt` 不足以判定（被动曝光也会推进它），加一列 `folded_through_event_at` 作为对账水位线更干净；这需要一个 migration，二选一在开工时定。
- **验收**：新增单测——写入 event 后人为跳过重建，跑对账后 item 的 seen/error 计数与事件时间线一致；无待修复项时对账查询不产生额外写入。
- **工作量**：1d｜**风险**：低

### A3. LLM 并发闸门 + 429 退避

- **问题**：连发消息、切会话触发 auto-title、maintainer 后台跑、reply-ideas 生成——四条路径各自独立调 `provider.stream()`，没有任何全局约束，容易撞 429 并波及主对话流。
- **做法**：在 `src/providers/plugins.ts` 的 pipeline 里加一个「环绕」能力，而不是在调用点各自节流（该文件的设计意图就是「横切关注点收敛到 plugin」）。
  - `ProviderPlugin` 增加可选 `acquire?(ctx): Promise<() => void>`，`runPipeline` 在 `call(params)` 前后 acquire/release。
  - 新增 `concurrencyPlugin`：按 provider 分桶的信号量；主对话（`ctx.label === "conversation"`）优先，后台任务（maintainer/auto-title/reply-ideas）让路。
  - 429 退避：捕获后指数退避重试**仅限后台任务**；主对话失败仍立即抛给用户，不静默重试（用户在等回复，静默重试只会让它更慢）。
- **验收**：`plugins.test.ts` 增加用例——N 个并发调用下同时在途数不超过上限、后台任务在主对话在途时排队；429 mock 下后台任务重试且退避间隔递增，主对话不重试。
- **工作量**：1d｜**风险**：中（错误路径必须保证 release，用 try/finally）

### A4.（可选）turn 入口一次性加载 mastery snapshot

- **问题**：`getWeakList` / `getReviewDueList` / `getComfortableList` 在同一个 turn 内被 conversation context、tutor context、reply-ideas 各查一遍。
- **做法**：`runTurn` 入口取一次快照，作为参数往下传。
- **建议**：**推迟到 Phase B 之后**。turn-runner 现在 1472 行，现在加参数传递会让 B2 的拆分更难；拆完再做，改动量反而更小。

---

## Phase B — 解耦（v0.3，约 6 天）

两项拆分都是纯结构调整，**不改任何行为**，因此验收标准统一为：`pnpm check` + `pnpm test` 全绿，且每一步 diff 里没有新增/修改的业务逻辑。

### B1. App.tsx 拆分（1389 行）

按「一次抽一个 hook，抽完立刻跑测试」的顺序，每步独立可提交：

1. `hooks/useWindowMode.ts` — small window / resize / position（依赖最少，先抽）
2. `hooks/useNavigation.ts` — `backStack` / `forwardStack` / `applyLocation` / `navigateTo` / `goBack` / `goForward`（`App.tsx:228-513`，自成闭包，最干净）
3. `hooks/useSidebarLayout.ts` — sidebar + reply-ideas panel 宽度
4. `hooks/useStartup.ts` — 启动编排 + `startupError`
5. `hooks/useConversations.ts` — conversations / drills / learningAgents 列表与刷新
6. 剩下的 draft 状态（`draftKind` / `draftDrill` / `draftLearningAgentId` / draft mastery lesson）收敛为 `useDraftConversation`

拆完 `App.tsx` 应剩下 shell 布局 + view routing。**目标不是「<100 行」**——报告里那个数字不现实；能到 300 行以内、且每个 hook 可单独测试就达标了。

- **工作量**：2d｜**风险**：中（React 19 的 effect 顺序在抽取时可能变化，必须逐步走）

### B2. turn-runner.ts 策略拆分（1472 行）

现在单文件承载：普通对话、弱项训练状态机、独立侧问（`runStandaloneSideQuestion`）、drill kickoff、tutor 并行调度、evidence 记录、hint 触发、observer 分发。

按已有的函数边界拆，不重新设计：

```
orchestrator/
├── turn-runner.ts          入口分发 + runTurn 主干
├── strategies/weak-items.ts    :107-233  弱项训练状态机（边界最清晰，先拆）
├── strategies/side-question.ts :247-331  独立侧问
├── strategies/learning.ts      :1033-1360 learning session / derived / drill / topic / mastery lesson 的开场编排
└── analysis.ts                 :881-1032 retryTurnAnalysis + evidence 记录
```

顺序：weak-items → side-question → learning → analysis，每拆一个跑一次全量测试。`runTurn` 本身（`:332-880`，548 行）**最后再看**——它是主干，拆早了会反复返工。

- **工作量**：3d｜**风险**：中高（这是产品核心路径，建议拆之前先补一个 turn-runner 的集成测试当安全网，见下）

### B3. 先补集成测试再拆（B2 的前置）

现有测试集中在纯函数，turn-runner 没有端到端覆盖。拆之前补 3 个用例：mock provider → 完整 turn → 断言 persist / evidence / observer 分发；弱项训练一轮完整状态迁移；侧问不污染主会话。

- **工作量**：1d｜这 1 天能省掉 B2 的大部分回归风险，不建议跳过。

### B4. 统一错误码

- **问题**：`describeError`（`src/lib/error-display.ts:14-50`）靠 `lower.includes("timeout")` 之类的字符串匹配分类；Rust 侧返回裸 `String`（如 `"secret_not_found"`）。
- **做法**：定义 `ErrorCode` 枚举 → Rust command 返回 `{ code, message, retryable }` → TS 按 code 映射 i18n，`message` 只作为 detail。
- **建议**：**降到 Phase C 之后**。当前字符串匹配虽脆弱，但没有已知的线上误判；A3 落地后 429 会有结构化处理，收益会先兑现一部分。不是现在最划算的 2 天。

---

## Phase C — 性能（约 2 天，按需做）

| 项 | 现状 | 做法 | 触发条件 |
|----|------|------|----------|
| 会话列表全量刷新 | 每次 turn 完成 → `listConversations()` 全量查询 + Sidebar 整体重渲染 | `onActivity` 只更新当前会话的 `updatedAt`/`title` | 会话数 > 100 时再做 |
| Sidebar 虚拟列表 | 全量渲染 | 虚拟滚动 | 会话数 > 200 时再做 |
| Markdown 无 memo | 长对话滚动重复渲染 | 消息组件 `React.memo` + 稳定 key | 现在就可以做，成本低（0.5d） |
| `estimateTokens` 重复计算 | 每次构建 context 重算历史 turn | turn 持久化时缓存到表，或 WeakMap | 有实测卡顿再做 |

**这一整个 Phase 的前提是先量一次**。报告里的性能问题都是从代码结构推断的，没有实测数据。建议先在 100+ 会话、500+ turn 的种子数据上跑一次 profile，再决定做哪几项——否则可能优化了不是瓶颈的地方。

---

## Phase D — 产品改进（需要你拍板，未排期）

审计提了 5 个方向，我不替你定产品决策。按「投入产出 / 是否触碰铁律」分成三类：

**建议做（与「LLM 只观察，代码记账」铁律一致，且补的是已有闭环的缺口）**

1. **Tutor 纠错「标记误判」**——现在错误 evidence 会永久污染 mastery 调度，且用户无法纠正。这是唯一一个「不做会持续累积伤害」的产品缺口。实现上是写一条 override 事件，而不是删原事件（保持事件时间线可重放）。
2. **听写/复听队列进度持久化**——中途退出丢失进度，纯体验损失，成本低（watermark 写 app_state）。
3. **弱项训练失败项进入下次 review due**——现在 3 次失败后就消失了，与 FSRS 调度逻辑本该衔接。

**需要你先定产品方向，我不做假设**

4. 留存机制（dailyGoal 提醒 / 连续天数 / 里程碑）——涉及「这个产品要不要用打卡机制留人」，是产品性格问题。
5. Onboarding 概念引导（3 步交互）——取决于你希望用户多快进入正题。
6. 普通对话的「本次练习总结」卡片——DrillSessionReport 已有，是否扩展到普通对话是产品判断。
7. 「重置学习数据」入口——数据删除是不可逆操作，UI 形态和确认流程要你定。

**建议明确不做（v1 范围外或收益不足）**

- 学习数据 PDF/CSV 导出、对话 mini-map、archive 状态、自动备份提醒——都是「有更好」但不影响核心循环的，v1 后再看。

---

## 明确不做的事（避免 scope 蔓延）

| 报告建议 | 不做的理由 |
|----------|-----------|
| Tauri identifier 改名迁移 | 改 identifier 会让老用户的 Keychain 条目失联，迁移脚本本身是风险源。**发布前没有存量用户时改才是对的**——现在就改或 v1 后再改都比中间做好 |
| CSP 移除 `unsafe-inline` | Tailwind 4 的 vite 插件已是 build-time 提取，但 Radix UI 运行时仍注入 inline style。移不掉，加 nonce 的收益也有限——本地优先应用没有外部内容注入面 |
| 引入 Zustand / React Query | 报告的 Phase 2/3 建议。当前 module-level 状态的实际痛点只有「测试要手动 reset」，为此换状态库不划算。B1 拆完 hook 后再看是否还有痛点 |
| mastery_event 归档 | 现在事件量还没到万级；且事件时间线是 A2 对账和重建的唯一真相来源，动它要格外谨慎。等真实数据量说话 |
| 代码分割 / i18n 按需加载 | 桌面应用，包体积不是用户可感知指标。冷启动实测超过 1s 再做 |
| 局部 ErrorBoundary | B1 拆完后视图边界自然清晰，那时加成本更低 |

---

## 排期总览

| 阶段 | 内容 | 工作量 | 前置 |
|------|------|--------|------|
| A | WAL / 对账 / 并发闸门 | 2.5d | 无（可立即开始） |
| — | 提交手上的 reply-ideas 改动 | — | Phase B 的硬前置 |
| B3 | turn-runner 集成测试 | 1d | 改动已提交 |
| B1 | App.tsx 拆分 | 2d | 改动已提交 |
| B2 | turn-runner 策略拆分 | 3d | B3 |
| A4 | mastery snapshot 复用 | 0.5d | B2 |
| C | 性能（先 profile 再定） | 0.5–2d | 有实测数据 |
| B4 | 统一错误码 | 2d | 低优先 |
| D | 产品改进 | 待定 | 需要你拍板 |

**建议的第一步**：A1（WAL）——半天、低风险、独立可验证，且是唯一一个「不改任何代码结构就能改善并发体验」的改动。

---

## 需要你回答的三个问题

1. **Phase D 的 4–7 项，哪些进 v1？** 我按你的回答排期，不自己定。
2. **A2 的对账水位线**：复用 `lastSeenAt`（无 migration，但语义不够干净）还是新增 `folded_through_event_at` 列（要一次 migration）？
3. **B2 拆分前先补集成测试（B3，1d）**——你认可这 1 天的投入吗？跳过的话 B2 的回归风险我压不住。
