import { type ChildProcess, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdtemp, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { codexModels } from "../../src/providers/catalog";
import type { CommandArgs } from "../ipc";

type Tool = "claude" | "codex" | "agy";
function toolName(value: unknown): Tool {
  if (value === "agy" || value === "claude" || value === "codex") return value;
  throw Error("Invalid CLI");
}

// A Finder launch does not inherit the login shell. Never run a login shell,
// search the current directory, or accept executable paths from the renderer.
async function locate(tool: Tool) {
  const home = homedir();
  const paths = [
    ...(process.env.PATH ?? "").split(path.delimiter),
    path.join(home, ".local", "bin"),
    path.join(home, "Library", "pnpm", "bin"),
    path.join(home, "Library", "pnpm"),
    path.join(
      home,
      ".local",
      "share",
      "mise",
      "installs",
      "node",
      "lts",
      "bin",
    ),
    path.join(home, ".volta", "bin"),
    path.join(home, ".local", "share", "pnpm"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
  for (const dir of new Set(paths)) {
    if (!path.isAbsolute(dir) || dir.split(path.sep).includes("node_modules"))
      continue;
    const file = path.join(
      dir,
      process.platform === "win32" ? `${tool}.exe` : tool,
    );
    try {
      await access(file, constants.X_OK);
      if ((await stat(file)).isFile()) return file;
    } catch {}
  }
  return null;
}

export function argumentsFor(tool: Tool, model: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(model))
    throw Error("Invalid CLI model ID");
  const selection = model === "default" ? [] : ["--model", model];
  if (tool === "agy")
    return [
      "--no-server",
      "--sandbox",
      "--disable-slash-commands",
      "--settings",
      JSON.stringify({
        permissions: {
          deny: [
            "read_file",
            "write_file",
            "read_url",
            "execute_url",
            "download_url",
            "command",
            "mcp",
          ].map((action) => `${action}(*)`),
        },
      }),
      "--print-timeout",
      "80s",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      ...selection,
      "-p",
      "",
    ];
  return tool === "claude"
    ? [
        "-p",
        "--safe-mode",
        "--tools",
        "",
        "--strict-mcp-config",
        "--no-session-persistence",
        "--output-format",
        "json",
        ...selection,
      ]
    : [
        "exec",
        "--ephemeral",
        "--no-read-memories",
        "--no-subagents",
        "--ignore-user-config",
        "--ignore-rules",
        "--skip-git-repo-check",
        "--web-search",
        "disabled",
        "--sandbox",
        "read-only",
        "--disable",
        "shell_tool",
        "--disable",
        "unified_exec",
        "--json",
        ...selection,
        "-",
      ];
}
export function finalAnswer(tool: Tool, output: string): string {
  let text = "";
  if (tool === "claude") {
    const response = JSON.parse(output);
    if (response.is_error)
      throw Error("Claude Code: check sign-in, model access and usage limits.");
    text = response.result;
  } else {
    for (const line of output.trim().split(/\r?\n/)) {
      const event = JSON.parse(line);
      if (tool === "agy") {
        if (event.event === "result") {
          if (event.result?.status !== "SUCCESS")
            throw Error("Antigravity request failed");
          text = event.result.response;
        }
        continue;
      }
      if (event.type === "turn.failed" || event.type === "error")
        throw Error("Codex: check sign-in, model access and usage limits.");
      if (
        event.type === "item.completed" &&
        event.item?.type === "agent_message" &&
        (!event.item.phase || event.item.phase === "final_answer")
      )
        text = event.item.text;
    }
  }
  if (typeof text !== "string" || !text.trim()) throw Error("No CLI reply");
  return text.trim();
}
const running = new Set<ChildProcess>();
export function stopCli() {
  for (const child of running) child.kill("SIGKILL");
}
async function generate(args: CommandArgs) {
  const tool = toolName(args.tool);
  const argv = argumentsFor(tool, String(args.model));
  const prompt = args.prompt;
  if (
    typeof prompt !== "string" ||
    !prompt.trim() ||
    Buffer.byteLength(prompt) > 1_000_000
  )
    throw Error("Invalid CLI prompt size");
  const input =
    tool === "agy"
      ? `${JSON.stringify({
          event: "user",
          message: { content: [{ type: "text", text: prompt }] },
        })}\n`
      : prompt;
  const response = await run(tool, argv, input, false);
  try {
    return finalAnswer(tool, response);
  } catch {
    throw Error(`${tool}: check sign-in, model access and usage limits.`);
  }
}

export function catalogIds(tool: Tool, output: string): string[] {
  const candidates: unknown[] = [];
  if (tool === "codex") {
    candidates.push(...codexModels(JSON.parse(output)));
  } else if (tool === "agy") {
    for (const line of output.split(/\r?\n/))
      if (line.includes("\t")) candidates.push(line.split("\t")[0]);
  } else {
    for (const line of output.trim().split(/\r?\n/)) {
      const event = JSON.parse(line);
      if (
        event.type !== "control_response" ||
        event.response?.request_id !== "catalog"
      )
        continue;
      for (const item of event.response.response.models)
        candidates.push(item?.resolvedModel ?? item?.value);
    }
  }
  const ids = [
    ...new Set(
      candidates.filter(
        (id): id is string =>
          typeof id === "string" &&
          id !== "default" &&
          /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(id),
      ),
    ),
  ];
  if (!ids.length) throw Error("No CLI models available");
  return ids;
}

async function catalog(args: CommandArgs) {
  const tool = toolName(args.tool);
  const argv =
    tool === "codex"
      ? ["debug", "models"]
      : tool === "agy"
        ? ["models"]
        : [
            ...argumentsFor("claude", "default").slice(0, -1),
            "stream-json",
            "--input-format",
            "stream-json",
            "--verbose",
          ];
  const input =
    tool === "claude"
      ? `${JSON.stringify({
          type: "control_request",
          request_id: "catalog",
          request: { subtype: "initialize" },
        })}\n`
      : "";
  const response = await run(tool, argv, input, true);
  try {
    return catalogIds(tool, response);
  } catch {
    throw Error("No CLI models available");
  }
}

async function run(
  tool: Tool,
  argv: string[],
  input: string,
  listing: boolean,
) {
  const file = await locate(tool);
  if (!file) throw Error(`${tool} not installed`);
  const cwd = await mkdtemp(path.join(tmpdir(), "converloop-"));
  try {
    const env: NodeJS.ProcessEnv = {};
    for (const key of [
      "HOME",
      "USER",
      "USERPROFILE",
      "SystemRoot",
      "LOCALAPPDATA",
      "APPDATA",
      "TEMP",
      "TMP",
      "TMPDIR",
      "LANG",
      "LC_ALL",
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "NO_PROXY",
      "CODEX_HOME",
    ]) {
      if (process.env[key]) env[key] = process.env[key];
    }
    env.PATH = [
      path.dirname(process.execPath),
      path.dirname(file),
      ...(process.env.PATH ?? "")
        .split(path.delimiter)
        .filter(
          (p) =>
            path.isAbsolute(p) && !p.split(path.sep).includes("node_modules"),
        ),
    ].join(path.delimiter);
    return await new Promise<string>((resolve, reject) => {
      if (running.size >= 6) {
        reject(Error("Too many concurrent CLI requests"));
        return;
      }
      const child = spawn(file, argv, {
        cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      });
      running.add(child);
      let output = "";
      const timer = setTimeout(
        () => {
          reject(Error(`${tool} timed out`));
          child.kill("SIGKILL");
        },
        listing ? 20000 : 90000,
      );
      child.on("error", () => reject(Error(`Cannot start ${tool}`)));
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        output += chunk;
        if (output.length > (listing ? 16_000_000 : 4_000_000)) {
          child.kill("SIGKILL");
          reject(Error("CLI reply too large"));
        }
      });
      child.once("close", (code) => {
        clearTimeout(timer);
        running.delete(child);
        if (code !== 0) {
          reject(
            Error(
              `${tool}: check CLI version, sign-in, model access and usage limits.`,
            ),
          );
          return;
        }
        resolve(output);
      });
      child.stdin.on("error", () => child.kill("SIGKILL"));
      child.stdin.end(input);
    });
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}
export const cliCommands = {
  cli_installed: async (args: CommandArgs) =>
    !!(await locate(toolName(args.tool))),
  cli_generate: generate,
  cli_models: catalog,
};
