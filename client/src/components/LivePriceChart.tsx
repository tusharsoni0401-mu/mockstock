import { useMemo } from "react";
import type { TickerEntry } from "../types";
import { fmt } from "../format";

/**
 * Immersive live price chart for the student terminal. Plots executed trade prices
 * as an animated area + line that extends as new trades arrive. Deliberately shows
 * NO fundamental-value reference — students trade on price action only.
 */
export function LivePriceChart({ trades, height = 300 }: { trades: TickerEntry[]; height?: number }) {
  const W = 760;
  const H = height;
  const pad = { l: 54, r: 16, t: 16, b: 24 };

  const { linePts, areaPts, x, y, lo, hi, last, prev, roundMarks, up } = useMemo(() => {
    const prices = trades.map((t) => t.priceCents);
    const minP = prices.length ? Math.min(...prices) : 0;
    const maxP = prices.length ? Math.max(...prices) : 1;
    const range = Math.max(1, maxP - minP);
    const lo = minP - range * 0.15;
    const hi = maxP + range * 0.15;
    const n = trades.length;
    const x = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - pad.l - pad.r));
    const y = (c: number) => pad.t + (1 - (c - lo) / (hi - lo)) * (H - pad.t - pad.b);

    const linePts = trades.map((t, i) => `${x(i)},${y(t.priceCents)}`).join(" ");
    const areaPts = n
      ? `${pad.l},${H - pad.b} ${linePts} ${x(n - 1)},${H - pad.b}`
      : "";

    // round boundary markers (where the round number increments)
    const roundMarks: { xPos: number; round: number }[] = [];
    for (let i = 1; i < n; i++) {
      if (trades[i].round !== trades[i - 1].round) roundMarks.push({ xPos: x(i), round: trades[i].round });
    }

    const last = prices[n - 1] ?? null;
    const prev = prices[n - 2] ?? null;
    const up = last != null && prev != null ? last >= prev : true;
    return { linePts, areaPts, x, y, lo, hi, last, prev, roundMarks, up };
  }, [trades]);

  const stroke = up ? "#4be39b" : "#ff6b6b";
  const n = trades.length;

  return (
    <div className="glass glass-pad chart-wrap">
      <h2>Market Price · live</h2>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="live market price">
        <defs>
          <linearGradient id="lpcFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* axes */}
        <line x1={pad.l} y1={pad.t} x2={pad.l} y2={H - pad.b} stroke="rgba(255,255,255,0.10)" />
        <line x1={pad.l} y1={H - pad.b} x2={W - pad.r} y2={H - pad.b} stroke="rgba(255,255,255,0.10)" />

        {n > 0 && (
          <>
            <text x={pad.l - 8} y={y(hi) + 4} fontSize="10" fill="var(--muted)" textAnchor="end">{fmt(Math.round(hi))}</text>
            <text x={pad.l - 8} y={(pad.t + (H - pad.b)) / 2} fontSize="10" fill="var(--muted)" textAnchor="end">{fmt(Math.round((hi + lo) / 2))}</text>
            <text x={pad.l - 8} y={y(lo) + 4} fontSize="10" fill="var(--muted)" textAnchor="end">{fmt(Math.round(lo))}</text>

            {roundMarks.map((m, i) => (
              <g key={i}>
                <line x1={m.xPos} y1={pad.t} x2={m.xPos} y2={H - pad.b} stroke="rgba(255,255,255,0.07)" strokeDasharray="3 4" />
                <text x={m.xPos + 3} y={pad.t + 10} fontSize="9" fill="rgba(255,255,255,0.35)">R{m.round}</text>
              </g>
            ))}

            <polygon points={areaPts} fill="url(#lpcFill)" />
            <polyline points={linePts} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />

            {last != null && (
              <g>
                <circle className="pulse-halo" cx={x(n - 1)} cy={y(last)} r={10} fill={stroke} />
                {/* key changes per new trade so the ping animation restarts */}
                <circle key={n} className="trade-ping" cx={x(n - 1)} cy={y(last)} r={4} fill={stroke} />
              </g>
            )}
          </>
        )}
      </svg>
      {n === 0 && <div className="chart-empty">Awaiting the first execution…</div>}
    </div>
  );
}
