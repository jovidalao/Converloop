// Renderer half of the Electron preload bridge.
//
// The preload script exposes exactly one object on window; everything the app can
// ask the Node side to do goes through `invoke`, and streaming replies come back
// over a `Channel`. Both keep the shapes the app already used, so command names
// and argument objects did not change when the native layer moved to Electron.

interface ConverloopBridge {
  supportsSaveAs?: boolean;
  invoke(command: string, args: Record<string, unknown>): Promise<unknown>;
  subscribeChannel(
    id: string,
    onMessage: (payload: unknown) => void,
  ): () => void;
  onWindowResized(handler: () => void): () => void;
  platform: string;
}

declare global {
  interface Window {
    converloop?: ConverloopBridge;
  }
}

function bridge(): ConverloopBridge {
  const api = window.converloop;
  if (!api) throw new Error("native_bridge_unavailable");
  return api;
}

/**
 * True inside the desktop shell. Tests and any browser-rendered context lack the
 * bridge, and callers that only make sense on the desktop check this first.
 */
export function isDesktopRuntime(): boolean {
  return typeof window !== "undefined" && window.converloop !== undefined;
}

/** Subscribe to window resize/maximize notifications; returns an unsubscribe. */
export function onWindowResized(handler: () => void): () => void {
  return bridge().onWindowResized(handler);
}

/**
 * A streaming reply from a command: the native side sends many messages for one
 * call. Pass an instance as a command argument (`onChunk`, `onEvent`,
 * `onProgress`) and set `onmessage` before invoking.
 */
export class Channel<T> {
  /** Correlates this channel with the sender the main process binds to it. */
  readonly id = crypto.randomUUID();
  private handler: (message: T) => void = () => {};
  private unsubscribe: (() => void) | null = null;
  private persistent = false;

  set onmessage(handler: (message: T) => void) {
    this.handler = handler;
  }

  /**
   * Keep listening after the command that registered this channel resolves.
   * This is for session-style commands whose events arrive later; the owner must
   * call close() during teardown.
   */
  keepAlive(): this {
    this.persistent = true;
    return this;
  }

  shouldCloseAfterInvoke(): boolean {
    return !this.persistent;
  }

  /**
   * Attach to the bridge and return the marker the main process swaps for a live
   * sender. Called by `invoke` while serializing arguments.
   */
  register(): { __converloopChannel: string } {
    this.unsubscribe ??= bridge().subscribeChannel(this.id, (payload) => {
      this.handler(payload as T);
    });
    return { __converloopChannel: this.id };
  }

  /** Stop listening. Channels are per-call, so this runs when the call settles. */
  close(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}

/**
 * Only top-level channel arguments are converted, which is every streaming
 * command's shape and keeps this off the deep-traversal path.
 */
function serializeArgs(args: Record<string, unknown>): {
  payload: Record<string, unknown>;
  channels: Channel<unknown>[];
} {
  const payload: Record<string, unknown> = {};
  const channels: Channel<unknown>[] = [];
  for (const [key, value] of Object.entries(args)) {
    if (value instanceof Channel) {
      channels.push(value as Channel<unknown>);
      payload[key] = value.register();
    } else {
      payload[key] = value;
    }
  }
  return { payload, channels };
}

/**
 * Call a native command. Rejects with the native error string rather than an
 * Error, so codes such as `secret_not_found` and messages such as
 * `HTTP 401: …` reach existing catch blocks unchanged.
 */
export async function invoke<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const { payload, channels } = serializeArgs(args);
  try {
    return (await bridge().invoke(command, payload)) as T;
  } finally {
    // A channel outlives its call only if it leaks; releasing here keeps
    // long sessions from accumulating IPC listeners.
    for (const channel of channels) {
      if (channel.shouldCloseAfterInvoke()) channel.close();
    }
  }
}
