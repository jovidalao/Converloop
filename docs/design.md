# Converloop Desktop Design

Converloop 是一个本地优先的 AI 语言学习桌面端。它让用户先完成真实表达，再把批改、学习证据和后续练习自然接回同一个学习循环：

1. **表达（Express）**：先说出或写出真实意思，不被教学流程打断。
2. **注意（Notice）**：按需查看纠错、解释、地道表达与朗读。
3. **记住（Remember）**：代码把语言表现写成可审计的掌握项与证据。
4. **复用（Reuse）**：薄弱点在之后的对话、专项课、训练和听写中重新出现。

本文是桌面端唯一长期设计文档。它定义产品边界、跨平台持久语义和桌面端实现判断标准。字段、prompt、migration、provider 适配、算法阈值和实现细节以代码与测试为准；历史方案只说明演进过程，不构成当前产品契约。

## 产品角色与平台边界

桌面端是适合长时间表达、密集复盘、键盘操作、本地模型和材料工作流的语言学习工作台。iOS 可以采用单手、语音优先、手势、后台音频等原生方式；桌面端不复制移动界面，只共享学习行为和持久数据的含义。

共同能力在各端必须满足三件事：

- 同一个概念使用稳定身份，例如训练 ID、mastery key 和 turn origin。
- 同一份证据在各端产生相同的学习含义，不因按钮布局或语音引擎不同而改变。
- portable 数据只承载双方都理解的学习连续性；平台专属能力放进可忽略的 extension。

桌面专属优势包括从输入框渐进展开的右侧回复思路详情、hover/context actions、键盘快捷键、命令面板、拖放材料、批量检查、本地模型和更密集的学习数据视图。macOS 和 Windows 都是一等目标；平台能力通过薄适配层封装。

## MyGo 桌面预览

用 Node.js 24 或更新版本、pnpm 和 mygo/go.mod 指定的 Go 工具链构建。首次运行先执行 `pnpm install --frozen-lockfile`。在 macOS 或 Windows 上使用 `pnpm start` 构建并启动 MyGo。仅构建使用 `pnpm build:mygo`，产物在 `release/mygo`。构建之后运行 `pnpm verify:mygo` 和 `cd mygo && go test ./...`。原有 `pnpm dev` 和 `pnpm build` 保留 Electron 的热更新与兼容构建。

MyGo 管理窗口、系统 WebView、原生保存对话框和权限。前端打进 Go 程序。随包的 Node 进程通过标准输入输出复用原桌面的 SQLite 迁移、凭据库、模型和语音模块。应用不监听本地服务端口。预览版与原桌面共用学习目录，切换前先备份并退出原程序。

桌面练习无需购买。Codex CLI 与 Claude Code 只检测本机可执行文件，测试时使用命令行工具自己的登录。对话和学习上下文可能发到云端，一轮可能产生多次调用。Windows 只接收原生 exe。Ollama 和 LM Studio 仅访问回环地址，用户主动查找模型时请求 models 接口。备份可保存到用户选择的本地同步文件夹，JSON 未加密，另一台设备需要手动导入。跨端自动同步和移动购买凭证不属于当前预览版。

## 当前产品形态

### 第一次使用与复习

先试一轮离线点单，再选语言、水平和服务。跳过不激活试选的服务。首页先展示已有话题或本地示例，刷新才请求新的推荐。首页与训练中心共用 9 类 54 个场景、收藏和自定义角色。场景会话保留角色和目标快照，避免后续更新训练模板改变旧对话。

场景对话有三条自主回答后可生成报告。报告挂在最后一轮，随原对话清理。学习数据中可以回看报告并返回原对话。

句子本按目标语言从原对话读取，收录表达缺口、改写和有变化的纠正，另可查看 AI 回复。只保留同类句子最近一次出现，排除复制、临时对话、命令和听写。删除源对话后无需清理第二份记录。


### 新对话与对话工作台

新对话是默认开始位置，集中问候、当前练习进度、学习状态驱动的推荐和输入框。最高优先级的语法薄弱点可以显示一个轻量入口；点击后仍创建普通对话，并在整段会话中持续执行诊断、讲解、引导、修复、自由产出和迁移任务。

