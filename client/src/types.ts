// Wire protocol — mirrors server/src/types.ts (kept small + duplicated to avoid
// cross-package build coupling for the Phase 0 skeleton).

export type Phase =
  | "Lobby"
  | "RoundStart"
  | "DividendPayout"
  | "SurvivalCheck"
  | "PreTrading"
  | "TradingOpen"
  | "TradingClosed"
  | "Liquidation"
  | "GameOver";

export type Side = "bid" | "ask";
export type OrderStatus = "open" | "partial" | "filled" | "cancelled";
export type Mechanism = "cda" | "broker";
export type BrokerSubmode = "from_book" | "manual_entry";

export interface GameConfig {
  totalRounds: number;
  initialCashCents: number;
  initialAssets: number;
  dividendCents: number;
  survivalDieSides: number;
  survivalDestroyFaces: number;
  liquidationCents: number;
  tradingWindowSeconds: number;
  preTradingSeconds: number;
  mechanism: Mechanism;
  brokerSubmode: BrokerSubmode;
}

export interface PublicState {
  code: string;
  phase: Phase;
  round: number;
  totalRounds: number;
  tradingEndsAt: number | null;
  tradingStartsAt: number | null;
  serverNow: number;
  fundamentalValueCents: number;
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
  bids: PriceLevel[];
  asks: PriceLevel[];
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

export interface ParticipantView {
  id: string;
  name: string;
  cashCents: number;
  cashReservedCents: number;
  cashAvailableCents: number;
  assets: number;
  assetsReserved: number;
  assetsAvailable: number;
  portfolioAtFvCents: number;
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
  volume: number;
  vwapCents: number | null;
  fundamentalValueCents: number;
}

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
  bids: BrokerOrderView[];
  asks: BrokerOrderView[];
}

export interface PlaceResult {
  ok: boolean;
  orderId?: string;
  error?: string;
  filledQty?: number;
}

export interface CommandResult {
  ok: boolean;
  error?: string;
}

export type HostCommandType =
  | "startGame"
  | "payDividend"
  | "runSurvival"
  | "openTrading"
  | "closeTrading"
  | "nextRound"
  | "liquidate"
  | "endGame";

// Persisted to localStorage so a refresh reconnects.
export type SessionDescriptor =
  | { role: "student"; code: string; token: string; participantId: string; name: string }
  | { role: "host"; code: string; hostToken: string };
