"""
MockStock post-game analytics worker (PRD FR-7.3).

On-demand, read-only batch job: connects to the Postgres ledger for one session,
recomputes authoritative bubble metrics from the append-only event stream (NOT live
memory), renders publication-grade charts, and packages a downloadable bundle
(charts + CSV + XLSX + summary JSON). Runs, then exits.

Usage:
    python report.py --code ABC123 [--out DIR] [--names] [--database-url URL]

DATABASE_URL is read from the environment if --database-url is omitted.
The final line of stdout is a JSON status object for the caller (the Node server).
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import zipfile
from datetime import datetime, timezone

import matplotlib

matplotlib.use("Agg")  # headless
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import psycopg2
import psycopg2.extras
from scipy import stats

REPORT_VERSION = 1


# --------------------------------------------------------------------------- #
# Fundamental value — replicated EXACTLY from server/src/engine/fundamentalValue.ts
# so the worker's FV series matches the live engine / getRoundStats per round.
# --------------------------------------------------------------------------- #
def js_round(x: float) -> int:
    """Match JS Math.round (round half UP), not Python banker's rounding."""
    return math.floor(x + 0.5)


def survival_probability(cfg: dict) -> float:
    return (cfg["survivalDieSides"] - cfg["survivalDestroyFaces"]) / cfg["survivalDieSides"]


def fv_at_start_of_round(n: int, cfg: dict) -> int:
    N = cfg["totalRounds"]
    d = cfg["dividendCents"]
    L = cfg["liquidationCents"]
    p = survival_probability(cfg)
    k = N - n + 1
    if k <= 0:
        return L
    if p == 1:
        dividends_pv = d * k
    else:
        dividends_pv = (d * (1 - p**k)) / (1 - p)
    terminal_pv = L * (p**k)
    return js_round(dividends_pv + terminal_pv)


def reference_fv(round_no: int, cfg: dict) -> int:
    """FV reference shown during round `round_no`'s window (matches the live chart)."""
    if round_no <= 0:
        return fv_at_start_of_round(1, cfg)
    if round_no >= cfg["totalRounds"]:
        return cfg["liquidationCents"]
    return fv_at_start_of_round(round_no + 1, cfg)


# --------------------------------------------------------------------------- #
# Metrics helpers
# --------------------------------------------------------------------------- #
def gini(values: list[float]) -> float:
    """Gini coefficient over non-negative wealth values. 0 (equal) .. ~1 (unequal)."""
    arr = np.sort(np.array([max(0.0, v) for v in values], dtype=float))
    n = arr.size
    total = arr.sum()
    if n == 0 or total == 0:
        return 0.0
    # G = (2*sum(i*x_i) / (n*sum(x))) - (n+1)/n   with i = 1..n
    index = np.arange(1, n + 1)
    return float((2.0 * np.sum(index * arr)) / (n * total) - (n + 1.0) / n)


def lorenz_points(values: list[float]) -> tuple[np.ndarray, np.ndarray]:
    arr = np.sort(np.array([max(0.0, v) for v in values], dtype=float))
    cum = np.cumsum(arr)
    if cum.size == 0 or cum[-1] == 0:
        return np.array([0.0, 1.0]), np.array([0.0, 1.0])
    lorenz = np.insert(cum / cum[-1], 0, 0.0)
    pop = np.linspace(0.0, 1.0, lorenz.size)
    return pop, lorenz


# --------------------------------------------------------------------------- #
# Data loading
# --------------------------------------------------------------------------- #
def connect(database_url: str):
    # Supabase poolers require TLS; psycopg2 honors sslmode in the DSN or kwargs.
    return psycopg2.connect(database_url, sslmode="require")


def load_session(cur, code: str) -> dict:
    cur.execute(
        "select code, config, host_token, status, created_at from game_session where code = %s",
        (code,),
    )
    row = cur.fetchone()
    if not row:
        raise SystemExit(f"Session '{code}' not found in the database.")
    cfg = row["config"]
    if isinstance(cfg, str):
        cfg = json.loads(cfg)
    return {
        "code": row["code"],
        "config": cfg,
        "status": row["status"],
        "created_at": int(row["created_at"]),
    }


