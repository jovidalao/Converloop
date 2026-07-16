import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const SOURCE_SHA256 =
  "01548f3cb04a879687b293d7635e220e45e02e38cf74302f462ad780b4040f2b";

const EXPECTED_PNG_SIZES = {
  "assets/brand/app-icon-source.png": 1024,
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

const EXPECTED_ROUNDED_ICON_PATHS = [
  "public/icon.png",
  "public/favicon-32x32.png",
  "src-tauri/icons/32x32.png",
  "src-tauri/icons/128x128.png",
  "src-tauri/icons/128x128@2x.png",
  "src-tauri/icons/icon.png",
  "src-tauri/icons/Square30x30Logo.png",
  "src-tauri/icons/Square44x44Logo.png",
  "src-tauri/icons/Square71x71Logo.png",
  "src-tauri/icons/Square89x89Logo.png",
  "src-tauri/icons/Square107x107Logo.png",
  "src-tauri/icons/Square142x142Logo.png",
  "src-tauri/icons/Square150x150Logo.png",
  "src-tauri/icons/Square284x284Logo.png",
  "src-tauri/icons/Square310x310Logo.png",
  "src-tauri/icons/StoreLogo.png",
] as const;

const EXPECTED_GENERATED_HASHES = {
  "public/icon.png":
    "2d3a110cca7353be7c8a864b0464553b96b156e2887d0e38f3e29c12b84d6721",
  "public/favicon-32x32.png":
    "c41f9358de4e615bc8fcdf15dd6df96ac91ac07123c53bdbbb0aeec3044f93ef",
  "src-tauri/icons/32x32.png":
    "c41f9358de4e615bc8fcdf15dd6df96ac91ac07123c53bdbbb0aeec3044f93ef",
  "src-tauri/icons/128x128.png":
    "de1d9a6a8f61a53297d556742465da7245096da21560ae1da004e5f31f4ac7e3",
  "src-tauri/icons/128x128@2x.png":
    "8e674d6e164cb743248681ef98b5b9c0c9d91e31d876bf1be407a20fa9e5a6ae",
  "src-tauri/icons/icon.png":
    "1f7f926e756d34cf79a0b2637b6c011e96562c5ba939b7c1fc44390f77ac6912",
  "src-tauri/icons/icon.ico":
    "787c4f10d421a099a3cd074919fd5abf5b59166bfab6b5c4366771456a222d99",
  "src-tauri/icons/Square30x30Logo.png":
    "15131f9ce372d3eefd23839abe377cb9f13c6dd6825dfa97e5363d08d3b96551",
  "src-tauri/icons/Square44x44Logo.png":
    "e205dabc72a2ccbf9c17a1bb704de475e8282dd53db53bd054d61d86b5209395",
  "src-tauri/icons/Square71x71Logo.png":
    "9916408f5b7568d5390b03389891ca60065b3ec02c01270ff26574218a93cd00",
  "src-tauri/icons/Square89x89Logo.png":
    "3c37466abdd57397e084177b3af695ca1a1ab02f8d83e1d1152beb8be81934dd",
  "src-tauri/icons/Square107x107Logo.png":
    "91e9e91c2777ea30e919993bfff98cd5e969987c0197deb9b5f229a96626fc27",
  "src-tauri/icons/Square142x142Logo.png":
    "29ca539f2dfc4f4c76b22d7b865b0dda62f1ac200859301f1330111179286a6d",
  "src-tauri/icons/Square150x150Logo.png":
    "c78896f8622f043b2dedad00e0222567510e70eaaf9d6ee7cea5b7003382bf8f",
  "src-tauri/icons/Square284x284Logo.png":
    "a848604ec01e9ed571f0071480c272970b5a6746c7f0ea8858272b9e33de98eb",
  "src-tauri/icons/Square310x310Logo.png":
    "a5c701eda74abf75376a0c4dfd537c9d5850c21a78f3476fec56630ac72430ab",
  "src-tauri/icons/StoreLogo.png":
    "ba03e1b59c7deca002c4ef1b7c7ef8dcff0e4bfbafc47d3cac73a64edf9798d8",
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

describe("Tauri app icon assets", () => {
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
      bottom: 100,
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

  it("rebuilds the native development binary when icon inputs change", () => {
    const buildScript = readFileSync(
      repositoryFile("src-tauri/build.rs"),
      "utf8",
    );

    expect(buildScript).toContain("cargo:rerun-if-changed=icons");
  });
});
