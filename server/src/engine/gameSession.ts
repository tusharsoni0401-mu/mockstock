import { EventEmitter } from "node:events";
import {
  type BookView,
  type BrokerState,
  type GameConfig,
  type LedgerEvent,
  type LedgerEventType,
  type Order,
  type OrderView,
  type Participant,
  type ParticipantView,
  type Phase,
  type PriceLevel,
  type PublicState,
  type RecoveredState,
  type RosterEntry,
  type RoundStat,
  type Side,
  type SnapshotJson,
  type TickerEntry,
  type Trade,
} from "../types";
import { MAX_ORDER_QTY, MAX_PRICE_CENTS, MIN_PRICE_CENTS } from "../config";
import { generateId, rollDie } from "./ids";
import { mintToken, verifyToken } from "./tokens";
import { fvAtStartOfRoundCents, referenceFvCents } from "./fundamentalValue";
import type { LedgerStore } from "../persistence/ledgerStore";

export interface PlaceResult {
  ok: boolean;
  orderId?: string;
  error?: string;
  filledQty?: number;
}

const TICKER_LIMIT = 250;
const SNAPSHOT_INTERVAL_MS = 30_000; // FR-2.7: periodic snapshot during TradingOpen

/**
 * One authoritative game session. Node's single-threaded event loop serializes
 * every command and order for this session, so all mutations below are atomic
 * with respect to each other — no interleaving, hence no double-spend window.
 *
 * Emits (consumed by the socket layer):
 *   "state"            -> PublicState changed
 *   "book"             -> order book changed
 *   "trade" (Trade)    -> a fill occurred
 *   "participant" (id) -> that participant's private view changed
 *   "roster"           -> roster changed (host view)
 */
export class GameSession extends EventEmitter {
  readonly code: string;
  readonly config: GameConfig;
  readonly hostToken: string;
  readonly createdAt: number;

  private phase: Phase = "Lobby";
  private round = 0;
  private tradingEndsAt: number | null = null;
  private tradingStartsAt: number | null = null;
  private windowTimer: NodeJS.Timeout | null = null;
  private preTimer: NodeJS.Timeout | null = null;
  private snapshotTimer: NodeJS.Timeout | null = null;

  private participants = new Map<string, Participant>();

  private bids: Order[] = []; // resting buy orders
  private asks: Order[] = []; // resting sell orders

  private ledger: LedgerEvent[] = [];
  private nextSeq = 0;
  private nextOrderSeq = 0;

  private trades: Trade[] = [];
  private lastTradePriceCents: number | null = null;

  /**
   * Optional durable store (write-behind). When present, every appended event is
   * also handed to the store for durable persistence; the engine itself stays the
   * synchronous in-memory authority. Omitted in direct-construction unit scripts.
   */
  private readonly store?: LedgerStore;

  constructor(code: string, config: GameConfig, hostToken: string, store?: LedgerStore, createdAt?: number) {
    super();
    this.code = code;
    this.config = config;
    this.hostToken = hostToken;
    this.createdAt = createdAt ?? Date.now();
    this.store = store;
  }

  /**
   * Replace this session's in-memory state with state reconstructed from the
   * ledger (engine/recover.ts). Used only at boot recovery, before the session
   * is wired to sockets — it assigns the rebuilt projection directly and does NOT
   * re-append to the store (those events are already durable). Timers are re-armed
   * separately by the recovery caller (FR-2.8).
   */
  adoptRecoveredState(s: RecoveredState): void {
    this.phase = s.phase;
    this.round = s.round;
    this.tradingStartsAt = s.tradingStartsAt;
    this.tradingEndsAt = s.tradingEndsAt;
    this.participants = s.participants;
    this.bids = s.bids;
    this.asks = s.asks;
    this.ledger = s.ledger;
    this.nextSeq = s.nextSeq;
    this.nextOrderSeq = s.nextOrderSeq;
    this.trades = s.trades;
    this.lastTradePriceCents = s.lastTradePriceCents;
  }

  // ---- ledger ------------------------------------------------------------

  private append(type: LedgerEventType, data: Record<string, unknown>): LedgerEvent {
    const evt: LedgerEvent = {
      seq: this.nextSeq++,
      type,
      ts: Date.now(),
      round: this.round,
      phase: this.phase,
      data,
    };
    this.ledger.push(evt);
    // Write-behind durability: hand the event to the durable store (non-blocking).
    // The in-memory mutation above has already committed; the store flushes in
    // seq order on its own schedule, so a command never waits on or fails from I/O.
    this.store?.appendEvents(this.code, [evt]);
    return evt;
  }

