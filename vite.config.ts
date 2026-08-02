import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// Renderer build, and the vitest config. The Electron main and preload entries
// are bundled separately by scripts/build-electron.mjs.
// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],

  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },

  // Don't run the vendored design-reference checkouts' test suites
  // (cherry-studio-main, craft-agents-oss-main — the latter uses bun:test).
  test: {
    exclude: [
      ...configDefaults.exclude,
      "cherry-studio-main/**",
      "craft-agents-oss-main/**",
    ],
  },

  // The app's only entry is the root index.html. Without this, Vite's dependency
  // scan crawls every .html under the project root — including the vendored
  // design-reference checkouts — and fails on their unresolvable imports whenever
  // the lockfile changes and a re-scan is triggered.
  optimizeDeps: {
    entries: ["index.html"],
  },

  // Keep the dev runner's output readable: clearing hides main-process errors.
  clearScreen: false,

  server: {
    port: 1420,
    headers: {
      // Mirror of the production CSP in electron/main.ts, which the app:// handler
      // attaches to every response. Dev-only differences: script-src
      // 'unsafe-inline' for the react-refresh preamble, and ws: plus
      // worker-src blob: for the Vite HMR client and its ping worker.
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src blob:; connect-src 'self' ws://localhost:1420",
    },
  },
});
