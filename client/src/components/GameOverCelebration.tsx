import { useEffect, useState } from "react";
import type { StudentVitals } from "../useStudentVitals";
import { Confetti } from "./Confetti";
import { EquitySparkline } from "./EquitySparkline";
import { Odometer } from "./Odometer";
import { fmtSigned } from "../format";

/** A self-referential descriptor from the student's OWN equity path — never a
 *  peer comparison and never FV-derived. */
function describe(v: StudentVitals): string {
  const s = v.equitySeries;
  const pnl = v.pnlCents ?? 0;
  if (s.length < 2) return "Trader";
  let swings = 0;
  for (let i = 1; i < s.length; i++) swings += Math.abs(s[i] - s[i - 1]);
  const avgSwing = swings / (s.length - 1);
  const vol = avgSwing / Math.max(1, v.baselineCents ?? 1);
  if (pnl > 0 && vol < 0.05) return "Steady hand";
  if (pnl > 0) return "Bold trader";
  if (vol < 0.05) return "Patient holder";
  return "Risk taker";
}

/**
 * Peak-end finale on GameOver/Liquidation: the end dominates the remembered whole
 * (Kahneman et al. 1993). Shows the student's own session P&L (mark-to-last), an
 * equity sparkline, an earned self-referential tag, and confetti on a positive
 * result. No leaderboard, no FV.
 */
export function GameOverCelebration({
  active,
  vitals,
}: {
  active: boolean;
  vitals: StudentVitals;
}) {
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!active) setDismissed(false);
  }, [active]);

  if (!active || dismissed) return null;
  const pnl = vitals.pnlCents ?? 0;
  const positive = pnl >= 0;
  return (
    <>
      <Confetti fire={positive} />
      <div className="overlay celebrate" role="dialog" aria-modal="true" aria-label="session complete">
        <div className="finale-card glass glass-pad">
          <div className="overlay-label">Session complete</div>
          <div className={`finale-pnl ${positive ? "pos" : "neg"}`}>
            <Odometer value={pnl} format={fmtSigned} />
          </div>
          <div className="sub">your session P&amp;L · marked to last</div>
          <div style={{ display: "flex", justifyContent: "center", marginTop: 12 }}>
            <EquitySparkline series={vitals.equitySeries} w={280} h={64} />
          </div>
          <div className="finale-tag">{describe(vitals)}</div>
          <div style={{ marginTop: 16 }}>
            <button className="primary" onClick={() => setDismissed(true)}>
              Close
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