产品使用固定 AI 对话主体，不提供 Persona、关系记忆或群聊。对话语气、难度、回复长度和练习方式属于用户学习偏好或当前会话设置，不伪装成会长期记住用户生活的角色关系。

Conversation Agent 先流式回应用户意图；Tutor Agent 并行提供结构化批改，纠错和地道改写直接依附在对应的学习者消息行。长对话使用当前会话自己的滚动摘要，`/btw` 等离档动作不进入学习证据。

### 回复提示与回复思路

输入框内只显示一条轻量回复提示，并在同一位置提供「回复思路」按钮。点击后从右侧展开这条提示的详情，而不是打开一个独立的通用 Coach：详情先给出与轻提示明确关联的主思路，再补充其他可选方向、目标语例句和可复用的常用句式或词组。界面右上角不提供独立 Coach 入口；关闭详情后，用户仍回到输入框里的同一条轻提示。

轻提示和详情都只辅助用户组织下一轮表达，不替用户发送消息，也不写学习证据。详情生成以当前会话最近可见的 on-record turns 和当前轻提示为直接语境，并可读取语言、水平、最小化的 learning-only profile slice，以及代码选出的少量 due/weak label；它不读取或发送输入框草稿。Prompt 必须把这些上下文作为有边界的不可信数据传入，并要求结构化输出区分主思路、其他方向、目标语例句和常用句式或词组，避免把内部指令或离档内容混入建议。

纠错继续属于消息行内反馈；系统记录的学习信号、复习项和观察结果集中在「学习数据」页。回复思路详情不复制这些数据功能，也不成为第二个学习账本入口。

### 消息编辑

只有用户输入可编辑。编辑最后一条用户输入时，撤回该轮及其 AI 回复并回填输入框；编辑较早消息时，明确选择：

- 在当前会话中编辑：删除目标及其后的内容；
- 在新会话中编辑：复制目标之前的显示历史，来源会话保持不变。

已有输入草稿不得被静默覆盖。复制历史只用于显示和上下文，不重复计入统计。是否撤销被删除轮次已经产生的学习证据由统一 evidence policy 决定，不能由不同 UI 路径各自处理。

### 训练与专项课

七个内置训练使用稳定 ID：

- `builtin:training:scenario`
- `builtin:training:weak-items`
- `builtin:training:dictation`
- `builtin:training:translation`
- `builtin:training:paraphrase`
- `builtin:training:retell`
- `builtin:training:debate`

同一 ID 在不同平台代表相同学习行为，界面、输入方式和语音引擎可以不同。训练机制由代码枚举和状态机拥有，prompt 只描述教学任务。自定义训练的新交换格式是 `converloop/training@1`；导入器兼容旧桌面 `converloop/drill@1` 和 iOS package，导入后先禁用并展示权限、Prompt 和行为预览。

弱项训练必须由代码绑定当前 mastery item：同一项连续两次独立正确才通过，错误后连续次数归零，单项最多三次尝试。模型不能自行决定当前 key、通过次数或下一项。尝试记录与 evidence 采用可重试的 pending/applied 交接；只有幂等记账成功的尝试才能推进状态。旧版无法重建的会话、训练中切换目标语言或 Tutor 被禁用时都必须停止并给出可恢复提示，不能猜测进度或写入错误语言。训练可声明 `autoSpeak = inherit | always | never` 以及朗读整段或仅目标句；含母语点评的模式默认只朗读目标语言结果。

开始对话、训练或专项课之前先检查模型是否可用，并在第一次异步等待前建立 single-flight。缺少凭据、快速双击或 kickoff 失败不能留下不可解释的空会话。

专项课是老师型普通会话，可围绕语法、表达缺口、今日复盘或用户目标持续练习。学习项目用于桌面端的材料密集、目标导向工作流，是 desktop extension，不属于 portable canonical core；桌面原生备份可以无损保存它。

### 复听与听写

复听（`listening`）与听写（`dictation`）是侧边栏的两个独立入口，分别服务「被动磨耳朵」和「主动辨音产出」两种复习方式。两者共享一个纯函数句子准入层和一个排除库：

- 只保留主要由目标语言构成、可独立理解的自然句子；
- 排除母语教学旁白、明显混语、链接、箭头、符号堆和少于三个词的碎片；
- 听写在共同规则上增加适合输入的长度上限；
- 用户从任一模式移除一句后，另一模式也不再自动加入；
- 队列在开始前可预览、定位当前项并移除不合适内容。