  getLedger(): readonly LedgerEvent[] {
    return this.ledger;
  }

  /**
   * Write a self-contained snapshot (FR-2.7) to the durable store. Best-effort:
   * correctness comes from the ledger, so a snapshot write must never throw into
   * a command — it only bounds recovery time. No-op when there is no store.
   */
  snapshot(): void {
    if (!this.store) return;
    try {
      const openOrders: Order[] = [...this.bids, ...this.asks].filter(
        (o) => o.status === "open" || o.status === "partial",
      );
      const stateJson: SnapshotJson = {
        phase: this.phase,
        round: this.round,
        tradingStartsAt: this.tradingStartsAt,
        tradingEndsAt: this.tradingEndsAt,
        nextSeq: this.nextSeq,
        nextOrderSeq: this.nextOrderSeq,
        lastTradePriceCents: this.lastTradePriceCents,
        participants: [...this.participants.values()].map((p) => ({
          id: p.id,
          name: p.name,
          cashCents: p.cashCents,
          cashReservedCents: p.cashReservedCents,
          assets: p.assets,
          assetsReserved: p.assetsReserved,
        })),
        openOrders: openOrders.map((o) => ({ ...o })),
        trades: [...this.trades],
      };
      this.store.putSnapshot({
        code: this.code,
        asOfSeq: this.nextSeq - 1,
        round: this.round,
        phase: this.phase,
        stateJson,
        createdAt: Date.now(),
      });
    } catch (err) {
      console.error(`[snapshot] failed for ${this.code}:`, err);
    }
  }

  // ---- participants ------------------------------------------------------

  /** New join. Allowed only in the Lobby; grants the initial endowment. */
  addParticipant(name: string): { view: ParticipantView; token: string } {
    if (this.phase !== "Lobby") {
      throw new GameError("Session has already started — cannot join.");
    }
    const trimmed = name.trim();
    if (!trimmed) throw new GameError("Name is required.");
    if (trimmed.length > 40) throw new GameError("Name is too long.");

    const id = generateId();
    const p: Participant = {
      id,
      name: trimmed,
      connected: false,
      cashCents: this.config.initialCashCents,
      cashReservedCents: 0,
      assets: this.config.initialAssets,
      assetsReserved: 0,
      orders: new Map(),
    };
    this.participants.set(id, p);
    // Stateless signed token (no server-side storage) — survives a restart and is
    // re-resolvable after recovery rebuilds `participants` from the ledger.
    const token = mintToken({ pid: id, sid: this.code, role: "student", iat: Date.now() });
    this.append("grant_initial", {
      participantId: id,
      name: trimmed,
      cashCents: this.config.initialCashCents,
      assets: this.config.initialAssets,
    });
    this.emit("roster");
    this.emit("state");
    return { view: this.viewOf(p), token };
  }

  /** Resolve a stateless resume token to a participant id, or undefined if invalid. */
  participantIdForToken(token: string): string | undefined {
    const payload = verifyToken(token);
    if (!payload || payload.role !== "student" || payload.sid !== this.code) return undefined;
    return this.participants.has(payload.pid) ? payload.pid : undefined;
  }

  hasParticipant(id: string): boolean {
    return this.participants.has(id);
  }

  setConnected(id: string, connected: boolean): void {
    const p = this.participants.get(id);
    if (!p) return;
    p.connected = connected;
    this.emit("roster");
  }

  // ---- views -------------------------------------------------------------

  get currentFvCents(): number {
    return this.round <= 0
      ? fvAtStartOfRoundCents(1, this.config)
      : referenceFvCents(this.round, this.config);
  }

  getPublicState(): PublicState {
    return {
      code: this.code,
      phase: this.phase,
      round: this.round,
      totalRounds: this.config.totalRounds,
      tradingEndsAt: this.tradingEndsAt,
      tradingStartsAt: this.tradingStartsAt,
      serverNow: Date.now(),
      fundamentalValueCents: this.currentFvCents,
      lastTradePriceCents: this.lastTradePriceCents,
      participantCount: this.participants.size,
      config: this.config,
    };
  }

  private orderView(o: Order): OrderView {
    return {
      id: o.id,
      side: o.side,
      priceCents: o.priceCents,
      quantity: o.quantity,
      remaining: o.remaining,
      status: o.status,
      createdAt: o.createdAt,
    };
  }