def load_events(cur, code: str) -> list[dict]:
    cur.execute(
        "select seq, type, ts, round, phase, data from ledger_event "
        "where session_code = %s order by seq",
        (code,),
    )
    out = []
    for r in cur.fetchall():
        data = r["data"]
        if isinstance(data, str):
            data = json.loads(data)
        out.append(
            {"seq": int(r["seq"]), "type": r["type"], "ts": int(r["ts"]),
             "round": r["round"], "phase": r["phase"], "data": data}
        )
    return out


# --------------------------------------------------------------------------- #
# Fold the ledger into participants, trades, holdings
# --------------------------------------------------------------------------- #
def fold(events: list[dict], cfg: dict):
    participants: dict[str, dict] = {}
    trades: list[dict] = []
    destroyed_by_round: dict[int, int] = {}
    max_round = 0
    liquidated = False
    aborted = False

    def ensure(pid: str) -> dict:
        if pid not in participants:
            participants[pid] = {"id": pid, "name": pid, "cash": 0, "assets": 0}
        return participants[pid]

    for e in events:
        d = e["data"]
        t = e["type"]
        if t == "grant_initial":
            p = ensure(d["participantId"])
            p["name"] = d.get("name", d["participantId"])
            p["cash"] += d["cashCents"]
            p["assets"] += d["assets"]
        elif t == "round_started":
            max_round = max(max_round, int(d["round"]))
        elif t == "dividend_credit":
            ensure(d["participantId"])["cash"] += d["amount"]
        elif t == "asset_destroyed":
            ensure(d["participantId"])["assets"] -= d["count"]
            destroyed_by_round[e["round"]] = destroyed_by_round.get(e["round"], 0) + d["count"]
        elif t == "trade_fill":
            price, qty = d["priceCents"], d["quantity"]
            b, s = ensure(d["buyerId"]), ensure(d["sellerId"])
            b["cash"] -= price * qty
            b["assets"] += qty
            s["cash"] += price * qty
            s["assets"] -= qty
            trades.append(
                {"tradeId": e["seq"], "ts": e["ts"], "round": int(d.get("round", e["round"])),
                 "buyer": d["buyerId"], "seller": d["sellerId"], "qty": qty, "price": price}
            )
        elif t == "liquidation_credit":
            p = ensure(d["participantId"])
            p["cash"] += d["amount"]
            p["assets"] -= d["assetsLiquidated"]
            liquidated = True
        elif t == "game_over":
            # game_over without prior liquidation => aborted
            pass

    # Detect abort: GameOver reached but no liquidation_credit
    phases = {e["data"].get("phase") for e in events if e["type"] == "phase_entered"}
    if "GameOver" in phases and not liquidated:
        aborted = True

    return {
        "participants": participants,
        "trades": trades,
        "destroyed_by_round": destroyed_by_round,
        "max_round": max_round,
        "liquidated": liquidated,
        "aborted": aborted,
    }


