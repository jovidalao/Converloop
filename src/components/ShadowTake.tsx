import { useEffect, useRef, useState } from "react";
import { useTranslation } from "../i18n";
import { type ActiveRecording, startRecording } from "../stt/record";
import { Button } from "./ui/button";

// Local A/B listening stays separate from transcription. Only the voice input
// control invokes the configured recognition service.
export function ShadowTake({
  disabled,
  onBusy,
}: {
  disabled: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const live = useRef<ActiveRecording | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const active = useRef(false);
  const [state, setState] = useState<"off" | "waiting" | "recording">("off");
  const [url, setUrl] = useState(""),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      live.current?.cancel();
      window.clearTimeout(timer.current);
    };
  }, []);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  async function stop() {
    const take = live.current;
    if (!take) return;
    live.current = null;
    window.clearTimeout(timer.current);
    setState("waiting");
    try {
      const { blob } = await take.stop();
      if (active.current) setUrl(URL.createObjectURL(blob));
    } catch {
      setFailed(true);
    } finally {
      setState("off");
      onBusy(false);
    }
  }
  async function start() {
    setFailed(false);
    setState("waiting");
    onBusy(true);
    try {
      const take = await startRecording();
      if (!active.current) {
        take.cancel();
        return;
      }
      setUrl("");
      live.current = take;
      setState("recording");
      timer.current = window.setTimeout(() => void stop(), 60000);
    } catch {
      setFailed(true);
      setState("off");
      onBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap gap-2 items-center">
      <Button
        size="sm"
        variant={state === "recording" ? "default" : "outline"}
        disabled={disabled || state === "waiting"}
        onClick={() => void (state === "recording" ? stop() : start())}
      >
        {t(state === "recording" ? "stt.stopRecording" : "study.take")}
      </Button>
      {url && (
        <audio
          aria-label={t("study.playback")}
          className="flex-1 min-w-40 h-9"
          controls
          src={url}
        >
          <track kind="captions" />
        </audio>
      )}
      {failed && <p role="alert">{t("stt.micDenied")}</p>}
    </div>
  );
}
