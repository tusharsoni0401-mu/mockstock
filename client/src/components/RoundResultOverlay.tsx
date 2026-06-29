import { useEffect } from "react";
import type { RevealMoment } from "../useStudentVitals";
import { Odometer } from "./Odometer";
import { fmt } from "../format";

const TTL_MS = 2600;

/**
 * The headline round beats: the dividend payout (variable-ratio reward) and the
 * survival roll (loss-aversion peak). Shows ONE reveal at a time (the head of the
 * queue); the consumer acks to advance, so dividend then survival play in order
 * and never stack with each other or the pre-trading overlay. Auto-dismisses or
 * dismiss by click / Esc.
 */
export function RoundResultOverlay({
  reveal,
  onClose,
}: {
  reveal: RevealMoment | null;
  onClose: (id: number) => void;
}) {
  useEffect(() => {
    if (!reveal) return;
    const t = setTimeout(() => onClose(reveal.id), TTL_MS);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(reveal.id);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [reveal, onClose]);

  if (!reveal) return null;

  if (reveal.kind === "dividend") {
    return (
      <div
        className="overlay celebrate"
        role="dialog"
        aria-modal="true"
        aria-label="dividend paid"
        onClick={() => onClose(reveal.id)}
      >
        <div className="reveal-card">
          <div className="reveal-emoji">💰</div>
          <div className="reveal-sub">Round {reveal.round} dividend</div>
          <Odometer
            className="reveal-amount pos"
            value={reveal.cashDeltaCents ?? 0}
            format={(n) => `+${fmt(Math.round(n))}`}
          />
          <div className="reveal-sub">paid to your account</div>
        </div>
      </div>
    );
  }

  const lost = reveal.cupsLost ?? 0;
  const survived = lost === 0;
  return (
    <div
      className={`overlay ${survived ? "celebrate" : "anxious"}`}
      role="dialog"
      aria-modal="true"
      aria-label="survival check"
      onClick={() => onClose(reveal.id)}
    >
      <div className="reveal-card">
        <div className="reveal-emoji">{survived ? "🛡️" : "💥"}</div>
        <div className="reveal-head">
          {survived ? "All cups survived" : `Lost ${lost} ${lost === 1 ? "cup" : "cups"}`}
        </div>
        <div className="reveal-sub">Round {reveal.round} survival check</div>
      </div>
    </div>
  );
}