  private viewOf(p: Participant): ParticipantView {
    const fv = this.currentFvCents;
    const markPrice = this.lastTradePriceCents ?? fv;
    const openOrders = [...p.orders.values()]
      .filter((o) => o.status === "open" || o.status === "partial")
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((o) => this.orderView(o));
    return {
      id: p.id,
      name: p.name,
      cashCents: p.cashCents,
      cashReservedCents: p.cashReservedCents,
      cashAvailableCents: p.cashCents - p.cashReservedCents,
      assets: p.assets,
      assetsReserved: p.assetsReserved,
      assetsAvailable: p.assets - p.assetsReserved,
      portfolioAtFvCents: p.cashCents + p.assets * fv,
      portfolioAtLastCents: p.cashCents + p.assets * markPrice,
      openOrders,
    };
  }

  getParticipantView(id: string): ParticipantView | null {
    const p = this.participants.get(id);
    return p ? this.viewOf(p) : null;
  }

  getRoster(): RosterEntry[] {
    const fv = this.currentFvCents;
    const markPrice = this.lastTradePriceCents ?? fv;
    return [...this.participants.values()]
      .map((p) => ({
        id: p.id,
        name: p.name,
        connected: p.connected,
        cashCents: p.cashCents,
        assets: p.assets,
        portfolioAtFvCents: p.cashCents + p.assets * fv,
        portfolioAtLastCents: p.cashCents + p.assets * markPrice,
      }))
      .sort((a, b) => b.portfolioAtFvCents - a.portfolioAtFvCents);
  }

  getBook(): BookView {
    return {
      bids: aggregate(this.bids, "bid"),
      asks: aggregate(this.asks, "ask"),
    };
  }

  getRecentTrades(limit = 100): TickerEntry[] {
    return this.trades.slice(-limit).map((t) => ({
      priceCents: t.priceCents,
      quantity: t.quantity,
      round: t.round,
      ts: t.ts,
    }));
  }

  getRoundStats(): RoundStat[] {
    const byRound = new Map<number, { vol: number; notional: number }>();
    for (const t of this.trades) {
      const agg = byRound.get(t.round) ?? { vol: 0, notional: 0 };
      agg.vol += t.quantity;
      agg.notional += t.priceCents * t.quantity;
      byRound.set(t.round, agg);
    }
    const maxRound = Math.max(this.round, ...[...byRound.keys()], 0);
    const out: RoundStat[] = [];
    for (let r = 1; r <= maxRound; r++) {
      const agg = byRound.get(r);
      out.push({
        round: r,
        volume: agg?.vol ?? 0,
        vwapCents: agg && agg.vol > 0 ? Math.round(agg.notional / agg.vol) : null,
        fundamentalValueCents: referenceFvCents(r, this.config),
      });
    }
    return out;
  }

  // ---- host commands (state machine) ------------------------------------

  startGame(): void {
    this.requirePhase("Lobby", "start the game");
    if (this.participants.size === 0) {
      throw new GameError("Add at least one participant before starting.");
    }
    this.round = 1;
    this.setPhase("RoundStart");
    this.append("game_started", { totalRounds: this.config.totalRounds });
    this.append("round_started", { round: 1 });
    this.emit("state");
  }

  payDividend(): void {
    this.requirePhase("RoundStart", "pay the dividend");
    const dividend = this.config.dividendCents;
    for (const p of this.participants.values()) {
      if (p.assets > 0) {
        const amount = dividend * p.assets;
        p.cashCents += amount;
        this.append("dividend_credit", {
          participantId: p.id,
          amount,
          perAsset: dividend,
          assets: p.assets,
        });
        this.emit("participant", p.id);
      }
    }
    this.setPhase("DividendPayout");
    this.emit("roster");
    this.emit("state");
  }

  runSurvival(): void {
    this.requirePhase("DividendPayout", "run the survival check");
    const sides = this.config.survivalDieSides;
    const destroyFaces = this.config.survivalDestroyFaces;
    for (const p of this.participants.values()) {
      if (p.assets <= 0) continue;
      const rolls: number[] = [];
      let destroyed = 0;
      for (let i = 0; i < p.assets; i++) {
        const r = rollDie(sides);
        rolls.push(r);
        if (r <= destroyFaces) destroyed++;
      }
      this.append("survival_rolled", {
        participantId: p.id,
        rolls,
        destroyed,
        before: p.assets,
      });
      if (destroyed > 0) {
        p.assets -= destroyed;
        this.append("asset_destroyed", { participantId: p.id, count: destroyed });
        this.emit("participant", p.id);
      }
    }
    this.setPhase("SurvivalCheck");
    this.emit("roster");
    this.emit("state");
  }

