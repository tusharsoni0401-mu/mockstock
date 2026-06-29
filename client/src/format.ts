export function fmt(cents: number | null | undefined): string {
  if (cents == null) return "—";
  const neg = cents < 0;
  const v = Math.abs(cents) / 100;
  return `${neg ? "-" : ""}$${v.toFixed(2)}`;
}

/** Parse a dollar string ("6.50") into integer cents (650). null if invalid. */
export function dollarsToCents(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100);
}

export function centsToDollarsInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** Signed money for P&L: "+$1.20" / "-$0.40" / "$0.00". */
export function fmtSigned(cents: number | null | undefined): string {
  if (cents == null) return "—";
  const sign = cents > 0 ? "+" : cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
}

/** Signed percent from a fraction (0.032 -> "+3.2%"). */
export function fmtPct(ratio: number | null | undefined): string {
  if (ratio == null || !Number.isFinite(ratio)) return "—";
  const sign = ratio > 0 ? "+" : "";
  return `${sign}${(ratio * 100).toFixed(1)}%`;
}
