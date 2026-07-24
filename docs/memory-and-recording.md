# 记忆与记录系统设计

本文说明 Converloop 的记忆与记录系统如何工作、为什么这样设计，以及后续扩展时应遵守的边界。它面向产品和工程决策；字段、迁移、prompt、provider 适配和公式细节以代码与测试为准。

核心判断一句话：

> 长期学习记忆必须由代码拥有、可审计、可重算；LLM 只负责观察、解释和提出建议。

## 目标

记忆与记录系统要同时支持四件事：

- 让对话 agent 记得用户是谁、喜欢什么、正在练什么。
- 让 tutor agent 能稳定追踪具体语言能力点的掌握情况。
- 让复习和专项练习基于证据，而不是基于聊天印象。
- 让所有长期数据本地可控、可导出、可恢复、可解释。

非目标同样重要：

- 不把完整聊天历史塞进向量库作为“万能记忆”。
- 不允许 LLM 直接改计数、状态、密钥、provider 或隐藏设置。
- 不把所有“答对”视为等价证据。
- 不在 v1 做完整抽认卡 SRS UI、云同步、托管模型、手机端或计费系统。
- 不让自动发音评分直接写入 mastery；语音可作为输入模态或观察线索，但不能绕过证据规则。

## 总体架构

Converloop 使用两层长期记忆：

1. SQLite 结构化事实层。
2. Markdown 学习者档案层。

两层职责不同，不能混用。

```mermaid
flowchart LR
  U["User input"] --> C["Conversation Agent"]
  U --> T["Tutor Agent"]
  C --> R["Natural reply"]
  T --> S["Structured signals"]
  S --> B["Code bookkeeping"]
  B --> MI["mastery_item snapshot"]
  B --> ME["mastery_event ledger"]
  MI --> Q["Review / weak / scaffold queries"]
  ME --> P["Projector / retention model"]
  Q --> C
  MI --> M["Profile Maintainer"]
  ME --> M
  H["Recent transcript"] --> M
  M --> MD["learner-profile.md"]
  MD --> C
```

系统铁律：

| 组件 | 读取 | 写入 | 原因 |
|---|---|---|---|
| Conversation Agent | Markdown profile、代码选出的复习项和脚手架 | 不写长期学习数据 | 负责自然对话，不拥有学习账本 |
| Tutor Agent | SQLite 中的弱项、复习项、相关 mastery key | 输出结构化观察，由代码写入 | LLM 观察语言表现，代码负责记账 |
| Profile Maintainer | SQLite 汇总、最近对话、当前 profile | Markdown profile | 负责把事实层整理成可读画像 |
| 训练 / 专项课 | 按 data scope 读取必要数据 | 通常先 preview，再由代码写入 | 练习证据需要用户可确认 |
| 自定义 observer / transformer | 声明式 data scope | 只能提出 proposal | 防止插件或 prompt 直接污染长期数据 |
| 用户 | UI 中的 profile / mastery 数据 | 手动编辑、确认合并、确认 proposal | 用户拥有本地学习数据 |

## 数据模型

### SQLite：事实层

SQLite 是可查询、可排序、可重算的事实层。主要表包括：

| 表 | 角色 | 说明 |
|---|---|---|
| `mastery_item` | 当前快照 | 每个 `mastery_key` 当前的类型、标签、计数、状态、例句、notes、最近看到时间和最近主动检索时间 |
| `mastery_event` | 证据账本 | 每次 correct / error / gap / introduced / manual 操作的事件记录 |
| `memory_proposal` | 待确认写入 | 自定义 agent 或数据编辑 agent 只能提出有限操作，用户确认后代码执行 |
| `conversation` / `turn` | 对话记录 | 保存会话、轮次、滚动摘要水位等上下文记录 |
| `turn_annotation` | 每轮观察 | observer 输出给 Coach Panel 的附加观察，不直接改 mastery |
| `agent_job` | agent 运行日志 | 记录后台和热路径 agent 的输入输出、状态和错误 |
| `learning_project` | 学习项目 | Task Agent 生成的目标、计划、课程草案和进度 |
| `can_do_goal` | 可验证目标 | 项目的 baseline task、transfer task 和达成证据 |
| `app_state` | 连续性标记 | 应用内部状态，不是用户偏好，但随备份迁移 |

