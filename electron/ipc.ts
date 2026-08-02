import { ipcMain, type WebContents } from "electron";

// Electron `invoke` + streaming-channel IPC. Commands keep the snake_case names
// the frontend already used, and their arguments keep the established camelCase
// shape, so call sites did not have to change when the native layer moved to Node.

export const INVOKE_CHANNEL = "converloop:invoke";
export const CHANNEL_MESSAGE_PREFIX = "converloop:channel:";
/** Window resize/maximize notification, for the app's custom caption controls. */
export const WINDOW_RESIZED_EVENT = "converloop:window-resized";

/** Marker a renderer-side Channel serializes into when passed as a command argument. */
interface ChannelMarker {
  __converloopChannel: string;
}

function isChannelMarker(value: unknown): value is ChannelMarker {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ChannelMarker).__converloopChannel === "string"
  );
}

/** Main-process side of a renderer Channel: send() forwards one message. */
export interface CommandChannel<T> {
  send(payload: T): void;
}

export type CommandArgs = Record<string, unknown>;

/** Identifies the calling window, for commands that act on it (window chrome). */
export interface CommandContext {
  sender: WebContents;
}

export type CommandHandler = (
  args: CommandArgs,
  context: CommandContext,
) => unknown | Promise<unknown>;

const handlers = new Map<string, CommandHandler>();

export function registerCommand(name: string, handler: CommandHandler): void {
  if (handlers.has(name)) {
    throw new Error(`duplicate command registration: ${name}`);
  }
  handlers.set(name, handler);
}

export function registerCommands(map: Record<string, CommandHandler>): void {
  for (const [name, handler] of Object.entries(map)) {
    registerCommand(name, handler);
  }
}

function channelFor<T>(sender: WebContents, id: string): CommandChannel<T> {
  return {
    send(payload: T) {
      // A window closed mid-stream is normal (the user navigated away or quit);
      // dropping the message is the right behaviour, not an error.
      if (sender.isDestroyed()) return;
      sender.send(`${CHANNEL_MESSAGE_PREFIX}${id}`, payload);
    },
  };
}

/**
 * Replace channel markers with live senders. Only top-level arguments are
 * inspected, which is all the command surface uses (onChunk / onEvent /
 * onProgress) and keeps the hot path free of deep traversal.
 */
function bindChannels(sender: WebContents, args: CommandArgs): CommandArgs {
  const bound: CommandArgs = {};
  for (const [key, value] of Object.entries(args)) {
    bound[key] = isChannelMarker(value)
      ? channelFor(sender, value.__converloopChannel)
      : value;
  }
  return bound;
}

/**
 * Errors reach the frontend as plain strings, matching the established native
 * contract: call sites compare against codes such as
 * `secret_not_found` and render messages like `HTTP 401: …` verbatim.
 */
function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Commands answer with an envelope rather than a rejected promise: Electron
 * rewrites a rejected `ipcMain.handle` into
 * `Error invoking remote method '…': <message>`, which would corrupt the exact
 * error strings the frontend matches on. The renderer unwraps this and rejects
 * with the bare string expected by renderer call sites.
 */
export type CommandResult =
  | { ok: true; value: unknown }
  | { ok: false; error: string };

export function installIpcBridge(): void {
  ipcMain.handle(
    INVOKE_CHANNEL,
    async (event, command: unknown, args: unknown): Promise<CommandResult> => {
      try {
        if (typeof command !== "string") {
          throw new Error("invalid command");
        }
        const handler = handlers.get(command);
        if (!handler) {
          throw new Error(`unknown command: ${command}`);
        }
        const payload =
          typeof args === "object" && args !== null
            ? (args as CommandArgs)
            : ({} as CommandArgs);
        const value = await handler(bindChannels(event.sender, payload), {
          sender: event.sender,
        });
        return { ok: true, value: value ?? null };
      } catch (error) {
        return { ok: false, error: errorMessage(error) };
      }
    },
  );
}
