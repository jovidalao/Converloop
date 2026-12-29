import anthropicLogo from "@lobehub/icons-static-svg/icons/anthropic.svg?raw";
import chatglmLogo from "@lobehub/icons-static-svg/icons/chatglm-color.svg?raw";
import claudeLogo from "@lobehub/icons-static-svg/icons/claude-color.svg?raw";
import deepSeekLogo from "@lobehub/icons-static-svg/icons/deepseek-color.svg?raw";
import geminiLogo from "@lobehub/icons-static-svg/icons/gemini-color.svg?raw";
import grokLogo from "@lobehub/icons-static-svg/icons/grok.svg?raw";
import kimiLogo from "@lobehub/icons-static-svg/icons/kimi-color.svg?raw";
import lmStudioLogo from "@lobehub/icons-static-svg/icons/lmstudio.svg?raw";
import minimaxLogo from "@lobehub/icons-static-svg/icons/minimax-color.svg?raw";
import mistralLogo from "@lobehub/icons-static-svg/icons/mistral-color.svg?raw";
import ollamaLogo from "@lobehub/icons-static-svg/icons/ollama.svg?raw";
import openAiLogo from "@lobehub/icons-static-svg/icons/openai.svg?raw";
import openRouterLogo from "@lobehub/icons-static-svg/icons/openrouter.svg?raw";
import qwenLogo from "@lobehub/icons-static-svg/icons/qwen-color.svg?raw";
import type { LucideIcon } from "lucide-react";
import {
  CheckIcon,
  ChevronDownIcon,
  DownloadIcon,
  ExternalLinkIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  PlusIcon,
  RotateCcwIcon,
  SunIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  BUILTIN_PROMPT_MACROS,
  isValidMacroName,
  PROMPT_INPUT_TOKEN,
  type PromptMacroDef,
  takenMacroNames,
} from "@/commands";
import {
  type Locale,
  type MessageKey,
  UI_LOCALES,
  useTranslation,
} from "@/i18n";
import {
  exportBackupAs,
  exportBackupToDownloads,
  importBackupBundle,
  parseBackupBundle,
} from "@/lib/backup";
import { isWindows } from "@/lib/platform";
import { snapshotSettingsToMirror } from "@/lib/settings-mirror";
import { cn } from "@/lib/utils";
import {
  type AppConfig,
  apiKeyAccount,
  effectiveJsonObjectFallback,
  findModelOption,
  getProviderFor,
  inferContextLimit,
  isLocalServer,
  isOAuthProvider,
  isOpenAIWireProvider,
  loadConfig,
  oauthAccount,
  PROVIDER_PRESETS,
  PROVIDER_TYPES,
  type ProviderSettings,
  type ProviderType,
  providerAllowsContextOverride,
  providerModelLabel,
  providerModels,
  saveConfig,
} from "../config";
import { credentialExists, deleteSecret, setSecret } from "../keychain";
import { languageToBcp47 } from "../lib/language";
import { loginAnthropic } from "../oauth/anthropic";
import { loginOpenAICodex } from "../oauth/openai";
import { clearTokens, hasOAuthTokens } from "../oauth/store";
import { applyProfilePreferenceInstruction } from "../orchestrator";
import {
  type PreferenceScope,
  preferencesFromProfile,
  updateProfilePreference,
} from "../profile/preferences";
import { readProfile, writeProfile } from "../profile/profile";
import { cliInstalled, isCli } from "../providers/cli";
import {
  type CustomPromptMacro,
  clearPromptMacroOverride,
  deleteCustomPromptMacro,
  getCustomPromptMacros,
  getPromptMacroOverrides,
  type PromptMacroOverride,
  setPromptMacroOverride,
  upsertCustomPromptMacro,
} from "../runtime/prompt-macro-store";
import {
  type CloudSttProvider,
  loadSttConfig,
  type SttConfig,
  type SttProvider,
  saveSttConfig,
  sttKeyAccount,
  sttSupportsLanguage,
} from "../stt/config";
import {
  downloadLocalAsrModel,
  type LocalDownloadProgress,
  type LocalSttEngine,
  localAsrModelStatus,
} from "../stt/local";
import {
  EDGE_VOICES,
  loadTtsConfig,
  MIMO_TTS_KEY_ACCOUNT,
  MIMO_VOICES,
  normalizeAutoSpeakIntervalSeconds,
  resolveEdgeVoice,
  resolveMimoVoice,
  saveTtsConfig,
  type TtsConfig,
  type TtsProvider,
  ttsSupportsLanguage,
} from "../tts/config";
import { synthesizeEdge } from "../tts/edge";
import { synthesizeMimo } from "../tts/mimo";
import { playSpeech } from "../tts/playback";
import { clearTtsCache, getTtsCacheCount } from "../tts/speak";
import { useConfirm } from "./confirm";
import { FolderSync } from "./FolderSync";
import { LocalModels, ModelCatalog } from "./LocalModels";
import { MicButton } from "./MicButton";
import { PreferencesPanel } from "./PreferencesPanel";
import { CREDENTIALS_CHANGED_EVENT } from "./ProviderStatus";
import { ShortcutsEditor } from "./ShortcutsEditor";
import type { MainView } from "./Sidebar";
import { type Accent, type Theme, useTheme } from "./theme-provider";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Switch } from "./ui/switch";
import { Textarea } from "./ui/textarea";

const SETTINGS_CONTROL_STYLES = [
  "[&_[data-slot=input]]:rounded-lg",
  "[&_[data-slot=input]]:border-0",
  "[&_[data-slot=input]]:bg-muted/20",
  "[&_[data-slot=input]]:shadow-none",
  "[&_[data-slot=input]:hover]:bg-muted/25",
  "[&_[data-slot=input]:focus-visible]:border-transparent",
  "[&_[data-slot=input]:focus-visible]:bg-muted/30",
  "[&_[data-slot=input]:focus-visible]:ring-0",
  "[&_[data-slot=textarea]]:rounded-xl",
  "[&_[data-slot=textarea]]:border-0",
  "[&_[data-slot=textarea]]:bg-muted/20",
  "[&_[data-slot=textarea]]:shadow-none",
  "[&_[data-slot=textarea]:hover]:bg-muted/25",
  "[&_[data-slot=textarea]:focus-visible]:border-transparent",
  "[&_[data-slot=textarea]:focus-visible]:bg-muted/30",
  "[&_[data-slot=textarea]:focus-visible]:ring-0",
  "[&_[data-slot=select-trigger][data-variant=default]]:border-0",
  "[&_[data-slot=select-trigger][data-variant=default]]:bg-muted/20",
  "[&_[data-slot=select-trigger][data-variant=default]]:shadow-none",
  "[&_[data-slot=select-trigger][data-variant=default]:hover]:bg-muted/30",
  "[&_[data-slot=select-trigger][data-variant=default]:focus-visible]:border-transparent",
  "[&_[data-slot=select-trigger][data-variant=default]:focus-visible]:ring-0",
].join(" ");

function SettingsPageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-2 pb-1">
      <h2 className="mt-0 text-ui-title font-semibold tracking-tight">
        {title}
      </h2>
      <p className="m-0 max-w-3xl text-ui-body leading-relaxed text-ui-muted">
        {description}
      </p>
      {children}
    </div>
  );
}

function SettingsGroupHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <h3 className="m-0 text-ui-meta font-semibold uppercase tracking-wider text-ui-muted">
          {title}
        </h3>
        {description && (
          <p className="m-0 max-w-2xl text-ui-caption leading-relaxed text-ui-muted">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

function notifyCredentialsChanged() {
  window.dispatchEvent(new Event(CREDENTIALS_CHANGED_EVENT));
}

// A form field: label + control. Inside a row, flex-1 makes fields share width.
function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <span className="text-ui-meta font-medium text-ui-muted">{label}</span>
      {children}
    </div>
  );
}

function ToggleField({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/45 py-3.5 last:border-0">
      <span className="text-ui-body">{label}</span>
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        className="shrink-0"
      />
    </div>
  );
}

function PreferenceRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-5 border-b border-border/45 py-3.5 last:border-0">
      <div className="min-w-0 space-y-1">
        <div className="text-ui-body font-medium">{title}</div>
        {description && (
          <p className="m-0 max-w-xl text-ui-caption leading-snug text-ui-muted">
            {description}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center pt-0.5">{children}</div>
    </div>
  );
}

function SettingRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/45 py-3.5 last:border-0">
      <span className="shrink-0 text-ui-body">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function ProviderActionStrip({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
      {(title || description) && (
        <div className="min-w-0 space-y-0.5">
          {title && <div className="text-ui-body font-medium">{title}</div>}
          {description && (
            <p className="m-0 max-w-2xl break-words text-ui-caption leading-snug text-ui-muted">
              {description}
            </p>
          )}
        </div>
      )}
      <div className="flex shrink-0 items-center justify-end">{children}</div>
    </div>
  );
}

function ProviderButtonGroup({ children }: { children: ReactNode }) {
  return (
    <div className="inline-flex items-center gap-0.5 rounded-lg bg-muted/30 p-0.5">
      {children}
    </div>
  );
}

