import {
  CheckCircle2Icon,
  ChevronRightIcon,
  RotateCcwIcon,
} from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { type Locale, UI_LOCALES, useTranslation } from "@/i18n";
import { isWindows } from "@/lib/platform";
import type { TutorAnalysis } from "../agents/schema";
import {
  type AppConfig,
  apiKeyAccount,
  buildProviderFor,
  findModelOption,
  isLocalServer,
  isOAuthProvider,
  loadConfig,
  oauthAccount,
  PROVIDER_PRESETS,
  PROVIDER_TYPES,
  type ProviderSettings,
  type ProviderType,
  providerConfigured,
  providerModelLabel,
  providerModels,
  saveConfig,
} from "../config";
import { credentialExists, setSecret } from "../keychain";
import { loginAnthropic } from "../oauth/anthropic";
import { loginOpenAICodex } from "../oauth/openai";
import { hasOAuthTokens } from "../oauth/store";
import { isCli } from "../providers/cli";
import { UserSentence } from "./InlineCorrection";
import { LocalModels, ModelCatalog } from "./LocalModels";
import {
  biLabel,
  levelsForLanguage,
  NATIVE_LANGUAGES,
  TARGET_LANGUAGES,
} from "./SettingsView";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Spinner } from "./ui/spinner";
import { WindowControls } from "./WindowControls";

const CUSTOM_MODEL_VALUE = "__custom_model__";
const LLM_TEST_TIMEOUT_MS = 20_000;
const CUSTOM_BASE_URL_PROVIDER: ProviderType = "openai";

// The offline sample renders through the same correction view as a real turn.
const SAMPLE_ANALYSIS: TutorAnalysis = {
  is_correct: false,
  corrected: "Could I get a latte, please?",
  natural: "",
  issues: [],
  highlight: null,
  mastery_updates: [],
  expression_gap: null,
};

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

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

const STEPS = ["sample", "languages", "connect"] as const;
// By position, so HSK, JLPT, TOPIK and CEFR ladders share one set.
const LEVEL_SUMMARIES = [
  "level1",
  "level2",
  "level3",
  "level4",
  "level5",
  "level6",
] as const;

