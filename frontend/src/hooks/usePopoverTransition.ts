import { useEffect, useRef, useState, type AnimationEvent } from "react";

export function usePopoverTransition(open: boolean, exitDurationMs = 120) {
  const [rendered, setRendered] = useState(open);
  const [state, setState] = useState<"open" | "closing">("open");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (open) {
      setRendered(true);
      setState("open");
      return;
    }

    if (!rendered) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

    if (prefersReducedMotion) {
      setRendered(false);
      return;
    }

    setState("closing");
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setRendered(false);
    }, exitDurationMs + 30);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [open, rendered, exitDurationMs]);

  const handleAnimationEnd = (e: AnimationEvent) => {
    if (e.target === e.currentTarget && state === "closing") {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setRendered(false);
    }
  };

  return { rendered, state, handleAnimationEnd };
}
