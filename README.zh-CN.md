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

**[下载](https://github.com/jovidalao/Converloop/releases/latest)** · **[官网](https://jovidalao.com/converloop)** · **[设计说明](docs/design.md)** · **[反馈问题](https://github.com/jovidalao/Converloop/issues)**

**桌面开发预览** · 以下截图来自 MyGo 开发版，使用示例对话。macOS 和 Windows x64 安装包见发布页。Windows 安装包为自签名，SmartScreen 可能弹出警告。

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
    <td width="50%" valign="top"><img src="docs/readme-assets/zh-book.webp" alt="回看自己的表达"><br><b>回看自己的表达</b><br>在句子本里查词收藏、安排复习、录音跟读，或根据母语提示回译。</td>
    <td width="50%" valign="top"><img src="docs/readme-assets/zh-practice.webp" alt="换种方式再练"><br><b>换种方式再练</b><br>把易错点拿出来单练，也可以听写，或用自己的话复述故事。</td>
  </tr>
</table>

## 开始使用

按芯片选择 Apple 芯片版或 Intel 版 DMG，将 Converloop 拖进「应用程序」。在设置中选择练习语言和模型。桌面练习无需订阅 Converloop，AI 和语音服务可能按用量收费。

### 开发预览版的模型选项

| 接入方式 | 如何连接 |
| --- | --- |
| Codex CLI、Claude Code、Antigravity CLI（agy） | 在终端登录，打开提供方后自动读取 CLI 模型列表。选定模型后点「测试连接」。agy 可能在本机保留会话。 |
| MiniMax M Plan（国际站） | 使用 [M Plan 专用密钥](https://platform.minimax.io/docs/m-plan/faq)。支持 MiniMax-M4、MiniMax-M3.1-Flash、DeepSeek-Flash。发送前验证套餐，不会切换到按量密钥。额度用尽后可能使用已购 Credits。 |
| Ollama 或 LM Studio | 启动本地服务，点「查找本地模型」，选择已加载的模型。仅接受本机回环地址。 |
| 云端 API | 可选 OpenAI、Claude、Gemini、DeepSeek、OpenRouter 等服务。密钥存放在系统凭据库中。 |

在「设置 → AI 模型」中点「刷新模型列表」。ChatGPT 登录使用账号目录，云端 API 需要先保存密钥并使用官方地址。部分服务不提供目录，刷新失败会保留上次结果。刷新不会自动更换已选模型。目录中的模型仍可能受账号权限和额度限制，测试连接会发出一次简短请求。

[百炼](https://help.aliyun.com/zh/model-studio/coding-plan) 和 [智谱](https://docs.bigmodel.cn/cn/coding-plan/tool/others) 的 Coding Plan 限定了适用工具。Converloop 中的通义千问和智谱入口使用普通 API，费用单独计算。

对话和学习记录保存在本机 SQLite。所选模型会收到消息和相关学习记录。本机 CLI 也可能连接云端，一轮练习可能调用多次。语音输入和朗读各自独立设置。

## 在设备间继续学习

切换版本前先导出备份并退出原应用。JSON 备份可能含有私人对话，请妥善保管。

在 **设置 → 通用设置 → 加密同步** 生成密钥，另存到安全位置。选择 iCloud 云盘或 OneDrive 中的专用文件夹，核对收发和删除数量后同步。在支持文件夹同步的 iOS 版本中，先关闭原有的 iCloud 自动同步，再从「备份与迁移」使用同一密钥和文件夹。

每次手动同步只写入变更。对话、消息、查词收藏、掌握项和学习事件会合并，删除也会传递。保留所有 `.clsync` 文件，等待云盘下载完成再同步。系统文件提供商需要支持文件夹读写，真实云盘互通仍待验收。详见[数据协议](docs/converloop-folder-sync-v1.schema.json)。

## 从源码运行

安装 Node.js 24、pnpm 11 和 [Go 工具链](mygo/go.mod)。macOS 需 Xcode 命令行工具，Windows x64 需 WebView2、Visual Studio C++ x64 运行库分发文件和 NSIS。

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm start
```

`pnpm dist` 在 `release/mygo` 生成本地测试安装包。日常开发使用 `pnpm dev`，界面会热更新，改动 `backend/` 会自动重启应用。可在「关于」开启 GitHub 自动下载更新，验证签名并确认后重启安装。

桌面版采用 `年.月.当月公开构建序号`。年份取后两位，月份不补零，序号每月从 1 开始。例如 `26.12.1` 表示 2026 年 12 月的第一个公开构建。本地重打包不递增。发布前更新 `package.json`，Git 标签加上 `v` 前缀。

GitHub Actions 在 PR 和 main 推送时生成测试安装包。推送匹配版本的标签后，自动发布已签名并通过公证的 Apple 芯片和 Intel 版 DMG、自签名的 Windows x64 安装包及 SHA-256 校验文件。Windows 包在 main 和版本标签上使用固定测试证书，PR 使用一次性证书。Windows 默认不信任这些证书，安装器不会添加信任，因此 Windows 更新需手动安装。

## 贡献与许可

提交改动前请阅读[设计说明](docs/design.md)和[贡献者协议](CLA.md)。项目采用 [GNU AGPL-3.0-or-later](LICENSE) 开源许可，也提供独立的[商业许可](COMMERCIAL.md)。