  openTrading(): void {
    this.requirePhase("SurvivalCheck", "open trading");
    const pre = this.config.preTradingSeconds;
    if (pre > 0) {
      // Synced "get ready" countdown: broadcast one absolute open-time so every
      // client (laggy or not) counts down to the SAME moment, then the server
      // itself opens the window. Orders are still rejected until TradingOpen.
      this.setPhase("PreTrading");
      this.tradingStartsAt = Date.now() + pre * 1000;
      this.tradingEndsAt = null;
      this.append("window_arming", { round: this.round, preSeconds: pre, opensAt: this.tradingStartsAt });
      if (this.preTimer) clearTimeout(this.preTimer);
      this.preTimer = setTimeout(() => this.beginTrading(), pre * 1000);
      this.emit("state");
    } else {
      this.beginTrading();
    }
  }

  /** Actually open the bidding window (from PreTrading, or directly when no countdown). */
  private beginTrading(): void {
    if (this.preTimer) {
      clearTimeout(this.preTimer);
      this.preTimer = null;
    }
    this.tradingStartsAt = null;
    this.setPhase("TradingOpen");
    this.tradingEndsAt = Date.now() + this.config.tradingWindowSeconds * 1000;
    this.append("window_opened", {
      round: this.round,
      durationSeconds: this.config.tradingWindowSeconds,
      endsAt: this.tradingEndsAt, // authoritative deadline (recovery reads this exactly)
    });
    if (this.windowTimer) clearTimeout(this.windowTimer);
    this.windowTimer = setTimeout(
      () => this.closeTrading("timer"),
      this.config.tradingWindowSeconds * 1000,
    );
    this.startSnapshotTimer(); // FR-2.7: periodic snapshots while trading is open
    this.emit("state");
  }

  closeTrading(reason: "host" | "timer" = "host"): void {
    if (this.phase !== "TradingOpen") {
      if (reason === "timer") return; // stale timer; ignore
      throw new GameError("Trading is not open.");
    }
    if (this.windowTimer) {
      clearTimeout(this.windowTimer);
      this.windowTimer = null;
    }
    this.stopSnapshotTimer();
    this.tradingEndsAt = null;
    // Cancel every resting order and release its escrow (order_carryover = cancel).
    // Track owners so each gets a refreshed private view (cleared open orders +
    // released reservation) — otherwise their UI keeps showing stale "open" orders.
    const affected = new Set<string>();
    for (const o of [...this.bids, ...this.asks]) {
      affected.add(o.participantId);
      this.cancelOrderInternal(o, "window_closed");
    }
    this.append("window_closed", { round: this.round, reason });
    this.setPhase("TradingClosed");
    for (const id of affected) this.emit("participant", id);
    this.emit("book");
    this.emit("roster");
    this.emit("state");
  }

  nextRound(): void {
    this.requirePhase("TradingClosed", "advance to the next round");
    if (this.round >= this.config.totalRounds) {
      throw new GameError("Final round complete — liquidate instead.");
    }
    this.round += 1;
    this.setPhase("RoundStart");
    this.append("round_started", { round: this.round });
    this.emit("state");
  }

  liquidate(): void {
    this.requirePhase("TradingClosed", "liquidate");
    const L = this.config.liquidationCents;
    for (const p of this.participants.values()) {
      if (p.assets > 0) {
        const amount = L * p.assets;
        const assetsLiquidated = p.assets;
        p.cashCents += amount;
        p.assets = 0;
        this.append("liquidation_credit", {
          participantId: p.id,
          amount,
          perAsset: L,
          assetsLiquidated,
        });
        this.emit("participant", p.id);
      }
    }
    this.setPhase("Liquidation");
    this.emit("roster");
    this.emit("state");
  }

  endGame(): void {
    if (this.phase === "GameOver") return;
    if (this.phase === "TradingOpen") this.closeTrading("host");
    if (this.windowTimer) {
      clearTimeout(this.windowTimer);
      this.windowTimer = null;
    }
    if (this.preTimer) {
      clearTimeout(this.preTimer);
      this.preTimer = null;
    }
    this.stopSnapshotTimer();
    this.tradingStartsAt = null;
    this.tradingEndsAt = null;
    this.setPhase("GameOver");
    this.append("game_over", {});
    this.emit("state");
  }

