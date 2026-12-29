import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// All paths come from the bundled worker and a verified release asset. Never
// accept an executable, installer path or shell fragment from web content.
function run(tool: string, ...args: string[]) {
  return execFileSync(tool, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 90000,
    windowsHide: true,
  }).trim();
}
async function afterExit(tool: string, args: string[], env: NodeJS.ProcessEnv) {
  const child = spawn(tool, args, {
    cwd: tmpdir(),
    env,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  await once(child, "spawn");
  child.unref();
}
export const replaceMacApp = `
set -eu
cd /
for i in {1..120}; do
  if ! kill -0 "$DESKTOP" 2>/dev/null && ! kill -0 "$WORKER" 2>/dev/null; then
    if [ ! -d "$APP" ] || [ ! -d "$STAGE/Converloop.app" ]; then exit 1; fi
    /bin/mv "$APP" "$STAGE/Previous.app"
    if /bin/mv "$STAGE/Converloop.app" "$APP" && /usr/bin/open "$APP"; then
      /bin/rm -rf "$STAGE/Previous.app"
      /bin/rmdir "$STAGE"
    else
      if [ -e "$APP" ]; then /bin/mv "$APP" "$STAGE/Rejected.app"; fi
      /bin/mv "$STAGE/Previous.app" "$APP"
      /usr/bin/open "$APP"
    fi
    exit
  fi
  /bin/sleep 1
done`;
const windowsVerify = `
$ErrorActionPreference='Stop'
$app=Get-AuthenticodeSignature -LiteralPath $env:APP
$update=Get-AuthenticodeSignature -LiteralPath $env:INSTALLER
if($app.Status -ne 'Valid' -or $update.Status -ne 'Valid' -or $app.SignerCertificate.Thumbprint -ne $update.SignerCertificate.Thumbprint){throw 'signature'}
if((Get-FileHash -LiteralPath $env:INSTALLER -Algorithm SHA256).Hash -ne $env:DIGEST){throw 'digest'}
`;
export async function installUpdate(
  file: string,
  version: string,
  digest: string,
) {
  const env = { WORKER: String(process.pid), DESKTOP: String(process.ppid) };
  if (process.platform === "win32") {
    const app = path.join(path.dirname(process.execPath), "Converloop.exe");
    if (
      app.toLowerCase() !==
      path
        .join(
          process.env.LOCALAPPDATA ?? "",
          "Programs",
          "Converloop MyGo",
          "Converloop.exe",
        )
        .toLowerCase()
    )
      throw Error("manual_install");
    const tool = path.join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    const vars = {
      ...process.env,
      ...env,
      APP: app,
      INSTALLER: file,
      DIGEST: digest.slice(7),
    };
    const flags = ["-NoProfile", "-NonInteractive", "-Command"];
    execFileSync(tool, [...flags, windowsVerify], {
      env: vars,
      windowsHide: true,
      timeout: 30000,
    });
    await afterExit(
      tool,
      [
        ...flags,
        `
 $ids=@([int]$env:DESKTOP,[int]$env:WORKER)
 for($i=0;$i -lt 120;$i++){
   if(!(Get-Process -Id $ids -ErrorAction SilentlyContinue)){
     ${windowsVerify}
     $p=Start-Process -FilePath $env:INSTALLER -ArgumentList '/S' -PassThru -Wait
     if($p.ExitCode -eq 0){Start-Process -FilePath $env:APP}
     exit
   }
   Start-Sleep 1
 }`,
      ],
      vars,
    );
    return;
  }
  if (process.platform !== "darwin") throw Error("manual_install");
  const app = path.resolve(path.dirname(process.execPath), "../..");
  if (path.basename(app) !== "Converloop.app") throw Error("manual_install");
  const requirement = run("/usr/bin/codesign", "-d", "-r-", app).split(
    "designated => ",
  )[1];
  if (
    !requirement?.includes("anchor apple generic") ||
    !requirement.includes("com.langagent.app.mygo") ||
    !requirement.includes("subject.OU")
  )
    throw Error("manual_install");
  run("/usr/bin/codesign", "--verify", "--strict", app);
  const stage = mkdtempSync(
    path.join(path.dirname(app), ".converloop-update-"),
  );
  try {
    const mount = mkdtempSync(path.join(tmpdir(), "converloop-image-"));
    const candidate = path.join(stage, "Converloop.app");
    try {
      run(
        "/usr/bin/hdiutil",
        "attach",
        "-readonly",
        "-nobrowse",
        "-mountpoint",
        mount,
        file,
      );
      try {
        run("/usr/bin/ditto", path.join(mount, "Converloop.app"), candidate);
      } finally {
        run("/usr/bin/hdiutil", "detach", mount);
      }
    } finally {
      try {
        rmdirSync(mount);
      } catch {
        /* a busy read-only volume is left mounted */
      }
    }
    run(
      "/usr/bin/codesign",
      "--verify",
      "--deep",
      "--strict",
      "-R",
      `=${requirement}`,
      candidate,
    );
    run("/usr/sbin/spctl", "--assess", "--type", "execute", candidate);
    if (
      run(
        "/usr/bin/plutil",
        "-extract",
        "CFBundleShortVersionString",
        "raw",
        path.join(candidate, "Contents", "Info.plist"),
      ) !== version
    )
      throw Error("unexpected_version");
    await afterExit(
      "/bin/bash",
      ["--noprofile", "--norc", "-c", replaceMacApp],
      {
        ...env,
        HOME: process.env.HOME,
        PATH: "/usr/bin:/bin",
        APP: app,
        STAGE: stage,
      },
    );
  } catch (error) {
    rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}
