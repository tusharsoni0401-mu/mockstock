import type { GameConfig } from "../types";

/**
 * Survival probability per round, p = (sides - destroyFaces) / sides.
 * Default: (6 - 1) / 6 = 5/6.
 */
export function survivalProbability(cfg: GameConfig): number {
  return (cfg.survivalDieSides - cfg.survivalDestroyFaces) / cfg.survivalDieSides;
}

/**
 * Fundamental value (in cents) of one asset alive at the START of round `n`
 * (about to receive round n's dividend), for n in 1..N.
 *
 * Assumption: NO monetary time-discounting; future cash flows are weighted ONLY
 * by survival probability (standard classroom convention).
 *
 *   Closed form:  FV_n = d * (1 - p^k) / (1 - p)  +  L * p^k,   k = N - n + 1
 *
 * With the default parameters L = d/(1-p) (i.e. $6 = $1 / (1/6)), so the formula
 * collapses to a CONSTANT $6.00 for every round — the bubble measuring stick.
 * This implementation stays correct (and round-varying) if the professor changes
 * d, p, L, or N. See "Fundamental Value — Developer Specification" in docs/PRD.md.
 */
export function fvAtStartOfRoundCents(n: number, cfg: GameConfig): number {
  const N = cfg.totalRounds;
  const d = cfg.dividendCents;
  const L = cfg.liquidationCents;
  const p = survivalProbability(cfg);
  const k = N - n + 1; // rounds remaining inclusive of round n

  if (k <= 0) return L; // past the final round: only the (certain) redemption remains

  let dividendsPV: number;
  if (p === 1) {
    dividendsPV = d * k; // degenerate: assets never die
  } else {
    dividendsPV = (d * (1 - Math.pow(p, k))) / (1 - p);
  }
  const terminalPV = L * Math.pow(p, k);
  return Math.round(dividendsPV + terminalPV);
}

export interface FvSeriesPoint {
  round: number;
  fvCents: number;
}

/** FV per round (1..N) plus whether it is constant — used by the create dialog preview. */
export function fvSeries(cfg: GameConfig): {
  points: FvSeriesPoint[];
  constant: boolean;
  perpetuityCents: number;
} {
  const points: FvSeriesPoint[] = [];
  for (let n = 1; n <= cfg.totalRounds; n++) {
    points.push({ round: n, fvCents: fvAtStartOfRoundCents(n, cfg) });
  }
  const first = points[0]?.fvCents ?? cfg.liquidationCents;
  const constant = points.every((p) => p.fvCents === first);
  const p = survivalProbability(cfg);
  // Survival-weighted perpetuity d/(1-p); FV is constant exactly when L equals it.
  const perpetuityCents = p >= 1 ? Number.POSITIVE_INFINITY : Math.round(cfg.dividendCents / (1 - p));
  return { points, constant, perpetuityCents };
}

/**
 * The FV reference shown during round `round`'s trading window equals the value
 * of an asset that has already received this round's dividend and survived its
 * check — i.e. the value entering the next round. With default params this is
 * still exactly $6.00.
 */
export function referenceFvCents(round: number, cfg: GameConfig): number {
  if (round <= 0) return fvAtStartOfRoundCents(1, cfg);
  if (round >= cfg.totalRounds) return cfg.liquidationCents;
  return fvAtStartOfRoundCents(round + 1, cfg);
}