  /**
   * After boot recovery rebuilds state, re-arm wall-clock timers from durable
   * absolute deadlines (FR-2.8). In-process setTimeouts don't survive a restart,
   * so PreTrading/TradingOpen windows are resumed (or auto-closed) here.
   */
  resumeAfterRecovery(): void {
    const now = Date.now();
    if (this.phase === "TradingOpen") {
      if (this.tradingEndsAt !== null && now < this.tradingEndsAt) {
        // Window still open: resume the countdown to the SAME deadline.
        if (this.windowTimer) clearTimeout(this.windowTimer);
        this.windowTimer = setTimeout(() => this.closeTrading("timer"), this.tradingEndsAt - now);
        this.startSnapshotTimer();
      } else {
        // Deadline already passed during downtime → close the window now.
        this.closeTrading("timer");
      }
    } else if (this.phase === "PreTrading") {
      if (this.tradingStartsAt !== null && now < this.tradingStartsAt) {
        if (this.preTimer) clearTimeout(this.preTimer);
        this.preTimer = setTimeout(() => this.beginTrading(), this.tradingStartsAt - now);
      } else {
        this.beginTrading();
      }
    }
  }

  private setPhase(p: Phase): void {
    this.phase = p;
    this.append("phase_entered", { phase: p, round: this.round });
    // FR-2.7: snapshot at every phase transition (best-effort; tail recovery fills
    // in any same-command appends that follow this one).
    this.snapshot();
  }

  private startSnapshotTimer(): void {
    this.stopSnapshotTimer();
    if (!this.store) return; // no durable target → no periodic snapshots
    this.snapshotTimer = setInterval(() => this.snapshot(), SNAPSHOT_INTERVAL_MS);
  }

  private stopSnapshotTimer(): void {
    if (this.snapshotTimer) {
      clearInterval(this.snapshotTimer);
      this.snapshotTimer = null;
    }
  }

  private requirePhase(expected: Phase, action: string): void {
    if (this.phase !== expected) {
      throw new GameError(
        `Cannot ${action} while in phase "${this.phase}" (need "${expected}").`,
      );
    }
  }

  // ---- trading: orders & matching ---------------------------------------

  placeOrder(participantId: string, side: Side, priceCents: number, quantity: number): PlaceResult {
    const p = this.participants.get(participantId);
    if (!p) return { ok: false, error: "Unknown participant." };
    if (this.phase !== "TradingOpen") return { ok: false, error: "Trading window is not open." };
    if (this.config.mechanism === "broker" && this.config.brokerSubmode === "manual_entry") {
      // FR-4.7.2: in manual-entry broker mode students do not place book orders.
      return { ok: false, error: "Broker mode — the professor enters all trades." };
    }

    if (side !== "bid" && side !== "ask") return { ok: false, error: "Invalid side." };
    if (!Number.isInteger(quantity) || quantity < 1)
      return { ok: false, error: "Quantity must be a whole number ≥ 1." };
    if (quantity > MAX_ORDER_QTY) return { ok: false, error: `Quantity exceeds ${MAX_ORDER_QTY}.` };
    if (!Number.isInteger(priceCents) || priceCents < MIN_PRICE_CENTS)
      return { ok: false, error: "Price must be a whole number of cents ≥ 1." };
    if (priceCents > MAX_PRICE_CENTS)
      return { ok: false, error: `Price exceeds the ${MAX_PRICE_CENTS}¢ ceiling.` };

    // Escrow: reserve resources at placement so a resting order is always funded.
    if (side === "bid") {
      const cost = priceCents * quantity;
      const available = p.cashCents - p.cashReservedCents;
      if (cost > available) {
        this.append("order_rejected", { participantId, side, priceCents, quantity, reason: "insufficient_funds" });
        return { ok: false, error: "Insufficient available cash for this bid." };
      }
      p.cashReservedCents += cost;
    } else {
      const available = p.assets - p.assetsReserved;
      if (quantity > available) {
        this.append("order_rejected", { participantId, side, priceCents, quantity, reason: "insufficient_assets" });
        return { ok: false, error: "Insufficient available assets for this ask." };
      }
      p.assetsReserved += quantity;
    }

    const order: Order = {
      id: generateId(),
      participantId,
      side,
      priceCents,
      quantity,
      remaining: quantity,
      prioritySeq: this.nextOrderSeq++,
      status: "open",
      createdAt: Date.now(),
    };
    p.orders.set(order.id, order);
    (side === "bid" ? this.bids : this.asks).push(order);
    this.append("order_accepted", {
      orderId: order.id,
      participantId,
      side,
      priceCents,
      quantity,
      prioritySeq: order.prioritySeq,
      createdAt: order.createdAt,
    });
    this.append("escrow_reserved", {
      orderId: order.id,
      participantId,
      kind: side === "bid" ? "cash" : "assets",
      amount: side === "bid" ? priceCents * quantity : quantity,
    });

    // CDA auto-matches on placement; BROKER (from_book) leaves the order resting
    // for the host to confirm (FR-4.7.2). A crossed/locked book is expected here.
    if (this.config.mechanism === "cda") {
      this.matchIncoming(order);
      // If fully filled, drop it from the resting book.
      if (order.remaining === 0) {
        order.status = "filled";
        this.removeResting(order);
      }
    }

    this.emit("participant", participantId);
    this.emit("book");
    this.emit("roster");
    return { ok: true, orderId: order.id, filledQty: order.quantity - order.remaining };
  }

