<p align="center">
  <img src="public/icon.png" alt="Converloop 图标" width="112" height="112">
</p>

<h1 align="center">Converloop</h1>

<p align="center"><strong>对话。纠错。记住。循环。</strong></p>

<p align="center">
  一个本地优先的 AI 语言导师，让每一次对话都变成下一次更懂你的练习。
</p>

<p align="center">
  <a href="README.md">English</a> · 简体中文
</p>

<p align="center">
  <a href="https://github.com/jovidalao/Converloop/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/jovidalao/Converloop?style=flat-square&label=release&color=3159f5"></a>
  <img alt="macOS 和 Windows" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-555?style=flat-square">
  <a href="https://github.com/jovidalao/Converloop/actions/workflows/ci.yml"><img alt="构建状态" src="https://img.shields.io/github/actions/workflow/status/jovidalao/Converloop/ci.yml?style=flat-square&label=build"></a>
  <a href="LICENSE"><img alt="AGPL-3.0-or-later" src="https://img.shields.io/badge/license-AGPL--3.0--or--later-2337ff?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://github.com/jovidalao/Converloop/releases/latest"><strong>下载</strong></a> ·
  <a href="https://jovidalao.com/converloop">官网</a> ·
  <a href="docs/design.md">设计文档</a> ·
  <a href="https://github.com/jovidalao/Converloop/issues">问题反馈</a>
</p>

<!--
README 截图 01 — 首屏主图
把下方占位图替换成 1600 × 1000 的 PNG 或 WebP。
使用一段有真实内容的普通对话，同时露出会话历史、消息行内纠错、输入框内的
轻量回复提示，以及从同一位置展开的「回复思路」详情。右上角不要再放独立的 Coach 入口。
内容应自然且不含敏感信息；不要使用设置页、首启引导或空状态。
-->

<p align="center">
  <img src="docs/readme-assets/hero-workspace-placeholder.svg" alt="Converloop 对话工作台截图占位图" width="100%">
</p>

> [!NOTE]
> Converloop 目前处于预览阶段，核心学习闭环已经可以日常使用。现有打包版本提供 macOS 安装包；Windows 会在 CI 中验证，也可以从源码运行。

## 会记住的语言练习

大多数 AI 导师只能回答眼前这句话。Converloop 还会记住这句话暴露出的语言学习情况，而不是你的个人生活，再用可追溯的学习证据决定下一步练什么。

| 1. 对话 | 2. 纠错 | 3. 记住 | 4. 再次使用 |
|---|---|---|---|
| 自然地说或写。回复优先流式返回，让练习仍然像一场对话。 | 纠错贴在你的原句旁边，同时给出更自然的改写和语境内解释。 | 错误、正确使用和表达缺口会成为可追踪的本地学习信号。 | 薄弱点会进入后续对话、专项课、听写和训练，而不是留在孤立清单里。 |

## 为真实语言使用而设计

### 打开就进入有价值的下一步

**「新对话」**是桌面端、iPhone 与 iPad 共享的开始位置。问候、当前练习进度、推荐话题和输入框都集中在这里；某个语法错误反复出现时，一个轻量入口就能直接从学习记录启动专项教学对话。

### 对话在前，教学在旁

Conversation Agent 先接住你想表达的意思，Tutor Agent 在旁边并行工作。混合母语的句子会变成“这个意思应该怎么说”的教学时刻，而不是一片失真的红绿 diff。长对话会滚动摘要，`/btw` 可以插入不影响主线的离档问题。

准备回复时，输入框里的一条轻量提示会给出有用的下一步，又不会抢走对话本身。同一位置的**「回复思路」**会在右侧展开详情，把这条提示延伸成相关联的主思路、其他方向、目标语例句，以及可以复用的常用句式或词组。纠错仍贴在对应的学习者消息上；学习证据、复习和观察结果仍集中在**「学习数据」**页，界面右上角不再设置独立的 Coach 入口。

### 基于证据，而不是神秘的「AI 记忆」

