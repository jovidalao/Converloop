import { useSyncExternalStore } from "react";
import { z } from "zod";
import { staticT } from "./i18n";
import { credentialExists } from "./keychain";
import { createAnthropicProvider } from "./providers/anthropic";
import { catalogEndpoints, mPlanModels } from "./providers/catalog";
import { cliInstalled, createCliProvider, isCli } from "./providers/cli";
import { createGeminiProvider } from "./providers/gemini";
import { localEndpoint } from "./providers/local";
import { createOpenAIProvider } from "./providers/openai";
import { createOpenAICodexProvider } from "./providers/openai-responses";
import { defaultPlugins, withPlugins } from "./providers/plugins";
import type { ModelProvider, NativeCredential } from "./providers/types";

// deepseek…minimax: extra OpenAI-compatible API-key providers (reuse the OpenAI adapter, only the baseUrl/model differ).
// claude-oauth / codex-oauth: sign in via subscription (Claude Pro/Max, ChatGPT) browser login instead of an API key.
export const PROVIDER_TYPES = [
  "openai",
  "gemini",
  "anthropic",
  "deepseek",
  "openrouter",
  "xai",
  "mistral",
  "qwen",
  "moonshot",
  "glm",
  "minimax",
  "minimax-plan",
  "codex-cli",
  "claude-cli",
  "agy-cli",
  "ollama",
  "lmstudio",
  "claude-oauth",
  "codex-oauth",
] as const;
export type ProviderType = (typeof PROVIDER_TYPES)[number];

// Per-provider connection settings: one copy stored per provider; switching providers does not overwrite others.
const ProviderSettingsSchema = z.object({
  baseUrl: z.string(),
  model: z.string(),
  /** Manual override for the model context window (tokens). Leave unset to infer from the model name (see inferContextLimit). */
  contextTokens: z.number().int().positive().optional(),
  /** Override the endpoint's json-schema capability: true forces the json_object fallback, false forces json_schema,
   *  unset = the provider preset's default (see effectiveJsonObjectFallback). Only used by OpenAI-wire providers. */
  jsonObjectFallback: z.boolean().optional(),
  /** Last successful provider catalog, separate from manually tested IDs. */
  catalog: z.array(z.string()).optional(),
  customModels: z.array(z.string()).optional(),
});

export type ProviderSettings = z.infer<typeof ProviderSettingsSchema>;

export interface ProviderSelection {
  providerType: ProviderType;
  model: string;
}

