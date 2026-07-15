import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadTtsConfig: vi.fn(),
  speakText: vi.fn(async (_text: string, _opts?: { voice?: string }) =>
    Promise.resolve(new ArrayBuffer(1)),
  ),
  playSpeech: vi.fn(
    async (_audio: ArrayBuffer, _key?: string, _opts?: { rate?: number }) => {},
  ),
}));

vi.mock("./config", () => ({
  loadTtsConfig: mocks.loadTtsConfig,
}));

vi.mock("./speak", () => ({
  speakText: mocks.speakText,
  MissingTtsApiKeyError: class MissingTtsApiKeyError extends Error {},
}));

vi.mock("./playback", () => ({ playSpeech: mocks.playSpeech }));

import {
  createPersonaReplySpeaker,
  resolvePersonaSpeechOptions,
} from "./persona";

const profile = {
  edgeVoice: "en-GB-RyanNeural",
  mimoVoice: "Milo",
  speechRate: 8,
};

describe("persona speech", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadTtsConfig.mockReturnValue({ ttsProvider: "edge" });
  });

  it("selects the active provider's persona voice and clamps playback rate", () => {
    expect(resolvePersonaSpeechOptions(profile, "edge")).toEqual({
      voice: "en-GB-RyanNeural",
      playbackRate: 1.08,
    });
    expect(
      resolvePersonaSpeechOptions({ ...profile, speechRate: -80 }, "mimo"),
    ).toEqual({ voice: "Milo", playbackRate: 0.5 });
  });

  it("synthesizes group replies eagerly but plays them in message order", async () => {
    const speaker = createPersonaReplySpeaker();
    const first = speaker.finish(profile, "First reply");
    const second = speaker.finish(
      { ...profile, edgeVoice: "en-US-EmmaMultilingualNeural" },
      "Second reply",
    );

    expect(mocks.speakText).toHaveBeenNthCalledWith(1, "First reply", {
      voice: "en-GB-RyanNeural",
    });
    expect(mocks.speakText).toHaveBeenNthCalledWith(2, "Second reply", {
      voice: "en-US-EmmaMultilingualNeural",
    });
    await Promise.all([first, second]);
    expect(mocks.playSpeech.mock.calls.map((call) => call[1])).toEqual([
      "First reply",
      "Second reply",
    ]);
    expect(mocks.playSpeech).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      "First reply",
      { rate: 1.08 },
    );
  });

  it("does not start queued playback after abort", async () => {
    const speaker = createPersonaReplySpeaker();
    speaker.abort();
    await speaker.finish(profile, "Skipped");
    expect(mocks.playSpeech).not.toHaveBeenCalled();
  });
});
