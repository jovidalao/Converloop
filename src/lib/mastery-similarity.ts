export interface SimilarMasteryItem {
  key: string;
  label: string;
  type: string;
  seenCount: number;
}

export interface MasterySimilarityPair<T extends SimilarMasteryItem> {
  source: T;
  target: T;
  score: number;
}

function normalizedText(item: SimilarMasteryItem): string {
  const suffix = item.key.includes(":")
    ? item.key.slice(item.key.indexOf(":") + 1)
    : item.key;
  return `${suffix} ${item.label}`
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[_/:-]+/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .split(" ")
      .filter(Boolean)
      .map((token) =>
        token.length > 4 && token.endsWith("s") ? token.slice(0, -1) : token,
      ),
  );
}

function ngrams(text: string, size = 3): Set<string> {
  const compact = text.replace(/\s+/g, "");
  if (compact.length <= size) return new Set([compact]);
  const out = new Set<string>();
  for (let i = 0; i <= compact.length - size; i++)
    out.add(compact.slice(i, i + size));
  return out;
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const value of a) if (b.has(value)) shared++;
  return (2 * shared) / (a.size + b.size);
}

export function masterySimilarity(
  a: SimilarMasteryItem,
  b: SimilarMasteryItem,
): number {
  if (a.type !== b.type) return 0;
  const aText = normalizedText(a);
  const bText = normalizedText(b);
  if (aText === bText) return 1;
  return Math.max(
    overlap(tokens(aText), tokens(bText)),
    overlap(ngrams(aText), ngrams(bText)),
  );
}

export function findSimilarMasteryItems<T extends SimilarMasteryItem>(
  items: T[],
  threshold = 0.72,
  limit = 12,
): MasterySimilarityPair<T>[] {
  const pairs: MasterySimilarityPair<T>[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const score = masterySimilarity(items[i], items[j]);
      if (score < threshold) continue;
      const [target, source] =
        items[i].seenCount >= items[j].seenCount
          ? [items[i], items[j]]
          : [items[j], items[i]];
      pairs.push({ source, target, score });
    }
  }
  return pairs
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.target.seenCount - a.target.seenCount ||
        a.source.key.localeCompare(b.source.key),
    )
    .slice(0, limit);
}