Converloop 用本地 SQLite 保存结构化掌握记录和背后的证据，用 Markdown 保存可读的纯学习档案：学习目标、练习偏好、当前重点、已掌握项、很少尝试的语言动作、近期内容与表达盲区。它不会长期保存身份、工作、地点、关系、兴趣、日常安排或生活事件。模型负责观察和提出建议；计数、状态变化、复习选择和持久化由确定性代码负责。手动「标记为已掌握」只记录学习者的明确覆盖，不会凭空增加一次答对，也不会改写原始证据。

<!--
README 截图 02 — 语境中的回复思路
把下方占位图替换成 1400 × 900 的 PNG 或 WebP。
紧凑截取一轮用户输入及消息行内纠错、输入框轻提示与展开的「回复思路」详情，
确保彼此关联的主思路、其他方向、目标语例句和常用句式或词组在 GitHub 页面内不点开图片也能看清。
-->

<p align="center">
  <img src="docs/readme-assets/conversation-coach-placeholder.svg" alt="消息行内纠错、输入框轻提示与展开的回复思路截图占位图" width="92%">
</p>

### 让对话始终服务语言学习

Converloop 使用一个一致的 AI 对话主体。语气、难度、回复长度和练习方式属于你的学习偏好或当前会话设置，而不是一段会记住个人生活的虚构关系。

### 让薄弱点直接变成下一项活动

复习会回到使用场景。你可以开始普通对话，点击常错语法点在对话中诊断、理解和练习，也可以开启情景演练，或在「对话复练」里用自己的素材复听与听写。训练报告和课程回顾会先预览证据，再决定是否写入长期学习记忆。

<!--
README 截图 03 — 训练或学习记忆
把下方占位图替换成 1400 × 900 的 PNG 或 WebP。
可以选择：(a) 有内容的训练中心，露出情景、听写和闪练；或 (b) 某个反复薄弱点的 mastery
证据时间线。优先选择最能说明“本轮对话如何变成后续练习”的画面。
-->

<p align="center">
  <img src="docs/readme-assets/training-memory-placeholder.svg" alt="训练中心或学习记忆截图占位图" width="92%">
</p>

## 现在可以做什么

| | |
|---|---|
| **对话并得到语境内纠错**<br>流式回复、输入框轻提示与展开的「回复思路」、行内纠错、更自然改写、语法说明、表达缺口教学、会话分支，以及难度和场景调整。 | **积累长期学习记忆**<br>证据时间线、到期复习、已掌握项脚手架、可编辑学习者档案、统计，以及需确认的自然语言数据修改。 |
| **用声音练习**<br>语音输入、朗读、本地与云端语音 provider，以及统一在「对话复练」里的复听与听写。 | **围绕目标训练**<br>一键语法教学对话、情景演练、弱项闪练、专项课、学习项目、自定义 Markdown 训练、节末报告和技能包导入导出。 |
| **选择自己的模型**<br>OpenAI 兼容端点、Anthropic、Gemini、Claude / ChatGPT 订阅登录路径，以及云端或本地语音选项。 | **塑造自己的导师**<br>启用或扩展内置能力，再创建 observer、会话 action 和 reply transformer；运行可审计，长期记忆写入有边界。 |

<details>
<summary><strong>查看完整已实现功能地图</strong></summary>

### 对话与批改

- 对话与两段式批改并行流式运行，可见反馈不等待后台记忆记账。
- 结构化反馈包含完整改正版、更自然说法、错误 span、母语解释、严重程度和稳定 mastery key。
- 输入框内显示一条轻量提示；相邻的「回复思路」会展开与其关联的主思路、其他方向、目标语例句和可复用的常用句式或词组。
- 纠错留在对应的学习者消息上，证据、复习和观察结果仍归「学习数据」页，不再由通用 Coach 面板承载。
- 高价值学习动作保持直接可见，编辑和扩展动作收进紧凑的更多菜单。
- 多会话侧边栏、置顶、日期分组、自动标题、滚动摘要、上下文提示、`/btw`、分支、角色互换和场景控制。

### 会话连续性

- 一个一致的 AI 对话主体；语气、难度、回复长度和练习行为由学习偏好或当前会话设置控制。
- 当前会话历史和滚动摘要只属于当前会话。
- 跨会话只共享语言学习状态，不提炼个人事实或关系经历。

### 学习记忆与复习

