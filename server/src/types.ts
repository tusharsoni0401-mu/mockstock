// ---------------------------------------------------------------------------
// MockStock domain types (Phase 0). All money is INTEGER CENTS — never floats.
// Canonical names follow Appendix B of the PRD.
// ---------------------------------------------------------------------------

export type Phase =
  | "Lobby"
  | "RoundStart"
  | "DividendPayout"
  | "SurvivalCheck"
  | "PreTrading" // synchronized "get ready" countdown before the bidding window opens
  | "TradingOpen"
  | "TradingClosed"
  | "Liquidation"
  | "GameOver";

export type Side = "bid" | "ask";

export type OrderStatus = "open" | "partial" | "filled" | "cancelled";

/** Matching mechanism (FR-4.0.1). CALL_MARKET is out of scope (OOS-7). */
export type Mechanism = "cda" | "broker";
/** Broker sub-mode (FR-4.7.2). */
export type BrokerSubmode = "from_book" | "manual_entry";

export interface GameConfig {
  totalRounds: number;
  initialCashCents: number;
  initialAssets: number;
  dividendCents: number;
  /** Number of faces on the survival die (default 6). */
  survivalDieSides: number;
  /** Faces 1..survivalDestroyFaces destroy the asset (default 1 => only a "1" destroys). */
  survivalDestroyFaces: number;
  liquidationCents: number;
  tradingWindowSeconds: number;
  /** Synchronized pre-bidding "get ready" countdown (seconds). 0 disables it. */
  preTradingSeconds: number;
  /** Default CDA (auto-match); BROKER means the host approves/enters every trade. */
  mechanism: Mechanism;
  /** Only meaningful when mechanism === "broker". */
  brokerSubmode: BrokerSubmode;
}

export interface Order {
  id: string;
  participantId: string;
  side: Side;
  priceCents: number;
  quantity: number; // original quantity
  remaining: number; // unfilled quantity
  prioritySeq: number; // monotonic placement order => time priority
  status: OrderStatus;
  createdAt: number;
}

export interface Trade {
  id: string;
  seq: number;
  buyerId: string;
  sellerId: string;
  priceCents: number;
  quantity: number;
  round: number;
  ts: number;
}

/**
 * A participant's authoritative engine-internal state. Identity is bound to `id`;
 * resume tokens are stateless (see engine/tokens.ts) and intentionally NOT stored
 * here. `connected` is socket presence only and is never persisted.
 */
export interface Participant {
  id: string;
  name: string;
  connected: boolean;
  cashCents: number; // total settled cash
  cashReservedCents: number; // escrow held by open bids
  assets: number; // total asset units
  assetsReserved: number; // escrow held by open asks
  orders: Map<string, Order>;
}

export type LedgerEventType =
  // lifecycle / operational
  | "game_started"
  | "round_started"
  | "phase_entered"
  | "window_arming"
  | "window_opened"
  | "window_closed"
  | "order_accepted"
  | "order_rejected"
  | "order_cancelled"
  | "escrow_reserved"
  | "escrow_released"
  | "survival_rolled"
  | "game_over"
  // financial (these change total cash / total assets => used by replay)
  | "grant_initial"
  | "dividend_credit"
  | "asset_destroyed"
  | "trade_fill"
  | "liquidation_credit";

export interface LedgerEvent {
  seq: number; // gap-free, monotonic, per session
  type: LedgerEventType;
  ts: number;
  round: number;
  phase: Phase;
  data: Record<string, unknown>;
}

/** Financial events fold into balances during replay (see replay.ts). */
export const FINANCIAL_EVENTS: ReadonlySet<LedgerEventType> = new Set([
  "grant_initial",
  "dividend_credit",
  "asset_destroyed",
  "trade_fill",
  "liquidation_credit",
]);

/**
 * A self-contained engine snapshot (FR-2.7). Written at every phase transition
 * and periodically during TradingOpen, it is restorable standalone and combined
 * with the ledger tail (events with seq > asOfSeq). `asOfSeq = nextSeq - 1`.
 */
export interface SnapshotJson {
  phase: Phase;
  round: number;
  tradingStartsAt: number | null;
  tradingEndsAt: number | null;
  nextSeq: number;
  nextOrderSeq: number;
  lastTradePriceCents: number | null;
  participants: Array<{
    id: string;
    name: string;
    cashCents: number;
    cashReservedCents: number;
    assets: number;
    assetsReserved: number;
  }>;
  openOrders: Order[]; // resting open/partial orders, with remaining + prioritySeq
  trades: Trade[];
}

/**
 * The full engine state reconstructed from the ledger by the recovery reducer
 * (engine/recover.ts). GameSession.adoptRecoveredState() copies these into its
 * private fields to resume a session after a restart/crash.
 */
export interface RecoveredState {
  phase: Phase;
  round: number;
  tradingStartsAt: number | null;
  tradingEndsAt: number | null;
  participants: Map<string, Participant>;
  bids: Order[]; // resting buy orders, in acceptance order
  asks: Order[]; // resting sell orders, in acceptance order
  ledger: LedgerEvent[];
  nextSeq: number;
  nextOrderSeq: number;
  trades: Trade[];
  lastTradePriceCents: number | null;
}

// ----- Wire/view shapes (sent to clients) ---------------------------------

export interface PublicState {
  code: string;
  phase: Phase;
  round: number; // 0 in lobby
  totalRounds: number;
  tradingEndsAt: number | null; // epoch ms while TradingOpen, else null
  tradingStartsAt: number | null; // epoch ms while PreTrading (the synced open moment), else null
  serverNow: number;
  fundamentalValueCents: number; // FV reference for the current round
  lastTradePriceCents: number | null;
  participantCount: number;
  config: GameConfig;
}

export interface PriceLevel {
  priceCents: number;
  quantity: number;
  orders: number;
}

export interface BookView {
  bids: PriceLevel[]; // sorted best (highest) first
  asks: PriceLevel[]; // sorted best (lowest) first
}

export interface OrderView {
  id: string;
  side: Side;
  priceCents: number;
  quantity: number;
  remaining: number;
  status: OrderStatus;
  createdAt: number;
}

/** A single resting order with owner attribution — host-only (broker dashboard). */
export interface BrokerOrderView {
  id: string;
  participantId: string;
  participantName: string;
  side: Side;
  priceCents: number;
  remaining: number;
  createdAt: number;
}

export interface BrokerState {
  mechanism: Mechanism;
  brokerSubmode: BrokerSubmode;
  bids: BrokerOrderView[]; // resting, best (highest) first
  asks: BrokerOrderView[]; // resting, best (lowest) first
}

export interface ParticipantView {
  id: string;
  name: string;
  cashCents: number;
  cashReservedCents: number;
  cashAvailableCents: number;
  assets: number;
  assetsReserved: number;
  assetsAvailable: number;
  /** cash + assets valued at the fundamental value ($6 by default). */
  portfolioAtFvCents: number;
  /** cash + assets valued at the last trade price (falls back to FV). */
  portfolioAtLastCents: number;
  openOrders: OrderView[];
}

export interface RosterEntry {
  id: string;
  name: string;
  connected: boolean;
  cashCents: number;
  assets: number;
  portfolioAtFvCents: number;
  portfolioAtLastCents: number;
}

export interface TickerEntry {
  priceCents: number;
  quantity: number;
  round: number;
  ts: number;
}

export interface RoundStat {
  round: number;
  volume: number; // units traded
  vwapCents: number | null; // volume-weighted avg trade price
  fundamentalValueCents: number;
}
