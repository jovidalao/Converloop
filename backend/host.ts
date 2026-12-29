// Connects the Node services to the Go host over stdio. No listening socket, URLs
// or filesystem paths supplied by the webview are used to locate the worker.
import { createInterface } from "node:readline";
import type { CommandResult } from "./ipc";

const write = (message: unknown) =>
  process.stdout.write(`${JSON.stringify(message)}\n`);
export const net = { fetch: globalThis.fetch };
export const app = {
  getPath(name: string) {
    if (name === "appData") return process.argv[2];
    if (name === "downloads") return process.argv[3];
    throw Error("invalid_path");
  },
};
export const shell = {
  showItemInFolder(path: string) {
    write({ reveal: path });
  },
};
export const sender = {
  isDestroyed: () => process.stdout.destroyed,
  send(channel: string, payload: unknown) {
    write({ channel, payload });
  },
};
export function serve(
  invoke: (command: unknown, args: unknown) => Promise<CommandResult>,
) {
  const input = createInterface({ input: process.stdin });
  input.on("line", async (line) => {
    const { id, command, args } = JSON.parse(line);
    write({ id, result: await invoke(command, args) });
  });
  input.once("close", () => process.exit(0));
}
