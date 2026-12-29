import { TextSearchIcon } from "lucide-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "@/i18n";
import { emitAppEvent } from "../lib/app-events";
import { isAgentHidden } from "../runtime";
import { SpeakButton } from "./SpeakButton";
import { Button } from "./ui/button";

interface Anchor {
  left: number; // viewport x: end of the selection
  top: number; // viewport y: top of the selection's last line
  bottom: number; // viewport y: bottom of the selection's last line
}

interface Pick {
  selection: string;
  context: string;
  conversationId?: string;
  turnId?: string;
  nested: boolean;
  anchor: Anchor;
}

const SELECTABLE = "[data-selectable-context]";

function selectionBlock(container: HTMLElement): HTMLElement | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const node = selection.getRangeAt(0).commonAncestorContainer;
  if (!container.contains(node)) return null;
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest<HTMLElement>(SELECTABLE) ?? null;
}

// What a block says, without the words a correction struck out and without its
// own labels and buttons.
function readableText(node: Node): string {
  const root = document.createElement("div");
  root.append(node.cloneNode(true));
  for (const extra of root.querySelectorAll("del,button,h3")) extra.remove();
  return (root.textContent ?? "").replace(/ {2,}/g, " ").trim();
}

// Pull from the current selection: the selected text + the full text of its
// enclosing readable block + where it came from + the end's viewport
// coordinates. Snapshots strings only, never holds a Range — every action works
// off the snapshot, no need to write back the DOM selection.
function readPick(container: HTMLElement): Pick | null {
  const block = selectionBlock(container);
  const selection = window.getSelection();
  if (!block || !selection || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const picked = range.cloneContents();
  const text =
    (picked.querySelector("del") && readableText(picked)) ||
    selection.toString().trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return null; // punctuation alone
  const rects = range.getClientRects();
  const last = rects[rects.length - 1];
  if (!last) return null;
  const source = block.closest<HTMLElement>("[data-turn-id]");
  return {
    selection: text,
    context: readableText(block) || text,
    turnId: source?.dataset.turnId,
    conversationId: block.closest<HTMLElement>("[data-conversation-id]")
      ?.dataset.conversationId,
    nested: !!block.closest(".detail-panel"),
    anchor: { left: last.right, top: last.top, bottom: last.bottom },
  };
}

const GAP = 8; // space between the selection and the island
const MARGIN = 8; // keep the island this far from the viewport edges

// Below the selection, or above it when there is no room below, and never past
// the window edge.
function place(anchor: Anchor, width: number, height: number) {
  const left = Math.min(
    Math.max(MARGIN, anchor.left - width / 2),
    Math.max(MARGIN, window.innerWidth - width - MARGIN),
  );
  const below = anchor.bottom + GAP;
  const top =
    below + height + MARGIN <= window.innerHeight
      ? below
      : Math.max(MARGIN, anchor.top - GAP - height);
  return { left, top };
}

// Select a word or sentence in anything readable → look it up in its context or
// hear it. The answer opens in the detail area, so the text stays in view.
export function AnnotationIsland({
  containerRef,
}: {
  containerRef: RefObject<HTMLElement | null>;
}) {
  const { t } = useTranslation();
  const [pick, setPick] = useState<Pick | null>(null);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const dismiss = useCallback(() => {
    setPick(null);
    setPosition(null);
    // Clear leftover highlights, otherwise clicking blank space (mousedown
    // already closed it) lets the following mouseup treat it as a valid
    // selection and reopen the island. Never touch a selection or caret outside
    // readable text, such as the composer's.
    const container = containerRef.current;
    if (container && selectionBlock(container))
      window.getSelection()?.removeAllRanges();
  }, [containerRef]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const currentContainer = container;
    let selectionFrame = 0;
    let pointerSelecting = false;

    // Selection ends: only a mouseup outside the island recomputes it.
    function onMouseUp(e: MouseEvent) {
      pointerSelecting = false;
      if (rootRef.current?.contains(e.target as Node)) return;
      const next = readPick(currentContainer);
      if (next) setPick(next);
      else dismiss();
    }

    function onSelectionChange() {
      if (pointerSelecting) return;
      if (selectionFrame) window.cancelAnimationFrame(selectionFrame);
      selectionFrame = window.requestAnimationFrame(() => {
        selectionFrame = 0;
        const next = readPick(currentContainer);
        if (next) setPick(next);
      });
    }

    // A mousedown outside the island closes it immediately (including starting a
    // new selection). Clicks inside are handled by the buttons.
    function onMouseDown(e: MouseEvent) {
      pointerSelecting = true;
      if (rootRef.current?.contains(e.target as Node)) return;
      dismiss();
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || !rootRef.current) return;
      e.preventDefault(); // this Escape closes the island, not the detail behind it
      dismiss();
    }

    function onScroll() {
      if (rootRef.current) dismiss();
    }

    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    // Scroll events don't bubble; capture hears every scroller in the shell.
    currentContainer.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      currentContainer.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", dismiss);
      if (selectionFrame) window.cancelAnimationFrame(selectionFrame);
    };
  }, [containerRef, dismiss]);

  useLayoutEffect(() => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (pick && rect) setPosition(place(pick.anchor, rect.width, rect.height));
  }, [pick]);

  if (!pick) return null;

  // position: fixed coordinates come from getClientRects()'s viewport coords.
  // Portaling to body makes the fixed positioning relative to the viewport —
  // otherwise an ancestor's backdrop-filter establishes a containing block and
  // offsets the island. No entrance animation: during an opacity fade-in WebKit
  // temporarily disables backdrop-filter, so the frosted glass would flash.
  return createPortal(
    <div
      ref={rootRef}
      role="toolbar"
      aria-label={t("annotationIsland.ariaLabel")}
      className="fixed z-[400] flex items-center gap-0.5 rounded-lg border border-border/60 bg-popover/85 p-1 shadow-modal-small backdrop-blur-2xl backdrop-saturate-150 supports-[backdrop-filter]:bg-popover/75"
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        visibility: position ? "visible" : "hidden",
      }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {!isAgentHidden("builtin:transformer:translate") && (
        <Button
          variant="action"
          size="action"
          onClick={() => {
            emitAppEvent("lookup-requested", {
              term: pick.selection,
              context: pick.context,
              conversationId: pick.conversationId,
              turnId: pick.turnId,
              nested: pick.nested,
            });
            dismiss();
          }}
        >
          <TextSearchIcon className="size-4" />
          {t("lookup.title")}
        </Button>
      )}
      <SpeakButton key={pick.selection} text={pick.selection} />
    </div>,
    document.body,
  );
}
