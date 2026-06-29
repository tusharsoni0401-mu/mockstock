import { useState } from "react";
import { useSession } from "../useSession";
import { useStudentVitals } from "../useStudentVitals";
import { useFlash } from "../useFlash";
import { haptic } from "../haptics";
import type { Phase, SessionDescriptor, Side } from "../types";
import { dollarsToCents, fmt, centsToDollarsInput } from "../format";
import { LivePriceChart } from "./LivePriceChart";
import { DepthBook } from "./DepthBook";
import { PreTradingOverlay } from "./PreTradingOverlay";
import { Odometer } from "./Odometer";
import { PnLTicker } from "./PnLTicker";
import { Toaster } from "./Toaster";
import { RoundResultOverlay } from "./RoundResultOverlay";
import { GameOverCelebration } from "./GameOverCelebration";
import { UrgencyCountdown } from "./UrgencyCountdown";
import { SettlingStepper } from "./SettlingStepper";

function statusPill(phase: Phase | undefined, round: number, endsAt: number | null) {
  switch (phase) {
    case "TradingOpen":
      return (
        <span className="pill live">
          <span className="dot" /> LIVE · <UrgencyCountdown endsAt={endsAt} />
        </span>
      );
    case "PreTrading":
      return <span className="pill warn">Get ready…</span>;
    case "TradingClosed":
      return <span className="pill">Round {round} · closed</span>;
    case "RoundStart":
    case "DividendPayout":
    case "SurvivalCheck":
      return <span className="pill">Round {round} · settling</span>;
    case "Liquidation":
    case "GameOver":
      return <span className="pill">Session complete</span>;
    default:
      return <span className="pill">Waiting for host…</span>;
  }
}

const MAX_CUPS = 14;

