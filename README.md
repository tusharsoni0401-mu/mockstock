# MockStock

A web-based classroom market-bubble game for an economics course. Students trade a risky asset with a known fundamental value (a constant **$6.00** under default parameters) and — predictably — push prices into a bubble. The professor hosts the session, drives it phase by phase, and watches the market form.

See [`docs/PRD.md`](docs/PRD.md) for the full product spec. This repository currently implements **Phase 0 — the walking skeleton**.

## What's implemented (Phase 0)

- Authoritative **Node/TypeScript** realtime engine (in-memory): 10-round game state machine, append-only event-sourced ledger (integer cents), continuous-double-auction matching engine with price-time priority, partial fills, and a cash/asset **escrow** model that makes double-spending impossible.
- **React + Vite** SPA: student portal (code+name login, live dashboard, trading panel, order book, ticker, order history) and professor portal (create session, manual phase controls, live roster, order-book monitor).
- **Socket.IO** real-time updates.
- Ledger **replay verification**: final live balances are reproducible by folding the event log from `seq=0`.

> Persistence is in-memory for the skeleton. Postgres/Supabase (the production source of truth) is the Phase 1 swap behind the `LedgerStore` boundary — no game logic changes.

## Quick start

Requires Node.js 18+.

```bash
# 1. Backend (terminal 1)
cd server
npm install
npm run dev        # http://localhost:4000

# 2. Frontend (terminal 2)
cd client
npm install
npm run dev        # http://localhost:5180 (check the printed URL)
```

Open the **client** URL Vite prints (default http://localhost:5180 — *not* the :4000 API server, which only serves `/api`). Create a session as the professor, note the 6-character code, then open more browser tabs to join as students using that code.

### Verify the engine (no browser needed)

```bash
cd server
npm run verify     # runs a scripted 10-round game and asserts ledger-replay == live state + conservation
```

## Typical session flow (professor console)

`Start Game` → for each round: `Pay Dividend` → `Run Survival` → `Open Trading` (120s window; students trade) → `Close Trading` → `Next Round`. After round 10's trading closes: `Liquidate` → `End Game`.

## Layout

```
server/   Node + TypeScript authoritative engine (Express + Socket.IO)
client/   React + Vite SPA (student + professor portals)
docs/     PRD.md
```
