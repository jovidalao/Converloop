import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { verifyWindowsIcon } from "./windows-icon.mjs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
assert.match(
  version,
  /^\d{2}\.(?:[1-9]|1[0-2])\.[1-9]\d*$/,
  "Expected YY.M.N, where N counts public builds for that month from 1",
);
const signed = process.argv.includes("--signed");
const env = process.env;
if (env.GITHUB_REF_TYPE === "tag") {
  assert.equal(
    env.GITHUB_REF_NAME,
    `v${version}`,
    "Update package.json before tagging",
  );
  assert(signed, "Refusing to publish unsigned artifacts");
}

const output = path.resolve("release/mygo");
const prefix = path.join(output, `Converloop-v${version}`);
const temp = mkdtempSync(path.join(tmpdir(), "converloop-package-"));
const run = (binary, ...args) =>
  execFileSync(binary, args, { stdio: "inherit" });
function required(name) {
  if (!env[name]) throw Error(`Missing ${name}`);
  return env[name];
}

function notarize(artifact, ticket = artifact) {
  const auth = [];
  if (
    env.APPLE_API_KEY_BASE64 ||
    env.APPLE_API_KEY_ID ||
    env.APPLE_API_ISSUER
  ) {
    const file = path.join(temp, "AuthKey.p8");
    writeFileSync(
      file,
      Buffer.from(required("APPLE_API_KEY_BASE64"), "base64"),
      { mode: 0o600 },
    );
    auth.push(
      "--key",
      file,
      "--key-id",
      required("APPLE_API_KEY_ID"),
      "--issuer",
      required("APPLE_API_ISSUER"),
    );
  } else if (env.APPLE_NOTARY_PROFILE) {
    auth.push("--keychain-profile", env.APPLE_NOTARY_PROFILE);
  } else {
    auth.push(
      "--apple-id",
      required("APPLE_ID"),
      "--password",
      required("APPLE_PASSWORD"),
      "--team-id",
      required("APPLE_TEAM_ID"),
    );
  }
  // Never include the expanded command line in logs on an auth failure.
  const result = spawnSync(
    "xcrun",
    [
      "notarytool",
      "submit",
      artifact,
      "--wait",
      "--timeout",
      "30m",
      "--output-format",
      "json",
      ...auth,
    ],
    { encoding: "utf8" },
  );
  let submission;
  try {
    submission = JSON.parse(result.stdout);
  } catch {
    throw Error(
      result.stderr?.includes("401")
        ? "Apple rejected notarization credentials (401). Check the App Store Connect key or app-specific password."
        : "Notary service unavailable or invalid credentials. Check notarytool history.",
    );
  }
  if (result.status !== 0 || submission.status !== "Accepted") {
    throw Error(
      `Notarization ${submission.status} (request ${submission.id}). Inspect notarytool log.`,
    );
  }
  run("xcrun", "stapler", "staple", ticket);
  run("xcrun", "stapler", "validate", ticket);
}