# --------------------------------------------------------------------------- #
# Per-round summary + metrics
# --------------------------------------------------------------------------- #
def per_round_summary(folded: dict, cfg: dict) -> pd.DataFrame:
    trades = folded["trades"]
    max_round = folded["max_round"]
    total_assets_granted = sum(
        # initial assets = grants; tracked via participants' starting assets is lost after folding,
        # so recompute from config * participant count
        [1]
    )  # placeholder, replaced below

    # total assets outstanding per round = total granted - cumulative destroyed before that round
    n_participants = len(folded["participants"])
    granted = cfg["initialAssets"] * n_participants
    cumulative_destroyed = 0
    rows = []
    by_round: dict[int, list[dict]] = {}
    for tr in trades:
        by_round.setdefault(tr["round"], []).append(tr)

    for r in range(1, max(max_round, 1) + 1):
        cumulative_destroyed += folded["destroyed_by_round"].get(r, 0)
        outstanding = max(0, granted - cumulative_destroyed)
        rtr = by_round.get(r, [])
        vol = sum(t["qty"] for t in rtr)
        notional = sum(t["price"] * t["qty"] for t in rtr)
        vwap = js_round(notional / vol) if vol > 0 else None
        prices = [t["price"] for t in rtr]
        fv = reference_fv(r, cfg)
        rows.append(
            {
                "round": r,
                "fvCents": fv,
                "volume": vol,
                "vwapCents": vwap,
                "highCents": max(prices) if prices else None,
                "lowCents": min(prices) if prices else None,
                "lastCents": rtr[-1]["price"] if rtr else None,
                "deviationCents": (vwap - fv) if vwap is not None else None,
                "deviationPct": ((vwap - fv) / fv) if (vwap is not None and fv) else None,
                "assetsOutstanding": outstanding,
                "turnover": (vol / outstanding) if outstanding > 0 else None,
            }
        )
    return pd.DataFrame(rows)


def compute_metrics(folded: dict, cfg: dict, summary: pd.DataFrame) -> dict:
    traded = summary[summary["vwapCents"].notna()].copy()

    # Final wealth: realized cash post-liquidation (inventory 0). For aborted/partial
    # sessions, mark remaining inventory to the last round's FV.
    last_round = max(folded["max_round"], 1)
    fv_last = reference_fv(last_round, cfg)
    wealth = {}
    for pid, p in folded["participants"].items():
        wealth[pid] = p["cash"] + (p["assets"] * fv_last if not folded["liquidated"] else 0)
    wealth_vals = list(wealth.values())

    amplitude_cents = None
    amplitude_pct = None
    duration = 0
    rad = None
    rd = None
    reg = {"slope": None, "rSquared": None, "pValue": None, "intercept": None}

    if not traded.empty:
        dev = traded["deviationCents"].astype(float)
        devpct = traded["deviationPct"].astype(float)
        idx_max = dev.idxmax()
        amplitude_cents = float(dev.loc[idx_max])
        fv_at_max = float(traded.loc[idx_max, "fvCents"])
        amplitude_pct = amplitude_cents / fv_at_max if fv_at_max else None
        rad = float(np.mean(np.abs(devpct)))
        rd = float(np.mean(devpct))

        # longest consecutive run of rounds with vwap strictly above FV
        run = best = 0
        for _, row in summary.iterrows():
            if row["vwapCents"] is not None and row["deviationCents"] is not None and row["deviationCents"] > 0:
                run += 1
                best = max(best, run)
            else:
                run = 0
        duration = best

        if len(traded) >= 2:
            lr = stats.linregress(traded["round"].astype(float), dev)
            reg = {
                "slope": float(lr.slope),
                "intercept": float(lr.intercept),
                "rSquared": float(lr.rvalue**2),
                "pValue": float(lr.pvalue),
            }

    total_volume = int(summary["volume"].sum())
    granted = cfg["initialAssets"] * len(folded["participants"])
    whole_game_turnover = (total_volume / granted) if granted > 0 else None

    return {
        "gini": gini(wealth_vals),
        "wealth": wealth,
        "bubbleAmplitudeCents": amplitude_cents,
        "bubbleAmplitudePct": amplitude_pct,
        "bubbleDurationRounds": duration,
        "rad": rad,
        "rd": rd,
        "regression": reg,
        "totalVolume": total_volume,
        "wholeGameTurnover": whole_game_turnover,
        "fvConstant": len({reference_fv(r, cfg) for r in range(1, max(folded["max_round"], 1) + 1)}) == 1,
    }