// Voice input (speech-to-text): Soniox real-time streaming, OpenAI-compatible
// batch transcription, and local parakeet/qwen3 engines. Each cloud provider has
// its own key account so switching does not lose credentials.
function SttSettings({ targetLanguage }: { targetLanguage: string }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [cfg, setCfg] = useState<SttConfig>(() => loadSttConfig());
  const [expandedStt, setExpandedStt] = useState<SttProvider | null>(
    () => loadSttConfig().sttProvider,
  );
  const [keyInputs, setKeyInputs] = useState<
    Partial<Record<CloudSttProvider, string>>
  >({});
  const [keyStatus, setKeyStatus] = useState<
    Partial<Record<CloudSttProvider, boolean>>
  >({});
  const [status, setStatus] = useState<{
    provider: SttProvider;
    text: string;
  } | null>(null);
  // Local models (parakeet / qwen3): download status (default = checking) and
  // download progress (default = not downloading).
  const [localReady, setLocalReady] = useState<
    Partial<Record<LocalSttEngine, boolean>>
  >({});
  const [localProgress, setLocalProgress] = useState<
    Partial<Record<LocalSttEngine, LocalDownloadProgress>>
  >({});

  useEffect(() => {
    let alive = true;
    if (expandedStt === "soniox" || expandedStt === "openai") {
      const provider = expandedStt;
      void credentialExists(sttKeyAccount(provider)).then((exists) => {
        if (alive) {
          setKeyStatus((previous) => ({ ...previous, [provider]: exists }));
        }
      });
    }
    for (const engine of ["parakeet", "qwen3"] satisfies LocalSttEngine[]) {
      void localAsrModelStatus(engine).then((ready) => {
        if (alive) setLocalReady((prev) => ({ ...prev, [engine]: ready }));
      });
    }
    return () => {
      alive = false;
    };
  }, [expandedStt]);

  async function downloadLocal(engine: LocalSttEngine, fileCount: number) {
    setLocalProgress((prev) => ({
      ...prev,
      [engine]: { file: "", fileIndex: 0, fileCount, received: 0, total: 0 },
    }));
    try {
      await downloadLocalAsrModel(engine, (p) =>
        setLocalProgress((prev) => ({ ...prev, [engine]: p })),
      );
      setLocalReady((prev) => ({ ...prev, [engine]: true }));
    } catch (e) {
      setStatus({
        provider: engine,
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setLocalProgress((prev) => {
        const next = { ...prev };
        delete next[engine];
        return next;
      });
    }
  }

  function update<K extends keyof SttConfig>(key: K, value: SttConfig[K]) {
    const next = { ...cfg, [key]: value };
    setCfg(next);
    saveSttConfig(next);
  }

  async function saveKey(provider: CloudSttProvider) {
    const value = (keyInputs[provider] ?? "").trim();
    if (!value) return;
    await setSecret(sttKeyAccount(provider), value);
    setKeyInputs((prev) => ({ ...prev, [provider]: "" }));
    setKeyStatus((prev) => ({ ...prev, [provider]: true }));
    notifyCredentialsChanged();
    setStatus({ provider, text: t("settings.stt.keySaved") });
  }

  async function clearKey(provider: CloudSttProvider) {
    if (
      !(await confirm({
        title: t("settings.stt.clearKeyConfirmTitle"),
        description: t("settings.stt.clearKeyConfirmDesc"),
      }))
    )
      return;
    await deleteSecret(sttKeyAccount(provider));
    setKeyStatus((prev) => ({ ...prev, [provider]: false }));
    notifyCredentialsChanged();
    setStatus({ provider, text: t("settings.stt.keyCleared") });
  }

  const sonioxKnown = keyStatus.soniox;
  const openAiKnown = keyStatus.openai;
  const sonioxHasKey = sonioxKnown === true;
  const openAiHasKey = openAiKnown === true;

  return (
    <section className="space-y-8">
      <SettingsPageHeader
        title={t("settings.stt.title")}
        description={t("settings.stt.description")}
      >
        <div className="flex flex-wrap items-center gap-3">
          {!cfg.sttProvider && (
            <p className="m-0 text-ui-caption leading-snug text-ui-muted">
              {t("settings.stt.noProviderSelected")}
            </p>
          )}
          {cfg.sttProvider && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="px-0 text-ui-muted hover:bg-transparent hover:text-foreground"
              onClick={() => update("sttProvider", null)}
            >
              {t("settings.stt.disableVoiceInput")}
            </Button>
          )}
        </div>
      </SettingsPageHeader>

      <div className="flex flex-wrap items-center gap-3 rounded-md bg-accent/50 px-3 py-2">
        <MicButton
          disabled={!cfg.sttProvider}
          onPartial={(text) => {
            setStatus({
              provider: cfg.sttProvider ?? "openai",
              text: text
                ? t("settings.stt.testPartial", { text })
                : t("settings.stt.testRecording"),
            });
          }}
          onTranscript={(text) => {
            setStatus({
              provider: cfg.sttProvider ?? "openai",
              text: text
                ? t("settings.stt.testResult", { text })
                : t("settings.stt.testEmpty"),
            });
          }}
          onError={(message) => {
            setStatus({
              provider: cfg.sttProvider ?? "openai",
              text: message,
            });
          }}
        />
        <div className="min-w-0">
          <p className="m-0 text-ui-body font-medium">
            {t("settings.stt.testTitle")}
          </p>
          <p className="m-0 text-ui-caption leading-snug text-ui-muted">
            {cfg.sttProvider
              ? t("settings.stt.testHint")
              : t("settings.stt.testNeedsProvider")}
          </p>
        </div>
      </div>

      {cfg.sttProvider &&
        !sttSupportsLanguage(cfg.sttProvider, targetLanguage) && (
          <p className="m-0 rounded-md bg-warning/10 px-3 py-2 text-ui-caption leading-snug text-warning">
            {t("newChat.sttLangWarning", { language: targetLanguage })}
          </p>
        )}

      <div className="space-y-3">
        <SettingsGroupHeader
          title={t("settings.stt.onlineGroup")}
          description={t("settings.stt.onlineGroupHint")}
        />
        <div className="flex flex-col">
          <ProviderCard
            title={t("settings.stt.sonioxTitle")}
            statusText={
              sonioxKnown === undefined
                ? t("settings.llm.statusNotChecked")
                : sonioxHasKey
                  ? t("settings.llm.statusKeySaved")
                  : t("settings.llm.statusKeyUnset")
            }
            configured={sonioxHasKey}
            active={cfg.sttProvider === "soniox"}
            expanded={expandedStt === "soniox"}
            onToggle={() =>
              setExpandedStt((prev) => (prev === "soniox" ? null : "soniox"))
            }
            onActivate={() => update("sttProvider", "soniox")}
          >
            <p className="text-ui-body leading-relaxed text-ui-muted">
              {t("settings.stt.sonioxDescription")}
            </p>
            <Field
              label={t("settings.stt.sonioxApiKeyLabel", {
                state: sonioxHasKey
                  ? t("settings.llm.apiKeyStateSaved")
                  : t("settings.llm.apiKeyStateUnset"),
              })}
            >
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  type="password"
                  className="flex-1"
                  value={keyInputs.soniox ?? ""}
                  onChange={(e) =>
                    setKeyInputs((prev) => ({
                      ...prev,
                      soniox: e.target.value,
                    }))
                  }
                  placeholder={sonioxHasKey ? "••••••••" : "soniox-…"}
                />
                <Button
                  onClick={() => void saveKey("soniox")}
                  disabled={!(keyInputs.soniox ?? "").trim()}
                >
                  {t("settings.llm.saveKey")}
                </Button>
                {sonioxHasKey && (
                  <Button
                    variant="secondary"
                    onClick={() => void clearKey("soniox")}
                  >
                    {t("settings.llm.clear")}
                  </Button>
                )}
              </div>
              <p className="mt-1.5 text-ui-caption leading-snug text-ui-muted">
                {t("settings.llm.keyStorageNote")}
              </p>
            </Field>

            <Field label={t("settings.stt.sonioxModel")}>
              <Input
                value={cfg.sonioxModel}
                onChange={(e) => update("sonioxModel", e.target.value)}
                placeholder="stt-rt-v3"
              />
              <p className="mt-1.5 text-ui-caption leading-snug text-ui-muted">
                {t("settings.stt.sonioxModelHint")}
              </p>
            </Field>

            {status?.provider === "soniox" && (
              <p className="m-0 break-words text-ui-body text-primary">
                {status.text}
              </p>
            )}
          </ProviderCard>

          <ProviderCard
            title={t("settings.stt.openaiTitle")}
            statusText={
              openAiKnown === undefined
                ? t("settings.llm.statusNotChecked")
                : openAiHasKey
                  ? t("settings.llm.statusKeySaved")
                  : t("settings.llm.statusKeyUnset")
            }
            configured={openAiHasKey}
            active={cfg.sttProvider === "openai"}
            expanded={expandedStt === "openai"}
            onToggle={() =>
              setExpandedStt((prev) => (prev === "openai" ? null : "openai"))
            }
            onActivate={() => update("sttProvider", "openai")}
          >
            <p className="text-ui-body leading-relaxed text-ui-muted">
              {t("settings.stt.openaiDescription")}
            </p>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field label={t("settings.stt.baseUrl")}>
                <Input
                  value={cfg.baseUrl}
                  onChange={(e) => update("baseUrl", e.target.value)}
                  placeholder="https://api.openai.com/v1"
                />
              </Field>
              <Field label={t("settings.stt.model")}>
                <Input
                  value={cfg.model}
                  onChange={(e) => update("model", e.target.value)}
                  placeholder="whisper-1"
                />
              </Field>
            </div>
            <Field
              label={t("settings.stt.openaiApiKeyLabel", {
                state: openAiHasKey
                  ? t("settings.llm.apiKeyStateSaved")
                  : t("settings.llm.apiKeyStateUnset"),
              })}
            >
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  type="password"
                  className="flex-1"
                  value={keyInputs.openai ?? ""}
                  onChange={(e) =>
                    setKeyInputs((prev) => ({
                      ...prev,
                      openai: e.target.value,
                    }))
                  }
                  placeholder={openAiHasKey ? "••••••••" : "sk-…"}
                />
                <Button
                  onClick={() => void saveKey("openai")}
                  disabled={!(keyInputs.openai ?? "").trim()}
                >
                  {t("settings.llm.saveKey")}
                </Button>
                {openAiHasKey && (
                  <Button
                    variant="secondary"
                    onClick={() => void clearKey("openai")}
                  >
                    {t("settings.llm.clear")}
                  </Button>
                )}
              </div>
              <p className="mt-1.5 text-ui-caption leading-snug text-ui-muted">
                {t("settings.llm.keyStorageNote")}
              </p>
            </Field>

            {status?.provider === "openai" && (
              <p className="m-0 break-words text-ui-body text-primary">
                {status.text}
              </p>
            )}
          </ProviderCard>
        </div>
      </div>

      <div className="space-y-3">
        <SettingsGroupHeader
          title={t("settings.stt.localGroup")}
          description={t("settings.stt.localGroupHint")}
        />
        <div className="flex flex-col">
          <ProviderCard
            title={t("settings.stt.parakeetTitle")}
            statusText={
              localProgress.parakeet
                ? t("settings.stt.parakeetDownloading", {
                    index: localProgress.parakeet.fileIndex,
                    count: localProgress.parakeet.fileCount,
                  })
                : localReady.parakeet
                  ? t("settings.stt.parakeetDownloaded")
                  : t("settings.stt.parakeetNotDownloaded")
            }
            configured={!!localReady.parakeet}
            active={cfg.sttProvider === "parakeet"}
            expanded={expandedStt === "parakeet"}
            onToggle={() =>
              setExpandedStt((prev) =>
                prev === "parakeet" ? null : "parakeet",
              )
            }
            // Do not activate a local engine before its model is downloaded.
            onActivate={() => {
              if (localReady.parakeet) update("sttProvider", "parakeet");
            }}
          >
            <p className="text-ui-body leading-relaxed text-ui-muted">
              {t("settings.stt.parakeetDescription")}
            </p>
            <p className="text-ui-caption leading-snug text-amber-600 dark:text-amber-500">
              {t("settings.stt.parakeetLangNote")}
            </p>
            <Field label={t("settings.stt.parakeetModelLabel")}>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  onClick={() => void downloadLocal("parakeet", 5)}
                  disabled={!!localProgress.parakeet}
                >
                  <DownloadIcon className="size-4" />
                  {localProgress.parakeet
                    ? t("settings.stt.parakeetDownloading", {
                        index: localProgress.parakeet.fileIndex,
                        count: localProgress.parakeet.fileCount,
                      })
                    : localReady.parakeet
                      ? t("settings.stt.parakeetRedownload")
                      : t("settings.stt.parakeetDownload")}
                </Button>
                {localReady.parakeet && !localProgress.parakeet && (
                  <span className="flex items-center gap-1.5 text-ui-caption text-success">
                    <CheckIcon className="size-3.5" />
                    {t("settings.stt.parakeetDownloaded")}
                  </span>
                )}
              </div>
              {localProgress.parakeet && localProgress.parakeet.total > 0 && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-foreground/10">
                  <div
                    className="h-full bg-success transition-[width]"
                    style={{
                      width: `${Math.round(
                        (localProgress.parakeet.received /
                          localProgress.parakeet.total) *
                          100,
                      )}%`,
                    }}
                  />
                </div>
              )}
              <p className="mt-1.5 text-ui-caption leading-snug text-ui-muted">
                {t("settings.stt.parakeetModelHint")}
              </p>
            </Field>

            {status?.provider === "parakeet" && (
              <p className="m-0 break-words text-ui-body text-primary">
                {status.text}
              </p>
            )}
          </ProviderCard>

          <ProviderCard
            title={t("settings.stt.qwen3Title")}
            statusText={
              localProgress.qwen3
                ? t("settings.stt.parakeetDownloading", {
                    index: localProgress.qwen3.fileIndex,
                    count: localProgress.qwen3.fileCount,
                  })
                : localReady.qwen3
                  ? t("settings.stt.parakeetDownloaded")
                  : t("settings.stt.parakeetNotDownloaded")
            }
            configured={!!localReady.qwen3}
            active={cfg.sttProvider === "qwen3"}
            expanded={expandedStt === "qwen3"}
            onToggle={() =>
              setExpandedStt((prev) => (prev === "qwen3" ? null : "qwen3"))
            }
            // Do not activate a local engine before its model is downloaded.
            onActivate={() => {
              if (localReady.qwen3) update("sttProvider", "qwen3");
            }}
          >
            <p className="text-ui-body leading-relaxed text-ui-muted">
              {t("settings.stt.qwen3Description")}
            </p>
            <Field label={t("settings.stt.qwen3ModelLabel")}>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  onClick={() => void downloadLocal("qwen3", 7)}
                  disabled={!!localProgress.qwen3}
                >
                  <DownloadIcon className="size-4" />
                  {localProgress.qwen3
                    ? t("settings.stt.parakeetDownloading", {
                        index: localProgress.qwen3.fileIndex,
                        count: localProgress.qwen3.fileCount,
                      })
                    : localReady.qwen3
                      ? t("settings.stt.parakeetRedownload")
                      : t("settings.stt.parakeetDownload")}
                </Button>
                {localReady.qwen3 && !localProgress.qwen3 && (
                  <span className="flex items-center gap-1.5 text-ui-caption text-success">
                    <CheckIcon className="size-3.5" />
                    {t("settings.stt.parakeetDownloaded")}
                  </span>
                )}
              </div>
              {localProgress.qwen3 && localProgress.qwen3.total > 0 && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-foreground/10">
                  <div
                    className="h-full bg-success transition-[width]"
                    style={{
                      width: `${Math.round(
                        (localProgress.qwen3.received /
                          localProgress.qwen3.total) *
                          100,
                      )}%`,
                    }}
                  />
                </div>
              )}
              <p className="mt-1.5 text-ui-caption leading-snug text-ui-muted">
                {t("settings.stt.parakeetModelHint")}
              </p>
            </Field>

            {status?.provider === "qwen3" && (
              <p className="m-0 break-words text-ui-body text-primary">
                {status.text}
              </p>
            )}
          </ProviderCard>
        </div>
      </div>
    </section>
  );
}