`mastery_item` 是读优化的快照；`mastery_event` 是可审计账本。快照让 UI 和 prompt 快速查询，账本让公式和解释能重新计算。

### Markdown：学习者档案层

Markdown profile 是可读、可编辑、适合放进 prompt 的叙述层。默认结构包括：

- `About me`
- `AI preferences`
- `Working on`
- `Comfortable with`
- `Avoids / rarely attempts`
- `Interests`
- `Recently introduced`
- `Expression gaps`
- `My notes`

Profile 的设计原则：

- 个人事实、兴趣、偏好和长期学习重点写进 Markdown。
- 具体掌握计数、错误率、复习状态以 SQLite 为准。
- `AI preferences` 和 `My notes` 属于用户控制区，maintainer 必须保留。
- Conversation Agent 读取 profile slice 来个性化对话；Tutor Agent 不依赖 profile 来改计数。

### 临时上下文：每轮 prompt 组合

每轮对话不会把所有历史和所有记忆都塞进模型。代码会组合：

- 当前会话最近轮次。
- 已压缩的滚动摘要。
- profile slice。
- due review items。
- comfortable scaffolds。
- 相关 mastery key hints。
- 当前训练或专项课的 session modifiers。

这样做的目的不是节省 token 本身，而是降低错误上下文污染：慢变画像、可重算事实、短期对话和当前任务各自有明确来源。

## Mastery key：记忆系统的主键

`mastery_key` 是掌握系统的地基。它表示一个跨句稳定的语言能力点，而不是某一句话里的临时错误。

好 key 的特征：

- 同一种错误或表达需求在不同句子里复用同一个 key。
- 类型前缀清晰，例如 `grammar:articles`、`vocab:receipt`、`expression_gap:decline_request_politely`。
- label 可以变漂亮，key 必须稳定。
- 归一化在代码边界完成，避免大小写、空格、下划线漂移拆成多个记录。

key 稳定比 label 漂亮更重要。key 一旦漂移，错误率会被稀释，复习会错过真正重复的问题。

## 证据模型

长期学习数据只接受离散证据。当前信号类型：

| 信号 | 含义 | 是否计入主动检索 |
|---|---|---|
| `correct` | 用户独立或低辅助地产出正确用法 | 视辅助等级而定 |
| `error` | 用户产出但用错 | 是 |
| `gap` | 用户想表达但无法自然产出 | 是，作为负向产出证据 |
| `introduced` | 系统介绍、曝光或示范了一个用法 | 否 |

每条证据还可以带 `evidence_context`：

| 字段 | 例子 | 作用 |
|---|---|---|
| `modality` | `writing` / `speaking` / `listening` / `reading` | 区分书写、口语、听力、阅读证据 |
| `assistance` | `none` / `intent` / `keyword` / `sentence_starter` / `model` / `copy` / `replay` | 判断是否独立掌握 |
| `elicitation` | `spontaneous` / `targeted` / `review_task` | 区分自然出现、定向引出、复习任务 |
| `outcome` | `correct` / `partial` / `error` / `self_repaired` / `introduced` | 标记结果质量 |
| `contextId` | 会话、任务或项目上下文 | 支持审计和迁移判断 |
| `responseLatencyMs` | 响应耗时 | 未来可用于区分流利度和勉强回忆 |

关键规则：

- 完整示范、照抄、model answer、sentence starter 下的正确答案可以记录为证据，但不能直接晋升为独立掌握。
- 被动曝光只更新 `lastSeenAt`，不更新 `lastRetrievedAt`。
- 遗忘曲线从最近主动检索开始衰减，不从最近曝光开始衰减。
- 错误和表达缺口是真实学习证据，不能为了让用户“看起来进步”而降权到不可见。

## 写入链路

普通对话中的写入链路：

1. 用户输入目标语言或混合语言。
2. Conversation Agent 生成自然回复。
3. Tutor Agent 并行输出结构化批改。
4. `deriveSignals` 从 issues、mastery updates、expression gap 中提取信号。
5. 代码归一化 `mastery_key`。
6. 代码根据信号和 evidence context 更新 `mastery_item`。
7. 代码同时插入 `mastery_event`。
8. 后续对话、复习、训练从快照和账本中读取。

专项课、训练和数据编辑通常多一个确认步骤：

