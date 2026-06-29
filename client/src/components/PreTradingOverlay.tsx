import { useEffect, useRef, useState } from "react";
import type { PublicState } from "../types";

/**
 * Full-screen "get ready" countdown shown to EVERYONE during the PreTrading phase.
 * It counts down to the server's absolute `tradingStartsAt`, corrected for this
 * client's clock skew, so a laggy client and a fast client both reach zero at the
 * same true moment — and the server itself opens the window at that instant.
 */
export function PreTradingOverlay({ state }: { state: PublicState | null }) {
  const [now, setNow] = useState(() => Date.now());
  const skewRef = useRef(0);
  const startsAt = state?.tradingStartsAt ?? null;
  const serverNow = state?.serverNow ?? null;

  // Estimate (server clock − client clock) when a fresh state arrives.
  useEffect(() => {
    if (startsAt != null && serverNow != null) skewRef.current = serverNow - Date.now();
  }, [startsAt, serverNow]);

  useEffect(() => {
    if (startsAt == null) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [startsAt]);

  if (!state || state.phase !== "PreTrading" || startsAt == null) return null;

  const remMs = Math.max(0, startsAt - (now + skewRef.current));
  const secs = Math.ceil(remMs / 1000);

  return (
    <div className="overlay">
      <div className="overlay-card">
        <div className="overlay-label">Round {state.round} · bidding opens in</div>
        <div className="overlay-count">{secs > 0 ? secs : "GO"}</div>
        <div className="sub">Get ready — orders open for everyone at the same moment.</div>
      </div>
    </div>
  );
}
