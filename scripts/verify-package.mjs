// Verify the application directory produced by electron-builder. Native N-API
// packages can look healthy in node_modules yet be silently omitted from ASAR;
// this check makes that a hard local/CI failure before an installer is published.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const RELEASE_DIR = path.resolve("release");

function findResourcesDirectories(root) {
  const found = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(directory, entry.name);
      if (
        entry.name === "Resources" ||
        entry.name.toLowerCase() === "resources"
      ) {
        if (fs.existsSync(path.join(fullPath, "app.asar")))
          found.push(fullPath);
      }
      visit(fullPath);
    }
  };
  visit(root);
  return found;
}

function requireFile(file) {
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`packaged file is missing: ${file}`);
  }
}

function requireNativeAddon(directory) {
  const addon = fs
    .readdirSync(directory, { withFileTypes: true })
    .find((entry) => entry.isFile() && entry.name.endsWith(".node"));
  if (!addon)
    throw new Error(`packaged native addon is missing in: ${directory}`);
}

if (!fs.existsSync(RELEASE_DIR)) {
  throw new Error(`package output does not exist: ${RELEASE_DIR}`);
}

const resources = findResourcesDirectories(RELEASE_DIR);
if (resources.length !== 1) {
  throw new Error(
    `expected one packaged application directory, found ${resources.length}`,
  );
}

const [resourceDir] = resources;
const unpackedModules = path.join(
  resourceDir,
  "app.asar.unpacked",
  "node_modules",
);

let keyringPackage;
let sherpaPackage;
if (process.platform === "darwin") {
  if (process.arch !== "arm64" && process.arch !== "x64") {
    throw new Error(`unsupported macOS package architecture: ${process.arch}`);
  }
  keyringPackage = `keyring-darwin-${process.arch}`;
  sherpaPackage = `sherpa-onnx-darwin-${process.arch}`;
} else if (process.platform === "win32") {
  if (process.arch !== "x64") {
    throw new Error(
      `unsupported Windows package architecture: ${process.arch}`,
    );
  }
  keyringPackage = "keyring-win32-x64-msvc";
  sherpaPackage = "sherpa-onnx-win-x64";
} else {
  throw new Error(`package verification is unsupported on ${process.platform}`);
}

requireFile(path.join(resourceDir, "app.asar"));
requireFile(path.join(unpackedModules, "@napi-rs", "keyring", "index.js"));
requireFile(path.join(unpackedModules, "sherpa-onnx-node", "sherpa-onnx.js"));
requireNativeAddon(path.join(unpackedModules, "@napi-rs", keyringPackage));
requireNativeAddon(path.join(unpackedModules, sherpaPackage));

console.log(`Verified Electron package: ${resourceDir}`);