1. agent 或 runtime 生成候选证据。
2. UI 展示 preview。
3. 用户确认。
4. 代码校验有限操作。
5. 代码写入 SQLite。

这保证了“LLM 可观察，但不能拥有账本”。

## Event projector：可重算账本

`mastery_event` 不是只给 UI 展示的日志，它是可重算账本。`mastery_item` 是由事件折叠出来的当前快照。

Projector 负责：

- 按时间顺序重放 signal events。
- 处理 manual events，例如创建、设状态、标记 known、合并。
- 从 payload 中读取旧手动历史的 projection baseline。
- 重新计算 `seenCount`、`errorCount`、`status`、`lastSeenAt`、`lastRetrievedAt`。
- 保留用户拥有的字段，例如 notes、label、example 的手动编辑。

这样做的收益：

- 调整公式后可以重建旧数据。
- 能验证“实时增量更新”和“事件重放”是否一致。
- 出问题时可以展示证据来源，而不是只看到一个神秘计数。
- 合并 key 或修复历史 bug 时，有可审计边界。

这是一种轻量 event sourcing 设计：不把每个 UI 状态都事件化，只把影响学习账本的事实事件化。

## 掌握状态与复习调度

`mastery_item.status` 当前有三类：

- `learning`
- `struggling`
- `known`

状态由代码从计数和规则推导；用户手动操作可以覆盖，但覆盖本身也要记录为 manual event。

复习调度使用三类信息：

1. 当前掌握快照：`seenCount`、`errorCount`、`status`。
2. 主动检索锚点：`lastRetrievedAt`。
3. 从事件时间线派生的 FSRS-lite `stabilityDays` 和 `difficulty`。

排序逻辑大意：

- 非 known 项始终有资格进入 review 候选。
- known 项不会永久退休；当预测保持率低于阈值时重新浮出。
- 被动曝光不刷新遗忘时钟。
- 间隔后的成功会提高稳定度。
- 失败会降低稳定度、提高难度。
- 强辅助 correct 不会被当成独立回忆来增加稳定度。

这不是完整 FSRS，也没有引入外部 SRS 依赖。它借用 stability / difficulty / retrievability 的思想，适配真实对话里的弱标注证据。

## PracticePlan：把复习放回使用场景

复习项选出来之后，不直接变成孤立卡片，而是生成 PracticePlan。当前计划包含：

| 字段 | 含义 |
|---|---|
| `retrievalStage` | `cued`、`free`、`transfer` |
| `assistance` | 下一次应提供多少帮助 |
| `contextStrategy` | 使用相似场景、对比场景、新场景或跨主题迁移 |
| `reason` | 为什么现在练，例如首次检索、重复错误、到期回忆、known 衰减 |

辅助等级按阶梯变化：

```text
none → intent → keyword → sentence_starter → model
```

成功后减少辅助，失败后增加辅助。目标是让用户逐步从“看懂 / 跟着说”走向“主动产出 / 换场景产出”。

## 听力维度

听写和回听会产生听力证据，但它们不应污染普通口语 / 写作产出账本。

因此听力使用隔离 key，例如：

```text
listening:receipt
```

规则：

- 听错词进入 listening dimension。
- 后续听写句子可自然复现这些词。
- 普通对话的弱项、脚手架和 production review 默认排除 listening key。
- 听力练习读取 listening focus words。

这避免“听不出 receipt”被错误解释为“不会使用 receipt”。

## Profile Maintainer：把事实层整理成画像

Profile Maintainer 是后台整理者，不是事实源。

它读取：

- 当前 Markdown profile。
- SQLite 中的弱项、最近 known、最近 introduced。
- 最近对话 transcript。

它写入：

- `learner-profile.md`。

它必须遵守：

- 不凭空发明兴趣、弱项或进步。
- SQLite mastery 数据是弱项和掌握状态的事实源。
- transcript 是兴趣、语气、个人事实的事实源。
- `AI preferences` 和 `My notes` 原样保留。
- 每节最多保留少量高质量条目，避免 prompt 膨胀。
- 写入前过 sanity check，不合格则保留旧 profile。

这层的价值是让对话更像认识用户的人，而不是把错误率表格原样塞给聊天模型。

## 记录系统：不仅是学习记忆

Converloop 的记录系统还包括：