function macOS() {
  assert(["arm64", "x64"].includes(process.arch));
  const image = `${prefix}-${process.arch === "arm64" ? "apple-silicon" : "intel"}.dmg`;
  const stage = path.join(temp, "stage");
  const app = path.join(stage, "Converloop.app");
  const resources = path.join(app, "Contents/Resources");
  mkdirSync(stage);
  run("ditto", path.join(output, "Converloop.app"), app);
  symlinkSync("/Applications", path.join(stage, "Applications"));
  const identity = signed ? required("APPLE_SIGN_IDENTITY") : "-";
  if (signed)
    assert.match(
      identity,
      /^[0-9A-Fa-f]{40}$/,
      "Expected a Developer ID Application certificate hash",
    );
  function sign(file, entitlement) {
    const options = signed ? ["--timestamp", "--options", "runtime"] : [];
    if (entitlement) {
      const plist = path.join(temp, "entitlements.plist");
      writeFileSync(
        plist,
        `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>${entitlement}</key><true/></dict></plist>`,
      );
      options.push("--entitlements", plist);
    }
    run("codesign", "--force", "--sign", identity, ...options, file);
    run("codesign", "--verify", "--strict", file);
  }
  // Sign native modules before sealing Resources. Avoid carrying over the
  // developer/debug entitlements of the build machine's Node executable.
  for (const file of readdirSync(resources, { recursive: true })) {
    if (/\.(node|dylib)$/.test(file)) sign(path.join(resources, file));
  }
  const node = path.join(resources, "node");
  sign(node, "com.apple.security.cs.allow-jit");
  sign(app, "com.apple.security.device.audio-input");
  run("codesign", "--verify", "--deep", "--strict", app);
  // Test module loading after re-signing, including Hardened Runtime validation.
  execFileSync(
    node,
    [
      "-e",
      'require("@napi-rs/keyring");require("sherpa-onnx-node");import("pdfjs-dist/legacy/build/pdf.mjs").then(()=>{if (!globalThis.DOMMatrix) process.exitCode=1})',
    ],
    {
      cwd: resources,
      stdio: "inherit",
      env: { PATH: process.env.PATH, HOME: temp },
    },
  );
  if (signed) {
    // The updater passes an inline requirement. Without '=', codesign treats it as a file.
    const requirement = execFileSync("codesign", ["-d", "-r-", app], {
      encoding: "utf8",
    })
      .trim()
      .split("designated => ")[1];
    assert(
      requirement?.includes("anchor apple generic") &&
        requirement.includes("subject.OU") &&
        requirement.includes("com.langagent.app.mygo"),
    );
    run(
      "codesign",
      "--verify",
      "--deep",
      "--strict",
      "-R",
      `=${requirement}`,
      app,
    );
    const archive = path.join(temp, "app.zip");
    run("ditto", "-c", "-k", "--keepParent", app, archive);
    // The notary service accepts a ZIP but the ticket belongs to the app.
    notarize(archive, app);
    run("spctl", "--assess", "--type", "execute", app);
  }
  run(
    "hdiutil",
    "create",
    "-ov",
    "-format",
    "UDZO",
    "-fs",
    "HFS+",
    "-volname",
    "Converloop",
    "-srcfolder",
    stage,
    image,
  );
  if (signed) {
    run("codesign", "--timestamp", "--sign", identity, image);
    notarize(image);
    run(
      "spctl",
      "--assess",
      "--type",
      "open",
      "--context",
      "context:primary-signature",
      image,
    );
  }
  run("hdiutil", "verify", image);
}

function windows() {
  assert.equal(process.arch, "x64");
  const source = path.join(output, "Converloop");
  const exe = path.join(source, "Converloop.exe");
  const installer = `${prefix}-windows-x64.exe`;
  const signer = path.resolve("scripts/package-sign.ps1");
  const nsis = path.join(
    env["ProgramFiles(x86)"] || "",
    "NSIS",
    "makensis.exe",
  );
  function sign(file) {
    required("WINDOWS_CERTIFICATE");
    required("WINDOWS_CERTIFICATE_PASSWORD");
    run(
      "powershell.exe",
      "-NoProfile",
      "-NonInteractive",
      "-File",
      signer,
      file,
    );
  }
  verifyWindowsIcon(exe);
  if (signed) sign(exe);
  run(
    existsSync(nsis) ? nsis : "makensis",
    "/V3",
    `/DSOURCE=${source}`,
    `/DOUTPUT=${installer}`,
    `/DVERSION=${version}`,
    `/DICON=${path.resolve("assets/icon.ico")}`,
    ...(signed ? [`/DSIGNER=${signer}`] : []),
    "scripts/package-windows.nsi",
  );
  if (signed) sign(installer);
}

try {
  if (process.platform === "darwin") macOS();
  else if (process.platform === "win32") windows();
  else throw Error("MyGo installers require macOS or Windows");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
