import { useRef, useState } from "react";
import { useSession } from "../useSession";
import type { HostCommandType, Phase, PublicState, SessionDescriptor } from "../types";
import { fmt } from "../format";
import {
  generateReport,
  getReportStatus,
  reportDownloadUrl,
  type ReportState,
} from "../api";
import { PhaseBadge, Countdown } from "./PhaseBadge";
import { OrderBook } from "./OrderBook";
import { BubbleChart } from "./BubbleChart";
import { PriceChart } from "./PriceChart";
import { PreTradingOverlay } from "./PreTradingOverlay";
import { BrokerPanel } from "./BrokerPanel";

function canRun(type: HostCommandType, st: PublicState | null): boolean {
  if (!st) return false;
  const p: Phase = st.phase;
  const finalRound = st.round >= st.totalRounds;
  switch (type) {
    case "startGame":
      return p === "Lobby";
    case "payDividend":
      return p === "RoundStart";
    case "runSurvival":
      return p === "DividendPayout";
    case "openTrading":
      return p === "SurvivalCheck";
    case "closeTrading":
      return p === "TradingOpen";
    case "nextRound":
      return p === "TradingClosed" && !finalRound;
    case "liquidate":
      return p === "TradingClosed";
    case "endGame":
      return p !== "Lobby" && p !== "GameOver";
  }
}

function nextStepHint(st: PublicState | null): string {
  if (!st) return "Connecting…";
  switch (st.phase) {
    case "Lobby":
      return "Wait for students to join, then Start Game.";
    case "RoundStart":
      return "Pay the dividend ($1.00 per surviving cup).";
    case "DividendPayout":
      return "Run the survival check (a roll of 1 destroys a cup).";
    case "SurvivalCheck":
      return "Open the trading window (a synced countdown shows on every screen first).";
    case "PreTrading":
      return "Get ready — bidding opens automatically on everyone's screen in a few seconds.";
    case "TradingOpen":
      return "Trading is live — it auto-closes on the timer, or Close Trading now.";
    case "TradingClosed":
      return st.round >= st.totalRounds ? "Final round done — Liquidate, then End Game." : "Advance to the Next Round.";
    case "Liquidation":
      return "Cups redeemed at $6.00 — End Game to finish.";
    case "GameOver":
      return "Game over. Review the bubble chart and rankings below.";
  }
}

