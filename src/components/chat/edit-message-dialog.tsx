import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useTranslation } from "../../i18n";
import { getAppPortalContainer } from "../../lib/portal-container";
import { Button } from "../ui/button";

export function EditMessageDialog({
  open,
  newerTurnCount,
  replacesDraft,
  onCancel,
  onNewConversation,
  onCurrentConversation,
}: {
  open: boolean;
  newerTurnCount: number;
  replacesDraft: boolean;
  onCancel: () => void;
  onNewConversation: () => void;
  onCurrentConversation: () => void;
}) {
  const { t } = useTranslation();
  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onCancel();
      }}
    >
      <AlertDialog.Portal container={getAppPortalContainer()}>
        <AlertDialog.Overlay className="fixed inset-0 z-[200] bg-black/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-[201] w-[min(31rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border bg-card p-5 shadow-modal-small data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95">
          <AlertDialog.Title className="text-ui-title font-semibold">
            {t("chat.editEarlierTitle")}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1.5 text-ui-body text-ui-muted">
            {t("chat.editEarlierDesc", { n: newerTurnCount })}
            {replacesDraft ? ` ${t("chat.editReplacesDraft")}` : ""}
          </AlertDialog.Description>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel asChild>
              <Button variant="ghost" size="sm">
                {t("common.cancel")}
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button variant="outline" size="sm" onClick={onNewConversation}>
                {t("chat.editInNewConversation")}
              </Button>
            </AlertDialog.Action>
            <AlertDialog.Action asChild>
              <Button
                variant="destructive"
                size="sm"
                onClick={onCurrentConversation}
              >
                {t("chat.editInCurrentConversation")}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