// Learning-data backup: export everything (SQLite + profile MD + settings) to a
// single JSON file in Downloads; import fully replaces current data (confirmed,
// then the app reloads so every module re-reads the restored state). Keys are
// excluded — they remain in the operating system's secure credential vault.
function BackupSection() {
  const { t, locale } = useTranslation();
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleExport() {
    if (busy) return;
    setBusy("export");
    setStatus(null);
    setError(null);
    try {
      // Fold the latest localStorage values into app_state first so the bundle
      // carries the freshest settings snapshot.
      await snapshotSettingsToMirror().catch(() => {});
      const path = window.converloop?.supportsSaveAs
        ? await exportBackupAs()
        : (await exportBackupToDownloads()).path;
      if (!path) return;
      setStatus(t("settings.backup.exported", { path }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function handleImportFile(file: File) {
    if (busy) return;
    setBusy("import");
    setStatus(null);
    setError(null);
    try {
      const raw = await file.text();
      const { bundle, summary } = parseBackupBundle(raw);
      const source = t(
        `settings.backup.platforms.${summary.sourcePlatform}` as MessageKey,
      );
      const ok = await confirm({
        title: t("settings.backup.importConfirmTitle"),
        description: t(
          summary.restoreScope === "portable"
            ? "settings.backup.importConfirmPortableDesc"
            : "settings.backup.importConfirmDesc",
          {
            conversations: summary.conversations,
            turns: summary.turns,
            masteryItems: summary.masteryItems,
            source,
            date: summary.exportedAt
              ? new Date(summary.exportedAt).toLocaleString(locale)
              : "?",
          },
        ),
        confirmText: t("settings.backup.importButton"),
      });
      if (!ok) return;
      await snapshotSettingsToMirror().catch(() => {});
      const safety = await exportBackupToDownloads();
      await importBackupBundle(bundle);
      setStatus(t("settings.backup.imported", { safetyPath: safety.path }));
      window.setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="space-y-3">
      <SettingsGroupHeader
        title={t("settings.backup.title")}
        description={t("settings.backup.note")}
      />
      <div className="flex gap-3 rounded-xl bg-muted/20 px-3.5 py-3 text-ui-caption leading-relaxed text-ui-muted">
        <MonitorIcon className="mt-0.5 size-4 shrink-0 text-primary" />
        <div>
          <p className="m-0 font-medium text-foreground">
            {t("settings.backup.portableTitle")}
          </p>
          <p className="mb-0 mt-1">{t("settings.backup.portableDesc")}</p>
        </div>
      </div>
      {window.converloop?.supportsSaveAs && <FolderSync />}
      <div>
        <SettingRow label={t("settings.backup.exportLabel")}>
          <Button
            variant="ghost"
            disabled={busy !== null}
            onClick={() => void handleExport()}
          >
            {busy === "export"
              ? t("settings.backup.exporting")
              : t("settings.backup.exportButton")}
          </Button>
        </SettingRow>
        <SettingRow label={t("settings.backup.importLabel")}>
          <Button
            variant="ghost"
            disabled={busy !== null}
            onClick={() => fileRef.current?.click()}
          >
            {busy === "import"
              ? t("settings.backup.importing")
              : t("settings.backup.importButton")}
          </Button>
        </SettingRow>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleImportFile(file);
          }}
        />
      </div>
      {status && (
        <p className="mt-2 break-all text-ui-body text-primary">{status}</p>
      )}
      {error && (
        <p className="mt-2 break-words text-ui-body text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

const THEMES: { value: Theme; labelKey: MessageKey; icon: LucideIcon }[] = [
  { value: "light", labelKey: "settings.themes.light", icon: SunIcon },
  { value: "dark", labelKey: "settings.themes.dark", icon: MoonIcon },
  { value: "system", labelKey: "settings.themes.system", icon: MonitorIcon },
];
// Accent swatches follow macOS Settings: large color dots with the active name below.
const ACCENTS: {
  value: Accent;
  labelKey: MessageKey;
  swatch: string;
}[] = [
  {
    value: "gray",
    labelKey: "settings.accents.gray",
    swatch: "oklch(0.44 0.006 286)",
  },
  {
    value: "blue",
    labelKey: "settings.accents.blue",
    swatch: "oklch(0.5729 0.2337 264.3664)",
  },
  {
    value: "purple",
    labelKey: "settings.accents.purple",
    swatch: "oklch(0.55 0.2 292)",
  },
  {
    value: "claude",
    labelKey: "settings.accents.claude",
    swatch: "oklch(0.6171 0.1375 39.0427)",
  },
  {
    value: "vercel",
    labelKey: "settings.accents.vercel",
    swatch: "#171717",
  },
];
type BiLabel = { en: string; zh: string };
type LanguageOption = { value: string; label: BiLabel };

export function biLabel(label: BiLabel, locale: Locale): string {
  return label[locale.startsWith("zh") ? "zh" : "en"];
}

// Languages the app is designed to teach directly.
export const TARGET_LANGUAGES: LanguageOption[] = [
  { value: "English", label: { en: "English", zh: "英语" } },
  { value: "Spanish", label: { en: "Spanish", zh: "西班牙语" } },
  { value: "French", label: { en: "French", zh: "法语" } },
  { value: "Japanese", label: { en: "Japanese", zh: "日语" } },
  { value: "German", label: { en: "German", zh: "德语" } },
  { value: "Korean", label: { en: "Korean", zh: "韩语" } },
  { value: "Italian", label: { en: "Italian", zh: "意大利语" } },
  { value: "Chinese", label: { en: "Chinese", zh: "中文" } },
  { value: "Portuguese", label: { en: "Portuguese", zh: "葡萄牙语" } },
];

// Languages the tutor can use for explanations, prompts, and teaching content.
export const NATIVE_LANGUAGES: LanguageOption[] = [
  { value: "English", label: { en: "English", zh: "英语" } },
  { value: "Spanish", label: { en: "Spanish", zh: "西班牙语" } },
  { value: "Portuguese", label: { en: "Portuguese", zh: "葡萄牙语" } },
  {
    value: "Simplified Chinese",
    label: { en: "Simplified Chinese", zh: "简体中文" },
  },
  {
    value: "Traditional Chinese",
    label: { en: "Traditional Chinese", zh: "繁体中文" },
  },
  { value: "Arabic", label: { en: "Arabic", zh: "阿拉伯语" } },
  { value: "Hindi", label: { en: "Hindi", zh: "印地语" } },
  { value: "Russian", label: { en: "Russian", zh: "俄语" } },
  { value: "French", label: { en: "French", zh: "法语" } },
  { value: "Turkish", label: { en: "Turkish", zh: "土耳其语" } },
  { value: "Vietnamese", label: { en: "Vietnamese", zh: "越南语" } },
  { value: "Indonesian", label: { en: "Indonesian", zh: "印尼语" } },
  { value: "Japanese", label: { en: "Japanese", zh: "日语" } },
  { value: "German", label: { en: "German", zh: "德语" } },
  { value: "Bengali", label: { en: "Bengali", zh: "孟加拉语" } },
  { value: "Polish", label: { en: "Polish", zh: "波兰语" } },
  { value: "Italian", label: { en: "Italian", zh: "意大利语" } },
  { value: "Korean", label: { en: "Korean", zh: "韩语" } },
  { value: "Thai", label: { en: "Thai", zh: "泰语" } },
  { value: "Ukrainian", label: { en: "Ukrainian", zh: "乌克兰语" } },
];
export const LEVELS: { value: string; label: BiLabel }[] = [
  { value: "A1", label: { en: "A1 · Beginner", zh: "A1 · 入门" } },
  { value: "A2", label: { en: "A2 · Elementary", zh: "A2 · 初级" } },
  { value: "B1", label: { en: "B1 · Intermediate", zh: "B1 · 中级" } },
  { value: "B2", label: { en: "B2 · Upper-Intermediate", zh: "B2 · 中高级" } },
  { value: "C1", label: { en: "C1 · Advanced", zh: "C1 · 高级" } },
  { value: "C2", label: { en: "C2 · Mastery", zh: "C2 · 精通" } },
];

// Learners of Chinese/Japanese/Korean think in HSK/JLPT/TOPIK, not CEFR. The level is a free string passed
// to the LLM as context, so any scale works; these just give natural presets. Index 2 is the intermediate
// default used when switching scales (see setTargetLanguage).
const HSK_LEVELS: { value: string; label: BiLabel }[] = [
  { value: "HSK 1", label: { en: "HSK 1 · Beginner", zh: "HSK 1 · 入门" } },
  { value: "HSK 2", label: { en: "HSK 2 · Elementary", zh: "HSK 2 · 初级" } },
  { value: "HSK 3", label: { en: "HSK 3 · Intermediate", zh: "HSK 3 · 中级" } },
  { value: "HSK 4", label: { en: "HSK 4 · Upper-Int.", zh: "HSK 4 · 中高级" } },
  { value: "HSK 5", label: { en: "HSK 5 · Advanced", zh: "HSK 5 · 高级" } },
  { value: "HSK 6", label: { en: "HSK 6 · Mastery", zh: "HSK 6 · 精通" } },
];
const JLPT_LEVELS: { value: string; label: BiLabel }[] = [
  { value: "JLPT N5", label: { en: "N5 · Beginner", zh: "N5 · 入门" } },
  { value: "JLPT N4", label: { en: "N4 · Elementary", zh: "N4 · 初级" } },
  { value: "JLPT N3", label: { en: "N3 · Intermediate", zh: "N3 · 中级" } },
  { value: "JLPT N2", label: { en: "N2 · Upper-Int.", zh: "N2 · 中高级" } },
  { value: "JLPT N1", label: { en: "N1 · Advanced", zh: "N1 · 高级" } },
];
const TOPIK_LEVELS: { value: string; label: BiLabel }[] = [
  {
    value: "TOPIK 1",
    label: { en: "TOPIK 1 · Beginner", zh: "TOPIK 1 · 入门" },
  },
  {
    value: "TOPIK 2",
    label: { en: "TOPIK 2 · Elementary", zh: "TOPIK 2 · 初级" },
  },
  {
    value: "TOPIK 3",
    label: { en: "TOPIK 3 · Intermediate", zh: "TOPIK 3 · 中级" },
  },
  {
    value: "TOPIK 4",
    label: { en: "TOPIK 4 · Upper-Int.", zh: "TOPIK 4 · 中高级" },
  },
  {
    value: "TOPIK 5",
    label: { en: "TOPIK 5 · Advanced", zh: "TOPIK 5 · 高级" },
  },
  {
    value: "TOPIK 6",
    label: { en: "TOPIK 6 · Mastery", zh: "TOPIK 6 · 精通" },
  },
];

export function levelsForLanguage(
  targetLanguage: string,
): { value: string; label: BiLabel }[] {
  switch (languageToBcp47(targetLanguage)) {
    case "zh":
      return HSK_LEVELS;
    case "ja":
      return JLPT_LEVELS;
    case "ko":
      return TOPIK_LEVELS;
    default:
      return LEVELS;
  }
}

const CUSTOM_MODEL_VALUE = "__custom_model__";
export type SettingsSection =
  | "general"
  | "conversation"
  | "llm"
  | "stt"
  | "tts"
  | "commands";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const LLM_TEST_TIMEOUT_MS = 20_000;

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms / 1000}s`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// Each provider's brand icon (local SVG asset); colors follow ChatView's ModelLogo.
const PROVIDER_BRAND: Record<ProviderType, { svg: string; className: string }> =
  {
    openai: { svg: openAiLogo, className: "text-foreground" },
    gemini: { svg: geminiLogo, className: "text-brand" },
    anthropic: { svg: anthropicLogo, className: "text-info" },
    deepseek: { svg: deepSeekLogo, className: "text-brand" },
    openrouter: { svg: openRouterLogo, className: "text-foreground" },
    xai: { svg: grokLogo, className: "text-foreground" },
    mistral: { svg: mistralLogo, className: "text-info" },
    qwen: { svg: qwenLogo, className: "text-brand" },
    moonshot: { svg: kimiLogo, className: "text-foreground" },
    glm: { svg: chatglmLogo, className: "text-info" },
    "minimax-plan": { svg: minimaxLogo, className: "text-destructive" },
    minimax: { svg: minimaxLogo, className: "text-destructive" },
    "codex-cli": { svg: openAiLogo, className: "text-foreground" },
    "claude-cli": { svg: claudeLogo, className: "text-info" },
    "agy-cli": { svg: geminiLogo, className: "text-info" },
    ollama: { svg: ollamaLogo, className: "text-foreground" },
    lmstudio: { svg: lmStudioLogo, className: "text-foreground" },
    "claude-oauth": { svg: claudeLogo, className: "text-info" },
    "codex-oauth": { svg: openAiLogo, className: "text-foreground" },
  };

function ProviderBrandIcon({ type }: { type: ProviderType }) {
  const brand = PROVIDER_BRAND[type];
  return (
    <span
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center [&_svg]:size-5",
        brand.className,
      )}
      role="img"
      aria-label={PROVIDER_PRESETS[type].shortLabel}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: vetted local SVG asset string
      dangerouslySetInnerHTML={{ __html: brand.svg }}
    />
  );
}

// A provider card in the list: the header shows status at a glance and carries
// the activation control on the right (a quiet "Use" button, or a check when
// active — Claude desktop style); expanding it reveals the configuration form.
function ProviderCard({
  icon,
  title,
  statusText,
  configured,
  active,
  expanded,
  onToggle,
  onActivate,
  children,
}: {
  icon?: ReactNode;
  title: string;
  statusText: string;
  configured: boolean;
  active: boolean;
  expanded: boolean;
  onToggle: () => void;
  onActivate: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="border-b border-border/45 last:border-0">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-3.5 py-3.5 text-left"
        >
          {icon}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-ui-body font-medium">{title}</span>
            <span className="flex items-center gap-1.5 text-ui-caption text-ui-muted">
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  configured ? "bg-success" : "bg-foreground/25",
                )}
              />
              <span className="truncate">{statusText}</span>
            </span>
          </span>
        </button>
        {active ? (
          <span className="flex shrink-0 items-center gap-1.5 text-ui-caption font-medium text-primary">
            <CheckIcon className="size-3.5" />
            {t("settings.card.inUse")}
          </span>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-2.5 text-ui-caption text-primary hover:bg-primary/8 hover:text-primary"
            onClick={onActivate}
          >
            {t("settings.card.use")}
          </Button>
        )}
        <button
          type="button"
          onClick={onToggle}
          tabIndex={-1}
          aria-hidden
          className="shrink-0 p-1 text-ui-muted"
        >
          <ChevronDownIcon
            className={cn(
              "size-4 transition-transform",
              expanded && "rotate-180",
            )}
          />
        </button>
      </div>

      {expanded && (
        <div className="mb-5 space-y-5 rounded-xl bg-muted/12 p-4">
          {children}
        </div>
      )}
    </div>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const { t } = useTranslation();
  // Icon-only, no container or background — the active choice is marked by color
  // alone (foreground vs muted). Labels live in aria-label/title for a11y.
  return (
    <div className="flex items-center gap-0.5">
      {THEMES.map((opt) => {
        const Icon = opt.icon;
        const active = theme === opt.value;
        return (
          <Button
            key={opt.value}
            type="button"
            variant="ghost"
            size="icon"
            aria-pressed={active}
            aria-label={t(opt.labelKey)}
            title={t(opt.labelKey)}
            onClick={() => setTheme(opt.value)}
            className={cn(
              "size-8 hover:bg-transparent",
              active
                ? "text-foreground"
                : "text-ui-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4 shrink-0" />
          </Button>
        );
      })}
    </div>
  );
}

function AccentSelect() {
  const { accent, setAccent } = useTheme();
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 py-0.5">
      {ACCENTS.map((a) => {
        const active = accent === a.value;
        const label = t(a.labelKey);
        return (
          <button
            key={a.value}
            type="button"
            aria-pressed={active}
            aria-label={label}
            title={label}
            onClick={() => setAccent(a.value)}
            className={cn(
              "group flex h-8 items-center justify-center rounded-full outline-none transition-[background-color,box-shadow,padding,width] focus-visible:ring-1 focus-visible:ring-ring",
              active
                ? "gap-1.5 bg-accent/70 px-1.5 pr-2.5"
                : "w-8 hover:bg-accent/50",
            )}
          >
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full transition-transform",
                active ? "scale-105" : "group-hover:scale-105",
              )}
            >
              <span
                className={cn(
                  "size-5 rounded-full",
                  a.value === "vercel" && "border border-white/80",
                )}
                style={{ background: a.swatch }}
              />
            </span>
            {active && (
              <span className="max-w-20 truncate text-ui-caption font-medium leading-none text-foreground">
                {label}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function LanguageSelect() {
  const { locale, setLocale } = useTranslation();
  return (
    <Select value={locale} onValueChange={(v) => setLocale(v as Locale)}>
      <SelectTrigger variant="ghost">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {UI_LOCALES.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function GlassToggle() {
  const { glassEnabled, setGlassEnabled } = useTheme();
  const { t } = useTranslation();
  return (
    <ToggleField
      label={t("settings.general.glass")}
      checked={glassEnabled}
      onChange={setGlassEnabled}
    />
  );
}

// One macro as a collapsible toggle row: a /name header (with optional description + trailing
// reset/delete action) that discloses the fields when expanded. No outer box — rows form a divided
// list, matching the ProviderCard accordion idiom.
function MacroRow({
  title,
  subtitle,
  expanded,
  onToggle,
  trailing,
  children,
}: {
  title: string;
  subtitle?: string;
  expanded: boolean;
  onToggle: () => void;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="border-b border-border/45 last:border-0">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-3 py-3.5 text-left"
        >
          <ChevronDownIcon
            className={cn(
              "size-4 shrink-0 text-ui-muted transition-transform",
              expanded && "rotate-180",
            )}
          />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate font-mono text-ui-body font-semibold text-foreground">
              {title}
            </span>
            {subtitle && (
              <span className="truncate text-ui-caption text-ui-muted">
                {subtitle}
              </span>
            )}
          </span>
        </button>
        {trailing}
      </div>
      {expanded && (
        <div className="mb-5 space-y-4 rounded-xl bg-muted/12 p-4">
          {children}
        </div>
      )}
    </div>
  );
}

// Live preview of the prompt the AI receives: the template with {input} replaced by a localized
// stand-in, making the {input} mechanics visible while editing. Only body-taking templates need it —
// without {input} the prompt is sent exactly as written.
function TemplatePreview({ template }: { template: string }) {
  const { t } = useTranslation();
  if (!template.includes(PROMPT_INPUT_TOKEN)) return null;
  const preview = template
    .split(PROMPT_INPUT_TOKEN)
    .join(`⟨${t("settings.commands.previewSample")}⟩`);
  return (
    <div className="space-y-1">
      <span className="text-ui-caption font-medium text-ui-muted">
        {t("settings.commands.previewLabel")}
      </span>
      <p className="whitespace-pre-wrap text-ui-caption leading-snug text-ui-subtle">
        {preview}
      </p>
    </div>
  );
}

type BuiltinForm = { description: string; argsHint: string; template: string };

function effectiveBuiltinForm(
  def: PromptMacroDef,
  ov: PromptMacroOverride | undefined,
): BuiltinForm {
  return {
    description: ov?.description ?? def.description,
    argsHint: ov?.argsHint ?? def.argsHint ?? "",
    template: ov?.template ?? def.template,
  };
}

// Store only the fields that differ from the default, so an untouched (or restored) built-in keeps no
// override and "Reset" disappears — and future default changes still flow through.
function diffFromDefault(
  def: PromptMacroDef,
  f: BuiltinForm,
): PromptMacroOverride {
  const p: PromptMacroOverride = {};
  if (f.description.trim() && f.description.trim() !== def.description)
    p.description = f.description;
  if (f.argsHint.trim() && f.argsHint.trim() !== (def.argsHint ?? ""))
    p.argsHint = f.argsHint;
  if (f.template.trim() && f.template !== def.template) p.template = f.template;
  return p;
}

// Editor for the customizable "/" prompt macros: edit the built-ins (reset to default) and add/remove
// custom ones. Persists to the prompt-macro store on every change (frontend localStorage); the chat menu
// recomputes from the store, so changes take effect without a reload.
function CommandsSettings() {
  const { t } = useTranslation();
  const [overrides, setOverrides] = useState(() => getPromptMacroOverrides());
  const [builtinForm, setBuiltinForm] = useState<Record<string, BuiltinForm>>(
    () => {
      const ov = getPromptMacroOverrides();
      const m: Record<string, BuiltinForm> = {};
      for (const def of BUILTIN_PROMPT_MACROS)
        m[def.name] = effectiveBuiltinForm(def, ov[def.name]);
      return m;
    },
  );
  const [custom, setCustom] = useState<CustomPromptMacro[]>(() =>
    getCustomPromptMacros().map((c) => ({ ...c })),
  );
  // All commands start collapsed; toggling one row closes the others.
  const [expanded, setExpanded] = useState<string | null>(null);
  const toggle = (key: string) =>
    setExpanded((prev) => (prev === key ? null : key));

  function editBuiltin(def: PromptMacroDef, patch: Partial<BuiltinForm>) {
    const next = { ...builtinForm[def.name], ...patch };
    setBuiltinForm((prev) => ({ ...prev, [def.name]: next }));
    setPromptMacroOverride(def.name, diffFromDefault(def, next));
    setOverrides(getPromptMacroOverrides());
  }

  function resetBuiltin(def: PromptMacroDef) {
    clearPromptMacroOverride(def.name);
    setOverrides(getPromptMacroOverrides());
    setBuiltinForm((prev) => ({
      ...prev,
      [def.name]: effectiveBuiltinForm(def, undefined),
    }));
  }

  function editCustom(id: string, patch: Partial<CustomPromptMacro>) {
    const next = custom.map((c) => (c.id === id ? { ...c, ...patch } : c));
    setCustom(next);
    const item = next.find((c) => c.id === id);
    if (item) upsertCustomPromptMacro(item);
  }

  function addCustom() {
    const taken = takenMacroNames(custom);
    let i = 1;
    while (taken.has(`custom${i}`)) i++;
    const macro: CustomPromptMacro = {
      id: crypto.randomUUID(),
      name: `custom${i}`,
      description: "",
      argsHint: "",
      template: "",
    };
    setCustom((prev) => [...prev, macro]);
    upsertCustomPromptMacro(macro);
    setExpanded(`custom:${macro.id}`);
  }

  function removeCustom(id: string) {
    deleteCustomPromptMacro(id);
    setCustom((prev) => prev.filter((c) => c.id !== id));
  }

  return (
    <section className="space-y-9">
      <SettingsPageHeader
        title={t("settings.commands.title")}
        description={t("settings.commands.description")}
      />

      <p className="m-0 max-w-2xl rounded-xl bg-muted/15 px-4 py-3 text-ui-caption leading-relaxed text-ui-muted">
        {t("settings.commands.inputTokenHint")}
      </p>

      <div className="space-y-3">
        <SettingsGroupHeader
          title={t("settings.commands.customHeading")}
          action={
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-primary hover:bg-primary/8 hover:text-primary"
              onClick={addCustom}
            >
              <PlusIcon className="size-4" />
              {t("settings.commands.add")}
            </Button>
          }
        />
        {custom.length === 0 && (
          <p className="text-ui-body text-ui-muted">
            {t("settings.commands.customEmpty")}
          </p>
        )}
        <div className="flex flex-col">
          {custom.map((c) => {
            const takesBody = c.template.includes(PROMPT_INPUT_TOKEN);
            const nameNorm = c.name.trim().toLowerCase();
            const nameError = !isValidMacroName(c.name)
              ? t("settings.commands.nameInvalid")
              : takenMacroNames(custom, c.id).has(nameNorm)
                ? t("settings.commands.nameTaken")
                : null;
            return (
              <MacroRow
                key={c.id}
                title={`/${c.name.trim() || "…"}`}
                subtitle={c.description || undefined}
                expanded={expanded === `custom:${c.id}`}
                onToggle={() => toggle(`custom:${c.id}`)}
                trailing={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1.5 text-destructive hover:text-destructive"
                    onClick={() => removeCustom(c.id)}
                  >
                    <Trash2Icon className="size-3.5" />
                    {t("settings.commands.delete")}
                  </Button>
                }
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("settings.commands.nameLabel")}>
                    <Input
                      value={c.name}
                      onChange={(e) =>
                        editCustom(c.id, { name: e.target.value })
                      }
                    />
                    {nameError && (
                      <span className="text-ui-caption text-destructive">
                        {nameError}
                      </span>
                    )}
                  </Field>
                  <Field label={t("settings.commands.descriptionLabel")}>
                    <Input
                      value={c.description ?? ""}
                      onChange={(e) =>
                        editCustom(c.id, { description: e.target.value })
                      }
                    />
                  </Field>
                </div>
                <Field label={t("settings.commands.promptLabel")}>
                  <Textarea
                    className="min-h-24 resize-y font-mono leading-snug"
                    value={c.template}
                    onChange={(e) =>
                      editCustom(c.id, { template: e.target.value })
                    }
                    placeholder={t("settings.commands.promptPlaceholder")}
                  />
                </Field>
                <TemplatePreview template={c.template} />
                {takesBody && (
                  <Field label={t("settings.commands.argsHintLabel")}>
                    <Input
                      value={c.argsHint ?? ""}
                      onChange={(e) =>
                        editCustom(c.id, { argsHint: e.target.value })
                      }
                    />
                  </Field>
                )}
              </MacroRow>
            );
          })}
        </div>
      </div>

      <div className="space-y-3">
        <SettingsGroupHeader title={t("settings.commands.builtinHeading")} />
        <div className="flex flex-col">
          {BUILTIN_PROMPT_MACROS.map((def) => {
            const f = builtinForm[def.name];
            const takesBody = f.template.includes(PROMPT_INPUT_TOKEN);
            return (
              <MacroRow
                key={def.name}
                title={`/${def.name}`}
                subtitle={f.description}
                expanded={expanded === def.name}
                onToggle={() => toggle(def.name)}
                trailing={
                  overrides[def.name] ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => resetBuiltin(def)}
                    >
                      <RotateCcwIcon className="size-3.5" />
                      {t("settings.commands.reset")}
                    </Button>
                  ) : null
                }
              >
                <Field label={t("settings.commands.descriptionLabel")}>
                  <Input
                    value={f.description}
                    onChange={(e) =>
                      editBuiltin(def, { description: e.target.value })
                    }
                  />
                </Field>
                <Field label={t("settings.commands.promptLabel")}>
                  <Textarea
                    className="min-h-24 resize-y font-mono leading-snug"
                    value={f.template}
                    onChange={(e) =>
                      editBuiltin(def, { template: e.target.value })
                    }
                  />
                </Field>
                <TemplatePreview template={f.template} />
                {takesBody && (
                  <Field label={t("settings.commands.argsHintLabel")}>
                    <Input
                      value={f.argsHint}
                      onChange={(e) =>
                        editBuiltin(def, { argsHint: e.target.value })
                      }
                    />
                  </Field>
                )}
              </MacroRow>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// Self-contained host for the shared AI-preferences panel inside Conversation
// settings (the same panel also lives in the Profile page). Loads the profile MD,
// edits only its "Practice preferences" section, and persists on blur / smart-apply.
function AiCustomizeSettings({
  onOpenView,
}: {
  onOpenView?: (view: MainView) => void;
}) {
  const { t } = useTranslation();
  const [md, setMd] = useState("");
  const [savedMd, setSavedMd] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [smartDraft, setSmartDraft] = useState("");
  const [smartBusy, setSmartBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    readProfile(loadConfig()).then((m) => {
      if (!alive) return;
      setMd(m);
      setSavedMd(m);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const preferences = useMemo(() => preferencesFromProfile(md || ""), [md]);

  // Refs so the unmount flush always sees the latest unsaved edits.
  const mdRef = useRef("");
  mdRef.current = md;
  const savedMdRef = useRef("");
  savedMdRef.current = savedMd;
  const loadedRef = useRef(false);
  loadedRef.current = loaded;

  // Flush unsaved per-scope edits when navigating away from Settings.
  useEffect(
    () => () => {
      if (loadedRef.current && mdRef.current !== savedMdRef.current) {
        void writeProfile(mdRef.current);
      }
    },
    [],
  );

  function updatePreference(scope: PreferenceScope, body: string) {
    if (!loaded) return;
    setMd((cur) => updateProfilePreference(cur, scope, body));
  }

  async function saveIfDirty() {
    if (!loaded || mdRef.current === savedMdRef.current) return;
    const next = mdRef.current;
    await writeProfile(next);
    setSavedMd(next);
  }

  async function applySmart() {
    const instruction = smartDraft.trim();
    if (!loaded || !instruction) return;
    setSmartBusy(true);
    setStatus(t("profile.aiClassifyingStatus"));
    try {
      await writeProfile(mdRef.current);
      const next = await applyProfilePreferenceInstruction(
        instruction,
        mdRef.current,
      );
      await writeProfile(next);
      setMd(next);
      setSavedMd(next);
      setSmartDraft("");
      setStatus(t("profile.classifiedStatus"));
    } catch (e) {
      setStatus(
        t("profile.classifyFailed", {
          error: e instanceof Error ? e.message : String(e),
        }),
      );
    } finally {
      setSmartBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <PreferencesPanel
        preferences={preferences}
        smartDraft={smartDraft}
        smartBusy={smartBusy}
        variant="plain"
        onSmartDraftChange={setSmartDraft}
        onSmartApply={() => void applySmart()}
        onScopeChange={updatePreference}
        onScopeBlur={() => void saveIfDirty()}
      />
      {status && (
        <p className="m-0 text-ui-body text-ui-muted" role="status">
          {status}
        </p>
      )}
      <button
        type="button"
        className="block w-fit text-ui-caption text-ui-muted hover:text-foreground"
        onClick={() => onOpenView?.("agents")}
      >
        {t("settings.customize.toCapabilities")}
      </button>
    </section>
  );
}

function ConversationSettings({
  onOpenView,
}: {
  onOpenView?: (view: MainView) => void;
}) {
  const { t } = useTranslation();

  return (
    <section className="space-y-12">
      <div className="space-y-2 pb-1">
        <h2 className="mt-0 text-ui-title font-semibold tracking-tight">
          {t("settings.conversation.title")}
        </h2>
        <p className="m-0 max-w-3xl text-ui-body leading-relaxed text-ui-muted">
          {t("settings.conversation.description")}
        </p>
      </div>

      <div>
        <AiCustomizeSettings onOpenView={onOpenView} />
      </div>
    </section>
  );
}

export function SettingsView({
  section,
  onOpenView,
}: {
  section: SettingsSection;
  onOpenView?: (view: MainView) => void;
}) {
  const { t, locale } = useTranslation();
  const confirm = useConfirm();
  const [cfg, setCfg] = useState<AppConfig>(loadConfig);
  const [ttsCfg, setTtsCfg] = useState<TtsConfig>(loadTtsConfig());

  // Load every provider's config status once (whether it has a key / is signed
  // in) so each card can display it directly.
  const [keyStatus, setKeyStatus] = useState<
    Partial<Record<ProviderType, boolean>>
  >({});
  const [oauthStatus, setOauthStatus] = useState<
    Partial<Record<ProviderType, boolean>>
  >({});
  const [hasTtsKey, setHasTtsKey] = useState<boolean | undefined>(undefined);

  // Single-open accordion: expand the current provider by default.
  const [expandedLlm, setExpandedLlm] = useState<ProviderType | null>(
    () => loadConfig().providerType,
  );
  const [expandedTts, setExpandedTts] = useState<TtsProvider | null>(
    () => loadTtsConfig().ttsProvider,
  );

  const [keyInputs, setKeyInputs] = useState<
    Partial<Record<ProviderType, string>>
  >({});
  // The user explicitly chose "custom model" for a provider (even if the current
  // model still matches a preset).
  const [customModel, setCustomModel] = useState<
    Partial<Record<ProviderType, boolean>>
  >({});
  const [ttsKeyInput, setTtsKeyInput] = useState("");

  const [loggingIn, setLoggingIn] = useState<ProviderType | null>(null);
  const [testingLlm, setTestingLlm] = useState<ProviderType | null>(null);
  const [llmStatus, setLlmStatus] = useState<{
    type: ProviderType;
    text: string;
  } | null>(null);

  const [testingTts, setTestingTts] = useState<TtsProvider | null>(null);
  const [ttsStatus, setTtsStatus] = useState<{
    provider: TtsProvider;
    text: string;
  } | null>(null);
  const [cacheStatus, setCacheStatus] = useState<string | null>(null);
  const [ttsCacheCount, setTtsCacheCount] = useState<number | null>(null);
  const [clearingTtsCache, setClearingTtsCache] = useState(false);

  const keyPlaceholders: Record<ProviderType, string> = {
    openai: "sk-…",
    gemini: "AIza…",
    anthropic: "sk-ant-…",
    deepseek: "sk-…",
    openrouter: "sk-or-…",
    xai: "xai-…",
    mistral: "…",
    qwen: "sk-…",
    moonshot: "sk-…",
    glm: "…",
    "minimax-plan": "M Plan API Key",
    minimax: "eyJ…",
    "claude-oauth": "",
    "codex-oauth": "",
    "claude-cli": "",
    "agy-cli": "",
    "codex-cli": "",
    ollama: "",
    lmstudio: "",
  };

  useEffect(() => {
    let alive = true;
    if (expandedLlm) {
      const provider = expandedLlm;
      const status = isCli(provider)
        ? cliInstalled(provider)
        : isLocalServer(provider)
          ? Promise.resolve(true)
          : isOAuthProvider(provider)
            ? hasOAuthTokens(oauthAccount(provider))
            : credentialExists(apiKeyAccount(provider));
      void status.then((exists) => {
        if (!alive) return;
        if (isOAuthProvider(provider)) {
          setOauthStatus((previous) => ({ ...previous, [provider]: exists }));
        } else {
          setKeyStatus((previous) => ({ ...previous, [provider]: exists }));
        }
      });
    }
    if (expandedTts === "mimo") {
      void credentialExists(MIMO_TTS_KEY_ACCOUNT).then(
        (exists) => alive && setHasTtsKey(exists),
      );
    }
    void getTtsCacheCount().then((n) => alive && setTtsCacheCount(n));
    return () => {
      alive = false;
    };
  }, [expandedLlm, expandedTts]);

  function update<K extends keyof AppConfig>(k: K, v: AppConfig[K]) {
    const next = { ...cfg, [k]: v };
    setCfg(next);
    saveConfig(next);
  }

  // Switching target language may change the level scale (CEFR ↔ HSK/JLPT/TOPIK). Keep the current level if
  // it's still valid in the new scale, otherwise reset to that scale's intermediate default.
  function setTargetLanguage(v: string) {
    const levels = levelsForLanguage(v);
    const level = levels.some((l) => l.value === cfg.level)
      ? cfg.level
      : (levels[2] ?? levels[0]).value;
    const next = { ...cfg, targetLanguage: v, level };
    setCfg(next);
    saveConfig(next);
  }

  // Change one provider's connection config (without affecting the others, and
  // not necessarily the currently active one).
  function updateProvider(
    type: ProviderType,
    patch: Partial<ProviderSettings>,
  ) {
    if (!patch.catalog) setLlmStatus(null);
    const next: AppConfig = {
      ...cfg,
      providers: {
        ...cfg.providers,
        [type]: { ...cfg.providers[type], ...patch },
      },
    };
    setCfg(next);
    saveConfig(next);
  }

  function selectModel(type: ProviderType, value: string) {
    if (value === CUSTOM_MODEL_VALUE) {
      setCustomModel((prev) => ({ ...prev, [type]: true }));
      return;
    }
    setCustomModel((prev) => ({ ...prev, [type]: false }));
    updateProvider(type, { model: value });
  }

  async function resetToPreset(type: ProviderType) {
    if (
      !(await confirm({
        title: t("settings.llm.restorePresetConfirmTitle", {
          provider: PROVIDER_PRESETS[type].shortLabel,
        }),
        description: t("settings.llm.restorePresetConfirmDesc"),
      }))
    )
      return;
    const p = PROVIDER_PRESETS[type];
    setCustomModel((prev) => ({ ...prev, [type]: false }));
    updateProvider(type, {
      baseUrl: p.baseUrl,
      model: p.model,
      contextTokens: undefined,
      jsonObjectFallback: undefined,
      customModels: undefined,
      catalog: undefined,
    });
  }

  async function saveKey(type: ProviderType) {
    const v = (keyInputs[type] ?? "").trim();
    if (!v) return;
    await setSecret(apiKeyAccount(type), v);
    if (loadConfig().providers[type].catalog)
      updateProvider(type, { catalog: undefined });
    setKeyInputs((prev) => ({ ...prev, [type]: "" }));
    setKeyStatus((prev) => ({ ...prev, [type]: true }));
    notifyCredentialsChanged();
    setLlmStatus({ type, text: t("settings.llm.keySaved") });
  }

  async function clearKey(type: ProviderType) {
    if (
      !(await confirm({
        title: t("settings.llm.clearKeyConfirmTitle", {
          provider: PROVIDER_PRESETS[type].shortLabel,
        }),
        description: t("settings.llm.clearKeyConfirmDesc"),
      }))
    )
      return;
    await deleteSecret(apiKeyAccount(type));
    if (loadConfig().providers[type].catalog)
      updateProvider(type, { catalog: undefined });
    setKeyStatus((prev) => ({ ...prev, [type]: false }));
    notifyCredentialsChanged();
    setLlmStatus({ type, text: t("settings.llm.keyCleared") });
  }

  function loginForProvider(type: ProviderType): Promise<void> {
    if (type === "claude-oauth") return loginAnthropic();
    if (type === "codex-oauth") return loginOpenAICodex();
    throw new Error(t("settings.llm.noSubscription"));
  }

  async function handleOauthLogin(type: ProviderType) {
    setLoggingIn(type);
    setLlmStatus(null);
    try {
      await loginForProvider(type);
      updateProvider(type, { catalog: undefined });
      setOauthStatus((prev) => ({ ...prev, [type]: true }));
      notifyCredentialsChanged();
      setLlmStatus({ type, text: t("settings.llm.loginSuccess") });
    } catch (e) {
      setLlmStatus({
        type,
        text: t("settings.llm.loginFailed", { error: errText(e) }),
      });
    } finally {
      setLoggingIn(null);
    }
  }

  async function handleOauthLogout(type: ProviderType) {
    if (
      !(await confirm({
        title: t("settings.llm.logoutConfirmTitle", {
          provider: PROVIDER_PRESETS[type].shortLabel,
        }),
        description: t("settings.llm.logoutConfirmDesc"),
      }))
    )
      return;
    await clearTokens(oauthAccount(type));
    updateProvider(type, { catalog: undefined });
    setOauthStatus((prev) => ({ ...prev, [type]: false }));
    notifyCredentialsChanged();
    setLlmStatus({ type, text: t("settings.llm.loggedOut") });
  }

  // Keep the provider test deliberately short: it verifies credentials,
  // model id, and the provider's JSON request shape without depending on a
  // long-lived streaming connection.
  async function testConnection(type: ProviderType) {
    if (testingLlm) return;
    const tested = loadConfig();
    setTestingLlm(type);
    setLlmStatus(null);
    try {
      const provider = await getProviderFor(type);
      if (!provider) {
        setLlmStatus({
          type,
          text: t(
            isCli(type) ? "setup.missing" : "settings.llm.testNoCredential",
          ),
        });
        return;
      }
      const gen = await withTimeout(
        provider.generate({
          messages: [
            { role: "user", content: "Reply with the single word: pong" },
          ],
          temperature: 0,
          maxTokens: 64,
        }),
        isCli(type) ? 95000 : LLM_TEST_TIMEOUT_MS,
        "Generate test",
      );
      const current = loadConfig();
      const entry = current.providers[type];
      if (
        entry.model !== tested.providers[type].model ||
        entry.baseUrl !== tested.providers[type].baseUrl
      )
        return;
      let text = t("settings.llm.testOk", {
        sample: gen.trim().slice(0, 40),
      });
      // A custom model id that just verified successfully gets saved to the list so it can be reselected later.
      const model = entry.model.trim();
      if (
        model &&
        !isOAuthProvider(type) &&
        !findModelOption(type, entry, model)
      ) {
        const next = {
          ...current,
          providers: {
            ...current.providers,
            [type]: {
              ...entry,
              customModels: [...(entry.customModels ?? []), model],
            },
          },
        };
        setCfg(next);
        saveConfig(next);
        setCustomModel((prev) => ({ ...prev, [type]: false }));
        text += ` ${t("settings.llm.modelAdded", { model })}`;
      }
      setLlmStatus({ type, text });
    } catch (e) {
      setLlmStatus({
        type,
        text: t("settings.llm.testFailed", { error: errText(e) }),
      });
    } finally {
      setTestingLlm(null);
    }
  }

  function updateTts<K extends keyof TtsConfig>(k: K, v: TtsConfig[K]) {
    const next = { ...ttsCfg, [k]: v };
    setTtsCfg(next);
    saveTtsConfig(next);
  }

  async function saveTtsKey() {
    if (!ttsKeyInput.trim()) return;
    await setSecret(MIMO_TTS_KEY_ACCOUNT, ttsKeyInput.trim());
    setTtsKeyInput("");
    setHasTtsKey(true);
    notifyCredentialsChanged();
    setTtsStatus({
      provider: "mimo",
      text: t("settings.tts.mimoKeySaved"),
    });
  }

  async function clearTtsKey() {
    if (
      !(await confirm({
        title: t("settings.tts.clearKeyConfirmTitle"),
        description: t("settings.tts.clearKeyConfirmDesc"),
      }))
    )
      return;
    await deleteSecret(MIMO_TTS_KEY_ACCOUNT);
    setHasTtsKey(false);
    notifyCredentialsChanged();
    setTtsStatus({ provider: "mimo", text: t("settings.tts.mimoKeyCleared") });
  }

  async function testTts(provider: TtsProvider) {
    setTestingTts(provider);
    setTtsStatus(null);
    try {
      let audio: ArrayBuffer;
      if (provider === "edge") {
        audio = await synthesizeEdge({
          text: "Hello, this is a test.",
          voice: resolveEdgeVoice(ttsCfg.edgeVoice, cfg.targetLanguage),
          rate: ttsCfg.edgeRate,
          pitch: ttsCfg.edgePitch,
        });
      } else {
        if (!(await credentialExists(MIMO_TTS_KEY_ACCOUNT))) {
          setTtsStatus({ provider, text: t("settings.tts.noMimoKey") });
          return;
        }
        audio = await synthesizeMimo({
          baseUrl: ttsCfg.baseUrl,
          model: ttsCfg.model,
          voice: resolveMimoVoice(ttsCfg.voice),
          stylePrompt: ttsCfg.stylePrompt,
          text: "Hello, this is a test.",
        });
      }
      await playSpeech(audio, `settings-tts-test:${provider}`);
      setTtsStatus({
        provider,
        text: t("settings.tts.ttsOk", { bytes: audio.byteLength }),
      });
    } catch (e) {
      setTtsStatus({
        provider,
        text: t("settings.tts.testFailed", { error: errText(e) }),
      });
    } finally {
      setTestingTts(null);
    }
  }

  async function handleClearTtsCache() {
    if (
      !(await confirm({
        title: t("settings.tts.clearCacheConfirmTitle"),
        description: t("settings.tts.clearCacheConfirmDesc", {
          n: ttsCacheCount ?? 0,
        }),
      }))
    )
      return;
    setClearingTtsCache(true);
    setCacheStatus(null);
    try {
      const removed = await clearTtsCache();
      setTtsCacheCount(0);
      setCacheStatus(t("settings.tts.cacheCleared", { n: removed }));
    } catch (e) {
      setCacheStatus(t("settings.tts.cacheClearFailed", { error: errText(e) }));
    } finally {
      setClearingTtsCache(false);
    }
  }

  function renderLlmCard(type: ProviderType) {
    const entry = cfg.providers[type];
    const preset = PROVIDER_PRESETS[type];
    const oauth = isOAuthProvider(type);
    const contextOverride = providerAllowsContextOverride(type);
    const known = oauth ? oauthStatus[type] : keyStatus[type];
    const signedIn = oauthStatus[type] === true;
    const hasKey = keyStatus[type] === true;
    const configured = known === true;
    const modelOptions = providerModels(type, entry);
    const selectedModel = modelOptions.find((m) => m.model === entry.model);
    const isCustom = !oauth && ((customModel[type] ?? false) || !selectedModel);
    const modelValue = isCustom
      ? CUSTOM_MODEL_VALUE
      : (selectedModel?.model ?? preset.model);
    const statusText = isLocalServer(type)
      ? t("setup.localServer")
      : isCli(type) && known !== undefined
        ? t(known ? "setup.installed" : "setup.unavailable")
        : known === undefined
          ? t("settings.llm.statusNotChecked")
          : oauth
            ? signedIn
              ? t("settings.llm.statusSignedIn")
              : t("settings.llm.statusSignedOut")
            : hasKey
              ? t("settings.llm.statusKeySaved")
              : t("settings.llm.statusKeyUnset");

    return (
      <ProviderCard
        key={type}
        icon={<ProviderBrandIcon type={type} />}
        title={preset.label}
        statusText={statusText}
        configured={configured}
        active={cfg.providerType === type}
        expanded={expandedLlm === type}
        onToggle={() => setExpandedLlm((prev) => (prev === type ? null : type))}
        onActivate={() => update("providerType", type)}
      >
        {type === "minimax-plan" && (
          <p className="text-ui-caption text-ui-muted">{t("setup.planKey")}</p>
        )}
        {!oauth && type !== "minimax-plan" && !isCli(type) && (
          <Field label={t(`settings.baseUrl.${type}`)}>
            <Input
              value={entry.baseUrl}
              onChange={(e) =>
                updateProvider(type, {
                  baseUrl: e.target.value,
                  catalog: undefined,
                })
              }
              placeholder={preset.baseUrl}
            />
          </Field>
        )}

        <ModelCatalog
          key={type + entry.baseUrl}
          type={type}
          entry={entry}
          saved={oauth ? signedIn : hasKey && !keyInputs[type]}
          onLoad={(catalog) => {
            if (entry.catalog?.join("\n") !== catalog.join("\n"))
              updateProvider(type, { catalog });
          }}
        />
        {type === "agy-cli" && (
          <p className="text-ui-caption text-ui-muted">
            {t("setup.agyHistory")}
          </p>
        )}
        {isLocalServer(type) && (
          <LocalModels
            key={entry.baseUrl}
            baseUrl={entry.baseUrl}
            onPick={(id) => selectModel(type, id)}
          />
        )}
        <Field label={t("settings.llm.model")}>
          <Select
            value={modelValue}
            onValueChange={(v) => selectModel(type, v)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {modelOptions.map((model) => (
                <SelectItem key={model.model} value={model.model}>
                  {providerModelLabel(type, model.model)}
                </SelectItem>
              ))}
              {!oauth && type !== "minimax-plan" && (
                <SelectItem value={CUSTOM_MODEL_VALUE}>
                  {t("settings.llm.customModelOption", {
                    label: preset.shortLabel,
                  })}
                </SelectItem>
              )}
            </SelectContent>
          </Select>
        </Field>

        {isCustom ? (
          <Field label={t("settings.llm.customModelId")}>
            <Input
              value={entry.model}
              onChange={(e) => {
                setCustomModel((prev) => ({ ...prev, [type]: true }));
                updateProvider(type, { model: e.target.value });
              }}
              placeholder={preset.model}
            />
          </Field>
        ) : (
          selectedModel && (
            <p className="-mt-3 break-all text-ui-caption text-ui-muted">
              {t("settings.llm.modelId", { id: selectedModel.model })}
            </p>
          )
        )}

        {contextOverride && (
          <Field label={t("settings.llm.contextWindow")}>
            <Input
              type="number"
              value={entry.contextTokens ?? ""}
              onChange={(e) => {
                const n = Number(e.target.value);
                updateProvider(type, {
                  contextTokens: e.target.value.trim() && n > 0 ? n : undefined,
                });
              }}
              placeholder={t("settings.llm.contextAuto", {
                n: inferContextLimit(entry.model).toLocaleString(),
              })}
            />
          </Field>
        )}

        {isOpenAIWireProvider(type) && (
          <div className="space-y-1.5">
            <ToggleField
              label={t("settings.llm.jsonObjectFallback")}
              checked={effectiveJsonObjectFallback(type, entry)}
              onChange={(v) => updateProvider(type, { jsonObjectFallback: v })}
            />
            <p className="text-ui-caption text-ui-muted">
              {t("settings.llm.jsonObjectFallbackHint")}
            </p>
          </div>
        )}

        {isCli(type) || isLocalServer(type) ? (
          <p className="text-ui-caption text-ui-muted">
            {t(
              isCli(type)
                ? hasKey
                  ? "setup.cliPrivacy"
                  : "setup.missing"
                : "setup.localHint",
            )}
          </p>
        ) : oauth ? (
          <div className="space-y-3">
            <ProviderActionStrip
              title={t("settings.llm.subscriptionLogin", {
                state: signedIn
                  ? t("settings.llm.stateSignedIn")
                  : t("settings.llm.stateSignedOut"),
              })}
            >
              <ProviderButtonGroup>
                <Button
                  size="sm"
                  variant={signedIn ? "ghost" : "default"}
                  className="h-7 rounded-sm px-2.5 text-ui-caption shadow-none"
                  onClick={() => void handleOauthLogin(type)}
                  disabled={loggingIn === type}
                >
                  {loggingIn !== type &&
                    (signedIn ? (
                      <RotateCcwIcon className="size-3.5" />
                    ) : (
                      <ExternalLinkIcon className="size-3.5" />
                    ))}
                  {loggingIn === type
                    ? t("settings.llm.waitingBrowser")
                    : signedIn
                      ? t("settings.llm.reLogin")
                      : t("settings.llm.loginWithBrowser")}
                </Button>
                {signedIn && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 rounded-sm px-2.5 text-ui-caption text-ui-muted hover:text-foreground"
                    onClick={() => void handleOauthLogout(type)}
                  >
                    <LogOutIcon className="size-3.5" />
                    {t("settings.llm.logout")}
                  </Button>
                )}
              </ProviderButtonGroup>
            </ProviderActionStrip>
            <span className="text-ui-caption leading-snug text-ui-muted">
              {t("settings.llm.subscriptionWarning")}
            </span>
          </div>
        ) : (
          <Field
            label={t("settings.llm.apiKeyLabel", {
              state: hasKey
                ? t("settings.llm.apiKeyStateSaved")
                : t("settings.llm.apiKeyStateUnset"),
            })}
          >
            <div className="flex flex-wrap items-end gap-2">
              <Input
                type="password"
                className="flex-1"
                value={keyInputs[type] ?? ""}
                onChange={(e) =>
                  setKeyInputs((prev) => ({ ...prev, [type]: e.target.value }))
                }
                placeholder={hasKey ? "••••••••" : keyPlaceholders[type]}
              />
              <Button
                onClick={() => void saveKey(type)}
                disabled={!(keyInputs[type] ?? "").trim()}
              >
                {t("settings.llm.saveKey")}
              </Button>
              {hasKey && (
                <Button variant="secondary" onClick={() => void clearKey(type)}>
                  {t("settings.llm.clear")}
                </Button>
              )}
            </div>
            <p className="mt-1.5 text-ui-caption leading-snug text-ui-muted">
              {t("settings.llm.keyStorageNote")}
            </p>
          </Field>
        )}

        <ProviderActionStrip
          description={llmStatus?.type === type ? llmStatus.text : undefined}
        >
          <ProviderButtonGroup>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 rounded-sm px-2.5 text-ui-caption"
              onClick={() => void testConnection(type)}
              disabled={testingLlm !== null}
            >
              <CheckIcon className="size-3.5" />
              {testingLlm === type
                ? t("settings.llm.testing")
                : t("settings.llm.testConnection")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 rounded-sm px-2.5 text-ui-caption text-ui-muted hover:text-foreground"
              onClick={() => void resetToPreset(type)}
            >
              <RotateCcwIcon className="size-3.5" />
              {t("settings.llm.restorePreset")}
            </Button>
          </ProviderButtonGroup>
        </ProviderActionStrip>
      </ProviderCard>
    );
  }

  return (
    <div className="flex h-full max-w-5xl flex-col overflow-y-auto px-6 pt-14 pb-6">
      <div
        className={cn(
          "w-full",
          section !== "conversation" && SETTINGS_CONTROL_STYLES,
        )}
      >
        {section === "general" && (
          <section className="space-y-10">
            <SettingsPageHeader
              title={t("settings.general.title")}
              description={t("settings.general.description")}
            />

            <div className="space-y-3">
              <SettingsGroupHeader
                title={t("settings.general.appearanceGroup")}
              />
              <div>
                <SettingRow label={t("settings.general.interfaceLanguage")}>
                  <LanguageSelect />
                </SettingRow>
                <SettingRow label={t("settings.general.theme")}>
                  <ThemeToggle />
                </SettingRow>
                <SettingRow label={t("settings.general.accent")}>
                  <AccentSelect />
                </SettingRow>
                {!isWindows() && <GlassToggle />}
              </div>
            </div>

            <div className="space-y-3">
              <SettingsGroupHeader
                title={t("settings.general.learningGroup")}
              />
              <div>
                <SettingRow label={t("settings.general.nativeLanguage")}>
                  <Select
                    value={cfg.nativeLanguage}
                    onValueChange={(v) => update("nativeLanguage", v)}
                  >
                    <SelectTrigger variant="ghost">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {NATIVE_LANGUAGES.map((l) => (
                        <SelectItem key={l.value} value={l.value}>
                          {biLabel(l.label, locale)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </SettingRow>
                <SettingRow label={t("settings.general.targetLanguage")}>
                  <Select
                    value={cfg.targetLanguage}
                    onValueChange={setTargetLanguage}
                  >
                    <SelectTrigger variant="ghost">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TARGET_LANGUAGES.map((l) => (
                        <SelectItem key={l.value} value={l.value}>
                          {biLabel(l.label, locale)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </SettingRow>
                <SettingRow label={t("settings.general.level")}>
                  <Select
                    value={cfg.level}
                    onValueChange={(v) => update("level", v)}
                  >
                    <SelectTrigger variant="ghost">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {levelsForLanguage(cfg.targetLanguage).map((l) => (
                        <SelectItem key={l.value} value={l.value}>
                          {biLabel(l.label, locale)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </SettingRow>
                <SettingRow label={t("settings.general.dailyGoal")}>
                  <Select
                    value={String(cfg.dailyGoal)}
                    onValueChange={(v) => update("dailyGoal", Number(v))}
                  >
                    <SelectTrigger variant="ghost">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[5, 10, 20, 30].map((n) => (
                        <SelectItem key={n} value={String(n)}>
                          {t("practiceStats.sentencesUnit", { n })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </SettingRow>
                <ToggleField
                  label={t("settings.general.autoBilingual")}
                  checked={cfg.autoBilingual}
                  onChange={(v) => update("autoBilingual", v)}
                />
                <ToggleField
                  label={t("settings.general.actionLabels")}
                  checked={cfg.actionLabels}
                  onChange={(v) => update("actionLabels", v)}
                />
                <ToggleField
                  label={t("settings.general.inputHintsAuto")}
                  checked={cfg.inputHintsAuto}
                  onChange={(v) => update("inputHintsAuto", v)}
                />
              </div>
            </div>

            <BackupSection />

            <ShortcutsEditor />
          </section>
        )}

        {section === "conversation" && (
          <ConversationSettings onOpenView={onOpenView} />
        )}

        {section === "llm" && (
          <section className="space-y-8">
            <SettingsPageHeader
              title={t("settings.llm.title")}
              description={t("settings.llm.description")}
            />

            <div className="flex flex-col">
              {PROVIDER_TYPES.map(renderLlmCard)}
            </div>
          </section>
        )}

        {section === "stt" && (
          <SttSettings targetLanguage={cfg.targetLanguage} />
        )}

        {section === "tts" && (
          <section className="space-y-8">
            <SettingsPageHeader
              title={t("settings.tts.title")}
              description={`${t("settings.tts.description")}${
                ttsCacheCount !== null
                  ? t("settings.tts.cacheCount", { n: ttsCacheCount })
                  : ""
              }`}
            />

            <div className="space-y-3">
              <SettingsGroupHeader title={t("settings.tts.playbackGroup")} />
              <div>
                <PreferenceRow
                  title={t("settings.tts.autoSpeak")}
                  description={t("settings.tts.autoSpeakHint")}
                >
                  <Switch
                    checked={ttsCfg.autoSpeak}
                    onCheckedChange={(v) => updateTts("autoSpeak", v)}
                    className="shrink-0"
                  />
                </PreferenceRow>
                <PreferenceRow
                  title={t("settings.tts.autoSpeakNatural")}
                  description={t("settings.tts.autoSpeakNaturalHint")}
                >
                  <Switch
                    checked={ttsCfg.autoSpeakNatural}
                    onCheckedChange={(v) => updateTts("autoSpeakNatural", v)}
                    className="shrink-0"
                  />
                </PreferenceRow>
                {ttsCfg.autoSpeak && ttsCfg.autoSpeakNatural && (
                  <PreferenceRow
                    title={t("settings.tts.autoSpeakInterval")}
                    description={t("settings.tts.autoSpeakIntervalHint")}
                  >
                    <Input
                      type="number"
                      min={0}
                      max={60}
                      step={0.5}
                      className="w-28 text-right"
                      value={ttsCfg.autoSpeakIntervalSeconds}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        updateTts(
                          "autoSpeakIntervalSeconds",
                          normalizeAutoSpeakIntervalSeconds(
                            raw ? Number(raw) : undefined,
                          ),
                        );
                      }}
                    />
                  </PreferenceRow>
                )}
              </div>
            </div>

            {!ttsSupportsLanguage(ttsCfg.ttsProvider, cfg.targetLanguage) && (
              <p className="m-0 rounded-md bg-warning/10 px-3 py-2 text-ui-caption leading-snug text-warning">
                {t("newChat.ttsLangWarning", { language: cfg.targetLanguage })}
              </p>
            )}

            <div className="space-y-3">
              <SettingsGroupHeader title={t("settings.tts.providersGroup")} />
              <div className="flex flex-col">
                <ProviderCard
                  title={t("settings.tts.mimoTitle")}
                  statusText={
                    hasTtsKey === undefined
                      ? t("settings.llm.statusNotChecked")
                      : hasTtsKey
                        ? t("settings.llm.statusKeySaved")
                        : t("settings.llm.statusKeyUnset")
                  }
                  configured={hasTtsKey === true}
                  active={ttsCfg.ttsProvider === "mimo"}
                  expanded={expandedTts === "mimo"}
                  onToggle={() =>
                    setExpandedTts((prev) => (prev === "mimo" ? null : "mimo"))
                  }
                  onActivate={() => updateTts("ttsProvider", "mimo")}
                >
                  <Field
                    label={t("settings.tts.mimoApiKeyLabel", {
                      state: hasTtsKey
                        ? t("settings.llm.apiKeyStateSaved")
                        : t("settings.llm.apiKeyStateUnset"),
                    })}
                  >
                    <div className="flex flex-wrap items-end gap-2">
                      <Input
                        type="password"
                        className="flex-1"
                        value={ttsKeyInput}
                        onChange={(e) => setTtsKeyInput(e.target.value)}
                        placeholder={
                          hasTtsKey
                            ? "••••••••"
                            : t("settings.tts.mimoKeyPlaceholder")
                        }
                      />
                      <Button
                        onClick={() => void saveTtsKey()}
                        disabled={!ttsKeyInput.trim()}
                      >
                        {t("settings.tts.saveKey")}
                      </Button>
                      {hasTtsKey && (
                        <Button
                          variant="secondary"
                          onClick={() => void clearTtsKey()}
                        >
                          {t("settings.tts.clear")}
                        </Button>
                      )}
                    </div>
                  </Field>

                  <Field label={t("settings.tts.stylePrompt")}>
                    <Textarea
                      className="min-h-18 resize-y leading-snug"
                      value={ttsCfg.stylePrompt}
                      onChange={(e) => updateTts("stylePrompt", e.target.value)}
                      rows={3}
                      placeholder={t("settings.tts.stylePromptPlaceholder")}
                    />
                  </Field>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={t("settings.tts.voice")}>
                      <Select
                        value={ttsCfg.voice}
                        onValueChange={(v) => updateTts("voice", v)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {MIMO_VOICES.map((v) => (
                            <SelectItem key={v.id} value={v.id}>
                              {v.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label={t("settings.tts.model")}>
                      <Input
                        value={ttsCfg.model}
                        onChange={(e) => updateTts("model", e.target.value)}
                      />
                    </Field>
                  </div>

                  <Field label={t("settings.tts.baseUrl")}>
                    <Input
                      value={ttsCfg.baseUrl}
                      onChange={(e) => updateTts("baseUrl", e.target.value)}
                    />
                  </Field>

                  <Button
                    variant="secondary"
                    onClick={() => void testTts("mimo")}
                    disabled={testingTts === "mimo"}
                  >
                    {testingTts === "mimo"
                      ? t("settings.tts.testing")
                      : t("settings.tts.testTts")}
                  </Button>
                  {ttsStatus?.provider === "mimo" && (
                    <p className="mt-2 break-words text-ui-body text-primary">
                      {ttsStatus.text}
                    </p>
                  )}
                </ProviderCard>

                <ProviderCard
                  title={t("settings.tts.edgeTitle")}
                  statusText={t("settings.tts.edgeStatus")}
                  configured
                  active={ttsCfg.ttsProvider === "edge"}
                  expanded={expandedTts === "edge"}
                  onToggle={() =>
                    setExpandedTts((prev) => (prev === "edge" ? null : "edge"))
                  }
                  onActivate={() => updateTts("ttsProvider", "edge")}
                >
                  <p className="text-ui-body leading-relaxed text-ui-muted">
                    {t("settings.tts.edgeDescription")}
                  </p>
                  <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                    <Field label={t("settings.tts.voice")}>
                      <Select
                        value={ttsCfg.edgeVoice}
                        onValueChange={(v) => updateTts("edgeVoice", v)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {EDGE_VOICES.map((v) => (
                            <SelectItem key={v.id} value={v.id}>
                              {v.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label={t("settings.tts.rate")}>
                      <Input
                        value={ttsCfg.edgeRate}
                        onChange={(e) => updateTts("edgeRate", e.target.value)}
                        placeholder="+0%"
                      />
                    </Field>
                    <Field label={t("settings.tts.pitch")}>
                      <Input
                        value={ttsCfg.edgePitch}
                        onChange={(e) => updateTts("edgePitch", e.target.value)}
                        placeholder="+0Hz"
                      />
                    </Field>
                  </div>

                  <Button
                    variant="secondary"
                    onClick={() => void testTts("edge")}
                    disabled={testingTts === "edge"}
                  >
                    {testingTts === "edge"
                      ? t("settings.tts.testing")
                      : t("settings.tts.testTts")}
                  </Button>
                  {ttsStatus?.provider === "edge" && (
                    <p className="mt-2 break-words text-ui-body text-primary">
                      {ttsStatus.text}
                    </p>
                  )}
                </ProviderCard>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="ghost"
                onClick={() => void handleClearTtsCache()}
                disabled={clearingTtsCache || ttsCacheCount === 0}
              >
                {clearingTtsCache
                  ? t("settings.tts.clearing")
                  : t("settings.tts.clearCache")}
              </Button>
              {cacheStatus && (
                <span className="break-words text-ui-body text-primary">
                  {cacheStatus}
                </span>
              )}
            </div>
          </section>
        )}

        {section === "commands" && <CommandsSettings />}
      </div>
    </div>
  );
}
