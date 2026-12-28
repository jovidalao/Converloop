import { BotIcon, MicIcon, TriangleAlertIcon, Volume2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { type MessageKey, useTranslation } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  activeProvider,
  apiKeyAccount,
  isLocalServer,
  isOAuthProvider,
  oauthAccount,
  providerModelLabel,
  useConfig,
} from "../config";
import { credentialExists } from "../keychain";
import { hasOAuthTokens } from "../oauth/store";
import { cliInstalled, isCli } from "../providers/cli";
import {
  type CloudSttProvider,
  loadSttConfig,
  STT_CONFIG_CHANGED_EVENT,
  type SttProvider,
  sttKeyAccount,
  sttSupportsLanguage,
} from "../stt/config";
import { type LocalSttEngine, localAsrModelStatus } from "../stt/local";
import {
  EDGE_AUTO_VOICE,
  EDGE_VOICES,
  loadTtsConfig,
  MIMO_TTS_KEY_ACCOUNT,
  MIMO_VOICES,
  TTS_CONFIG_CHANGED_EVENT,
  ttsSupportsLanguage,
} from "../tts/config";

// Clickable provider summary shown at the top of the start pages (new chat, training center, listening): which
// LLM / TTS / STT providers a turn would use right now, read from the same stores as settings; each item opens its
// corresponding settings section. Pass `kinds` to show only the services a page actually uses (e.g. listening is
// TTS-only). ChatView stays mounted (hidden) while settings is open, so the TTS/STT values are re-read on the
// config-changed events instead of only at mount; the LLM part is already reactive via useConfig.

export type ProviderKind = "llm" | "tts" | "stt";
type ConnectionState = "connected" | "missing" | "checking";
export const CREDENTIALS_CHANGED_EVENT = "lang-agent:credentials-changed";

const STT_NAME_KEYS: Record<SttProvider, MessageKey> = {
  soniox: "newChat.sttSoniox",
  openai: "newChat.sttOpenai",
  parakeet: "newChat.sttParakeet",
  qwen3: "newChat.sttQwen3",
};

// Voice labels read "Emma (English · Multilingual Female)"; the status line only has
// room for the given name. Unknown ids (hand-edited config) fall back to the raw id.
function voiceShortLabel(
  voices: { id: string; label: string }[],
  id: string,
): string {
  const label = voices.find((v) => v.id === id)?.label ?? id;
  const paren = label.indexOf(" (");
  return paren === -1 ? label : label.slice(0, paren);
}

