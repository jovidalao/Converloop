import { afterEach, expect, it, vi } from "vitest";
import { startRecording } from "./record";

afterEach(() => {
  vi.unstubAllGlobals();
});
function capture(failure?: "start" | "stop") {
  const stopTrack = vi.fn();
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }),
    },
  });
  class Recorder {
    static isTypeSupported = (type: string) => type === "audio/mp4";
    ondataavailable?: (e: { data: Blob }) => void;
    onstop?: () => void;
    start() {
      if (failure === "start") throw Error("start failed");
    }
    stop() {
      if (failure === "stop") throw Error("stop failed");
      this.ondataavailable?.({ data: new Blob(["take"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  return stopTrack;
}
it("releases the microphone and returns the captured take for local playback", async () => {
  const stop = capture();
  const result = await (await startRecording()).stop();
  expect(stop).toHaveBeenCalledOnce();
  expect(result.mime).toBe("audio/mp4");
  expect(await result.blob.text()).toBe("take");
});
it("releases the track when a take is discarded", async () => {
  const stop = capture();
  (await startRecording()).cancel();
  expect(stop).toHaveBeenCalledOnce();
});
it.each([
  "start",
  "stop",
] as const)("releases the track on %s failure", async (phase) => {
  const stop = capture(phase);
  await expect(startRecording().then((r) => r.stop())).rejects.toThrow(phase);
  expect(stop).toHaveBeenCalledOnce();
});
