import { useEffect, useState } from "react";
import type { Phase } from "../types";

const LABELS: Record<Phase, string> = {
  Lobby: "Lobby",
  RoundStart: "Round Start",
  DividendPayout: "Dividend Paid",
  SurvivalCheck: "Survival Check",
  PreTrading: "Get Ready",
  TradingOpen: "Trading Open",
  TradingClosed: "Trading Closed",
  Liquidation: "Liquidation",
  GameOver: "Game Over",
};

export function PhaseBadge({ phase }: { phase: Phase }) {
  const cls =
    phase === "TradingOpen"
      ? "badge trading"
      : phase === "PreTrading"
        ? "badge paused"
        : phase === "GameOver"
          ? "badge over"
          : "badge";
  return <span className={cls}>{LABELS[phase]}</span>;
}

export function Countdown({ endsAt }: { endsAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (endsAt == null) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [endsAt]);
  if (endsAt == null) return null;
  const remMs = Math.max(0, endsAt - now);
  const total = Math.ceil(remMs / 1000);
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return (
    <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>
      {mm}:{String(ss).padStart(2, "0")}
    </span>
  );
}
