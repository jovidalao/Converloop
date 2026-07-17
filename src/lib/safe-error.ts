const MAX_ERROR_CHARS = 4_000;

// Provider errors can contain response bodies, URLs, or (for poorly behaved
// compatible endpoints) echoed credentials. Keep diagnostics useful without
// allowing secrets or an unbounded response to enter the local run log/UI.
export function safeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const redacted = raw
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
    .replace(/\b(sk-[A-Za-z0-9_-]{8,})\b/g, "[redacted]")
    .replace(
      /((?:api[-_ ]?key|authorization|access[-_ ]?token)["']?\s*[:=]\s*["']?)(?!Bearer\b|\[redacted\])[^\s,"'}]+/gi,
      "$1[redacted]",
    );
  if (redacted.length <= MAX_ERROR_CHARS) return redacted;
  return `${redacted.slice(0, MAX_ERROR_CHARS)}…`;
}