// Non-secret config is stored in localStorage; credentials go into the OS secure vault (see keychain.ts → Rust secrets.rs).
const AppConfigSchema = z.object({
  providerType: z.enum(PROVIDER_TYPES),
  /** Per-provider baseUrl/model/context settings, persisted separately per provider. */
  providers: z.object({
    openai: ProviderSettingsSchema,
    gemini: ProviderSettingsSchema,
    anthropic: ProviderSettingsSchema,
    deepseek: ProviderSettingsSchema,
    openrouter: ProviderSettingsSchema,
    xai: ProviderSettingsSchema,
    mistral: ProviderSettingsSchema,
    qwen: ProviderSettingsSchema,
    moonshot: ProviderSettingsSchema,
    glm: ProviderSettingsSchema,
    minimax: ProviderSettingsSchema,
    "minimax-plan": ProviderSettingsSchema,
    "codex-cli": ProviderSettingsSchema,
    "claude-cli": ProviderSettingsSchema,
    "agy-cli": ProviderSettingsSchema,
    ollama: ProviderSettingsSchema,
    lmstudio: ProviderSettingsSchema,
    "claude-oauth": ProviderSettingsSchema,
    "codex-oauth": ProviderSettingsSchema,
  }),
  nativeLanguage: z.string(),
  targetLanguage: z.string(),
  level: z.string(),
  /** Automatically expand bilingual reading for new AI replies. */
  autoBilingual: z.boolean(),
  /** Show text labels next to chat action buttons (bilingual / custom transformers). Off = icon only. */
  actionLabels: z.boolean(),
  /** Automatically show a reply hint after each turn. Hints are usually generated with the reply.
   *  Off = no reply hint is generated or shown automatically. */
  inputHintsAuto: z.boolean(),
  /** Daily practice goal: target countable sentences/day, shown as the progress ring on the new-chat start page. */
  dailyGoal: z.number().int().positive(),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

// Context window (tokens) for known models, matched by model name prefix. In BYOK mode the model is a free-form string; if no prefix matches,
// fall back to DEFAULT_CONTEXT_TOKENS. Users can also override manually with contextTokens in settings.
const DEFAULT_CONTEXT_TOKENS = 128_000;
const CONTEXT_WINDOW_TABLE: { prefix: string; tokens: number }[] = [
  // Longer prefixes first, so gpt-4o-mini is not captured by a shorter prefix like gpt-4.
  { prefix: "claude-opus-4-8", tokens: 1_000_000 },
  { prefix: "claude-sonnet-4-6", tokens: 1_000_000 },
  { prefix: "claude-haiku-4-5", tokens: 200_000 },
  { prefix: "claude", tokens: 200_000 },
  { prefix: "gemini-1.5", tokens: 1_000_000 },
  { prefix: "gemini-2", tokens: 1_000_000 },
  { prefix: "gemini", tokens: 1_000_000 },
  { prefix: "gpt-5.5", tokens: 1_000_000 },
  { prefix: "gpt-5.4-mini", tokens: 400_000 },
  { prefix: "gpt-5.4-nano", tokens: 400_000 },
  { prefix: "gpt-5.4", tokens: 1_000_000 },
  { prefix: "gpt-5.3-codex-spark", tokens: 400_000 },
  { prefix: "gpt-4o", tokens: 128_000 },
  { prefix: "gpt-4.1", tokens: 1_000_000 },
  { prefix: "gpt-4-turbo", tokens: 128_000 },
  { prefix: "gpt-4", tokens: 8_192 },
  { prefix: "gpt-3.5", tokens: 16_385 },
  { prefix: "o1", tokens: 200_000 },
  { prefix: "o3", tokens: 200_000 },
  // Extra OpenAI-compatible providers (windows per models.dev, 2026-06). OpenRouter keeps its vendor/ prefix and falls through to the default.
  { prefix: "deepseek", tokens: 1_000_000 },
  { prefix: "grok-build", tokens: 256_000 },
  { prefix: "grok-4.3", tokens: 1_000_000 },
  { prefix: "grok-4.20", tokens: 2_000_000 },
  { prefix: "grok-4-fast", tokens: 2_000_000 },
  { prefix: "grok", tokens: 256_000 },
  { prefix: "codestral", tokens: 256_000 },
  { prefix: "mistral", tokens: 262_144 },
  { prefix: "devstral", tokens: 262_144 },
  { prefix: "qwen", tokens: 1_000_000 },
  { prefix: "kimi", tokens: 262_144 },
  { prefix: "moonshot", tokens: 131_072 },
  { prefix: "glm-4.6", tokens: 200_000 },
  { prefix: "glm", tokens: 204_800 },
  { prefix: "minimax-m4", tokens: 1_000_000 },
  { prefix: "minimax-m3", tokens: 1_000_000 },
  { prefix: "minimax", tokens: 204_800 },
];

// Infer the context limit (tokens) from the model name; falls back to the default if no prefix matches.
export function inferContextLimit(model: string): number {
  const m = model.toLowerCase().trim();
  const hit = CONTEXT_WINDOW_TABLE.find((e) => m.startsWith(e.prefix));
  return hit?.tokens ?? DEFAULT_CONTEXT_TOKENS;
}

function providerContextLimit(
  type: ProviderType,
  settings: ProviderSettings,
  model = settings.model,
): number {
  if (!providerAllowsContextOverride(type)) return inferContextLimit(model);
  return settings.contextTokens ?? inferContextLimit(model);
}

// Context limit (tokens) for the active provider. API-key providers can use the user-supplied contextTokens override; subscription-login providers are inferred from the model.
export function getContextLimit(config: AppConfig): number {
  const active = config.providers[config.providerType];
  return providerContextLimit(config.providerType, active);
}

export function getContextLimitForSelection(
  config: AppConfig,
  selection?: ProviderSelection | null,
): number {
  if (!selection) return getContextLimit(config);
  const active = config.providers[selection.providerType];
  return providerContextLimit(selection.providerType, active, selection.model);
}

// Each provider's key is stored separately so switching providers does not lose the other.
export function isLocalServer(type: ProviderType) {
  return type === "ollama" || type === "lmstudio";
}
export function apiKeyAccount(type: ProviderType): string {
  return `${type}_api_key`;
}

// Token account for subscription-login providers (JSON {access,refresh,expires}), stored separately from the API key.
export function oauthAccount(type: ProviderType): string {
  return `${type}_oauth`;
}

const OAUTH_PROVIDERS = new Set<ProviderType>(["claude-oauth", "codex-oauth"]);

// Whether the provider uses subscription OAuth login (rather than an API key). SettingsView uses this to toggle the login UI.
export function isOAuthProvider(type: ProviderType): boolean {
  return OAUTH_PROVIDERS.has(type);
}

export function providerAllowsContextOverride(type: ProviderType): boolean {
  return !isOAuthProvider(type) && !isCli(type);
}

// Providers that speak the OpenAI chat/completions wire format (routed through createOpenAIProvider). Excludes the
// native adapters (gemini/anthropic) and the OAuth providers; gates the json_object-fallback switch in settings.
const OPENAI_WIRE_PROVIDERS = new Set<ProviderType>([
  "ollama",
  "lmstudio",
  "openai",
  "deepseek",
  "openrouter",
  "xai",
  "mistral",
  "qwen",
  "moonshot",
  "glm",
  "minimax",
  "minimax-plan",
]);

export function isOpenAIWireProvider(type: ProviderType): boolean {
  return OPENAI_WIRE_PROVIDERS.has(type);
}

// Effective "downgrade json_schema → json_object" setting: an explicit per-provider override wins, otherwise the
// provider preset's default (true for vendors known to lack json_schema support), otherwise off.
export function effectiveJsonObjectFallback(
  type: ProviderType,
  settings: ProviderSettings,
): boolean {
  return (
    settings.jsonObjectFallback ??
    PROVIDER_PRESETS[type].jsonObjectFallback ??
    false
  );
}

export interface ProviderModelOption {
  label: string;
  model: string;
}

interface ProviderPreset {
  label: string;
  shortLabel: string;
  baseUrl: string;
  /** Default model: used when switching to this provider and also the first item in the model list. */
  model: string;
  models: ProviderModelOption[];
  /** Default for OpenAI-wire providers whose endpoint can't honor response_format:json_schema (overridable per provider). */
  jsonObjectFallback?: boolean;
}

// The CLI picks the model itself, following whatever it is set to in the terminal.
const CLI_MODELS: ProviderModelOption[] = [
  {
    get label() {
      return staticT("setup.cliDefault");
    },
    model: "default",
  },
];

// Presets shared between the settings page and chat input when switching providers (baseUrl + optional model list).
export const PROVIDER_PRESETS: Record<ProviderType, ProviderPreset> = {
  "codex-cli": {
    label: "Codex CLI",
    shortLabel: "Codex CLI",
    baseUrl: "",
    model: "default",
    models: CLI_MODELS,
  },
  "claude-cli": {
    label: "Claude Code",
    shortLabel: "Claude Code",
    baseUrl: "",
    model: "default",
    models: CLI_MODELS,
  },
  "agy-cli": {
    label: "Antigravity CLI (agy)",
    shortLabel: "Antigravity",
    baseUrl: "",
    model: "default",
    models: CLI_MODELS,
  },
  ollama: {
    label: "Ollama",
    shortLabel: "Ollama",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen3:8b",
    jsonObjectFallback: true,
    models: [{ label: "Qwen 3 8B", model: "qwen3:8b" }],
  },
  lmstudio: {
    label: "LM Studio",
    shortLabel: "LM Studio",
    baseUrl: "http://127.0.0.1:1234/v1",
    model: "local-model",
    models: [{ label: "Local model", model: "local-model" }],
  },
  openai: {
    label: "OpenAI / OpenAI Compatible",
    shortLabel: "OpenAI Compatible",
    baseUrl: catalogEndpoints.openai,
    model: "gpt-5.6-luna",
    models: [
      { label: "GPT-5.6 Luna", model: "gpt-5.6-luna" },
      { label: "GPT-5.6 Terra", model: "gpt-5.6-terra" },
      { label: "GPT-5.6 Sol", model: "gpt-5.6-sol" },
      { label: "GPT-4o mini", model: "gpt-4o-mini" },
      { label: "GPT-4o", model: "gpt-4o" },
      { label: "GPT-4.1", model: "gpt-4.1" },
      { label: "GPT-5 mini", model: "gpt-5-mini" },
      { label: "GPT-5", model: "gpt-5" },
    ],
  },
  gemini: {
    label: "Gemini (Native API)",
    shortLabel: "Gemini",
    baseUrl: catalogEndpoints.gemini,
    model: "gemini-3.8-flash",
    models: [
      { label: "Gemini 3.8 Flash", model: "gemini-3.8-flash" },
      { label: "Gemini 3.5 Flash-Lite", model: "gemini-3.5-flash-lite" },
      { label: "Gemini 3.5 Flash", model: "gemini-3.5-flash" },
      { label: "Gemini 3.1 Pro Preview", model: "gemini-3.1-pro-preview" },
      { label: "Gemini 3 Flash Preview", model: "gemini-3-flash-preview" },
      { label: "Gemini 3.1 Flash-Lite", model: "gemini-3.1-flash-lite" },
      { label: "Gemini 2.5 Pro", model: "gemini-2.5-pro" },
      { label: "Gemini 2.5 Flash", model: "gemini-2.5-flash" },
    ],
  },
  anthropic: {
    label: "Anthropic (Claude)",
    shortLabel: "Anthropic Claude",
    baseUrl: catalogEndpoints.anthropic,
    model: "claude-sonnet-5",
    models: [
      { label: "Claude Sonnet 5", model: "claude-sonnet-5" },
      { label: "Claude Opus 5", model: "claude-opus-5" },
      { label: "Claude Haiku 4.5", model: "claude-haiku-4-5" },
      { label: "Claude Opus 5.6", model: "claude-opus-5-6" },
      { label: "Claude Sonnet 4", model: "claude-sonnet-4-20250514" },
      { label: "Claude Opus 4.1", model: "claude-opus-4-1-20250805" },
      { label: "Claude Haiku 3.5", model: "claude-3-5-haiku-20241022" },
    ],
  },
  // The following all speak the OpenAI chat/completions wire format, so buildProviderFor routes them through createOpenAIProvider; only baseUrl + model differ.
  // Model lists track models.dev (2026-06); -latest/stable aliases preferred so they auto-upgrade. Any id can be overridden in settings.
  deepseek: {
    label: "DeepSeek",
    shortLabel: "DeepSeek",
    baseUrl: catalogEndpoints.deepseek,
    model: "deepseek-flash",
    jsonObjectFallback: true,
    models: [
      { label: "DeepSeek V4.1 Flash", model: "deepseek-flash" },
      { label: "DeepSeek V3.2 (chat)", model: "deepseek-chat" },
      { label: "DeepSeek V3.2 (reasoner)", model: "deepseek-reasoner" },
      { label: "DeepSeek V4 Flash", model: "deepseek-v4-flash" },
      { label: "DeepSeek V4 Pro", model: "deepseek-v4-pro" },
    ],
  },
  openrouter: {
    label: "OpenRouter (200+ models)",
    shortLabel: "OpenRouter",
    baseUrl: catalogEndpoints.openrouter,
    model: "openai/gpt-5.6-luna",
    models: [
      { label: "GPT-5.6 Luna", model: "openai/gpt-5.6-luna" },
      { label: "Claude Sonnet 5", model: "anthropic/claude-sonnet-5" },
      { label: "Gemini 3.8 Flash", model: "google/gemini-3.8-flash" },
      { label: "GLM-5.3 Flash", model: "z-ai/glm-5.3-flash" },
      { label: "DeepSeek V4.1 Flash", model: "deepseek/deepseek-v4.1-flash" },
      { label: "Claude Sonnet 4.6", model: "anthropic/claude-sonnet-4.6" },
      { label: "Claude Opus 4.8", model: "anthropic/claude-opus-4.8" },
      { label: "GPT-5.5", model: "openai/gpt-5.5" },
      { label: "Gemini 3.5 Flash", model: "google/gemini-3.5-flash" },
      { label: "DeepSeek V3.2", model: "deepseek/deepseek-v3.2" },
    ],
  },
  xai: {
    label: "xAI (Grok)",
    shortLabel: "xAI Grok",
    baseUrl: catalogEndpoints.xai,
    model: "grok-4.3",
    models: [
      { label: "Grok 4.3", model: "grok-4.3" },
      { label: "Grok Build 0.1 (coding)", model: "grok-build-0.1" },
      { label: "Grok 4 Fast", model: "grok-4-fast" },
    ],
  },
  mistral: {
    label: "Mistral AI",
    shortLabel: "Mistral",
    baseUrl: catalogEndpoints.mistral,
    model: "mistral-medium-latest",
    models: [
      { label: "Mistral Medium", model: "mistral-medium-latest" },
      { label: "Mistral Large", model: "mistral-large-latest" },
      { label: "Mistral Small", model: "mistral-small-latest" },
      { label: "Codestral", model: "codestral-latest" },
      { label: "Devstral Medium", model: "devstral-medium-latest" },
    ],
  },
  qwen: {
    label: "Qwen (Alibaba DashScope)",
    shortLabel: "Qwen",
    // DashScope OpenAI-compatible mode; switch to dashscope-intl.aliyuncs.com for the international account.
    baseUrl: catalogEndpoints.qwen,
    model: "qwen-plus",
    jsonObjectFallback: true,
    models: [
      { label: "Qwen Plus", model: "qwen-plus" },
      { label: "Qwen Max", model: "qwen-max" },
      { label: "Qwen Turbo", model: "qwen-turbo" },
      { label: "Qwen3 Coder Plus", model: "qwen3-coder-plus" },
    ],
  },
  moonshot: {
    label: "Moonshot (Kimi)",
    shortLabel: "Kimi",
    // China endpoint; switch to api.moonshot.ai/v1 for the international account.
    baseUrl: catalogEndpoints.moonshot,
    model: "kimi-latest",
    jsonObjectFallback: true,
    models: [
      { label: "Kimi (latest)", model: "kimi-latest" },
      { label: "Kimi K2.5", model: "kimi-k2.5" },
      { label: "Kimi K2 Turbo", model: "kimi-k2-turbo-preview" },
      { label: "Moonshot v1 128K", model: "moonshot-v1-128k" },
    ],
  },
  glm: {
    label: "Zhipu GLM",
    shortLabel: "GLM",
    // bigmodel.cn endpoint; switch to api.z.ai/api/paas/v4 for the international (z.ai) account.
    baseUrl: catalogEndpoints.glm,
    model: "glm-5.1",
    jsonObjectFallback: true,
    models: [
      { label: "GLM-5.1", model: "glm-5.1" },
      { label: "GLM-5", model: "glm-5" },
      { label: "GLM-4.7", model: "glm-4.7" },
      { label: "GLM-4.6", model: "glm-4.6" },
    ],
  },
  "minimax-plan": {
    label: "MiniMax M Plan",
    shortLabel: "M Plan",
    baseUrl: catalogEndpoints.minimax,
    model: mPlanModels[0],
    jsonObjectFallback: true,
    models: mPlanModels.map((model) => ({ model, label: model })),
  },
  minimax: {
    label: "MiniMax",
    shortLabel: "MiniMax",
    // International OpenAI-compatible endpoint; switch to api.minimaxi.com/v1 for the China account.
    baseUrl: catalogEndpoints.minimax,
    model: "MiniMax-M4",
    jsonObjectFallback: true,
    models: [
      { label: "MiniMax-M4", model: "MiniMax-M4" },
      { label: "MiniMax-M4-Highspeed", model: "MiniMax-M4-Highspeed" },
      { label: "MiniMax-M3.1-Flash", model: "MiniMax-M3.1-Flash" },
      { label: "MiniMax-M3", model: "MiniMax-M3" },
      { label: "MiniMax-M2.7", model: "MiniMax-M2.7" },
      { label: "MiniMax-M2", model: "MiniMax-M2" },
    ],
  },
  // Subscription login: token connects directly to the official Anthropic API (no proxy); model can be changed in settings to any model available under the subscription.
  "claude-oauth": {
    label: "Claude (Pro/Max Login)",
    shortLabel: "Claude Code",
    baseUrl: "https://api.anthropic.com/v1",
    model: "claude-sonnet-4-6",
    models: [
      { label: "Claude Opus 4.8", model: "claude-opus-4-8" },
      { label: "Claude Sonnet 4.6", model: "claude-sonnet-4-6" },
      { label: "Claude Haiku 4.5", model: "claude-haiku-4-5-20251001" },
    ],
  },
  // Codex subscription login: uses the ChatGPT backend Responses API; model is from the codex family.
  "codex-oauth": {
    label: "ChatGPT (Codex Login)",
    shortLabel: "ChatGPT Codex",
    baseUrl: "https://chatgpt.com/backend-api",
    model: "gpt-5.5",
    models: [
      { label: "GPT-5.5", model: "gpt-5.5" },
      { label: "GPT-5.4", model: "gpt-5.4" },
      { label: "GPT-5.4 mini", model: "gpt-5.4-mini" },
      { label: "GPT-5.3 Codex Spark", model: "gpt-5.3-codex-spark" },
    ],
  },
};

export function findProviderModelOption(
  type: ProviderType,
  model: string,
): ProviderModelOption | undefined {
  const normalized = model.trim();
  return PROVIDER_PRESETS[type].models.find((m) => m.model === normalized);
}

export function providerModelLabel(type: ProviderType, model: string): string {
  const preset = PROVIDER_PRESETS[type];
  const modelLabel =
    findProviderModelOption(type, model)?.label ||
    model.trim() ||
    "Custom Model";
  return `${preset.shortLabel} · ${modelLabel}`;
}

// Selectable model list for a provider: the preset models plus any user-added custom models
// (typed then verified via "test connection"), appended after the presets and de-duplicated.
export function providerModels(
  type: ProviderType,
  settings: ProviderSettings,
): ProviderModelOption[] {
  if (type === "minimax-plan") return PROVIDER_PRESETS[type].models;
  const presetModels =
    settings.catalog?.length && !isCli(type)
      ? []
      : PROVIDER_PRESETS[type].models;
  const seen = new Set(presetModels.map((m) => m.model));
  const custom: ProviderModelOption[] = [];
  for (const raw of [
    ...(settings.catalog ?? []),
    ...(settings.customModels ?? []),
  ]) {
    const model = raw.trim();
    if (!model || seen.has(model)) continue;
    seen.add(model);
    custom.push({ label: model, model });
  }
  // A refreshed list may no longer include a saved subscription selection.
  // Keep it visible rather than displaying a different model than we send.
  if (isOAuthProvider(type) && settings.model && !seen.has(settings.model))
    custom.push({ model: settings.model, label: settings.model });
  return [...presetModels, ...custom];
}

// Look up a model option among the preset list AND the provider's saved custom models.
export function findModelOption(
  type: ProviderType,
  settings: ProviderSettings,
  model: string,
): ProviderModelOption | undefined {
  const normalized = model.trim();
  return providerModels(type, settings).find((m) => m.model === normalized);
}

const STORAGE_KEY = "lang-agent.config";

// Fill a provider's initial connection settings from its preset.
function presetSettings(type: ProviderType): ProviderSettings {
  const p = PROVIDER_PRESETS[type];
  return { baseUrl: p.baseUrl, model: p.model };
}

function defaultProviders(): Record<ProviderType, ProviderSettings> {
  return {
    openai: presetSettings("openai"),
    gemini: presetSettings("gemini"),
    anthropic: presetSettings("anthropic"),
    deepseek: presetSettings("deepseek"),
    openrouter: presetSettings("openrouter"),
    xai: presetSettings("xai"),
    mistral: presetSettings("mistral"),
    qwen: presetSettings("qwen"),
    moonshot: presetSettings("moonshot"),
    glm: presetSettings("glm"),
    minimax: presetSettings("minimax"),
    "minimax-plan": presetSettings("minimax-plan"),
    "codex-cli": presetSettings("codex-cli"),
    "claude-cli": presetSettings("claude-cli"),
    "agy-cli": presetSettings("agy-cli"),
    ollama: presetSettings("ollama"),
    lmstudio: presetSettings("lmstudio"),
    "claude-oauth": presetSettings("claude-oauth"),
    "codex-oauth": presetSettings("codex-oauth"),
  };
}

// Connection settings for the currently active provider.
export function activeProvider(config: AppConfig): ProviderSettings {
  return config.providers[config.providerType];
}

// Select a model: switch to the given provider and set its model (preserving the provider's existing baseUrl/context override).
export function withActiveModel(
  config: AppConfig,
  providerType: ProviderType,
  model: string,
): AppConfig {
  return {
    ...config,
    providerType,
    providers: {
      ...config.providers,
      [providerType]: { ...config.providers[providerType], model },
    },
  };
}

const DEFAULT_CONFIG: AppConfig = {
  providerType: "openai",
  providers: defaultProviders(),
  nativeLanguage: "Simplified Chinese",
  targetLanguage: "English",
  level: "B1",
  autoBilingual: false,
  actionLabels: false,
  inputHintsAuto: true,
  dailyGoal: 10,
};

function freshDefault(): AppConfig {
  return { ...DEFAULT_CONFIG, providers: defaultProviders() };
}

// Cache of the current config (useSyncExternalStore requires getSnapshot to return a stable reference);
// replaced and subscribers notified only on saveConfig.
let cached: AppConfig | null = null;
const listeners = new Set<() => void>();

// Restore providers from storage into a complete map; old flat configs (top-level baseUrl/model/contextTokens)
// are migrated into the entry for the then-active provider.
function migrateProviders(
  obj: Record<string, unknown>,
): Record<ProviderType, ProviderSettings> {
  const providers = defaultProviders();
  const stored = obj.providers;
  if (stored && typeof stored === "object") {
    for (const type of PROVIDER_TYPES) {
      const parsed = ProviderSettingsSchema.safeParse(
        (stored as Record<string, unknown>)[type],
      );
      if (parsed.success) providers[type] = parsed.data;
    }
    return providers;
  }
  if (typeof obj.baseUrl === "string") {
    const type =
      typeof obj.providerType === "string" &&
      (PROVIDER_TYPES as readonly string[]).includes(obj.providerType)
        ? (obj.providerType as ProviderType)
        : DEFAULT_CONFIG.providerType;
    providers[type] = {
      baseUrl: obj.baseUrl,
      model: typeof obj.model === "string" ? obj.model : providers[type].model,
      contextTokens:
        typeof obj.contextTokens === "number" ? obj.contextTokens : undefined,
    };
  }
  return providers;
}

function migrateNativeLanguage(value: unknown): unknown {
  if (typeof value !== "string") return DEFAULT_CONFIG.nativeLanguage;
  return value === "Chinese" ? "Simplified Chinese" : value;
}

function readFromStorage(): AppConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return freshDefault();
    const obj = JSON.parse(raw) as Record<string, unknown>;
    // When dirty data (version migration / hand-edit) fails validation, fall back to defaults rather than letting invalid values enter the runtime.
    const parsed = AppConfigSchema.safeParse({
      ...DEFAULT_CONFIG,
      ...obj,
      nativeLanguage: migrateNativeLanguage(obj.nativeLanguage),
      providers: migrateProviders(obj),
    });
    return parsed.success ? parsed.data : freshDefault();
  } catch {
    return freshDefault();
  }
}