- 会话记录：支撑回看、分支、继续、总结。
- 滚动摘要：让长会话可持续，同时保留短期逐字历史。
- agent job：记录后台任务和热路径 agent 的运行状态，便于审计和排错。
- turn annotation：observer 的每轮观察，只显示，不直接改账本。
- memory proposal：把“AI 想写入长期记忆”变成可确认的队列。
- learning project / can-do goal：记录真实任务目标、baseline、transfer 和达成证据。
- backup：导出可读 JSON，包含学习数据、profile、会话和非密设置。

记录系统和记忆系统的区别：

- 记录系统保存“发生过什么”。
- 记忆系统保存“这对未来学习意味着什么”。

不是所有记录都应该变成长期记忆。一次闲聊可能只属于 conversation；一个重复错误才应该进入 mastery；一个稳定个人事实才应该进入 profile。

## 用户确认与写入安全

长期数据写入分三类：

| 写入类型 | 是否可自动 | 例子 |
|---|---|---|
| 代码确定的学习证据 | 可以 | Tutor analysis 转成 error / correct / gap；dictation 听错词 |
| LLM 建议的结构化修改 | 需要 preview / proposal | 自定义 observer 建议新增 mastery item；自然语言编辑学习数据 |
| 用户拥有的叙述内容 | 用户直接控制或 maintainer 保守整理 | `My notes`、AI preferences、profile 个人事实 |

这条边界比模型能力更重要。即使模型很强，也不能让它直接改隐藏状态，因为用户后续学习会被这些状态长期影响。

## 本地优先与隐私

当前设计默认本地优先：

- 学习数据、profile、会话、设置镜像存本地。
- API key、OAuth token、STT/TTS key 走本地加密存储。
- 备份不包含密钥。
- 备份是可读 JSON，便于迁移和人工检查。
- provider 是可替换的；学习账本不依赖某个云端模型。

本地优先不是只为隐私，也是为可解释性：用户应该能看到系统为什么认为某个点薄弱、为什么今天复习它。

## 参考理念

本系统参考的是一组教学和工程理念，而不是照搬某一个产品或论文实现。

### 1. Retrieval practice

学习不是只靠再次看到答案，而是靠主动回忆和主动产出。因此系统区分：

- 看过。
- 被提示后说出。
- 独立说出。
- 换场景说出。

只有后两者才应强烈推动 mastery。

### 2. Spacing effect 和遗忘曲线

复习价值取决于时间间隔。刚答对的内容不需要马上再问；长期没主动回忆的 known 项应该重新浮出。

实现上，系统用 `lastRetrievedAt` 而不是 `lastSeenAt` 作为衰减锚点，避免“刚展示过答案”被误判为“用户还记得”。

### 3. FSRS-inspired scheduling

完整 FSRS 需要清晰的 1-4 grade 和大量干净复习数据；真实对话没有这么整齐。因此系统采用 FSRS-lite：

- 从事件时间线折出稳定度。
- 从失败和成功折出难度。
- 用预测保持率影响 due score。
- 不引入完整 SRS UI 或外部优化器。

### 4. Scaffolding 与 faded assistance

学习者需要脚手架，但脚手架应逐渐撤掉。系统把帮助分成 intent、keyword、sentence starter、model 等等级，并把辅助等级写入 evidence context。

这避免两个常见错误：

- 用户照着 model answer 改了一句，就被算成掌握。
- 用户失败后继续被要求 free recall，导致挫败但没有教学支持。

### 5. Transfer over repetition

能在原句复现，不等于能在新场景使用。PracticePlan 会把部分复习推进到 transfer：换主题、换语境、换任务。

这也是 can-do goal 的来源：目标不是“记住一个表达”，而是“在真实任务中完成某个动作”。

### 6. CEFR action-oriented view

Can-do goal 使用接近 CEFR 的行动导向：用户能否完成一个可观察任务，而不是只知道某个语法点。

项目目标包含：

- baseline task：先尝试。
- targeted practice：针对缺口练习。
- transfer task：换场景再做一次。

### 7. Evidence-centered design

系统先定义“什么证据支持什么结论”，再决定 UI 和 prompt。比如：

- 听错词支持 listening weakness，不支持 production weakness。
- model-assisted correct 支持 exposure，不支持 independent mastery。
- self-repair 比单纯 error 更强，因为用户能在反馈或再尝试中修正。

