import { useEffect, useRef, useState } from "react";
import type { PublicState } from "../types";
import { haptic } from "../haptics";

/**
 * Full-screen "get ready" countdown shown to EVERYONE during the PreTrading phase.
 * It counts down to the server's absolute `tradingStartsAt`, corrected for this
 * client's clock skew, so a laggy client and a fast client both reach zero at the
 * same true moment — and the server itself opens the window at that instant.
 */
export function PreTradingOverlay({ state }: { state: PublicState | null }) {
  const [now, setNow] = useState(() => Date.now());
  const skewRef = useRef(0);
  const tickRef = useRef(-1);
  const startsAt = state?.tradingStartsAt ?? null;
  const serverNow = state?.serverNow ?? null;
  const phase = state?.phase;

  // Estimate (server clock − client clock) when a fresh state arrives.
  useEffect(() => {
    if (startsAt != null && serverNow != null) skewRef.current = serverNow - Date.now();
  }, [startsAt, serverNow]);

  useEffect(() => {
    if (startsAt == null) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [startsAt]);

  // Curiosity-gap escalation: one haptic tick per second over the final 3s.
  useEffect(() => {
    if (phase !== "PreTrading" || startsAt == null) return;
    const secs = Math.ceil(Math.max(0, startsAt - (Date.now() + skewRef.current)) / 1000);
    if (secs <= 3 && secs > 0 && tickRef.current !== secs) {
      tickRef.current = secs;
      haptic("tap");
    }
  }, [now, phase, startsAt]);

  if (!state || state.phase !== "PreTrading" || startsAt == null) return null;

  const remMs = Math.max(0, startsAt - (now + skewRef.current));
  const secs = Math.ceil(remMs / 1000);
  const go = secs <= 0;

  return (
    <div className="overlay">
      <div className="overlay-card">
        <div className="overlay-label">Round {state.round} · bidding opens in</div>
        <div className="overlay-count" style={go ? { color: "var(--pos)" } : undefined}>
          {go ? "GO" : secs}
        </div>
        <div className="sub">
          {go ? "Market open — make your move." : "Get ready — orders open for everyone at the same instant."}
        </div>
      </div>
    </div>
  );
}
