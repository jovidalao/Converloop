import { contextBridge, ipcRenderer } from "electron";
import {
  CHANNEL_MESSAGE_PREFIX,
  type CommandResult,
  INVOKE_CHANNEL,
  WINDOW_RESIZED_EVENT,
} from "./ipc";

// The only bridge between the renderer and Node. Everything the frontend can
// reach is listed here; the renderer itself runs with contextIsolation and no
// Node integration, so a compromised page cannot widen this surface.

const api = {
  /**
   * Rejects with the native error string rather than an Error: call sites compare
   * codes like `secret_not_found` and render server messages verbatim.
   */
  async invoke(
    command: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    const result = (await ipcRenderer.invoke(
      INVOKE_CHANNEL,
      command,
      args,
    )) as CommandResult;
    if (result.ok) return result.value;
    throw result.error;
  },

  /** Subscribe to a streaming command's channel; returns an unsubscribe function. */
  subscribeChannel(
    id: string,
    onMessage: (payload: unknown) => void,
  ): () => void {
    const listener = (_event: unknown, payload: unknown) => onMessage(payload);
    const channel = `${CHANNEL_MESSAGE_PREFIX}${id}`;
    ipcRenderer.on(channel, listener);
    return () => {
      ipcRenderer.off(channel, listener);
    };
  },

  /** Window resize/maximize notifications, for the custom caption controls. */
  onWindowResized(handler: () => void): () => void {
    const listener = () => handler();
    ipcRenderer.on(WINDOW_RESIZED_EVENT, listener);
    return () => {
      ipcRenderer.off(WINDOW_RESIZED_EVENT, listener);
    };
  },

  /** Drives `[data-platform]` chrome decisions without exposing all of process. */
  platform: process.platform,
};

contextBridge.exposeInMainWorld("converloop", api);

export type ConverloopBridge = typeof api;
