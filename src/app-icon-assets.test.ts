import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const SOURCE_SHA256 =
  "8fa4880f94a4465a4c87a79dabb71c08d3c28ac688fc1975120107515be421e1";

const EXPECTED_PNG_SIZES = {
  "assets/brand/app-icon-source.png": 1024,
  "assets/icon.png": 1024,
  "public/icon.png": 1024,
  "public/favicon-32x32.png": 32,
} as const;

const EXPECTED_ROUNDED_ICON_PATHS = [
  "assets/icon.png",
  "public/icon.png",
  "public/favicon-32x32.png",
] as const;

const EXPECTED_GENERATED_HASHES = {
  "assets/icon.png":
    "6081359aa25d6c4e89c8ad302029a0537ac6f9c38a5e2a9b3c8d05b3d7b93fae",
  "assets/icon.icns":
    "c410093cfbde8d543187b70d354f05a3e8b7335d16f995766d5c386a891eaa75",
  "assets/icon.ico":
    "8102c472cb67bf8aa48aae2d5007064311450be75f18f90ba539bd8be76f3062",
  "public/icon.png":
    "6081359aa25d6c4e89c8ad302029a0537ac6f9c38a5e2a9b3c8d05b3d7b93fae",
  "public/favicon-32x32.png":
    "de4d8201db649331ebed96184a6a793311db66acdeb2fad555d5f1b6b74fc5b6",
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

type PngBounds = {
  width: number;
  height: number;
  insets: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  alphaAt: (x: number, y: number) => number;
};

function readRgbaPngBounds(path: string): PngBounds {
  const file = readFileSync(repositoryFile(path));
  const pngSignature = "89504e470d0a1a0a";
  expect(file.subarray(0, 8).toString("hex")).toBe(pngSignature);

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];

  while (offset < file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString("ascii", offset + 4, offset + 8);
    const data = file.subarray(offset + 8, offset + 8 + length);

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    }

    if (type === "IDAT") {
      idatChunks.push(data);
    }

    offset += length + 12;
  }

  expect(bitDepth).toBe(8);
  expect(colorType).toBe(6);

  const bytesPerPixel = 4;
  const stride = width * bytesPerPixel;
  const inflated = inflateSync(Buffer.concat(idatChunks));
  const rows: Buffer[] = [];
  let sourceOffset = 0;
  let previousRow = Buffer.alloc(stride);

  for (let y = 0; y < height; y += 1) {
    const filter = inflated[sourceOffset];
    sourceOffset += 1;
    const row = Buffer.from(
      inflated.subarray(sourceOffset, sourceOffset + stride),
    );
    sourceOffset += stride;

    for (let i = 0; i < stride; i += 1) {
      const left = i >= bytesPerPixel ? row[i - bytesPerPixel] : 0;
      const up = previousRow[i];
      const upLeft = i >= bytesPerPixel ? previousRow[i - bytesPerPixel] : 0;
      let value = row[i];

      if (filter === 1) {
        value = (value + left) & 255;
      } else if (filter === 2) {
        value = (value + up) & 255;
      } else if (filter === 3) {
        value = (value + Math.floor((left + up) / 2)) & 255;
      } else if (filter === 4) {
        const predictor = left + up - upLeft;
        const leftDistance = Math.abs(predictor - left);
        const upDistance = Math.abs(predictor - up);
        const upLeftDistance = Math.abs(predictor - upLeft);
        const paeth =
          leftDistance <= upDistance && leftDistance <= upLeftDistance
            ? left
            : upDistance <= upLeftDistance
              ? up
              : upLeft;
        value = (value + paeth) & 255;
      }

      row[i] = value;
    }

    rows.push(row);
    previousRow = row;
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rows[y][x * bytesPerPixel + 3] > 32) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }

  return {
    width,
    height,
    insets: {
      top: minY,
      right: width - 1 - maxX,
      bottom: height - 1 - maxY,
      left: minX,
    },
    alphaAt: (x, y) => rows[y][x * bytesPerPixel + 3],
  };
}

