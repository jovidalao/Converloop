import { useLayoutEffect, useRef } from "react";

// Animate only the incoming content. Never snapshot the full WebView, delay
// navigation, or leave a suspended WebView holding an invisible first frame.
export function useWorkspaceMotion(
  page: string,
  settings: boolean,
  compact: boolean,
) {
  const main = useRef<HTMLElement>(null);
  const last = useRef({ page, settings, compact });
  useLayoutEffect(() => {
    const prev = last.current;
    last.current = { page, settings, compact };
    const pane = main.current?.querySelector<HTMLElement>(
      ".codex-secondary-view, .codex-chat-view[data-hidden=false]",
    );
    if (
      !pane ||
      document.hidden ||
      !pane.animate ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      (prev.page === page && prev.compact === compact)
    )
      return;
    const drill = settings !== prev.settings;
    const resize = compact !== prev.compact;
    const x = !resize && drill ? (settings ? 12 : -12) : 0;
    const y = resize || drill ? 0 : 4;
    const animation = pane.animate(
      [
        { opacity: 0.82, transform: `translate(${x}px,${y}px)` },
        { opacity: 1, transform: "translate(0,0)" },
      ],
      { duration: drill ? 180 : 135, easing: "cubic-bezier(.2,.75,.25,1)" },
    );
    return () => animation.cancel();
  }, [page, settings, compact]);
  return main;
}
