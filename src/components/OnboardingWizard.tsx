import { CheckCircle2Icon, RotateCcwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { type Locale, UI_LOCALES, useTranslation } from "@/i18n";
import { isWindows } from "@/lib/platform";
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
  providerModelLabel,
  providerModels,
  saveConfig,
} from "../config";
import { credentialExists, setSecret } from "../keychain";
import { loginAnthropic } from "../oauth/anthropic";
import { loginOpenAICodex } from "../oauth/openai";
import { hasOAuthTokens } from "../oauth/store";
import { cliInstalled, isCli } from "../providers/cli";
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

// Keep the selection in memory until Finish. Skipping only saves languages and level.
export function OnboardingWizard({ onDone }: { onDone: () => void }) {
  const { t, locale, setLocale } = useTranslation();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [answer, setAnswer] = useState<"right" | "wrong" | null>(null);
  const [installed, setInstalled] = useState<ProviderType[]>([]);
  useEffect(() => {
    let alive = true;
    void Promise.all(
      PROVIDER_TYPES.filter(isCli).map(async (type) =>
        (await cliInstalled(type)) ? type : null,
      ),
    ).then((found) => {
      if (alive) setInstalled(found.filter((type) => type !== null));
    });
    return () => {
      alive = false;
    };
  }, []);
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
    if (addressChanged || step !== 2) return;
    void (async () => {
      if (isCli(providerType) || isLocalServer(providerType)) return;
      const credential = isOAuthProvider(providerType)
        ? await hasOAuthTokens(oauthAccount(providerType))
        : await credentialExists(apiKeyAccount(providerType));
      if (!alive) return;
      setHasSavedCredential(!!credential);
      if (credential && isOAuthProvider(providerType)) setVerified(true);
      if (credential && !keyInput.trim()) {
        setStatus(t("onboarding.savedCredentialFound"));
      }
    })().catch(() => {
      if (alive) setHasSavedCredential(false);
    });
    return () => {
      alive = false;
    };
  }, [providerType, keyInput, t, addressChanged, step]);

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
  const levelOptions = levelsForLanguage(cfg.targetLanguage);

  return (
    <div
      className="fixed inset-0 z-[200] overflow-y-auto bg-background"
      data-app-portal-root
    >
      {/* Onboarding keeps a window-drag strip while the main chrome is covered;
          dragging comes from the app-region CSS on this attribute. */}
      <div className="fixed inset-x-0 top-0 h-10" data-drag-region />
      {isWindows() && <WindowControls />}
      <div className="welcome-layout">
        <aside className="welcome-side">
          <div className="flex items-center gap-2 text-lg font-semibold">
            <img src="/icon.png" className="size-10" alt="" />
            Converloop
          </div>
          <ol className="flex flex-col gap-4">
            {(["sample", "languages", "connect"] as const).map((label, i) => (
              <li key={label} aria-current={step === i ? "step" : undefined}>
                <span>{i < step ? "✓" : i + 1}</span>
                {t(`setup.${label}`)}
              </li>
            ))}
          </ol>
          <Select value={locale} onValueChange={(v) => setLocale(v as Locale)}>
            <SelectTrigger
              aria-label={t("settings.general.interfaceLanguage")}
              className="w-full"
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
        </aside>
        <fieldset disabled={!!busy} className="welcome-body">
          <header>
            <h1 className="text-2xl font-semibold tracking-tight">
              {t(
                step === 0
                  ? "setup.sample"
                  : step === 1
                    ? "setup.languages"
                    : "setup.connect",
              )}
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
          {step === 0 ? (
            <div className="flex flex-col gap-4">
              <div className="welcome-dialogue">
                <span aria-hidden className="text-3xl">
                  ☕️
                </span>
                <div>
                  <strong>{t("setup.partner")}</strong>
                  <p lang="en">Hi! What can I get for you?</p>
                </div>
              </div>
              <p>{t("setup.ask")}</p>
              {(["wrong", "right"] as const).map((key) => (
                <button
                  type="button"
                  lang="en"
                  className="welcome-answer"
                  key={key}
                  aria-pressed={answer === key}
                  data-answer={answer === key ? key : undefined}
                  onClick={() => setAnswer(key)}
                >
                  {key === "right"
                    ? "Could I get a latte, please?"
                    : "Could I get latte, please?"}
                </button>
              ))}
              <div aria-live="polite" className="min-h-12 text-ui-body">
                {answer &&
                  t(answer === "right" ? "setup.right" : "setup.wrong")}
              </div>
            </div>
          ) : step === 1 ? (
            <div>
              <Row label={t("settings.general.nativeLanguage")}>
                <Select
                  value={cfg.nativeLanguage}
                  onValueChange={(v) => update("nativeLanguage", v)}
                >
                  <SelectTrigger
                    variant="ghost"
                    className="min-w-48 justify-end"
                  >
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
              </Row>
              <Row label={t("settings.general.targetLanguage")}>
                <Select
                  value={cfg.targetLanguage}
                  onValueChange={(v) => update("targetLanguage", v)}
                >
                  <SelectTrigger
                    variant="ghost"
                    className="min-w-48 justify-end"
                  >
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
              </Row>
              <Row label={t("settings.general.level")}>
                <Select
                  value={cfg.level}
                  onValueChange={(v) => update("level", v)}
                >
                  <SelectTrigger
                    variant="ghost"
                    className="min-w-48 justify-end"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {levelOptions.map((l) => (
                      <SelectItem key={l.value} value={l.value}>
                        {biLabel(l.label, locale)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Row>
            </div>
          ) : (
            <div className="flex flex-col gap-4" inert={busy !== null}>
              {!!installed.length && (
                <div>
                  <p className="mb-2 text-ui-caption text-ui-muted">
                    {t("setup.detected")}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {installed.map((type) => (
                      <Button
                        key={type}
                        variant={providerType === type ? "default" : "outline"}
                        onClick={() => pickProvider(type)}
                      >
                        {PROVIDER_PRESETS[type].label}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              <FormField label={t("onboarding.provider")}>
                <Select
                  value={providerType}
                  onValueChange={(v) => pickProvider(v as ProviderType)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROVIDER_TYPES.map((type) => (
                      <SelectItem key={type} value={type}>
                        {PROVIDER_PRESETS[type].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>

              {providerType === "minimax-plan" && (
                <p className="text-ui-caption text-ui-muted">
                  {t("setup.planKey")}
                </p>
              )}
              {canEditBaseUrl && (
                <FormField label={t(`settings.baseUrl.${providerType}`)}>
                  <Input
                    value={entry.baseUrl}
                    onChange={(e) =>
                      updateProvider({
                        baseUrl: e.target.value,
                        catalog: undefined,
                      })
                    }
                    placeholder={preset.baseUrl}
                  />
                </FormField>
              )}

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
              {providerType === "agy-cli" && (
                <p className="text-ui-caption text-ui-muted">
                  {t("setup.agyHistory")}
                </p>
              )}
              {isLocalServer(providerType) && (
                <LocalModels
                  key={entry.baseUrl}
                  baseUrl={entry.baseUrl}
                  onPick={selectModel}
                />
              )}
              <FormField label={t("settings.llm.model")}>
                <Select value={modelValue} onValueChange={selectModel}>
                  <SelectTrigger className="w-full">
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
              </FormField>

              {!oauth && (customModel || !selectedModel) ? (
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
              ) : (
                selectedModel && (
                  <p className="-mt-2 m-0 break-all text-ui-caption text-ui-muted">
                    {t("settings.llm.modelId", { id: selectedModel.model })}
                  </p>
                )
              )}

              {isCli(providerType) || isLocalServer(providerType) ? (
                <>
                  <p className="text-ui-caption text-ui-muted">
                    {t(
                      isCli(providerType)
                        ? installed.includes(providerType)
                          ? "setup.cliPrivacy"
                          : "setup.missing"
                        : "setup.localHint",
                    )}
                  </p>
                  <Button disabled={!!busy} onClick={() => void saveAndTest()}>
                    {busy ? <Spinner /> : t("settings.llm.testConnection")}
                  </Button>
                </>
              ) : oauth ? (
                <div className="flex flex-col gap-2">
                  <p className="m-0 text-ui-caption leading-snug text-ui-muted">
                    {t("settings.llm.subscriptionWarning")}
                  </p>
                  <Button
                    onClick={() => void oauthLogin()}
                    disabled={busy !== null}
                  >
                    {busy === "login" ? (
                      <Spinner />
                    ) : (
                      t("settings.llm.loginWithBrowser")
                    )}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <Input
                    type="password"
                    value={keyInput}
                    onChange={(e) => {
                      setKeyInput(e.target.value);
                      setVerified(false);
                    }}
                    placeholder={t("onboarding.keyPlaceholder", {
                      provider: preset.shortLabel,
                    })}
                  />
                  <p className="m-0 text-ui-caption leading-snug text-ui-muted">
                    {t("settings.llm.keyStorageNote")}
                  </p>
                  <Button
                    onClick={() => void saveAndTest()}
                    disabled={
                      busy !== null ||
                      (!keyInput.trim() &&
                        (addressChanged || (!hasSavedCredential && !verified)))
                    }
                  >
                    {busy === "test" ? (
                      <Spinner />
                    ) : (
                      t("onboarding.saveAndTest")
                    )}
                  </Button>
                </div>
              )}
              <Button
                type="button"
                variant="ghost"
                className="w-fit self-end"
                onClick={resetProvider}
              >
                <RotateCcwIcon className="size-4" />
                {t("settings.llm.restorePreset")}
              </Button>
              {addressChanged && providerType === "openai" && (
                <p role="status" className="text-ui-caption text-ui-muted">
                  {t("setup.changedAddress")}
                </p>
              )}
              {status && (
                <p className="m-0 flex items-center gap-1.5 text-ui-body text-success">
                  <CheckCircle2Icon className="size-4 shrink-0" />
                  <span className="min-w-0 break-words">{status}</span>
                </p>
              )}
              {error && (
                <p
                  role="alert"
                  className="m-0 break-words text-ui-body text-destructive"
                >
                  {error}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={busy !== null}
              className="text-ui-caption text-ui-muted transition-colors hover:text-foreground"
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
            </button>
            <div className="flex items-center gap-2">
              {step > 0 && (
                <Button
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => setStep(step === 2 ? 1 : 0)}
                >
                  {t("common.back")}
                </Button>
              )}
              {step !== 2 ? (
                <Button onClick={() => setStep(step === 0 ? 1 : 2)}>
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
        </fieldset>
      </div>
    </div>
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
