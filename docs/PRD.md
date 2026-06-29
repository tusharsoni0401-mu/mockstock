# MockStock — Product Requirements Document

**Title:** MockStock — A Classroom Asset-Market Bubble Simulation
**Version:** Draft v0.1
**Purpose:** This document is the comprehensive engineering and product specification for MockStock, a web-based, instructor-led classroom game that lets an economics class collectively *experience* an asset-market bubble. It consolidates per-section drafts and adversarial verification findings into one coherent, developer-grade reference, harmonizes terminology via a Domain Dictionary (Appendix B), and resolves cross-section contradictions. It is intended as the **foundation for a production PRD**: all functional requirements carry stable IDs, acceptance criteria, and explicit invariants so that a small engineering team can build, test, and operate the system without further clarification of core mechanics.

---

## Table of Contents

1. Introduction & Objectives
2. User Personas & Journeys
3. Functional Requirements (FR-1 … FR-7)
4. Non-Functional Requirements
5. Proposed Data Schema / Models
6. Suggested Tech Stack & Architecture (incl. Fundamental Value — Developer Specification)
7. Key Edge Cases & Mitigation Strategies
- Appendix A — Phased Build Roadmap (MVP → Production)
- Appendix B — Domain Dictionary (canonical names) **[normative]**
- Appendix C — Tunable Parameters & Defaults **[normative]**

> **Normativity note.** Appendix B (canonical event/phase/identity names) and Appendix C (single source of every default value) are **normative**: every other section references them, and where any historical draft used a different name or default, Appendix B/C **wins**. This resolves the largest class of inconsistencies surfaced in verification (event-name drift, phase-name drift, conflicting numeric defaults, self-trade default policy).

---

# Section 1 — Introduction & Objectives

## 1.1 Project Overview

MockStock is a web-based, instructor-led classroom game that lets an economics class collectively *experience* an asset-market bubble instead of merely reading about one. Up to 100 students each manage a small portfolio of a single risky asset (a "cup") and cash, trading with one another in real time across exactly 10 rounds. The defining feature is that the asset has a **known, mathematically calculable fundamental value (FV)** at every point in the game, yet — predictably and repeatedly — students trade it at prices well above (and sometimes below) that value. The gap between the live trade price and the FV reference line is the entire pedagogical payload: it is visible on screen during play and dissected in the post-game analytics.

The system is operated live by a professor (the **host**) who controls game setup, advances the game phase by phase, optionally acts as a manual broker, and observes the market as it forms. Students join from any device — phone, tablet, or laptop — through a low-friction session-code login and trade in short, time-boxed windows. The game is built to be run repeatedly across sections and semesters, with every run fully parameterized and every event captured in an append-only ledger so that results are reproducible, recoverable, and exportable for grading and research.

MockStock is deliberately modeled on the canonical experimental-asset-market design (a finite-horizon asset paying a stochastic dividend each period with a fixed terminal redemption value), which is the standard laboratory apparatus for producing and measuring bubbles. The classroom version trades some experimental purity for engagement, speed, and teachability.

## 1.2 The Core Hook: Fundamental Value vs. Trade Price

### 1.2.1 Why FV is constant at $6.00 (under default parameters)

Each surviving asset generates, per round, an **expected cash flow** equal to its guaranteed dividend plus its probability-weighted future. The asset:

- pays a **$1.00 (100¢) dividend** at the end of every round it survives;
- faces a **per-asset survival check** each round — a 1d6 roll where a **1 destroys** the asset (prob 1/6) and a **2–6 survives** (prob 5/6); and
- if it survives all the way through round 10's final survival check, **liquidates at a fixed $6.00 (600¢)**.

Under the **standard classroom convention of no monetary time-discounting** (future cash flows weighted only by survival probability), the fundamental value of holding one asset at the start of any round is its expected total remaining cash flow. The full derivation, recursion, closed form, per-round table, and parametric developer specification live in **Section 6 — "Fundamental Value — Developer Specification."** The key result, verified by independent exact-fraction re-derivation: because the liquidation value `L` equals the survival-weighted perpetuity fundamental `d/(1−p) = 100/(1/6) = 600¢`, the FV collapses to **exactly $6.00 in every round, n = 1…10**.

This constancy is **by deliberate design** and is the pedagogical anchor: the "correct" price is a flat horizontal line at $6.00 on every chart, in every round, so any deviation of the trade price from that line is unambiguous.

> **Design note (parameter sensitivity).** The constant-FV result holds only when `d = (1 − p)·L`. The host MAY change `d`, `p`, `L`, or the round count in setup. If those are changed such that `d ≠ (1 − p)·L`, FV becomes a *declining* or *rising* schedule across rounds rather than a constant. The engine MUST compute and display the correct **per-round FV schedule** from whatever parameters are configured. **The constant $6.00 is the default, never a hard-coded assumption — analytics and charts measure bubble magnitude relative to the computed per-round `FV(round)` series, not against a literal 600¢** (see FR-7 and Section 6).

### 1.2.2 What the hook teaches

Because the FV is knowable to every participant (it is shown on the dashboard and explained before play), any student *could* refuse to pay more than FV. The reliable empirical observation that prices nonetheless overshoot — and then crash toward redemption as the horizon approaches — is the lived demonstration of the course's themes.

## 1.3 Pedagogical Objectives

| ID | Objective | Summary | Learning outcome |
|----|-----------|---------|------------------|
| **PO-1** | Bubble formation & collapse | Students generate a price path that rises above FV (the bubble) and collapses toward redemption near round 10, even though FV is public, constant, and the asset is finite-lived. | Define a bubble as a sustained price deviation above FV; identify the round their class's bubble peaked and burst. |
| **PO-2** | Market efficiency & its limits | Students see what "efficient" looks like (trade price ≈ FV flat), observe the actual departure, and discuss why no-arbitrage fails to bind in a real population. | Articulate the efficient-markets prediction for this asset and contrast it with observed behavior. |
| **PO-3a** | Behavioral: herd behavior | Rising prices on the live ticker/order book attract buyers and feed further rises. | Identify moments where orders followed the crowd, not fundamentals. |
| **PO-3b** | Behavioral: risk aversion | The 1/6 per-asset destruction risk injects real downside; some sell below FV to avoid the gamble. | Explain how destruction risk should and does affect willingness to hold. |
| **PO-3c** | Behavioral: speculation / greater-fool | Students knowingly buy above FV expecting to resell higher before round 10. | Describe the greater-fool dynamic; identify whether they were the last holder at liquidation. |
| **PO-4** | Quantitative market literacy | Post-game analytics (avg price vs FV, volume, amplitude/duration, RAD/RD, Gini) connect lived experience to standard measures. | Read a price-vs-FV chart and a Gini figure and interpret each. |

## 1.4 Scope

### 1.4.1 In Scope

