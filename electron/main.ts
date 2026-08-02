import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  nativeImage,
  net,
  protocol,
  session,
  shell,
} from "electron";
import {
  installIpcBridge,
  registerCommands,
  WINDOW_RESIZED_EVENT,
} from "./ipc";
import { backupCommands } from "./modules/backup";
import { backupRestoreCommands } from "./modules/backup-restore";
import { closeDatabase, databaseCommands } from "./modules/db";
import { edgeTtsCommands } from "./modules/edge-tts";
import { llmCommands } from "./modules/llm";
import { materialCommands } from "./modules/material";
import { oauthCommands } from "./modules/oauth";
import { personaMemoryCommands } from "./modules/persona-memory";
import { profileCommands } from "./modules/profile";
import { secretsCommands } from "./modules/secrets";
import { sttCommands } from "./modules/stt";
import { sttLocalCommands } from "./modules/stt-local";
import { updateCheckCommands } from "./modules/update-check";
import { windowCommands } from "./modules/window";
import { adoptLegacyConfigDir } from "./paths";

// Vite injects this when the dev runner starts; its absence means a packaged app.
const devServerUrl = process.env.VITE_DEV_SERVER_URL;
const RENDERER_DIR = path.join(__dirname, "..", "dist");

/**
 * The electron-builder icon config controls the packaged executable, but a
 * development BrowserWindow otherwise inherits Electron's default icon. Keep
 * the window, taskbar, and Dock artwork on the same source as the renderer.
 * `dist/icon.png` is inside app.asar in packaged builds; the other candidates
 * cover a fresh `pnpm dev` before Vite has produced `dist/`.
 */
function loadAppIcon() {
  const candidates = [
    path.join(RENDERER_DIR, "icon.png"),
    path.join(__dirname, "..", "assets", "icon.png"),
    path.join(process.cwd(), "public", "icon.png"),
    path.join(process.resourcesPath, "icon.png"),
  ];
  const iconPath = candidates.find((candidate) => existsSync(candidate));
  if (!iconPath) return undefined;

  const icon = nativeImage.createFromBuffer(readFileSync(iconPath));
  return icon.isEmpty() ? undefined : icon;
}

// The renderer is served from a custom standard scheme rather than file://.
// file:// pages get an opaque origin, which makes a `default-src 'self'` CSP
// unreliable and breaks fetch of same-directory assets; app:// gives the bundle a
// real origin that 'self' can refer to.
const APP_SCHEME = "app";
const APP_ORIGIN = `${APP_SCHEME}://converloop`;

// Production CSP for the Electron renderer. blob: is allowed for images because
// imported material previews are object URLs.
// Every outbound network call is made by this process, so the renderer itself
// never needs a remote connect-src.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self'",
].join("; ");

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

// Must happen before `ready`, while Electron's paths can still be redirected at
// the directory used by earlier desktop releases.
adoptLegacyConfigDir();
if (process.platform === "win32") {
  // Keep the development taskbar identity aligned with electron-builder's
  // packaged appId, so Windows resolves the Converloop icon rather than the
  // generic Electron executable icon.
  app.setAppUserModelId("com.langagent.app");
}

function isTrustedRendererUrl(url: string): boolean {
  const root = (devServerUrl ?? APP_ORIGIN).replace(/\/+$/, "");
  return (
    url === root ||
    url.startsWith(`${root}/`) ||
    url.startsWith(`${root}?`) ||
    url.startsWith(`${root}#`)
  );
}

/**
 * The renderer needs microphone capture and nothing else. Electron otherwise
 * leaves web permission decisions to Chromium defaults, so both check and
 * request paths are pinned to the trusted main frame and audio-only media.
 */
function configureRendererPermissions(): void {
  const desktopSession = session.defaultSession;
  desktopSession.setPermissionCheckHandler(
    (webContents, permission, requestingOrigin, details) =>
      permission === "media" &&
      details.isMainFrame &&
      details.mediaType === "audio" &&
      webContents !== null &&
      isTrustedRendererUrl(webContents.getURL()) &&
      isTrustedRendererUrl(requestingOrigin),
  );
  desktopSession.setPermissionRequestHandler(
    (webContents, permission, callback, details) => {
      const mediaTypes =
        permission === "media" && "mediaTypes" in details
          ? details.mediaTypes
          : undefined;
      callback(
        permission === "media" &&
          isTrustedRendererUrl(webContents.getURL()) &&
          Array.isArray(mediaTypes) &&
          mediaTypes.length > 0 &&
          mediaTypes.every((type) => type === "audio"),
      );
    },
  );
}

function serveRenderer(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const { pathname } = new URL(request.url);
    const relative = decodeURIComponent(pathname).replace(/^\/+/, "");
    // Containment check: a crafted app:// URL must not escape the bundle.
    const root = path.resolve(RENDERER_DIR);
    const resolved = path.resolve(root, relative || "index.html");
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      return new Response("not found", { status: 404 });
    }
    const response = await net.fetch(pathToFileURL(resolved).toString());
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    return new Response(response.body, {
      status: response.status,
      headers,
    });
  });
}

function createWindow(): BrowserWindow {
  const isMac = process.platform === "darwin";
  const isWindows = process.platform === "win32";
  const appIcon = loadAppIcon();
  const win = new BrowserWindow({
    title: "Converloop",
    icon: appIcon,
    width: 1040,
    height: 720,
    minWidth: 720,
    minHeight: 520,
    show: false,
    // The app draws its own titlebar. macOS keeps the native traffic lights
    // inset over the custom chrome; other platforms render WindowControls.
    frame: !isWindows,
    titleBarStyle: isMac ? "hiddenInset" : "default",
    trafficLightPosition: isMac ? { x: 21, y: 24 } : undefined,
    // Native vibrancy behind the translucent sidebar/titlebar, replacing the
    // window-vibrancy crate. The chat surface stays opaque for readability.
    vibrancy: isMac ? "sidebar" : undefined,
    visualEffectState: isMac ? "followWindow" : undefined,
    backgroundColor: isMac ? "#00000000" : "#1c1c1e",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once("ready-to-show", () => win.show());

  // WindowControls tracks maximize state from these.
  win.on("resize", () => win.webContents.send(WINDOW_RESIZED_EVENT));
  win.on("maximize", () => win.webContents.send(WINDOW_RESIZED_EVENT));
  win.on("unmaximize", () => win.webContents.send(WINDOW_RESIZED_EVENT));

  // Links must never navigate the app shell away from the bundle.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isTrustedRendererUrl(url)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });

  if (devServerUrl) void win.loadURL(devServerUrl);
  else void win.loadURL(`${APP_ORIGIN}/index.html`);

  return win;
}

// A second instance would open the same SQLite file and the same OS vault
// entries from a separate process; focus the existing window instead.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  installIpcBridge();
  registerCommands({
    ...databaseCommands,
    ...secretsCommands,
    ...llmCommands,
    ...materialCommands,
    ...edgeTtsCommands,
    ...oauthCommands,
    ...profileCommands,
    ...personaMemoryCommands,
    ...backupCommands,
    ...backupRestoreCommands,
    ...sttCommands,
    ...sttLocalCommands,
    ...updateCheckCommands,
    ...windowCommands,
  });

  void app.whenReady().then(() => {
    if (!devServerUrl) serveRenderer();
    configureRendererPermissions();
    if (process.platform === "darwin" && app.dock) {
      const appIcon = loadAppIcon();
      if (appIcon) app.dock.setIcon(appIcon);
    }
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("will-quit", () => {
    closeDatabase();
  });
}
