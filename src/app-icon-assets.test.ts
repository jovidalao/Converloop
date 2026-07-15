import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";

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
});
