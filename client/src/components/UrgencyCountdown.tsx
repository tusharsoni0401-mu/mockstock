import { useEffect, useRef, useState } from "react";
import { haptic } from "../haptics";

/**
 * Trading-window countdown that escalates as time runs out (gold ≤30s, pulsing
 * red ≤10s) and fires one warning haptic at the 10s mark. Urgency is about *that
 * the window is closing*, never which way to trade. Replaces the plain Countdown
 * inside the LIVE pill.
 */
export function UrgencyCountdown({ endsAt }: { endsAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  const warnedRef = useRef(false);

  useEffect(() => {
    if (endsAt == null) {
      warnedRef.current = false;
      return;
    }
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [endsAt]);

  useEffect(() => {
    if (endsAt == null) return;
    const total = Math.ceil(Math.max(0, endsAt - now) / 1000);
    if (total > 10) warnedRef.current = false;
    else if (total > 0 && !warnedRef.current) {
      warnedRef.current = true;
      haptic("warning");
    }
  }, [now, endsAt]);

  if (endsAt == null) return null;
  const total = Math.ceil(Math.max(0, endsAt - now) / 1000);
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  const tier = total <= 10 ? "urgent-hard" : total <= 30 ? "urgent-soft" : "";
  return (
    <span className={tier} style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>
      {mm}:{String(ss).padStart(2, "0")}
    </span>
  );
}