  private matchIncoming(order: Order): void {
    const restingArr = order.side === "bid" ? this.asks : this.bids;
    // Best-first: asks ascending by price, bids descending; ties by time priority.
    const sorted = [...restingArr].sort(
      order.side === "bid" ? compareAsks : compareBids,
    );
    for (const resting of sorted) {
      if (order.remaining === 0) break;
      const crosses =
        order.side === "bid"
          ? resting.priceCents <= order.priceCents
          : resting.priceCents >= order.priceCents;
      if (!crosses) break; // sorted best-first => nothing further can cross
      if (resting.participantId === order.participantId) continue; // self-match: skip

      const qty = Math.min(order.remaining, resting.remaining);
      const tradePrice = resting.priceCents; // price-time priority => resting order's price
      const buyOrder = order.side === "bid" ? order : resting;
      const sellOrder = order.side === "bid" ? resting : order;
      this.settleTrade(buyOrder, sellOrder, tradePrice, qty);

      order.remaining -= qty;
      resting.remaining -= qty;
      if (resting.remaining === 0) {
        resting.status = "filled";
        this.removeResting(resting);
      } else {
        resting.status = "partial";
      }
    }
    if (order.remaining > 0 && order.remaining < order.quantity) {
      order.status = "partial";
    }
  }

  /**
   * Settle a fill between two resting orders (CDA auto-match, or broker FROM_BOOK).
   * Releases each order's escrow at its own limit, then records the fill.
   */
  private settleTrade(
    buyOrder: Order,
    sellOrder: Order,
    tradePriceCents: number,
    qty: number,
    mode: "cda" | "broker" = "cda",
  ): void {
    const buyer = this.participants.get(buyOrder.participantId)!;
    const seller = this.participants.get(sellOrder.participantId)!;
    // Release the reservations these resting orders held (bid at its limit; ask units).
    buyer.cashReservedCents -= buyOrder.priceCents * qty;
    seller.assetsReserved -= qty;
    this.recordFill(buyer, seller, tradePriceCents, qty, buyOrder.id, sellOrder.id, mode);
  }

  /**
   * Move cash/assets, append the balanced `trade_fill`, and broadcast. Escrow (if
   * any) must already be released by the caller. Shared by CDA, broker FROM_BOOK,
   * and broker MANUAL_ENTRY — broker fills only differ by `executionMode`.
   */
  private recordFill(
    buyer: Participant,
    seller: Participant,
    tradePriceCents: number,
    qty: number,
    buyOrderId: string,
    sellOrderId: string,
    mode: "cda" | "broker",
  ): void {
    buyer.cashCents -= tradePriceCents * qty;
    buyer.assets += qty;
    seller.assets -= qty;
    seller.cashCents += tradePriceCents * qty;

    this.assertSolvent(buyer);
    this.assertSolvent(seller);

    const evt = this.append("trade_fill", {
      buyerId: buyer.id,
      sellerId: seller.id,
      priceCents: tradePriceCents,
      quantity: qty,
      buyOrderId,
      sellOrderId,
      round: this.round,
      executionMode: mode,
      ...(mode === "broker" ? { brokerUserId: "host" } : {}),
    });
    const trade: Trade = {
      id: generateId(),
      seq: evt.seq,
      buyerId: buyer.id,
      sellerId: seller.id,
      priceCents: tradePriceCents,
      quantity: qty,
      round: this.round,
      ts: evt.ts,
    };
    this.trades.push(trade);
    if (this.trades.length > 5000) this.trades.shift();
    this.lastTradePriceCents = tradePriceCents;

    this.emit("trade", trade);
    this.emit("participant", buyer.id);
    this.emit("participant", seller.id);
  }