### 8. Event sourcing / projector

学习账本采用事件 + 快照的组合：

- 事件保存证据。
- 快照服务查询。
- projector 保证公式可改、旧数据可重算。

这是工程上对抗“LLM 系统越用越不可解释”的关键。

### 9. Human-in-the-loop

长期记忆是用户资产。凡是判断含糊、影响长期画像或由自定义 agent 产生的写入，都应让用户确认。

这不是因为不信任 AI，而是因为学习系统的错误记忆会持续影响后续对话和复习。

## 设计取舍

### 为什么不用纯聊天历史当记忆？

聊天历史太大、太噪、不可重算。它适合生成摘要，不适合回答“这个表达到底练过几次、错过几次、是否独立产出”。

### 为什么不用向量库自动召回所有记忆？

向量召回能找相似文本，但不能替代学习证据。语言学习需要知道证据质量、辅助等级、时间间隔和任务上下文；这些必须结构化。

### 为什么不让 LLM 直接写 mastery_item？

因为计数和状态是长期反馈循环的一部分。一旦 LLM 写错，复习、profile、课程都会被污染。正确做法是 LLM 输出观察，代码折叠证据。

### 为什么要同时保留 SQLite 和 Markdown？

SQLite 适合事实和排序，Markdown 适合可读叙述和 prompt。把两者合并会同时牺牲可读性和可计算性。

### 为什么 known 项还会回来？

掌握不是永久状态。known 表示当前证据强，不表示永远不忘。衰减后的 known 项进入 transfer review，能防止长期遗忘。

## 扩展准则

新增任何会影响长期学习数据的功能时，先回答这些问题：

1. 这条信息属于 SQLite、Markdown，还是只属于临时会话？
2. 写入者是谁：代码、maintainer、用户确认后的 proposal，还是纯 UI？
3. 证据类型是什么：correct、error、gap、introduced，还是 manual？
4. 证据的 modality、assistance、elicitation、outcome 是什么？
5. 它是否应更新 `lastRetrievedAt`？
6. 它是否能通过 projector 重放？
7. 它是否会污染 production / listening / reading 等维度？
8. 用户是否需要 preview 或确认？
9. 备份和恢复后是否仍能解释？
10. 测试是否覆盖“实时更新 == 事件重放”？

如果这些问题回答不清楚，就不要写长期记忆。

## 代码入口

当前主要实现入口：

| 文件 | 作用 |
|---|---|
| `src/db/schema.ts` | SQLite 表结构 |
| `src/db/mastery-values.ts` | mastery 类型、状态、信号枚举 |
| `src/db/mastery-logic.ts` | 纯记账逻辑、证据折叠、retention、projector |
| `src/db/mastery.ts` | DB 写入、查询、rebuild、review 列表 |
| `src/lib/practice-plan.ts` | PracticePlan 生成 |
| `src/agents/tutor.ts` | Tutor prompt 与结构化批改约束 |
| `src/agents/conversation.ts` | Conversation prompt 如何消费 profile 和 review |
| `src/agents/maintainer.ts` | Profile Maintainer |
| `src/profile/profile.ts` | Profile 读写和 conversation slice |
| `src/data-edit.ts` / `src/agents/data-editor.ts` | 学习数据自然语言编辑和受限操作 |
| `src/db/memory-proposals.ts` | 待确认 memory proposal |
| `src/db/can-do-goals.ts` | Can-do goal 证据 |
| `src/lib/backup.ts` | 本地备份导出 |

关键测试：

| 文件 | 覆盖 |
|---|---|
| `src/db/mastery-logic.test.ts` | 计数、证据质量、projector、retention、known 衰减 |
| `src/lib/practice-plan.test.ts` | 辅助递增 / 递减和 transfer 计划 |
| `src/agents/pedagogy-regression.test.ts` | 教学行为关键契约 |
| `src/db/can-do-goals.test.ts` | Can-do goal 证据流 |
| `src/materials/import.test.ts` | 本地材料导入边界 |

## 一句话总结

Converloop 的记忆系统不是“让模型记住更多”，而是让学习证据更可靠：事实进 SQLite，画像进 Markdown，证据进事件账本，复习由代码调度，长期写入可审计、可重算、可确认。
