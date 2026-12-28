<p align="right"><a href="README.md">English</a> | 简体中文</p>

<h1><img src="public/icon.png" width="42" height="42" align="absmiddle" alt=""> Converloop</h1>

把明天要说的话，今天先练一遍。说错的地方就标在原句旁，先把话聊完，再回来看怎么说更自然。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme-assets/zh-hero-dark.webp">
  <img src="docs/readme-assets/zh-hero.webp" alt="在咖啡店对话中，Converloop 标出缺少的冠词，并给出换燕麦奶的自然说法">
</picture>

<p>
  <a href="https://github.com/jovidalao/Converloop/releases/latest"><img src="https://img.shields.io/github/v/release/jovidalao/Converloop?label=release&color=3159f5" alt="Release"></a>
  <a href="https://github.com/jovidalao/Converloop/actions/workflows/ci.yml"><img src="https://github.com/jovidalao/Converloop/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--or--later-lightgrey" alt="AGPL-3.0-or-later"></a>
</p>

**[下载 Mac 版](https://github.com/jovidalao/Converloop/releases/latest)** · **[官网](https://jovidalao.com/converloop)** · **[设计说明](docs/design.md)** · **[反馈问题](https://github.com/jovidalao/Converloop/issues)**

**桌面开发预览** · 以下截图来自 MyGo 开发版，使用示例对话。当前可下载的 macOS v0.1.1 还不包含这次更新。Windows 版仍在开发中。

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/readme-assets/zh-welcome.webp" alt="先试一句"><br><b>先试一句</b><br>点一杯咖啡。少说了一个 a？看完提示再试一次。示例在本机运行。</td>
    <td width="50%" valign="top"><img src="docs/readme-assets/zh-provider.webp" alt="选自己的 AI"><br><b>选自己的 AI</b><br>选已登录的命令行工具、本机模型或 API 密钥，测试连接后再开始。</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/readme-assets/zh-library.webp" alt="挑个场景"><br><b>挑个场景</b><br>从九类、54 个场景中挑一个，把想反复练的收藏起来。</td>
    <td width="50%" valign="top"><img src="docs/readme-assets/zh-scene.webp" alt="带着目标开口"><br><b>带着目标开口</b><br>先看双方身份和目标，也可以自己写情境。对方会一直扮演同一个角色。</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/readme-assets/zh-book.webp" alt="回看自己的表达"><br><b>回看自己的表达</b><br>在句子本里搜索改写、听朗读、看解释，点标题回到当时的对话。</td>
    <td width="50%" valign="top"><img src="docs/readme-assets/zh-practice.webp" alt="换种方式再练"><br><b>换种方式再练</b><br>把易错点拿出来单练，也可以听写，或用自己的话复述故事。</td>
  </tr>
</table>

## 开始使用

按芯片选择 Apple 芯片版或 Intel 版 DMG，将 Converloop 拖进「应用程序」。在设置中选择练习语言和模型。桌面练习无需订阅 Converloop，AI 和语音服务可能按用量收费。

### 开发预览版的模型选项

| 接入方式 | 如何连接 |
| --- | --- |
| Codex CLI 或 Claude Code | 先在终端登录。检测只检查可执行文件，测试连接会通过所选账号和模型发送一句简短请求。 |
| Ollama 或 LM Studio | 启动本地服务，点「查找本地模型」，选择已加载的模型。仅接受本机回环地址。 |
| 云端 API | 可选 OpenAI、Claude、Gemini、DeepSeek、OpenRouter 等服务。密钥存放在系统凭据库中。 |

对话和学习记录保存在本机 SQLite。所选模型会收到消息和相关学习记录。本机 CLI 也可能连接云端，一轮练习可能调用多次。语音输入和朗读各自独立设置。

切换版本前请先备份。JSON 备份可能包含私人对话。保存到 iCloud 云盘或 OneDrive 文件夹后，需要在另一台设备手动导入，数据不会自动合并。

## 从源码运行

现有 Electron 桌面版使用 Node.js 24 和 pnpm 11。

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm dev
```

## 贡献与许可

提交改动前请阅读[设计说明](docs/design.md)和[贡献者协议](CLA.md)。项目采用 [GNU AGPL-3.0-or-later](LICENSE) 开源许可，也提供独立的[商业许可](COMMERCIAL.md)。
