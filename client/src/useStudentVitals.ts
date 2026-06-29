import { useCallback, useEffect, useRef, useState } from "react";
import type { UseSession } from "./useSession";
import type { ParticipantView, Phase } from "./types";
import { haptic } from "./haptics";

// ─────────────────────────────────────────────────────────────────────────────
// FV-SECRECY INVARIANT — DO NOT VIOLATE
// This hook may read ONLY these `me` fields:
//   cashCents, cashAvailableCents, cashReservedCents,
//   assets, assetsAvailable, assetsReserved,
//   portfolioAtLastCents, openOrders, id.
// It must NEVER read `me.portfolioAtFvCents` or `state.fundamentalValueCents`
// (or dividend/liquidation/survival-die config) — those would leak the hidden
// $6 fundamental value to students. All valuation here is mark-to-last only.
// ─────────────────────────────────────────────────────────────────────────────

export type FillSide = "bid" | "ask";

export interface FillEvent {
  id: number;
  side: FillSide;
  qty: number;
}

export interface RevealMoment {
  id: number;
  kind: "dividend" | "survival";
  round: number;
  cashDeltaCents?: number; // dividend: amount paid
  cupsLost?: number; // survival: cups lost (0 => all survived)
}

export interface StudentVitals {
  baselineCents: number | null; // equity captured on join (mark-to-last)
  pnlCents: number | null; // current equity - baseline
  pnlPct: number | null;
  equityCents: number | null; // current mark-to-last equity
  equitySeries: number[]; // per-round equity snapshots
  bestEquityCents: number | null; // personal best (self-competition target)
  fills: FillEvent[]; // queue; consumer drains via ackFill
  reveals: RevealMoment[]; // queue; consumer drains via ackReveal
  ackFill: (id: number) => void;
  ackReveal: (id: number) => void;
}

const SERIES_CAP = 64;

// Per-tab persistence so a page refresh mid-game keeps the session P&L baseline
// and equity sparkline instead of silently resetting them to the reconnect point.
function loadVitals(key: string): { baseline: number; series: number[] } | null {
  try {
    const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(key) : null;
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (typeof v?.baseline === "number" && Array.isArray(v?.series)) {
      return { baseline: v.baseline, series: v.series.filter((n: unknown) => typeof n === "number") };
    }
  } catch {
    /* ignore corrupt/blocked storage */
  }
  return null;
}
function saveVitals(key: string, baseline: number, series: number[]): void {
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(key, JSON.stringify({ baseline, series }));
    }
  } catch {
    /* private mode / quota — non-fatal */
  }
}