  // ---- broker mode (host-driven trades; FR-4.7 / FR-6.5) ----------------

  /** Resting orders with owner attribution — host-only broker dashboard. */
  getBrokerState(): BrokerState {
    const view = (o: Order) => ({
      id: o.id,
      participantId: o.participantId,
      participantName: this.participants.get(o.participantId)?.name ?? o.participantId,
      side: o.side,
      priceCents: o.priceCents,
      remaining: o.remaining,
      createdAt: o.createdAt,
    });
    return {
      mechanism: this.config.mechanism,
      brokerSubmode: this.config.brokerSubmode,
      bids: this.bids.filter((o) => o.remaining > 0).sort(compareBids).map(view),
      asks: this.asks.filter((o) => o.remaining > 0).sort(compareAsks).map(view),
    };
  }

  /** FROM_BOOK: host confirms a match between a resting bid and ask (FR-4.7.4). */
  brokerMatchFromBook(bidOrderId: string, askOrderId: string, priceCents?: number): { ok: boolean; error?: string } {
    if (this.config.mechanism !== "broker") return { ok: false, error: "Not in broker mode." };
    if (this.phase !== "TradingOpen") return { ok: false, error: "Trading window is not open." };
    const bid = this.bids.find((o) => o.id === bidOrderId);
    const ask = this.asks.find((o) => o.id === askOrderId);
    if (!bid || (bid.status !== "open" && bid.status !== "partial") || bid.remaining <= 0) {
      return { ok: false, error: "BROKER_REF_ORDER_GONE: bid no longer resting." };
    }
    if (!ask || (ask.status !== "open" && ask.status !== "partial") || ask.remaining <= 0) {
      return { ok: false, error: "BROKER_REF_ORDER_GONE: ask no longer resting." };
    }
    if (bid.participantId === ask.participantId) return { ok: false, error: "SELF_TRADE_BLOCKED." };
    if (bid.priceCents < ask.priceCents) return { ok: false, error: "Bid below ask — not crossable." };

    // qty recomputed from current remaining (never a stale host payload).
    const qty = Math.min(bid.remaining, ask.remaining);
    // Default to the maker (resting ask) price; a supplied price must sit in band.
    const price = priceCents ?? ask.priceCents;
    if (price < ask.priceCents || price > bid.priceCents) {
      return { ok: false, error: `Price must be between ${ask.priceCents} and ${bid.priceCents}.` };
    }

    this.settleTrade(bid, ask, price, qty, "broker");
    bid.remaining -= qty;
    ask.remaining -= qty;
    for (const o of [bid, ask]) {
      if (o.remaining === 0) {
        o.status = "filled";
        this.removeResting(o);
      } else {
        o.status = "partial";
      }
    }
    this.emit("participant", bid.participantId);
    this.emit("participant", ask.participantId);
    this.emit("book");
    this.emit("roster");
    this.emit("state");
    return { ok: true };
  }

