// Verify the packaged service away from the source checkout. Never use the
// developer's profile, CLI sessions, network services or keychain in CI.

import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { verifyWindowsIcon } from "./windows-icon.mjs";

const mac = process.platform === "darwin";
const root = path.resolve(
  "release/mygo",
  mac ? "Converloop.app/Contents" : "Converloop",
);
const exe = process.platform === "win32" ? ".exe" : "";
assert.ok(existsSync(path.join(root, mac ? "MacOS" : "", `Converloop${exe}`)));
if (exe) verifyWindowsIcon(path.join(root, "Converloop.exe"));
if (mac) {
  assert.deepEqual(
    readFileSync(path.join(root, "Resources/icon.icns")),
    readFileSync("assets/icon.icns"),
  );
  if (
    readFileSync(path.join(root, "Info.plist"), "utf8").includes(
      "CFBundleIconName",
    )
  )
    assert.ok(existsSync(path.join(root, "Resources/Assets.car")));
}
const temp = mkdtempSync(path.join(os.tmpdir(), "converloop-verify-"));
let worker;
const server = createServer((req, res) => {
  if (req.url === "/redirect/models") {
    res.writeHead(302, { location: "/v1/models" });
    res.end();
    return;
  }
  if (req.headers.authorization || req.headers["x-api-key"]) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (req.url === "/v1/models") {
    res.end(JSON.stringify({ data: [{ id: "test:local" }] }));
    return;
  }
  if (req.url === "/v1/chat/completions" && req.method === "POST") {
    res.end("local reply");
    return;
  }
  res.writeHead(404);
  res.end();
});
try {
  const cwd = path.join(temp, "resources");
  cpSync(mac ? path.join(root, "Resources") : root, cwd, { recursive: true });
  const node = path.join(cwd, `node${exe}`);
  execFileSync(
    node,
    [
      "-e",
      'require("@napi-rs/keyring");require("sherpa-onnx-node");import("pdfjs-dist/legacy/build/pdf.mjs").then(()=>{if(!globalThis.DOMMatrix)process.exitCode=1})',
    ],
    { cwd, stdio: "inherit" },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = `http://127.0.0.1:${server.address().port}`;
  worker = spawn(node, ["worker.cjs", temp, temp], {
    cwd,
    stdio: ["pipe", "pipe", "inherit"],
    timeout: 30000,
  });
  const lines = createInterface({ input: worker.stdout })[
    Symbol.asyncIterator
  ]();
  let id = 0;
  async function request(command, args) {
    worker.stdin.write(`${JSON.stringify({ id: ++id, command, args })}\n`);
    const response = JSON.parse((await lines.next()).value);
    assert.equal(response.id, id);
    return response.result;
  }
  assert.deepEqual(
    (
      await request("db_select", {
        sql: "SELECT 1 AS id, 2 AS id, ? AS text",
        params: ["你好"],
      })
    ).value,
    [[1, 2, "你好"]],
  );
  assert.deepEqual(
    (await request("local_models", { baseUrl: `${host}/v1` })).value,
    ["test:local"],
  );
  assert.equal(
    (await request("local_models", { baseUrl: `${host}/redirect` })).ok,
    false,
  );
  assert.equal(
    (
      await request("llm_request", {
        url: `${host}/v1/chat/completions`,
        credential: null,
        body: {},
      })
    ).value,
    "local reply",
  );
  assert.equal((await request("cli_installed", { tool: "invalid" })).ok, false);
  worker.stdin.end();
  assert.deepEqual(await once(worker, "exit"), [0, null]);
  console.log(
    "Verified MyGo service, SQLite, native modules, loopback requests and CLI allowlist.",
  );
} finally {
  if (worker && worker.exitCode === null) {
    worker.kill();
    await once(worker, "close");
  }
  server.close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
