import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";
import { build as vite } from "vite";
import { sharedOptions } from "./build-electron.mjs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const mac = process.platform === "darwin";
const win = process.platform === "win32";
const base = path.resolve(
  "release/mygo",
  mac ? "Converloop.app/Contents" : "Converloop",
);
const bin = mac ? path.join(base, "MacOS") : base;
const resources = mac ? path.join(base, "Resources") : base;
mkdirSync(bin, { recursive: true });
mkdirSync(resources, { recursive: true });
await vite({ build: { outDir: "mygo/dist", emptyOutDir: true } });
const html = "mygo/dist/index.html";
const policy =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'";
writeFileSync(
  html,
  readFileSync(html, "utf8").replace(
    "<head>",
    `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`,
  ),
);
await build({
  ...sharedOptions,
  sourcemap: false,
  entryPoints: ["electron/mygo-worker.ts"],
  outfile: path.join(resources, "worker.cjs"),
  alias: { electron: path.resolve("electron/mygo-host.ts") },
  external: ["@napi-rs/keyring", "sherpa-onnx-node", "pdfjs-dist"],
});
const target = `${process.platform}-${process.arch}`;
for (const name of [
  "@napi-rs/keyring",
  `@napi-rs/keyring-${target}${win ? "-msvc" : ""}`,
  "sherpa-onnx-node",
  `sherpa-onnx-${win ? "win-x64" : target}`,
  "pdfjs-dist",
]) {
  cpSync(`node_modules/${name}`, path.join(resources, "node_modules", name), {
    recursive: true,
    dereference: true,
  });
}
// pdf.js imports DOMMatrix from its platform-specific canvas dependency even for text extraction.
const fromPdf = createRequire(
  realpathSync("node_modules/pdfjs-dist/package.json"),
);
const canvas = fromPdf.resolve("@napi-rs/canvas");
const canvasBinary = createRequire(canvas).resolve(
  `@napi-rs/canvas-${target}${win ? "-msvc" : ""}`,
);
for (const modulePath of [canvas, canvasBinary]) {
  const dir = path.dirname(modulePath);
  cpSync(
    dir,
    path.join(resources, "node_modules", "@napi-rs", path.basename(dir)),
    { recursive: true, dereference: true },
  );
}
copyFileSync(process.execPath, path.join(resources, win ? "node.exe" : "node"));
execFileSync(
  "go",
  [
    "build",
    "-trimpath",
    ...(win ? ["-ldflags=-H=windowsgui"] : []),
    "-o",
    path.join(bin, win ? "Converloop.exe" : "Converloop"),
    ".",
  ],
  { cwd: "mygo", stdio: "inherit" },
);
if (mac) {
  copyFileSync("assets/icon.icns", path.join(resources, "icon.icns"));
  writeFileSync(
    path.join(base, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.langagent.app.mygo</string>
<key>CFBundleName</key><string>Converloop</string>
<key>CFBundleExecutable</key><string>Converloop</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundleVersion</key><string>${version}</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>NSMicrophoneUsageDescription</key><string>Record speech for transcription with your selected speech provider.</string>
</dict></plist>`,
  );
  execFileSync("codesign", ["--force", "--sign", "-", path.dirname(base)], {
    stdio: "inherit",
  });
}

if (process.argv.includes("--run")) {
  const executable = path.join(bin, win ? "Converloop.exe" : "Converloop");
  execFileSync(executable, [], { stdio: "inherit" });
}
