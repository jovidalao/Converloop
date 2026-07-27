// Stable localStorage keys that carry learner-owned data or affect durable
// desktop behaviour. This is deliberately not a registry of every WebView
// trace: panel widths, caches, diagnostics, and credential-vault accounts do
// not belong here.
//
// Credentials are impossible to represent in this registry. Its entries are
// localStorage keys only; API keys and OAuth tokens live behind keychain
// account identifiers and must never be added here.

export const LOCAL_DATA_CATEGORIES = [
  "learning_identity_projection",
  "desktop_user_asset",
  "device_preference",
  "ephemeral_device_state",
] as const;

export type LocalDataCategory = (typeof LOCAL_DATA_CATEGORIES)[number];

export interface LocalDataRegistryEntry {
  /** Stable WebView localStorage key. Never a keychain account identifier. */
  key: string;
  category: LocalDataCategory;
  /** Copy into SQLite app_state to survive WebView storage loss. */
  settingsMirror: boolean;
  /** Include in a desktop-native backup envelope. */
  nativeDesktopBackup: boolean;
  /** Accept from the legacy native backup settings object during restore. */
  legacyRestore: boolean;
}

// Keep each choice explicit. `lang-agent.config` contains the language
// identity projection (language pair and level), while its provider connection
// settings remain a desktop preference inside the same stored blob. New native
// backups do not include that whole blob; portable exchange projects only the
// learning identity, and legacy native restore remains compatible with it.
export const LOCAL_DATA_REGISTRY = [
  {
    key: "lang-agent.config",
    category: "learning_identity_projection",
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "lang-agent.tts",
    category: "device_preference",
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "lang-agent.stt",
    category: "device_preference",
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "lang-agent.keybindings",
    category: "device_preference",
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "lang-agent-locale",
    category: "device_preference",
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "lang-agent-theme",
    category: "device_preference",
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "lang-agent-accent",
    category: "device_preference",
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "lang-agent-glass",
    category: "device_preference",
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "promptMacroOverrides",
    category: "desktop_user_asset",
    settingsMirror: true,
    nativeDesktopBackup: true,
    legacyRestore: true,
  },
  {
    key: "customPromptMacros",
    category: "desktop_user_asset",
    settingsMirror: true,
    nativeDesktopBackup: true,
    legacyRestore: true,
  },
  {
    key: "disabledAgents",
    category: "desktop_user_asset",
    settingsMirror: true,
    nativeDesktopBackup: true,
    legacyRestore: true,
  },
  {
    key: "hiddenAgents",
    category: "desktop_user_asset",
    settingsMirror: true,
    nativeDesktopBackup: true,
    legacyRestore: true,
  },
  {
    key: "builtinAgentOverrides",
    category: "desktop_user_asset",
    settingsMirror: true,
    nativeDesktopBackup: true,
    legacyRestore: true,
  },
  {
    key: "lang-agent.listening",
    category: "device_preference",
    // The learner's curated listening selection was already backed up but was
    // lost after a WebView reset; mirror it along with the other user assets.
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "lang-agent.dictation-review",
    category: "device_preference",
    // Same durability rule as the listening selection above.
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: true,
  },
  {
    key: "lang-agent.playback-sentence-exclusions:v1",
    category: "desktop_user_asset",
    // A learner explicitly removes unsuitable sentences; this is a durable
    // choice even though pre-registry backups did not carry this newer key.
    settingsMirror: true,
    nativeDesktopBackup: true,
    legacyRestore: false,
  },
  {
    key: "lang-agent.activeConversation",
    category: "ephemeral_device_state",
    settingsMirror: true,
    nativeDesktopBackup: false,
    legacyRestore: false,
  },
] as const satisfies readonly LocalDataRegistryEntry[];

export type LocalDataKey = (typeof LOCAL_DATA_REGISTRY)[number]["key"];
export type LocalDataRegistryFlag =
  | "settingsMirror"
  | "nativeDesktopBackup"
  | "legacyRestore";

function keysWith(flag: LocalDataRegistryFlag): LocalDataKey[] {
  return LOCAL_DATA_REGISTRY.filter((entry) => entry[flag]).map(
    (entry) => entry.key,
  );
}

/** User-owned local settings restored after a WebView localStorage wipe. */
export const SETTINGS_MIRROR_KEYS = keysWith("settingsMirror");

/** Settings written into newly-created desktop-native backup envelopes. */
export const NATIVE_DESKTOP_BACKUP_KEYS = keysWith("nativeDesktopBackup");

/** Keys recognised from pre-registry native backup settings during restore. */
export const LEGACY_RESTORE_KEYS = keysWith("legacyRestore");

export function isNativeDesktopBackupKey(key: string): key is LocalDataKey {
  return NATIVE_DESKTOP_BACKUP_KEYS.includes(key as LocalDataKey);
}

export function isLegacyRestoreKey(key: string): key is LocalDataKey {
  return LEGACY_RESTORE_KEYS.includes(key as LocalDataKey);
}
