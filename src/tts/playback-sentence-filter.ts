import { languageToBcp47 } from "../lib/language";

export type PlaybackSentencePurpose = "listening" | "dictation";

export interface PlaybackSentenceFilterOptions {
  targetLanguage: string;
  nativeLanguage?: string;
  purpose: PlaybackSentencePurpose;
  excludedKeys?: ReadonlySet<string>;
}

export interface PlaybackSentence {
  text: string;
  key: string;
  wordCount: number;
  /** Position before user exclusion, so queue ids do not shift when another sentence is removed. */
  sourceIndex: number;
  /** True when this sentence still represents the source line as a whole. */
  isWholeSource: boolean;
}

const MIN_PLAYBACK_WORDS = 3;
export const MAX_DICTATION_WORDS = 24;
const PREFERRED_DICTATION_WORDS = 12;

interface SegmenterPart {
  segment: string;
  index: number;
  isWordLike?: boolean;
}

interface SegmenterCtor {
  new (
    locales?: string,
    options?: { granularity?: "word" | "sentence" },
  ): { segment(input: string): Iterable<SegmenterPart> };
}

function segmenter(
  locale: string,
  granularity: "word" | "sentence",
): InstanceType<SegmenterCtor> | null {
  const Ctor = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  if (!Ctor) return null;
  try {
    return new Ctor(locale || "und", { granularity });
  } catch {
    return null;
  }
}

/** Markdown chat text → speech-oriented plain text. Link labels survive; destinations do not. */
export function toPlaybackPlainText(markdown: string): string {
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
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wordParts(text: string, language: string): SegmenterPart[] {
  const locale = languageToBcp47(language);
  const intl = segmenter(locale, "word");
  if (intl) {
    return [...intl.segment(text)].filter(
      (part) => part.isWordLike && part.segment.trim(),
    );
  }

  const parts: SegmenterPart[] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)) {
    parts.push({
      segment: match[0],
      index: match.index ?? 0,
      isWordLike: true,
    });
  }
  return parts;
}

export function playbackWordCount(text: string, language: string): number {
  return wordParts(text, language).length;
}

