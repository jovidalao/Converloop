// Development runner: Vite dev server for the renderer, esbuild in watch mode for
// the Electron entries, and an Electron process that restarts when main/preload
// change.
import { spawn } from "node:child_process";
import process from "node:process";
import electronBinary from "electron";
import { context } from "esbuild";
import { createServer } from "vite";
import { entries, sharedOptions } from "./build-electron.mjs";

const server = await createServer();
await server.listen();
const address = server.httpServer?.address();
if (!address || typeof address === "string") {
  throw new Error("vite dev server did not report a port");
}
const devUrl = `http://localhost:${address.port}`;
server.printUrls();

let child = null;
let restarting = false;

function startElectron() {
  child = spawn(electronBinary, ["dist-electron/main.cjs"], {
    stdio: "inherit",
    env: { ...process.env, VITE_DEV_SERVER_URL: devUrl },
  });
  child.on("exit", (code) => {
    // A restart kills the process on purpose; only a real exit ends the session.
    if (restarting) return;
    void shutdown(code ?? 0);
  });
}

function restartElectron() {
  if (!child) {
    startElectron();
    return;
  }
  restarting = true;
  child.once("exit", () => {
    restarting = false;
    startElectron();
  });
  child.kill();
}

// One esbuild context per entry, each rebuilding independently. The plugin fires
// after every rebuild, including the first, which is what launches Electron.
let started = false;
const contexts = await Promise.all(
  entries.map((entry) =>
    context({
      ...sharedOptions,
      ...entry,
      logLevel: "warning",
      plugins: [
        {
          name: "restart-electron",
          setup(build) {
            build.onEnd((result) => {
              if (result.errors.length > 0) return;
              if (!started) return;
              restartElectron();
            });
          },
        },
      ],
    }),
  ),
);
await Promise.all(contexts.map((ctx) => ctx.watch()));
started = true;
startElectron();

async function shutdown(code) {
  restarting = true;
  child?.kill();
  await Promise.all(contexts.map((ctx) => ctx.dispose()));
  await server.close();
  process.exit(code);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => void shutdown(0));
}