export function StudentDashboard({
  desc,
  onLeave,
}: {
  desc: Extract<SessionDescriptor, { role: "student" }>;
  onLeave: () => void;
}) {
  const s = useSession(desc);
  const vitals = useStudentVitals(s);
  const [side, setSide] = useState<Side>("bid");
  const [priceStr, setPriceStr] = useState("");
  const [qtyStr, setQtyStr] = useState("1");
  const [formErr, setFormErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const tradingOpen = s.state?.phase === "TradingOpen";
  const mechanism = s.state?.config.mechanism ?? "cda";
  const manualBroker = mechanism === "broker" && s.state?.config.brokerSubmode === "manual_entry";
  const brokerFromBook = mechanism === "broker" && s.state?.config.brokerSubmode === "from_book";
  const me = s.me;

  // Price action (no fundamental value anywhere).
  const ticker = s.ticker;
  const last = ticker.length ? ticker[ticker.length - 1].priceCents : null;
  const prev = ticker.length > 1 ? ticker[ticker.length - 2].priceCents : null;
  const delta = last != null && prev != null ? last - prev : null;
  const up = (delta ?? 0) >= 0;

  const bestBid = s.book.bids[0]?.priceCents ?? null;
  const bestAsk = s.book.asks[0]?.priceCents ?? null;

  const positionValue = last != null && me ? me.assets * last : null;
  const equity = me ? me.cashCents + (last != null ? me.assets * last : 0) : null;

  // Transient highlights when the student's OWN balances move. Equity is
  // intentionally not flashed — it shifts on every market tick (mark-to-last),
  // and the odometer count-up already conveys that motion without the noise.
  const cashFlash = useFlash(me?.cashAvailableCents ?? null);
  const posFlash = useFlash(me?.assets ?? null);

  function chooseSide(next: Side) {
    haptic("tap");
    setSide(next);
    setFormErr(null);
    // Pro-style prefill with the best opposite quote to encourage real trading.
    const quote = next === "bid" ? bestAsk ?? bestBid : bestBid ?? bestAsk;
    if (quote != null && priceStr.trim() === "") setPriceStr(centsToDollarsInput(quote));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    haptic("tap");
    setFormErr(null);
    setOkMsg(null);
    const cents = dollarsToCents(priceStr);
    const qty = Number.parseInt(qtyStr, 10);
    if (cents == null || cents < 1) return setFormErr("Enter a valid price of at least $0.01.");
    if (!Number.isInteger(qty) || qty < 1) return setFormErr("Quantity must be a whole number ≥ 1.");

    // Fat-finger guard relative to the last traded price (not the fundamental value).
    if (last != null) {
      const dev = Math.abs(cents - last) / last;
      if (dev > 0.5) {
        const ok = window.confirm(
          `${side === "bid" ? "Buy" : "Sell"} ${qty} @ ${fmt(cents)} is ${Math.round(dev * 100)}% from the last price (${fmt(last)}). Place it anyway?`,
        );
        if (!ok) return;
      }
    }

    const r = await s.placeOrder(side, cents, qty);
    if (!r.ok) setFormErr(r.error ?? "Order rejected.");
    else setOkMsg(r.filledQty ? `Filled ${r.filledQty} immediately.` : "Order resting in the book.");
  }

  if (s.fatal) {
    return (
      <div className="center-screen">
        <div className="glass glass-pad auth-card">
          <h2>Disconnected</h2>
          <p className="err">{s.fatal}</p>
          <p className="sub">Your session may have ended or the server restarted.</p>
          <button className="primary" onClick={onLeave}>Back to start</button>
        </div>
      </div>
    );
  }

  const recent = [...ticker].slice(-22).reverse();
  const cups = me ? Math.min(me.assets, MAX_CUPS) : 0;
  const extraCups = me ? Math.max(0, me.assets - MAX_CUPS) : 0;
  const gameOver = s.state?.phase === "GameOver" || s.state?.phase === "Liquidation";

  return (
    <div className="terminal">
      <div className="terminal-bg" />
      <PreTradingOverlay state={s.state} />
      <RoundResultOverlay reveal={vitals.reveals[0] ?? null} onClose={vitals.ackReveal} />
      <GameOverCelebration active={gameOver} vitals={vitals} />
      <Toaster fills={vitals.fills} ackFill={vitals.ackFill} />

      <div className="glass term-top">
        <span className="brand">MockStock</span>
        <span className="code-chip">{desc.code}</span>
        {statusPill(s.state?.phase, s.state?.round ?? 0, s.state?.tradingEndsAt ?? null)}
        <SettlingStepper phase={s.state?.phase} />
        {s.state && <span className="sub">Round {s.state.round || "—"} / {s.state.totalRounds}</span>}
        <div className="price-big">
          <span className={`px ${up ? "up" : "down"}`}>
            {last != null ? <Odometer value={last} format={fmt} /> : fmt(last)}
          </span>
          {delta != null && (
            <span className={`delta ${up ? "up" : "down"}`}>
              {up ? "▲" : "▼"} {fmt(Math.abs(delta))}
            </span>
          )}
        </div>
        <span className="sub" style={{ marginLeft: 12 }}>
          <span className={`dot ${s.connected ? "on" : "off"}`} /> {desc.name}
        </span>
        <button className="ghost sm" onClick={onLeave}>Leave</button>
      </div>

      <div className="term-grid">
        <div className="term-col">
          <LivePriceChart trades={ticker} />

          <div className="glass glass-pad">
            <h2>Time &amp; Sales</h2>
            {recent.length === 0 ? (
              <p className="sub">No executions yet.</p>
            ) : (
              <div className="tape">
                {recent.map((t, i) => (
                  <div className="tape-row" key={`${t.ts}-${i}`}>
                    <span className="t-px">{fmt(t.priceCents)}</span>
                    <span className="sub">×{t.quantity}</span>
                    <span className="sub">R{t.round}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="term-col">
          <div className="glass glass-pad">
            <h2>Your Account</h2>
            <div className="metrics-row">
              <div className={`metric ${cashFlash}`}>
                <span className="k">Buying power</span>
                <span className="v">
                  {me ? <Odometer value={me.cashAvailableCents} format={fmt} /> : "—"}
                </span>
                <span className="sub">{fmt(me?.cashReservedCents)} on orders</span>
              </div>
              <div className={`metric ${posFlash}`}>
                <span className="k">Position</span>
                <span className="v">{me?.assets ?? "—"} <span className="sub">cups</span></span>
                <span className="sub">{positionValue != null ? `${fmt(positionValue)} @ last` : "—"}</span>
                {me && me.assets > 0 && (
                  <span className="cup-stack" aria-hidden="true">
                    {Array.from({ length: cups }, (_, i) => (
                      <span className="cup" key={i}>🥤</span>
                    ))}
                    {extraCups > 0 && <span className="sub">+{extraCups}</span>}
                  </span>
                )}
              </div>
              <div className="metric">
                <span className="k">Equity</span>
                <span className="v sm">
                  {equity != null ? <Odometer value={equity} format={fmt} /> : "—"}
                </span>
                <span className="sub">marked to last</span>
              </div>
            </div>
            <div style={{ marginTop: 14, borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: 12 }}>
              <PnLTicker pnlCents={vitals.pnlCents} pnlPct={vitals.pnlPct} series={vitals.equitySeries} />
            </div>
          </div>

          <div className="glass glass-pad order-first-mobile">
            <h2>Place Order</h2>
            {manualBroker ? (
              <div className="hint">
                Broker mode: the professor enters all trades at the front of the room. Watch the
                ticker and call out your bids and asks — no order entry here.
              </div>
            ) : (
              <>
            <div className="seg">
              <button type="button" className={side === "bid" ? "on-buy" : "ghost"} onClick={() => chooseSide("bid")}>
                Buy
              </button>
              <button type="button" className={side === "ask" ? "on-sell" : "ghost"} onClick={() => chooseSide("ask")}>
                Sell
              </button>
            </div>
            <form onSubmit={submit}>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label>Limit price ($)</label>
                  <input type="number" step="0.01" min="0.01" value={priceStr} placeholder={last != null ? centsToDollarsInput(last) : "0.00"} onChange={(e) => setPriceStr(e.target.value)} disabled={!tradingOpen} />
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Quantity</label>
                  <input type="number" step="1" min="1" value={qtyStr} onChange={(e) => setQtyStr(e.target.value)} disabled={!tradingOpen} />
                </div>
              </div>
              <button type="submit" className={side === "bid" ? "buy" : "sell"} style={{ width: "100%" }} disabled={!tradingOpen}>
                {side === "bid" ? "Submit Buy" : "Submit Sell"}
              </button>
            </form>
            <div className="bp">
              <span>Best bid {fmt(bestBid)}</span>
              <span>Best ask {fmt(bestAsk)}</span>
            </div>
            {!tradingOpen && <div className="hint">Market is closed. Order entry opens when bidding starts.</div>}
            {tradingOpen && brokerFromBook && (
              <div className="hint">Broker mode: your order rests until the professor approves a match.</div>
            )}
            {formErr && <div className="err">{formErr}</div>}
            {okMsg && !formErr && <div className="ok-note">{okMsg}</div>}
              </>
            )}
          </div>

          <DepthBook book={s.book} />

          <div className="glass glass-pad">
            <h2>Open Orders</h2>
            {me && me.openOrders.length > 0 ? (
              me.openOrders.map((o) => (
                <div className="open-order" key={o.id}>
                  <span style={{ color: o.side === "bid" ? "#4be39b" : "#ff6b6b", fontWeight: 600 }}>
                    {o.side === "bid" ? "BUY" : "SELL"}
                  </span>
                  <span>{fmt(o.priceCents)}</span>
                  <span className="sub">{o.remaining}/{o.quantity} left</span>
                  <button className="ghost sm" onClick={() => s.cancelOrder(o.id)}>Cancel</button>
                </div>
              ))
            ) : (
              <p className="sub">No open orders.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
