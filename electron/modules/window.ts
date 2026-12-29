import { BrowserWindow, nativeTheme, screen, shell } from "electron";
import type { CommandArgs, CommandContext } from "../ipc";

// Window chrome commands for the Electron preload bridge. The app draws its own
// titlebar, so it needs to drive minimize / maximize / close and the small-window
// layout itself.
//
// All geometry here is in device-independent pixels. Electron's BrowserWindow API
// is uniformly logical, so the frontend's LogicalSize/PhysicalSize carriers both
// map onto the same units and the small-window centring maths stays consistent on
// HiDPI displays.

function windowFor(context: CommandContext): BrowserWindow {
  const win = BrowserWindow.fromWebContents(context.sender);
  if (!win) throw new Error("window_not_found");
  return win;
}

function size(args: CommandArgs): { width: number; height: number } {
  const value = args.size as { width?: unknown; height?: unknown } | undefined;
  const width = Math.round(Number(value?.width));
  const height = Math.round(Number(value?.height));
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    throw new Error("window_size_invalid");
  }
  return { width, height };
}

function position(args: CommandArgs): { x: number; y: number } {
  const value = args.position as { x?: unknown; y?: unknown } | undefined;
  const x = Math.round(Number(value?.x));
  const y = Math.round(Number(value?.y));
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("window_position_invalid");
  }
  return { x, y };
}

const mainFrames = new WeakMap<
  BrowserWindow,
  { bounds: Electron.Rectangle; maximized: boolean }
>();
export const windowCommands = {
  window_set_compact: (args: CommandArgs, context: CommandContext) => {
    const win = windowFor(context);
    const saved = mainFrames.get(win);
    if (win.isFullScreen() || !!saved === args.compact) return !!saved;
    const bounds = saved?.bounds ?? win.getNormalBounds();
    if (!saved) mainFrames.set(win, { bounds, maximized: win.isMaximized() });
    if (win.isMaximized()) win.unmaximize();
    const { workArea: work } = screen.getDisplayMatching(bounds);
    const width = Math.min(saved ? bounds.width : 420, work.width);
    const height = Math.min(saved ? bounds.height : 600, work.height);
    const x = Math.round(bounds.x + (bounds.width - width) / 2);
    const y = Math.round(bounds.y + (bounds.height - height) / 2);
    if (!saved) win.setMinimumSize(360, 480);
    win.setBounds(
      {
        x: Math.max(work.x, Math.min(x, work.x + work.width - width)),
        y: Math.max(work.y, Math.min(y, work.y + work.height - height)),
        width,
        height,
      },
      process.platform === "darwin" && args.animate === true,
    );
    if (saved) {
      win.setMinimumSize(720, 520);
      mainFrames.delete(win);
      if (saved.maximized) win.maximize();
    }
    return !saved;
  },

  window_minimize: (_args: CommandArgs, context: CommandContext) => {
    windowFor(context).minimize();
  },

  window_toggle_maximize: (_args: CommandArgs, context: CommandContext) => {
    const win = windowFor(context);
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  },

  window_close: (_args: CommandArgs, context: CommandContext) => {
    windowFor(context).close();
  },

  window_is_maximized: (_args: CommandArgs, context: CommandContext) =>
    windowFor(context).isMaximized(),

  window_inner_size: (_args: CommandArgs, context: CommandContext) => {
    const [width, height] = windowFor(context).getContentSize();
    return { width, height };
  },

  window_outer_size: (_args: CommandArgs, context: CommandContext) => {
    const [width, height] = windowFor(context).getSize();
    return { width, height };
  },

  window_outer_position: (_args: CommandArgs, context: CommandContext) => {
    const [x, y] = windowFor(context).getPosition();
    return { x, y };
  },

  window_set_size: (args: CommandArgs, context: CommandContext) => {
    const { width, height } = size(args);
    windowFor(context).setSize(width, height);
  },

  window_set_position: (args: CommandArgs, context: CommandContext) => {
    const { x, y } = position(args);
    windowFor(context).setPosition(x, y);
  },

  window_set_min_size: (args: CommandArgs, context: CommandContext) => {
    const { width, height } = size(args);
    windowFor(context).setMinimumSize(width, height);
  },

  /**
   * Sync the native window appearance with the in-app theme so the macOS traffic
   * lights match. `null` restores "follow the OS", which must not stay pinned or
   * the app's own "system" mode would freeze at whatever was last forced.
   */
  window_set_theme: (args: CommandArgs) => {
    const theme = args.theme;
    nativeTheme.themeSource =
      theme === "dark" || theme === "light" ? theme : "system";
  },

  /** Open a URL in the user's browser, never in the app window. */
  open_external: async (args: CommandArgs) => {
    const url = String(args.url ?? "");
    // Only real web links: a file:// or custom-scheme URL handed to the OS opener
    // is an arbitrary-launch primitive if a link ever reaches it from content.
    if (!/^https?:\/\//i.test(url)) throw new Error("url_not_allowed");
    await shell.openExternal(url);
  },
};
