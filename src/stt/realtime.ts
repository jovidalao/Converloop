import { loadConfig } from "../config";
import { recordAiServiceFailure } from "../lib/ai-service-log";
import { Channel, invoke } from "../native";
import {
  hasSttApiKey,
  languageHintsFor,
  loadSttConfig,
  MissingSttApiKeyError,
  SONIOX_STT_KEY_ACCOUNT,
} from "./config";

// The renderer captures PCM, while the Electron main process owns the Soniox
// WebSocket and injects the Keychain credential. Stored secrets never cross the
// native IPC boundary.
const FINALIZE_TIMEOUT_MS = 10_000;

interface SonioxToken {
  text: string;
  is_final?: boolean;
}

interface SonioxMessage {
  tokens?: SonioxToken[];
  error_code?: number;
  error_message?: string;
  finished?: boolean;
}

export interface StreamingSession {
  stop(): Promise<string>;
  cancel(): void;
}

function audioBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

export async function startSonioxStream(handlers: {
  onPartial: (text: string) => void;
  onError: (error: Error) => void;
}): Promise<StreamingSession> {
  const startedAt = Date.now();
  const sttConfig = loadSttConfig();
  if (!(await hasSttApiKey("soniox"))) throw new MissingSttApiKeyError();
  const app = loadConfig();
  const hints = languageHintsFor([app.targetLanguage, app.nativeLanguage]);

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const releaseMic = () => {
    for (const track of stream.getTracks()) track.stop();
  };
  const ctx = new AudioContext();
  const closeCtx = () => {
    ctx.close().catch(() => {});
  };
  try {
    await ctx.audioWorklet.addModule("/pcm-worklet.js");
  } catch (error) {
    releaseMic();
    closeCtx();
    throw error instanceof Error ? error : new Error(String(error));
  }

  const source = ctx.createMediaStreamSource(stream);
  const capture = new AudioWorkletNode(ctx, "pcm-capture");
  const mute = ctx.createGain();
  mute.gain.value = 0;

  let finalText = "";
  let pendingText = "";
  let settled = false;
  let stopping = false;
  let serverFinished = false;
  let sessionId: string | null = null;
  let finishResolve: ((text: string) => void) | null = null;
  let finishReject: ((error: Error) => void) | null = null;
  let finalizeTimer: ReturnType<typeof setTimeout> | null = null;
  let sendChain: Promise<void> = Promise.resolve();
  // stt_realtime_start returns after the socket opens, while events continue for
  // the whole recording session. Keep this channel beyond that invocation and
  // close it explicitly in teardown.
  const events = new Channel<string>().keepAlive();

  const teardown = () => {
    if (settled) return;
    settled = true;
    if (finalizeTimer) clearTimeout(finalizeTimer);
    capture.port.onmessage = null;
    events.close();
    releaseMic();
    closeCtx();
    if (sessionId && !serverFinished) {
      void invoke("stt_realtime_cancel", { sessionId }).catch(() => {});
    }
  };

  const finish = (confirmedByServer = true) => {
    if (settled) return;
    serverFinished = confirmedByServer;
    const text = (finalText + pendingText).trim();
    const resolve = finishResolve;
    finishResolve = null;
    finishReject = null;
    teardown();
    resolve?.(text);
  };

  const fail = (error: Error) => {
    if (settled) return;
    recordAiServiceFailure({ kind: "stt.soniox", error, startedAt });
    const reject = finishReject;
    finishResolve = null;
    finishReject = null;
    teardown();
    if (reject) reject(error);
    else handlers.onError(error);
  };

  events.onmessage = (raw) => {
    if (settled) return;
    let message: SonioxMessage;
    try {
      message = JSON.parse(raw) as SonioxMessage;
    } catch {
      return;
    }
    if (message.error_code) {
      fail(
        new Error(
          `Soniox ${message.error_code}: ${message.error_message ?? ""}`,
        ),
      );
      return;
    }
    if (message.tokens?.length) {
      let tentative = "";
      for (const token of message.tokens) {
        if (token.text.startsWith("<")) continue;
        if (token.is_final) finalText += token.text;
        else tentative += token.text;
      }
      pendingText = tentative;
      handlers.onPartial(finalText + pendingText);
    }
    if (message.finished) finish(true);
  };

  try {
    sessionId = await invoke<string>("stt_realtime_start", {
      credentialAccount: SONIOX_STT_KEY_ACCOUNT,
      model: sttConfig.sonioxModel,
      sampleRate: Math.round(ctx.sampleRate),
      languageHints: hints,
      onEvent: events,
    });
  } catch (error) {
    events.close();
    releaseMic();
    closeCtx();
    throw error instanceof Error ? error : new Error(String(error));
  }

  source.connect(capture);
  capture.connect(mute);
  mute.connect(ctx.destination);
  void ctx.resume();

  capture.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
    if (settled || stopping || !sessionId) return;
    const currentSession = sessionId;
    const audioB64 = audioBase64(event.data);
    sendChain = sendChain
      .then(() =>
        invoke<void>("stt_realtime_send", {
          sessionId: currentSession,
          audioB64,
        }),
      )
      .catch((error) => {
        fail(error instanceof Error ? error : new Error(String(error)));
      });
  };

  return {
    stop() {
      return new Promise<string>((resolve, reject) => {
        if (settled) {
          resolve((finalText + pendingText).trim());
          return;
        }
        stopping = true;
        finishResolve = resolve;
        finishReject = reject;
        releaseMic();
        closeCtx();
        const currentSession = sessionId;
        if (!currentSession) {
          finish(false);
          return;
        }
        void sendChain
          .then(() =>
            invoke("stt_realtime_finish", { sessionId: currentSession }),
          )
          .catch((error) =>
            fail(error instanceof Error ? error : new Error(String(error))),
          );
        finalizeTimer = setTimeout(() => finish(false), FINALIZE_TIMEOUT_MS);
      });
    },
    cancel() {
      teardown();
    },
  };
}