// Keep the selection in memory until Finish. Skipping only saves languages and level.
export function OnboardingWizard({ onDone }: { onDone: () => void }) {
  const { t, locale, setLocale } = useTranslation();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [answer, setAnswer] = useState<"right" | "wrong" | null>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  // Installed CLIs and services with a stored key or login. Found is not tested.
  const [found, setFound] = useState<ProviderType[]>([]);
  useEffect(() => {
    let alive = true;
    void Promise.all(
      PROVIDER_TYPES.filter((type) => !isLocalServer(type)).map(async (type) =>
        (await providerConfigured(type).catch(() => false)) ? type : null,
      ),
    ).then((types) => {
      if (alive) setFound(types.filter((type) => type !== null));
    });
    return () => {
      alive = false;
    };
  }, []);
  /** The one connection whose form is open. */
  const [picked, setPicked] = useState<ProviderType | null>(null);
  const [cfg, setCfg] = useState(() => loadConfig());
  const providerType = cfg.providerType;
  const [keyInput, setKeyInput] = useState("");
  const [busy, setBusy] = useState<"test" | "login" | null>(null);
  const [verified, setVerified] = useState(false);
  const [hasSavedCredential, setHasSavedCredential] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [customModel, setCustomModel] = useState(false);

  function update<K extends "nativeLanguage" | "targetLanguage" | "level">(
    key: K,
    value: string,
  ) {
    const next =
      key === "targetLanguage"
        ? {
            ...cfg,
            targetLanguage: value,
            level: levelsForLanguage(value).some((l) => l.value === cfg.level)
              ? cfg.level
              : (levelsForLanguage(value)[2] ?? levelsForLanguage(value)[0])
                  .value,
          }
        : { ...cfg, [key]: value };
    setCfg(next);
  }

  function pickProvider(type: ProviderType) {
    if (picked === type) return;
    setPicked(type);
    setKeyInput("");
    const nextConfig = cfg;
    setCustomModel(
      !isOAuthProvider(type) &&
        !findModelOption(
          type,
          nextConfig.providers[type],
          nextConfig.providers[type].model,
        ),
    );
    setVerified(false);
    setStatus(null);
    setError(null);
    const next = { ...nextConfig, providerType: type };
    setCfg(next);
  }

  function updateProvider(patch: Partial<ProviderSettings>) {
    setVerified(false);
    setStatus(null);
    setError(null);
    const next: AppConfig = {
      ...cfg,
      providers: {
        ...cfg.providers,
        [providerType]: { ...cfg.providers[providerType], ...patch },
      },
    };
    setCfg(next);
  }

  function selectModel(value: string) {
    if (value === CUSTOM_MODEL_VALUE) {
      setCustomModel(true);
      setVerified(false);
      return;
    }
    setCustomModel(false);
    updateProvider({ model: value });
    if (isOAuthProvider(providerType) && hasSavedCredential) setVerified(true);
  }

  function resetProvider() {
    const preset = PROVIDER_PRESETS[providerType];
    setCustomModel(false);
    updateProvider({
      baseUrl: preset.baseUrl,
      model: preset.model,
      contextTokens: undefined,
      jsonObjectFallback: undefined,
      customModels: undefined,
      catalog: undefined,
    });
  }

  const addressChanged =
    cfg.providers[providerType].baseUrl.trim() !==
    loadConfig().providers[providerType].baseUrl.trim();
  useEffect(() => {
    let alive = true;
    setHasSavedCredential(false);
    if (addressChanged || !picked) return;
    void (async () => {
      if (isCli(providerType) || isLocalServer(providerType)) return;
      const credential = isOAuthProvider(providerType)
        ? await hasOAuthTokens(oauthAccount(providerType))
        : await credentialExists(apiKeyAccount(providerType));
      if (!alive) return;
      setHasSavedCredential(!!credential);
      if (credential && isOAuthProvider(providerType)) setVerified(true);
    })().catch(() => {
      if (alive) setHasSavedCredential(false);
    });
    return () => {
      alive = false;
    };
  }, [providerType, addressChanged, picked]);

  // Save the typed key (if any), then run a real round-trip through the provider.
  async function saveAndTest() {
    if (busy) return;
    setVerified(false);
    setBusy("test");
    setStatus(null);
    setError(null);
    try {
      if (
        !isCli(providerType) &&
        !isLocalServer(providerType) &&
        !isOAuthProvider(providerType) &&
        keyInput.trim()
      ) {
        // A saved key must stay paired with the endpoint the learner entered,
        // even if they leave the wizard after explicitly saving the key.
        const current = loadConfig();
        const endpoint = new URL(cfg.providers[providerType].baseUrl);
        if (
          !["http:", "https:"].includes(endpoint.protocol) ||
          endpoint.username ||
          endpoint.password
        )
          throw Error(t("setup.invalidUrl"));
        await setSecret(apiKeyAccount(providerType), keyInput.trim());
        if (addressChanged)
          saveConfig({
            ...current,
            providers: {
              ...current.providers,
              [providerType]: cfg.providers[providerType],
            },
          });
        setKeyInput("");
        setHasSavedCredential(true);
      }
      const provider = await buildProviderFor(cfg, providerType);
      if (!provider) {
        setError(
          t(isCli(providerType) ? "setup.missing" : "onboarding.noCredential"),
        );
        return;
      }
      const reply = await withTimeout(
        provider.generate({
          messages: [
            { role: "user", content: "Reply with the single word: pong" },
          ],
          temperature: 0,
          maxTokens: 64,
        }),
        isCli(providerType) ? 95000 : LLM_TEST_TIMEOUT_MS,
        "Generate test",
      );
      if (!reply.trim()) throw Error(t("setup.emptyReply"));
      const entry = cfg.providers[providerType];
      const model = entry.model.trim();
      if (
        model &&
        !isOAuthProvider(providerType) &&
        !findModelOption(providerType, entry, model)
      ) {
        updateProvider({
          customModels: [...(entry.customModels ?? []), model],
        });
        setCustomModel(false);
      }
      setVerified(true);
      setStatus(t("onboarding.testOk", { sample: reply.trim().slice(0, 40) }));
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  }

  async function oauthLogin() {
    if (busy) return;
    setBusy("login");
    setStatus(null);
    setError(null);
    try {
      if (providerType === "claude-oauth") await loginAnthropic();
      else await loginOpenAICodex();
      setHasSavedCredential(true);
      updateProvider({ catalog: undefined });
      setVerified(true);
      setStatus(t("onboarding.loginOk"));
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(null);
    }
  }

  const preset = PROVIDER_PRESETS[providerType];
  const oauth = isOAuthProvider(providerType);
  const entry = cfg.providers[providerType];
  const canEditBaseUrl =
    providerType === CUSTOM_BASE_URL_PROVIDER || isLocalServer(providerType);
  const modelOptions = providerModels(providerType, entry);
  const selectedModel = modelOptions.find((m) => m.model === entry.model);
  const modelValue =
    !oauth && (customModel || !selectedModel)
      ? CUSTOM_MODEL_VALUE
      : (selectedModel?.model ?? preset.model);
  const cli = isCli(providerType);
  const local = isLocalServer(providerType);
  const form = (
    <div className="flex flex-col gap-4 rounded-xl border p-4">
      {providerType === "minimax-plan" && (
        <p className="text-ui-caption text-ui-muted">{t("setup.planKey")}</p>
      )}
      {(cli || oauth || local) && (
        <p className="text-ui-caption text-ui-muted">
          {t(
            oauth
              ? "settings.llm.subscriptionWarning"
              : local
                ? "setup.localHint"
                : found.includes(providerType)
                  ? "setup.cliPrivacy"
                  : "setup.missing",
          )}
          {providerType === "agy-cli" && ` ${t("setup.agyHistory")}`}
        </p>
      )}
      {canEditBaseUrl && (
        <FormField label={t(`settings.baseUrl.${providerType}`)}>
          <Input
            value={entry.baseUrl}
            onChange={(e) =>
              updateProvider({ baseUrl: e.target.value, catalog: undefined })
            }
            placeholder={preset.baseUrl}
          />
        </FormField>
      )}
      {addressChanged && providerType === "openai" && (
        <p role="status" className="text-ui-caption text-ui-muted">
          {t("setup.changedAddress")}
        </p>
      )}
      {!cli && !local && !oauth && (
        <FormField label="API key">
          <Input
            type="password"
            value={keyInput}
            onChange={(e) => {
              setKeyInput(e.target.value);
              setVerified(false);
            }}
            placeholder={
              hasSavedCredential
                ? t("onboarding.savedCredentialFound")
                : t("onboarding.keyPlaceholder", {
                    provider: preset.shortLabel,
                  })
            }
          />
          <p className="text-ui-caption leading-snug text-ui-muted">
            {t("settings.llm.keyStorageNote")}
          </p>
        </FormField>
      )}
      {local && (
        <LocalModels
          key={entry.baseUrl}
          baseUrl={entry.baseUrl}
          onPick={selectModel}
        />
      )}
      {/* The preset model works; changing it can wait. */}
      <details className="group" key={providerType} open={local || undefined}>
        <summary className="flex cursor-pointer items-center gap-1 text-ui-body text-ui-muted">
          <ChevronRightIcon className="size-4 transition-transform group-open:rotate-90" />
          {t("settings.llm.model")}
          <span className="truncate text-foreground">
            {providerModelLabel(providerType, entry.model)}
          </span>
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <Select value={modelValue} onValueChange={selectModel}>
            <SelectTrigger
              className="w-full"
              aria-label={t("settings.llm.model")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {modelOptions.map((model) => (
                <SelectItem key={model.model} value={model.model}>
                  {providerModelLabel(providerType, model.model)}
                </SelectItem>
              ))}
              {!oauth && providerType !== "minimax-plan" && (
                <SelectItem value={CUSTOM_MODEL_VALUE}>
                  {t("settings.llm.customModelOption", {
                    label: preset.shortLabel,
                  })}
                </SelectItem>
              )}
            </SelectContent>
          </Select>
          {!oauth && (customModel || !selectedModel) && (
            <FormField label={t("settings.llm.customModelId")}>
              <Input
                value={entry.model}
                onChange={(e) => {
                  setCustomModel(true);
                  updateProvider({ model: e.target.value });
                }}
                placeholder={preset.model}
              />
            </FormField>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <ModelCatalog
              key={providerType + entry.baseUrl}
              type={providerType}
              entry={entry}
              saved={hasSavedCredential && !keyInput && !addressChanged}
              onLoad={(catalog) => {
                setCfg((prev) => ({
                  ...prev,
                  providers: {
                    ...prev.providers,
                    [providerType]: {
                      ...prev.providers[providerType],
                      catalog,
                    },
                  },
                }));
              }}
            />
            <Button
              type="button"
              variant="ghost"
              className="ml-auto text-ui-muted"
              onClick={resetProvider}
            >
              <RotateCcwIcon className="size-4" />
              {t("settings.llm.restorePreset")}
            </Button>
          </div>
        </div>
      </details>
      <Button
        className="w-full"
        onClick={() => void (oauth ? oauthLogin() : saveAndTest())}
        disabled={
          cli
            ? !found.includes(providerType)
            : !local &&
              !oauth &&
              !keyInput.trim() &&
              (addressChanged || (!hasSavedCredential && !verified))
        }
      >
        {busy ? (
          <Spinner />
        ) : (
          t(
            oauth
              ? "settings.llm.loginWithBrowser"
              : keyInput.trim()
                ? "onboarding.saveAndTest"
                : "settings.llm.testConnection",
          )
        )}
      </Button>
      {status && (
        <p
          role="status"
          className="flex items-center gap-1.5 text-ui-body text-success-text"
        >
          <CheckCircle2Icon className="size-4 shrink-0" />
          <span className="min-w-0 break-words">{status}</span>
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="break-words text-ui-body text-destructive-text"
        >
          {error}
        </p>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[200] overflow-y-auto bg-background"
      data-app-portal-root
    >
      {/* Onboarding keeps a window-drag strip while the main chrome is covered;
          dragging comes from the app-region CSS on this attribute. */}
      <div className="fixed inset-x-0 top-0 h-10" data-drag-region />
      {isWindows() && <WindowControls />}
      <fieldset disabled={!!busy} className="contents">
        <div className="welcome-body">
          <div className="flex items-center gap-2 text-ui-body font-semibold">
            <img src="/icon.png" className="size-8" alt="" />
            Converloop
            <Select
              value={locale}
              onValueChange={(v) => setLocale(v as Locale)}
            >
              <SelectTrigger
                variant="ghost"
                aria-label={t("settings.general.interfaceLanguage")}
                className="ml-auto font-normal text-ui-muted"
              >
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
          </div>
          <header>
            <h1 className="text-2xl font-semibold tracking-tight">
              {t(`setup.${STEPS[step]}`)}
            </h1>
            <p className="mt-2 text-ui-body text-ui-muted">
              {t(
                step === 0
                  ? "setup.offlineHint"
                  : step === 1
                    ? "setup.langHint"
                    : "setup.privacy",
              )}
            </p>
          </header>
          <div className="welcome-step">
            {step === 0 ? (
              <div
                className="flex flex-col gap-5 text-ui-chat"
                aria-live="polite"
              >
                <div>
                  <p className="text-ui-caption text-ui-muted">
                    {t("setup.partner")}
                  </p>
                  <p lang="en">Hi! What can I get for you?</p>
                </div>
                {answer ? (
                  <>
                    <div className="flex flex-col items-end gap-1.5">
                      <p className="user-bubble px-3.5 py-2.5" lang="en">
                        <UserSentence
                          text={
                            answer === "right"
                              ? SAMPLE_ANALYSIS.corrected
                              : "Could I get latte, please?"
                          }
                          analysis={answer === "wrong" ? SAMPLE_ANALYSIS : null}
                        />
                      </p>
                      <p className="text-ui-body text-ui-muted">
                        {t(answer === "right" ? "setup.right" : "setup.wrong")}
                      </p>
                    </div>
                    <p lang="en">Sure! What size would you like?</p>
                    <Button
                      type="button"
                      variant="ghost"
                      className="-ml-2.5 w-fit text-ui-muted"
                      onClick={() => setAnswer(null)}
                    >
                      <RotateCcwIcon className="size-4" />
                      {t("setup.again")}
                    </Button>
                  </>
                ) : (
                  <div className="mt-auto flex flex-col gap-2">
                    <p className="text-ui-body text-ui-muted">
                      {t("setup.ask")}
                    </p>
                    {(["wrong", "right"] as const).map((key) => (
                      <button
                        type="button"
                        lang="en"
                        className="welcome-choice"
                        key={key}
                        onClick={() => {
                          setAnswer(key);
                          nextButton.current?.focus({ preventScroll: true });
                        }}
                      >
                        {key === "right"
                          ? SAMPLE_ANALYSIS.corrected
                          : "Could I get latte, please?"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : step === 1 ? (
              <div>
                <Row label={t("settings.general.nativeLanguage")}>
                  <LanguageSelect
                    label={t("settings.general.nativeLanguage")}
                    options={NATIVE_LANGUAGES}
                    value={cfg.nativeLanguage}
                    onChange={(v) => update("nativeLanguage", v)}
                  />
                </Row>
                <Row label={t("settings.general.targetLanguage")}>
                  <LanguageSelect
                    label={t("settings.general.targetLanguage")}
                    options={TARGET_LANGUAGES}
                    value={cfg.targetLanguage}
                    onChange={(v) => update("targetLanguage", v)}
                  />
                </Row>
                <fieldset className="mt-5">
                  <legend className="mb-2 text-ui-body">
                    {t("settings.general.level")}
                  </legend>
                  {levelsForLanguage(cfg.targetLanguage).map((l, i) => (
                    <label key={l.value} className="welcome-level">
                      <input
                        type="radio"
                        name="level"
                        className="sr-only"
                        checked={cfg.level === l.value}
                        onChange={() => update("level", l.value)}
                      />
                      <span className="w-32 shrink-0 font-medium">
                        {biLabel(l.label, locale)}
                      </span>
                      <span className="text-ui-muted">
                        {t(`setup.${LEVEL_SUMMARIES[i]}`)}
                      </span>
                    </label>
                  ))}
                </fieldset>
              </div>
            ) : (
              <div className="flex flex-col gap-6" inert={busy !== null}>
                {(
                  [
                    ["setup.detected", found.filter(isCli)],
                    ["setup.saved", found.filter((type) => !isCli(type))],
                  ] as const
                ).map(
                  ([label, types]) =>
                    !!types.length && (
                      <section key={label} className="flex flex-col gap-2">
                        <h2 className="text-ui-caption text-ui-muted">
                          {t(label)}
                        </h2>
                        {types.map((type) => (
                          <Fragment key={type}>
                            <button
                              type="button"
                              className="welcome-choice flex items-center justify-between gap-3"
                              aria-expanded={picked === type}
                              onClick={() => pickProvider(type)}
                            >
                              {PROVIDER_PRESETS[type].label}
                              <span className="text-ui-caption text-ui-muted">
                                {t(
                                  picked === type && verified
                                    ? "newChat.providerConnected"
                                    : "setup.untested",
                                )}
                              </span>
                            </button>
                            {picked === type && form}
                          </Fragment>
                        ))}
                      </section>
                    ),
                )}
                <section className="flex flex-col gap-2">
                  <h2 className="text-ui-caption text-ui-muted">
                    {t(found.length ? "setup.others" : "onboarding.provider")}
                  </h2>
                  <Select
                    value={picked && !found.includes(picked) ? picked : ""}
                    onValueChange={(v) => v && pickProvider(v as ProviderType)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={t("setup.choose")} />
                    </SelectTrigger>
                    <SelectContent>
                      {PROVIDER_TYPES.filter(
                        (type) => !found.includes(type),
                      ).map((type) => (
                        <SelectItem key={type} value={type}>
                          {PROVIDER_PRESETS[type].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {picked && !found.includes(picked) && form}
                </section>
              </div>
            )}
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              className="-ml-4 w-fit text-ui-muted"
              onClick={() => {
                saveConfig({
                  ...loadConfig(),
                  level: cfg.level,
                  nativeLanguage: cfg.nativeLanguage,
                  targetLanguage: cfg.targetLanguage,
                });
                onDone();
              }}
            >
              {t("onboarding.skip")}
            </Button>
            <ol className="welcome-progress">
              {STEPS.map((name, i) => (
                <li key={name} aria-current={step === i ? "step" : undefined}>
                  <span className="sr-only">{t(`setup.${name}`)}</span>
                </li>
              ))}
            </ol>
            <div className="flex items-center justify-end gap-2">
              {step > 0 && (
                <Button
                  variant="ghost"
                  onClick={() => setStep(step === 2 ? 1 : 0)}
                >
                  {t("common.back")}
                </Button>
              )}
              {step !== 2 ? (
                <Button
                  ref={nextButton}
                  onClick={() => setStep(step === 0 ? 1 : 2)}
                >
                  {t("onboarding.next")}
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    saveConfig({
                      ...cfg,
                      providers: {
                        ...loadConfig().providers,
                        [providerType]: entry,
                      },
                    });
                    onDone();
                  }}
                  disabled={!verified || busy !== null}
                >
                  {t("onboarding.finish")}
                </Button>
              )}
            </div>
          </div>
        </div>
      </fieldset>
    </div>
  );
}

function LanguageSelect({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: typeof NATIVE_LANGUAGES;
  value: string;
  onChange: (value: string) => void;
}) {
  const { locale } = useTranslation();
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        variant="ghost"
        aria-label={label}
        className="min-w-48 justify-end"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((l) => (
          <SelectItem key={l.value} value={l.value}>
            {biLabel(l.label, locale)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// Same divider-row look as the settings page (label left, control right).
function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/70 py-3 last:border-0">
      <span className="shrink-0 text-ui-body">{label}</span>
      <div className="flex min-w-0 justify-end">{children}</div>
    </div>
  );
}

function FormField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-ui-meta font-medium text-ui-muted">{label}</span>
      {children}
    </div>
  );
}
