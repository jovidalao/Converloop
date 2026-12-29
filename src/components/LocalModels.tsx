import { useEffect, useRef, useState } from "react";
import { useTranslation } from "@/i18n";
import type { ProviderSettings, ProviderType } from "../config";
import { invoke } from "../native";
import { catalogEndpoints, hasCatalog } from "../providers/catalog";
import { isCli } from "../providers/cli";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";

export function LocalModels({
  baseUrl,
  onPick,
}: {
  baseUrl: string;
  onPick: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [ids, setIds] = useState<string[]>();
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setBusy(true);
    try {
      setIds(await invoke<string[]>("local_models", { baseUrl }));
    } catch {
      setIds([]);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        type="button"
        disabled={busy}
        onClick={() => void refresh()}
      >
        {busy ? <Spinner /> : t("setup.discover")}
      </Button>
      {ids?.length === 0 && (
        <span role="status" className="text-ui-caption text-ui-muted">
          {t("setup.noModels")}
        </span>
      )}
      {ids?.map((id) => (
        <Button
          key={id}
          type="button"
          variant="secondary"
          className="max-w-full"
          onClick={() => onPick(id)}
        >
          <span className="truncate">{id}</span>
        </Button>
      ))}
    </div>
  );
}

export function ModelCatalog({
  type,
  entry,
  saved,
  onLoad,
}: {
  type: ProviderType;
  entry: ProviderSettings;
  saved: boolean;
  onLoad: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<"ready" | "busy" | "error">("ready");
  const latest = useRef(onLoad);
  latest.current = onLoad;
  const cli = isCli(type);
  const enabled =
    cli ||
    (saved && type === "codex-oauth") ||
    (saved &&
      hasCatalog(type) &&
      entry.baseUrl.trim() === catalogEndpoints[type]);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || (!cli && type !== "codex-oauth" && !attempt)) return;
    let active = true;
    setState("busy");
    const request = cli
      ? invoke<string[]>("cli_models", { tool: type.split("-")[0] })
      : invoke<string[]>("provider_models", { provider: type });
    void request
      .then((ids) => {
        if (!active) return;
        if (!ids.length) throw Error("No models");
        latest.current(ids);
        setState("ready");
      })
      .catch(() => {
        if (active) setState("error");
      });
    return () => {
      active = false;
    };
  }, [cli, type, attempt, enabled]);
  if (!enabled) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        type="button"
        disabled={state === "busy"}
        onClick={() => setAttempt((n) => n + 1)}
      >
        {state === "busy" && <Spinner />}
        {t("setup.refreshModels")}
      </Button>
      <span role="status" className="text-ui-caption text-ui-muted">
        {state === "error"
          ? t("setup.catalogError")
          : entry.catalog?.length &&
              entry.model !== "default" &&
              !entry.catalog.includes(entry.model)
            ? t("setup.modelAbsent")
            : entry.catalog?.length
              ? t("setup.modelCount", { count: entry.catalog.length })
              : null}
      </span>
    </div>
  );
}