- 本地 SQLite 记录掌握项和证据时间线，error / correct / introduced / gap 都可追溯。
- 证据会区分书写、口语、听力、辅助等级、引出方式、自主修正和响应时间；强辅助下的正确回答可审计，但不直接算作独立掌握。
- Markdown 学习者档案只记录明确的学习目标、练习偏好、当前重点、已掌握项、很少尝试的语言动作、近期内容与表达盲区。
- AI preferences 可按对话、批改、课程、阅读帮助等场景影响不同 agent。
- 代码根据薄弱程度和事件派生的 FSRS-lite 稳定度 / 难度模型选出 due review，再自然编进对话和训练。
- 自适应 PracticePlan 会选择提示检索、自由检索或跨情境迁移，并根据上一条证据逐级增加或撤除提示。
- 已掌握项会作为解释和迁移的脚手架，避免系统只盯着错误。
- 学习数据页支持查看证据、手动编辑、自然语言修改预览和确认写入。
- 学习数据页会用本地文本相似度提示可能重复的 mastery key，合并必须由用户确认。
- 课程回顾和训练回写会先预览证据，再由用户确认进入长期记忆。

### 训练与专项课

- 内置训练：情景演练、听写、弱项闪练。
- 听写会把听错词记录到独立听力维度，后续句子可自适应复现这些词。
- 弱项闪练会把到期复习项变成必须主动产出的短任务。
- 自定义训练使用 `converloop/drill@1` Markdown 文档：frontmatter 定义机制，正文定义 prompt。
- 训练可带主题推荐、训练观察者、节末训练报告和导入 / 导出。
- 专项课会新开老师型会话，可围绕语法、表达缺口、今日复盘或用户目标集中练习。
- Task Agent 可把“我要准备面试 / 商务邮件 / 某类表达”生成学习项目和最多 3 个专项课草案。
- 学习项目包含可观察的 Can-do 目标、首次尝试任务和换情境迁移任务。
- 可导入文本、Markdown、CSV、JSON 和 PDF 生成基于真实材料的任务项目。图片只本地预览，通过用户文字说明进入当前纯文本 provider 接口。
- 练习统计卡展示概览、趋势、知识点和易错点。

### 能力、阅读与语音

- 可审计的批改、解释、双语阅读、划词解析、会话动作等内置能力。
- 自定义 observer、action 和 reply transformer；长期记忆写入必须经过 proposal 边界。
- Soniox 流式 STT、OpenAI 兼容转写、本地 Parakeet / Qwen3-ASR、Edge Read Aloud 和 MiMo TTS。

### 桌面体验与本地数据

- 中英文界面、首启引导、主题、accent、命令面板、可编辑快捷键和更新检查。
- 对话、纯学习数据、档案和非密设置可导出为可读 JSON 并恢复；旧版个人记忆和关系记忆不会被导出或恢复。
- API key 和 OAuth token 使用操作系统安全凭据存储，不会进入备份。

</details>

## 本地优先

- **学习历史可检查。** 对话、掌握证据、档案和非密设置保存在本机，并可备份为可读 JSON。
- **密钥单独保存。** API key 和 OAuth token 保存在操作系统安全凭据库中，永远不会写进备份。
- **模型由你选择。** 使用自己的 provider 或兼容端点，不被锁定到应用指定的托管模型。
- **网络边界透明。** 完成请求所需的内容会发给你配置的模型、语音识别或语音合成服务；支持的本地语音 provider 可以让相应流程留在设备上。

## 安装

### macOS