# --------------------------------------------------------------------------- #
# Charts
# --------------------------------------------------------------------------- #
def save_fig(fig, out_dir: str, name: str) -> None:
    for ext in ("png", "svg"):
        fig.savefig(os.path.join(out_dir, f"{name}.{ext}"), bbox_inches="tight", dpi=150)
    plt.close(fig)


def render_charts(out_dir: str, folded: dict, cfg: dict, summary: pd.DataFrame, metrics: dict) -> list[str]:
    names = []
    dollar = lambda c: c / 100.0

    # 1. Price path vs FV (all individual trades, sequential)
    if folded["trades"]:
        fig, ax = plt.subplots(figsize=(9, 5))
        xs = list(range(1, len(folded["trades"]) + 1))
        ax.plot(xs, [dollar(t["price"]) for t in folded["trades"]], "-o", ms=3, color="#2563eb", label="Trade price")
        # FV line per the trade's round
        ax.plot(xs, [dollar(reference_fv(t["round"], cfg)) for t in folded["trades"]], "--", color="#dc2626", label="Fundamental value")
        ax.set_title("Price path vs Fundamental Value")
        ax.set_xlabel("Trade #")
        ax.set_ylabel("Price ($)")
        ax.legend()
        save_fig(fig, out_dir, "price_path_vs_fv")
        names += ["price_path_vs_fv.png", "price_path_vs_fv.svg"]

    # 2. Avg price/round vs FV
    fig, ax = plt.subplots(figsize=(9, 5))
    ax.plot(summary["round"], [dollar(v) if v is not None else np.nan for v in summary["fvCents"]], "--", color="#dc2626", label="FV(round)")
    vwaps = [dollar(v) if v is not None else np.nan for v in summary["vwapCents"]]
    ax.plot(summary["round"], vwaps, "-o", color="#2563eb", label="Avg price (VWAP)")
    ax.set_title("Average price per round vs Fundamental Value")
    ax.set_xlabel("Round")
    ax.set_ylabel("Price ($)")
    ax.legend()
    save_fig(fig, out_dir, "avg_price_vs_fv")
    names += ["avg_price_vs_fv.png", "avg_price_vs_fv.svg"]

    # 3. Volume per round
    fig, ax = plt.subplots(figsize=(9, 5))
    ax.bar(summary["round"], summary["volume"], color="#0ea5e9")
    ax.set_title("Volume per round")
    ax.set_xlabel("Round")
    ax.set_ylabel("Units traded")
    save_fig(fig, out_dir, "volume_per_round")
    names += ["volume_per_round.png", "volume_per_round.svg"]

    # 4. Lorenz + Gini
    wealth_vals = list(metrics["wealth"].values())
    pop, lor = lorenz_points(wealth_vals)
    fig, ax = plt.subplots(figsize=(6, 6))
    ax.plot([0, 1], [0, 1], "--", color="#9ca3af", label="Equality")
    ax.plot(pop, lor, "-", color="#7c3aed", label=f"Lorenz (Gini={metrics['gini']:.3f})")
    ax.fill_between(pop, lor, pop, alpha=0.15, color="#7c3aed")
    ax.set_title("Wealth distribution — Lorenz curve")
    ax.set_xlabel("Cumulative share of students")
    ax.set_ylabel("Cumulative share of wealth")
    ax.legend()
    save_fig(fig, out_dir, "lorenz_gini")
    names += ["lorenz_gini.png", "lorenz_gini.svg"]

    # 5. Wealth histogram
    fig, ax = plt.subplots(figsize=(8, 5))
    ax.hist([dollar(v) for v in wealth_vals], bins=max(5, min(20, len(wealth_vals))), color="#16a34a", edgecolor="white")
    ax.set_title("Final wealth distribution")
    ax.set_xlabel("Final wealth ($)")
    ax.set_ylabel("Students")
    save_fig(fig, out_dir, "wealth_histogram")
    names += ["wealth_histogram.png", "wealth_histogram.svg"]

    # 6. Deviation regression scatter + fitted line
    traded = summary[summary["vwapCents"].notna()]
    if len(traded) >= 2 and metrics["regression"]["slope"] is not None:
        fig, ax = plt.subplots(figsize=(8, 5))
        x = traded["round"].astype(float)
        y = traded["deviationCents"].astype(float) / 100.0
        ax.scatter(x, y, color="#2563eb", label="Round deviation")
        slope = metrics["regression"]["slope"] / 100.0
        intercept = metrics["regression"]["intercept"] / 100.0
        ax.plot(x, slope * x + intercept, "-", color="#dc2626",
                label=f"OLS (R²={metrics['regression']['rSquared']:.3f}, p={metrics['regression']['pValue']:.3f})")
        ax.axhline(0, color="#9ca3af", lw=0.8)
        ax.set_title("Price deviation from FV vs round (regression)")
        ax.set_xlabel("Round")
        ax.set_ylabel("Avg price − FV ($)")
        ax.legend()
        save_fig(fig, out_dir, "deviation_regression")
        names += ["deviation_regression.png", "deviation_regression.svg"]

    return names


