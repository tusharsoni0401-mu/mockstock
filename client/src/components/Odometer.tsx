import { useEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "../useReducedMotion";

const now = () => (typeof performance !== "undefined" ? performance.now() : 0);
const easeOutCubic = (p: number) => 1 - Math.pow(1 - p, 3);

/**
 * Smoothly counts a number from its old value to its new one over ~420ms and
 * renders it through `format`. Robust by construction (animates the value, not
 * digit strips — no baseline/alignment issues). Rapid updates retarget from the
 * current displayed value rather than jumping. Renders instantly under
 * prefers-reduced-motion.
 */
export function Odometer({
  value,
  format,
  className,
  duration = 420,
}: {
  value: number;
  format: (n: number) => string;
  className?: string;
  duration?: number;
}) {
  const reduced = usePrefersReducedMotion();
  const [display, setDisplay] = useState(value);
  const displayRef = useRef(value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (reduced) {
      displayRef.current = value;
      setDisplay(value);
      return;
    }
    const from = displayRef.current;
    const to = value;
    if (from === to) return;
    const start = now();
    const step = (t: number) => {
      const p = duration <= 0 ? 1 : Math.min(1, (t - start) / duration);
      const v = from + (to - from) * easeOutCubic(p);
      displayRef.current = v;
      setDisplay(v);
      if (p < 1) rafRef.current = requestAnimationFrame(step);
      else rafRef.current = null;
    };
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [value, reduced, duration]);

  return (
    <span className={className} style={{ fontVariantNumeric: "tabular-nums" }}>
      {format(reduced ? value : display)}
    </span>
  );
}