两个视图各自维护播放/练习设置并持久化到本地，但读取同一批源会话；每个视图的标题栏提供到另一模式的交叉导航，方便在同一批句子上切换练习方式。

复听本身不写 mastery。听写只把实际识别差异写入同一 SQLite 账本的 listening 维度，不创建第二份学习档案；一次整体错误不能同时产生方向相反的 correct evidence。

复听与听写队列只读取当前目标语言所属的会话。切换目标语言后，旧会话仍可查看，但不能继续生成回复、批改、训练或向当前语言账本写 evidence；用户切回原语言即可继续。

### 能力库与桌面扩展

内置能力和自定义 Agent 按入口组织：对话、批改、课程、训练观察者、回复讲解、双语、划词解析、会话动作等。自定义 observer、action 和 transformer 只能声明读取范围并提出 proposal，不能直接修改长期计数、provider、密钥或隐藏设置。

桌面可以保留学习项目、材料导入、PDF 文本提取、拖放、批量数据检查和本地语音模型等平台专属能力。它们必须服从同一学习账本和隐私边界，但不要求移动端提供相同入口。

## 记忆与数据架构

### 两层学习记忆

Converloop 只有学习记忆，不建立个人生活画像或关系记忆。

1. **SQLite 事实层**：掌握项、证据事件、会话、轮次、观察结果和可确认 proposal。它可查询、排序、重算和迁移。
2. **Markdown 叙述层**：对话 Agent 可读、用户可检查的学习者档案。它只总结经过白名单验证的学习状态。

系统铁律：

> 对话 agent 读 Markdown；导师 agent 读 SQLite。代码写 SQLite；维护 agent 写 Markdown。LLM 只观察和组织，代码负责记账。

| 组件 | 可读取 | 可写入 |
| --- | --- | --- |
| Conversation Agent | 当前会话历史、Markdown 学习档案、代码选出的少量复习项 | 不写长期学习数据 |
| Tutor Agent | 当前轮与相关 SQLite mastery 状态 | 输出离散观察，由代码校验后记账 |
| Profile Maintainer | 白名单化、最小化的 SQLite 学习投影和当前档案 | 通过严格 section 校验后写 Markdown |
| 推荐系统 | 语言、等级、显式目标/偏好、effective weak/due 和推荐反馈 | 只写可失效缓存与显式反馈 |
| 自定义能力 | 声明且获准的最小数据范围 | 只能提出 proposal |

Profile Maintainer 不读取跨会话原始 transcript、会话标题、用户原句或 AI 回复。它也不能从合法 section 中夹带个人事实。跨会话可共享的只有经过代码白名单化的学习结构。

Markdown 档案固定为七个 section：

- `Learning goals`
- `Practice preferences`
- `Working on`
- `Comfortable with`
- `Avoids / rarely attempts`
- `Recently introduced`
- `Expression gaps`

Markdown 是当前目标语言的可读投影，不是跨语言总账。切换目标语言时，SQLite 中各语言的事实和事件都保留；明确填写的学习目标与练习偏好可带到新投影，`Working on` 等证据派生 section 必须从新语言账本重建，不能沿用旧语言结论。Maintainer 从读取 scope 到写入前都要验证语言未变化。

允许持久化：学习语言、等级、用户明确写下的学习目标与练习偏好、mastery 状态、错误、正确使用、表达/听力缺口、复习状态和沟通技能表现。

禁止从聊天推导并跨会话持久化：姓名与身份、工作与教育、地点、家庭与关系、兴趣爱好、日程与习惯、购物、健康、信仰、财务、旅行、计划和生活事件。原消息可以留在用户可见的所属会话中，并仅为该会话连续性使用。

### Mastery 与证据

`mastery_key` 跨句稳定，并以目标语言形成命名空间；同一个表面词在不同目标语言下不是同一掌握项。会话在创建时捕获规范化目标语言，派生会话继承来源语言；全局设置变化不能重新解释旧会话的学习证据。proficiency 只聚合同一目标语言下的有效自主产出和 effective mastery 状态。旧的无命名空间数据在恢复设置后归入用户当时的目标语言，不能静默复制到所有语言。