# --------------------------------------------------------------------------- #
# Exports
# --------------------------------------------------------------------------- #
def label_for(pid: str, folded: dict, use_names: bool) -> str:
    return folded["participants"][pid]["name"] if (use_names and pid in folded["participants"]) else pid


def write_trades_csv(path: str, folded: dict, use_names: bool) -> pd.DataFrame:
    rows = []
    for t in sorted(folded["trades"], key=lambda x: (x["round"], x["ts"], x["tradeId"])):
        rows.append(
            {
                "Timestamp": datetime.fromtimestamp(t["ts"] / 1000, tz=timezone.utc).isoformat(),
                "Round": t["round"],
                "Buyer": label_for(t["buyer"], folded, use_names),
                "Seller": label_for(t["seller"], folded, use_names),
                "Qty": t["qty"],
                "Price": t["price"],
                "PriceDollars": round(t["price"] / 100.0, 2),
                "TradeId": t["tradeId"],
            }
        )
    df = pd.DataFrame(rows, columns=["Timestamp", "Round", "Buyer", "Seller", "Qty", "Price", "PriceDollars", "TradeId"])
    df.to_csv(path, index=False)
    return df


def wealth_table(folded: dict, cfg: dict, metrics: dict, use_names: bool) -> pd.DataFrame:
    rows = []
    for pid, p in folded["participants"].items():
        rows.append(
            {
                "Participant": label_for(pid, folded, use_names),
                "FinalCashCents": p["cash"],
                "FinalCashDollars": round(p["cash"] / 100.0, 2),
                "FinalAssets": p["assets"],
                "FinalWealthCents": metrics["wealth"][pid],
                "FinalWealthDollars": round(metrics["wealth"][pid] / 100.0, 2),
            }
        )
    df = pd.DataFrame(rows).sort_values("FinalWealthCents", ascending=False).reset_index(drop=True)
    df.insert(0, "Rank", df.index + 1)
    return df


def write_xlsx(path: str, trades_df, summary, wealth_df, metrics, cfg, provenance) -> None:
    metrics_rows = [
        ("Gini", metrics["gini"]),
        ("Bubble amplitude (cents)", metrics["bubbleAmplitudeCents"]),
        ("Bubble amplitude (% of FV)", metrics["bubbleAmplitudePct"]),
        ("Bubble duration (rounds)", metrics["bubbleDurationRounds"]),
        ("RAD", metrics["rad"]),
        ("RD", metrics["rd"]),
        ("Total volume", metrics["totalVolume"]),
        ("Whole-game turnover", metrics["wholeGameTurnover"]),
        ("Regression slope (cents/round)", metrics["regression"]["slope"]),
        ("Regression R^2", metrics["regression"]["rSquared"]),
        ("Regression p-value", metrics["regression"]["pValue"]),
        ("FV constant", metrics["fvConstant"]),
    ]
    metrics_df = pd.DataFrame(metrics_rows, columns=["Metric", "Value"])
    config_df = pd.DataFrame(list(cfg.items()) + list(provenance.items()), columns=["Key", "Value"])
    with pd.ExcelWriter(path, engine="openpyxl") as xl:
        trades_df.to_excel(xl, sheet_name="Trades", index=False)
        summary.to_excel(xl, sheet_name="PerRoundSummary", index=False)
        wealth_df.to_excel(xl, sheet_name="WealthFinal", index=False)
        metrics_df.to_excel(xl, sheet_name="Metrics", index=False)
        config_df.to_excel(xl, sheet_name="Config", index=False)