describe("Desktop app icon assets", () => {
  it.each(
    EXPECTED_ROUNDED_ICON_PATHS,
  )("%s uses the coordinated rounded rectangle and optical margins", (path) => {
    const icon = readRgbaPngBounds(path);
    const insets = Object.values(icon.insets);
    const minInsetRatio = Math.min(...insets) / icon.width;
    const maxInsetRatio = Math.max(...insets) / icon.width;
    const center = Math.floor(icon.width / 2);
    const innerCorner = Math.round(icon.width * 0.18);

    expect(minInsetRatio).toBeGreaterThanOrEqual(0.05);
    expect(maxInsetRatio).toBeLessThanOrEqual(0.13);
    expect(icon.alphaAt(0, 0)).toBe(0);
    expect(icon.alphaAt(icon.insets.left, icon.insets.top)).toBeLessThan(32);
    expect(icon.alphaAt(innerCorner, innerCorner)).toBeGreaterThan(32);
    expect(icon.alphaAt(center, icon.insets.top)).toBeGreaterThan(32);
    expect(icon.alphaAt(icon.insets.left, center)).toBeGreaterThan(32);
    expect(icon.alphaAt(center, center)).toBeGreaterThanOrEqual(250);
  });

  it("uses the approved 1024px rounded rectangle as the visible master", () => {
    const icon = readRgbaPngBounds("public/icon.png");

    expect(icon.insets).toEqual({
      top: 100,
      right: 100,
      bottom: 92, // The macOS renderer extends the shadow below the tile.
      left: 100,
    });
    expect(icon.alphaAt(0, 0)).toBe(0);
    expect(icon.alphaAt(100, 100)).toBe(0);
    expect(icon.alphaAt(180, 180)).toBeGreaterThanOrEqual(250);
    expect(icon.alphaAt(512, 100)).toBeGreaterThanOrEqual(250);
    expect(icon.alphaAt(100, 512)).toBeGreaterThanOrEqual(250);
    expect(icon.alphaAt(512, 512)).toBe(255);
  });

  it("keeps the supplied 1024px artwork as the repository source", () => {
    const sourcePath = repositoryFile("assets/brand/app-icon-source.png");
    expect(existsSync(sourcePath)).toBe(true);
    const source = readFileSync(sourcePath);
    expect(createHash("sha256").update(source).digest("hex")).toBe(
      SOURCE_SHA256,
    );
    expect(readPngSize("assets/brand/app-icon-source.png")).toEqual({
      width: 1024,
      height: 1024,
    });
  });

  it.each(
    Object.entries(EXPECTED_PNG_SIZES),
  )("%s has the expected square dimensions", (path, size) => {
    expect(readPngSize(path)).toEqual({ width: size, height: size });
  });

  it.each(
    Object.entries(EXPECTED_GENERATED_HASHES),
  )("%s is generated from the supplied artwork", (path, hash) => {
    const file = readFileSync(repositoryFile(path));
    expect(createHash("sha256").update(file).digest("hex")).toBe(hash);
  });

  it("contains the required Windows ICO representations", () => {
    expect(readIcoSizes("assets/icon.ico")).toEqual(
      expect.arrayContaining([16, 24, 32, 48, 64, 256]),
    );
  });

  it("contains the standard macOS ICNS representations", () => {
    expect(readIcnsTypes("assets/icon.icns")).toEqual(
      expect.arrayContaining(["ic07", "ic08", "ic09", "ic10"]),
    );
  });

  it("uses the PNG logo across every app and repository surface", () => {
    const expectedReferences = {
      "README.md": 'src="public/icon.png"',
      "README.zh-CN.md": 'src="public/icon.png"',
      "src/components/NewChatStartScreen.tsx": 'src="/icon.png"',
      "src/components/OnboardingWizard.tsx": 'src="/icon.png"',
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

  it("binds the Electron packages to the migrated native icon resources", () => {
    const manifest = JSON.parse(
      readFileSync(repositoryFile("package.json"), "utf8"),
    ) as {
      main?: string;
      build?: {
        directories?: { buildResources?: string };
        mac?: { icon?: string };
        win?: { icon?: string };
      };
    };

    expect(manifest.main).toBe("dist-electron/main.cjs");
    expect(manifest.build?.directories?.buildResources).toBe("assets");
    expect(manifest.build?.mac?.icon).toBe("icon.icns");
    expect(manifest.build?.win?.icon).toBe("icon.ico");
    expect(existsSync(repositoryFile("src-tauri"))).toBe(false);
  });

  it("uses the Converloop artwork for native windows and the macOS Dock", () => {
    const main = readFileSync(repositoryFile("electron/main.ts"), "utf8");

    expect(main).toContain("nativeImage.createFromBuffer");
    expect(main).toContain("icon: appIcon");
    expect(main).toContain("app.dock.setIcon(appIcon)");
    expect(main).toContain('app.setAppUserModelId("com.langagent.app")');
    expect(main).toContain('path.join(RENDERER_DIR, "icon.png")');
  });
});
