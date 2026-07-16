import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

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

type PngBounds = {
  width: number;
  height: number;
  insets: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
};

function readRgbaPngBounds(fileName: string): PngBounds {
  const file = readFileSync(
    new URL(`../src-tauri/icons/${fileName}`, import.meta.url),
  );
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
      if (rows[y][x * bytesPerPixel + 3] > 0) {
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
  };
}

describe("Tauri app icon assets", () => {
  it.each([
    "32x32.png",
    "128x128.png",
    "128x128@2x.png",
    "icon.png",
  ])("%s uses the cropped app icon artwork without a large transparent gutter", (fileName) => {
    const bounds = readRgbaPngBounds(fileName);
    const maxInset = Math.max(
      bounds.insets.top,
      bounds.insets.right,
      bounds.insets.bottom,
      bounds.insets.left,
    );

    expect(maxInset / bounds.width).toBeLessThanOrEqual(0.025);
  });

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
    expect(readIcoSizes("src-tauri/icons/icon.ico")).toEqual(
      expect.arrayContaining([16, 24, 32, 48, 64, 256]),
    );
  });

  it("contains the standard macOS ICNS representations", () => {
    expect(readIcnsTypes("src-tauri/icons/icon.icns")).toEqual(
      expect.arrayContaining(["ic07", "ic08", "ic09", "ic10"]),
    );
  });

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
});
