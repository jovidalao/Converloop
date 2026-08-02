import { afterEach, describe, expect, it, vi } from "vitest";
import { Channel, invoke } from "./index";

function installBridge() {
  let deliver: ((payload: unknown) => void) | null = null;
  const unsubscribe = vi.fn();
  const bridge = {
    invoke: vi.fn(async () => "session-id"),
    subscribeChannel: vi.fn(
      (_id: string, onMessage: (payload: unknown) => void) => {
        deliver = onMessage;
        return unsubscribe;
      },
    ),
    onWindowResized: vi.fn(() => () => {}),
    platform: "darwin",
  };
  vi.stubGlobal("window", { converloop: bridge });
  return {
    bridge,
    unsubscribe,
    deliver(payload: unknown) {
      if (!deliver) throw new Error("channel was not subscribed");
      deliver(payload);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Electron renderer channels", () => {
  it("releases a command-scoped channel when invoke settles", async () => {
    const native = installBridge();
    const channel = new Channel<string>();

    await invoke("llm_stream", { onChunk: channel });

    expect(native.bridge.subscribeChannel).toHaveBeenCalledWith(
      channel.id,
      expect.any(Function),
    );
    expect(native.unsubscribe).toHaveBeenCalledOnce();
  });

  it("keeps a session channel alive until its owner closes it", async () => {
    const native = installBridge();
    const received: string[] = [];
    const channel = new Channel<string>().keepAlive();
    channel.onmessage = (message) => received.push(message);

    await invoke("stt_realtime_start", { onEvent: channel });
    expect(native.unsubscribe).not.toHaveBeenCalled();

    native.deliver("partial transcript");
    expect(received).toEqual(["partial transcript"]);

    channel.close();
    expect(native.unsubscribe).toHaveBeenCalledOnce();
  });
});
