import type { RoundStat } from "../types";
import { fmt } from "../format";

/**
 * The pedagogical centerpiece: volume-weighted average trade price per round
 * plotted against the fundamental value. The gap above the dashed FV line is
 * the bubble; its collapse near the final round is the pop.
 */
export function BubbleChart({
  roundStats,
  totalRounds,
  height = 220,
}: {
  roundStats: RoundStat[];
  totalRounds: number;
  height?: number;
}) {
  const W = 600;
  const H = height;
  const pad = { l: 50, r: 14, t: 14, b: 30 };

  const fv = roundStats[0]?.fundamentalValueCents ?? 600;
  const vwaps = roundStats.filter((r) => r.vwapCents != null).map((r) => r.vwapCents as number);
  const all = [...vwaps, fv];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const range = Math.max(1, max - min);
  const lo = min - range * 0.15;
  const hi = max + range * 0.15;

  const x = (round: number) =>
    pad.l + ((round - 1) / Math.max(1, totalRounds - 1)) * (W - pad.l - pad.r);
  const y = (c: number) => pad.t + (1 - (c - lo) / (hi - lo)) * (H - pad.t - pad.b);

  const linePts = roundStats
    .filter((r) => r.vwapCents != null)
    .map((r) => `${x(r.round)},${y(r.vwapCents as number)}`)
    .join(" ");

  const maxVol = Math.max(1, ...roundStats.map((r) => r.volume));
  const fvY = y(fv);
  const hasData = vwaps.length > 0;

  return (
    <div className="card">
      <h2>Bubble Chart — Avg Price vs Fundamental (per round)</h2>
      {!hasData ? (
        <p className="sub">No trades recorded yet. Once rounds trade, the price path appears here against the {fmt(fv)} fundamental.</p>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="bubble chart">
          <line x1={pad.l} y1={pad.t} x2={pad.l} y2={H - pad.b} stroke="var(--line)" />
          <line x1={pad.l} y1={H - pad.b} x2={W - pad.r} y2={H - pad.b} stroke="var(--line)" />
          <text x={pad.l - 6} y={y(hi) + 4} fontSize="10" fill="var(--muted)" textAnchor="end">{fmt(Math.round(hi))}</text>
          <text x={pad.l - 6} y={y(lo) + 4} fontSize="10" fill="var(--muted)" textAnchor="end">{fmt(Math.round(lo))}</text>

          {/* volume bars (faint) */}
          {roundStats.map((r) => {
            const bw = (W - pad.l - pad.r) / totalRounds / 2;
            const h = (r.volume / maxVol) * (H - pad.t - pad.b) * 0.5;
            return (
              <rect
                key={`v${r.round}`}
                x={x(r.round) - bw / 2}
                y={H - pad.b - h}
                width={bw}
                height={h}
                fill="var(--panel-2)"
              />
            );
          })}

          {/* fundamental value reference */}
          <line x1={pad.l} y1={fvY} x2={W - pad.r} y2={fvY} stroke="var(--gold)" strokeDasharray="6 4" />
          <text x={W - pad.r} y={fvY - 5} fontSize="10" fill="var(--gold)" textAnchor="end">FV {fmt(fv)}</text>

          {/* vwap path */}
          <polyline points={linePts} fill="none" stroke="var(--accent)" strokeWidth="2" />
          {roundStats
            .filter((r) => r.vwapCents != null)
            .map((r) => (
              <circle
                key={`p${r.round}`}
                cx={x(r.round)}
                cy={y(r.vwapCents as number)}
                r={3}
                fill={(r.vwapCents as number) > fv ? "var(--red)" : "var(--green)"}
              />
            ))}

          {/* x labels */}
          {Array.from({ length: totalRounds }, (_, i) => i + 1).map((rnd) => (
            <text key={`x${rnd}`} x={x(rnd)} y={H - pad.b + 14} fontSize="9" fill="var(--muted)" textAnchor="middle">
              {rnd}
            </text>
          ))}
        </svg>
      )}
      <div className="legend">
        <span><span className="swatch" style={{ background: "var(--accent)" }} />avg price (VWAP)</span>
        <span><span className="swatch" style={{ background: "var(--gold)" }} />fundamental value</span>
        <span><span className="swatch" style={{ background: "var(--panel-2)", height: 10 }} />volume</span>
      </div>
    </div>
  );
}
