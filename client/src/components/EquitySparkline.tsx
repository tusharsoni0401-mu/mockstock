import { useMemo } from "react";

/**
 * Tiny SVG sparkline of the student's own per-round equity (mark-to-last). No
 * axes, no fundamental value — just the shape of your own journey.
 */
export function EquitySparkline({
  series,
  w = 120,
  h = 30,
}: {
  series: number[];
  w?: number;
  h?: number;
}) {
  const { line, color } = useMemo(() => {
    if (series.length < 2) return { line: "", color: "var(--muted)" };
    const min = Math.min(...series);
    const max = Math.max(...series);
    const range = Math.max(1, max - min);
    const n = series.length;
    const pts = series.map((v, i) => {
      const x = (i / (n - 1)) * w;
      const y = h - ((v - min) / range) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return { line: pts.join(" "), color: series[n - 1] >= series[0] ? "var(--pos)" : "var(--neg)" };
  }, [series, w, h]);

  if (series.length < 2) return null;
  return (
    <svg
      className="sparkline"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="your equity trend this session"
    >
      <polyline
        points={line}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
