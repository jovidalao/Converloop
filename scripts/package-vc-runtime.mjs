import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// Pick only the release x64 CRT redistributables, never the build machine's
// System32 files. A caller can supply the same folder without installing VS.
function discover() {
  if (process.env.CONVERLOOP_VC_REDIST)
    return path.resolve(process.env.CONVERLOOP_VC_REDIST);
  const vswhere = path.join(
    process.env["ProgramFiles(x86)"] ?? "",
    "Microsoft Visual Studio/Installer/vswhere.exe",
  );
  if (!existsSync(vswhere)) return null;
  const installation = execFileSync(
    vswhere,
    [
      "-latest",
      "-products",
      "*",
      "-requires",
      "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
      "-property",
      "installationPath",
      "-utf8",
    ],
    { encoding: "utf8" },
  ).trim();
  if (!installation) return null;
  const root = path.join(installation, "VC/Redist/MSVC");
  if (!existsSync(root)) return null;
  const newest = (a, b) => b.localeCompare(a, "en", { numeric: true });
  for (const version of readdirSync(root).sort(newest)) {
    const x64 = path.join(root, version, "x64");
    if (!existsSync(x64)) continue;
    const name = readdirSync(x64)
      .sort(newest)
      .find((file) => /^Microsoft\.VC\d+\.CRT$/i.test(file));
    if (name) return path.join(x64, name);
  }
  return null;
}

export function stageVCRuntime(destination) {
  const dir = discover();
  if (!dir)
    throw Error(
      "Set CONVERLOOP_VC_REDIST to the x64 Microsoft.VC*.CRT release directory from Visual Studio.",
    );
  // The keyring addon needs VCRUNTIME140 even on a stock Windows 11 install.
  for (const file of [
    "vcruntime140.dll",
    "vcruntime140_1.dll",
    "msvcp140.dll",
  ]) {
    const source = path.join(dir, file);
    const pe = readFileSync(source);
    const offset = pe.readUInt32LE(0x3c);
    if (
      pe.readUInt16LE(0) !== 0x5a4d ||
      pe.readUInt32LE(offset) !== 0x4550 ||
      pe.readUInt16LE(offset + 4) !== 0x8664
    ) {
      throw Error(`Expected x64 release library: ${source}`);
    }
    copyFileSync(source, path.join(destination, file));
  }
}
