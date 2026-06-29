import { Odometer } from "./Odometer";
import { EquitySparkline } from "./EquitySparkline";
import { fmtSigned, fmtPct } from "../format";

/**
 * Session P&L vs the equity captured on join (mark-to-last — never FV). This is
 * the self-competition spine that replaces a leaderboard: you race your own
 * starting point, not other students. The visible number is aria-hidden and a
 * separate polite live-region carries the settled value so screen readers aren't
 * flooded by the per-frame count-up.
 */
export function PnLTicker({
  pnlCents,
  pnlPct,
  series,
}: {
  pnlCents: number | null;
  pnlPct: number | null;
  series: number[];
}) {
  const dir = pnlCents == null ? "" : pnlCents > 0 ? "up" : pnlCents < 0 ? "down" : "";
  return (
    <div className="pnl-card">
      <div className={`pnl ${dir}`} aria-hidden="true">
        <span className="label">Session P&amp;L</span>
        {pnlCents == null ? (
          <span className="amt">—</span>
        ) : (
          <Odometer className="amt" value={pnlCents} format={fmtSigned} />
        )}
        {pnlPct != null && <span className="pct">{fmtPct(pnlPct)}</span>}
      </div>
      <span className="sr-only" aria-live="polite">
        {pnlCents == null ? "" : `Session P and L ${fmtSigned(pnlCents)}`}
      </span>
      <EquitySparkline series={series} />
    </div>
  );
}
