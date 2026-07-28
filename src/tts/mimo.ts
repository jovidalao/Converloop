import { invoke } from "@tauri-apps/api/core";
import { staticT } from "../i18n";
import { recordAiServiceFailure } from "../lib/ai-service-log";
import { base64ToArrayBuffer } from "./audio";
import { MIMO_TTS_KEY_ACCOUNT } from "./config";

export function buildMimoChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) throw new Error(staticT("errors.ttsNoBaseUrl"));

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(staticT("errors.ttsBadBaseUrl"));
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(staticT("errors.ttsBadBaseUrl"));
  }

  return `${trimmed.replace(/\/+$/, "")}/chat/completions`;
}

export async function synthesizeMimo(opts: {
  baseUrl: string;
  model: string;
  voice: string;
  stylePrompt: string;
  text: string;
}): Promise<ArrayBuffer> {
  const startedAt = Date.now();
  try {
    const url = buildMimoChatCompletionsUrl(opts.baseUrl);
    const body = {
      model: opts.model,
      messages: [
        { role: "user", content: opts.stylePrompt },
        { role: "assistant", content: opts.text },
      ],
      audio: {
        format: "wav",
        voice: opts.voice,
      },
    };

    const respText = await invoke<string>("llm_request", {
      url,
      headers: {
        "Content-Type": "application/json",
      },
      body,
      credential: {
        account: MIMO_TTS_KEY_ACCOUNT,
        scheme: "mimo_api_key",
      },
    });

    const json = JSON.parse(respText) as {
      choices?: { message?: { audio?: { data?: string } } }[];
    };
    const b64 = json.choices?.[0]?.message?.audio?.data;
    if (!b64) throw new Error("No audio data in MiMo TTS response");
    return base64ToArrayBuffer(b64);
  } catch (error) {
    recordAiServiceFailure({ kind: "tts.mimo", error, startedAt });
    throw error;
  }
}
