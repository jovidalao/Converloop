// Bundles the Electron main and preload entries into dist-electron/.
//
// The renderer is built by Vite (see vite.config.ts); this script only handles the
// Node-side code. Both outputs are CommonJS: Electron's preload must be CJS, and
// keeping main.js CJS lets it `require` the native addons directly.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));

// Native addons cannot be bundled — they load a platform .node binary from their
// own package directory and must stay resolvable in the packaged app's
// node_modules (see the electron-builder `files` allowlist in package.json).
export const NATIVE_EXTERNALS = [
  "electron",
  "@napi-rs/keyring",
  "sherpa-onnx-node",
];

/** @type {import("esbuild").BuildOptions} */
export const sharedOptions = {
  bundle: true,
  platform: "node",
  // Electron 43 ships Node 24; targeting it avoids needless downleveling.
  target: "node24",
  format: "cjs",
  external: NATIVE_EXTERNALS,
  sourcemap: true,
  logLevel: "info",
  define: {
    // app.getVersion() reports Electron's own version when the app is run
    // unpackaged, so the real version is baked in and matches in both modes.
    "process.env.APP_VERSION": JSON.stringify(version),
  },
};

export const entries = [
  { entryPoints: ["electron/main.ts"], outfile: "dist-electron/main.cjs" },
  {
    entryPoints: ["electron/preload.ts"],
    outfile: "dist-electron/preload.cjs",
  },
];

if (import.meta.url === `file://${process.argv[1]}`) {
  await Promise.all(
    entries.map((entry) =>
      build({ ...sharedOptions, ...entry, minify: true, sourcemap: false }),
    ),
  );
}
