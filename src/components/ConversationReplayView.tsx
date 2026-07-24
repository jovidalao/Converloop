import { HeadphonesIcon, PencilLineIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "@/i18n";
import type { ConversationMeta } from "../db/conversations";
import { DictationReviewView } from "./DictationReviewView";
import { ListeningView } from "./ListeningView";
import type { ProviderKind } from "./ProviderStatus";

type ReplayMode = "listening" | "dictation";

export function ConversationReplayView({
  conversations,
  onOpenProviderSettings,
}: {
  conversations: ConversationMeta[];
  onOpenProviderSettings?: (kind: ProviderKind) => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<ReplayMode>("listening");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-center border-b bg-background px-6 py-2.5">
        <div className="inline-flex rounded-lg bg-muted p-1 text-ui-body">
          <button
            type="button"
            data-active={mode === "listening"}
            onClick={() => setMode("listening")}
            className="inline-flex items-center gap-2 rounded-md px-4 py-1.5 font-medium text-ui-muted transition-colors data-[active=true]:bg-card data-[active=true]:text-foreground data-[active=true]:shadow-sm"
          >
            <HeadphonesIcon className="size-4" />
            {t("conversationReplay.listening")}
          </button>
          <button
            type="button"
            data-active={mode === "dictation"}
            onClick={() => setMode("dictation")}
            className="inline-flex items-center gap-2 rounded-md px-4 py-1.5 font-medium text-ui-muted transition-colors data-[active=true]:bg-card data-[active=true]:text-foreground data-[active=true]:shadow-sm"
          >
            <PencilLineIcon className="size-4" />
            {t("conversationReplay.dictation")}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {mode === "listening" ? (
          <ListeningView
            embedded
            conversations={conversations}
            onOpenProviderSettings={onOpenProviderSettings}
          />
        ) : (
          <DictationReviewView
            embedded
            conversations={conversations}
            onOpenProviderSettings={onOpenProviderSettings}
          />
        )}
      </div>
    </div>
  );
}
