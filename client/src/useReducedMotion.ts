import { useEffect, useState } from "react";

/**
 * Tracks the user's `prefers-reduced-motion` setting. The CSS gate in index.css
 * neutralizes DOM animations, but canvas/rAF effects (confetti, count-ups) can't
 * be stopped by CSS — they read this hook to render statically instead.
 */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(
    () =>
      typeof matchMedia === "function" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  return reduced;
}
