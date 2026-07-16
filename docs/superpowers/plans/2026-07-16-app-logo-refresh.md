# App Logo Refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace every Converloop desktop app-logo surface with the supplied 1024 × 1024 artwork and generate standards-compliant macOS and Windows icon resources from that single source.

**Architecture:** Store the authoritative artwork at `public/icon.png`, use the repository-pinned Tauri CLI to generate native desktop containers and platform PNGs in a temporary directory, and copy only the desktop assets already tracked by this repository. Keep asset integrity and consumer references covered by `src/app-icon-assets.test.ts`, then verify the complete family visually and through the normal repository checks.

**Tech Stack:** PNG, ICNS, ICO, Tauri CLI v2, TypeScript, Vitest, Node.js binary APIs, React/Vite.

## Global Constraints

- The supplied `AppIcon.png` is the authoritative artwork; preserve its composition, color, gradients, and facial details.
- Do not redraw, regenerate, crop, pre-mask, or stylistically simplify the artwork.
- The separate `ConverloopIOS` project is out of scope.
- Keep all existing Tauri icon filenames and packaging targets.
- Do not add generated Android or iOS resources.
- Do not change application behavior, product identity text, bundle identifier, or version.
- AI image generation is not used; all transformations are deterministic.

## File Map

- Create `public/icon.png`: repository-local master artwork and the About/README large icon.
- Create `public/favicon-32x32.png`: explicit browser-tab representation derived from the master.
- Modify `src-tauri/icons/*`: native macOS, Windows, and shared Tauri icon family generated from the master.
- Modify `src/app-icon-assets.test.ts`: source hash, dimensions, native-container coverage, transparency bounds, and consumer-reference assertions.
- Modify `src/components/AboutView.tsx`: change the About logo source to the PNG.
- Modify `README.md`: change the repository logo source to the PNG.
- Modify `README.zh-CN.md`: change the repository logo source to the PNG.
- Modify `index.html`: declare the 32 px favicon and PNG fallback.
- Delete `public/icon.svg`: remove obsolete artwork after all consumers move.

---

### Task 1: Generate and validate the complete native icon family

**Files:**
- Create: `public/icon.png`
- Create: `public/favicon-32x32.png`
- Modify: `src-tauri/icons/32x32.png`
- Modify: `src-tauri/icons/128x128.png`
- Modify: `src-tauri/icons/128x128@2x.png`
- Modify: `src-tauri/icons/icon.png`
- Modify: `src-tauri/icons/icon.icns`
- Modify: `src-tauri/icons/icon.ico`
- Modify: `src-tauri/icons/Square30x30Logo.png`
- Modify: `src-tauri/icons/Square44x44Logo.png`
- Modify: `src-tauri/icons/Square71x71Logo.png`
- Modify: `src-tauri/icons/Square89x89Logo.png`
- Modify: `src-tauri/icons/Square107x107Logo.png`
- Modify: `src-tauri/icons/Square142x142Logo.png`
- Modify: `src-tauri/icons/Square150x150Logo.png`
- Modify: `src-tauri/icons/Square284x284Logo.png`
- Modify: `src-tauri/icons/Square310x310Logo.png`
- Modify: `src-tauri/icons/StoreLogo.png`
- Test: `src/app-icon-assets.test.ts`

**Interfaces:**
- Consumes: `/Users/jovi/Code/ConverloopIOS/Converloop/Converloop/Assets.xcassets/AppIcon.appiconset/AppIcon.png`, whose SHA-256 is `01548f3cb04a879687b293d7635e220e45e02e38cf74302f462ad780b4040f2b`.
- Produces: `public/icon.png` as the canonical runtime asset; the complete existing Tauri desktop icon family; `public/favicon-32x32.png` for Task 2.

- [ ] **Step 1: Extend the asset test with source and container expectations**

Add `createHash` and `existsSync` imports, keep the existing PNG transparency-bound decoder, and add PNG-header, ICO-directory, and ICNS-chunk helpers. The assertions must encode the concrete artifact contract:

```ts
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const SOURCE_SHA256 =
  "01548f3cb04a879687b293d7635e220e45e02e38cf74302f462ad780b4040f2b";

const EXPECTED_PNG_SIZES = {
  "public/icon.png": 1024,
  "public/favicon-32x32.png": 32,
  "src-tauri/icons/32x32.png": 32,
  "src-tauri/icons/128x128.png": 128,
  "src-tauri/icons/128x128@2x.png": 256,
  "src-tauri/icons/icon.png": 512,
  "src-tauri/icons/Square30x30Logo.png": 30,
  "src-tauri/icons/Square44x44Logo.png": 44,
  "src-tauri/icons/Square71x71Logo.png": 71,
  "src-tauri/icons/Square89x89Logo.png": 89,
  "src-tauri/icons/Square107x107Logo.png": 107,
  "src-tauri/icons/Square142x142Logo.png": 142,
  "src-tauri/icons/Square150x150Logo.png": 150,
  "src-tauri/icons/Square284x284Logo.png": 284,
  "src-tauri/icons/Square310x310Logo.png": 310,
  "src-tauri/icons/StoreLogo.png": 50,
} as const;

const EXPECTED_GENERATED_HASHES = {
  "public/favicon-32x32.png":
    "e4981e72b94519c1e828aa5818dceaa19cb4e92f55adc8b8f83be86557a2471c",
  "src-tauri/icons/32x32.png":
    "e4981e72b94519c1e828aa5818dceaa19cb4e92f55adc8b8f83be86557a2471c",
  "src-tauri/icons/128x128.png":
    "a90fdbf366e3fd513ed60130da402eef2a436b336cec208d2ac3549809834dde",
  "src-tauri/icons/128x128@2x.png":
    "25d9e391f6d005b921261434031f36c26d4db2b40b1bea5369cc2d8791166537",
  "src-tauri/icons/icon.png":
    "7b1daf566aded5c3a358dd7a6106955fc61cfb11215b1897842b27095decdf00",
  "src-tauri/icons/icon.icns":
    "c6277654ac0af2b2d79adaeea10161fce55d329409dcae1203d765a750885951",
  "src-tauri/icons/icon.ico":
    "cb31ed5f997249f42203f03d4fafd42b2f3dede29013f80e1fdf90ecab4433f0",
  "src-tauri/icons/Square30x30Logo.png":
    "871c09f54322279ca07c0dd4457ef4c74a8632dc2e1b8705bb4d5ec88b9859d7",
  "src-tauri/icons/Square44x44Logo.png":
    "c9f57dbccdc8263b916433fa50144a8efc9b2b50a2efdc10146c42d849c1430b",
  "src-tauri/icons/Square71x71Logo.png":
    "905bf6ec353532cc445f70b04ec15fd1b2cea27b9fb68522b9d13ad04d62ba6e",
  "src-tauri/icons/Square89x89Logo.png":
    "33d09771e70f41c0f88f3dedb798b6e7c8cbbed6bc3714f54c6631fd359f856e",
  "src-tauri/icons/Square107x107Logo.png":
    "55a3cb880fbbeb5a12b72ab659c422c978051d92c14829289d87b11887e32f54",
  "src-tauri/icons/Square142x142Logo.png":
    "1ab9c67e65a5d76585b806e21376dd70698e63fcbb4d24de4eaccb4bd16b470b",
  "src-tauri/icons/Square150x150Logo.png":
    "9875b668842b6563303920ae4564049e2e6a3ed086fe09216c808fd6645d0c86",
  "src-tauri/icons/Square284x284Logo.png":
    "bc5832925162d71a66c40af5d82864ae6cccb5eccc75501405e63e5c10d72601",
  "src-tauri/icons/Square310x310Logo.png":
    "a7211618aa57001bb64380d95535c5654347924ed6cb7293e829fff7202f2f7f",
  "src-tauri/icons/StoreLogo.png":
    "32686ab742816422d932b572ccd50ff5b00e4e4e2506dd579f47d5fffca899c6",
} as const;

function repositoryFile(path: string): URL {
  return new URL(`../${path}`, import.meta.url);
}

function readPngSize(path: string): { width: number; height: number } {
  const file = readFileSync(repositoryFile(path));
  expect(file.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
}

function readIcoSizes(path: string): number[] {
  const file = readFileSync(repositoryFile(path));
  expect(file.readUInt16LE(0)).toBe(0);
  expect(file.readUInt16LE(2)).toBe(1);
  const count = file.readUInt16LE(4);
  return Array.from({ length: count }, (_, index) => {
    const encodedWidth = file[6 + index * 16];
    return encodedWidth === 0 ? 256 : encodedWidth;
  });
}

function readIcnsTypes(path: string): string[] {
  const file = readFileSync(repositoryFile(path));
  expect(file.toString("ascii", 0, 4)).toBe("icns");
  const types: string[] = [];
  for (let offset = 8; offset + 8 <= file.length; ) {
    const type = file.toString("ascii", offset, offset + 4);
    const length = file.readUInt32BE(offset + 4);
    expect(length).toBeGreaterThanOrEqual(8);
    types.push(type);
    offset += length;
  }
  return types;
}
```

Add these tests below the existing transparency-bound test:

```ts
it("keeps the supplied 1024px artwork as the repository source", () => {
  const sourcePath = repositoryFile("public/icon.png");
  expect(existsSync(sourcePath)).toBe(true);
  const source = readFileSync(sourcePath);
  expect(createHash("sha256").update(source).digest("hex")).toBe(
    SOURCE_SHA256,
  );
  expect(readPngSize("public/icon.png")).toEqual({
    width: 1024,
    height: 1024,
  });
});

it.each(Object.entries(EXPECTED_PNG_SIZES))(
  "%s has the expected square dimensions",
  (path, size) => {
    expect(readPngSize(path)).toEqual({ width: size, height: size });
  },
);

it.each(Object.entries(EXPECTED_GENERATED_HASHES))(
  "%s is generated from the supplied artwork",
  (path, hash) => {
    const file = readFileSync(repositoryFile(path));
    expect(createHash("sha256").update(file).digest("hex")).toBe(hash);
  },
);

it("contains the required Windows ICO representations", () => {
  expect(readIcoSizes("src-tauri/icons/icon.ico")).toEqual(
    expect.arrayContaining([16, 24, 32, 48, 64, 256]),
  );
});

it("contains the standard macOS ICNS representations", () => {
  expect(readIcnsTypes("src-tauri/icons/icon.icns")).toEqual(
    expect.arrayContaining(["ic07", "ic08", "ic09", "ic10"]),
  );
});
```

- [ ] **Step 2: Run the targeted test and verify the new source contract fails**

Run:

```bash
pnpm test -- src/app-icon-assets.test.ts
```

Expected: FAIL because `public/icon.png` and `public/favicon-32x32.png` do not exist yet.

- [ ] **Step 3: Copy the authoritative source into the repository**

Copy the file byte-for-byte so the hash remains unchanged:

```bash
cp /Users/jovi/Code/ConverloopIOS/Converloop/Converloop/Assets.xcassets/AppIcon.appiconset/AppIcon.png public/icon.png
```

Verify:

```bash
shasum -a 256 public/icon.png
```

Expected: `01548f3cb04a879687b293d7635e220e45e02e38cf74302f462ad780b4040f2b  public/icon.png`.

- [ ] **Step 4: Generate platform assets in a temporary directory**

Create a new temporary directory, then run the pinned generator against the repository-local source in the same shell session:

```bash
generated_dir=$(mktemp -d /tmp/converloop-logo-refresh.XXXXXX)
pnpm tauri icon public/icon.png -o "$generated_dir"
```

Expected: Tauri reports creation of Appx, ICNS, ICO, PNG, iOS, and Android outputs. Do not copy the generated `ios/`, `mipmap-*`, or untracked `64x64.png` outputs into the repository.

- [ ] **Step 5: Replace only the tracked desktop icon family and create the favicon**

From the temporary output directory, copy exactly these files to `src-tauri/icons/`:

```text
32x32.png
128x128.png
128x128@2x.png
icon.png
icon.icns
icon.ico
Square30x30Logo.png
Square44x44Logo.png
Square71x71Logo.png
Square89x89Logo.png
Square107x107Logo.png
Square142x142Logo.png
Square150x150Logo.png
Square284x284Logo.png
Square310x310Logo.png
StoreLogo.png
```

Copy the generated `32x32.png` a second time as `public/favicon-32x32.png`. Do not edit `src-tauri/tauri.conf.json`; its existing icon list already names the correct cross-platform bundle resources.

- [ ] **Step 6: Run the targeted asset test and verify it passes**

Run:

```bash
pnpm test -- src/app-icon-assets.test.ts
```

Expected: PASS for the source hash, generated-asset hashes, all PNG dimensions, the transparent-gutter checks, Windows ICO sizes, and macOS ICNS types.

- [ ] **Step 7: Commit the generated asset family and asset tests**

```bash
git add public/icon.png public/favicon-32x32.png src-tauri/icons src/app-icon-assets.test.ts
git commit -m "feat: replace cross-platform app icon assets"
```

---

### Task 2: Move every application and repository consumer to the new PNG

**Files:**
- Modify: `src/app-icon-assets.test.ts`
- Modify: `src/components/AboutView.tsx:151`
- Modify: `README.md:2`
- Modify: `README.zh-CN.md:2`
- Modify: `index.html:5`
- Delete: `public/icon.svg`

**Interfaces:**
- Consumes: `public/icon.png` and `public/favicon-32x32.png` from Task 1.
- Produces: no active runtime or documentation reference to `icon.svg`; all user-visible logo surfaces resolve to the new PNG assets.

- [ ] **Step 1: Add failing consumer-reference assertions**

Add the following test to `src/app-icon-assets.test.ts`:

```ts
it("uses the PNG logo across every app and repository surface", () => {
  const expectedReferences = {
    "README.md": 'src="public/icon.png"',
    "README.zh-CN.md": 'src="public/icon.png"',
    "src/components/AboutView.tsx": 'src="/icon.png"',
    "index.html": 'href="/favicon-32x32.png"',
  } as const;

  for (const [path, reference] of Object.entries(expectedReferences)) {
    const contents = readFileSync(repositoryFile(path), "utf8");
    expect(contents).toContain(reference);
    expect(contents).not.toContain("icon.svg");
  }

  expect(existsSync(repositoryFile("public/icon.svg"))).toBe(false);
});
```

