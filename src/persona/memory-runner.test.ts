import { describe, expect, it, vi } from "vitest";
import type { ConversationParticipantMeta } from "../db/persona-chat";
import { defaultPersonaMemory } from "./memory";
import {
  applyPersonaMemoryBatch,
  personaIdsForMemoryBatch,
} from "./memory-runner";

function participant(
  id: string,
  patch: Partial<ConversationParticipantMeta> = {},
): ConversationParticipantMeta {
  return {
    conversationId: "c",
    personaAgentId: id,
    position: 0,
    muted: 0,
    leftAt: null,
    snapshotJson: "{}",
    memoryThroughMessageId: null,
    joinedAt: 1,
    ...patch,
  };
}

describe("persona memory runner", () => {
  it("includes muted members and excludes left members", () => {
    expect(
      personaIdsForMemoryBatch([
        participant("maya", { muted: 1 }),
        participant("alex", { leftAt: 2 }),
      ]),
    ).toEqual(["maya"]);
  });

  it("advances a watermark only after the memory file is written", async () => {
    const calls: string[] = [];
    await applyPersonaMemoryBatch(
      [
        {
          personaId: "maya",
          currentMd: defaultPersonaMemory(),
          proposedMd: defaultPersonaMemory(),
          throughMessageId: "m1",
        },
      ],
      {
        write: async () => {
          calls.push("write");
        },
        updateWatermark: async () => {
          calls.push("watermark");
        },
      },
    );
    expect(calls).toEqual(["write", "watermark"]);
  });

  it("does not advance the watermark after a failed write", async () => {
    const updateWatermark = vi.fn();
    await expect(
      applyPersonaMemoryBatch(
        [
          {
            personaId: "maya",
            currentMd: defaultPersonaMemory(),
            proposedMd: defaultPersonaMemory(),
            throughMessageId: "m1",
          },
        ],
        {
          write: async () => {
            throw new Error("disk");
          },
          updateWatermark,
        },
      ),
    ).rejects.toThrow("disk");
    expect(updateWatermark).not.toHaveBeenCalled();
  });
});
