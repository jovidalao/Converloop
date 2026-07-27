import { describe, expect, it } from "vitest";
import {
  isLegacyRestoreKey,
  isNativeDesktopBackupKey,
  LEGACY_RESTORE_KEYS,
  LOCAL_DATA_CATEGORIES,
  LOCAL_DATA_REGISTRY,
  NATIVE_DESKTOP_BACKUP_KEYS,
  SETTINGS_MIRROR_KEYS,
} from "./data-registry";

describe("local data registry", () => {
  it("classifies every durability-relevant localStorage key exactly once", () => {
    expect(LOCAL_DATA_CATEGORIES).toEqual([
      "learning_identity_projection",
      "desktop_user_asset",
      "device_preference",
      "ephemeral_device_state",
    ]);
    expect(LOCAL_DATA_REGISTRY.map((entry) => entry.key)).toEqual([
      "lang-agent.config",
      "lang-agent.tts",
      "lang-agent.stt",
      "lang-agent.keybindings",
      "lang-agent-locale",
      "lang-agent-theme",
      "lang-agent-accent",
      "lang-agent-glass",
      "promptMacroOverrides",
      "customPromptMacros",
      "disabledAgents",
      "hiddenAgents",
      "builtinAgentOverrides",
      "lang-agent.listening",
      "lang-agent.dictation-review",
      "lang-agent.playback-sentence-exclusions:v1",
      "lang-agent.activeConversation",
    ]);
    expect(new Set(LOCAL_DATA_REGISTRY.map((entry) => entry.key)).size).toBe(
      LOCAL_DATA_REGISTRY.length,
    );
  });

  it("mirrors durable settings, including learner-curated replay state", () => {
    expect(SETTINGS_MIRROR_KEYS).toEqual(
      LOCAL_DATA_REGISTRY.filter((entry) => entry.settingsMirror).map(
        (entry) => entry.key,
      ),
    );
    expect(SETTINGS_MIRROR_KEYS).toEqual(
      expect.arrayContaining([
        "lang-agent.listening",
        "lang-agent.dictation-review",
        "lang-agent.playback-sentence-exclusions:v1",
        "lang-agent.activeConversation",
      ]),
    );
  });

  it("keeps ephemeral state out of backups and accepts only known legacy keys", () => {
    expect(NATIVE_DESKTOP_BACKUP_KEYS).toEqual(
      LOCAL_DATA_REGISTRY.filter((entry) => entry.nativeDesktopBackup).map(
        (entry) => entry.key,
      ),
    );
    expect(LEGACY_RESTORE_KEYS).toEqual(
      LOCAL_DATA_REGISTRY.filter((entry) => entry.legacyRestore).map(
        (entry) => entry.key,
      ),
    );
    expect(isNativeDesktopBackupKey("lang-agent.activeConversation")).toBe(
      false,
    );
    expect(NATIVE_DESKTOP_BACKUP_KEYS).toEqual([
      "promptMacroOverrides",
      "customPromptMacros",
      "disabledAgents",
      "hiddenAgents",
      "builtinAgentOverrides",
      "lang-agent.playback-sentence-exclusions:v1",
    ]);
    // Old native files carried these device settings. New native backup does
    // not, but restore still recognizes the old envelope without dropping it.
    expect(isNativeDesktopBackupKey("lang-agent.config")).toBe(false);
    expect(isLegacyRestoreKey("lang-agent.config")).toBe(true);
    expect(isNativeDesktopBackupKey("lang-agent.listening")).toBe(false);
    expect(isLegacyRestoreKey("lang-agent.listening")).toBe(true);
    expect(
      isLegacyRestoreKey("lang-agent.playback-sentence-exclusions:v1"),
    ).toBe(false);
    expect(isLegacyRestoreKey("keychain:openai")).toBe(false);
  });
});
