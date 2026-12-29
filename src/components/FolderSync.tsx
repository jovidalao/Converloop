import { useState } from "react";
import { useTranslation } from "../i18n";
import { syncFolder } from "../lib/backup";
import { useConfirm } from "./confirm";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function FolderSync() {
  const { t } = useTranslation(),
    confirm = useConfirm();
  const [secret, setSecret] = useState(""),
    [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  async function run() {
    setError("");
    setBusy(true);
    try {
      const ok = await syncFolder(secret, (info) =>
        confirm({
          title: t("sync.preview"),
          description: t("sync.details", { ...info }),
          confirmText: t("sync.apply"),
        }),
      );
      if (ok) {
        setDone(true);
        setSecret("");
        window.setTimeout(() => window.location.reload(), 1500);
      }
    } catch (e) {
      setError(
        t(
          String(e).includes("sync_size_limit")
            ? "sync.full"
            : String(e).includes("sync_busy")
              ? "sync.busy"
              : String(e).includes("sync_pending_parent") ||
                  String(e).includes("sync_download_required")
                ? "sync.pending"
                : "sync.failed",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="rounded-xl border p-4">
      <summary className="cursor-pointer font-medium">
        {t("sync.title")}
      </summary>
      <p className="my-3 text-ui-caption text-ui-muted">{t("sync.hint")}</p>
      <Input
        type={visible ? "text" : "password"}
        autoComplete="off"
        spellCheck={false}
        aria-label={t("sync.secret")}
        placeholder={t("sync.secret")}
        value={secret}
        disabled={busy || done}
        onChange={(e) => setSecret(e.target.value.trim())}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !!secret || done}
          onClick={() => {
            setVisible(true);
            setSecret(
              Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
                n.toString(16).padStart(2, "0"),
              ).join(""),
            );
          }}
        >
          {t("sync.new")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setVisible(!visible)}>
          {t(visible ? "sync.hide" : "sync.show")}
        </Button>
        <Button
          className="ml-auto"
          size="sm"
          disabled={busy || done || !/^[0-9a-f]{64}$/i.test(secret)}
          onClick={() => void run()}
        >
          {busy ? t("common.loading") : t("sync.choose")}
        </Button>
      </div>
      {error && (
        <p className="mt-2 text-destructive" role="alert">
          {error}
        </p>
      )}
      {done && <p role="status">{t("sync.done")}</p>}
    </details>
  );
}