export function ProviderStatus({
  onOpen,
  kinds,
}: {
  /** Open the settings section for a provider kind (omit to render a static, non-clickable summary). */
  onOpen?: (kind: ProviderKind) => void;
  /** Restrict the summary to these provider kinds (default: show LLM + TTS + STT). */
  kinds?: ProviderKind[];
}) {
  const { t } = useTranslation();
  const config = useConfig();
  const [tts, setTts] = useState(loadTtsConfig);
  const [stt, setStt] = useState(loadSttConfig);
  const [connections, setConnections] = useState<
    Record<ProviderKind, ConnectionState>
  >({ llm: "checking", tts: "checking", stt: "checking" });
  const [credentialTick, setCredentialTick] = useState(0);

  useEffect(() => {
    const syncTts = () => setTts(loadTtsConfig());
    const syncStt = () => setStt(loadSttConfig());
    const syncAll = () => {
      syncTts();
      syncStt();
    };
    window.addEventListener(TTS_CONFIG_CHANGED_EVENT, syncTts);
    window.addEventListener(STT_CONFIG_CHANGED_EVENT, syncStt);
    window.addEventListener("storage", syncAll);
    window.addEventListener(CREDENTIALS_CHANGED_EVENT, syncAll);
    window.addEventListener("focus", syncAll);
    return () => {
      window.removeEventListener(TTS_CONFIG_CHANGED_EVENT, syncTts);
      window.removeEventListener(STT_CONFIG_CHANGED_EVENT, syncStt);
      window.removeEventListener("storage", syncAll);
      window.removeEventListener(CREDENTIALS_CHANGED_EVENT, syncAll);
      window.removeEventListener("focus", syncAll);
    };
  }, []);

  useEffect(() => {
    const refreshCredentials = () => setCredentialTick((n) => n + 1);
    window.addEventListener(CREDENTIALS_CHANGED_EVENT, refreshCredentials);
    window.addEventListener("focus", refreshCredentials);
    return () => {
      window.removeEventListener(CREDENTIALS_CHANGED_EVENT, refreshCredentials);
      window.removeEventListener("focus", refreshCredentials);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const refreshId = credentialTick;
    setConnections({
      llm: "checking",
      tts: tts.ttsProvider === "edge" ? "connected" : "checking",
      stt: stt.sttProvider === null ? "missing" : "checking",
    });
    void (async () => {
      const [llmConnected, ttsConnected, sttConnected] = await Promise.all([
        isCli(config.providerType)
          ? cliInstalled(config.providerType)
          : isLocalServer(config.providerType)
            ? Promise.resolve(true)
            : isOAuthProvider(config.providerType)
              ? hasOAuthTokens(oauthAccount(config.providerType))
              : credentialExists(apiKeyAccount(config.providerType)),
        tts.ttsProvider === "edge"
          ? Promise.resolve(true)
          : credentialExists(MIMO_TTS_KEY_ACCOUNT),
        stt.sttProvider === null
          ? Promise.resolve(false)
          : stt.sttProvider === "soniox" || stt.sttProvider === "openai"
            ? credentialExists(
                sttKeyAccount(stt.sttProvider as CloudSttProvider),
              )
            : localAsrModelStatus(stt.sttProvider as LocalSttEngine).catch(
                () => false,
              ),
      ]);
      if (!alive || refreshId !== credentialTick) return;
      setConnections({
        llm: llmConnected ? "connected" : "missing",
        tts: ttsConnected ? "connected" : "missing",
        stt: sttConnected ? "connected" : "missing",
      });
    })().catch(() => {
      if (!alive) return;
      setConnections({
        llm: "missing",
        tts: tts.ttsProvider === "edge" ? "connected" : "missing",
        stt: stt.sttProvider === null ? "missing" : "missing",
      });
    });
    return () => {
      alive = false;
    };
  }, [config.providerType, credentialTick, stt.sttProvider, tts.ttsProvider]);

  const ttsValue =
    tts.ttsProvider === "edge"
      ? `${t("newChat.ttsEdge")} · ${tts.edgeVoice === EDGE_AUTO_VOICE ? t("book.auto") : voiceShortLabel(EDGE_VOICES, tts.edgeVoice)}`
      : `${t("newChat.ttsMimo")} · ${voiceShortLabel(MIMO_VOICES, tts.voice)}`;
  const sttValue =
    stt.sttProvider === null
      ? t("newChat.providerNotSet")
      : stt.sttProvider === "soniox"
        ? `${t("newChat.sttSoniox")} · ${stt.sonioxModel}`
        : stt.sttProvider === "openai"
          ? `${t("newChat.sttOpenai")} · ${stt.model}`
          : `${t(STT_NAME_KEYS[stt.sttProvider])} · ${t("newChat.providerLocal")}`;

  // Warn when the chosen voice/recognizer can't handle the language being learned (e.g. MiMo on Japanese,
  // Parakeet on Chinese). The cloud STT engines auto-detect any language, so they never warn.
  const ttsWarn = !ttsSupportsLanguage(tts.ttsProvider, config.targetLanguage)
    ? t("newChat.ttsLangWarning", { language: config.targetLanguage })
    : undefined;
  const sttWarn =
    stt.sttProvider &&
    !sttSupportsLanguage(stt.sttProvider, config.targetLanguage)
      ? t("newChat.sttLangWarning", { language: config.targetLanguage })
      : undefined;

  const items = [
    {
      icon: BotIcon,
      label: t("newChat.providerLlm"),
      value: providerModelLabel(
        config.providerType,
        activeProvider(config).model,
      ),
      unset: connections.llm === "missing",
      warn: undefined as string | undefined,
      kind: "llm" as const,
    },
    {
      icon: Volume2Icon,
      label: t("newChat.providerTts"),
      value: ttsValue,
      unset: connections.tts === "missing",
      warn: ttsWarn,
      kind: "tts" as const,
    },
    {
      icon: MicIcon,
      label: t("newChat.providerStt"),
      value: sttValue,
      unset: stt.sttProvider === null || connections.stt === "missing",
      warn: sttWarn,
      kind: "stt" as const,
    },
  ];

  const shown = kinds ? items.filter((it) => kinds.includes(it.kind)) : items;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ui-caption text-ui-muted">
      {shown.map(({ icon: Icon, label, value, unset, warn, kind }) => {
        const connection = connections[kind];
        const connectionText =
          connection === "checking"
            ? t("newChat.providerChecking")
            : unset
              ? t("newChat.providerDisconnected")
              : t("newChat.providerConnected");
        const hint =
          kind === "llm" && isLocalServer(config.providerType)
            ? t("setup.localServer")
            : kind === "llm" &&
                isCli(config.providerType) &&
                connection !== "checking"
              ? t(unset ? "setup.unavailable" : "setup.installed")
              : connectionText;
        const title = [warn, hint, value].filter(Boolean).join(" · ");
        const body = (
          <>
            <Icon className="size-3.5 shrink-0" />
            <span className="shrink-0">{label}</span>
            <span
              className={cn(
                "truncate",
                !unset && "font-medium text-foreground",
              )}
            >
              {value}
            </span>
            {(warn || unset) && (
              <TriangleAlertIcon className="size-3.5 shrink-0 text-warning" />
            )}
          </>
        );
        return onOpen ? (
          <button
            key={label}
            type="button"
            onClick={() => onOpen(kind)}
            title={title}
            className="-mx-1.5 flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-accent hover:text-foreground"
          >
            {body}
          </button>
        ) : (
          <span
            key={label}
            className="flex min-w-0 items-center gap-1.5"
            title={title}
          >
            {body}
          </span>
        );
      })}
    </div>
  );
}