从 [GitHub Releases](https://github.com/jovidalao/Converloop/releases/latest) 下载最新的 Apple Silicon 或 Intel DMG。首次启动后选择语言和水平，再到设置里配置模型 provider。

### Windows

Windows 是一等目标，构建会在 CI 中检查。目前还不发布打包的 Windows 安装包，请暂时按下方步骤从源码运行。

## 从源码运行

### 前置依赖

- Node.js 24
- 通过 Corepack 使用 pnpm 11

```bash
git clone https://github.com/jovidalao/Converloop.git
cd Converloop
corepack enable
pnpm install
pnpm dev
```

`pnpm dev` 会同时启动 Vite 前端和 Electron 主进程 / preload，并在前端改动时
热更新、在原生代码改动时自动重启。开发期间保持这个命令运行，结束时按
`Ctrl+C`。请在实际运行应用的操作系统上安装依赖；语音和凭据相关的原生包按
平台区分，不能在 macOS 与 Windows 之间直接复用 `node_modules`。

### 配置模型 provider

1. 用 `pnpm dev` 启动 Converloop。
2. 打开**设置**，选择模型 provider 和模型。
3. 在应用内填写凭据，或完成可用的 OAuth 登录流程。

凭据会保存在操作系统的安全凭据库中。不要把 provider key 写进 `.env`、
`VITE_*`、shell 历史或源码：Vite 会把 `VITE_*` 值嵌入前端资源。仓库中的
`.env.example` 只有说明，不包含任何凭据。

<details>
<summary><strong>开发命令</strong></summary>

| 命令 | 用途 |
|---|---|
| `pnpm dev` | 启动桌面端与 Vite HMR |
| `pnpm build` | TypeScript 检查并构建前端与 Electron 产物 |
| `pnpm test` | 运行 Vitest |
| `pnpm check` | 运行 Biome 和 TypeScript 检查 |
| `pnpm format` | 应用格式化修复 |
| `pnpm dist` | 用 electron-builder 构建桌面安装包 |
| `pnpm verify:package` | 检查打包结果是否包含原生模块 |

</details>

### 本地打包

```bash
pnpm dist
```

产物写入 `release/`。命令会按当前操作系统打包，并在结束前检查 Electron
归档以及原生凭据 / 语音模块。没有签名凭据时，本地 macOS 包不会签名；官方
发布构建会在 CI 中完成签名和公证。

### 备份或迁移学习数据

使用应用内的**导出**和**导入**在安装之间迁移学习数据。备份包含对话、学习
证据、学习档案和明确支持的非密设置；API key 与 OAuth token 永远不会进入
备份。跨平台交换格式见
[`docs/converloop-portable-backup-v1.schema.json`](docs/converloop-portable-backup-v1.schema.json)。

## 仓库结构

| 路径 | 用途 |
|---|---|
| `src/` | React 前端、学习 Agent、数据库查询和界面 |
| `electron/` | Electron 主进程、preload bridge、IPC handler 和原生模块 |
| `scripts/` | 开发启动器、Electron 打包和产物校验 |
| `docs/design.md` | 公开的产品边界和长期架构原则 |
| `docs/converloop-portable-backup-v1.schema.json` | 公开的学习数据交换 schema |

本地凭据、编辑器启动配置、生成的构建产物和内部排期材料均已加入忽略规则，
不应提交到仓库。

## Converloop 如何构建

Converloop 使用 Electron、React 19、TypeScript、Vite、SQLite（Node 内置 `node:sqlite`）+ Drizzle、Zod、Vitest 和 Biome。

它的架构铁律很简单：

> Conversation Agent 读 Markdown，Tutor Agent 读 SQLite；代码写 SQLite，维护 Agent 写 Markdown。LLM 只观察和提出建议，记账归代码。

| 文档 | 内容 |
|---|---|
| [docs/design.md](docs/design.md) | 当前产品形态、核心设计原则和后续开发指导 |
| [docs/converloop-portable-backup-v1.schema.json](docs/converloop-portable-backup-v1.schema.json) | 学习数据交换 schema |

这让 `mastery_key` 能跨句稳定，也让学习状态变化可追溯、可测试。当前产品形态与长期设计原则见 [docs/design.md](docs/design.md)，实现细节以代码和测试为准。

## 参与贡献

欢迎贡献。改动应保持小步并服务学习闭环；prompt、schema、migration 和 provider 细节以代码和测试为准。提交 Pull Request 前请运行：

```bash
pnpm check
pnpm test
```

外部贡献依据[贡献者许可协议](CLA.md)接受。

提交 Pull Request 前也请确认 diff 中没有凭据、本机绝对路径、签名证书、生成的
`release/` 产物或内部排期材料。

## 许可证

Converloop 采用双重许可：

- **开源 —— [GNU AGPL-3.0-or-later](LICENSE)。** 你可以依据 AGPL 使用、修改和分发这个开源项目。
- **商业许可。** 对于无法遵守 AGPL 的用途，例如闭源分发，另提供单独的专有许可，详见 [COMMERCIAL.md](COMMERCIAL.md)。
