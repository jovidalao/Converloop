import { getProvider, loadConfig } from "../config";
import { getAppState, setAppState } from "../db/app-state";

// Native-language prompt for the by-meaning replay mode: the learner reads this and reproduces the
// original target sentence. Most cached lines have no stored translation, so we translate them on
// demand and cache the result — keyed by language pair + sentence — so a sentence always shows the
// same prompt and repeats are instant. The cache lives in SQLite app_state (not localStorage) so it
// travels with backups, matching where review progress is stored. Expression-gap lines never reach
// here: their native source is already on the ListeningItem (see tts/listening.ts).

// Thrown when no LLM provider is configured — the view maps this to a friendly, localized message.
export const NO_PROVIDER = "no-provider";

const memo = new Map<string, string>();
const APP_STATE_KEY = "dictation-review:translations:v1";

// Lazily mirror the persisted blob into memory; a missing DB (plain-browser dev) just means we
// re-translate this session.
let store: Record<string, string> | null = null;

async function ensureStore(): Promise<Record<string, string>> {
  if (store) return store;
  try {
    const raw = await getAppState(APP_STATE_KEY);
    store = raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    store = {};
  }
  return store;
}

async function persist(key: string, value: string): Promise<void> {
  const current = await ensureStore();
  current[key] = value;
  try {
    await setAppState(APP_STATE_KEY, JSON.stringify(current));
  } catch {
    // A missing/blocked DB just means we re-translate next session — not worth surfacing.
  }
}

export async function translateForPrompt(sentence: string): Promise<string> {
  const text = sentence.trim();
  if (!text) return "";
  const cfg = loadConfig();
  const key = `${cfg.targetLanguage}»${cfg.nativeLanguage}»${text}`;

  const cachedMemo = memo.get(key);
  if (cachedMemo) return cachedMemo;
  const persisted = (await ensureStore())[key];
  if (persisted) {
    memo.set(key, persisted);
    return persisted;
  }

  const provider = await getProvider();
  if (!provider) throw new Error(NO_PROVIDER);

  const raw = await provider.generate({
    messages: [
      {
        role: "system",
        content: `Translate the ${cfg.targetLanguage} sentence the user sends into ${cfg.nativeLanguage}. Output ONLY the ${cfg.nativeLanguage} translation as a single line — no quotes, no notes, no romanization, no original text.`,
      },
      { role: "user", content: text },
    ],
    temperature: 0.2,
    meta: { label: "dictation-translate" },
  });

  // Strip a wrapping pair of quotes the model sometimes adds around the lone sentence.
  const clean = raw
    .trim()
    .replace(/^["“”'']+|["“”'']+$/g, "")
    .trim();
  memo.set(key, clean);
  await persist(key, clean);
  return clean;
}