  /** MANUAL_ENTRY: host enters a trade directly (FR-4.7.3/4.7.4). */
  brokerManualEntry(buyerId: string, sellerId: string, quantity: number, priceCents: number): { ok: boolean; error?: string } {
    if (this.config.mechanism !== "broker") return { ok: false, error: "Not in broker mode." };
    if (this.phase !== "TradingOpen") return { ok: false, error: "Trading window is not open." };
    const buyer = this.participants.get(buyerId);
    const seller = this.participants.get(sellerId);
    if (!buyer || !seller) return { ok: false, error: "Unknown buyer or seller." };
    if (buyerId === sellerId) return { ok: false, error: "SELF_TRADE_BLOCKED." };
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ORDER_QTY) {
      return { ok: false, error: "Quantity must be a whole number ≥ 1." };
    }
    if (!Number.isInteger(priceCents) || priceCents < MIN_PRICE_CENTS || priceCents > MAX_PRICE_CENTS) {
      return { ok: false, error: "Price must be a whole number of cents in range." };
    }
    const cost = priceCents * quantity;
    if (cost > buyer.cashCents - buyer.cashReservedCents) {
      return { ok: false, error: "INSUFFICIENT_CASH: buyer cannot afford this trade." };
    }
    if (quantity > seller.assets - seller.assetsReserved) {
      return { ok: false, error: "INSUFFICIENT_ASSETS: seller lacks the cups." };
    }
    // Synthesize two ephemeral, immediately-filled orders for attribution (FR-4.7.7).
    this.recordFill(buyer, seller, priceCents, quantity, generateId(), generateId(), "broker");
    this.emit("book");
    this.emit("roster");
    this.emit("state");
    return { ok: true };
  }

  cancelOrder(participantId: string, orderId: string): { ok: boolean; error?: string } {
    const p = this.participants.get(participantId);
    if (!p) return { ok: false, error: "Unknown participant." };
    const order = p.orders.get(orderId);
    if (!order || (order.status !== "open" && order.status !== "partial")) {
      return { ok: false, error: "Order not found or no longer active." };
    }
    this.cancelOrderInternal(order, "user");
    this.emit("participant", participantId);
    this.emit("book");
    this.emit("roster");
    return { ok: true };
  }

  private cancelOrderInternal(order: Order, reason: "user" | "window_closed"): void {
    if (order.status !== "open" && order.status !== "partial") return;
    const p = this.participants.get(order.participantId)!;
    if (order.side === "bid") {
      const release = order.priceCents * order.remaining;
      p.cashReservedCents -= release;
      this.append("escrow_released", {
        orderId: order.id,
        participantId: p.id,
        kind: "cash",
        amount: release,
      });
    } else {
      p.assetsReserved -= order.remaining;
      this.append("escrow_released", {
        orderId: order.id,
        participantId: p.id,
        kind: "assets",
        amount: order.remaining,
      });
    }
    order.status = "cancelled";
    this.removeResting(order);
    this.append("order_cancelled", { orderId: order.id, participantId: p.id, reason });
  }

  private removeResting(order: Order): void {
    const arr = order.side === "bid" ? this.bids : this.asks;
    const i = arr.indexOf(order);
    if (i >= 0) arr.splice(i, 1);
  }

  private assertSolvent(p: Participant): void {
    if (
      p.cashCents < 0 ||
      p.cashReservedCents < 0 ||
      p.assets < 0 ||
      p.assetsReserved < 0 ||
      p.cashReservedCents > p.cashCents ||
      p.assetsReserved > p.assets
    ) {
      // Should be impossible given the escrow model; fail loudly if it ever isn't.
      throw new Error(
        `INVARIANT VIOLATION for ${p.id}: cash=${p.cashCents} reserved=${p.cashReservedCents} assets=${p.assets} assetsReserved=${p.assetsReserved}`,
      );
    }
  }

  dispose(): void {
    if (this.windowTimer) clearTimeout(this.windowTimer);
    if (this.preTimer) clearTimeout(this.preTimer);
    this.stopSnapshotTimer();
    this.windowTimer = null;
    this.preTimer = null;
    this.removeAllListeners();
  }
}

export class GameError extends Error {}

// ---- helpers --------------------------------------------------------------

function compareBids(a: Order, b: Order): number {
  // highest price first, then earliest placement
  return b.priceCents - a.priceCents || a.prioritySeq - b.prioritySeq;
}

function compareAsks(a: Order, b: Order): number {
  // lowest price first, then earliest placement
  return a.priceCents - b.priceCents || a.prioritySeq - b.prioritySeq;
}

function aggregate(orders: Order[], side: Side): PriceLevel[] {
  const byPrice = new Map<number, { quantity: number; orders: number }>();
  for (const o of orders) {
    if (o.remaining <= 0) continue;
    const lvl = byPrice.get(o.priceCents) ?? { quantity: 0, orders: 0 };
    lvl.quantity += o.remaining;
    lvl.orders += 1;
    byPrice.set(o.priceCents, lvl);
  }
  const levels: PriceLevel[] = [...byPrice.entries()].map(([priceCents, v]) => ({
    priceCents,
    quantity: v.quantity,
    orders: v.orders,
  }));
  levels.sort((a, b) =>
    side === "bid" ? b.priceCents - a.priceCents : a.priceCents - b.priceCents,
  );
  return levels;
}