# --------------------------------------------------------------------------- #
# Main
# --------------------------------------------------------------------------- #
def main() -> None:
    ap = argparse.ArgumentParser(description="MockStock post-game analytics worker")
    ap.add_argument("--code", required=True)
    ap.add_argument("--out", default=None, help="output directory (default ./reports/<code>)")
    ap.add_argument("--names", action="store_true", help="use display names instead of participant ids")
    ap.add_argument("--database-url", default=os.environ.get("DATABASE_URL"))
    args = ap.parse_args()

    if not args.database_url:
        print(json.dumps({"status": "FAILED", "reason": "DATABASE_URL not set"}))
        sys.exit(1)

    code = args.code.upper()
    out_dir = args.out or os.path.join(os.path.dirname(__file__), "reports", code)
    os.makedirs(out_dir, exist_ok=True)

    try:
        conn = connect(args.database_url)
        conn.set_session(readonly=True, autocommit=True)
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        session = load_session(cur, code)
        events = load_events(cur, code)
        cur.close()
        conn.close()

        cfg = session["config"]
        folded = fold(events, cfg)
        summary = per_round_summary(folded, cfg)
        metrics = compute_metrics(folded, cfg, summary)

        provenance = {
            "sessionCode": code,
            "reportVersion": REPORT_VERSION,
            "generatedAt": datetime.now(tz=timezone.utc).isoformat(),
            "ledgerEventCount": len(events),
            "seqWatermark": events[-1]["seq"] if events else -1,
            "status": session["status"],
            "liquidated": folded["liquidated"],
            "aborted": folded["aborted"],
            "roundsCompleted": folded["max_round"],
        }

        chart_files = render_charts(out_dir, folded, cfg, summary, metrics)
        trades_df = write_trades_csv(os.path.join(out_dir, "trades.csv"), folded, args.names)
        wealth_df = wealth_table(folded, cfg, metrics, args.names)
        write_xlsx(os.path.join(out_dir, "report.xlsx"), trades_df, summary, wealth_df, metrics, cfg, provenance)

        fv_series = [{"round": r, "fvCents": reference_fv(r, cfg)} for r in range(1, max(folded["max_round"], 1) + 1)]
        summary_json = {
            "provenance": provenance,
            "config": cfg,
            "fvSeries": fv_series,
            "metrics": {k: v for k, v in metrics.items() if k != "wealth"},
            "perRound": summary.where(pd.notna(summary), None).to_dict(orient="records"),
            "leaderboard": wealth_df.to_dict(orient="records"),
        }
        with open(os.path.join(out_dir, "summary.json"), "w", encoding="utf-8") as f:
            json.dump(summary_json, f, indent=2)

        # Zip bundle
        bundle = os.path.join(out_dir, f"{code}_report.zip")
        files = chart_files + ["trades.csv", "report.xlsx", "summary.json"]
        with zipfile.ZipFile(bundle, "w", zipfile.ZIP_DEFLATED) as z:
            for fn in files:
                fp = os.path.join(out_dir, fn)
                if os.path.exists(fp):
                    z.write(fp, fn)

        print(json.dumps({
            "status": "COMPLETE",
            "bundle": bundle,
            "outDir": out_dir,
            "files": files,
            "metrics": summary_json["metrics"],
            "provenance": provenance,
        }))
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"status": "FAILED", "reason": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
