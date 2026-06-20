// Sentence dictation is a plain-text exercise. Conversation replies are stored as Markdown for chat
// rendering, so remove presentation syntax before the text reaches TTS, word slots, grading, or
// translation. Keep the readable content (link labels, code text, fenced-block contents).
// A fragment shorter than this isn't worth dictating on its own ("Sure!"). Such fragments are folded
// into a neighbouring sentence, or dropped only when there is no neighbour at all.
const MIN_DICTATION_WORDS = 2;

// Split a (plain-text) line into individual sentences for dictation. A long, multi-sentence AI reply is
// brutal to transcribe as one blob — and not representative listening practice — so each sentence
// becomes its own item. A too-short fragment is attached to whichever neighbour exists (forward to the
// next sentence, else back into the previous), so neither a leading honorific ("Mr. Smith left.") nor a
// real sentence is ever lost; a fragment that is alone is dropped. Lines with no sentence punctuation
// come back as a single item.
export function segmentDictationSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

  const parts = trimmed
    .split(/(?<=[.!?…。！？])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const merged: string[] = [];
  let pending = ""; // a too-short fragment waiting to attach to the next sentence
  for (const part of parts) {
    const piece = pending ? `${pending} ${part}` : part;
    pending = "";
    if (wordCount(piece) >= MIN_DICTATION_WORDS) {
      merged.push(piece);
    } else if (merged.length > 0) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${piece}`;
    } else {
      pending = piece;
    }
  }
  if (pending && merged.length > 0) {
    merged[merged.length - 1] = `${merged[merged.length - 1]} ${pending}`;
  }
  return merged;
}

export function toDictationPlainText(markdown: string): string {
  return markdown
    .replace(/^\s*(?:```|~~~).*$/gm, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/<((?:https?:\/\/|mailto:)[^>]+)>/gi, "$1")
    .replace(/`+([^`\n]+?)`+/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s{0,3}(?:[-+*]|\d+[.)])\s+/gm, "")
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")
    .replace(/\*\*\*([\s\S]*?)\*\*\*/g, "$1")
    .replace(/___([\s\S]*?)___/g, "$1")
    .replace(/\*\*([\s\S]*?)\*\*/g, "$1")
    .replace(/__([\s\S]*?)__/g, "$1")
    .replace(/~~([\s\S]*?)~~/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/_([^_\n]+)_/g, "$1")
    .replace(/\\([\\`*_[\]{}()#+.!>-])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}
