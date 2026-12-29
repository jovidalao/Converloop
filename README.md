<p align="right">English | <a href="README.zh-CN.md">简体中文</a></p>

<h1><img src="public/icon.png" width="42" height="42" align="absmiddle" alt=""> Converloop</h1>

Practice a conversation you actually need. See the correction next to what you said, keep talking, then come back to the sentence you want to remember.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme-assets/en-hero-dark.webp">
  <img src="docs/readme-assets/en-hero.webp" alt="Converloop showing a coffee order with an inline article correction and a more natural way to ask for oat milk">
</picture>

<p>
  <a href="https://github.com/jovidalao/Converloop/releases/latest"><img src="https://img.shields.io/github/v/release/jovidalao/Converloop?label=release&color=3159f5" alt="Release"></a>
  <a href="https://github.com/jovidalao/Converloop/actions/workflows/ci.yml"><img src="https://github.com/jovidalao/Converloop/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--or--later-lightgrey" alt="AGPL-3.0-or-later"></a>
</p>

**[Download](https://github.com/jovidalao/Converloop/releases/latest)** · **[Website](https://jovidalao.com/converloop)** · **[Design](docs/design.md)** · **[Issues](https://github.com/jovidalao/Converloop/issues)**

**Desktop preview** · These screenshots use sample conversations in the MyGo development build. Installers for macOS and Windows x64 are on the releases page. The Windows installer is self-signed, so SmartScreen may show a warning.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/readme-assets/en-welcome.webp" alt="Try one line"><br><b>Try one line</b><br>Order a coffee and try again with a hint. This example runs offline.</td>
    <td width="50%" valign="top"><img src="docs/readme-assets/en-provider.webp" alt="Choose your AI"><br><b>Choose your AI</b><br>Use a signed-in CLI, a local model server or an API key. Test the connection before you start.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/readme-assets/en-library.webp" alt="Find a situation"><br><b>Find a situation</b><br>Browse 54 situations in nine categories. Save the ones you want to rehearse.</td>
    <td width="50%" valign="top"><img src="docs/readme-assets/en-scene.webp" alt="Give the conversation a goal"><br><b>Give the conversation a goal</b><br>Check the roles and the goal, or write your own scene. The partner stays in character.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/readme-assets/en-book.webp" alt="Keep the better sentence"><br><b>Keep the better sentence</b><br>Look up an expression, save it for review, shadow the speaker or translate a sentence back from your language.</td>
    <td width="50%" valign="top"><img src="docs/readme-assets/en-practice.webp" alt="Practice it again"><br><b>Practice it again</b><br>Revisit mistakes in focused practice, try dictation or retell a story in your own words.</td>
  </tr>
</table>

## Get started

Download the DMG for Apple silicon or Intel, drag Converloop to Applications, then open Settings to choose your learning language and model. Desktop practice has no Converloop subscription. Your AI and speech providers may charge for usage.

### Model options in the preview

| Connection | Setup |
| --- | --- |
| Codex CLI, Claude Code or Antigravity CLI (agy) | Sign in from your terminal. Open the provider to load its CLI catalog, choose a model and test the connection. agy may retain sessions locally. |
| MiniMax M Plan (international) | Use an [M Plan key](https://platform.minimax.io/docs/m-plan/faq) for MiniMax-M4, MiniMax-M3.1-Flash or DeepSeek-Flash. Converloop verifies the plan before sending a prompt and never switches to a metered key. Overage may consume purchased Credits. |
| Ollama or LM Studio | Start the local server, choose **Find models** and select a loaded model. Only loopback addresses are accepted. |
| Cloud API | Choose OpenAI, Claude, Gemini, DeepSeek, OpenRouter or another supported provider. Save the key in the system credential store. |

Choose **Refresh models** under AI settings. ChatGPT sign-in uses the account catalog. Cloud API discovery requires a saved key and an official endpoint. Some services do not expose a catalog. A failed refresh keeps the previous list, and refreshing never changes your selection. Access may depend on your account and quota. Testing sends one short prompt.

[Alibaba Cloud](https://help.aliyun.com/zh/model-studio/coding-plan) and [Zhipu](https://docs.bigmodel.cn/cn/coding-plan/tool/others) restrict their Coding Plans to designated tools. Converloop’s Qwen and GLM connections use separately billed APIs.

Chats and learning records live in local SQLite. Your chosen model can receive messages and relevant learning history. A CLI may use a cloud account, and one turn can involve several requests. Speech recognition and read-aloud have separate settings.

## Continue on another device

Export a backup and quit the other build before switching. Keep the JSON file private. It may contain conversations.

In **Settings → General → Encrypted sync**, generate a key and save it somewhere safe. Choose a dedicated iCloud Drive or OneDrive folder and review the incoming changes and deletions. On an iOS build with folder sync, turn off automatic iCloud sync first, then use the same key and folder in Backup and Transfer.

Each manual sync writes only changes. Chats, turns, saved expressions, mastery items and learning events merge across devices. Deletions travel too. Keep all `.clsync` files and let the drive finish downloading before syncing. The system file provider must allow folder access. Live cloud delivery still needs device testing. See the [data contract](docs/converloop-folder-sync-v1.schema.json).

## Build from source

Use Node.js 24, pnpm 11 and the [Go toolchain](mygo/go.mod). macOS needs Xcode command line tools. Windows x64 needs WebView2, Visual Studio C++ x64 redistributable files and NSIS.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm start
```

Run `pnpm dist` for a local test installer in `release/mygo`. For development, `pnpm dev` hot-reloads the interface and restarts the app on `backend/` changes. In About, opt into automatic downloads from GitHub. Installation requires confirmation and a matching publisher signature.

Desktop versions use `YY.M.N`. The last number counts public builds in that month, starting at 1. For example, `26.12.1` is the first public build of December 2026. Local rebuilds keep the same version. Set the version in `package.json` before tagging the release as `vYY.M.N`.

GitHub Actions builds test installers on pull requests and pushes to main. Pushing a matching version tag publishes the signed, notarized Apple silicon and Intel DMGs and a self-signed Windows x64 installer with SHA-256 checksums. Main and release tags use a stable Windows test certificate and pull requests use disposable certificates. Windows does not trust these signatures by default, so Windows updates must be installed manually. The installer never adds a trusted certificate.

## Contributing and licensing

Read the [design notes](docs/design.md) and [contributor agreement](CLA.md) before opening a pull request. Converloop is available under the [GNU AGPL-3.0-or-later](LICENSE) or a separate [commercial license](COMMERCIAL.md).
