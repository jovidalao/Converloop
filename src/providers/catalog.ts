export const catalogEndpoints = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  deepseek: "https://api.deepseek.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  xai: "https://api.x.ai/v1",
  mistral: "https://api.mistral.ai/v1",
  qwen: "https://dashscope.aliyuncs.com/compatible-mode/v1",
  moonshot: "https://api.moonshot.cn/v1",
  glm: "https://open.bigmodel.cn/api/paas/v4",
  minimax: "https://api.minimax.io/v1",
} as const;
export type CatalogProvider = keyof typeof catalogEndpoints;
export function hasCatalog(type: string): type is CatalogProvider {
  return Object.hasOwn(catalogEndpoints, type);
}

// Catalogs also contain image, audio, embedding and retired models.
export function chatModelIds(type: CatalogProvider, body: unknown): string[] {
  const payload = body as { data?: unknown; models?: unknown };
  const items = type === "gemini" ? payload?.models : payload?.data;
  if (!Array.isArray(items)) return [];
  const ids = new Set<string>();
  for (const item of items) {
    if (
      type === "gemini" &&
      !item?.supportedGenerationMethods?.includes?.("generateContent")
    )
      continue;
    if (
      item?.capabilities?.completion_chat === false ||
      item?.status === "retired" ||
      item?.active === false
    )
      continue;
    const outputs = item?.architecture?.output_modalities;
    if (Array.isArray(outputs) && !outputs.includes("text")) continue;
    let id = type === "gemini" ? item?.name : item?.id;
    if (typeof id !== "string") continue;
    id = id.trim().replace(/^models\//, "");
    if (
      !/^[a-z0-9][a-z0-9._:/@+-]{0,255}$/i.test(id) ||
      /(?:^|[-_/])(embed(?:ding)?s?|rerank|tts|whisper|transcribe|realtime|image|audio|moderation|dall-e|sora|video|speech|veo|imagen|babbage|davinci|codex-mini-latest)(?:[-_/.:]|$)/i.test(
        id,
      )
    )
      continue;
    ids.add(id);
  }
  return [...ids];
}

// M Plan's quota API returns pools, not model IDs. Keep the plan's documented
// language models separate from the pay-as-you-go catalog.
export const mPlanModels = [
  "MiniMax-M4",
  "MiniMax-M3.1-Flash",
  "DeepSeek-Flash",
];
export function validPlanResponse(body: unknown) {
  const data = body as {
    base_resp?: { status_code?: number };
    model_remains?: { model_name?: string }[];
  };
  return (
    data?.base_resp?.status_code === 0 &&
    Array.isArray(data.model_remains) &&
    data.model_remains.some((pool) => pool?.model_name === "general")
  );
}

export function codexModels(body: unknown): string[] {
  const models = (body as { models?: unknown })?.models;
  if (!Array.isArray(models)) return [];
  return [
    ...new Set<string>(
      models
        .filter(
          (item) =>
            item?.visibility === "list" &&
            !item.disabled &&
            typeof item.slug === "string" &&
            /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(item.slug),
        )
        .map((item) => item.slug),
    ),
  ];
}
