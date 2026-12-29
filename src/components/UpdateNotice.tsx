import { useEffect, useState } from "react";
import { version } from "../../package.json";
import { useTranslation } from "../i18n";
import {
  automaticUpdates,
  refreshUpdates,
  updateReady,
} from "../lib/update-check";
import { invoke } from "../native";
import { useConfirm } from "./confirm";
export function UpdateNotice() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const [ready, setReady] = useState("");
  useEffect(() => {
    function read() {
      const v = localStorage.getItem(updateReady);
      if (
        v &&
        v !== version &&
        (localStorage.getItem(automaticUpdates) === "1" ||
          sessionStorage.getItem("converloop.manualUpdate") === v) &&
        sessionStorage.getItem(updateReady) !== v
      )
        setReady(v);
    }
    read();
    void refreshUpdates();
    const timer = setInterval(() => void refreshUpdates(), 3600000);
    window.addEventListener(updateReady, read);
    return () => {
      clearInterval(timer);
      window.removeEventListener(updateReady, read);
    };
  }, []);
  if (!ready) return null;
  function hide() {
    setReady("");
    sessionStorage.setItem(updateReady, ready);
  }
  return (
    <div className="fixed bottom-5 right-5 z-50 rounded-xl shadow-xl border bg-card p-3 flex gap-3 text-ui-caption">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (
            !failed &&
            !(await confirm({
              title: t("sync.restart"),
              description: t("sync.restartDetail"),
              confirmText: t("sync.install"),
            }))
          )
            return;
          setBusy(true);
          try {
            if (failed) await invoke("download_update", { version: ready });
            else {
              await invoke("install_update", { version: ready });
              await invoke("window_close");
            }
            hide();
          } catch {
            setFailed(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {t(busy ? "common.loading" : failed ? "sync.manual" : "sync.ready")} ·{" "}
        {ready}
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label={t("common.cancel")}
        onClick={hide}
      >
        ×
      </button>
    </div>
  );
}
