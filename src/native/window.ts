import { invoke, isDesktopRuntime, onWindowResized } from "./index";

// Window chrome over the Electron preload bridge. The app draws its own titlebar,
// so it drives minimize / maximize / close and the small-window layout itself.
//
// Sizes and positions are device-independent pixels throughout. Electron's window
// API is uniformly logical, so the two carriers below are interchangeable and the
// centring maths in App stays consistent on HiDPI displays.

export class LogicalSize {
  constructor(
    public readonly width: number,
    public readonly height: number,
  ) {}
}

export class PhysicalSize {
  constructor(
    public readonly width: number,
    public readonly height: number,
  ) {}
}

export class PhysicalPosition {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export type WindowTheme = "light" | "dark" | null;

export interface AppWindow {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  isMaximized(): Promise<boolean>;
  /** Resolves to an unlisten function, matching the previous listener contract. */
  onResized(handler: () => void): Promise<() => void>;
  setTheme(theme: WindowTheme): Promise<void>;
  innerSize(): Promise<PhysicalSize>;
  outerSize(): Promise<PhysicalSize>;
  outerPosition(): Promise<PhysicalPosition>;
  setSize(size: LogicalSize | PhysicalSize): Promise<void>;
  setPosition(position: PhysicalPosition): Promise<void>;
  setMinSize(size: LogicalSize): Promise<void>;
}

export function getCurrentWindow(): AppWindow {
  return {
    minimize: () => invoke<void>("window_minimize"),
    toggleMaximize: () => invoke<void>("window_toggle_maximize"),
    close: () => invoke<void>("window_close"),
    isMaximized: () => invoke<boolean>("window_is_maximized"),

    async onResized(handler) {
      if (!isDesktopRuntime()) return () => {};
      return onWindowResized(handler);
    },

    setTheme: (theme) => invoke<void>("window_set_theme", { theme }),

    async innerSize() {
      const size = await invoke<{ width: number; height: number }>(
        "window_inner_size",
      );
      return new PhysicalSize(size.width, size.height);
    },

    async outerSize() {
      const size = await invoke<{ width: number; height: number }>(
        "window_outer_size",
      );
      return new PhysicalSize(size.width, size.height);
    },

    async outerPosition() {
      const position = await invoke<{ x: number; y: number }>(
        "window_outer_position",
      );
      return new PhysicalPosition(position.x, position.y);
    },

    setSize: (size) =>
      invoke<void>("window_set_size", {
        size: { width: size.width, height: size.height },
      }),

    setPosition: (position) =>
      invoke<void>("window_set_position", {
        position: { x: position.x, y: position.y },
      }),

    setMinSize: (size) =>
      invoke<void>("window_set_min_size", {
        size: { width: size.width, height: size.height },
      }),
  };
}
