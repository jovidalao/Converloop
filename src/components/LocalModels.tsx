import { useState } from "react";
import { useTranslation } from "@/i18n";
import { invoke } from "../native";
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
