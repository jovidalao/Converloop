import { createHash, randomBytes } from "node:crypto";
import WebSocket from "ws";
import type { CommandArgs } from "../ipc";

// Free Microsoft Edge "Read Aloud" TTS. Edge read-aloud is a WebSocket service
// reverse-engineered by edge-tts, not HTTP, so it gets its own command.
//
// This must connect from the main process: the service validates the Origin
// header against a fixed chrome-extension origin, and browsers forbid JavaScript
// from setting a WebSocket Origin. Node's ws can.
//
// No API key. Output is MP3 (`audio-24khz-48kbitrate-mono-mp3`), the format
// edge-tts uses; the readaloud endpoint rejects RIFF/WAV and returns empty audio.

const WSS_URL =
  "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const SEC_MS_GEC_VERSION = "1-143.0.3650.75";
const ORIGIN = "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";
const OUTPUT_FORMAT = "audio-24khz-48kbitrate-mono-mp3";
const SYNTHESIS_TIMEOUT_MS = 30_000;

/**
 * Sec-MS-GEC: Edge's DRM token; without it the service answers 403. Mirrors
 * edge-tts exactly, including the float maths: ticks = Unix seconds plus the
 * 1601-to-1970 offset, floored to five minutes, in 100ns units, then
 * SHA-256(ticks + trusted token) as uppercase hex.
 */
function secMsGec(): string {
  let ticks = Math.floor(Date.now() / 1000) + 11_644_473_600;
  ticks -= ticks % 300;
  ticks *= 1e7;
  return createHash("sha256")
    .update(`${ticks.toFixed(0)}${TRUSTED_CLIENT_TOKEN}`, "utf8")
    .digest("hex")
    .toUpperCase();
}

/** 32 hex chars, equivalent to uuid4().hex, for ConnectionId / X-RequestId. */
function randomHex(): string {
  return randomBytes(16).toString("hex");
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * A JS `Date().toString()`-style stamp; edge-tts sends it in the speech.config
 * and SSML headers. The server does not validate the value, but it must exist.
 */
function dateToString(): string {
  return new Date()
    .toUTCString()
    .replace(
      /^(\w{3}), (\d{2}) (\w{3}) (\d{4}) ([\d:]{8}) GMT$/,
      "$1 $3 $2 $4 $5 GMT+0000 (Coordinated Universal Time)",
    );
}

function speechConfigMessage(timestamp: string): string {
  return (
    `X-Timestamp:${timestamp}\r\n` +
    "Content-Type:application/json; charset=utf-8\r\n" +
    "Path:speech.config\r\n\r\n" +
    '{"context":{"synthesis":{"audio":{"metadataoptions":{' +
    '"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},' +
    `"outputFormat":"${OUTPUT_FORMAT}"}}}}`
  );
}

/**
 * xml:lang is the first two segments of the voice name
 * ("es-ES-ElviraNeural" -> "es-ES"). Edge keys synthesis off the voice name, but
 * a matching locale removes any ambiguity for non-English voices.
 */
function voiceLocale(voice: string): string {
  const parts = voice.split("-");
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : "en-US";
}

function ssml(
  text: string,
  voice: string,
  rate: string,
  pitch: string,
): string {
  return (
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${voiceLocale(voice)}'>` +
    `<voice name='${voice}'><prosody pitch='${pitch}' rate='${rate}' volume='+0%'>${xmlEscape(text)}</prosody></voice></speak>`
  );
}

function ssmlMessage(
  requestId: string,
  timestamp: string,
  document: string,
): string {
  return (
    `X-RequestId:${requestId}\r\n` +
    "Content-Type:application/ssml+xml\r\n" +
    `X-Timestamp:${timestamp}Z\r\n` +
    "Path:ssml\r\n\r\n" +
    document
  );
}

/**
 * Pull audio out of a binary frame: the first two bytes are a big-endian header
 * length, and frames whose header contains `Path:audio` carry audio after it.
 */
function extractAudio(data: Buffer): Buffer | null {
  if (data.length < 2) return null;
  const headerLength = data.readUInt16BE(0);
  const start = 2 + headerLength;
  if (start > data.length) return null;
  const header = data.subarray(2, start).toString("binary");
  return header.includes("Path:audio") ? data.subarray(start) : null;
}

function synthesize(
  text: string,
  voice: string,
  rate: string,
  pitch: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = `${WSS_URL}&Sec-MS-GEC=${secMsGec()}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${randomHex()}`;
    const socket = new WebSocket(url, {
      headers: {
        Origin: ORIGIN,
        "User-Agent": USER_AGENT,
        Pragma: "no-cache",
        "Cache-Control": "no-cache",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    const audio: Buffer[] = [];
    // Server text/close frames are collected so empty audio can report the real cause.
    const diagnostics: string[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      finish(() => reject(new Error("Edge TTS 连接超时")));
    }, SYNTHESIS_TIMEOUT_MS);

    function finish(settle: () => void) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      settle();
    }

    function complete() {
      const total = Buffer.concat(audio);
      if (total.length === 0) {
        const hint = diagnostics.join(" | ").slice(0, 400) || "服务端无说明";
        finish(() => reject(new Error(`Edge TTS 未返回音频。${hint}`)));
        return;
      }
      finish(() => resolve(total.toString("base64")));
    }

    socket.on("open", () => {
      const timestamp = dateToString();
      socket.send(speechConfigMessage(timestamp));
      socket.send(
        ssmlMessage(randomHex(), timestamp, ssml(text, voice, rate, pitch)),
      );
    });

    socket.on("message", (data: Buffer, isBinary: boolean) => {
      if (settled) return;
      if (isBinary) {
        const chunk = extractAudio(data);
        if (chunk) audio.push(chunk);
        return;
      }
      // Ignore turn.start / response / audio.metadata; turn.end ends synthesis.
      const message = data.toString("utf8");
      if (message.includes("Path:turn.end")) {
        complete();
        return;
      }
      diagnostics.push(message);
    });

    socket.on("close", (code, reason) => {
      if (settled) return;
      if (code !== 1000) {
        diagnostics.push(`服务端关闭 code=${code} reason=${reason.toString()}`);
      }
      complete();
    });

    socket.on("error", (error) => {
      finish(() => reject(new Error(`连接 Edge TTS 失败:${error.message}`)));
    });
  });
}

export const edgeTtsCommands = {
  /** Synthesize the whole utterance and return base64 audio, like the MiMo path. */
  edge_tts_synthesize: (args: CommandArgs) => {
    const text = String(args.text ?? "").trim();
    if (!text) throw new Error("没有可朗读的文本");
    return synthesize(
      text,
      String(args.voice ?? ""),
      String(args.rate ?? "+0%"),
      String(args.pitch ?? "+0Hz"),
    );
  },
};
