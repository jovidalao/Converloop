import type { TtsProvider } from "./config";
import { loadTtsConfig } from "./config";
import { playSpeech } from "./playback";
import { MissingTtsApiKeyError, speakText } from "./speak";

export interface PersonaSpeechProfile {
  edgeVoice: string | null;
  mimoVoice: string | null;
  speechRate: number;
}

export interface PersonaSpeechOptions {
  voice?: string;
  playbackRate: number;
}

export function resolvePersonaSpeechOptions(
  profile: PersonaSpeechProfile,
  provider: TtsProvider,
): PersonaSpeechOptions {
  const selected = provider === "edge" ? profile.edgeVoice : profile.mimoVoice;
  const rawRate = 1 + profile.speechRate / 100;
  return {
    ...(selected?.trim() ? { voice: selected.trim() } : {}),
    playbackRate: Math.min(2, Math.max(0.5, rawRate)),
  };
}

async function synthesizeAndPlay(
  profile: PersonaSpeechProfile,
  text: string,
): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  const config = loadTtsConfig();
  const speech = resolvePersonaSpeechOptions(profile, config.ttsProvider);
  const audio = await speakText(clean, { voice: speech.voice });
  await playSpeech(audio, clean, { rate: speech.playbackRate });
}

export async function speakPersonaText(
  profile: PersonaSpeechProfile,
  text: string,
): Promise<void> {
  try {
    await synthesizeAndPlay(profile, text);
  } catch (error) {
    if (error instanceof MissingTtsApiKeyError) return;
    throw error;
  }
}

export interface PersonaReplySpeaker {
  finish(profile: PersonaSpeechProfile, text: string): Promise<void>;
  abort(): void;
}

export function createPersonaReplySpeaker(): PersonaReplySpeaker {
  let aborted = false;
  let playbackTail = Promise.resolve();
  return {
    finish(profile, text) {
      if (aborted || !text.trim()) return Promise.resolve();
      const config = loadTtsConfig();
      const speech = resolvePersonaSpeechOptions(profile, config.ttsProvider);
      // Start synthesis immediately so a secondary reply can buffer while the
      // primary is playing; only playback itself is serialized.
      const audio = speakText(text.trim(), { voice: speech.voice });
      playbackTail = playbackTail.then(async () => {
        if (aborted) return;
        try {
          const bytes = await audio;
          if (!aborted) {
            await playSpeech(bytes, text.trim(), { rate: speech.playbackRate });
          }
        } catch (error) {
          if (!(error instanceof MissingTtsApiKeyError)) {
            console.warn("Persona TTS failed:", error);
          }
        }
      });
      return playbackTail;
    },
    abort() {
      aborted = true;
    },
  };
}