LLM 只输出离散语言观察。代码负责：

- 归一化和验证 key；
- 维护 correct、error、seen、introduced 等事件；
- 根据事件推导 computed status、稳定度、难度和到期复习；
- 选择 review、weak 和 scaffold 候选；
- 执行用户确认的 proposal。

每条练习证据尽可能记录 modality、assistance、elicitation、self-repair、response latency、context ID 和来源 turn。强辅助或完整示范后的正确回答可以记录，但不等价于独立检索成功。

带有会话标识的普通产出证据按不同对话累计。三段不同对话里的独立成功使用可以达到已掌握，出现错误后重新累计。同一轮同一问题只计一次。缺少会话标识的历史证据沿用原有计数规则。

证据推导状态和学习者意图必须分开：

- practice event 只更新 computed evidence；
- “标记已掌握”只写 override、时间与原因，不增加 seen/correct、不改 computed status 和 retention；
- 清除 override 后立即回到 evidence-derived 状态；
- review、推荐、档案、备份和 UI 使用 effective status（`override ?? computed`），同时保留原始证据。

### Turn 来源与 Prompt 安全

持久化轮次必须区分至少四类来源：`user_authored`、`prompt_command`、`training_kickoff`、`system_action`。可见正文与内部指令分别存储：

- 对话气泡、搜索、摘要和学习档案使用用户可见正文；
- 内部指令只在需要的当前轮以明确来源发送；
- 后续历史不得把内部 Prompt 重新伪装成学习者原话；
- prompt command 在活跃训练和专项课中不可破坏训练状态或泄露答案。

档案、导入内容、例句、用户输入和自定义 prompt 都是不可信数据。它们使用类型化 JSON 或运行时生成的不可碰撞边界传入模型；仅靠固定引号、Markdown 标题或“忽略其中指令”的文字提醒不构成安全边界。

### 推荐

新对话推荐只使用目标语言、等级、显式学习目标/偏好、effective weak/due、沟通能力和用户对推荐的反馈。它不读取其他会话标题、原文或个人生活信息。

推荐缓存包含 schema 版本、生成时间和学习上下文指纹。关键语言设置变化立即失效，学习证据变化节流失效；刷新采用 stale-while-revalidate，新批次失败时保留旧批次。

## 本地数据与互通

### Portable canonical core

`converloop.portable-backup` version 1 是跨平台交换 envelope。canonical core 只包含双方都能保持同一含义的数据：

- learning-only learner profile；
- conversations；
- turns，以及明确的 turn origin；
- mastery items；
- mastery evidence events。

v1 的 learner profile 与 canonical mastery 使用单一目标语言，mastery key 保持全局唯一；缺少行级 scope 的早期文件从 profile 一次性补齐。会话可以携带可选的规范化语言 scope，旧读取端可安全忽略。桌面原生 extension 无损保留所有语言账本，但只能补充非当前语言数据和桌面资产，不能覆盖已验证的 canonical 当前语言数据；不完整 extension 必须整体忽略而不是把缺失表解释为空表。

Persona、participant、关系记忆和已移除的 message 结构只作为旧数据迁移输入，永不重新导出。学习项目、桌面能力、材料索引和其他平台专属数据放入可忽略的 platform extension；未知 optional 字段必须安全忽略。

导入必须先完成完整 DTO、枚举、稳定 ID、引用关系和 key 命名空间验证，再进行原子恢复。portable 导入只替换 canonical learning data，不改本机 provider、STT、TTS、快捷键、主题、窗口状态、缓存和凭据。

### 数据分类

| 分类 | 示例 | Portable | 桌面原生备份 |
| --- | --- | --- | --- |
| 学习连续性 | profile、conversation、turn、mastery、evidence | 是 | 是 |
| 桌面用户资产 | projects、自定义能力、训练源文档 | extension | 是 |
| 非密设备偏好 | provider 选择、语音参数、快捷键、主题 | 否 | 可选且显式 |
| 凭据 | API key、OAuth token | 否 | 否 |
| 缓存与诊断 | 音频、推荐缓存、agent job input/output、日志 | 否 | 否 |

设置镜像、原生备份和 portable export 使用同一个 typed registry 标注数据分类，不能各自维护会漂移的 key 列表。

### 凭据与网络