/** Stable, content-only key. The persisted exclusion store never needs the original sentence. */
export function playbackSentenceKey(text: string): string {
  const normalized = toPlaybackPlainText(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐‑‒–—―]/g, "—")
    .replace(/\s+/g, " ")
    // Whitespace around punctuation is presentation-only. Keep the punctuation
    // itself because it can change sentence meaning and TTS prosody.
    .replace(/\s*([,.;:!?，。；：！？、…—()[\]{}"'])\s*/gu, "$1")
    .trim();
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (const char of normalized) {
    hash ^= BigInt(char.codePointAt(0) ?? 0);
    hash = BigInt.asUintN(64, hash * prime);
  }
  return `playback:v1:${hash.toString(36)}`;
}

export function segmentPlaybackSentences(
  text: string,
  targetLanguage: string,
): string[] {
  const plain = toPlaybackPlainText(text);
  if (!plain) return [];
  const intl = segmenter(languageToBcp47(targetLanguage), "sentence");
  if (intl) {
    const parts = [...intl.segment(plain)]
      .map((part) => part.segment.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts;
  }
  return plain
    .split(/(?<=[.!?…。！？])\s*/u)
    .map((part) => part.trim())
    .filter(Boolean);
}

function mergeShortFragments(
  sentences: string[],
  targetLanguage: string,
): string[] {
  const merged: string[] = [];
  let pending = "";
  for (const sentence of sentences) {
    const piece = pending ? `${pending} ${sentence}` : sentence;
    pending = "";
    if (playbackWordCount(piece, targetLanguage) >= MIN_PLAYBACK_WORDS) {
      merged.push(piece);
    } else if (merged.length > 0) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${piece}`;
    } else {
      pending = piece;
    }
  }
  if (pending && merged.length > 0)
    merged[merged.length - 1] = `${merged[merged.length - 1]} ${pending}`;
  return merged;
}

function splitAtWordLimit(
  sentence: string,
  targetLanguage: string,
  maxWords: number,
): string[] {
  const words = wordParts(sentence, targetLanguage);
  if (words.length <= maxWords) return [sentence];
  const chunks: string[] = [];
  const chunkCount = Math.ceil(words.length / maxWords);
  for (let part = 0; part < chunkCount; part++) {
    const offset = Math.floor((part * words.length) / chunkCount);
    const nextOffset = Math.floor(((part + 1) * words.length) / chunkCount);
    const start = offset === 0 ? 0 : words[offset]?.index;
    const end = words[nextOffset]?.index ?? sentence.length;
    if (start === undefined) break;
    const chunk = sentence.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
  }
  return chunks;
}

function splitDictationSentence(
  sentence: string,
  targetLanguage: string,
): string[] {
  if (playbackWordCount(sentence, targetLanguage) <= PREFERRED_DICTATION_WORDS)
    return [sentence];

  const clauses = sentence
    .split(/(?<=[,;:，；：—–])\s*/u)
    .map((part) => part.trim())
    .filter(Boolean);
  if (clauses.length <= 1)
    return splitAtWordLimit(sentence, targetLanguage, MAX_DICTATION_WORDS);

  const chunks: string[] = [];
  for (const clause of clauses) {
    const previous = chunks[chunks.length - 1];
    if (
      previous &&
      playbackWordCount(`${previous} ${clause}`, targetLanguage) <=
        PREFERRED_DICTATION_WORDS
    ) {
      chunks[chunks.length - 1] = `${previous} ${clause}`;
    } else {
      chunks.push(clause);
    }
  }
  return mergeShortFragments(chunks, targetLanguage).flatMap((chunk) =>
    splitAtWordLimit(chunk, targetLanguage, MAX_DICTATION_WORDS),
  );
}

type ScriptGroup =
  | "latin"
  | "han"
  | "kana"
  | "hangul"
  | "cyrillic"
  | "arabic"
  | "devanagari"
  | "bengali"
  | "thai";

const SCRIPT_REGEX: Record<ScriptGroup, RegExp> = {
  latin: /\p{Script=Latin}/u,
  han: /\p{Script=Han}/u,
  kana: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  hangul: /\p{Script=Hangul}/u,
  cyrillic: /\p{Script=Cyrillic}/u,
  arabic: /\p{Script=Arabic}/u,
  devanagari: /\p{Script=Devanagari}/u,
  bengali: /\p{Script=Bengali}/u,
  thai: /\p{Script=Thai}/u,
};

const SAME_SCRIPT_LANGUAGE_MARKERS: Record<string, ReadonlySet<string>> = {
  en: new Set([
    "i",
    "we",
    "you",
    "he",
    "she",
    "they",
    "the",
    "a",
    "an",
    "and",
    "to",
    "of",
    "in",
    "is",
    "are",
    "was",
    "were",
    "this",
    "that",
    "your",
    "with",
    "can",
    "could",
    "would",
    "should",
    "have",
    "has",
    "from",
    "about",
    "what",
    "when",
    "how",
    "today",
    "tomorrow",
  ]),
  es: new Set([
    "yo",
    "nos",
    "tú",
    "usted",
    "él",
    "ella",
    "el",
    "la",
    "los",
    "las",
    "un",
    "una",
    "y",
    "de",
    "en",
    "es",
    "son",
    "que",
    "por",
    "para",
    "con",
    "puedo",
    "puede",
    "ir",
    "hoy",
    "mañana",
  ]),
  fr: new Set([
    "je",
    "nous",
    "vous",
    "il",
    "elle",
    "le",
    "la",
    "les",
    "un",
    "une",
    "et",
    "de",
    "des",
    "dans",
    "est",
    "sont",
    "que",
    "pour",
    "avec",
    "peux",
    "peut",
    "aujourd'hui",
    "demain",
  ]),
  de: new Set([
    "ich",
    "wir",
    "du",
    "sie",
    "der",
    "die",
    "das",
    "ein",
    "eine",
    "und",
    "zu",
    "von",
    "in",
    "ist",
    "sind",
    "mit",
    "für",
    "kann",
    "heute",
    "morgen",
  ]),
  pt: new Set([
    "eu",
    "nós",
    "você",
    "ele",
    "ela",
    "o",
    "a",
    "os",
    "as",
    "um",
    "uma",
    "e",
    "de",
    "em",
    "é",
    "são",
    "que",
    "por",
    "para",
    "com",
    "posso",
    "hoje",
    "amanhã",
  ]),
  it: new Set([
    "io",
    "noi",
    "tu",
    "lui",
    "lei",
    "il",
    "la",
    "i",
    "le",
    "un",
    "una",
    "e",
    "di",
    "in",
    "è",
    "sono",
    "che",
    "per",
    "con",
    "posso",
    "oggi",
    "domani",
  ]),
  tr: new Set([
    "ben",
    "biz",
    "sen",
    "siz",
    "o",
    "bir",
    "ve",
    "de",
    "da",
    "bu",
    "şu",
    "için",
    "ile",
    "mi",
    "mı",
    "bugün",
    "yarın",
  ]),
  vi: new Set([
    "tôi",
    "chúng",
    "bạn",
    "anh",
    "chị",
    "và",
    "của",
    "trong",
    "là",
    "được",
    "cho",
    "với",
    "không",
    "hôm",
    "ngày",
  ]),
  id: new Set([
    "saya",
    "kami",
    "kita",
    "anda",
    "dia",
    "dan",
    "dari",
    "di",
    "adalah",
    "untuk",
    "dengan",
    "bisa",
    "tidak",
    "hari",
    "besok",
  ]),
  pl: new Set([
    "ja",
    "my",
    "ty",
    "wy",
    "on",
    "ona",
    "i",
    "z",
    "w",
    "jest",
    "są",
    "to",
    "dla",
    "na",
    "nie",
    "mogę",
    "dzisiaj",
    "jutro",
  ]),
  ru: new Set([
    "я",
    "мы",
    "вы",
    "он",
    "она",
    "они",
    "это",
    "и",
    "что",
    "как",
    "есть",
    "могу",
    "сегодня",
    "очень",
    "сейчас",
    "потому",
    "нужно",
    "уже",
    "тоже",
  ]),
  uk: new Set([
    "я",
    "ми",
    "ви",
    "він",
    "вона",
    "вони",
    "це",
    "і",
    "й",
    "що",
    "як",
    "є",
    "можу",
    "сьогодні",
    "дуже",
    "зараз",
    "тому",
    "потрібно",
    "вже",
    "теж",
  ]),
};

function scriptsForLanguage(language: string): ScriptGroup[] | null {
  switch (languageToBcp47(language)) {
    case "zh":
      return ["han"];
    case "ja":
      return ["kana", "han"];
    case "ko":
      return ["hangul"];
    case "ru":
    case "uk":
      return ["cyrillic"];
    case "ar":
      return ["arabic"];
    case "hi":
      return ["devanagari"];
    case "bn":
      return ["bengali"];
    case "th":
      return ["thai"];
    case "en":
    case "es":
    case "fr":
    case "de":
    case "pt":
    case "it":
    case "tr":
    case "vi":
    case "id":
    case "pl":
      return ["latin"];
    default:
      return null;
  }
}

function languageMarkerScore(
  text: string,
  language: string,
  excluding: ReadonlySet<string>,
): number {
  const markers = SAME_SCRIPT_LANGUAGE_MARKERS[language];
  if (!markers) return 0;
  const tokens = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .match(/[\p{L}]+(?:'[\p{L}]+)?/gu);
  if (!tokens) return 0;
  return tokens.reduce(
    (score, token) =>
      score + (markers.has(token) && !excluding.has(token) ? 1 : 0),
    0,
  );
}

function primarilyTargetLanguage(
  text: string,
  targetLanguage: string,
  nativeLanguage = "",
): boolean {
  const targetScripts = scriptsForLanguage(targetLanguage);
  if (!targetScripts) return true;
  const targetTag = languageToBcp47(targetLanguage);
  const nativeTag = languageToBcp47(nativeLanguage);
  const letters = [...text].filter((char) => /\p{L}/u.test(char));
  if (letters.length === 0) return false;
  const targetLetters = letters.filter((char) =>
    targetScripts.some((script) => SCRIPT_REGEX[script].test(char)),
  ).length;

  // Same-script languages cannot be distinguished reliably without a model or a
  // dictionary. Accept them here and let the structural/meta filters fail closed
  // only on obvious teaching narration. Different-script mixtures are measurable.
  const nativeScripts = scriptsForLanguage(nativeLanguage);
  const scriptsOverlap = nativeScripts?.some((script) =>
    targetScripts.includes(script),
  );
  if (scriptsOverlap) {
    // Modern Japanese needs kana to distinguish it from a Chinese sentence;
    // modern Korean needs Hangul (handled by its target script above).
    if (targetTag === "ja" && nativeTag === "zh")
      return SCRIPT_REGEX.kana.test(text);
    if (
      targetTag === "zh" &&
      nativeTag === "ja" &&
      SCRIPT_REGEX.kana.test(text)
    )
      return false;

    // For same-script pairs, reject only strong native-language evidence.
    // This intentionally avoids guessing on short/ambiguous beginner phrases.
    const targetMarkers =
      SAME_SCRIPT_LANGUAGE_MARKERS[targetTag] ?? new Set<string>();
    const nativeMarkers =
      SAME_SCRIPT_LANGUAGE_MARKERS[nativeTag] ?? new Set<string>();
    const targetScore = languageMarkerScore(text, targetTag, nativeMarkers);
    const nativeScore = languageMarkerScore(text, nativeTag, targetMarkers);
    if (nativeScore >= 2 && nativeScore > targetScore) return false;
    return targetLetters > 0;
  }
  return targetLetters / letters.length >= 0.65;
}

function hasUrl(text: string): boolean {
  return /(?:https?:\/\/|www\.|mailto:|\b[a-z0-9.-]+\.(?:com|org|net|io|co|edu|gov)(?:\/|\b))/iu.test(
    text,
  );
}

function hasArrowOrSymbolPile(text: string): boolean {
  if (/(?:->|<-|=>|<=|→|←|↔|⇒|⇐|⇔|➜|➡)/u.test(text)) return true;
  if (/(?:[-=*_#~]{3,}|[{}[\]<>|]{2,})/u.test(text)) return true;
  const lettersAndNumbers = [...text].filter((char) =>
    /[\p{L}\p{N}]/u.test(char),
  ).length;
  const noisySymbols = [...text].filter(
    (char) => !/[\p{L}\p{N}\s.,!?…。！？,;:'"“”‘’()（）—–-]/u.test(char),
  ).length;
  return noisySymbols >= 4 && noisySymbols * 4 > lettersAndNumbers;
}

const TEACHING_LABELS = new Set([
  "correction",
  "corrected",
  "natural",
  "natural version",
  "more natural",
  "explanation",
  "grammar",
  "translation",
  "meaning",
  "tip",
  "hint",
  "note",
  "your sentence",
  "your answer",
  "better",
  "pronunciation",
  "correccion",
  "explicacion",
  "gramatica",
  "traduccion",
  "significado",
  "consejo",
  "pista",
  "pronunciacion",
  "corrige",
  "explication",
  "grammaire",
  "traduction",
  "signification",
  "conseil",
  "indice",
  "remarque",
  "prononciation",
  "korrektur",
  "erklarung",
  "grammatik",
  "ubersetzung",
  "bedeutung",
  "hinweis",
  "aussprache",
  "correcao",
  "explicacao",
  "traducao",
  "dica",
  "observacao",
  "pronuncia",
  "correzione",
  "spiegazione",
  "traduzione",
  "suggerimento",
  "исправление",
  "объяснение",
  "грамматика",
  "перевод",
  "значение",
  "совет",
  "подсказка",
  "примечание",
  "произношение",
  "виправлення",
  "пояснення",
  "граматика",
  "переклад",
  "значення",
  "порада",
  "підказка",
  "примітка",
  "вимова",
  "纠正",
  "改为",
  "正确说法",
  "自然说法",
  "更自然的说法",
  "解释",
  "语法",
  "语法点",
  "翻译",
  "译文",
  "意思",
  "提示",
  "注意",
  "你的句子",
  "你的回答",
  "发音",
]);

function normalizeTeachingLabel(text: string): string {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}+/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isTeachingNarration(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  const standalone = normalizeTeachingLabel(
    normalized.replace(/[.!?。！？]+$/u, ""),
  );
  if (TEACHING_LABELS.has(standalone)) return true;

  const labelled = normalized.match(/^(.{1,48}?)\s*[:：—–-]\s*/u);
  if (labelled?.[1] && TEACHING_LABELS.has(normalizeTeachingLabel(labelled[1])))
    return true;

  return /^(?:(?:here(?:'s| is)|in [\p{L} -]+),?\s+)?(?:try saying|repeat after me|a more natural way (?:is|would be)|you (?:can|could) say)\b.*[:“"']|^(?:在?[^，,:：]{0,12}(?:里|中)，?\s*)?(?:可以说|试着说|跟我读|请重复|更自然的说法是).*[：:“"「]/iu.test(
    normalized,
  );
}

export function isPlayableSentence(
  text: string,
  options: Pick<
    PlaybackSentenceFilterOptions,
    "targetLanguage" | "nativeLanguage"
  >,
): boolean {
  const sentence = text.trim();
  if (!sentence || hasUrl(sentence) || hasArrowOrSymbolPile(sentence))
    return false;
  if (isTeachingNarration(sentence)) return false;
  if (
    !primarilyTargetLanguage(
      sentence,
      options.targetLanguage,
      options.nativeLanguage,
    )
  )
    return false;
  return (
    playbackWordCount(sentence, options.targetLanguage) >= MIN_PLAYBACK_WORDS
  );
}

function isStructurallyPlayableSegment(
  text: string,
  options: Pick<
    PlaybackSentenceFilterOptions,
    "targetLanguage" | "nativeLanguage"
  >,
): boolean {
  const sentence = text.trim();
  return (
    !!sentence &&
    !hasUrl(sentence) &&
    !hasArrowOrSymbolPile(sentence) &&
    !isTeachingNarration(sentence) &&
    primarilyTargetLanguage(
      sentence,
      options.targetLanguage,
      options.nativeLanguage,
    )
  );
}

/** Shared pure queue gate for both Listening and Dictation. */
export function filterPlaybackSentences(
  text: string,
  options: PlaybackSentenceFilterOptions,
): PlaybackSentence[] {
  const sourceSentences = segmentPlaybackSentences(
    text,
    options.targetLanguage,
  );
  const admittedSourceSentences = sourceSentences.filter((sentence) =>
    isStructurallyPlayableSegment(sentence, options),
  );
  const sentences = mergeShortFragments(
    admittedSourceSentences,
    options.targetLanguage,
  );
  const bounded = sentences.flatMap((sentence) =>
    options.purpose === "dictation"
      ? splitDictationSentence(sentence, options.targetLanguage)
      : [sentence],
  );
  const isWholeSource =
    sourceSentences.length === 1 &&
    admittedSourceSentences.length === 1 &&
    bounded.length === 1;
  return bounded.flatMap((sentence, sourceIndex): PlaybackSentence[] => {
    const wordCount = playbackWordCount(sentence, options.targetLanguage);
    const key = playbackSentenceKey(sentence);
    if (
      !isPlayableSentence(sentence, options) ||
      options.excludedKeys?.has(key)
    )
      return [];
    return [
      {
        text: sentence,
        key,
        wordCount,
        sourceIndex,
        isWholeSource,
      },
    ];
  });
}
