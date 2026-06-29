import type { GameConfig } from "./types";

// Phase 0 uses fixed defaults (Appendix C of the PRD). A configurable-params
// UI is Phase 2; the engine already reads every value from GameConfig so the
// only change later is where the config comes from.
export const DEFAULT_CONFIG: GameConfig = {
  totalRounds: 10,
  initialCashCents: 2000, // $20.00
  initialAssets: 4,
  dividendCents: 100, // $1.00
  survivalDieSides: 6,
  survivalDestroyFaces: 1, // a roll of 1 destroys (1/6)
  liquidationCents: 600, // $6.00
  tradingWindowSeconds: 120,
  preTradingSeconds: 5, // 5s synced "get ready" countdown before bidding opens
  mechanism: "cda", // continuous double auction (auto-match) by default
  brokerSubmode: "from_book",
};

// Defensive bounds for the skeleton (anti-fat-finger; Appendix C tunables).
export const MIN_PRICE_CENTS = 1;
export const MAX_PRICE_CENTS = 100000; // $1,000 hard ceiling
export const MAX_ORDER_QTY = 1000;

// Per-field bounds for professor-supplied config. Single source of truth, reused
// by both the create route and the FV-preview endpoint.
export const CONFIG_BOUNDS = {
  totalRounds: { min: 1, max: 50 },
  initialCashCents: { min: 0, max: 100_000_000 },
  initialAssets: { min: 0, max: 100_000 },
  dividendCents: { min: 0, max: 1_000_000 },
  survivalDieSides: { min: 2, max: 100 },
  liquidationCents: { min: 0, max: 100_000_000 },
  tradingWindowSeconds: { min: 5, max: 3600 },
  preTradingSeconds: { min: 0, max: 60 },
} as const;

function clampInt(value: unknown, lo: number, hi: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Coerce + clamp an untrusted partial config into a valid GameConfig. Guarantees
 * every invariant the engine and FV math rely on (integers, non-negative money,
 * 1 <= survival faces that destroy <= sides-1 so survival probability stays in (0,1)).
 */
export function sanitizeConfig(partial: Partial<Record<keyof GameConfig, unknown>> = {}): GameConfig {
  const b = CONFIG_BOUNDS;
  const d = DEFAULT_CONFIG;
  const sides = clampInt(partial.survivalDieSides, b.survivalDieSides.min, b.survivalDieSides.max, d.survivalDieSides);
  // At least one surviving face (destroyFaces <= sides-1) so p > 0; at least 0.
  const destroyFaces = clampInt(partial.survivalDestroyFaces, 0, sides - 1, Math.min(d.survivalDestroyFaces, sides - 1));
  return {
    totalRounds: clampInt(partial.totalRounds, b.totalRounds.min, b.totalRounds.max, d.totalRounds),
    initialCashCents: clampInt(partial.initialCashCents, b.initialCashCents.min, b.initialCashCents.max, d.initialCashCents),
    initialAssets: clampInt(partial.initialAssets, b.initialAssets.min, b.initialAssets.max, d.initialAssets),
    dividendCents: clampInt(partial.dividendCents, b.dividendCents.min, b.dividendCents.max, d.dividendCents),
    survivalDieSides: sides,
    survivalDestroyFaces: destroyFaces,
    liquidationCents: clampInt(partial.liquidationCents, b.liquidationCents.min, b.liquidationCents.max, d.liquidationCents),
    tradingWindowSeconds: clampInt(partial.tradingWindowSeconds, b.tradingWindowSeconds.min, b.tradingWindowSeconds.max, d.tradingWindowSeconds),
    preTradingSeconds: clampInt(partial.preTradingSeconds, b.preTradingSeconds.min, b.preTradingSeconds.max, d.preTradingSeconds),
    // Anything other than the explicit "broker" falls back to CDA; CALL_MARKET and
    // other values are thereby rejected (OOS-7).
    mechanism: partial.mechanism === "broker" ? "broker" : "cda",
    brokerSubmode: partial.brokerSubmode === "manual_entry" ? "manual_entry" : "from_book",
  };
}
