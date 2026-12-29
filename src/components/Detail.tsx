import { ChevronLeftIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../i18n";
import {
  backDetail,
  closeDetail,
  dropDetail,
  useDetailSlot,
  useDetailState,
  useDetailVisibility,
} from "../lib/detail-panel";
import { revealTurn } from "../lib/reveal-turn";
import { Button } from "./ui/button";

/** Content for the shared detail area, rendered by whoever owns it. */
export function Detail(props: {
  id: string;
  title: ReactNode;
  conversationId?: string;
  turnId?: string;
  children: ReactNode;
}) {
  const { id } = props;
  const visibility = useDetailVisibility(id);
  useEffect(() => () => dropDetail(id), [id]);
  return visibility === "closed" ? null : (
    <OpenDetail {...props} hidden={visibility !== "top"} />
  );
}

function OpenDetail({
  title,
  conversationId,
  turnId,
  children,
  hidden,
}: {
  title: ReactNode;
  conversationId?: string;
  turnId?: string;
  children: ReactNode;
  hidden: boolean;
}) {
  const { t } = useTranslation();
  const slot = useDetailSlot();
  const nested = useDetailState().stack.length > 1;
  if (!slot) return null;
  // A detail behind the current one stays mounted so "back" lands where the
  // learner was reading.
  return createPortal(
    <section
      className="detail-content group"
      hidden={hidden}
      data-conversation-id={conversationId}
      data-turn-id={turnId}
    >
      <header className="flex h-12 shrink-0 items-center gap-1 pr-2.5 pl-5">
        {nested && (
          <Button
            variant="ghost"
            size="icon"
            className="-ml-2.5 size-7"
            aria-label={t("common.back")}
            title={t("common.back")}
            onClick={backDetail}
          >
            <ChevronLeftIcon />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          {typeof title === "string" ? (
            <h2 className="m-0 truncate text-ui-body font-semibold">{title}</h2>
          ) : (
            title
          )}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={t("common.close")}
          title={t("common.close")}
          onClick={closeDetail}
        >
          <XIcon />
        </Button>
      </header>
      {children}
    </section>,
    slot,
  );
}

export function DetailBody({
  hidden,
  children,
}: {
  hidden?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="detail-body scrollbar-hover" hidden={hidden}>
      {children}
    </div>
  );
}

/** The sentence a detail belongs to. In a conversation it leads back to its message. */
export function DetailQuote({
  text,
  turnId,
  lang,
  onReveal = revealTurn,
}: {
  text: string;
  turnId?: string;
  lang?: string;
  onReveal?: (turnId: string) => void;
}) {
  const { t } = useTranslation();
  const className =
    "m-0 line-clamp-3 w-full border-l-2 pl-3 text-left text-ui-body leading-relaxed text-ui-muted";
  return turnId ? (
    <button
      type="button"
      className={`${className} transition-colors hover:text-foreground`}
      title={t("detail.reveal")}
      lang={lang}
      onClick={() => onReveal(turnId)}
    >
      {text}
    </button>
  ) : (
    <p className={className} lang={lang}>
      {text}
    </p>
  );
}

export function DetailSection({
  label,
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5" data-selectable-context>
      {label && (
        <h3 className="m-0 select-none text-ui-caption font-medium text-ui-muted">
          {label}
        </h3>
      )}
      {children}
    </section>
  );
}

export function DetailSkeleton({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-3" role="status">
      <span className="sr-only">{label}</span>
      {["w-2/3", "w-full", "w-5/6", "w-1/2", "w-full", "w-3/4"].map(
        (width, index) => (
          <div
            key={index}
            className={`h-3.5 animate-pulse rounded bg-muted ${width} ${index === 3 ? "mt-3" : ""}`}
          />
        ),
      )}
    </div>
  );
}
