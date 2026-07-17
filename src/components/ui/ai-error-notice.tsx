import { RefreshCwIcon } from "lucide-react";
import { useTranslation } from "@/i18n";
import type { DisplayError } from "@/lib/error-display";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export function AiErrorNotice({
  error,
  onRetry,
  retrying = false,
  className,
  compact = false,
}: {
  error: DisplayError;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={cn(
        "flex min-w-0 max-w-full items-start gap-2.5 rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-destructive",
        className,
      )}
      role="alert"
    >
      <div className="min-w-0 flex-1 overflow-hidden">
        <p
          className={cn(
            "m-0 break-words [overflow-wrap:anywhere]",
            compact ? "text-ui-caption" : "text-ui-body",
          )}
        >
          {error.summary}
        </p>
        {error.detail && error.detail !== error.summary && (
          <details className="mt-1 max-w-full text-ui-caption text-destructive/80">
            <summary className="w-fit cursor-pointer select-none">
              {t("common.details")}
            </summary>
            <pre className="mt-1 max-h-32 max-w-full overflow-auto whitespace-pre-wrap break-all rounded bg-background/70 p-2 font-mono text-ui-caption leading-snug">
              {error.detail}
            </pre>
          </details>
        )}
      </div>
      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 shrink-0 gap-1.5"
          disabled={retrying}
          onClick={onRetry}
        >
          <RefreshCwIcon size={14} className={retrying ? "animate-spin" : ""} />
          {t("common.retry")}
        </Button>
      )}
    </div>
  );
}
