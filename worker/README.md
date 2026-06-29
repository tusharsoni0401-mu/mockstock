# MockStock analytics worker (PRD FR-7.3)

On-demand, read-only Python job that reads the Postgres ledger for one session and
produces a post-game report bundle (charts + CSV + XLSX + summary JSON). It computes
authoritatively from the append-only event stream — never from live engine memory —
and exits. The Node server spawns it when the host clicks **Generate Report**.

## Setup (once)

```bash
cd worker
python -m venv .venv
# Windows:  .venv\Scripts\activate    |    macOS/Linux:  source .venv/bin/activate
pip install -r requirements.txt
```

The server auto-detects `worker/.venv`; if absent it falls back to the `python` on PATH
(install the requirements globally in that case).

## Run manually

```bash
DATABASE_URL=postgresql://... python report.py --code ABC123 [--out DIR] [--names]
```

- `--names` labels buyers/sellers with display names instead of stable participant ids.
- Outputs land in `reports/<CODE>/` and are zipped to `reports/<CODE>/<CODE>_report.zip`.
- The final stdout line is a JSON status object consumed by the server.

## Outputs

- Charts (PNG + SVG): price path vs FV, avg price/round vs FV, volume/round, Lorenz+Gini,
  wealth histogram, deviation regression.
- `trades.csv` — one row per fill (Timestamp, Round, Buyer, Seller, Qty, Price, …), ordered.
- `report.xlsx` — sheets: Trades, PerRoundSummary, WealthFinal, Metrics, Config.
- `summary.json` — scalar metrics (Gini, RAD, RD, amplitude, duration, turnover, regression),
  the per-round FV series, per-round summary, leaderboard, and a provenance header.