| ID | In-scope capability |
|----|---------------------|
| IS-1 | Student portal: session-code + name/ID login, portfolio dashboard (cash, asset count, total value, round #, phase), trading UI (place/cancel bids & asks with qty + price), order history, live price ticker/chart. |
| IS-2 | Professor portal: full game setup (all params configurable), manual phase progression, broker/market controls, live analytics, CSV export of the full ledger. |
| IS-3 | Authoritative realtime game engine: state machine for the 10-round loop, in-memory continuous-double-auction matching engine with price-time priority and partial fills. |
| IS-4 | Selectable **broker mode** (professor manually matches/approves buyer/seller/qty/price) as a toggle alternative to the default continuous double auction. |
| IS-5 | Dividend payment, per-asset survival check (1d6), and terminal liquidation, computed authoritatively per the configured parameters. |
| IS-6 | Append-only, event-sourced ledger in Postgres enabling state recovery after refresh or server crash; all money as integer cents. |
| IS-7 | On-demand Python analytics worker: Gini, bubble amplitude/duration, RAD/RD measures, regressions, publication-grade charts, and a report bundle (charts + CSV + XLSX + summary JSON). |
| IS-8 | Up to 100 concurrent students per session, mobile-friendly UI, intermittent-connectivity tolerance (reconnect and resync to authoritative state). |
| IS-9 | Authoritative end-of-game leaderboard/ranking; host-issued REVERSAL/ADJUSTMENT corrections; PII-deletion path (see FR-2, FR-3, FR-6). |

### 1.4.2 Out of Scope

| ID | Out-of-scope (and why) |
|----|------------------------|
| OOS-1 | Real money/payments — play money in cents for instruction only. |
| OOS-2 | Persistent student accounts, cross-session identity, SSO/LMS grade-passback (initial release). |
| OOS-3 | Multiple distinct asset types / multi-asset portfolios — exactly one risky asset plus cash. |
| OOS-4 | Automated/bot traders or AI market makers (an optional liquidity bot is a future idea). |
| OOS-5 | Always-on analytics/streaming statistics service — analytics is strictly an on-demand batch worker; no Python on the live trading path. |
| OOS-6 | Native mobile apps — responsive web SPA only. |
| OOS-7 | Batch/call-market (single clearing price per window) as a *shipped* mechanism — noted only as an optional future alternative (see FR-4.11). It is **not selectable in the UI**; the engine and DB MUST guard against selecting it. |
| OOS-8 | Short selling, margin, leverage, borrowing, negative cash, or negative inventory — hard-invariant prohibited (INV-1). The DB carries no switchable flag that would permit them in a shipped build. |

## 1.5 Success Criteria

| ID | Success criterion | Acceptance / measure |
|----|-------------------|----------------------|
| SC-1 | **Reliably produces a visible bubble.** | In a majority of live sessions, the per-round avg-trade-price line exceeds the computed `FV(round)` series for ≥3 rounds, and the report flags non-zero bubble amplitude (RAD > 0). |
| SC-2 | **The hook is legible in real time.** | Every student dashboard renders the FV reference (the computed per-round value) and the live price on the same chart; the FV value is correct for the configured parameters in 100% of rounds. |
| SC-3 | **Low-friction onboarding.** | Median time from receiving the session code to a funded, ready dashboard ≤ 60 s; ≥95% of students join without instructor intervention. |
| SC-4 | **Robust to classroom conditions.** | After any refresh/reconnect, the student's cash, assets, and open orders match the authoritative ledger exactly; a server restart recovers full game state from the ledger with zero balance discrepancy. |
| SC-5 | **Authoritative correctness of money & inventory.** | All balances reconcile to the integer-cent ledger at every round boundary; conservation identities (FR-3.7.5) hold in 100% of audited sessions. |
| SC-6 | **Actionable post-game analytics.** | "Generate Report" produces the full bundle for download after a single click, computed read-only from Postgres. |
| SC-7 | **Re-runnability & configurability.** | All listed parameters (Appendix C) are editable in setup and correctly drive engine behavior and the computed FV schedule. |
| SC-8 | **Pedagogical transfer (aspirational, instructor-administered).** | Out-of-app discussion/quiz shows students can identify their bubble's peak round and name herd/risk-aversion/speculation effects, supported by in-app charts. *This is a teaching outcome, not a software acceptance gate.* |

---

# Section 2 — User Personas & Journeys

## 2.1 Persona A — The Student ("Maya, the Trader")

### 2.1.1 Profile

| Attribute | Detail |
|-----------|--------|
| Role | Participant/trader; one of up to 100 students in a live class. |
| Primary device | Smartphone (mobile-first); some on laptops/tablets. |
| Context | Lecture hall or remote; attention split; possibly flaky Wi-Fi/cellular. |
| Tech comfort | Mixed; expects a consumer-grade, app-like experience with zero setup. |
| Time budget | Seconds to join; 2-minute bursts of activity per trading window; idle during dividend/dice phases. |
| Motivation | **Win** — finish with the most end-of-game wealth, and not look foolish in front of peers. |

### 2.1.2 Goals

- **G-S1** — Join instantly with no account creation (session code + name/ID).
- **G-S2** — Always know cash, asset count, total portfolio value, round, and phase at a glance.
- **G-S3** — See the **fundamental value** and the **live trade price** to judge cheap/expensive *right now*.
- **G-S4** — Place/cancel bids and asks quickly (qty + price) and trust they executed correctly.
- **G-S5** — Maximize end-of-game wealth via well-timed trading; see final ranking.
- **G-S6** — Survive connectivity hiccups: drop and rejoin with money, assets, and open orders intact.

### 2.1.3 Pain Points

- **P-S1** — Login friction (passwords, installs, email verification).
- **P-S2** — Confusing UI under time pressure; a 2-minute window punishes hesitation.
- **P-S3** — Uncertainty whether an order filled, partially filled, or rests.
- **P-S4** — Fat-finger errors (40 vs 4; $0.06 vs $6.00, cents/dollars confusion).
- **P-S5** — Losing place on refresh/drop and seeing wrong balances.
- **P-S6** — Not understanding the rules well enough to value the asset.
- **P-S7** — Small-screen clutter (charts, book, order form competing for space).

### 2.1.4 End-to-End Journey (mapped to the 10-round loop)

**Stage 0 — Join (pre-game).** Maya opens the URL, enters the **session code** plus her **name/ID**, and lands on her dashboard, funded with the configured start (default **4 assets + $20.00 / 2000¢**). She sees a "Waiting for the professor to start" banner with a short rules summary and the **FV reference** shown up front. *(G-S1, G-S6; mitigates P-S1, P-S6.)*

**Stage 1 — A typical round (×10).** See storyboard 2.1.5.

**Stage 2 — Liquidation (after round 10).** After round 10's final dividend and survival check, every surviving asset is redeemed at the configured liquidation value ($6.00 default). Her dashboard shows the redemption credit and her **final realized wealth**, then an authoritative **leaderboard** (ranking by final realized cash; see FR-2.9). *(G-S5.)*

**Stage 3 — Review (post-game).** When the professor generates the report, Maya sees the class price-vs-FV chart and locates rounds where she bought above FV or sold the dice risk away. *(PO-1/PO-2/PO-3.)*

### 2.1.5 Student Journey — One Typical Round (e.g., Round 4)

| Phase | What Maya sees / does | System behavior | Edge cases handled |
|-------|----------------------|-----------------|--------------------|
| **DIVIDEND** | Banner: "Round 4 — Dividends paid." Cash jumps by `$1.00 × assets held`. | Engine credits 100¢ per surviving asset; one `DIVIDEND_CREDIT` per holder. Dividends are computed on **total folded-ledger inventory** (INV-19), and at this instant all escrow is zero (INV-16). | If mid-reconnect, resyncs to post-dividend authoritative state (P-S5). |
| **SURVIVAL_CHECK** | Animated dice; some assets may be destroyed (each 1/6). Counts update. | Engine rolls 1d6 per asset server-side in a deterministic order with seed + outcomes recorded (FR-5); destroys on 1. | Destruction applied authoritatively server-side; client renders the recorded outcome (no client RNG). |
| **TRADING_OPEN (2 min)** | Countdown starts. Maya sees the **ticker**, **FV reference line**, best **bid/ask**, and an order form. She taps "Sell 2 @ $7.20." | Order enters the book; price-time priority; auto-matches with partial fills; fills update cash/inventory live. | Toast on placement and each fill (P-S3). Validation: no negative cash, no overselling, cents guarded (P-S4). Cancel returns unfilled remainder instantly. |
| **TRADING_CLOSED** | Timer hits 0; form locks; unfilled orders cancelled (default) and shown. | Engine closes window, cancels resting orders, releases all escrow, advances FSM. | Final-second orders accepted only if server-timestamped before close. |

If Wi-Fi drops, on reconnect the client re-fetches the authoritative snapshot (a consistent cut at a single `seq`; FR-4.8.7) so the view is never stale or wrong (P-S5, G-S6).

## 2.2 Persona B — The Professor ("Dr. Alvarez, the Host")

### 2.2.1 Profile

| Attribute | Detail |
|-----------|--------|
| Role | Game host, optional manual broker, live market observer; runs the session for the class. |
| Primary device | Laptop + projector; the host portal is the "big screen." |
| Context | Teaching live; narrates while operating controls; limited attention. |
| Tech comfort | Comfortable with web apps; not a developer; wants reliable buttons. |
| Goals horizon | One class period for 10 rounds + discussion; reusable across sections. |
| Motivation | Produce a vivid, reproducible bubble and a clean dataset for PO-1…PO-4. |

### 2.2.2 Goals

- **G-P1** — Configure a game from scratch (Appendix C parameters) including **mechanism** (CDA vs broker) and **dice mode**.
- **G-P2** — Launch a session and share one **session code** the class joins in seconds.
- **G-P3** — **Control tempo** manually: advance dividend → survival → trading → next round when ready.
- **G-P4** — Optionally act as **broker** (approve buyer/seller/qty/price).
- **G-P5** — Observe live: avg price vs FV, volume, depth, wealth distribution, projected for the class.
- **G-P6** — Handle disruptions (drop, misentered order, pause, correction) without corrupting the game.
- **G-P7** — At the end, **export the full ledger (CSV)** and **generate the analytics report bundle**.

### 2.2.3 Pain Points

- **P-P1** — Setup too rigid or too fiddly, wasting class time.
- **P-P2** — Losing pacing control to an auto-advancing timer.
- **P-P3** — Crash/refresh mid-game losing balances or the order book.
- **P-P4** — Unclear projected analytics that make the lesson land flat.
- **P-P5** — Messy/incomplete export unusable for grades or research.
- **P-P6** — Ambiguity in broker mode about who asked for what at which price.
- **P-P7** — Wrong projected FV for the configured parameters.

### 2.2.4 End-to-End Journey

**Stage 0 — Setup (before class).** Dr. Alvarez authenticates (host account, FR-1.21), creates a session, accepts defaults or edits any parameter. The portal **shows the computed per-round FV schedule** (confirming the flat $6.00 line under defaults), and she picks **mechanism** and **dice mode**. *(G-P1; mitigates P-P1, P-P7.)*

**Stage 1 — Launch & join.** "Open Session" displays a large **session code** + join URL/QR. A live roster shows count and ready status. *(G-P2, SC-3.)*

**Stage 2 — Run 10 rounds (×10).** See storyboard 2.2.5; she manually advances each phase, narrating as the bubble forms.

**Stage 3 — Liquidation.** After round 10's final dividend + survival check, she triggers liquidation; survivors redeem at the configured value. Final wealth + leaderboard render. *(G-P5.)*

**Stage 4 — Export & report.** She clicks **Export CSV** and **Generate Report**, dispatching the on-demand Python worker. Minutes later she downloads the bundle (price-vs-FV, volume, Gini/wealth, RAD/RD, regressions, CSV + XLSX + summary JSON). *(G-P7, SC-6.)*

### 2.2.5 Professor Journey — One Typical Round (e.g., Round 4)

| Phase | What Dr. Alvarez does | System behavior | Edge cases handled |
|-------|----------------------|-----------------|--------------------|
| **Advance to dividend** | Clicks "Pay Dividends." | Engine credits 100¢/asset; one `DIVIDEND_CREDIT` per holder. | Idempotent: double-click cannot double-pay (deterministic lifecycle key; FR-2 G1). |
| **Run survival check** | Clicks "Run Survival Roll." | Engine rolls 1d6 per asset server-side, deterministic order, seed + per-roll outcomes logged. | Server-authoritative RNG; reproducible from ledger (P-P3, FR-5). |
| **Open trading window** | Clicks "Open Trading (2:00)"; watches book + avg-price-vs-FV. **Broker mode:** reviews requests and approves matches. | CDA: matching engine runs autonomously. Broker: engine records only host-approved matches with attribution. | Broker shows explicit request attribution (P-P6). Host can pause; pausing freezes clock and book. |
| **Close window & discuss** | Clicks "Close Trading." Discusses why price sits above the FV line. | Engine closes the book, releases all escrow, holds at a stable state. | Manual pacing; nothing auto-advances beyond the optional window timer (P-P2). On crash/refresh, host portal recovers full state from the ledger (P-P3). |

All writes flow through the Node realtime engine to the Postgres append-only ledger, so projected analytics, student dashboards, and the eventual Python report read one consistent, recoverable source of truth.

---

# Section 3 — Functional Requirements

> **FR mapping (as required):** FR-1 Auth/Session • FR-2 Game State Machine (incl. snapshots, leaderboard) • FR-3 Ledger & Balance Sheets • FR-4 Matching Engine & Order Book • FR-5 Dice/Risk Generator • FR-6 Host/Broker Panel • FR-7 Analytics & Visualization.
> Canonical names are defined in **Appendix B**; all defaults in **Appendix C**.

## FR-1 — Authentication & Session Management

### 1.1 Authoritative model

The Node/TypeScript service is authoritative for identity, session membership, and connection state. Postgres is the durable source of truth. No client claim (name, role, token contents, actor id) is trusted without server-side validation against persisted state.

### 1.2 Functional sub-requirements

**Session creation & codes**
- **FR-1.1** The host portal SHALL create a session, generating internal `session_id` (UUIDv4) and a human-typeable `session_code`.
- **FR-1.2** The `session_code` SHALL be **6 uppercase characters** from the canonical unambiguous alphabet defined in **Appendix C** (single source of truth; excludes `I, O, L, 1, 0, U`), yielding the documented entropy. *(Resolves the prior FR-1/FR-6 alphabet conflict — Appendix C is authoritative; the regex `^[A-HJ-KM-NP-TV-Z2-9]{6}$` implements it.)*
- **FR-1.3** A `session_code` SHALL be unique among all sessions in a non-terminal state. Codes MAY be reused only after a session reaches the terminal state and is archived.
- **FR-1.4** The host SHALL set capacity at creation (default 100, max 100).
- **FR-1.5** A `session_code` SHALL have a `joins_open`/`joins_locked` flag; joins auto-lock once the FSM leaves `Lobby` unless late-join is explicitly enabled (FR-1.18).

**Student join**
- **FR-1.6** A student SHALL join with exactly a valid `session_code` and a `display_name` (1–32 chars after trimming). No password/email/account.
- **FR-1.7** On join, the server SHALL normalize the name (trim, collapse whitespace, NFKC + lowercase) for uniqueness; the original case is stored for display.
- **FR-1.8** A normalized `display_name` SHALL be unique within a session; a duplicate is rejected `NAME_TAKEN` and the server MAY suggest `name-2`. *(Collision resolution: the server appends a disambiguator on request, or the host may require a roster id; see schema `session_participant.roster_id`.)*
- **FR-1.9** On success the server SHALL create a `session_participant` row (the **canonical identity is `participant_id`**, used everywhere — Appendix B), append a `PARTICIPANT_JOINED` event, grant the initial endowment via `GRANT_INITIAL`, mint a resume token, and return `{participant_id, resume_token, role:"student", snapshot}`.
- **FR-1.10** Initial endowment (Appendix C: 4 assets, 2000¢) SHALL be written exactly once per participant (`GRANT_INITIAL`, idempotent on `participant_id`).

**Resume tokens & reconnection**
- **FR-1.11–1.16** A resume token SHALL be an opaque, signed bearer credential carrying `participant_id`, `session_id`, `role`, `issued_at` (no mutable game state). Stored in `localStorage` keyed by `session_code`. On reconnect the server verifies the signature, confirms the participant exists and is not kicked, and re-binds the new socket WITHOUT creating a participant or re-granting endowment. A participant has at most ONE active socket; a second valid socket supersedes the first (`SUPERSEDED`). Tokens are valid for the session lifetime + a 24h grace; invalidated immediately on kick or host reset. Reconnection restores full client state from the server snapshot.

**Late join, capacity, edge cases**
- **FR-1.17** A reconnect with an invalid/forged/expired token SHALL be rejected `TOKEN_INVALID`; the student may re-join only if `joins_open`.
- **FR-1.18** Late join SHALL be DISABLED by default. If enabled, a late joiner receives standard endowment and a `PARTICIPANT_JOINED` event tagged with the current round; **analytics SHALL flag late joiners, and the late grant is recorded as a `GRANT_INITIAL` event so conservation identities (FR-3.7.5) remain exact even though total cup supply legitimately increases mid-game.**
- **FR-1.19** A disconnected participant's row, balances, and open orders persist; resting orders REMAIN live in the book unless the configured disconnect policy is `CANCEL_ON_DISCONNECT` (Appendix C; default `KEEP`, grace per Appendix C).
- **FR-1.20** Capacity: joins beyond capacity are rejected `SESSION_FULL`; reconnect by an existing participant is never capacity-blocked.

**Host authentication**
- **FR-1.21** Host auth SHALL be stronger than student join: a host authenticates via a **pre-provisioned host account (email + password)** and receives a host JWT with role `host`. *(Host account provisioning, login, and password reset are owned by this FR; magic-link/SSO are deployment options. Per Appendix A, real host credentials are a Phase-5 hardening item — until then, a deployment MUST gate the host portal behind at least a deployment-level secret; FR-1.22 authorization applies regardless.)*
- **FR-1.22** Only a valid host JWT bound to that `session_id` SHALL perform host actions; student tokens are rejected `FORBIDDEN`.
- **FR-1.23** The host SHALL be able to resume their control session via host token; a host disconnect SHALL NOT auto-pause unless "auto-pause-on-host-disconnect" is enabled.
- **FR-1.24** A session SHALL have exactly one owning host; **exactly one active host socket** (FR-6.7.2): a second host login either takes over (with confirmation) or is read-only — never concurrent dual-write. Co-host/TA is a future option.

**Moderation: kick & rename**
- **FR-1.25** The host SHALL **kick** a participant: append `PARTICIPANT_KICKED`, set status `kicked`, invalidate the token, disconnect (`KICKED`), free a capacity slot; ledger/state retained; resting orders auto-cancelled by default.
- **FR-1.26** A kicked participant cannot rejoin while kicked; the host MAY reinstate.
- **FR-1.27** The host SHALL **rename** a participant: re-run uniqueness normalization, append `PARTICIPANT_RENAMED`, broadcast the new name; `participant_id` and all state unchanged.

**Anti-impersonation & integrity**
- **FR-1.28** Identity SHALL bind to `participant_id` (server-issued), never to `display_name`.
- **FR-1.29** All privileged socket events SHALL be authorized server-side against the token's `participant_id`/`role` on **every** message; any client-supplied actor id is ignored.
- **FR-1.30** Rate limiting SHALL apply to join attempts per IP/`session_code` (Appendix C); exceeding returns `RATE_LIMITED`.

### 1.3 Error codes

| Code | Trigger | Client behavior |
|---|---|---|
| `SESSION_NOT_FOUND` | Unknown/closed code | "Check the code" |
| `JOINS_LOCKED` | Past Lobby, late-join off | "The game has started" |
| `NAME_TAKEN` | Normalized name collision | Prompt new name; offer suggestion |
| `SESSION_FULL` | Capacity reached | "Session full" |
| `TOKEN_INVALID` | Bad/expired/forged token | Drop token; offer fresh join |
| `SUPERSEDED` | Newer socket adopted | "Opened elsewhere" |
| `KICKED` | Host kicked | "Removed by host" |
| `FORBIDDEN` | Student token on host action | Silent reject + log |
| `RATE_LIMITED` | Too many attempts | Back-off + retry-after |

### 1.4 Acceptance criteria

- **AC-1.1** Session creation returns a 6-char code from the Appendix C alphabet; two concurrent non-terminal sessions never share a code (10k collision/format test).
- **AC-1.2** `"Alice"`, `" alice "`, `"ALICE"` collide; the second is rejected `NAME_TAKEN`.
- **AC-1.3** A mid-window refresh reconnects via stored token and shows identical cash/inventory/open orders/history with exactly one `GRANT_INITIAL` per `participant_id` and no duplicate row.
- **AC-1.4** A second tab with the same token disconnects the first (`SUPERSEDED`); one active socket per participant.
- **AC-1.5** A forged/edited token is rejected `TOKEN_INVALID`.
- **AC-1.6** A student token cannot trigger any host action (per host action → `FORBIDDEN`).
- **AC-1.7** The 101st join (cap 100) is rejected `SESSION_FULL`; kicking one frees exactly one slot.
- **AC-1.8** Kicking disconnects (`KICKED`), invalidates the token, cancels resting orders; prior trades remain in the ledger.
- **AC-1.9** Renaming preserves `participant_id`, cash, inventory, orders; rename to an existing normalized name → `NAME_TAKEN`.
- **AC-1.10** A client-supplied actor id is ignored; orders attribute to the token's `participant_id`.
- **AC-1.11** Late join → `JOINS_LOCKED` past Lobby unless enabled; when enabled, endowed via `GRANT_INITIAL` and flagged in analytics.
- **AC-1.12** Exceeding the per-IP join rate → `RATE_LIMITED`; legitimate single joins never rate-limited.

---

## FR-2 — Game State Machine (Rounds & Phases) + Snapshots + Leaderboard

### 2.1 Authority

An explicit FSM is owned and executed exclusively by the authoritative Node engine. Clients render the current `(round, phase)` but NEVER compute transitions. Every transition is atomic (writes its event(s) and the new `(round, phase)` in a single transaction before broadcasting). Phase progression is **host-driven by default**, with an **optional auto-advance timer for `TradingOpen`** (Appendix C default 120 s).

### 2.2 States / phases (canonical — Appendix B)

| State | Meaning | Order book | Timer |
|---|---|---|---|
| `Lobby` | Pre-game; participants join, host sets params | Closed | none |
| `RoundStart` | Round `n` begins | Closed | none |
| `DividendPayout` | Pay dividend per surviving asset | Closed | none |
| `SurvivalCheck` | Roll 1d6 per asset; destroy on `1` | Closed | none |
| `TradingOpen` | Trading window; matching live | **Open** | window timer (default 120 s) |
| `TradingClosed` | Window ended; book frozen & cancelled | Closed | none |
| `Liquidation` | After round N: pay liquidation per surviving asset | Closed | none |
| `GameOver` | Terminal; analytics/report/export enabled | Closed | none |
| `Paused` | Global overlay over any active phase | Frozen | timer held |

Round counter `n ∈ [1, N]` (N default 10). `DividendPayout → SurvivalCheck → TradingOpen → TradingClosed` repeats each round. After `TradingClosed` of round n < N → `RoundStart(n+1)`; after `TradingClosed` of round N → `Liquidation`.

> **Sequencing note (authoritative, INV-19).** Each round's order is **dividend → survival → trade**. Round N runs its dividend, survival check, then its final trading window; `Liquidation` then pays the liquidation value per asset that survived round N's survival check. (The host MAY skip round N's trading window via control; default runs it.) An asset destroyed in round n still earned round n's dividend.

### 2.3 Transition table

Triggers: **H** host, **T** timer, **E** engine-automatic, **H/T** host-or-timer.

| # | From | To | Trigger | Guard | Engine actions |
|---|---|---|---|---|---|
| T1 | `Lobby` | `RoundStart(1)` | H | ≥1 participant; params valid; config frozen on start | Lock joins; emit `GAME_STARTED`, `ROUND_STARTED(1)`; write initial snapshot |
| T2 | `RoundStart(n)` | `DividendPayout(n)` | H/E | in `RoundStart` | emit `PHASE_ENTERED(DividendPayout,n)` |
| T3 | `DividendPayout(n)` | `SurvivalCheck(n)` | H | dividends not yet paid this round; **Σ escrow == 0 globally (INV-16)** | credit dividend × surviving assets to each owner on **total inventory (INV-19)**; one `DIVIDEND_CREDIT` per participant; mark done |
| T4 | `SurvivalCheck(n)` | `TradingOpen(n)` | H | survival not yet run this round; **Σ escrow == 0 (INV-16)** | bulk-roll 1d6/asset (FR-5); destroy on 1; emit `SURVIVAL_ROLLED` + `ASSET_DESTROYED`×k; mark done |
| T5 | `TradingOpen(n)` | `TradingClosed(n)` | H/T | in `TradingOpen` | stop timer; freeze matching; cancel all resting orders; **release all escrow**; emit `WINDOW_CLOSED`, `ORDER_CANCELLED`×open |
| T6 | `TradingClosed(n)` | `RoundStart(n+1)` | H/E | n < N | increment round; emit `ROUND_STARTED(n+1)`; write snapshot |
| T7 | `TradingClosed(N)` | `Liquidation` | H/E | n == N | emit `PHASE_ENTERED(Liquidation)` |
| T8 | `Liquidation` | `GameOver` | H | liquidation not paid; **Σ escrow == 0** | credit liquidation × surviving assets; one `LIQUIDATION_CREDIT` per participant; compute leaderboard (FR-2.9); emit `GAME_OVER`; final snapshot |
| T9 | any active | `Paused` | H | not `Paused`/`GameOver` | snapshot prior `(round,phase)`; if `TradingOpen`, capture remaining ms & freeze matching; emit `GAME_PAUSED{prior,remaining_ms}` |
| T10 | `Paused` | prior phase | H | was `Paused` | restore prior; if prior `TradingOpen`, resume timer from captured ms & re-open matching; emit `GAME_RESUMED` |
| T11 | any non-terminal | `GameOver` | H (confirm) | host confirms | freeze book, cancel orders, release escrow; emit `GAME_ABORTED`+`GAME_OVER` (no liquidation unless reached normally) |

**Auto-advance scope:** by default only T5 has a timer. T2/T6/T7 MAY be configured to auto-chain. The host always retains a manual "Close Window."

### 2.4 Guard conditions

- **G1 (idempotent dividends):** allowed only if `dividend_paid[n]==false`; a replayed trigger is a no-op (deterministic lifecycle key, FR-3.5/§7.2). Recovery checks the ledger.
- **G2 (idempotent survival):** allowed only if `survival_done[n]==false`; on re-entry, persisted outcomes are reused (no re-roll; FR-5).
- **G3 (round bounds):** T6 requires n < N; T7 requires n == N; never enter `RoundStart(N+1)`.
- **G4 (single liquidation):** T8 allowed only if `liquidation_paid==false`.
- **G5 (no transition while paused):** only T10 (Resume) or T11 (Abort) legal.
- **G6 (authority):** every trigger requires a valid host token; timer triggers are engine-generated.
- **G7 (no trading outside window):** order placement/matching accepted ONLY in `TradingOpen` and not `Paused`; else `MARKET_CLOSED`/`WINDOW_NOT_OPEN`.
- **G8 (INV-16 escrow gate):** transition into any balance-mutating phase (`DividendPayout`, `SurvivalCheck`, `Liquidation`) requires `Σ escrowCents == 0 AND Σ escrowUnits == 0` globally — the window-close command MUST have fully committed first.

### 2.5 Pause / resume & timer semantics

- **FR-2.1** `Pause` is a global overlay from any active phase; freezes the book and, if `TradingOpen`, captures `remaining_ms` and stops the countdown.
- **FR-2.2** `Resume` restores the exact prior `(round, phase)`; if `TradingOpen`, the timer resumes from captured `remaining_ms` (not restart), broadcasting the new `window_deadline`.
- **FR-2.3** Orders while `Paused` → `MARKET_CLOSED`; pre-pause resting orders remain (not cancelled by pause).
- **FR-2.4** The authoritative countdown is server-side; the server broadcasts `window_deadline` (epoch ms) and clients render to it. Clock skew is handled by syncing to `window_deadline` via the **time-sync handshake (FR-2.10)**, never client-local elapsed time.
- **FR-2.5** On reconnect during `TradingOpen` the client receives the current `window_deadline`; during `Paused`, the frozen overlay state and `remaining_ms`.

### 2.6 Crash recovery & snapshots **(functional owner for §5.14 / NFR-REL-5)**

- **FR-2.6** State = **latest snapshot ⊕ replay of events after `snapshot.seq`**. The FSM `(round, phase)` and the `dividend_paid[]`/`survival_done[]`/`liquidation_paid` flags are reconstructed from the combined event stream.
- **FR-2.7** Snapshots SHALL be written **at every phase transition** and **every 30 s during `TradingOpen`** (Appendix C). The session-create transition writes an initial snapshot. Each snapshot is internally consistent (passes a conservation check) and restorable standalone + ledger tail.
- **FR-2.8** If the engine crashes mid-`TradingOpen`: on recovery, re-enter `TradingOpen` only if `window_deadline` has not passed; otherwise transition to `TradingClosed`.
- **FR-2.9 (Leaderboard / final ranking — functional owner).** On entering `GameOver` via normal liquidation, the engine SHALL compute an authoritative ranking of participants by **final realized cash** (cash after all dividends, trades, and `LIQUIDATION_CREDIT`; inventory is 0 post-liquidation). Ties are broken by **earliest-joined `participant_id`** then lexical `participant_id`. The ranking is emitted as a `LEADERBOARD_COMPUTED` event (payload-only, no balance legs) and surfaced to students and the host. *(Live in-game ranking is display-only and uses Mark-to-Market; the authoritative leaderboard uses realized cash — see FR-3.8 / FR-7.2.8.)*
- **FR-2.10 (Time-sync handshake).** The client and server SHALL run a lightweight time-sync (client sends `t0`, server replies `t_server`, client computes offset using RTT/2 compensation) on connect and periodically (Appendix C: every 20 s during `TradingOpen`), so client countdown drift stays within NFR-PERF-10's bound. Correctness never depends on it; it is display-only.
- **FR-2.11** Recovery SHALL NOT re-pay dividends, re-roll survival, or re-pay liquidation for any round/phase already marked done (G1, G2, G4 via replay; idempotency keys §7.2).

### 2.7 Acceptance criteria

- **AC-2.1** Out-of-table transitions (e.g., `Lobby → TradingOpen`) are rejected with no state change.
- **AC-2.2** "Pay Dividends" twice credits each owner exactly once; one `DIVIDEND_CREDIT` set per round.
- **AC-2.3** Running survival twice in one round does not re-roll; the second is a no-op.
- **AC-2.4** `TradingOpen` auto-closes after the configured duration via the engine timer.
- **AC-2.5** Pause at 47 s remaining → resume with 47 s (±1 s); book re-opens; pre-pause resting orders present.
- **AC-2.6** While `Paused`, all phase-advance triggers and order placements are rejected; only Resume/Abort accepted.
- **AC-2.7** After round 10's `TradingClosed`, the engine goes to `Liquidation` (not `RoundStart(11)`), pays liquidation exactly once, ends in `GameOver`.
- **AC-2.8** Kill/restart mid-game restores the exact `(round, phase)` and all flags from snapshot+replay with no re-payment/re-roll (balance diff = 0).
- **AC-2.9** A trading order accepted at `window_deadline − ε` succeeds; at `+ ε` rejected `MARKET_CLOSED`.
- **AC-2.10** Each transition emits its event(s) and new `(round, phase)` atomically; a kill between write and broadcast leaves a consistent recoverable state.
- **AC-2.11** On normal game end, `LEADERBOARD_COMPUTED` ranks by realized cash with the specified tie-break; the ranking matches an independent recomputation from the ledger.
- **AC-2.12** A dividend/survival/liquidation transition attempted while `Σ escrow ≠ 0` is rejected (INV-16) until window-close completes.

---

## FR-3 — Ledger & Balance Sheets

### 3.0 Scope & principles

The ledger is the append-only, event-sourced record of every balance-affecting event. All current student state (cash in integer cents; cup inventory) is **derived** from the ledger.

- **P1 — Single source of truth.** Postgres holds the append-only ledger. The Node in-memory projection MUST be reconstructable from the ledger alone.
- **P2 — Integer cents only.** Every monetary field is a signed 64-bit integer in cents. No floats on the financial path (display formatting only at the last render step).
- **P3 — Append-only.** Ledger rows are immutable; corrections are appended as `REVERSAL`/`ADJUSTMENT` events.
- **P4 — Double-entry discipline.** Every financial event balances to zero per unit dimension across named accounts.
- **P5 — Idempotency.** Every event carries a deterministic key; replay yields identical derived state.
- **P6 — Invariants always hold.** Cash ≥ 0 and inventory ≥ 0 for every student at every committed point (INV-1); violating operations are rejected before append, never appended-then-reversed.

> **Two append-only streams, one sequence (resolves the FR-3/FR-4 escrow-ledger contradiction).** There are two append-only event streams that **share one per-session, gap-free `seq` (INV-21)**:
> 1. **Financial ledger** (this FR): the double-entry conservation log. Only `GRANT_INITIAL`, `DIVIDEND_CREDIT`, `ASSET_DESTROYED`, `TRADE_FILL`, `LIQUIDATION_CREDIT`, `REVERSAL`, `ADJUSTMENT` are financial events with balanced legs.
> 2. **Operational stream**: order/escrow/window/phase lifecycle (`ORDER_ACCEPTED`, `ORDER_REJECTED`, `ORDER_CANCELLED`, `ESCROW_RESERVED`, `ESCROW_RELEASED`, `WINDOW_OPENED`, `WINDOW_CLOSED`, `PHASE_ENTERED`, `MECHANISM_SWITCHED`, host-control + admin events). These drive book/escrow recovery (FR-4.5.12) but are **NOT** in the conservation sums.
>
> **Escrow is projection-side and is NOT a financial-ledger account.** Escrow reservation/release appears only in the operational stream. "Gap-free" (INV-21 / schema) applies to the **combined** `seq`; the financial-ledger subset may be sparse within that `seq` but preserves its own order.

### 3.1 Account model (double-entry framework)

| Account | Type | Holds |
|---|---|---|
| `STUDENT:<participant_id>:CASH` | Student | cents |
| `STUDENT:<participant_id>:CUPS` | Student | asset units |
| `SYS:GRANT_CASH` / `SYS:GRANT_CUPS` | System | source of initial grants |
| `SYS:DIVIDEND` | System | dividend issuer |
| `SYS:LIQUIDATION` | System | liquidation issuer |
| `SYS:SINK_CUPS` | System | destination for destroyed/liquidated cups |
| `SYS:ADJUST` | System | counter-account for `ADJUSTMENT`/`REVERSAL` |

- **FR-3.1.1** Every financial event MUST sum to zero across its legs **within each unit dimension separately** (cents legs sum to 0; cup legs sum to 0). Cash and cups never mix in a leg total.
- **FR-3.1.2** A `TRADE_FILL` carries four legs: buyer CASH −, seller CASH +, seller CUPS −, buyer CUPS +.

### 3.2 Financial ledger event schema

- **FR-3.2.1** Each financial event row carries at minimum: `event_id` (UUID PK), `session_id`, `seq` (combined-stream per-session monotonic), `idempotency_key` (UNIQUE per session), `event_type`, `round`, `phase`, `participant_id`, `counterparty_id`, `cash_delta`, `cup_delta`, `unit_price`, `quantity`, `legs` (JSONB balanced-leg breakdown), `caused_by` (FK to corrected/originating event), `actor_user_id` (host for admin events), `command_id`, `reason` (for ADJUSTMENT/REVERSAL), `created_at`.
- **FR-3.2.2** `seq` is assigned by a single authority (per-session monotonic counter inside one DB transaction). Gap-free per session **across the combined stream (INV-21)**.
- **FR-3.2.3** `legs` is canonical; the delta columns are convenience copies derivable from `legs`. On disagreement, `legs` wins and the row is flagged for audit.
- **FR-3.2.4** Rows are immutable (INSERT only); the play-time DB role lacks `UPDATE`/`DELETE` on the ledger. Corrections use `REVERSAL`/`ADJUSTMENT`.

### 3.3 Event types & semantics

| `event_type` | When | Subject `cash_delta` | Subject `cup_delta` | Mirror leg(s) |
|---|---|---|---|---|
| `GRANT_INITIAL` | Endowment (round 0; also late-join) | `+2000` | `+4` | `SYS:GRANT_CASH`, `SYS:GRANT_CUPS` |
| `DIVIDEND_CREDIT` | End of round, per surviving asset | `+100 × surviving_qty` | `0` | `SYS:DIVIDEND` |
| `ASSET_DESTROYED` | Survival check fails | `0` | `−destroyed_qty` | `SYS:SINK_CUPS` |
| `TRADE_FILL` | Order match in window | buyer `−(price×qty)` / seller `+(price×qty)` | buyer `+qty` / seller `−qty` | counterparty's mirrored legs (intra-student) |
| `LIQUIDATION_CREDIT` | After round N survival, per surviving asset | `+600 × surviving_qty` | `−surviving_qty` (retired) | `SYS:LIQUIDATION`, `SYS:SINK_CUPS` |
| `REVERSAL` | Admin correction | inverse of target | inverse of target | inverse mirror; `caused_by` = corrected event |
| `ADJUSTMENT` | Manual host correction (disputes) | host-specified | host-specified | balanced against `SYS:ADJUST`; `reason` required |

- **FR-3.3.1 — Dividend.** Default is one aggregated `DIVIDEND_CREDIT` per student per round, `quantity` = **total folded-ledger inventory** at the dividend instant (INV-19), `unit_price` = 100.
- **FR-3.3.2 — Order of operations.** Fixed: (1) `DIVIDEND_CREDIT` on current total inventory → (2) `SurvivalCheck`/`ASSET_DESTROYED` → (3) (round N only) `LIQUIDATION_CREDIT` on post-survival inventory. At each of these steps `Σ escrow == 0` (INV-16).
- **FR-3.3.3 — Destruction.** Each surviving asset faces 1/6 destruction; the engine resolves server-side (RNG seed + per-roll outcomes logged, FR-5) and emits one `ASSET_DESTROYED` per student per round with `quantity` = number destroyed (0 ⇒ no event). No cash.
- **FR-3.3.4 — Liquidation.** After round N's survival check, every remaining cup is bought back at the liquidation value and retired. Post-liquidation, every student's CUPS = 0.
- **FR-3.3.5 — Trade legs.** A `TRADE_FILL` carries buyer + seller and represents exactly one fill. Partial fills produce multiple balanced `TRADE_FILL` events.
- **FR-3.3.6 — REVERSAL/ADJUSTMENT workflow (functional owner with FR-6).** A `REVERSAL`/`ADJUSTMENT` MAY be issued only by the host through the FR-6 correction surface (FR-6.8), is authorized against host ownership, requires a `reason`, records `actor_user_id` + `command_id`, and is itself an immutable financial event. The original event row is never modified.

### 3.4 Deriving current state (projection)

- **FR-3.4.1** `cash(p) = Σ legs.amount where account = STUDENT:<p>:CASH`; `inventory(p) = Σ legs.amount where account = STUDENT:<p>:CUPS`. Folding is in `seq` order.
- **FR-3.4.2** The Node service maintains an in-memory balances projection updated incrementally; on boot it is rebuilt from snapshot + ledger tail.
- **FR-3.4.3** A materialized `balances` table MAY store current state with `last_applied_seq`, updated in the same DB transaction as the event; on disagreement, the ledger wins and the table is rebuilt.
- **FR-3.4.4** At every phase transition and end-of-round, the service MUST verify `projection == fold(ledger)`; any mismatch halts the session to a SAFE/PAUSED state and alerts the host.

### 3.5 Idempotency

- **FR-3.5.1** Every event has an `idempotency_key` unique per session; INSERT uses `ON CONFLICT (session_id, idempotency_key) DO NOTHING`.
- **FR-3.5.2 — Deterministic keys:**

| Event | Key |
|---|---|
| `GRANT_INITIAL` | `grant:{participant_id}` |
| `DIVIDEND_CREDIT` | `div:{round}:{participant_id}` |
| `ASSET_DESTROYED` | `destroy:{round}:{participant_id}` |
| `LIQUIDATION_CREDIT` | `liq:{participant_id}` |
| `TRADE_FILL` | `trade:{match_id}:{leg_seq}` |
| `REVERSAL` | `rev:{target_event_id}` |
| **Order acceptance** | `order:{participant_id}:{window_id}:{client_op_id}` |
| **Order cancel (window-close & explicit)** | `cancel:{window_id}:{order_id}` |
| **Window close** | `winclose:{window_id}` |

- **FR-3.5.3** Settlement and window-close are **resumable / exactly-once-in-effect**: re-running after a crash re-emits the same keys; committed events conflict-skip, missing ones insert.
- **FR-3.5.4** Projection application is idempotent (track highest applied `seq`; ignore `seq ≤ last_applied`).

### 3.6 Crash recovery / replay

- **FR-3.6.1** On (re)start, rebuild the projection from latest snapshot + folding ledger events with `seq > snapshot.seq` (FR-2.6). No play-affecting writes until recovery completes.
- **FR-3.6.2** Replay is **logically identical** to pre-crash state under the canonical serialization defined in Appendix B (not necessarily byte-identical JSON): same balances, inventory, escrow, and order-book ordering. *(This replaces the prior over-strong "byte-identical" wording.)*
- **FR-3.6.3** Mid-settlement crashes re-invoke settlement with the same deterministic keys; partial work conflict-skips; the remainder completes. Settlement is a pure function of `(session state, round)`.
- **FR-3.6.4** A trade is real only once its `TRADE_FILL` is durably committed. **The matching engine MUST durably persist the fill before broadcasting/acking it (MUST, aligned with FR-4.6.10).**

### 3.7 Invariants & enforcement

- **FR-3.7.1 — No negative cash.** Reject a buy at placement/match if it would drive cash < 0 (never appended-then-reversed).
- **FR-3.7.2 — No negative inventory (no short selling).** Reject a sell if `inventory − qty < 0`.
- **FR-3.7.3 — Open-order reservation.** Usable cash = `cash − Σ open-bid escrow`; usable cups = `inventory − Σ open-ask escrow`. Reservations are projection/operational-side, not financial-ledger events.
- **FR-3.7.4 — Database-level guard.** `cash_cents >= 0` and `cups >= 0` are enforced as CHECK constraints. *(Since OOS-8 prohibits negative balances/short selling in shipped builds, these are unconditional — there is no switchable flag that disables them; see §5 note.)*
- **FR-3.7.5 — Conservation checks (each end-of-round + on demand), now inclusive of corrections (resolves the false-alarm gap):**
  - **Cash:** `Σ student cash = Σ GRANT_INITIAL + Σ DIVIDEND_CREDIT + Σ LIQUIDATION_CREDIT + Σ ADJUSTMENT_cash + Σ REVERSAL_cash`.
  - **Cups:** `Σ student cups = Σ granted cups − Σ destroyed cups − Σ liquidated cups + Σ ADJUSTMENT_cups + Σ REVERSAL_cups`.
  - **Zero-sum legs:** for every financial `event_id`, `Σ legs.amount = 0` per unit dimension.
- **FR-3.7.6** Any failed invariant/conservation check → PAUSED, trading blocked, snapshot, host alert; resume only after the check passes (typically after a `REVERSAL`/`ADJUSTMENT`).

### 3.8 Portfolio value computation (student-facing)

- **FR-3.8.1 — Mark-to-Fundamental (MtF):** `cash + inventory × FV(round)`, the rational benchmark, using the **computed per-round FV** (not a literal 600).
- **FR-3.8.2 — Mark-to-Market (MtM):** `cash + inventory × P_last`, where `P_last` is the last executed trade price in the current/most-recent window; fallback to `FV(round)` if no trades yet (labeled "no trades yet").
- **FR-3.8.3 — Show both,** distinctly labeled; SHOULD show spread `MtM − MtF`.
- **FR-3.8.4 — Settlement uses neither.** Realized cash changes come only from dividend/destruction/liquidation/trade events. Mark-to-X is display-only.
- **FR-3.8.5 — Precision.** Computed in integer cents (FV reference may be a real-valued cents quantity for display only; never a balance); format to dollars at render.

### 3.9 Acceptance criteria

| ID | Criterion |
|---|---|
| AC-3.1 | N joins + start ⇒ exactly N `GRANT_INITIAL` (each `+2000`/`+4`); folded balance `2000/4`. |
| AC-3.2 | Every financial event: `Σ legs = 0` in cents AND in cups independently. |
| AC-3.3 | Folded `cash ≥ 0` and `cups ≥ 0` always; no committed negative balance. |
| AC-3.4 | A buy exceeding usable cash is rejected with no ledger event. |
| AC-3.5 | A sell exceeding usable cups is rejected with no ledger event. |
| AC-3.6 | A `TRADE_FILL` moves exactly `price×qty` cents and `qty` cups; intra-student totals unchanged by the trade. |
| AC-3.7 | At end of round R, each student gets `DIVIDEND_CREDIT = 100 × total inventory at dividend time`. |
| AC-3.8 | Destruction reduces cups by the rolled count, credits zero cash; `SYS:SINK_CUPS` reflects it. |
| AC-3.9 | After round N liquidation, every student `cups = 0`, each got `+600 × surviving_qty`. |
| AC-3.10 | Re-running settlement produces no duplicate effects (deterministic keys). |
| AC-3.11 | Kill/restart mid-session reconstructs balances exactly (logically identical, canonical serialization). |
| AC-3.12 | Materialized `balances` equals folded ledger at every phase boundary; mismatch pauses the session. |
| AC-3.13 | Conservation identities (incl. ADJUSTMENT/REVERSAL) hold at every checkpoint; a legitimate ADJUSTMENT does NOT false-pause. |
| AC-3.14 | Dashboard shows both MtM and MtF in cents-accurate dollars; MtM falls back to FV when no trades. |
| AC-3.15 | No float in any stored/transported/matched monetary value (static + runtime checks). |
| AC-3.16 | A `REVERSAL` exactly negates its target's legs; conservation still holds; the original row remains. |

### 3.10 Worked numeric example (default params — FV = 600 every round)

> *Using the authoritative default FV of 600¢ throughout (no placeholders), so the MtF benchmark matches the locked constant.*

Student **S1**, all amounts in cents. Start (`GRANT_INITIAL`): cash 2000, cups 4.

**Round 1** — buys 1 cup @ 600 (S1 = buyer): cash 1400, cups 5. Settlement: dividend on 5 → +500 ⇒ 1900; survival destroys 1 ⇒ cups 4.
End R1: cash **1900**, cups **4**. MtM (P_last 600) = `1900 + 4×600 = 4300` ($43.00); MtF (FV 600) = `1900 + 4×600 = 4300` ($43.00); spread 0.

**Round 2** — sells 2 cups @ 650 (S1 = seller): cash 3200, cups 2. Dividend on 2 → +200 ⇒ 3400; 0 destroyed.
End R2: cash **3400**, cups **2**. MtM (P_last 650) = `3400 + 2×650 = 4700` ($47.00); MtF (FV 600) = `3400 + 2×600 = 4600` ($46.00); spread **+100** (+$1.00) — the on-paper bubble premium the market is pricing above fundamental.

**Round 3** — buys 1 cup @ 590 (S1 = buyer): cash 2810, cups 3. Dividend on 3 → +300 ⇒ 3110; 1 destroyed ⇒ cups 2.
End R3: cash **3110**, cups **2**. MtM (P_last 590) = `3110 + 2×590 = 4290` ($42.90); MtF (FV 600) = `3110 + 2×600 = 4310` ($43.10); spread **−20** — the market is momentarily *below* fundamental.

**Conservation cross-checks (S1):**
- Cups: `4 + 2 bought − 2 sold − 2 destroyed = 2` ✓
- Cash: `2000 grant + (−600 + 1300 − 590 trades) + (500 + 200 + 300 dividends) = 3110` ✓ (trade legs net zero across the student population per FR-3.7.5).

---

## FR-4 — Matching Engine & Order Book

### 4.0 Scope & mechanism selection

The Matching Engine is the authoritative core of the realtime Node service. It owns the in-memory order book, executes all matching, mutates balances/inventory, and emits the append-only streams (FR-3) plus WebSocket events. It is the only component permitted to mutate cash, inventory, and order state during an open window.

- **FR-4.0.1** A session supports exactly one mechanism at a time, recorded on the session: `CONTINUOUS_DOUBLE_AUCTION` (CDA, default) or `BROKER`. `CALL_MARKET` is an **optional future** alternative (FR-4.11); it is **not selectable** — the engine and DB MUST reject selecting it (OOS-7).
- **FR-4.0.2 (extended per INV-22) — Config immutability within a window.** Mechanism MUST NOT change mid-round. No **matching-affecting config** (mechanism, `tick_size_cents`, `max_price_cents`, `min_price_cents`, `max_order_qty`, self-match policy, the current open window's duration) changes while a window is open; switches are permitted only between windows and are recorded as `MECHANISM_SWITCHED`/config-change operational events.
- **FR-4.0.3** All matching/escrow/settlement is integer cents (cash) and integer units. No floats. Non-integer input is rejected at validation. **Additionally (INV-24): `quantityOrdered × limitPriceCents` and all running escrow sums MUST remain in int64-safe range** (validation rule `V-ESCROW-RANGE`).

### 4.1 Order model

- **FR-4.1.1** An order carries: `orderId` (UUID), `sessionId`, `roundNumber`, **`windowId`** (the specific window instance — INV-20: freshly generated each window-open, never reused), `ownerId` (= `participant_id`), `side` (`BID`|`ASK`), `quantityOrdered`>0, `quantityFilled`≥0, `quantityRemaining` (derived), `limitPriceCents`>0, `status`, `escrowCents`≥0 (BID), `escrowUnits`≥0 (ASK), `sequenceNumber` (engine-global per-session acceptance order = the combined-stream `seq`; primary time-priority key), `acceptedAtMs` (informational), `client_op_id` (the canonical idempotency key — Appendix B), `version` (incremented per projection mutation, echoed in `BALANCE_UPDATE` for client reconciliation; **FR-4.15**).
- **FR-4.1.2** `status ∈ {PENDING, PARTIALLY_FILLED, FILLED, CANCELLED, REJECTED}`. (`EXPIRED` is **not** used in the shipped flow; orders end only via fill, explicit cancel, or window-close cancel — the schema retains no live `expired` behavior.)
- **FR-4.1.3** Legal transitions: `(new)→REJECTED|PENDING`; `PENDING→FILLED|PARTIALLY_FILLED|CANCELLED`; `PARTIALLY_FILLED→PARTIALLY_FILLED|FILLED|CANCELLED`. No transition out of a terminal state; any attempt is logged `ENGINE_INVARIANT_WARNING`.
- **FR-4.1.4** An aggressive order fully filled on entry never rests.
- **FR-4.1.5** Limit orders only in MVP; missing `limitPriceCents` is a rejection.

### 4.2 Order book structure

- **FR-4.2.1** Each open window has exactly one book scoped by `(sessionId, windowId)`; closed-window orders never exist on a live book.
- **FR-4.2.2** Bids sorted price-DESC then `sequenceNumber`-ASC; asks price-ASC then `sequenceNumber`-ASC.
- **FR-4.2.3** Best bid = highest BID; best ask = lowest ASK; spread = bestAsk − bestBid. **In CDA, a different-owner cross MUST NOT persist after processing (INV-7, CDA-scoped — INV-23).**
- **FR-4.2.4** Recommended: per-price FIFO queues with a sorted level index. The engine relies on directional index scans (bids backward, asks forward).
- **FR-4.2.5** The engine exposes an aggregated, anonymized depth view `{priceCents, totalQuantityRemaining, orderCount}` per side; no owner identities in the public view.

### 4.3 Matching algorithm (CDA)

- **FR-4.3.1–4.3.2** On acceptance, the engine immediately attempts to match before resting any remainder. A BID crosses if `bid.limit ≥ bestAsk`; an ASK crosses if `ask.limit ≤ bestBid`.
- **FR-4.3.3 — Execution price = resting (maker) price.** A crossing trade executes at the resting order's price (price improvement to the aggressor).
- **FR-4.3.4 — Priority:** best price first; within a level, lowest `sequenceNumber` first (FIFO). `sequenceNumber` is authoritative for ties.
- **FR-4.3.5–4.3.8** Fill qty per match = `min(incoming.remaining, resting.remaining)`. A single incoming order MAY sweep multiple levels while it crosses and has remaining qty and the best opposite order is not self-owned (FR-4.5.6). Remainder rests at `incoming.limit`; escrow adjusted to cover only the remainder. Whole-unit fills only.
- **FR-4.3.9 — Determinism.** Same ordered command sequence ⇒ logically identical trade sequence and end state on replay (canonical serialization; supports recovery & analytics parity).
- **FR-4.3.10 — Worked example:** Resting `ASK 3 @ 200 (seq 10)`, `ASK 5 @ 210 (seq 12)`; incoming `BID 6 @ 215 (seq 20)` ⇒ Fill 1: 3 @ 200 (A1 FILLED); Fill 2: 3 @ 210 (A2 PARTIALLY_FILLED, 2 left); incoming FILLED. Buyer pays `3×200 + 3×210 = 1230` for 6 units.

### 4.4 Pre-trade validation / acceptance rules

- **FR-4.4.1** Every order command passes ALL rules below, inside the per-session serialized command (race-free). First failure ⇒ `REJECTED` with a machine code; no rest, no escrow.
- **FR-4.4.2 — Validation rule table** (first failure wins):

| # | Rule | Condition | Reject code |
|---|---|---|---|
| 1 | `V-WINDOW` | A window is OPEN and the order's `windowId` matches the live window | `WINDOW_NOT_OPEN` |
| 2 | `V-MECH` | Mechanism accepts direct entry (CDA; broker gating per FR-4.7) | `MECHANISM_NOT_ACCEPTING_ORDERS` |
| 3 | `V-AUTH` | `ownerId` is an authenticated, active, non-kicked member | `NOT_AUTHORIZED` |
| 4 | `V-SIDE` | `side ∈ {BID, ASK}` | `INVALID_SIDE` |
| 5 | `V-QTY-INT` | `quantityOrdered` integer | `QTY_NOT_INTEGER` |
| 6 | `V-QTY-POS` | `quantityOrdered ≥ 1` | `QTY_NOT_POSITIVE` |
| 7 | `V-QTY-MAX` | `quantityOrdered ≤ max_order_qty` (Appendix C) | `QTY_EXCEEDS_MAX` |
| 8 | `V-PRICE-PRESENT` | `limitPriceCents` present | `PRICE_REQUIRED` |
| 9 | `V-PRICE-INT` | `limitPriceCents` integer | `PRICE_NOT_INTEGER` |
| 10 | `V-PRICE-POS` | `limitPriceCents ≥ 1` | `PRICE_NOT_POSITIVE` |
| 11 | `V-PRICE-BAND` | `min_price_cents ≤ limitPriceCents ≤ max_price_cents` (Appendix C) | `PRICE_OUT_OF_BOUNDS` |
| 12 | `V-TICK` | multiple of `tick_size_cents` | `PRICE_NOT_ON_TICK` |
| 13 | `V-FUNDS` (BID) | available cash ≥ `qty × limit` | `INSUFFICIENT_CASH` |
| 14 | `V-INV` (ASK) | available inventory ≥ `qty` | `INSUFFICIENT_INVENTORY` |
| 15 | `V-ESCROW-RANGE` | `qty × limit` and running sums in int64-safe range | `ORDER_TOO_LARGE` |
| 16 | `V-RATE` | under per-window open-order cap (Appendix C) | `RATE_LIMITED` |
| 17 | `V-RATE-THROUGHPUT` | under per-window command-throughput cap (Appendix C) | `RATE_LIMITED` |
| 18 | `V-DEDUPE` | `client_op_id` not already seen for this owner+window | `DUPLICATE_CLIENT_OP_ID` |

- **FR-4.4.3** A rejection is a normal outcome: return the code to the placing client and append an `ORDER_REJECTED` event to the **operational** stream (no balance legs, no financial-ledger effect; it consumes a combined-`seq` slot).
- **FR-4.4.4 / 4.4.5** Available cash = `totalCash − Σ open-BID escrow`; available inventory = `held − Σ open-ASK escrow`. A BID escrows `qty × limit` (upper bound; refunded on each fill — FR-4.6.5). An ASK escrows `qty` units.
- **FR-4.4.6** Escrow is checked and reserved atomically with acceptance.
- **FR-4.4.7** Order entry is valid only in `TradingOpen`; round events run with the window closed (mutual exclusion via the FSM + INV-16).
- **FR-4.4.8** Validation does not depend on the book (a crossing/locking order is valid and simply executes). Self-cross handled at match time.
- **FR-4.4.9** All numerics arrive as integers; strings/floats/NaN/Infinity/over-range rejected.
- **FR-4.4.10 — Idempotency.** A retry with the same `client_op_id` returns the original outcome (existing `orderId`/status). Dedupe scope = `(ownerId, windowId, client_op_id)`, **persisted via the `order:{...}` idempotency key (FR-3.5.2) so it survives crash/replay (INV-26)**. Orders without a `client_op_id` get no dedupe protection (documented; reconnect-retry then risks a duplicate).

**AC-4.4:** `qty=0/-1/2.5`, `price=0/-10/19.99-float`, off-tick, out-of-band each return the matching code with no rest and no escrow; a 2000¢ student placing `BID 5 @ 500` is rejected `INSUFFICIENT_CASH` while `BID 4 @ 500` succeeds (available → 0); a student holding 4 units with an open `ASK 4` placing another `ASK 1` is rejected `INSUFFICIENT_INVENTORY`; an order with a previous (closed) `windowId` is rejected `WINDOW_NOT_OPEN`; re-sending the same `client_op_id` returns the original `orderId` even across a reconnect/replay.

### 4.5 Concurrency & correctness (critical)

- **FR-4.5.1** All state mutation for a session occurs through a **single logical serialized execution context** (single-threaded loop or per-session command queue/actor). No two commands for the same session execute concurrently; cross-session parallelism is permitted.
- **FR-4.5.2** Every state-changing intent is a command on the session's FIFO queue. The engine assigns the monotonic `sequenceNumber` (= combined-stream `seq`) at dequeue, then executes to completion (validate → escrow → match → settle → persist → broadcast) before the next.
- **FR-4.5.3 / 4.5.4 — No double-spend / double-sell.** Escrow at acceptance + `available = total − escrow` ⇒ two orders from the same student that together exceed cash/inventory cannot both succeed.
- **FR-4.5.5 — Fill atomicity.** A fill mutates buyer/seller cash & inventory, both escrows, both order projections, and appends one `TRADE_FILL` as one indivisible step; any precondition failure rolls back the whole fill and raises `ENGINE_INVARIANT_WARNING`. (INV-8)
- **FR-4.5.6 — Self-matching prevention.** Self-owned resting liquidity is not matched. **Default policy = `CANCEL_RESTING`** (Appendix C; resolves the prior SKIP/CANCEL/reject conflict — Appendix C is authoritative): cancel the owner's crossing resting order(s), release escrow, then continue matching the incoming order against the rest of the book. Alternatives `SKIP` and `REJECT_INCOMING` are configurable. The chosen policy is recorded.
- **FR-4.5.7 / INV-25 — No stranded cross.** If a `SKIP` policy is configured, after any command completes the engine MUST re-scan and ensure no resting order skipped for self-match remains crossed against a **different** owner; any such cross is immediately matched in price-time order. (`CANCEL_RESTING`, the default, structurally avoids this.) A persistent **different-owner** cross after processing is an INV-7 violation.
- **FR-4.5.8** The engine derives `available*` from `total − escrow` every check; never caches a stale figure.
- **FR-4.5.9 — Window close (one serialized command, idempotent/resumable via `winclose:{windowId}` + `cancel:{windowId}:{orderId}` keys):** stop accepting orders; iterate all `PENDING`/`PARTIALLY_FILLED`; transition each to `CANCELLED`; release all escrow to owners; append one `ORDER_CANCELLED(reason=WINDOW_CLOSED)` per order + one `WINDOW_CLOSED`; broadcast emptied book + balances. **Invariant after close: book empty; `Σ escrow == 0` (gates the next phase — INV-16).**
- **FR-4.5.10** The window timer is authoritative server-side; client countdowns are display-only and reconcile to `windowClosesAtMs`.
- **FR-4.5.11 — Reconnect safety.** A reconnect never mutates state; the client receives a full **consistent-cut** snapshot (FR-4.8.7).
- **FR-4.5.12 — Crash recovery.** On restart, state = snapshot ⊕ replay of the **operational + financial** streams up to the last persisted `seq` (FR-2.6, FR-3.6). Deterministic matching ⇒ identical book/balances/escrow. The unacked tail is at-most-once; `client_op_id` lets clients safely resubmit.

**AC-4.5:** two same-student BIDs each needing 1500¢ of 2000¢ ⇒ exactly one accept + one `INSUFFICIENT_CASH`; 100 students placing in a 10 ms window get distinct increasing `sequenceNumber`s and a consistent book; a student's own bid/ask never trade together (no `TRADE_FILL` with identical buyer/seller); after close, every escrow = 0 and the book is empty; kill/restart mid-window reproduces the exact book/balances.

### 4.6 Escrow / reservation & atomic settlement

- **FR-4.6.1** Escrow is taken at acceptance: BID `escrowCents = remaining × limit`; ASK `escrowUnits = remaining`.
- **FR-4.6.2** Escrow is segregated from spendable but remains part of the owner's **total** (used by round economics — INV-19).
- **FR-4.6.3 — Settlement of one fill** (q units, maker price p), with the **escrow released for the fill being an exact partition (INV-18):**
  ```
  cashMoved = q × p
  buyer.totalCash  −= cashMoved ;  seller.totalCash += cashMoved
  buyer.inventory  += q         ;  seller.inventory −= q
  released = q × B.limitPriceCents              // exactly the escrow held for this q
  B.escrowCents    −= released
  // partition of `released`: (q×p) funds the seller; the rest refunds the buyer
  buyer.totalCash  += released − cashMoved       // = q × (B.limit − p) ≥ 0  (INV-17)
  S.escrowUnits    −= q
  append TRADE_FILL ; update statuses
  ```
  Net buyer cash = `−q×p`; seller receives exactly `q×p`. The refund is part of the same released escrow, never an independent credit.
- **FR-4.6.4 — Escrow conservation:** at every quiescent point, `Σ BID escrow + Σ spendable cash = Σ total cash`; `Σ ASK escrow + Σ spendable inventory = Σ total inventory`.
- **FR-4.6.5 — Price-improvement refund** `q × (bidLimit − p) ≥ 0` (INV-17 guarantees non-negativity for CDA fills). Sellers never over-escrow.
- **FR-4.6.6** On partial fill + rest, escrow is reduced to exactly cover the resting remainder; no double-holding.
- **FR-4.6.7** Cancellation releases full remaining escrow in the same atomic step the status flips; cancelling a terminal order is a no-op (no double release).
- **FR-4.6.8 — Double-release prevention** via the terminal status guard; assert `escrow == 0` on any terminal order (INV-4).
- **FR-4.6.9 — Append-only streams.** Operational events: `ORDER_ACCEPTED`, `ORDER_REJECTED`, `TRADE` (paired with the financial `TRADE_FILL`), `ORDER_CANCELLED`, `ESCROW_RESERVED`, `ESCROW_RELEASED`, `WINDOW_OPENED`, `WINDOW_CLOSED`, plus round events. Current state is a projection. `client_op_id` is persisted on `ORDER_ACCEPTED`.
- **FR-4.6.10 — Persistence before broadcast (MUST).** A fill's `TRADE`/`FILL`/`BOOK_DELTA`/`BALANCE_UPDATE` MUST be durably persisted before any broadcast/ack (aligned with FR-3.6.4). *(Upgraded from SHOULD to resolve the FR-3/FR-4 strength conflict.)*

**AC-4.6:** `BID 1 @ 270` filling against resting `ASK 1 @ 250` reduces buyer total cash by exactly 250, leaves that order's escrow at 0, increases seller cash by 250; escrow-conservation holds at every inter-command checkpoint; cancelling a `PARTIALLY_FILLED` BID returns exactly `remaining × limit`; replaying the streams reproduces identical balances/inventory/escrow/book (golden-master).

### 4.7 Broker mode

- **FR-4.7.1** Broker Mode lets the host input/approve each trade, using the **same** validation/escrow/atomic-settlement path as CDA — only the trigger differs.
- **FR-4.7.2 — Two sub-modes (Appendix C `broker_submode`):**
  - `BROKER_FROM_BOOK`: students place bids/asks (escrowed as in CDA) but **auto-matching is disabled**; the host confirms a match between a specific resting BID and ASK.
  - `BROKER_MANUAL_ENTRY`: students do not place book orders; the host enters `(buyerId, sellerId, quantity, priceCents)`; the engine validates both parties just-in-time, escrows, and settles atomically.
- **FR-4.7.3 — Broker trade validation:** distinct parties (`SELF_TRADE_BLOCKED`); buyer funds; seller inventory; qty integer/positive/≤max; price integer/positive/on-tick/in-band; window open; both authorized. **For `BROKER_FROM_BOOK`, both referenced resting orders MUST still be non-terminal and resting at confirm time (else `BROKER_REF_ORDER_GONE`/`BROKER_REF_ORDER_TERMINAL`); fill qty is recomputed from current remaining at dequeue, never from the host's possibly-stale payload.**
- **FR-4.7.4 — Execution price.** `BROKER_FROM_BOOK`: must satisfy `restingBid.limit ≥ price ≥ restingAsk.limit` (default = resting ask/maker price). `BROKER_MANUAL_ENTRY`: host supplies the price (validated integer/tick/band); **there is no buyer limit in manual entry — the affordability check (`availableCash ≥ qty × price`) is the only bound, and the FR-4.6.5 refund does not apply (no over-escrow).**
- **FR-4.7.5** `BROKER_FROM_BOOK` consumes existing resting escrow; `BROKER_MANUAL_ENTRY` reserves both legs and settles in one atomic step (no exposure window). In pure manual entry, `availableCash == total` (no student escrow exists).
- **FR-4.7.6** Broker fills emit the same `TRADE_FILL` and obey all invariants; the only distinguishing fields are `executionMode = BROKER` (mirrored in the trade row) and `brokerUserId`.
- **FR-4.7.7** `BROKER_MANUAL_ENTRY` synthesizes two ephemeral, immediately-filled orders flagged `synthetic = true`; **these do NOT count toward student rate caps (V-RATE/V-RATE-THROUGHPUT).**
- **FR-4.7.8** Toggling CDA↔BROKER is allowed only between windows; resting orders are cancelled and escrow released at window close before any switch.
- **FR-4.7.9 — INV-7 scoping (INV-23).** In BROKER modes a crossed/locked book is **permitted and expected** (the engine never auto-matches it); INV-7 ("no persistent different-owner cross after a command") applies to **CDA only**.

**AC-4.7:** a manual-entry trade where the buyer lacks cash → `INSUFFICIENT_CASH`, no balance change; `buyerId == sellerId` → `SELF_TRADE_BLOCKED`; a `BROKER_FROM_BOOK` confirm outside `[ask.limit, bid.limit]` is rejected; at the ask price it settles identically to CDA; a confirm referencing a now-cancelled resting order → `BROKER_REF_ORDER_GONE`; broker `TRADE_FILL`s are indistinguishable from CDA except `executionMode`.

### 4.8 Real-time distribution (WebSocket)

- **FR-4.8.1–4.8.2** Every accepted order/cancel/fill produces outbound messages carrying a monotonically increasing per-session `seq` (aligned with `sequenceNumber`). Clients apply in `seq` order and detect gaps.
- **FR-4.8.3 — Channels:** public market feed (anonymized depth, last-trade ticks, best bid/ask, volume); private participant feed (own acks/rejects/fills/escrow/balances); professor feed (full book, all trades, analytics counters).
- **FR-4.8.4 — Message types (minimum):** `ORDER_ACK`, `ORDER_REJECT`, `BOOK_DELTA`, `TRADE_TICK` (no identities), `FILL` (to both counterparties), `DEPTH_SNAPSHOT`, `BALANCE_UPDATE` (includes `version`), `WINDOW_STATE` (`phase`, `windowId`, `windowClosesAtMs`), `BOOK_CLEARED`.
- **FR-4.8.5 — Anonymity:** public feed never reveals owner identities; owner detail is private/professor-only.
- **FR-4.8.6** `TRADE_TICK` drives the live ticker and the avg-price-vs-FV chart; the client computes per-round VWAP locally for display; the Python worker recomputes authoritatively later.
- **FR-4.8.7 — Snapshot & resync (atomic cut).** On connect/reconnect/`seq`-gap, the client requests a snapshot that MUST be a **consistent cut at a single `seq` taken inside the serialized context** (depth both sides, own orders + escrow + balances, last-trade, `seq` cursor). Deltas with `seq ≤ cursor` are ignored — no torn snapshot / double-apply.
- **FR-4.8.8** Broadcasts are at-least-once; correctness never depends on client receipt (server authoritative). Duplicate deltas are idempotent by `seq`.
- **FR-4.8.9** Fill messages share the engine `sequenceNumber` and are emitted only after durable commit (FR-4.6.10).

**AC-4.8:** a single order producing 3 fills emits 3 public `TRADE_TICK`s and `FILL`s to the involved parties with strictly increasing `seq`; public payloads contain no identity fields; a client with a `seq` gap can snapshot and converge; on close, all clients get `BOOK_CLEARED` + `BALANCE_UPDATE` reflecting released escrow.

### 4.9 Invariants the engine MUST NEVER violate

| ID | Invariant |
|---|---|
| INV-1 | No negative balances: `totalCash ≥ 0`, `inventory ≥ 0` always. |
| INV-2 | No double-spend of cash: `Σ BID escrow ≤ totalCash`; `spendableCash ≥ 0`. |
| INV-3 | No double-sell: `Σ ASK escrow ≤ heldUnits`; `spendableInventory ≥ 0`. |
| INV-4 | Escrow zero on terminal orders. |
| INV-5 | Cash conserved during a window (trades zero-sum; only dividend/liquidation in non-trading phases change totals). |
| INV-6 | Assets conserved during a window (trades move units; only survival/liquidation change supply). |
| INV-7 | **(CDA only — INV-23)** No persistent different-owner cross after any command. |
| INV-8 | Fill atomicity: never one leg without the other. |
| INV-9 | No self-trade: no `TRADE_FILL` with `buyerId == sellerId`. |
| INV-10 | Price-time priority respected. |
| INV-11 | Whole units & integer cents; no floats persisted. |
| INV-12 | Window scoping: no order rests/matches outside an OPEN window / live `windowId`. |
| INV-13 | Monotonic, gap-free `seq` per session **across the combined stream (see INV-21)**. |
| INV-14 | Idempotent terminal transitions. |
| INV-15 | Deterministic replay (logically identical, canonical serialization). |
| INV-16 | Phase/escrow gate: entering DIVIDEND/SURVIVAL/LIQUIDATION requires `Σ escrowCents == 0 AND Σ escrowUnits == 0` globally. |
| INV-17 | Refund non-negativity / execution-price bound: for every CDA fill, `sellerAsk.limit ≤ p ≤ buyerBid.limit` ⇒ refund ≥ 0. |
| INV-18 | Escrow is an exact partition over an order's life: `Σ(released to counterparty) + Σ(refunded to owner) + (released on cancel/close) == original reserved`; never release more than reserved. |
| INV-19 | Round economics (dividend/survival/liquidation) operate on **total folded-ledger balances**, never on spendable/available. |
| INV-20 | Window-id monotonicity: each window-open mints a fresh `windowId`; never reused; no two open windows per session simultaneously. |
| INV-21 | Single per-session gap-free `seq` across the **combined** operational+financial stream; the financial subset may be sparse but preserves its own order. |
| INV-22 | Config immutability within an open window (mechanism, tick, price band, max qty, self-match policy, current window duration). |
| INV-23 | INV-7 is CDA-scoped; BROKER permits a crossed/locked book (never auto-matched). |
| INV-24 | Escrow-product range safety: `qty × limit` and running escrow sums stay int64-safe; over-range rejected at validation. |
| INV-25 | Skipped self-orders never strand a different-owner cross. |
| INV-26 | Idempotent order acceptance across crash/replay/reconnect via the persisted `order:{...}` key. |
| INV-27 | Per-student command throughput per window is bounded (not just open-order count). |

### 4.10 Order & cancel command reference

- **FR-4.10.1 `PLACE_ORDER`** `{sessionId, ownerId, side, quantityOrdered, limitPriceCents, client_op_id?}` ⇒ `ORDER_ACK` or `ORDER_REJECT`.
- **FR-4.10.2 `CANCEL_ORDER`** `{sessionId, ownerId, orderId}`: owner must match (host MAY cancel any; else `NOT_AUTHORIZED`); non-terminal ⇒ `CANCELLED` + escrow release + broadcasts; terminal ⇒ no-op returning status (INV-14); unknown ⇒ `ORDER_NOT_FOUND`.
- **FR-4.10.3 `CANCEL_ALL`** (convenience) cancels all of a student's open orders in one serialized command. (Within serialization, cancellation cannot interleave a sweep.)
- **FR-4.10.4** No order modify; cancel-and-replace (new `sequenceNumber`, loses time priority).

### 4.11 Optional future: batch / call-market (NOT MVP, NOT selectable)

- **FR-4.11.1–4.11.3 (informative).** A future call market would collect orders in a window (escrowed identically) and clear at a single volume-maximizing price `p*` at close, reusing the entire escrow/validation/settlement machinery; only the matching trigger and price rule differ. INV-7 would be evaluated only after the batch clear. It is explicitly out of MVP scope (OOS-7) and the engine/DB MUST reject selecting `CALL_MARKET`.

---

## FR-5 — Dice Roll / Risk Generator

### 5.1 Authority

The survival check is the sole source of asset destruction, executed by the authoritative Node engine during `SurvivalCheck(n)` (FR-2 T4). Each asset in play is independently tested with a fair 1d6; **1 destroys, 2–6 survive**. Every roll is persisted (asset, owner, round, outcome, seed) for audit, reproducibility, and recovery without re-rolling. A manual override lets the host substitute physical-dice results.

### 5.2 Exact probabilities

- `P(destroyed) = 1/6 ≈ 16.6667%`; `P(survives) = 5/6 ≈ 83.3333%`.
- Rolls are i.i.d. Bernoulli(5/6) across assets and rounds. Expected survivors of `M` assets = `M × 5/6` (an expectation, not a guarantee).

### 5.3 Functional sub-requirements

**RNG & determinism**
- **FR-5.1** Use a CSPRNG (`crypto.randomInt(1,7)` or `crypto.randomBytes` with rejection sampling) — never `Math.random()`.
- **FR-5.2** Uniform over `{1..6}` with no modulo bias; `destroyed = (roll === 1)`.
- **FR-5.3** Each round's survival check uses a **persisted per-round 256-bit seed**; rolls are derived deterministically (e.g., `roll_i = 1 + (HMAC(round_seed, asset_id) mod 6)` via rejection sampling) so the full set is regenerable from `(round_seed, asset_ids)`.
- **FR-5.3a (deterministic ordering — closes the replay gap).** The seed is recorded in the ledger **before** any roll, and rolls are assigned in a **deterministic, specified order**: ascending `participant_id`, then ascending per-asset index. **Additionally, each per-asset outcome is itself recorded** so replay reproduces outcomes without even re-running the PRNG (supports INV-15).

**Bulk auto-roll**
- **FR-5.4** On entering `SurvivalCheck(n)`, enumerate ALL assets in play (across non-kicked participants) and roll each exactly once in one bulk operation.
- **FR-5.5** The bulk roll is a single atomic operation (compute all outcomes, then apply destruction in one transaction; the book is closed in this phase).
- **FR-5.6** Assets are addressable by stable `asset_id`; destruction targets specific ids.

**Auditability & recovery**
- **FR-5.7** Persist per roll `{roll_id, session_id, round, asset_id, owner_participant_id, roll_value (1–6 or null for manual-aggregate), destroyed, method ("auto"|"manual"), round_seed, rolled_at}` plus a `SURVIVAL_ROLLED(n, round_seed, counts)` summary.
- **FR-5.8** Re-deriving from `(round_seed, asset_ids)` reproduces identical outcomes (verifiable by the Python worker).
- **FR-5.9** On restart after `SURVIVAL_ROLLED(n)`, do NOT re-roll; reuse persisted outcomes (idempotent on `asset_id`).

**Manual override (physical dice)**
- **FR-5.10** The host MAY switch round n to **manual mode** before running it: (a) per-asset entry (mark destroyed assets), or (b) aggregate "k destroyed" — the engine selects exactly `k` assets via CSPRNG (optionally evenly across owners with "fair spread"), persisting the chosen `asset_id`s, `method:"manual"`, the entered `k`, **and the seed/selection so it is reproducible**.
- **FR-5.11** Manual override persists full per-asset records (auditability/recovery identical to auto); `roll_value` MAY be null for aggregate mode.
- **FR-5.12** Validate manual input: `0 ≤ k ≤ M`; per-asset entries reference valid in-play `asset_id`s; invalid ⇒ `INVALID_OVERRIDE`, no destruction.
- **FR-5.13** Mode is chosen before T4 executes; once `SURVIVAL_ROLLED(n)` is emitted, mode and outcomes are locked.

**Atomic inventory removal**
- **FR-5.14** Destroyed assets are removed atomically with persistence: one transaction writes the roll records, `ASSET_DESTROYED` events, decrements each owner's count, and marks `survival_done[n]=true`.
- **FR-5.15** Destruction never drives inventory below zero and only targets assets in play at roll time (idempotent on `asset_id`). A traded asset is rolled under its current holder.
- **FR-5.16** Dividends precede survival (INV-19): an asset destroyed in round n still earned round n's dividend; liquidation pays only on assets surviving round N.

### 5.4 Worked probability example

For 4 assets entering survival: expected survivors `4 × 5/6 ≈ 3.33`; `P(all 4 survive) = (5/6)^4 ≈ 0.4823`; `P(≥1 destroyed) ≈ 0.5177`. An asset held unsold from round 1 survives to liquidation with probability `(5/6)^10 ≈ 0.1615`.

### 5.5 Acceptance criteria

- **AC-5.1** Over ~1,000,000 auto rolls, the destroyed fraction converges to 1/6 within ±0.5%.
- **AC-5.2** Code/audit confirms no `Math.random()` on the survival path.
- **AC-5.3** Every in-play asset produces exactly one `ASSET_ROLL`; auto-mode `ASSET_DESTROYED` count equals the number of rolls = 1.
- **AC-5.4** Re-deriving from `round_seed` + `asset_id`s reproduces identical outcomes; iteration order is deterministic and reproduces the same per-asset assignment.
- **AC-5.5** Restart after `SURVIVAL_ROLLED(n)` does not re-roll or re-destroy; inventory unchanged.
- **AC-5.6** Aggregate manual override removes exactly `k`, CSPRNG-chosen, persisted per-asset; `k > M`/`k < 0` ⇒ `INVALID_OVERRIDE`.
- **AC-5.7** Per-asset manual override destroys exactly the marked assets; persistence identical to auto.
- **AC-5.8** Destruction is atomic (crash mid-destruction ⇒ all-or-nothing; no negative counts).
- **AC-5.9** An asset destroyed in round n still received round n's dividend; liquidation pays only on round-N survivors.

---

## FR-6 — Host Control Panel & Broker Dashboard

### 6.1 Overview

The Host Control Panel is the professor-facing surface to configure, launch, drive, and monitor a session. It is the only client permitted to mutate the FR-2 FSM and to toggle mechanism, dice mode, and broker mode. All control actions go over the authenticated host channel to the authoritative Node service; the panel renders optimistic UI only for non-destructive display and reconciles to server-broadcast state. All money is integer cents. (Canonical phase/event names: Appendix B.)

### 6.2 Game setup & configuration

| ID | Requirement | Default (Appendix C) |
|----|-------------|----------------------|
| FR-6.2.1 | Setup screen to create a session before any student joins. | — |
| FR-6.2.2 | Configure `totalRounds`. | 10 (1–50) |
| FR-6.2.3 | Configure `initialCashCents`. | 2000 |
| FR-6.2.4 | Configure `initialAssets`. | 4 |
| FR-6.2.5 | Configure `dividendCents`. | 100 |
| FR-6.2.6 | Configure `liquidationValueCents`. | 600 |
| FR-6.2.7 | Configure survival (`survivalDieSides`, `destroyFaces`); survival prob displayed read-only. | 1d6, destroy 1 face → 5/6 |
| FR-6.2.8 | Configure `tradingWindowSeconds`. | 120 (10–900) |
| FR-6.2.9 | Select `matchingMode` (CDA default / BROKER). `CALL_MARKET` shown disabled with a "future" badge; not selectable. | CDA |
| FR-6.2.10 | Select `diceMode` (AUTO / MANUAL). | AUTO |
| FR-6.2.11 | Select `brokerSubmode` when BROKER (`BROKER_FROM_BOOK` / `BROKER_MANUAL_ENTRY`). | FROM_BOOK |
| FR-6.2.12 | Configure trading guards: `minPriceCents`, `maxPriceCents`, `maxOrderQty`, open-order cap, throughput cap, disconnect policy + grace, self-match policy, carry-over policy. | Appendix C |
| FR-6.2.13 | Display the **computed per-round FV schedule** for the configured params (flat $6.00 under defaults) and label it the chart benchmark. | — |
| FR-6.2.14 | Generate a unique session code and persist the full config as the `SESSION_CREATED` event before joinable. | — |
| FR-6.2.15 | Edit any parameter **only in `Lobby`** (before round 1). After start, config is frozen (read-only); mutation rejected `CONFIG_FROZEN`. | — |
| FR-6.2.16 | Validate all params server-side; reject out-of-range/non-integer money with field-level errors. | — |
| FR-6.2.17 | Named config presets (post-MVP). | — |

**Validation:** all `*Cents` integer ≥ 0 ≤ 10,000,000; `totalRounds` 1–50; `tradingWindowSeconds` 10–900; `survivalDieSides` 2–100, `destroyFaces` 0–`survivalDieSides`; `initialAssets` 0–1000. Reject ⇒ `{field, code, message}[]`.

**Session code:** 6 chars from the Appendix C alphabet; unique among active sessions (collision ⇒ regenerate ≤5 retries); displayed large/copyable + QR (`/join?code=XXXXXX`); non-joinable on end/TTL.

**AC-6.2:** valid defaults create a session, return a unique code matching the Appendix C regex, write one `SESSION_CREATED` with the frozen-on-start config; non-integer money rejected (no session); after start, config is read-only (`CONFIG_FROZEN`); setup shows the derived FV ($6.00 default) labeled as benchmark; two concurrent sessions never share a code.

### 6.3 Flow control (FSM wiring)

Control buttons are thin clients over the FR-2 FSM. Each emits a host command; the server validates legality for the current phase, applies atomically, appends the event, and broadcasts. Illegal transitions ⇒ `ILLEGAL_TRANSITION` (no-op + toast).

| Button | Command | Legal From → To | Confirm |
|--------|---------|------------------|---------|
| Start Round | `START_ROUND` | `Lobby`/`TradingClosed` → `RoundStart` | advisory if 0 students |
| Trigger Dividend | `TRIGGER_DIVIDEND` | `RoundStart` → `DividendPayout` | no |
| Trigger Survival | `TRIGGER_SURVIVAL` | `DividendPayout` → `SurvivalCheck` | yes (destructive) |
| Open Trading | `OPEN_TRADING` | `SurvivalCheck` → `TradingOpen` | no |
| Close Trading | `CLOSE_TRADING` | `TradingOpen` → `TradingClosed` | yes (cancels resting) |
| Pause / Resume | `PAUSE`/`RESUME` | any active ↔ `Paused` | no |
| Trigger Liquidation | `TRIGGER_LIQUIDATION` | round-N `TradingClosed` → `Liquidation` | yes (destructive) |
| End Game | `END_GAME` | any → `GameOver` | yes (type-to-confirm) |

- **FR-6.3.1** Each control is enabled only when its source phase is current; others disabled with a tooltip.
- **FR-6.3.2** Every command is **idempotent by `command_id` (UUID)** — double-click/retry cannot double-apply.
- **FR-6.3.3** The server rejects illegal transitions (`ILLEGAL_TRANSITION`); no state change.
- **FR-6.3.4** Open Trading starts the server-authoritative countdown; on expiry the server auto-issues `CLOSE_TRADING`; the host may stop early. Auto-close writes the same `WINDOW_CLOSED` event as a manual stop.
- **FR-6.3.5** The countdown is broadcast (server clock authoritative; client interpolates via FR-2.10).
- **FR-6.3.6** Pause freezes the countdown and rejects order placement/cancel until Resume; resting orders persist.
- **FR-6.3.7** A persistent "current phase / round X of N" banner reflects server-broadcast state.
- **FR-6.3.8** On host reconnect, the panel rehydrates full state from the server snapshot.

**Mis-click safeguards:** destructive actions require a confirmation modal naming the consequence and round (e.g., "Runs survival roll on 312 assets in round 4; **expected** ~52 destroyed (= assets × destroy-prob; an estimate, not a guarantee)"); **End Game** requires type-to-confirm (the session code); destructive buttons debounce/disable until ack; the panel warns when advancing past an open window with resting orders (live count of bids/asks to be cancelled); Start Round with 0 students shows a dismissible advisory.

**AC-6.3:** Trigger Dividend during `TradingOpen` → `ILLEGAL_TRANSITION` (no payout/event); double-click → exactly one `DIVIDEND_CREDIT`; a 120 s window auto-closes at T-0 (writes `WINDOW_CLOSED`); End Game requires the typed code, then clears the book, cancels-and-logs resting orders, enqueues analytics (FR-7); Pause during `TradingOpen` freezes the countdown and rejects placements; Resume restores exact remaining seconds.

### 6.4 Live monitoring

- **FR-6.4.1–6.4.10** Live order book (aggregated bids/asks, best bid/ask/spread), real-time from the WS stream; connected-students roster (name/ID, status online/disconnected/reconnecting, last-seen, per-student cash + asset count) with aggregate stats (count, total cash, total assets, surviving assets); live trade tape (time, qty, price, anonymized handles); conservation-invariant surface with a visible warning on break; drill-into-student history; all values server-authoritative (panel only formats); prominent server-side countdown during `TradingOpen`; kick/re-seat (logged as an admin event with `actor_user_id`).

**AC-6.4:** a placed bid appears in the host book at the correct level within 250 ms; a partial fill shows in the tape and decrements depth; disconnecting a student flips roster status + last-seen (resting orders per policy); "total assets outstanding" equals the sum of per-student counts, and a deliberate mismatch raises the invariant warning.

### 6.5 Broker mode controls

When `matchingMode = BROKER`, auto-matching is disabled per FR-4.7.

- **FR-6.5.1** In `BROKER_FROM_BOOK`, submitted orders rest pending host action; in `BROKER_MANUAL_ENTRY`, students do not place book orders (FR-4.7.2). **FR-6 supports BOTH sub-modes (resolves the prior FR-4/FR-6 broker mismatch).**
- **FR-6.5.2** Match composer: select Buyer, Seller, Quantity, Price (cents) with live validation against both parties' balances/holdings.
- **FR-6.5.3** Suggest crossable pairs (bid ≥ ask) sorted by price-time priority (FROM_BOOK).
- **FR-6.5.4** On Approve, the server executes atomically, appends `TRADE_FILL` (broker-sourced, `executionMode=BROKER`, `brokerUserId`), and broadcasts.
- **FR-6.5.5** Reject any trade overdrawing cash/overselling assets, with a clear reason; reject stale references (`BROKER_REF_ORDER_GONE/TERMINAL`, FR-4.7.3).
- **FR-6.5.6** Reject/cancel specific resting orders (logged `ORDER_CANCELLED`).
- **FR-6.5.7** Broker trades idempotent by `command_id`, validated server-side identically to CDA.
- **FR-6.5.8** Partial-fill composition (qty < either side); residual rests.
- **FR-6.5.9** CDA↔BROKER switch only in `Lobby` (frozen on start).
- **FR-6.5.10** Broker trades feed the same live analytics stream as CDA.

**AC-6.5:** crossing orders do not auto-execute in BROKER (appear in suggested pairs); a composed Buyer=S1/Seller=S2/Qty=2/Price=650 with S1 cash ≥ 1300 settles atomically (S1 −1300/+2, S2 +1300/−2, one `TRADE_FILL`); an overdraw is rejected pre-execution (no event); a partial fill leaves a visible residual.

### 6.6 Dice / survival controls

- **FR-6.6.1** AUTO: server rolls per surviving asset with a seeded CSPRNG, records each outcome **and the seed** in the ledger, appends `SURVIVAL_ROLLED` with per-asset results + count destroyed. Re-running from the ledger reproduces identical survivors.
- **FR-6.6.2** MANUAL: host enters per-asset rolls or an aggregate destroyed count; server validates (`k > M` rejected) and applies.
- **FR-6.6.3** Dice mode and (AUTO) the seed are recorded for audit/reproducibility.
- **FR-6.6.4** Display a summary (round, assets before, destroyed, survivors) before advancing; matches ledger counts.
- **FR-6.6.5** Manual entry is gated behind the destructive-action confirmation.

### 6.7 Authorization & reliability

- **FR-6.7.1** Only the authenticated host of a session may issue FR-6 commands; the server authorizes every command against session ownership.
- **FR-6.7.2** Exactly one active host socket; a second host login takes over (with confirmation) or is read-only — never concurrent dual-write.
- **FR-6.7.3** All FR-6 commands are append-only operational events (event-sourced; reconstructable by replay).
- **FR-6.7.4** On server restart mid-session, the panel resumes from snapshot + ledger with no manual re-entry.
- **FR-6.7.5** Control actions are logged with `actor_user_id`, timestamp, `command_id`, and resulting phase.

### 6.8 Corrections workflow (REVERSAL / ADJUSTMENT) **— functional owner with FR-3.3.6**

- **FR-6.8.1** The host SHALL have a **Corrections** surface to issue a `REVERSAL` (negate a specified prior financial event by `event_id`) or an `ADJUSTMENT` (host-specified balanced cash/cup change against `SYS:ADJUST`).
- **FR-6.8.2** Both require a typed `reason`, a confirmation modal, and are authorized against host ownership; both record `actor_user_id` + `command_id` and are emitted as immutable financial events (FR-3.3).
- **FR-6.8.3** A correction issued while the session is PAUSED-on-invariant (FR-3.7.6) may be the prerequisite to resume; the engine re-runs the conservation check (now inclusive of ADJUSTMENT/REVERSAL, FR-3.7.5) before allowing resume.

### 6.9 PII deletion **(resolves the immutability-vs-deletion contradiction)**

- **FR-6.9.1** The host SHALL be able to **export** and **delete** student PII (display name / roster id) for a session, post-course, consistent with the append-only immutable ledger.
- **FR-6.9.2** Deletion removes/rotates only the **name-bearing fields** on `session_participant`/`app_user` (e.g., set `display_name` to a tombstone, clear `roster_id`); the pseudonymous `participant_id` and all ledger rows remain intact and immutable. The ledger never stores plaintext names in financial rows (only `participant_id`), so deletion does not require mutating ledger rows and does not break NFR-SEC-10 / FR-3 P3.

---

## FR-7 — Analytics & Data Visualization

### 7.1 Overview & tiering

Analytics is split per the locked architecture:
- **(a) Real-time analytics** — rendered **client-side in React** from the authoritative WebSocket stream during play. No Python on the live path. For class projection.
- **(b) Post-game analytics** — produced by the **on-demand Python worker** (Render job), triggered by **End Game** or **Generate Report**, reading Postgres read-only, computing rigorous statistics and rendering publication-grade charts, then exiting.

The centerpiece in both tiers is **average transaction price per round vs the computed per-round FV** (constant $6.00 under defaults; a schedule otherwise — never hard-coded 600).

| Chart / Metric | Tier | Renderer | Source |
|----------------|------|----------|--------|
| Avg price/round vs FV | Live AND Post | React / Python | Live WS fills; Post ledger |
| Price ticker (last trade) | Live | React | WS fills |
| Volume per round | Live AND Post | React / Python | fills by round |
| Order-book depth | Live | React | WS order events |
| Live wealth ranking (display) | Live | React | WS balance updates (MtM mark) |
| Gini + wealth distribution | Post | Python | ledger end-state |
| Bubble metrics (amplitude, duration, turnover, RAD, RD) | Post | Python | ledger fills + FV series |
| Price path vs FV (full) | Post | Python | ledger fills |
| Regressions | Post | Python | ledger fills |
| Full ledger CSV / XLSX / JSON | Post | Python | ledger |

### 7.2 (a) Real-time analytics

- **FR-7.2.1** All live charts render client-side from the WS stream; no Python call during play.
- **FR-7.2.2** **Avg price vs FV (live):** per round, the volume-weighted average trade price plotted against the **server-reported per-round FV reference** (a horizontal line at $6.00 under defaults; the correct per-round value otherwise).
- **FR-7.2.3** The FV reference value SHALL come from the server-reported `FV(round)` (not hard-coded).
- **FR-7.2.4** Price ticker: last trade + rolling recent fills.
- **FR-7.2.5** Volume per round: bar series of summed fill quantities.
- **FR-7.2.6** Depth chart: cumulative bid/ask depth for the current open window.
- **FR-7.2.7** Live wealth ranking (display): leaderboard by total portfolio value = cash + assets × mark.
- **FR-7.2.8** The live "mark" SHALL be explicit and labeled — default **last trade price**, fallback FV when no trades. *(This live ranking is display-only; the authoritative final ranking uses realized cash, FR-2.9.)*
- **FR-7.2.9** Live charts update within ≤ 500 ms of the originating WS event at 100 students.
- **FR-7.2.10** Live charts rehydrate on reconnect from a server snapshot and resume streaming.
- **FR-7.2.11** Presentation-grade for projection (large fonts, high contrast, FV line labeled). A **text/table alternative** of the avg-price-vs-FV per-round data SHALL be available (satisfies NFR-USE-7).
- **FR-7.2.12** Live analytics never write to the DB.
- **FR-7.2.13** A professor "projection mode" shows the avg-price-vs-FV chart full-screen.

**AC-7.2:** after 3 fills in round 2 at 620/640/660 (qty 1 each), the live round-2 avg = 640¢ and sits above the FV line; the FV line renders at the server-reported value (600 default) and changes with config; a new fill updates ticker + volume bar within ≤ 500 ms; depth matches the host book; charts rehydrate on reconnect without full reload; zero DB writes from the SPA.

### 7.3 (b) Post-game analytics (Python worker)

**Trigger & execution**
- **FR-7.3.1** On-demand only (End Game auto, or Generate Report); never during live play.
- **FR-7.3.2** Reads Postgres read-only; writes only to a `report` table + object storage.
- **FR-7.3.3** Idempotent per `(sessionId, reportVersion)`; re-running regenerates a fresh bundle.
- **FR-7.3.4** Runs then exits (Render job).
- **FR-7.3.5** Computes from the append-only ledger, not live memory.
- **FR-7.3.6** Tracks status `PENDING → RUNNING → COMPLETE/FAILED` for host polling/download.
- **FR-7.3.7** Handles partial/aborted sessions (metrics over completed rounds only).

**Computed metrics — all relative to the computed per-round `FV(round)` series (constant under defaults):**
- **FR-7.3.8 Gini** over end-of-game total wealth per student (final realized cash; inventory 0 post-liquidation). 0–1.
- **FR-7.3.9 Wealth distribution:** histogram + Lorenz curve + per-student table.
- **FR-7.3.10 Bubble amplitude:** `max_round (avgPrice − FV(round))`, in cents and as % of `FV(round)`.
- **FR-7.3.11 Bubble duration:** consecutive rounds avgPrice stayed above `FV(round)`.
- **FR-7.3.12 Turnover:** volume ÷ assets outstanding (per round and whole-game).
- **FR-7.3.13 RAD** = mean over rounds of `|avgPrice − FV(round)| / FV(round)` (Stöckl-Huber-Kirchler). *(Under default params `FV(round)=600` for all rounds, simplifying to deviations from a flat fundamental; the implementation uses the per-round series so non-default configs are correct.)*
- **FR-7.3.14 RD** = mean over rounds of `(avgPrice − FV(round)) / FV(round)` (signed).
- **FR-7.3.15 Price-deviation regression:** OLS of `(avgPrice − FV(round))` on round index (+ optional volume); slope, R², p-value.
- **FR-7.3.16 Volume per round** (authoritative recompute).
- **FR-7.3.17 Per-round summary:** round, avg price, volume, high/low/last, deviation from `FV(round)`, surviving assets, **`FV(round)` value**.

**Charts (PNG + SVG, projection/print resolution):** price path vs FV (the FV series, flat under defaults); avg price/round vs FV; volume/round; Lorenz + Gini; wealth histogram; deviation-regression scatter + fitted line.

**Exports & bundle**
- **FR-7.3.25** Transaction CSV: one row per fill with columns **Timestamp, Round, Buyer, Seller, Qty, Price** (cents; optional `PriceDollars` derived).
- **FR-7.3.26** CSV deterministic, ordered by `(Round, Timestamp, tradeId)`; partial fills are distinct rows.
- **FR-7.3.27** Buyer/Seller as stable `participant_id`s (human names only if the host opts in).
- **FR-7.3.28** XLSX with sheets `Trades`, `PerRoundSummary`, `WealthFinal`, `Metrics`, `Config`.
- **FR-7.3.29** Summary JSON of all scalar metrics + the per-round FV series.
- **FR-7.3.30** All artifacts packaged as one downloadable zip linked from the host panel.
- **FR-7.3.31** Monetary values are integer cents in canonical columns; dollar columns are clearly suffixed/derived.
- **FR-7.3.32** A provenance header (sessionId, code, config snapshot, generatedAt, `seq` watermark, ledger event count, reportVersion). *(Because the header embeds `generatedAt`, the **bundle file** is not byte-stable; the **scalar metric values** are byte-stable across re-runs — AC-7.3.g is scoped to metrics, not the file.)*

**Reliability:** complete a 100-student × 10-round report within a target wall-clock (≤ 60 s) on the representative tier; failure sets `FAILED` with a reason and advertises no partial bundle; retry-safe (idempotent); artifacts stored durably, access limited to the owning host.

**AC-7.3:** End Game enqueues exactly one job; status `PENDING→RUNNING→COMPLETE` with a download link; CSV has one row per fill ordered `(Round, Timestamp, tradeId)` and per-round Qty sums equal the volume metric; Gini matches an independent reference to 1e-6; RAD/RD/amplitude match reference computed against the per-round FV series; the price-path chart renders PNG + SVG with the FV line present and labeled; re-running yields **byte-stable metric values** and a new bundle without altering game-state tables; a session aborted at round 4 computes over rounds 1–4 and notes early termination in provenance; the post-game avg-price-vs-FV recompute matches the live chart's final per-round values.

---

# Section 4 — Non-Functional Requirements (NFRs)

Each NFR has an ID, target, verification, and breach severity. Targets are scoped to **one session of up to 100 students + 1 host**, with the trading window as the peak-load period. Money is integer cents. **All numeric caps/defaults referenced here are defined once in Appendix C; where any historical draft gave a different number, Appendix C wins.**

**Severity:** **P0** = session-blocking/state-corrupting; **P1** = degrades fairness/experience; **P2** = cosmetic/observability.

**Baseline assumption (resolves the cost/perf tension).** Latency/availability P0/P1 targets are specified against a **paid always-on Render instance class (Render Standard or higher; the "live-session tier")**, NOT a free/idling tier. The free-tier cost figure in NFR-COST-1 applies to **rehearsal/low-stakes** use; graded class sessions MUST run on the live-session tier, which is where the latency, uptime, and MTTR targets below are verifiable.

## 4.1 Concurrency & Scalability

| ID | Requirement | Target | Breach |
|----|-------------|--------|--------|
| NFR-CON-1 | Sustained WS connections/session | ≥100 student sockets + 1 host for a full session (~30–45 min), 0 server-initiated drops | P0 |
| NFR-CON-2 | Mass-join burst | 100 students in 60 s; p95 handshake→ready ≤ 1.5 s | P1 |
| NFR-CON-3 | Reconnect burst | 50 simultaneous reconnects in 5 s, no order loss, p95 resume ≤ 2 s (snapshot payload sized within NFR-PERF-9 via depth-diff + per-participant slices) | P1 |
| NFR-CON-4 | Order-submission burst | ≥50 orders/s sustained per window; bursts ≥100 orders/s for 5 s without >2× latency regression | P1 |
| NFR-CON-5 | Session isolation | ≥5 concurrent sessions on one instance, no cross-session leakage, per-session targets met | P1 |
| NFR-CON-6 | Vertical headroom | ≤70% CPU & ≤70% RAM of the live-session tier at peak | P2 |
| NFR-CON-7 | Matching scaling | O(log n) book ops; within latency targets at ≥1,000 resting orders | P2 |

## 4.2 Performance & Latency (live-session tier)

| ID | Requirement | Target | Breach |
|----|-------------|--------|--------|
| NFR-PERF-1 | Order-ack latency (server-side) | p50 ≤ 60 ms, p95 ≤ 150 ms, p99 ≤ 250 ms at peak | P1 |
| NFR-PERF-2 | Fill broadcast latency | p95 ≤ 200 ms, p99 ≤ 300 ms | P1 |
| NFR-PERF-3 | e2e perceived order→fill (campus wifi, ~80 ms RTT) | p95 ≤ 400 ms | P2 |
| NFR-PERF-4 | Depth (L2) update cadence | ≥4 Hz (≤250 ms), coalesced | P2 |
| NFR-PERF-5 | Ticker/chart cadence | ≥2 Hz (≤500 ms); no client stall >16 ms on a mid-range mobile | P2 |
| NFR-PERF-6 | Match throughput | ≥200 matchable events/s/book, bounded queue | P1 |
| NFR-PERF-7 | Cancel latency | p95 ≤ 150 ms; cancel never races a fill (deterministic "already filled") | P1 |
| NFR-PERF-8 | Phase fan-out | p95 ≤ 500 ms, p99 ≤ 1,000 ms to all 100 clients | P1 |
| NFR-PERF-9 | Bandwidth/client | ≤30 KB/s sustained at peak (coalesced) | P2 |
| NFR-PERF-10 | Window timer fairness | no order after `window_close_ts`; client countdown drift ≤250 ms via the FR-2.10 time-sync | P0 |

## 4.3 Reliability & State Recovery

| ID | Requirement | Target | Breach |
|----|-------------|--------|--------|
| NFR-REL-1 | Student refresh resume | exact authoritative state restored, p95 ≤ 2 s, zero discrepancy | P0 |
| NFR-REL-2 | Server restart recovery | full state rebuilt via **latest snapshot + ledger replay** (FR-2.6), zero divergence, p95 ≤ 10 s | P0 |
| NFR-REL-3 | Durability of acked actions | acked ⇒ durably persisted before/atomic-with ack; zero acked-but-lost | P0 |
| NFR-REL-4 | Idempotency | every order/cancel carries a client idempotency key (`client_op_id`); duplicates applied at most once | P0 |
| NFR-REL-5 | Snapshot cadence | at every phase transition + every 30 s during trading (FR-2.7); each restorable + conservation-clean | P1 |
| NFR-REL-6 | Conservation invariant | cash/asset conservation enforced; violating ops rejected | P0 |
| NFR-REL-7 | Exactly-once economics | each dividend/survival/liquidation applied exactly once per asset per round, even across crash | P0 |
| NFR-REL-8 | Graceful degradation | on transient DB loss, play continues from in-memory authoritative state, ledger writes buffered in an ordered durable queue, flushed on reconnect; host alerted near limit | P1 |
| NFR-REL-9 | Reconnect grace & order retention | disconnected student's open orders remain during the grace window (Appendix C); after grace, host policy | P1 |
| NFR-REL-10 | No double-spend/oversell | reject over-cash bids/over-inventory asks; reservations prevent oversubscribe | P0 |
| NFR-REL-11 | Ordering | per-client order preserved; ledger `seq` strictly monotonic, single writer | P0 |

## 4.4 Availability

| ID | Requirement | Target | Breach |
|----|-------------|--------|--------|
| NFR-AV-1 | In-session availability | ≥99.5% of the authoritative service during a scheduled session (live-session tier; deploy-locked during session) | P0 |
| NFR-AV-2 | Warm-up | host "Warm up / Start session" confirms health 200 before the code is distributed (mitigates any cold-start on lower tiers used for rehearsal) | P1 |
| NFR-AV-3 | MTTR | auto-restart + snapshot/replay restores a playable session ≤ 60 s (live-session tier; no cold-start) | P0 |
| NFR-AV-4 | Planned maintenance | no deploys/restarts during an active session; "deploy locked" indicator | P1 |
| NFR-AV-5 | SPA availability | ≥99.9% (Netlify CDN); loads to "awaiting connection" even if backend briefly down | P1 |
| NFR-AV-6 | Degraded-mode play | client falls back to lower-cadence poll/resync if push degrades | P2 |

## 4.5 Security & Integrity

| ID | Requirement | Breach |
|----|-------------|--------|
| NFR-SEC-1 | Server is sole authority for balances/inventory/fills/phase; client state never trusted; forged-state messages rejected + logged | P0 |
| NFR-SEC-2 | Session-scoped auth: join via code + name/ID; server issues a signed, session-scoped token; all WS frames authorized; tokens expire at session end | P0 |
| NFR-SEC-3 | Authorization isolation: a student acts only on their own cash/inventory/orders | P0 |
| NFR-SEC-4 | Host-action protection: host controls require host credential; host endpoints unreachable with a student token | P0 |
| NFR-SEC-5 | Input validation: integer qty/price in configured ranges; no floats for money; malformed rejected | P0 |
| NFR-SEC-6 | Rate limiting: per-student order+cancel cap (Appendix C) returns `RATE_LIMITED` (not disconnect) | P1 |
| NFR-SEC-7 | Open-order cap per student (Appendix C) + throughput cap (INV-27) | P1 |
| NFR-SEC-8 | TLS (HTTPS/WSS) everywhere; HSTS on SPA origin | P0 |
| NFR-SEC-9 | One active socket per student (supersede with clean handoff); join-code rate limit; optional join lock after start | P1 |
| NFR-SEC-10 | Ledger immutability: no UPDATE/DELETE on event rows (DB grants/RLS); every change is an immutable, ordered, actor-attributed event. *(PII deletion (FR-6.9) touches only name-bearing participant rows, never ledger rows.)* | P0 |
| NFR-SEC-11 | Secrets in platform env/secrets; never in client bundle/repo; Supabase service-role key server/worker only | P0 |
| NFR-SEC-12 | PII minimization: only name/ID; no student passwords/emails; session-scoped; **exportable/deletable via FR-6.9 (FERPA-conscious)** | P1 |
| NFR-SEC-13 | Analytics worker read-only to Postgres; never on the live path | P1 |

## 4.6 Usability & Accessibility

| ID | Requirement | Breach |
|----|-------------|--------|
| NFR-USE-1 | Join in ≤3 interactions and ≤30 s; no account/install; link/QR | P1 |
| NFR-USE-2 | Mobile-first responsive (≥320 px); no horizontal scroll for trading; tap targets ≥44×44 px | P1 |
| NFR-USE-3 | Classroom-wifi tolerance (~80–150 ms RTT, brief drops, auto-reconnect within grace; degraded-mode usable) | P1 |
| NFR-USE-4 | Latest 2 major versions of Chrome, Safari, Firefox, Edge (desktop + mobile) | P2 |
| NFR-USE-5 | Money shown as currency from integer cents; round/phase/countdown always visible; FV + own portfolio clear | P1 |
| NFR-USE-6 | Rejected orders give a clear reason ≤300 ms; no silent failures | P1 |
| NFR-USE-7 | WCAG 2.1 AA: keyboard-operable controls, ARIA labels, contrast ≥4.5:1, non-color cues + the FR-7.2.11 text/table alternative for price-vs-FV | P2 |
| NFR-USE-8 | Host runs a full session via the dashboard; each phase one click; confirmation for irreversible steps | P1 |
| NFR-USE-9 | Order-entry path (qty, price, side, submit) reachable in ≤2 taps; live fills/cancels without manual refresh | P2 |

## 4.7 Observability

| ID | Requirement | Breach |
|----|-------------|--------|
| NFR-OBS-1 | Structured JSON logging (ts, session, round, phase, actor, event type, idempotency key, latency); no PII beyond name/ID | P2 |
| NFR-OBS-2 | Core latency metrics (order-ack p50/95/99, fill-broadcast p95/99, match-cycle, queue depth, active sockets), sampled ≥ every 5 s | P1 |
| NFR-OBS-3 | Live host health panel (connected count, orders/s, latency band, DB-write backlog, round/phase) | P1 |
| NFR-OBS-4 | Rejection tracking by category; spikes surfaced | P2 |
| NFR-OBS-5 | Reconnect/recovery telemetry (durations, replay time) | P2 |
| NFR-OBS-6 | Conservation alarms: periodic + on-snapshot check; any violation → P0 alert with the offending event id | P0 |
| NFR-OBS-7 | Audit trail: every event reconstructable with causal chain | P1 |
| NFR-OBS-8 | Trace correlation via the idempotency/correlation id across socket→engine→ledger→analytics | P2 |
| NFR-OBS-9 | Analytics-run observability (start/end, rows read, files produced, duration, exit status; failures surfaced) | P2 |

## 4.8 Cost & Operability

| ID | Requirement | Breach |
|----|-------------|--------|
| NFR-COST-1 | Baseline cost: rehearsal/low-stakes on free/low tiers ≈ $0–$25/mo; **graded sessions on the paid live-session tier** (modest incremental cost, documented) | P1 |
| NFR-COST-2 | On-demand analytics (no idle cost): worker runs only on End Game/Generate Report, then exits | P1 |
| NFR-COST-3 | Resource fit: one live-session-tier instance handles 1 active session (100 students); scaling documented (vertical, then horizontal with session affinity) | P1 |
| NFR-COST-4 | Storage footprint: a full 100×10 session fits the free Postgres tier; event volume documented; old sessions archivable | P2 |
| NFR-COST-5 | Bandwidth fit within tier via coalesced push | P2 |
| NFR-COST-6 | Single-operator run: a non-engineer can warm up, run, recover (auto), export; one-page runbook | P1 |
| NFR-COST-7 | Portability: standard Postgres/React/Python; no proprietary coupling for core gameplay | P2 |
| NFR-COST-8 | Graceful capacity ceiling: over-cap joins politely refused | P1 |

### Cross-cutting acceptance

- **P0 NFRs are release-blocking.** A build failing any P0 (recovery, conservation, server authority, durability, exactly-once economics, window-close fairness, ledger immutability) MUST NOT run a graded session.
- **Peak-load reference test** (CON/PERF/REL): 100 students + 1 host, full 10-round session, each window driven at ≥50 orders/s sustained + ≥100 orders/s bursts, plus one injected `kill -9` mid-window — all latency and conservation targets must hold on the live-session tier.
- **Targets are defaults (Appendix C).** Professor-tunable values MUST NOT be settable to anything that violates a P0 invariant.

---

# Section 5 — Proposed Data Schema / Models

Postgres (Supabase-managed) is the single source of truth. All money is integer cents in `BIGINT`. PKs are `UUID` (`gen_random_uuid()`). Layers:
- **Source-of-truth event log** — `ledger_event` (append-only; carries both financial and operational events distinguished by `event_type`, sharing one gap-free per-session `seq` — INV-21).
- **Materialized current state** — `account_balance`, `asset_inventory`, `cash_reservation`, `order` (book entries).
- **Operational/domain** — `app_user`, `game_session`, `session_participant`, `round_state`, `trading_window`, `order`, `trade`, `dice_roll`, `state_snapshot`, `report`.

> **Canonical naming.** Enum values and event-type names below follow **Appendix B**; the engine maps to exactly these names (closing the prior FR-2/3/4/§5 vocabulary drift).

## 5.1 ER overview

```
app_user 1───∞ session_participant ∞───1 game_session
game_session 1───∞ round_state
game_session 1───∞ trading_window 1───∞ order
order 1───∞ trade ∞───1 order            (a trade references buy & sell orders)
session_participant 1───∞ trade          (as buyer; and as seller)
game_session 1───∞ ledger_event          (append-only; ordered by seq; financial + operational)
ledger_event 0..1─→ ledger_event         (caused_by self-FK: reversal/originator)
session_participant 1───1 account_balance / 1───1 asset_inventory
order 1───0..1 cash_reservation          (escrow backing a bid/ask)
game_session 1───∞ dice_roll / state_snapshot / report
```

## 5.2 Enumerated types (canonical)

```sql
CREATE TYPE user_role      AS ENUM ('professor','student');
CREATE TYPE session_status AS ENUM ('draft','lobby','running','paused','completed','aborted');
CREATE TYPE matching_mode  AS ENUM ('cda','broker','call_market'); -- call_market guarded: never selectable (OOS-7)
CREATE TYPE broker_submode AS ENUM ('from_book','manual_entry');
CREATE TYPE dice_mode      AS ENUM ('auto','manual');
CREATE TYPE self_match_policy AS ENUM ('cancel_resting','skip','reject_incoming'); -- default cancel_resting
CREATE TYPE order_carryover_policy AS ENUM ('cancel','carry'); -- default cancel
CREATE TYPE disconnect_policy AS ENUM ('keep','cancel_on_disconnect'); -- default keep
-- canonical phases (match FR-2 / FR-6 / Appendix B)
CREATE TYPE round_phase AS ENUM
  ('lobby','round_start','dividend','survival','trading_open','trading_closed','liquidation','game_over','paused');
CREATE TYPE order_side   AS ENUM ('bid','ask');
CREATE TYPE order_status AS ENUM ('pending','partial','filled','cancelled','rejected'); -- no 'expired' (FR-4.1.2)
CREATE TYPE ledger_event_type AS ENUM (
  -- financial (balanced legs; in conservation sums)
  'grant_initial','dividend_credit','asset_destroyed','trade_fill','liquidation_credit','reversal','adjustment',
  -- operational (no conservation sums; share the same seq)
  'session_created','participant_joined','participant_kicked','participant_renamed',
  'game_started','round_started','phase_entered',
  'order_accepted','order_rejected','order_cancelled','escrow_reserved','escrow_released',
  'window_opened','window_closed','survival_rolled','mechanism_switched',
  'host_command','student_reseated','leaderboard_computed','game_over','game_aborted'
);
```

## 5.3 `app_user`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `role` | user_role NOT NULL | |
| `email` | text NULL | required & unique for professors; NULL for students |
| `auth_provider_id` | text NULL | professor auth `sub`; NULL for students |
| `display_name` | text NOT NULL | (tombstoned on PII deletion, FR-6.9) |
| `created_at` | timestamptz NOT NULL | |

Constraints: `UNIQUE(email) WHERE email IS NOT NULL`; `UNIQUE(auth_provider_id) WHERE auth_provider_id IS NOT NULL`; `CHECK(role <> 'professor' OR (email IS NOT NULL AND auth_provider_id IS NOT NULL))`.

## 5.4 `game_session` (config + state)

Core columns: `id`, `session_code` (case-normalized), `professor_id` FK, `status`, `matching_mode` (DEFAULT `cda`; engine + a CHECK/trigger reject `call_market`), `broker_submode` (DEFAULT `from_book`), `dice_mode` (DEFAULT `auto`), `current_round` (DEFAULT 0), `current_phase` (DEFAULT `lobby`).

Configurable params (all defaults from Appendix C): `total_rounds` (DEFAULT 10, CHECK 1–50), `initial_cash_cents` (2000), `initial_assets` (4), `dividend_cents` (100), `survival_die_sides` (6), `survival_destroy_faces` (1, CHECK 0–`survival_die_sides`), `liquidation_cents` (600), `trading_window_seconds` (120, CHECK 10–900), `tick_size_cents` (1), `min_price_cents` (1), `max_price_cents` (DEFAULT 2000), `max_order_qty` (DEFAULT 1000), `open_order_cap` (DEFAULT 20), `command_throughput_cap` (DEFAULT 10/s), `self_match_policy` (DEFAULT `cancel_resting`), `order_carryover_policy` (DEFAULT `cancel`), `disconnect_policy` (DEFAULT `keep`), `disconnect_grace_seconds` (DEFAULT 90), `price_deviation_confirm_pct` (DEFAULT 50), `config_json` (forward-compat bag), `rng_seed` (optional fixed seed), `created_at`, `started_at`, `completed_at`.

> **No `allow_short_selling` / `allow_negative_cash` columns (resolves C4).** Per OOS-8 and INV-1, short selling and negative balances are out of scope and not switchable in a shipped build. The non-negative DB CHECKs (FR-3.7.4) are therefore **unconditional** — no cross-table flag dependency exists, eliminating the prior conditional-CHECK tension. (A research fork could re-introduce gated flags, but that is out of this PRD's scope.)

Constraints: `UNIQUE(session_code) WHERE status IN ('draft','lobby','running','paused')`; money/count `CHECK(... >= 0)`; `current_round CHECK BETWEEN 0 AND total_rounds`. Indexes: `idx_session_status`, the partial unique code index.

**FV is not stored as a column** — it is derived from params via the closed form (Section 6) by the Node engine and Python worker and surfaced read-only. `round_state.fv_cents` is a per-round display/audit snapshot.

## 5.5 `session_participant`

| Column | Type | Notes |
|---|---|---|
| `id` (`participant_id`) | uuid PK | canonical identity everywhere |
| `session_id` | uuid FK | |
| `user_id` | uuid NULL FK | optional durable link |
| `display_name` | text NOT NULL | (tombstoned on PII deletion) |
| `roster_id` | text NULL | optional disambiguator / class id (FR-1.8) |
| `join_token` | text NOT NULL | re-bind credential |
| `status` | enum `('active','kicked','left')` NOT NULL | default `active` (FR-1.25/6.4.10) |
| `is_connected` | boolean NOT NULL | presence only |
| `last_seen_at` | timestamptz NULL | (FR-6.4.3) |
| `joined_at` | timestamptz NOT NULL | |

Constraints: `UNIQUE(session_id, lower(display_name)) WHERE status <> 'left'`; `UNIQUE(session_id, join_token)`. Index: `idx_participant_session`.

## 5.6 `round_state`

Columns: `id`, `session_id` FK, `round_number`, `phase`, `fv_cents` (per-round FV snapshot), `last_trade_price_cents` (NULL; for MtM hot path, FR-3.8.2), `avg_trade_price_cents` (NULL; per-round VWAP snapshot for fast reads), `dividend_paid_cents`, `assets_before`, `assets_destroyed`, `opened_at`, `trading_opened_at`, `trading_closes_at`, `closed_at`. Constraints: `UNIQUE(session_id, round_number)`, `CHECK(round_number >= 1)`, `CHECK(assets_destroyed >= 0)`.

## 5.7 `trading_window` (window instance — INV-20)

| Column | Type | Notes |
|---|---|---|
| `id` (`window_id`) | uuid PK | fresh per open; never reused |
| `session_id` | uuid FK | |
| `round_number` | int NOT NULL | |
| `opened_at` | timestamptz NOT NULL | |
| `closes_at` | timestamptz NOT NULL | `opened_at + window_seconds` (authoritative) |
| `status` | enum `('open','closed')` | |

`order`, `trade`, and order/escrow `ledger_event` rows carry `window_id` so AC-4.4-d (reject prior-window orders) and INV-12 are enforceable.

## 5.8 `ledger_event` (append-only source of truth)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `session_id` | uuid FK | |
| `seq` | bigint NOT NULL | per-session, gap-free, **combined stream** (INV-21) |
| `event_type` | ledger_event_type NOT NULL | financial vs operational distinguished here |
| `idempotency_key` | text NOT NULL | dedupe (FR-3.5) |
| `client_op_id` | uuid NULL | client idempotency for order events (FR-4.4.10) |
| `command_id` | uuid NULL | host-command idempotency (FR-6.3.2) |
| `actor_user_id` | uuid NULL FK → app_user | host for admin/correction events (FR-6.7.5) |
| `round_number` | int NULL | 0 permitted for grant |
| `phase` | round_phase NULL | |
| `window_id` | uuid NULL FK → trading_window | order/escrow/window events |
| `participant_id` | uuid NULL FK | subject |
| `counterparty_id` | uuid NULL FK | trades |
| `cash_delta_cents` | bigint NOT NULL DEFAULT 0 | convenience; derivable from `legs` |
| `asset_delta` | int NOT NULL DEFAULT 0 | convenience |
| `reserved_delta_cents` | bigint NOT NULL DEFAULT 0 | escrow movement (operational) |
| `unit_price_cents` | bigint NULL | |
| `quantity` | int NULL | |
| `legs` | jsonb NOT NULL DEFAULT '[]' | **canonical** balanced legs for financial events (FR-3.2.3); empty for pure operational events |
| `caused_by` | uuid NULL FK → ledger_event(id) | reversal target / originator (FR-3.3) |
| `reason` | text NULL | required for `adjustment`/`reversal` |
| `order_id`/`trade_id`/`dice_roll_id` | uuid NULL FKs | related rows |
| `payload_json` | jsonb NOT NULL DEFAULT '{}' | full detail for replay |
| `created_at` | timestamptz NOT NULL | |

Constraints/invariants: `UNIQUE(session_id, seq)`; `UNIQUE(session_id, idempotency_key)`; append-only `BEFORE UPDATE OR DELETE` trigger raises; RLS denies UPDATE/DELETE except a break-glass migration role (NFR-SEC-10). **Per-dimension zero-sum for financial events:** for any financial `event_type`, `Σ legs.amount = 0` in cents and in cups independently (the `legs`/system-account model makes FR-3.7.5 whole-system conservation checkable, not only for trades). Indexes: `UNIQUE(session_id, seq)`, `idx_ledger_session_created`, `idx_ledger_participant WHERE participant_id IS NOT NULL`, `idx_ledger_type(session_id, event_type)`, partial `idx_ledger_trades(session_id) WHERE event_type='trade_fill'`.

Crash recovery: state is deterministically rebuilt by folding `seq`-ordered events (financial → balances; operational → book/escrow); materialized tables are pure projections.

## 5.9 `account_balance` (materialized cash, derived)

`participant_id` PK, `session_id`, `cash_cents` (total), `reserved_cents` (bid escrow), `asset_count` (mirror of inventory), `last_seq_applied`, `updated_at`. Semantics: `available = cash_cents − reserved_cents`. Constraints (unconditional per OOS-8): `CHECK(cash_cents >= 0)`, `CHECK(reserved_cents >= 0)`, `CHECK(cash_cents - reserved_cents >= 0)`. Rebuilt by replay; `last_seq_applied` enables incremental catch-up.

## 5.10 `asset_inventory` (materialized holdings, derived)

`participant_id` PK, `session_id`, `quantity`, `reserved_qty` (ask escrow), `last_seq_applied`, `updated_at`. `available_cups = quantity − reserved_qty`. Constraints (unconditional): `CHECK(quantity >= 0)`, `CHECK(reserved_qty >= 0)`, `CHECK(quantity - reserved_qty >= 0)`.

## 5.11 `order` (resting bid/ask)

`id`, `session_id`, `window_id` FK (INV-12), `round_number`, `participant_id` (owner), `side`, `price_cents` (CHECK > 0; on-tick + band engine-enforced — a static CHECK cannot reference `game_session.tick_size_cents`, documented), `quantity` (>0), `filled_quantity` (DEFAULT 0), `remaining_quantity` GENERATED, `status`, `client_op_id` (FR-4.4.10), `version` (FR-4.1.1 optimistic reconciliation), `priority_seq` (= per-session `seq` at placement; price-time tie-break), `placed_at`, `updated_at`, `cancelled_at`. Constraints: `CHECK(filled_quantity BETWEEN 0 AND quantity)`; monotonic status transitions; `UNIQUE(session_id, participant_id, window_id, client_op_id) WHERE client_op_id IS NOT NULL` (order-level dedupe, AC-4.4-e). The single order↔reservation link lives on `cash_reservation.order_id` (no circular FK from `order`). Index: `idx_orderbook(session_id, window_id, side, price_cents, priority_seq) WHERE status IN ('pending','partial')` (bids scanned backward, asks forward); `idx_order_participant(participant_id, status)`.

## 5.12 `cash_reservation` (escrow)

`id`, `session_id`, `participant_id`, `order_id` (UNIQUE — one live reservation per order; **single source of the order↔escrow link**, resolving the prior circular-FK risk), `reserved_cash_cents` (bids), `reserved_qty` (asks), `released` (bool), `created_at`, `released_at`. A bid reservation has cash > 0, qty = 0; an ask reservation the reverse. On placement: append `escrow_reserved` (operational) + increment `account_balance.reserved_cents`/`asset_inventory.reserved_qty` atomically. On fill: the consumed portion converts to a real transfer (`trade_fill`); remainder stays reserved. On cancel/close: append `escrow_released`, decrement, set `released=true`. Invariants tie projection reserved totals to the sum of open reservations.

## 5.13 `trade` (single fill)

`id`, `session_id`, `window_id`, `round_number`, `buy_order_id` FK, `sell_order_id` FK, `buyer_id` FK, `seller_id` FK, `quantity` (>0), `price_cents` (>0), `total_cents` GENERATED, `taker_side` (NULL in broker), `execution_mode` enum `('cda','broker')` (FR-4.7.6; AC-4.7-d distinguishes by this field), `matched_by` (host id in broker; NULL in CDA), `synthetic` boolean (FR-4.7.7), `seq` (per-session seq of the trade event), `executed_at`. Constraints: `CHECK(buyer_id <> seller_id)` (INV-9), `CHECK(quantity > 0 AND price_cents > 0)`; each `trade` corresponds to its balanced `trade_fill` financial event(s). Indexes: `idx_trade_session_round(session_id, round_number, executed_at)`, `idx_trade_buyer`, `idx_trade_seller`, `UNIQUE(session_id, seq)`.

## 5.14 `dice_roll` (survival log)

`id`, `session_id`, `round_number`, `participant_id`, `roll_value` (1–`survival_die_sides`, NULL allowed for manual-aggregate), `destroyed` (bool), `asset_seq` (which cup), `roll_source` enum `('auto','manual')`, `round_seed` text NOT NULL (the seed used for this survival event — recorded **before** rolling, FR-5.3a/EC-31), `ledger_event_id` NULL FK, `rolled_at`. Each destroyed cup ⇒ an `asset_destroyed` financial event (`asset_delta = -1`); the aggregate `assets_destroyed` mirrors onto `round_state`. Indexes: `idx_dice_session_round`, `idx_dice_participant`.

## 5.15 `state_snapshot` (fast recovery — functional owner FR-2.6/2.7)

`id`, `session_id`, `as_of_seq` (consistent with), `round_number`, `phase`, `state_json` (per-participant cash/reserved/inventory, open book, round_state), `checksum`, `created_at`. `UNIQUE(session_id, as_of_seq)`; `idx_snapshot_session_seq(session_id, as_of_seq DESC)`. An initial snapshot is written at session start (so seq-0 recovery always finds one). Recovery: load latest snapshot → fold events with `seq > as_of_seq` → rebuild the in-memory book from `order` rows (`pending`/`partial`) cross-checked against the fold.

## 5.16 `report` (analytics job — functional owner FR-7.3.6)

`id`, `session_id` FK, `report_version` int, `status` enum `('pending','running','complete','failed')`, `seq_watermark` bigint (EC-34), `generated_at`, `bundle_url`, `error_reason`, `ledger_event_count`, `created_at`. `UNIQUE(session_id, report_version)` (idempotency, FR-7.3.3). Access limited to the owning host.

## 5.17 Storage-vs-derived summary & guarantees

| State | Authoritative store | Materialized copy | Reconstruction rule |
|---|---|---|---|
| Cash | financial `ledger_event` legs | `account_balance.cash_cents` | `Σ CASH legs` |
| Reserved cash | operational `escrow_*` + `cash_reservation` | `account_balance.reserved_cents` | `Σ open bid reservations` |
| Cup inventory | financial `ledger_event` legs | `asset_inventory.quantity` | `Σ CUPS legs` |
| Reserved cups | `cash_reservation.reserved_qty` | `asset_inventory.reserved_qty` | `Σ open ask reservations` |
| Order book | `order` (pending/partial) + operational stream | in-memory heap | rebuild from `order` + fold |
| Round/phase | `round_state` + `phase_entered`/`round_started` | `game_session.current_*` | latest per session |
| FV | derived from `game_session` params | `round_state.fv_cents` | closed form (Section 6) |

Guarantees: **single source of truth** (immutable `ledger_event`; projections are deterministic folds); **atomicity** (each action = one DB transaction appending event(s) + updating projections/order/reservation rows); **escrow safety** (no bid/ask accepted unless available cash/cups cover it); **ordering** (`(session_id, seq)` gap-free total order across the combined stream → deterministic replay + price-time tie-break); **bounded recovery** (`state_snapshot` + `last_seq_applied`).

---

# Section 6 — Suggested Tech Stack & Architecture

## 6.1 Stack at a glance

| Layer | Technology | Hosting | Role |
|---|---|---|---|
| Frontend SPA | React 18 + Vite + TypeScript | Netlify | Student & professor UIs; live charts client-side from the WS stream |
| Charting | Recharts (default), visx/Chart.js escape hatches | (bundled) | Ticker, avg-price-vs-FV, depth, wealth distribution |
| Realtime backend | Node + TypeScript, **NestJS** (recommended) or Fastify, + Socket.IO | Render (Web Service, always-on, live-session tier) | **Authoritative** game server: sockets, in-memory matching engine, FSM, balances/inventory; owns ALL writes during play |
| Database | Postgres (Supabase-managed) | Supabase | Single source of truth: append-only ledger + snapshots |
| Analytics | Python (pandas/numpy + matplotlib/plotly + kaleido) | Render (Job, on-demand) | Reads Postgres read-only; Gini, RAD/RD, amplitude/duration, regressions; report bundle; then exits |

The architecture is deliberately polyglot: TypeScript end-to-end on the live path (shared types), Python only for offline statistics/plotting.

## 6.2 Frontend — React + Vite SPA on Netlify

Vite for fast HMR and an optimized static bundle; Netlify for zero-config Git deploys, atomic/preview deploys, free TLS, global CDN. SPA routing via `_redirects` (`/* /index.html 200`). All in-game charts render in-browser from the WS stream (the server never rasterizes on the hot path): **Recharts** default (ticker, avg-price-vs-FV with the FV reference line, wealth bars); **visx** for the depth chart and bespoke visuals; **Chart.js** optional for very high update rates. The SPA is a thin view — no authoritative computation; money is formatted from integer cents only at the last render step; never float arithmetic on balances. Low-friction identity: session code + name/ID ⇒ a signed session token for WS/REST; the host authenticates with a host credential.

## 6.3 Realtime backend — Node/TypeScript on Render

**Recommendation: NestJS** (modules/DI/gateways/guards/lifecycle keep the FSM, matching engine, persistence, and WS gateway cleanly separated and testable). Fastify + Socket.IO is the leaner alternative. Transport is **Socket.IO** (rooms = sessions; auto-reconnect/backoff; heartbeat).

**Authoritative responsibilities:** (1) socket sessions (one room per session, ≤100 students + host); (2) the in-memory matching engine (CDA price-time priority, instant cross-matching, partial fills; broker mode is a toggle requiring host approval); (3) the game FSM (10-round lifecycle, per-round phase sequence, manual progression); (4) balances & inventory (integer cents).

**Why in-memory & authoritative:** correctness under concurrency (a single serialized order stream enforces price-time priority and prevents double-spend with no distributed locks); latency (in-RAM matching vs per-order DB round-trips); determinism & recoverability (the engine writes *through* Postgres as an append-only ledger; in-memory state is a projection rebuilt on restart by snapshot + replay — "in-memory" ≠ "volatile").

**Persistence pattern:** mutate in-memory → append event(s) to Postgres → **ack only after durable write** (FR-3.6.4/FR-4.6.10); snapshots at every phase transition + every 30 s during trading; recovery loads latest snapshot, replays the tail, resumes at the persisted phase.

**Why Render:** a long-lived, stateful, always-on process holding live sockets and the in-memory book — Render's Web Service. Netlify Functions/serverless are unsuitable (ephemeral, stateless). Graded sessions run on the paid live-session tier (NFR baseline).

## 6.4 Database — Postgres on Supabase

Single source of truth: the append-only ledger + snapshots + current-state tables. Real managed Postgres (transactions, constraints, SQL) — what an auditable financial ledger needs, money as `BIGINT` cents (never floats/`MONEY`). Generous free tier; built-in pooling/backups. Append-only maps to an events table with a monotonic per-session `seq` and CHECK/trigger/RLS forbidding UPDATE/DELETE on event rows. Node (read/write) and the Python job (read-only role) both connect via standard drivers — no lock-in.

## 6.5 Analytics — on-demand Python worker on Render

Triggered by **End Game** / **Generate Report** (REST → Node enqueues/launches the Render job). The job: connects read-only; loads the full ledger into pandas/numpy; computes wealth distribution & Gini, bubble amplitude/duration, RAD/RD, avg-price-vs-FV per round, volume, regressions; renders publication-grade charts (matplotlib/plotly + kaleido → PNG/SVG); emits a report bundle (charts + CSV + XLSX + summary JSON); then **exits**. No Python on the live path — separation of concerns (a heavy report never stalls the engine), right-tool-right-place, on-demand cost, and read-only isolation (cannot corrupt live state; can run against historical sessions).

## 6.6 How the three services communicate

1. **WebSocket (Socket.IO), SPA ↔ Node** — live gameplay (joins, place/cancel, host actions; acks, trades, book deltas, phase changes, dividend/survival results, ticker).
2. **REST/HTTPS, SPA ↔ Node** — handshake/auth, config get/set, history fetch, End Game/Generate Report, report-bundle download links.
3. **Shared Postgres, Node ↔ Python** — Node writes the ledger; Python reads it. Postgres is the integration contract (decoupled; Python can run anytime).

Node triggers the Python job via the Render Jobs API (passing `session_id`) or by inserting a `report` request row the worker consumes; the worker writes the bundle to object storage (Supabase Storage) and records `complete`/`failed` status. Node/Python never share memory or a socket — only Postgres and the object store.

## 6.7 Architecture diagram (ASCII)

```
                          +--------------------------------------+
                          |   STUDENTS (<=100)  +  PROFESSOR     |
                          |            web browsers              |
                          +-------------------+------------------+
                                              |  HTTPS (static assets)
                                              v
                              +-------------------------------+
                              |   NETLIFY (CDN)               |
                              |   React + Vite SPA            |
                              |   client-side charts          |
                              |   (Recharts / visx)           |
                              +------+-----------------+-------+
                     WebSocket (Socket.IO)        REST / HTTPS
                     live gameplay stream     join/auth/config/EndGame
                                  |               |
                                  v               v
                    +-------------------------------------------+
                    |   RENDER - Web Service (always-on)        |
                    |   Node + TypeScript (NestJS)              |
                    |   +-------------------------------------+ |
                    |   | Game State Machine (10 rounds)      | |
                    |   | In-Memory Matching Engine (CDA)     | |
                    |   | Balances & Inventory (cents)        | |
                    |   | Socket Sessions / Rooms             | |
                    |   +-------------------------------------+ |
                    |   AUTHORITATIVE - owns ALL writes in play |
                    +-----------+--------------------+----------+
                                | write (append-only)| trigger job
                                | events + snapshots | (Render Jobs API
                                v                    |  or report row)
                    +---------------------------+    |
                    |   SUPABASE - Postgres     |    |
                    |   single source of truth  |<---+---- read-only
                    |   append-only ledger      |    |
                    |   + state snapshots       |    |
                    +---------------------------+    |
                                ^ read-only          v
                                |          +---------------------------+
                                +----------| RENDER - Job (on-demand)  |
                                           | Python analytics worker   |
                                           | pandas/numpy + matplotlib |
                                           | /plotly + kaleido         |
                                           | -> report bundle, EXIT    |
                                           +-----------+---------------+
                                                       | writes bundle
                                                       v
                                           +---------------------------+
                                           | Object storage            |
                                           | (Supabase Storage bucket) |
                                           | charts + CSV + XLSX + JSON |
                                           +---------------------------+
```

## 6.8 Data-flow walkthrough

### 6.8.1 One trade (CDA)

1. Student A places "bid 1 cup @ $5.80" → SPA sends `place_order` (price `580`, qty `1`); UI may show *pending*.
2. Node validates against authoritative state (window open, phase = trading, sufficient free cash) and reserves escrow; invalid → `ORDER_REJECT`.
3. The matching engine inserts the bid and checks for a cross. If Student B has a resting ask 1 @ $5.70, prices cross → a trade executes at the **resting (maker) price 570**, qty 1 (partial fills if quantities differ).
4. The engine mutates in-memory balances: A −570 / +1 cup; B +570 / −1 cup; releases A's price-improvement refund.
5. The server **durably appends** the events (`order_accepted`, `trade_fill`) to Postgres and **then acknowledges/broadcasts** (persistence-before-broadcast, FR-4.6.10).
6. It broadcasts `TRADE_TICK` (feeds ticker + avg-price-vs-FV), `BOOK_DELTA`, and per-user `ORDER_ACK`/`BALANCE_UPDATE`.
7. Every client re-renders from these events: the ticker prints 5.70, the round's avg-price line updates, depth adjusts; the **FV reference line** stays fixed (flat $6.00 under defaults), so the class sees the live premium/discount vs fundamental.

### 6.8.2 End-game report generation

1. After round 10's liquidation, the professor clicks **End Game / Generate Report** → SPA `POST /sessions/{id}/report`.
2. Node finalizes the session (FSM complete, final snapshot + `game_over`), inserts a `report` row / triggers the Render job (passing `session_id`), returns `202 Accepted` + a status handle.
3. The Python worker boots, connects read-only, loads the full ledger.
4. It computes per-round avg price vs the FV series, volume, Gini, amplitude/duration, RAD/RD, regressions.
5. It renders charts (kaleido → PNG/SVG) and assembles the bundle (charts + CSV + XLSX + summary JSON with the FV series).
6. It writes the bundle to object storage, records `complete` (with URLs + `seq` watermark), and exits.
7. The SPA surfaces the download link. Because the worker is read-only/offline, it can re-run anytime against the stored session.

## 6.9 Deployment topology & university fit

| Concern | How addressed |
|---|---|
| Cost | Netlify + Supabase free tiers cover rehearsal; the Render live-session tier (graded play) is low incremental cost; the Python job bills only while running. |
| Easy deploy | All three autodeploy from Git; preview/branch deploys for rehearsal. |
| Ops burden | Managed CDN/process/DB; suits a professor + TAs, not a DevOps team. |
| Scale | ≤100 students/room → one live-session instance; horizontal scaling (session affinity) documented for many concurrent classes. |
| Reliability | Event-sourced ledger + snapshots ⇒ crash → reboot → replay to the exact pre-crash state. |
| Portability | Standard Postgres/React/Python; liftable to other hosts. |

---

## Fundamental Value — Developer Specification

### Modeling assumption (stated explicitly)

**There is NO monetary time-discounting.** Future cash flows are weighted **only by survival probability** (the standard classroom convention). A dollar next round is worth a full dollar today; the only reason a future payout is "worth less" is that the asset might not survive to receive it. (The quantity `d/(1−p)` below is therefore a **survival-weighted** perpetuity, not an interest-discounted one.)

### Per-round sequence (for an asset alive at the start of a round)

1. **Dividend paid** — certain (probability 1): the asset pays `d`.
2. **Survival check** — survives into the next round with probability `p` (destroyed with probability `1 − p`).

### Parameters

| Symbol | Meaning | Default |
|---|---|---|
| `N` | number of rounds | 10 |
| `d` | dividend per round (certain, paid before survival check) | $1.00 = 100¢ |
| `p` | survival probability per round | 5/6 ≈ 0.8333 |
| `L` | liquidation value per surviving asset after round N | $6.00 = 600¢ |

Define **`FV_n`** = expected total remaining payout for **one asset alive at the START of round `n`** (about to receive round `n`'s dividend), n = 1…N. **`FV_n` sums the `d` dividends for rounds `n…N` (that's `k = N − n + 1` of them) plus the survival-weighted terminal `L`** — which makes the exponent self-checking.

### Recursive form

```
FV_N = d + p·L                  (round N: dividend, then survive w/ prob p to liquidate at L)
FV_n = d + p·FV_{n+1}    for n < N
```

### Closed form

```
FV_n = d · (1 − p^(N−n+1)) / (1 − p)  +  L · p^(N−n+1)
```
With `k = N − n + 1` (rounds remaining inclusive): `FV_n = d·(1 − p^k)/(1 − p) + L·p^k`. **Off-by-one check:** `k = 1` at `n = 10` (only round-10 dividend + liquidation remain); `k = 10` at `n = 1` (all ten dividends). Independently re-derived in exact fractions — correct, no off-by-one.

### Key result — FV is constant at $6.00 (default params)

The deliberate design choice: `L = d/(1−p) = 100/(1/6) = 600¢ = $6.00`. Substituting `L = d/(1−p)`:
```
FV_n = d·(1 − p^k)/(1−p) + [d/(1−p)]·p^k
     = [d/(1−p)]·[(1 − p^k) + p^k]
     = d/(1−p) = 600¢ = $6.00   for EVERY n = 1…10
```
**FV is constant at $6.00 across all ten rounds — by design.** Because the liquidation value equals the survival-weighted perpetuity fundamental, there is no FV drift: any market price above $6.00 is the measurable **bubble premium**; the gap collapsing toward $6.00 near round 10 is the **pop**. Students cannot rationalize a high price as "the fundamental is rising" — it never moves.

### Per-round FV table (default parameters)

| Round n | Rounds remaining k = N−n+1 | FV_n (¢) | FV_n ($) |
|---|---|---|---|
| 1 | 10 | 600 | $6.00 |
| 2 | 9 | 600 | $6.00 |
| 3 | 8 | 600 | $6.00 |
| 4 | 7 | 600 | $6.00 |
| 5 | 6 | 600 | $6.00 |
| 6 | 5 | 600 | $6.00 |
| 7 | 4 | 600 | $6.00 |
| 8 | 3 | 600 | $6.00 |
| 9 | 2 | 600 | $6.00 |
| 10 | 1 | 600 | $6.00 |

### Worked example (recursive, end backward)

```
FV_10 = d + p·L      = 1 + (5/6)·6 = 1 + 5 = 6   -> $6.00
FV_9  = d + p·FV_10  = 1 + (5/6)·6 = 1 + 5 = 6   -> $6.00
FV_8  = d + p·FV_9   = 1 + (5/6)·6 = 1 + 5 = 6   -> $6.00
 ...   (every step reproduces 1 + 5 = 6)
FV_1  = d + p·FV_2   = 1 + (5/6)·6 = 1 + 5 = 6   -> $6.00
```
Each step is a fixed point at 6, confirming the closed form.

### Implementation instruction for developers

**Implement the parametric closed form — do NOT hardcode 600.** Compute FV from the live `(d, p, L, N)` so a parameter change keeps FV correct (and FV may then legitimately vary by round). Reference implementation, with the **p ≥ 1 guard** (the formula has a removable singularity at `p = 1`, where the true FV is simply `d·k + L`) and a clarified return type:

```typescript
/**
 * Fundamental value at the START of round n (about to receive round n's dividend).
 * d, L are integer CENTS; p in (0,1]. RETURNS A REAL-VALUED CENTS QUANTITY for the
 * FV reference line / analytics benchmark — it is NOT a balance and need not be an
 * integer. Round to whole cents only at the display boundary. For default params it
 * is exactly 600; for e.g. L=12 it can be fractional (e.g. 696.9...).
 */
function fundamentalValueCentsExact(n: number, N: number, d: number, p: number, L: number): number {
  const k = N - n + 1;                    // rounds remaining (inclusive of round n)
  if (p >= 1) return d * k + L;           // guard: removable singularity at p=1 (assets never die)
  const pk = Math.pow(p, k);              // p^k
  const dividendPart = d * (1 - pk) / (1 - p);
  const liquidationPart = L * pk;
  return dividendPart + liquidationPart;  // exactly 600 only when L === d/(1-p)
}
// Keep full precision for math/analytics; format to cents/$X.XX only for display.
```

**Qualitative curve when `L ≠ d/(1−p)`** (independently re-verified by exact recompute):
- **`L > d/(1−p)`** (liquidation richer than the perpetuity): `FV_n` is above `d/(1−p)` and **rises toward round N** (e.g., L=12: FV ≈ [6.97 … 11.00], earliest rounds lowest).
- **`L < d/(1−p)`** (poorer): `FV_n` is below `d/(1−p)` and **falls toward L** (e.g., L=0: FV ≈ [5.03 … 1.00]).
- **`L = d/(1−p)`** (default): flat at `d/(1−p)` every round.

Compactly, `FV_n = d/(1−p) + p^k·(L − d/(1−p))`: the deviation from the perpetuity is `p^k·(L − d/(1−p))`, shrinking as `k` grows (earlier rounds) and approaching `(L − d/(1−p))` as `k → 1` (round N). The sign of `(L − d/(1−p))` sets whether the curve rises or falls toward round N. The single parametric closed form produces the correct per-round values in all cases; the flat $6.00 line is simply the calibrated default.

---

# Section 7 — Key Edge Cases & Mitigation Strategies

The escrow model (§7.1) and idempotency/event-sourcing model (§7.2) are the two foundational mechanisms; mitigations reference them by ID. All money is integer cents; quantities are non-negative integers. The Node service is authoritative for every write during play; the Postgres ledger is append-only and the single source of truth for recovery.

## 7.1 Foundational Mechanism A — Escrow

Per student the engine tracks `cash_total`, `cash_reserved` (resting bids), `assets_total`, `assets_reserved` (resting asks). Derived: `cash_available = cash_total − cash_reserved`; `assets_available = assets_total − assets_reserved`.

- **Bid placement:** require `price × qty ≤ cash_available`; on success `cash_reserved += price × qty`.
- **Ask placement:** require `qty ≤ assets_available`; on success `assets_reserved += qty`.
- **Fill:** move reserved → counterparty (buyer `cash_total −= fill_price × fill_qty`, `cash_reserved −= bid_price × fill_qty`; seller `assets_total −= fill_qty`, `assets_reserved −= fill_qty`, `cash_total += fill_price × fill_qty`).
- **Price-improvement refund (INV-18 exact partition):** the escrow released for a fill (`bid_price × fill_qty`) is partitioned into the seller's proceeds (`fill_price × fill_qty`) and the buyer's refund (`(bid_price − fill_price) × fill_qty ≥ 0`, INV-17) — never an independent credit.
- **Cancel/expiry/close:** release remaining reservation to available.

Invariants asserted after every event (and on replay): `0 ≤ cash_reserved ≤ cash_total`, `0 ≤ assets_reserved ≤ assets_total`, `cash_total ≥ 0`, `assets_total ≥ 0`. Any violation halts the session and alerts rather than corrupting the ledger.

## 7.2 Foundational Mechanism B — Idempotency & event sourcing

- Every client action carries a `client_op_id` (UUID); the engine assigns a monotonic combined-stream `seq`. Unique constraints on `(session_id, client_op_id)` and `(session_id, seq)`; a re-submitted `client_op_id` returns the original result.
- Server-initiated lifecycle actions use deterministic keys `{session}:{round}:{action}` (e.g., `s42:3:DIVIDEND`). Window-close uses `winclose:{window_id}` + `cancel:{window_id}:{order_id}`.
- Recovery: `state = snapshot ⊕ replay(events after snapshot.seq)`; snapshots at every phase boundary; `apply(state, event)` is pure → deterministic, logically-identical reconstruction.

## 7.3 Edge-case matrix

Mitigation references **[A]** escrow, **[B]** idempotency/event-sourcing.

### Connectivity & session lifecycle

| ID | Edge case | Mitigation |
|---|---|---|
| EC-01 | Student offline mid-window (orders resting) | Open orders stay live in the server-side book; reservations **[A]** held; fills persist and replay on reconnect. Fate per Appendix C `disconnect_policy` (default `keep`; optional `cancel_on_disconnect` after grace). Escrow guarantees no fill can overdraw the offline student. |
| EC-02 | Student offline mid-submit | Each submit carries `client_op_id` **[B]**; on reconnect the client replays the same id and the server returns the original outcome (exactly-once). UI shows "pending" until acked, then reconciles against the authoritative open-order list. |
| EC-03 | Browser refresh / tab reopen | Token in `localStorage`; on load the client re-auths and the server pushes a **consistent-cut** snapshot (FR-4.8.7). No order lost; book is server-side. |
| EC-04 | Reconnect after window closed | Server pushes current phase; read-only book + next-phase countdown. A queued submit for a closed window → `WINDOW_NOT_OPEN`; no reservation taken. |
| EC-05 | Network partition (engine↔DB or engine↔clients) | Single authoritative engine ⇒ no split-brain. Engine persists events **before** acking (FR-4.6.10); DB write failure rolls back the in-memory match and returns a retryable error (idempotent via `client_op_id` **[B]**). Clients re-sync from the snapshot on reconnect; the book is never advanced by a client. |

### Concurrency, double-spend & solvency

| ID | Edge case | Mitigation |
|---|---|---|
| EC-06 | Double-spending cash | **[A]** Bid placement decrements `cash_available` atomically; the second concurrent bid sees the reduced figure and is rejected. Single-threaded per-session serialization **[B-loop]** ⇒ no interleaving window. |
| EC-07 | Selling the same asset twice | **[A]** Ask placement decrements `assets_available`; second ask rejected. Invariant `assets_reserved ≤ assets_total`. |
| EC-08 | Insufficient funds at fill vs placement | **Escrow eliminates this [A]:** resources reserved at placement, so a resting order is always fully funded for its remaining qty; no fill fails for insolvency. (The keystone reason to use escrow.) |
| EC-09 | Self-trading | Engine detects same `participant_id` on both sides at match time and applies the configured policy; **default `CANCEL_RESTING`** (Appendix C — single source) cancels the older self-order, releases escrow **[A]**, and continues. Self-trades are never recorded as transactions (clean analytics). |
| EC-10 | Price-improvement / which price wins | Price-time priority: the **resting order's price** is the trade price; the aggressor gets improvement; over-reserved cash refunded atomically **[A]** (INV-17/18). Tie-break: price, then earliest `seq`. |

### Input validation & fat-finger

| ID | Edge case | Mitigation |
|---|---|---|
| EC-11 | Negative/zero/non-integer qty or price | Server-side validation: `qty` integer ≥1, `price` integer ≥1¢; reject NaN/Infinity/strings/floats; `INVALID_ORDER` + reason; nothing reserved. |
| EC-12 | Order after window close / clock skew | **Server clock is the only authority.** The engine validates against the server-side phase at processing time; orders in any phase ≠ `TradingOpen` → `WINDOW_NOT_OPEN`. Client countdowns are display-only via the FR-2.10 time-sync; skew never affects correctness. |
| EC-13 | Fat-finger huge price | (1) Server-enforced `min_price_cents`/`max_price_cents` band (Appendix C; default 1–2000¢) → `PRICE_OUT_OF_BOUNDS`. (2) Client confirmation prompt when an order would execute at a price deviating > `price_deviation_confirm_pct` (default 50%) from last trade/best. |
| EC-14 | Fat-finger huge quantity | `qty ≤ assets_available` (asks) / `price×qty ≤ cash_available` (bids) self-limits **[A]**; `max_order_qty` cap (Appendix C); confirmation prompt above a threshold. |

### Game lifecycle, dividends, dice & professor actions

| ID | Edge case | Mitigation |
|---|---|---|
| EC-15 | Professor double-triggers dividend | Deterministic key `{session}:{round}:DIVIDEND` **[B]**; second invocation is a no-op returning the original. Dividend = `100 × surviving_assets_owned` on **total inventory (INV-19)**, recorded once per holder. Button disabled after first click. |
| EC-16 | Duplicate dice/survival roll | Key `{session}:{round}:SURVIVAL` **[B]**; the per-asset RNG outcome + **seed (recorded before rolling, FR-5.3a)** persist on first run; re-trigger replays stored outcomes, never re-rolls. |
| EC-17 | Professor advances phase early / mis-click | Fixed FSM rejects illegal transitions (won't open trading before that round's dividend+survival); destructive transitions require a confirmation modal. All transitions are events **[B]**; an `UNDO_LAST_PHASE` is available only if no economic event occurred after it. |
| EC-18 | Professor ends game early | Double-confirm modal naming the current round; End Game is idempotent **[B]**; re-click no-op. Liquidation computed once via `{session}:END:LIQUIDATION`. Ledger retains everything (auditable; pre-liquidation reversible via FR-6.8). |
| EC-19 | Double-trigger End Game / Generate Report | Liquidation idempotent **[B]**; the Python worker is read-only, triggered with a job idempotency key per `(session, report_version)` (FR-7.3.3) — duplicates dedupe or reproduce an identical bundle. |
| EC-20 | Dividend/survival ordering ambiguity | FSM forces order (INV-19): dividend **before** survival; only post-roll survivors carry forward; round N: final dividend → final survival → liquidation. Enforced by transition guards (EC-17, INV-16). |

### Identity & edge states

| ID | Edge case | Mitigation |
|---|---|---|
| EC-21 | Student joins twice (two tabs/devices) | Identity is `participant_id`; a re-join attaches to the same wallet (no second account). Latest socket primary; older goes read-only/`SUPERSEDED`. One escrow ledger per identity **[A]** ⇒ no cross-tab double-spend. |
| EC-22 | Name / ID collision | PK is server-assigned `participant_id`, not the display name. On a colliding name the server appends a disambiguator or (configurable) requires a unique `roster_id`. Re-join requires the original token to reclaim a wallet; a fresh name ⇒ a fresh wallet. |
| EC-23 | All assets destroyed for a student | Zero-asset is valid: holds cash, earns no dividend (0 survivors), can still bid to buy back (cash-limited); asks unavailable. No special-casing breaks. |
| EC-24 | Student with 0 cash and 0 assets | Valid: can place neither funded bid nor ask, stays connected, may receive dividends again only after re-acquiring assets. UI explains "insufficient funds/inventory." |

### Market microstructure

| ID | Edge case | Mitigation |
|---|---|---|
| EC-25 | Empty order book / no counterparty | Expected: a non-marketable order rests with its reservation held **[A]**; a marketable order fills what it can, remainder rests. No error, no forced trade. |
| EC-26 | Crossed/locked book on open (CDA) | The engine runs matching to completion after every insert, so the CDA book can never rest crossed between different owners (INV-7); a cross is immediately matched at the resting price. (Broker mode permits a crossed book — INV-23.) |
| EC-27 | Partial fill accounting | Each fill is its own ledger event reducing `remaining_qty` and reservations by exactly `fill_qty`; invariants **[A]** re-checked per fill; sum of fills == filled qty (verified on replay). |
| EC-28 | Carry-over of open orders between rounds | Default policy `cancel` at window close (Appendix C), releasing every reservation **[A]** before dividend/survival (so INV-16 holds and survival never destroys reserved inventory). `carry` is configurable but not default. |

### Persistence, recovery & export integrity

| ID | Edge case | Mitigation |
|---|---|---|
| EC-29 | Server crash / restart mid-session | Recovery = latest snapshot ⊕ replay of events after it **[B]**; snapshots at every phase boundary; events persisted pre-ack (EC-05). On boot the engine rebuilds the exact book/balances/reservations, reconciles open orders, re-admits sockets. Pure `apply()` ⇒ logically-identical reconstruction (canonical serialization, FR-3.6.2). |
| EC-30 | Crash mid-match (between paired legs) | A fill's debit+credit+reservation changes are one atomic DB transaction (one `trade_fill` event encapsulating both legs): fully commits or fully rolls back; no half-fill durable. Conservation holds across all students except at dividend/liquidation/survival. |
| EC-31 | Replay non-determinism (RNG, ordering) | Survival outcomes + seed persisted as event data **[B]** (recorded before rolling, deterministic participant/asset order, FR-5.3a); events carry monotonic `seq`; replay strictly in `seq` order; `apply()` pure ⇒ deterministic. |
| EC-32 | Duplicate events on retry | Unique `(session_id, client_op_id)` and `(session_id, seq)` **[B]** make inserts idempotent; a duplicate is caught and treated as success. |
| EC-33 | CSV export integrity | Export reads the append-only ledger at a fixed `seq` watermark (consistent snapshot); money rendered from integer cents (never float); UTF-8 + header; deterministic column order; one row per fill with `seq`/`client_op_id`/timestamps. **CSV-injection guard:** cells beginning with `= + - @` (e.g., student names) are escaped/prefixed. Row count + final `seq` for completeness. |
| EC-34 | Export / report vs live state mismatch | Reports declare the `seq` watermark + round/phase. The read-only Python worker computes from the same ledger ⇒ the bundle is internally consistent and reproducible. Best practice: generate the canonical report after End Game (EC-18). |

### Abuse, RNG fairness & misc

| ID | Edge case | Mitigation |
|---|---|---|
| EC-35 | Spam / order-flood DoS | Per-socket token-bucket rate limit on order ops → `RATE_LIMITED`; the sequential per-session loop bounds work; `open_order_cap` per student (Appendix C). |
| EC-36 | Forged identity / acting as another student | Server derives `participant_id` from the authenticated token, never from the message body; any actor id in the payload is ignored. |
| EC-37 | Stale client view causes "impossible" action | Server validates against authoritative state; cancel of an already-closed order returns `ORDER_NOT_FOUND`/terminal status (idempotent). Client reconciles to the pushed open-order list. |
| EC-38 | Professor accidentally changes params mid-game | Setup params lock at session start (read-only after). Mid-game changes are blocked or routed through an audited, confirmed override that is itself a ledger event **[B]** with `actor_user_id` + reason, warning that it breaks comparability. **Matching-affecting config is additionally locked within an open window (INV-22).** |
| EC-39 | Cancel-and-replace churn DoS (no modify) | Open-order count never exceeds the cap, but the **command-throughput cap (V-RATE-THROUGHPUT / INV-27, Appendix C)** bounds place+cancel commands per student per window, preventing book-flicker/socket-spam DoS. |

## 7.4 Cross-cutting guarantees (summary)

1. **Exactly-once writes** — idempotent via `client_op_id` or deterministic lifecycle key **[B]**.
2. **No insolvency at fill** — escrow reserves at placement; resting orders always fully funded **[A]** (EC-08).
3. **No torn money** — every fill is one atomic two-legged transaction; conservation checked per event (EC-30; FR-3.7.5 inclusive of ADJUSTMENT/REVERSAL).
4. **Deterministic recovery** — snapshot ⊕ ordered replay of pure events with persisted RNG; logically-identical reconstruction after any crash (EC-29, EC-31).
5. **Server-authoritative time & identity** — phase windows and `participant_id` from the server, never the client (EC-12, EC-36).
6. **Clean analytics** — self-trades excluded, integer-cent money, fixed-watermark exports with CSV-injection guards (EC-09, EC-33).

---

# Appendix A — Phased Build Roadmap (MVP → Production)

## A.0 How to read this roadmap

Six phases (P0–P5), each with Goal, Scope, Deliverables, Effort, Exit criteria. Effort is developer-days for a small team (1 Node, 1 React, 0.5 Python). The sequencing rule: the **FSM + append-only ledger** must be trustworthy **before** the matching engine, which must emit ledger events **before** any analytics. Build and load-test the authoritative engine + ledger first; treat reconnection and concurrency as first-class.

**Dependency spine:**
```
Postgres schema (ledger + state)
  -> Game state machine (10 rounds; deterministic, server-authoritative)
  -> Append-only ledger writes (event-sourced, replayable)
  -> Matching engine (CDA, price-time priority, partial fills)
  -> WebSocket broadcast layer
  -> [Student/Professor SPA]  +  [Python analytics worker (read-only)]
```

## A.1 Phase 0 — Walking skeleton (MVP cut line)

**Goal:** Run one full 10-round session end-to-end (~30 students) with CDA trading — the smallest thing delivering the complete pedagogical loop (known FV/round, dividends, survival risk, trading window, liquidation).

**IN scope:** fixed defaults FSM (`Lobby → RoundStart → DividendPayout → SurvivalCheck → TradingOpen(120s) → … → Liquidation → GameOver`); **manual** phase progression; append-only ledger (canonical event types, integer cents); CDA matching (price-time priority, partial fills, in-memory book, cross → immediate `trade_fill` at resting price); student portal (code+name login, dashboard, place/cancel bid/ask, own history, simple ticker); professor portal (create, start, manual phase buttons, roster, round/phase display); Socket.IO broadcast; every state-changing action writes a ledger event in the same DB transaction.

**OUT (deferred):** broker mode, configurable-params UI, Python analytics bundle, Gini/RAD live charts, reconnection-grade resilience, auth hardening, 100-user scale, depth chart, polished CSV (basic raw dump only).

**Exit criteria:** professor runs all 10 rounds; dividends/survival/liquidation correct; two clients place crossing orders → immediate correctly-priced fill; replaying the ledger from `seq=0` reproduces final balances/holdings exactly; integer cents end-to-end (no float).

## A.2 Phase 1 — Robustness & recovery (production-trust foundation)

**Goal:** Survive refreshes, reconnects, and a server restart without losing/double-counting money/assets.

**Scope:** state recovery from snapshot+ledger on boot; reconnection (token-keyed sessions, full-state resync incl. window timer); idempotency + single-writer per-session command queue; atomic ledger event + state mutation in one transaction with monotonic `seq`; server-authoritative window timer (FR-2.4/2.10); edge-case order validation (reject over-cash/over-inventory at placement and match; cancel-vs-fill race deterministic; self-trade default `CANCEL_RESTING`); **INV-16 escrow gate before balance-mutating phases**; **window-close idempotency keys** (`winclose`/`cancel`).

**Exit criteria:** kill the Node process mid-window → restart restores balances/holdings/open orders exactly, session resumes; hard-refresh mid-window shows identical state ≤1 s; property/fuzz test over 10k randomized order/cancel sequences conserves cash + cups (only dividend/survival/liquidation/ADJUSTMENT/REVERSAL move totals) and final state == replay; no order drives cash/inventory negative under any interleaving.

## A.3 Phase 2 — Configurability & broker mode

**Goal:** Flexibility for varied class designs + the broker toggle (both sub-modes).

**Scope:** full configurable-params UI (Appendix C) stored in `SESSION_CREATED`; **broker mode** with both `BROKER_FROM_BOOK` and `BROKER_MANUAL_ENTRY` (FR-4.7/FR-6.5) — approved matches emit the same `trade_fill` shape (analytics mechanism-agnostic); matcher interface (`CdaMatcher`, `BrokerMatcher`) with identical event semantics; host controls (pause/resume, extend, force-close); REVERSAL/ADJUSTMENT corrections surface (FR-6.8); config-immutability-within-window (INV-22). *(Future `CallMatcher` noted only, not built; selection guarded.)*

**Exit criteria:** non-default-param sessions honored throughout; a full session runs in each broker sub-mode; every approved match writes a valid `trade_fill`; analytics/CSV cannot distinguish broker from CDA except `execution_mode`; mechanism is a creation-time choice, immutable mid-session.

## A.4 Phase 3 — Analytics & Python report worker

**Goal:** On-demand Python worker producing a publication-grade bundle; strictly downstream (reads the ledger only).

**Scope:** trigger (End Game / Generate Report → Render job → exit; no Python on the live path); computations (avg price vs **per-round FV series**, volume, amplitude/duration, RAD/RD, Gini + wealth distribution, depth snapshots, OLS regression) from ledger replay; FV calculator cross-checked against the Node engine; report bundle (PNG/SVG + CSV + XLSX + summary JSON with the FV series + provenance/`seq` watermark) to object storage with a download link; **`report` status table** (FR-7.3.6); client-side live charts (ticker, avg-price-vs-FV, depth) — parallelizable on the frontend.

**Exit criteria:** one click → downloadable bundle; avg-price-vs-FV chart demonstrates the bubble when present; Gini/RAD/RD match an independent notebook (1e-6 for Gini); worker runs then exits, zero live-latency impact; re-run yields byte-stable **metric values**.

## A.5 Phase 4 — Polish & scale to 100 concurrent students

**Goal:** Reliable, responsive UX for ≤100 students/session + multiple concurrent sessions.

**Scope:** load/concurrency validation; broadcast batching/throttling (coalesce `BOOK_DELTA` ≤10–20 Hz; depth-diff messages, not full-book resend — bounds NFR-PERF-9); multi-session isolation (per-session queues, memory budget); UX polish (responsive/mobile, latency indicators, phase/timer banners, fill animations, rejection toasts, accessible chart colors + text/table alternative); professor live dashboard; performance hardening (O(log n) book ops, backpressure, message size limits).

**Exit criteria:** 100 simulated students in one session meet the order→fill→broadcast p95 target on the live-session tier, no dropped fills, no negative balances; ≥3 concurrent sessions isolated; no memory growth over a full session.

## A.6 Phase 5 — Hardening: observability, security & operations

**Goal:** Production operability.

**Scope:** observability (structured logs, metrics, tracing on order→match→ledger→broadcast, dashboards + alerts incl. conservation/`seq`-gap); recovery operationalized (boot-replay verified in prod, health checks, graceful shutdown flushing the queue, replay-integrity job); security (**real host credentials** per FR-1.21, session-code entropy, order rate limiting, input validation, student scoping, CORS lockdown, secrets management); data lifecycle (**PII export/deletion per FR-6.9**, hardened CSV/ledger export, retention policy); ops runbook (recovery, deploy, rollback, incident).

**Exit criteria:** induced failures (DB blip, process kill, client flood) detected via alerts and recovered without data loss; a student cannot affect another's balance or impersonate the host; replay-integrity job passes on every completed session (no `seq` gaps; conservation holds).

## A.7 Phase summary & sequencing

| Phase | Theme | Depends on | Effort | Cut-line role |
|---|---|---|---|---|
| P0 | Walking skeleton (CDA loop) | — | ~6 wks | **MVP** — one classroom, full loop |
| P1 | Robustness & recovery | P0 | ~4 wks | Production-trust foundation |
| P2 | Config + broker mode | P0, P1 | ~4 wks | Flexibility + manual mechanism |
| P3 | Analytics + Python worker | P0–P2 (frozen schema) | ~5 wks | Pedagogical payoff (bubble proof) |
| P4 | Polish + scale to 100 | P1, P3 | ~4 wks | Classroom-grade UX & scale |
| P5 | Hardening (observability/security) | P1, P4 | ~4 wks | Production operations |

**Critical path:** P0 → P1 → (P2 ∥ start P3 frontend live-charts) → P3 → P4 → P5. Frontend live charts and Python scaffolding may begin once the `trade_fill`/ledger schema is frozen at end of P2.

## A.8 Risks & de-risking

| Risk | Why dangerous | De-risking |
|---|---|---|
| Concurrency correctness (#1) | Interleaved orders can double-spend or produce nondeterministic fills. | Single-writer per-session queue; build the engine + ledger first (P0–P1); fuzz-test conservation across 10k interleavings before any UI polish. |
| Reconnection / refresh (#2) | Constant drops/refresh on classroom devices; lost state = lost trust. | Token-keyed sessions; consistent-cut full resync; server-authoritative timer; test refresh/disconnect storms in P1. |
| Crash mid-session | A restart during a live class would destroy the game. | Event-sourced ledger + snapshot/replay (P1); prove via "kill mid-window, restart, state intact." |
| Schema churn breaking analytics | Late `trade_fill`/ledger changes break reports. | Freeze the canonical event schema (Appendix B) at end of P2 before building the worker. |
| Load at 100 users | Naive full-book rebroadcast melts the socket layer. | Broadcast throttling + depth-diff; 100-bot load rig (P4) gating release. |
| Money/float bugs | Floats silently corrupt balances. | Integer-cents everywhere; lint/test guard; conservation property tests. |
| Mechanism divergence (CDA vs broker) | Two paths could emit different event shapes. | Single `Matcher` interface; both emit identical `trade_fill`; parity test (P2). |

**Bottom line:** make the authoritative Node engine + append-only ledger provably correct under concurrency, reconnection, and crash in the first two phases; everything else is additive once the write path is trustworthy.

---

# Appendix B — Domain Dictionary (canonical names) **[normative]**

Every section and the schema use exactly these names; the engine maps to them. Where any historical draft differed, this table wins.

**Identity & sequencing**
| Concept | Canonical | Deprecated aliases (do not use) |
|---|---|---|
| Participant identity | `participant_id` | student_id, ownerId, studentId |
| Trade parties | `buyer_id` / `seller_id` (both = `participant_id`) | — |
| Client idempotency key | `client_op_id` | clientOrderId, idempotency_key (the latter is the *ledger row* dedupe key, distinct) |
| Host command idempotency | `command_id` | — |
| Global per-session sequence | `seq` (engine `sequenceNumber` == `seq`) | — |
| Order time-priority key | `priority_seq` (= `seq` at placement) | — |

**Phases (FSM)** — canonical: `Lobby`, `RoundStart`, `DividendPayout` (DB `dividend`), `SurvivalCheck` (DB `survival`), `TradingOpen` (DB `trading_open`), `TradingClosed` (DB `trading_closed`), `Liquidation`, `GameOver` (DB `game_over`; session_status `completed`/`aborted`), `Paused`. *(Deprecated: `settling`, `closed`, `pending`, `GAME_END`, `ENDED`.)*

**Canonical ledger event types**
| Concept | Canonical (financial) | Deprecated aliases |
|---|---|---|
| Endowment/grant | `grant_initial` | ENDOWMENT_GRANTED, initial_endowment |
| Dividend | `dividend_credit` | DIVIDEND_PAID |
| Destruction | `asset_destroyed` | survival_destroyed, SURVIVAL_RESOLVED |
| Trade fill | `trade_fill` | TRADE, TRADE_EXECUTED |
| Liquidation | `liquidation_credit` | LIQUIDATION_PAID, liquidation_payout, LIQUIDATION |
| Correction (negate) | `reversal` | — |
| Correction (balanced) | `adjustment` | — |

| Concept | Canonical (operational) | Deprecated aliases |
|---|---|---|
| Order accepted/rested | `order_accepted` | ORDER_PLACED, order_placed |
| Order rejected | `order_rejected` | — |
| Order cancelled | `order_cancelled` | — |
| Escrow reserve/release | `escrow_reserved` / `escrow_released` | cash_reserved/cash_released |
| Window open/close | `window_opened` / `window_closed` | TRADING_CLOSED |
| Survival summary | `survival_rolled` | ASSET_SURVIVED, survival_survived |
| Phase/round markers | `phase_entered`, `round_started`, `game_started` | PHASE_CHANGED |
| Mechanism switch | `mechanism_switched` | — |
| Host control | `host_command` | — |
| Final ranking | `leaderboard_computed` | — |
| Terminal | `game_over` / `game_aborted` | session_completed |

**Streams:** *financial* events (balanced legs, in conservation sums) = `grant_initial, dividend_credit, asset_destroyed, trade_fill, liquidation_credit, reversal, adjustment`. All others are *operational* (no conservation sums). Both share one gap-free per-session `seq` (INV-21).

**Asset term:** "cup" = "asset" = one unit; ledger account suffix `:CUPS`; schema column `quantity`/`asset_count`.

**Canonical serialization (for "deterministic replay"):** "logically identical" = identical `(participant_id → cash, inventory, reserved)` maps, identical open-order set ordered by `(side, price, priority_seq)`, and identical `seq`-ordered financial-event sequence. JSON byte-equality is NOT required (timestamps/iteration order excluded).

---

# Appendix C — Tunable Parameters & Defaults **[normative]**

Single source of every default and cap. Professor-tunable values MUST NOT be set to anything that violates a P0 invariant.

**Game economics**
| Param | Default | Range |
|---|---|---|
| `total_rounds` | 10 | 1–50 |
| `initial_cash_cents` | 2000 | ≥0 |
| `initial_assets` | 4 | 0–1000 |
| `dividend_cents` | 100 | ≥0 |
| `survival_die_sides` | 6 | 2–100 |
| `survival_destroy_faces` | 1 | 0–`survival_die_sides` |
| `liquidation_cents` | 600 | ≥0 |
| `trading_window_seconds` | 120 | 10–900 |

**Market mechanics**
| Param | Default | Notes |
|---|---|---|
| `matching_mode` | `cda` | `cda`/`broker`; `call_market` not selectable (OOS-7) |
| `broker_submode` | `from_book` | `from_book`/`manual_entry` |
| `dice_mode` | `auto` | `auto`/`manual` |
| `tick_size_cents` | 1 | min price increment |
| `min_price_cents` | 1 | order price band floor |
| `max_price_cents` | 2000 | band ceiling (~3.3× liquidation) |
| `max_order_qty` | 1000 | per-order qty cap (anti-fat-finger) |
| `self_match_policy` | `cancel_resting` | resolves the prior SKIP/CANCEL/reject conflict |
| `order_carryover_policy` | `cancel` | open orders cancelled at window close |
| `price_deviation_confirm_pct` | 50 | client confirmation threshold |

**Limits, rate & resilience** *(single authoritative set — supersedes any conflicting per-section numbers)*
| Param | Default | Notes |
|---|---|---|
| `open_order_cap` (per student/window) | 20 | resting-order count cap |
| `command_throughput_cap` (per student) | 10 actions/s (burst bucket ~20) | place+cancel throughput (INV-27) |
| `join_rate_limit` (per IP/code) | 10 joins/min | anti-brute-force |
| `disconnect_policy` | `keep` | `keep`/`cancel_on_disconnect` |
| `disconnect_grace_seconds` | 90 | order retention / reconnect grace |
| `snapshot_cadence` | every phase transition + 30 s during trading | FR-2.7 |
| `time_sync_interval` | 20 s during `TradingOpen` | FR-2.10 |
| `capacity` | 100 | max 100 |

**Session code:** 6 uppercase chars; alphabet excludes `I, O, L, 1, 0, U`; regex `^[A-HJ-KM-NP-TV-Z2-9]{6}$`.

**Note:** all of these are stored on `game_session` (or `config_json` where typed columns are not warranted) and validated server-side (FR-6.2.16); they are frozen at session start (FR-6.2.15), and matching-affecting values are additionally locked within an open window (INV-22).

---

*End of Draft v0.1 — foundation for the production PRD.*