- [ ] **Step 2: Run the targeted test and verify old references fail**

Run:

```bash
pnpm test -- src/app-icon-assets.test.ts
```

Expected: FAIL because the listed files still reference `icon.svg` and `public/icon.svg` still exists.

- [ ] **Step 3: Update the About view and both READMEs**

In `src/components/AboutView.tsx`, change only the image URL:

```tsx
<img src="/icon.png" alt="" className="size-20" aria-hidden="true" />
```

In both `README.md` and `README.zh-CN.md`, change the centered logo element to:

```html
<img src="public/icon.png" alt="Converloop" width="120" height="120">
```

Keep the existing surrounding markup unchanged.

- [ ] **Step 4: Add explicit PNG favicon declarations**

Replace the SVG favicon line in `index.html` with:

```html
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
<link rel="icon" type="image/png" sizes="1024x1024" href="/icon.png" />
```

- [ ] **Step 5: Delete the obsolete SVG**

Delete `public/icon.svg` only after the four consumers above use PNG assets.

- [ ] **Step 6: Run the targeted test and verify all asset and reference checks pass**

Run:

```bash
pnpm test -- src/app-icon-assets.test.ts
```

Expected: PASS with no missing asset, dimension mismatch, container-size failure, transparent-gutter regression, or `icon.svg` consumer.

- [ ] **Step 7: Commit the consumer migration**

```bash
git add README.md README.zh-CN.md index.html src/components/AboutView.tsx src/app-icon-assets.test.ts public/icon.svg
git commit -m "chore: use new logo across app surfaces"
```

---

### Task 3: Perform visual and repository-wide verification

**Files:**
- Inspect: `public/icon.png`
- Inspect: `public/favicon-32x32.png`
- Inspect: `src-tauri/icons/32x32.png`
- Inspect: `src-tauri/icons/128x128.png`
- Inspect: `src-tauri/icons/128x128@2x.png`
- Inspect: `src-tauri/icons/icon.png`
- Inspect: `src-tauri/icons/icon.icns`
- Inspect: `src-tauri/icons/icon.ico`
- Inspect: `src-tauri/icons/Square*Logo.png`
- Inspect: `src-tauri/icons/StoreLogo.png`

**Interfaces:**
- Consumes: completed Tasks 1 and 2.
- Produces: evidence that the new logo is visually coordinated and that the repository remains buildable and test-clean.

- [ ] **Step 1: Confirm no old logo reference or unintended mobile asset remains**

Run:

```bash
rg -n "icon\.svg" README.md README.zh-CN.md index.html public src/components/AboutView.tsx src-tauri
rg --files src-tauri/icons
```

Expected: the first command has no matches; the second lists only the existing desktop/Appx asset family and no `ios/` or `mipmap-*` directories.

- [ ] **Step 2: Inspect representative raster sizes together**

Open `public/favicon-32x32.png`, `src-tauri/icons/Square44x44Logo.png`, `src-tauri/icons/128x128.png`, `src-tauri/icons/icon.png`, and `public/icon.png` at original resolution. Confirm at each size:

- the two blue speech-loop shapes remain recognizable;
- the face remains centered and is not clipped;
- no unexpected transparent gutter makes the logo appear smaller than peer apps;
- the pale background and blue gradients remain consistent;
- the 32 px and 44 px versions remain legible without introducing a separate design.

- [ ] **Step 3: Inspect the native container contents**

Run:

```bash
verification_dir=$(mktemp -d /tmp/converloop-logo-verify.XXXXXX)
iconutil --convert iconset --output "$verification_dir/icon.iconset" src-tauri/icons/icon.icns
```

Expected: the iconset contains standard macOS representations through 1024 px.

Run the ICO size parser already encoded in the Vitest test through the targeted test command:

```bash
pnpm test -- src/app-icon-assets.test.ts
```

Expected: PASS and the ICO assertion confirms 16, 24, 32, 48, 64, and 256 px entries.

- [ ] **Step 4: Run the complete automated verification suite**

Run each command separately:

```bash
pnpm test
pnpm check
pnpm build
git diff --check
```

Expected: all tests pass; Biome and TypeScript report no errors; the production frontend build succeeds; `git diff --check` reports no whitespace errors.

- [ ] **Step 5: Review final scope and history**

Run:

```bash
git status --short
git log -4 --oneline
```

Expected: no uncommitted files remain; the two implementation commits follow the design and implementation-plan commits, and no unrelated files appear in either implementation commit.