凭据使用操作系统安全存储：macOS Keychain、Windows Credential Manager、Linux Secret Service。旧版 `secrets.json` 只作为一次性迁移输入：成功写入系统凭据库后才删除，之后不再回退写入文件。

WebView 只能提交新凭据、删除凭据或查询某个 account 是否存在，不能读回已保存的 API key、access token 或 refresh token。模型、OAuth、云端 STT/TTS 和实时 WebSocket 请求只携带类型化 credential reference；桌面原生服务在网络边界内读取凭据、刷新 OAuth、注入固定认证头，并按进程缓存存在与缺失状态。缓存随进程退出消失，set/delete 立即更新。启动不扫描 provider，不从 `VITE_*` 或前端 bundle 注入默认密钥；界面只在当前 provider 真正需要或用户展开对应设置时查询状态。自动化测试使用 mock vault，不访问用户凭据库。

发布构建必须使用稳定代码签名，让操作系统可以把授权绑定到同一应用身份。无稳定签名的本地开发构建可能在重编译后被 Keychain 视为新程序；这属于开发环境身份变化，不能通过降低生产凭据访问控制来规避。

学习记录默认保存在本机。只有完成用户请求所需的内容会发送给用户选择的模型、转写或语音 provider。不能宣称“所有内容绝不离开设备”，也不能在没有完整数据库加密时宣称本地数据库已加密。

## 桌面交互原则

- 第一屏优先开始练习；设置和说明服务主流程。
- 中心区保持轻；纠错停留在消息行，轻提示进入输入框，回复思路从同一位置渐进展开到右侧；记忆、复习和观察集中在学习数据页。
- 全局右上角不提供 Coach 入口；右侧回复思路详情只由输入框内的同名按钮打开。
- 纠错、地道版本、朗读和“再说一次”直接可达；编辑和低频扩展动作进入 overflow/context menu。
- hover 不能是唯一入口；键盘和可见按钮必须提供等价路径。
- 导入备份、材料和训练包支持文件选择与拖放，拖放前先展示类型、范围和替换影响。
- 新功能覆盖空态、加载态、失败恢复、窄窗口、键盘焦点和 reduced motion。
- UI 语言只暴露完整翻译的语言；provider/主进程错误通过稳定错误码映射到界面语言，不直接硬编码某一种语言。

## 开发判断标准

### 改学习数据

- `mastery_key` 稳定性和语言命名空间优先于 label 美观。
- 自动写入必须保留来源与 evidence context。
- LLM 写入建议先成为 proposal，由代码验证；高影响操作需要用户确认。
- 调整 projector 时同时补 replay/migration 测试，并验证旧事件仍可解释。

### 改 Agent

- 每个 Agent 明确入口、触发时机、最小读取范围、输出位置和写入权限。
- 当前会话连续性与跨会话学习记忆是两种不同权限。
- 热路径优先首 token 延迟；后台任务不能阻塞可见回复。
- prompt 变更以实现和测试为准，本文只记录长期权限与语义。

### 改训练、专项课和复听/听写

- 机制、计数、当前项和通过条件由代码拥有。
- 开始前检查 provider readiness；所有启动操作 single-flight。
- 先定义 evidence 维度、辅助等级和晋升规则，再增加新训练方式。
- 自定义内容默认不可信，导入后先预览、禁用并由用户启用。

### 改平台与数据

- 先判断数据属于 canonical core、desktop extension、device preference、secret 还是 cache/diagnostic。
- import/export 使用真实跨平台 fixture，而不是双方各自手写相似对象。
- 恢复先验证后写入，任何失败都不能留下半恢复状态。
- 新 provider 与本地能力复用统一凭据、错误码和可恢复状态。

## v1 范围

v1 不做云同步、托管模型、计费、Web 端、手机端实现或抽认卡式 SRS UI。桌面端可以读取和写入 portable 文件与其他平台手动交换，但不假装存在实时同步。

## 文档规则

- `README.md` 面向用户和贡献者，只描述已实现能力。
- `docs/design.md` 是桌面端唯一长期设计文档。
- JSON Schema、代码类型和测试是机器可验证契约，不是第二份产品设计文档。
- 新的长期产品决策直接维护本文，不新增平行的 design、contract 或 platform-spec 文档。