export function ProfessorConsole({
  desc,
  onLeave,
}: {
  desc: Extract<SessionDescriptor, { role: "host" }>;
  onLeave: () => void;
}) {
  const s = useSession(desc);
  const [cmdErr, setCmdErr] = useState<string | null>(null);
  const [report, setReport] = useState<ReportState | null>(null);
  const reportPolling = useRef(false);
  const st = s.state;
  const fv = st?.fundamentalValueCents ?? 600;

  async function run(type: HostCommandType) {
    setCmdErr(null);
    if (type === "endGame" && !window.confirm("End the game now? This is final.")) return;
    if (type === "liquidate" && !window.confirm("Liquidate all surviving cups at $6.00 each?")) return;
    const r = await s.hostCommand(type);
    if (!r.ok) setCmdErr(r.error ?? "Command failed.");
  }

  async function pollReport() {
    if (reportPolling.current) return;
    reportPolling.current = true;
    try {
      for (;;) {
        const status = await getReportStatus(desc.code, desc.hostToken);
        setReport(status);
        if (status.status !== "RUNNING") break;
        await new Promise((r) => setTimeout(r, 2000));
      }
    } catch (e) {
      setReport({ status: "FAILED", error: e instanceof Error ? e.message : "Polling failed." });
    } finally {
      reportPolling.current = false;
    }
  }

  async function makeReport() {
    setReport({ status: "RUNNING" });
    try {
      await generateReport(desc.code, desc.hostToken);
      void pollReport();
    } catch (e) {
      setReport({ status: "FAILED", error: e instanceof Error ? e.message : "Could not start report." });
    }
  }

  const m = (report?.metrics ?? {}) as Record<string, any>;
  const pct = (x: unknown) => (typeof x === "number" ? `${(x * 100).toFixed(1)}%` : "—");
  const num = (x: unknown, d = 3) => (typeof x === "number" ? x.toFixed(d) : "—");

  const BTN: { type: HostCommandType; label: string }[] = [
    { type: "startGame", label: "Start Game" },
    { type: "payDividend", label: "Pay Dividend" },
    { type: "runSurvival", label: "Run Survival" },
    { type: "openTrading", label: "Open Trading" },
    { type: "closeTrading", label: "Close Trading" },
    { type: "nextRound", label: "Next Round" },
    { type: "liquidate", label: "Liquidate" },
    { type: "endGame", label: "End Game" },
  ];

  if (s.fatal) {
    return (
      <div className="center-screen">
        <div className="card auth-card">
          <h2>Disconnected</h2>
          <p className="err">{s.fatal}</p>
          <button className="primary" onClick={onLeave}>
            Back to start
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <PreTradingOverlay state={s.state} />
      <div className="topbar">
        <span className="brand">MockStock · Host</span>
        <span className="code-chip">{desc.code}</span>
        {st && <PhaseBadge phase={st.phase} />}
        {st && (
          <span className="sub">
            Round {st.round || "—"} / {st.totalRounds}
          </span>
        )}
        {st?.phase === "TradingOpen" && (
          <span className="badge trading">
            ⏱ <Countdown endsAt={st.tradingEndsAt} />
          </span>
        )}
        <span className="spacer" />
        <span className="sub">
          <span className={`dot ${s.connected ? "on" : "off"}`} /> {st?.participantCount ?? 0} joined
        </span>
        <button className="ghost sm" onClick={onLeave}>
          Leave
        </button>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Game Controls</h2>
        <div className="controls">
          {BTN.map((b) => (
            <button
              key={b.type}
              className={canRun(b.type, st) && (b.type === "startGame" || b.type === "openTrading") ? "primary" : ""}
              disabled={!canRun(b.type, st)}
              onClick={() => run(b.type)}
            >
              {b.label}
            </button>
          ))}
        </div>
        <div className="hint">→ {nextStepHint(st)}</div>
        <div className="legend" style={{ marginTop: 10 }}>
          <span>Fundamental value <strong className="under-fv">{fmt(fv)}</strong></span>
          <span>Last trade <strong>{fmt(st?.lastTradePriceCents)}</strong></span>
        </div>
        {cmdErr && <div className="err">{cmdErr}</div>}
      </div>

      {st?.config.mechanism === "broker" && (
        <BrokerPanel
          broker={s.brokerState}
          roster={s.roster}
          tradingOpen={st.phase === "TradingOpen"}
          onMatch={s.brokerMatch}
          onTrade={s.brokerTrade}
        />
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Analytics Report</h2>
        <div className="hint" style={{ marginTop: 0 }}>
          Runs the Python worker over the durable ledger to compute Gini, bubble amplitude/duration,
          RAD/RD, regressions, and publication charts, then packages a downloadable bundle.
          {st?.phase !== "GameOver" && " Best generated after the game ends."}
        </div>
        <div className="controls" style={{ marginTop: 10 }}>
          <button
            className={st?.phase === "GameOver" ? "primary" : ""}
            disabled={report?.status === "RUNNING"}
            onClick={makeReport}
          >
            {report?.status === "RUNNING" ? "Generating…" : "Generate Report"}
          </button>
          {report?.status === "COMPLETE" && (
            <a className="btn-link" href={reportDownloadUrl(desc.code, desc.hostToken)}>
              ⬇ Download bundle (.zip)
            </a>
          )}
        </div>
        {report?.status === "FAILED" && <div className="err">{report.error ?? "Report failed."}</div>}
        {report?.status === "COMPLETE" && (
          <div className="legend" style={{ marginTop: 10, flexWrap: "wrap", gap: 16 }}>
            <span>Gini <strong>{num(m.gini)}</strong></span>
            <span>Bubble amplitude <strong className="over-fv">{fmt(typeof m.bubbleAmplitudeCents === "number" ? Math.round(m.bubbleAmplitudeCents) : null)}</strong> ({pct(m.bubbleAmplitudePct)})</span>
            <span>Duration <strong>{typeof m.bubbleDurationRounds === "number" ? m.bubbleDurationRounds : "—"} rounds</strong></span>
            <span>RAD <strong>{num(m.rad)}</strong></span>
            <span>RD <strong>{num(m.rd)}</strong></span>
            <span>Volume <strong>{typeof m.totalVolume === "number" ? m.totalVolume : "—"}</strong></span>
          </div>
        )}
      </div>

      <div className="grid sidebar">
        <div className="grid" style={{ alignContent: "start" }}>
          <BubbleChart roundStats={s.roundStats} totalRounds={st?.totalRounds ?? 10} />
          <PriceChart ticker={s.ticker} fvCents={fv} />
          <div className="card">
            <h2>Per-Round Stats</h2>
            <table>
              <thead>
                <tr>
                  <th>Round</th>
                  <th>Volume</th>
                  <th>Avg price</th>
                  <th>FV</th>
                  <th>Premium</th>
                </tr>
              </thead>
              <tbody>
                {s.roundStats.length === 0 && (
                  <tr>
                    <td colSpan={5} className="sub" style={{ textAlign: "center" }}>
                      no trades yet
                    </td>
                  </tr>
                )}
                {s.roundStats.map((r) => {
                  const prem = r.vwapCents != null ? r.vwapCents - r.fundamentalValueCents : null;
                  return (
                    <tr key={r.round}>
                      <td>{r.round}</td>
                      <td>{r.volume}</td>
                      <td>{fmt(r.vwapCents)}</td>
                      <td>{fmt(r.fundamentalValueCents)}</td>
                      <td className={prem == null ? "" : prem > 0 ? "over-fv" : "under-fv"}>
                        {prem == null ? "—" : `${prem >= 0 ? "+" : ""}${fmt(prem)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid" style={{ alignContent: "start" }}>
          <div className="card">
            <h2>Leaderboard / Roster</h2>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Name</th>
                    <th>Cash</th>
                    <th>Cups</th>
                    <th>Net @ FV</th>
                  </tr>
                </thead>
                <tbody>
                  {s.roster.length === 0 && (
                    <tr>
                      <td colSpan={5} className="sub" style={{ textAlign: "center" }}>
                        no participants yet
                      </td>
                    </tr>
                  )}
                  {s.roster.map((r, i) => (
                    <tr key={r.id}>
                      <td>{i + 1}</td>
                      <td>
                        <span className={`dot ${r.connected ? "on" : "off"}`} /> {r.name}
                      </td>
                      <td>{fmt(r.cashCents)}</td>
                      <td>{r.assets}</td>
                      <td>{fmt(r.portfolioAtFvCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <OrderBook book={s.book} fvCents={fv} />
        </div>
      </div>
    </>
  );
}
