# Cross-Platform Rounded Icon Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Use the approved macOS rounded-rectangle treatment on every visible Converloop logo surface, including packaged macOS builds, Windows native resources, browser UI, About, and READMEs.

**Architecture:** Preserve the supplied full-canvas artwork byte-for-byte at `assets/brand/app-icon-source.png`. Make `public/icon.png` the deterministic rounded visible master, and regenerate the complete tracked Tauri desktop family and favicon from it. Tests enforce the source hash, visible-master geometry, proportional alpha bounds, platform container representations, and consumer references.

**Tech Stack:** PNG/RGBA, Pillow, Tauri CLI v2, ICNS, ICO, TypeScript, Vitest.

---

### Task 1: Encode the shared rounded silhouette

**Files:**
- Modify: `src/app-icon-assets.test.ts`

- [ ] Add `assets/brand/app-icon-source.png` as the authoritative source and require its existing SHA-256 hash.
- [ ] Require `public/icon.png` to be the 1024 px rounded master with 100 px transparent margins, transparent corners, and opaque center edges.
- [ ] Require shared Tauri PNGs and all Windows `Square*Logo.png`/`StoreLogo.png` files to preserve proportional transparent margins and transparent corners.
- [ ] Run `pnpm exec vitest run src/app-icon-assets.test.ts` and verify failure because the current Windows/shared/public assets are still full-bleed.

### Task 2: Regenerate every visible asset

**Files:**
- Create: `assets/brand/app-icon-source.png`
- Modify: `public/icon.png`
- Modify: `public/favicon-32x32.png`
- Modify: `src-tauri/icons/*`
- Delete: `src-tauri/icons/icon-macos.png`

- [ ] Copy the existing full-canvas source byte-for-byte to `assets/brand/app-icon-source.png`.
- [ ] Replace `public/icon.png` with the approved 1024 px rounded master.
- [ ] Run `pnpm tauri icon public/icon.png` in a temporary directory and copy only the tracked desktop PNG, ICNS, ICO, and Windows Square/Store assets into `src-tauri/icons`.
- [ ] Copy the generated 32 px rounded representation to `public/favicon-32x32.png`.
- [ ] Remove the redundant platform-only master because `public/icon.png` is now the common visible master.
- [ ] Update deterministic asset hashes and run the targeted test to verify GREEN.

### Task 3: Verify development and packaged output

**Files:**
- Verify: `src-tauri/target/debug/converloop`
- Verify: `src-tauri/target/release/bundle/macos/Converloop.app`
- Verify: generated Windows ICO and Square/Store PNGs

- [ ] Run `pnpm test`, `pnpm check`, `pnpm build`, and `cargo test --manifest-path src-tauri/Cargo.toml`.
- [ ] Run `pnpm tauri build` and inspect the bundled `.app` resource to confirm its ICNS hash matches the regenerated rounded resource.
- [ ] Decode the ICO entries and inspect representative 16, 32, 48, and 256 px Windows images for transparent corners and balanced scale.
- [ ] Run `pnpm tauri dev` once more and confirm the Dock result remains the approved rounded appearance.
- [ ] Run `git diff --check` and review the final file scope.
