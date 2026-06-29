import type { TickerEntry } from "../types";
import { fmt } from "../format";

/** Recent trade prices as a line, with the fundamental value as a dashed reference. */
export function PriceChart({
  ticker,
  fvCents,
  height = 160,
}: {
  ticker: TickerEntry[];
  fvCents: number;
  height?: number;
}) {
  const W = 600;
  const H = height;
  const pad = { l: 46, r: 12, t: 12, b: 22 };
  const prices = ticker.map((t) => t.priceCents);
  const all = [...prices, fvCents];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const range = Math.max(1, max - min);
  const lo = min - range * 0.12;
  const hi = max + range * 0.12;

  const x = (i: number) =>
    pad.l + (ticker.length <= 1 ? 0 : (i / (ticker.length - 1)) * (W - pad.l - pad.r));
  const y = (c: number) => pad.t + (1 - (c - lo) / (hi - lo)) * (H - pad.t - pad.b);

  const fvY = y(fvCents);
  const points = ticker.map((t, i) => `${x(i)},${y(t.priceCents)}`).join(" ");
  const last = ticker[ticker.length - 1]?.priceCents ?? null;

  return (
    <div className="card">
      <h2>Trade Price vs Fundamental Value</h2>
      {ticker.length === 0 ? (
        <p className="sub">No trades yet. The dashed line marks the fundamental value ({fmt(fvCents)}).</p>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="trade price chart">
          {/* axes */}
          <line x1={pad.l} y1={pad.t} x2={pad.l} y2={H - pad.b} stroke="var(--line)" />
          <line x1={pad.l} y1={H - pad.b} x2={W - pad.r} y2={H - pad.b} stroke="var(--line)" />
          {/* y labels */}
          <text x={pad.l - 6} y={y(hi) + 4} fontSize="10" fill="var(--muted)" textAnchor="end">
            {fmt(Math.round(hi))}
          </text>
          <text x={pad.l - 6} y={y(lo) + 4} fontSize="10" fill="var(--muted)" textAnchor="end">
            {fmt(Math.round(lo))}
          </text>
          {/* fundamental value line */}
          <line
            x1={pad.l}
            y1={fvY}
            x2={W - pad.r}
            y2={fvY}
            stroke="var(--gold)"
            strokeDasharray="6 4"
          />
          <text x={W - pad.r} y={fvY - 5} fontSize="10" fill="var(--gold)" textAnchor="end">
            FV {fmt(fvCents)}
          </text>
          {/* price line + points */}
          <polyline points={points} fill="none" stroke="var(--accent)" strokeWidth="2" />
          {ticker.map((t, i) => (
            <circle
              key={i}
              cx={x(i)}
              cy={y(t.priceCents)}
              r={2.5}
              fill={t.priceCents > fvCents ? "var(--red)" : "var(--green)"}
            />
          ))}
        </svg>
      )}
      <div className="legend">
        <span><span className="swatch" style={{ background: "var(--accent)" }} />trade price</span>
        <span><span className="swatch" style={{ background: "var(--gold)" }} />fundamental value</span>
        {last != null && (
          <span style={{ marginLeft: "auto" }}>
            last <strong className={last > fvCents ? "over-fv" : "under-fv"}>{fmt(last)}</strong>
            {last > fvCents ? `  (+${fmt(last - fvCents)} bubble)` : ""}
          </span>
        )}
      </div>
    </div>
  );
}
