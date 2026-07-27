import { buildListeningQueueItems, type ListeningItem } from "../tts/listening";
import {
  filterPlaybackSentences,
  type PlaybackSentenceFilterOptions,
  toPlaybackPlainText,
} from "../tts/playback-sentence-filter";
import { dictationMasteryKey } from "./dictation-progress";

export const toDictationPlainText = toPlaybackPlainText;

/** Backward-compatible pure entry used by focused text tests and utilities. */
export function segmentDictationSentences(
  text: string,
  targetLanguage = "English",
  nativeLanguage = "",
): string[] {
  return filterPlaybackSentences(text, {
    targetLanguage,
    nativeLanguage,
    purpose: "dictation",
  }).map((sentence) => sentence.text);
}

export interface DictationQueueItem extends ListeningItem {
  masteryKey: string;
}

/** UI-independent queue builder shared by initial preview and active practice. */
export function buildDictationQueueItems(
  sourceItems: readonly ListeningItem[],
  options: Omit<PlaybackSentenceFilterOptions, "purpose">,
): DictationQueueItem[] {
  return buildListeningQueueItems(sourceItems, {
    ...options,
    purpose: "dictation",
  })
    .map((item) => ({
      ...item,
      masteryKey: dictationMasteryKey(item.text),
    }))
    .filter((item) => item.masteryKey.length > 0);
}
