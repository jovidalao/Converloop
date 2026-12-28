import { type ChildProcess, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdtemp, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { CommandArgs } from "../ipc";

type Tool = "claude" | "codex";
function toolName(value: unknown): Tool {
  if (value === "claude" || value === "codex") return value;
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
      const timer = setTimeout(() => {
        reject(Error(`${tool} timed out`));
        child.kill("SIGKILL");
      }, 90000);
      child.on("error", () => reject(Error(`Cannot start ${tool}`)));
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        output += chunk;
        if (output.length > 4_000_000) {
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
        try {
          resolve(finalAnswer(tool, output));
        } catch {
          reject(Error(`${tool}: invalid or empty reply`));
        }
      });
      child.stdin.on("error", () => child.kill("SIGKILL"));
      child.stdin.end(prompt);
    });
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}
export const cliCommands = {
  cli_installed: async (args: CommandArgs) =>
    !!(await locate(toolName(args.tool))),
  cli_generate: generate,
};