export function useStudentVitals(s: UseSession): StudentVitals {
  const me = s.me;
  const phase: Phase | null = s.state?.phase ?? null;
  const round = s.state?.round ?? 0;
  const code = s.state?.code ?? null;

  const [baselineCents, setBaselineCents] = useState<number | null>(null);
  const [equitySeries, setEquitySeries] = useState<number[]>([]);
  const [bestEquityCents, setBestEquityCents] = useState<number | null>(null);
  const [fills, setFills] = useState<FillEvent[]>([]);
  const [reveals, setReveals] = useState<RevealMoment[]>([]);

  const baselineRef = useRef<number | null>(null);
  const seriesRef = useRef<number[]>([]);
  const bestRef = useRef<number | null>(null);
  const idRef = useRef(1);
  const storageKeyRef = useRef<string | null>(null);

  const prevPhaseRef = useRef<Phase | null>(null);
  const prevMeRef = useRef<ParticipantView | null>(null);

  // per-round anchor: balances captured at RoundStart, BEFORE settlement, so the
  // dividend/survival deltas are race-proof against me:update arrival order.
  const anchorRef = useRef<{ round: number; cash: number; assets: number } | null>(null);
  const firedDivRef = useRef(-1);
  const firedSurvRef = useRef(-1);
  const lastSnapRoundRef = useRef(-1);

  const pushReveal = useCallback((r: Omit<RevealMoment, "id">) => {
    setReveals((q) => [...q, { ...r, id: idRef.current++ }]);
  }, []);

  useEffect(() => {
    const prevPhase = prevPhaseRef.current;
    const enteredPhase = phase !== prevPhase;

    // 1. Baseline equity — set once. On a fresh page load mid-game we restore the
    //    persisted baseline/series (keyed by code:participantId) so session P&L and
    //    the sparkline survive a refresh instead of resetting to the current point.
    if (baselineRef.current == null && s.connected && me && code) {
      const key = `mockstock:vitals:${code}:${me.id}`;
      storageKeyRef.current = key;
      const saved = loadVitals(key);
      if (saved) {
        baselineRef.current = saved.baseline;
        seriesRef.current = saved.series.length ? saved.series : [me.portfolioAtLastCents];
        bestRef.current = Math.max(saved.baseline, ...seriesRef.current, me.portfolioAtLastCents);
      } else {
        baselineRef.current = me.portfolioAtLastCents;
        seriesRef.current = [me.portfolioAtLastCents];
        bestRef.current = me.portfolioAtLastCents;
        saveVitals(key, baselineRef.current, seriesRef.current);
      }
      setBaselineCents(baselineRef.current);
      setEquitySeries(seriesRef.current);
      setBestEquityCents(bestRef.current);
    }

    // 2. Personal best (self-competition target), mark-to-last.
    if (me && (bestRef.current == null || me.portfolioAtLastCents > bestRef.current)) {
      bestRef.current = me.portfolioAtLastCents;
      setBestEquityCents(me.portfolioAtLastCents);
    }

    // 3. Round anchor at RoundStart — cash unchanged until DividendPayout, assets
    //    unchanged until SurvivalCheck, so this is a clean pre-settlement baseline.
    if (enteredPhase && phase === "RoundStart" && me) {
      anchorRef.current = { round, cash: me.cashCents, assets: me.assets };
    }

    // 4. Equity snapshot once per round (boundary), for the sparkline. Persisted so
    //    a refresh keeps the curve.
    if (me && round > 0 && round !== lastSnapRoundRef.current) {
      lastSnapRoundRef.current = round;
      seriesRef.current = [...seriesRef.current, me.portfolioAtLastCents].slice(-SERIES_CAP);
      setEquitySeries(seriesRef.current);
      if (storageKeyRef.current) {
        saveVitals(storageKeyRef.current, baselineRef.current ?? me.portfolioAtLastCents, seriesRef.current);
      }
    }

    const a = anchorRef.current;

    // 5. Dividend reveal — fires during DividendPayout once cash has risen vs the
    //    anchor. Only when delta > 0 (a 0-cup holder gets nothing to celebrate).
    if (me && a && a.round === round && firedDivRef.current !== round && phase === "DividendPayout") {
      const delta = me.cashCents - a.cash;
      if (delta > 0) {
        firedDivRef.current = round;
        pushReveal({ kind: "dividend", round, cashDeltaCents: delta });
        haptic("dividend");
      }
    }

    // 6. Survival reveal — fires on the LEAVING edge of SurvivalCheck. Socket
    //    ordering guarantees the post-survival me:update (emitted during runSurvival)
    //    has been delivered before the next phase's state arrives, so `me` is settled
    //    and the delta is exact. Deterministic — no timer, no cross-round drift, and
    //    it computes correctly for "all survived" (lost === 0) with no me:update.
    if (
      me && a && a.round === round && firedSurvRef.current !== round &&
      prevPhase === "SurvivalCheck" && phase !== "SurvivalCheck"
    ) {
      firedSurvRef.current = round;
      const lost = Math.max(0, a.assets - me.assets);
      pushReveal({ kind: "survival", round, cupsLost: lost });
      haptic(lost > 0 ? "loss" : "dividend");
    }

    // 7. Fill detection — single channel. During TradingOpen the ONLY thing that
    //    moves `assets` is a fill, so diff assets (sign => side). Requiring
    //    prevPhase === TradingOpen too means the SurvivalCheck→TradingOpen transition
    //    render can never be miscounted as a fill; real fills (which arrive on a
    //    later me:update, once settled in the window) are still caught.
    if (me && phase === "TradingOpen" && prevPhase === "TradingOpen") {
      const pm = prevMeRef.current;
      if (pm) {
        const d = me.assets - pm.assets;
        if (d !== 0) {
          setFills((q) => [
            ...q,
            { id: idRef.current++, side: d > 0 ? "bid" : "ask", qty: Math.abs(d) },
          ]);
          haptic("fill");
        }
      }
    }

    prevPhaseRef.current = phase;
    prevMeRef.current = me;
  }, [me, phase, round, code, s.connected, pushReveal]);

  const ackFill = useCallback((id: number) => setFills((q) => q.filter((f) => f.id !== id)), []);
  const ackReveal = useCallback((id: number) => setReveals((q) => q.filter((r) => r.id !== id)), []);

  const equityCents = me ? me.portfolioAtLastCents : null;
  const pnlCents =
    equityCents != null && baselineRef.current != null ? equityCents - baselineRef.current : null;
  const pnlPct =
    pnlCents != null && baselineRef.current ? pnlCents / baselineRef.current : null;

  return {
    baselineCents,
    pnlCents,
    pnlPct,
    equityCents,
    equitySeries,
    bestEquityCents,
    fills,
    reveals,
    ackFill,
    ackReveal,
  };
}
