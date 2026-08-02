import { randomUUID } from "node:crypto";
import { net } from "electron";
import WebSocket from "ws";
import type { CommandArgs, CommandChannel } from "../ipc";
import { readSecret } from "./secrets";

// Speech-to-text. OpenAI-compatible engines send HTTP from here, like llm.ts, so
// the renderer never holds the credential.
//
// Soniox real-time audio is captured in the renderer, but its WebSocket lives
// here for the same reason: the Keychain credential never crosses into
// JavaScript.

const SONIOX_WS_URL = "wss://stt-rt.soniox.com/transcribe-websocket";
const SONIOX_ACCOUNT = "soniox_stt_api_key";
const MAX_AUDIO_CHUNK_BYTES = 1024 * 1024;

interface RealtimeSession {
  socket: WebSocket;
  stopping: boolean;
}

const sessions = new Map<string, RealtimeSession>();

function realtimeError(message: string): string {
  return JSON.stringify({ error_code: -1, error_message: message });
}

function session(sessionId: string): RealtimeSession {
  const found = sessions.get(sessionId);
  if (!found) throw new Error("stt_realtime_session_not_found");
  return found;
}

async function startRealtime(args: CommandArgs): Promise<string> {
  const credentialAccount = String(args.credentialAccount ?? "");
  const model = String(args.model ?? "").trim();
  const sampleRate = Number(args.sampleRate ?? 0);
  if (credentialAccount !== SONIOX_ACCOUNT || !model || !sampleRate) {
    throw new Error("credential_request_invalid");
  }
  const apiKey = await readSecret(credentialAccount);
  if (apiKey === null) throw new Error("secret_not_found");

  const onEvent = args.onEvent as CommandChannel<string> | undefined;
  const languageHints = (args.languageHints ?? []) as string[];
  const socket = new WebSocket(SONIOX_WS_URL);
  const sessionId = randomUUID();
  const entry: RealtimeSession = { socket, stopping: false };

  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", (error) =>
      reject(new Error(`Soniox connection failed: ${error.message}`)),
    );
  });

  socket.send(
    JSON.stringify({
      api_key: apiKey,
      model,
      audio_format: "pcm_s16le",
      sample_rate: sampleRate,
      num_channels: 1,
      enable_language_identification: true,
      ...(languageHints.length > 0 ? { language_hints: languageHints } : {}),
    }),
  );

  socket.on("message", (data: Buffer, isBinary: boolean) => {
    if (isBinary) return;
    const text = data.toString("utf8");
    onEvent?.send(text);
    try {
      if ((JSON.parse(text) as { finished?: boolean }).finished === true) {
        sessions.delete(sessionId);
        socket.close();
      }
    } catch {
      // A frame that is not JSON is forwarded above and otherwise ignored.
    }
  });

  socket.on("close", () => {
    if (!sessions.delete(sessionId)) return;
    // Only report an unexpected close: after finish() the renderer is already
    // waiting for its final transcript.
    onEvent?.send(
      entry.stopping
        ? JSON.stringify({ finished: true })
        : realtimeError("Soniox connection closed"),
    );
  });

  socket.on("error", (error) => {
    if (!sessions.delete(sessionId)) return;
    onEvent?.send(realtimeError(error.message));
  });

  sessions.set(sessionId, entry);
  return sessionId;
}

export const sttCommands = {
  stt_realtime_start: (args: CommandArgs) => startRealtime(args),

  stt_realtime_send: (args: CommandArgs) => {
    const entry = session(String(args.sessionId ?? ""));
    const audio = Buffer.from(String(args.audioB64 ?? ""), "base64");
    if (audio.length > MAX_AUDIO_CHUNK_BYTES) {
      throw new Error("audio payload too large");
    }
    if (entry.stopping) return;
    if (entry.socket.readyState !== WebSocket.OPEN) {
      throw new Error("stt_realtime_session_closed");
    }
    entry.socket.send(audio);
  },

  /** Empty text frame is Soniox's end-of-audio marker; the final result follows. */
  stt_realtime_finish: (args: CommandArgs) => {
    const entry = session(String(args.sessionId ?? ""));
    entry.stopping = true;
    if (entry.socket.readyState === WebSocket.OPEN) entry.socket.send("");
  },

  stt_realtime_cancel: (args: CommandArgs) => {
    const sessionId = String(args.sessionId ?? "");
    const entry = sessions.get(sessionId);
    if (!entry) return;
    sessions.delete(sessionId);
    entry.socket.close();
  },

  /**
   * One multipart upload to /audio/transcriptions. Language is deliberately not
   * pinned: native and mixed-language input is core, so the endpoint detects it.
   */
  stt_transcribe: async (args: CommandArgs) => {
    const credentialAccount = String(args.credentialAccount ?? "");
    if (credentialAccount !== "stt_api_key") {
      throw new Error("credential_request_invalid");
    }
    const apiKey = await readSecret(credentialAccount);
    if (apiKey === null) throw new Error("secret_not_found");

    const audio = Buffer.from(String(args.audioB64 ?? ""), "base64");
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(audio)], { type: String(args.mime ?? "") }),
      String(args.fileName ?? "speech.wav"),
    );
    form.append("model", String(args.model ?? ""));
    form.append("response_format", "json");

    const baseUrl = String(args.baseUrl ?? "").replace(/\/+$/, "");
    const response = await net.fetch(`${baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
    const body = await response.text();
    if (!response.ok) {
      // Truncate error bodies so a whole HTML page cannot flood the error bar.
      throw new Error(`STT HTTP ${response.status}: ${body.slice(0, 300)}`);
    }
    try {
      return (JSON.parse(body) as { text: string }).text;
    } catch (error) {
      throw new Error(`unexpected response: ${String(error)}`);
    }
  },
};
