// Build-time adapter for the shared Node services. No listening socket, URLs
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
const sender = {
  isDestroyed: () => process.stdout.destroyed,
  send(channel: string, payload: unknown) {
    write({ channel, payload });
  },
};
export const ipcMain = {
  handle(
    _name: string,
    invoke: (
      event: { sender: typeof sender },
      command: string,
      args: unknown,
    ) => Promise<CommandResult>,
  ) {
    const input = createInterface({ input: process.stdin });
    input.on("line", async (line) => {
      const { id, command, args } = JSON.parse(line);
      const result = await invoke({ sender }, command, args);
      write({ id, result });
    });
    input.once("close", () => process.exit(0));
  },
};
