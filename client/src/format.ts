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
