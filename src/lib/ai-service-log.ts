import { recordAgentRun } from "../db/agent-jobs";
import { logError } from "./log";
import { safeErrorMessage } from "./safe-error";

export function recordAiServiceFailure(input: {
  kind: string;
  error: unknown;
  startedAt?: number;
  turnId?: string;
}): void {
  const finishedAt = Date.now();
  void recordAgentRun({
    kind: input.kind,
    source: "ai_service",
    status: "failed",
    error: safeErrorMessage(input.error),
    startedAt: input.startedAt ?? finishedAt,
    finishedAt,
    turnId: input.turnId,
  }).catch((error) =>
    logError("ai-service", "Failed to write AI service failure log", error),
  );
}