export function loadConfig(): AppConfig {
  if (!cached) cached = readFromStorage();
  return cached;
}

export function saveConfig(config: AppConfig): void {
  cached = config;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  for (const l of listeners) l();
}

function subscribeConfig(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Reactive config read: after saveConfig in the settings page, all components using useConfig update immediately
// (no need to remount or switch sessions).
export function useConfig(): AppConfig {
  return useSyncExternalStore(subscribeConfig, loadConfig);
}

function providerCredential(type: ProviderType): NativeCredential {
  if (type === "claude-oauth") {
    return { account: oauthAccount(type), scheme: "claude_oauth" };
  }
  if (type === "codex-oauth") {
    return { account: oauthAccount(type), scheme: "codex_oauth" };
  }
  if (type === "anthropic") {
    return { account: apiKeyAccount(type), scheme: "anthropic_api_key" };
  }
  if (type === "gemini") {
    return { account: apiKeyAccount(type), scheme: "gemini_api_key" };
  }
  return { account: apiKeyAccount(type), scheme: "bearer" };
}

/** Installed, keyed or signed in, so a message could be tried. Sends nothing. */
export async function providerConfigured(type: ProviderType): Promise<boolean> {
  if (isCli(type)) return cliInstalled(type);
  if (isLocalServer(type)) return true;
  return credentialExists(providerCredential(type).account);
}

// Build a provider from the given provider type's config + keychain. Returns null when there is no key or the user is not logged in.
export async function buildProviderFor(
  config: AppConfig,
  type: ProviderType,
): Promise<ModelProvider | null> {
  const entry = config.providers[type];
  if (isCli(type)) {
    if (!(await cliInstalled(type))) return null;
    return withPlugins(createCliProvider(type, entry.model), defaultPlugins());
  }
  if (isLocalServer(type)) {
    const baseUrl = localEndpoint(entry.baseUrl);
    return withPlugins(
      createOpenAIProvider({
        baseUrl,
        credential: null,
        model: entry.model,
        jsonObjectFallback: effectiveJsonObjectFallback(type, entry),
      }),
      defaultPlugins(),
    );
  }
  const credential = providerCredential(type);

  if (type === "claude-oauth") {
    if (!(await credentialExists(credential.account))) return null;
    const provider = createAnthropicProvider({
      baseUrl: entry.baseUrl,
      credential,
      model: entry.model,
      oauth: true,
    });
    return withPlugins(provider, defaultPlugins());
  }

  if (type === "codex-oauth") {
    if (!(await credentialExists(credential.account))) return null;
    const provider = createOpenAICodexProvider({
      baseUrl: entry.baseUrl,
      credential,
      model: entry.model,
    });
    return withPlugins(provider, defaultPlugins());
  }

  if (!(await credentialExists(credential.account))) return null;
  const base = { baseUrl: entry.baseUrl, credential, model: entry.model };
  let provider: ModelProvider;
  if (type === "gemini") {
    provider = createGeminiProvider(base);
  } else if (type === "anthropic") {
    provider = createAnthropicProvider(base);
  } else {
    provider = createOpenAIProvider({
      ...base,
      jsonObjectFallback: effectiveJsonObjectFallback(type, entry),
    });
  }
  return withPlugins(provider, defaultPlugins());
}

// Build the currently active provider from config + keychain. Returns null when there is no key or the user is not logged in; callers use this to prompt the user to visit settings.
export async function getProvider(
  selection?: ProviderSelection | null,
): Promise<ModelProvider | null> {
  const config = loadConfig();
  if (!selection) return buildProviderFor(config, config.providerType);
  return buildProviderFor(
    withActiveModel(config, selection.providerType, selection.model),
    selection.providerType,
  );
}

// Used by the settings page: build the specified provider (which may not be the active one) to test its connection.
export function getProviderFor(
  type: ProviderType,
): Promise<ModelProvider | null> {
  return buildProviderFor(loadConfig(), type);
}
