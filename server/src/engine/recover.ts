// ---------------------------------------------------------------------------
// Recovery reducer — rebuild a full GameSession projection from durable data.
//
// replay.ts folds only the 5 FINANCIAL_EVENTS into cash/assets. To resume a
// session after a restart/crash we need the WHOLE state: phase, round, the
// resting order book (with remaining qty + price-time priority), escrow
// reservations, trades, the trading-window deadline, and the seq counters.
//
// Two entry points share one fold:
//   - rebuildState(events)            -> full replay from seq 0
//   - rebuildFromSnapshot(snap, tail) -> latest snapshot ⊕ events after it (FR-2.7)
//
// Escrow reservations are DERIVED from the rebuilt open orders (Σ price×remaining
// for bids, Σ remaining for asks) rather than replayed — the same identity the
// live engine maintains incrementally, so escrow_reserved / escrow_released
// events are ignored and cannot drift.
// ---------------------------------------------------------------------------

import {
  type LedgerEvent,
  type Order,
  type Participant,
  type Phase,
  type RecoveredState,
  type Side,
  type SnapshotJson,
  type Trade,
} from "../types";
import { generateId } from "./ids";
import { GameSession } from "./gameSession";
import type { LedgerStore, SessionRecord, SnapshotRecord } from "../persistence/ledgerStore";

interface FoldState {
  participants: Map<string, Participant>;
  ordersById: Map<string, Order>; // every order seen, keyed by id
  trades: Trade[];
  phase: Phase;
  round: number;
  tradingStartsAt: number | null;
  tradingEndsAt: number | null;
  lastTradePriceCents: number | null;
  maxPrioritySeq: number;
  expectedSeq: number; // next seq we require (gap-free check, INV-21)
}

function emptyFold(): FoldState {
  return {
    participants: new Map(),
    ordersById: new Map(),
    trades: [],
    phase: "Lobby",
    round: 0,
    tradingStartsAt: null,
    tradingEndsAt: null,
    lastTradePriceCents: null,
    maxPrioritySeq: -1,
    expectedSeq: 0,
  };
}

function ensure(fs: FoldState, id: string): Participant {
  const p = fs.participants.get(id);
  if (!p) throw new Error(`Recovery: event references unknown participant ${id}`);
  return p;
}

/** Fold one event into the working state (also enforces gap-free seq order). */
function applyEvent(fs: FoldState, e: LedgerEvent): void {
  if (e.seq !== fs.expectedSeq) {
    throw new Error(`Recovery: ledger seq gap — expected ${fs.expectedSeq}, got ${e.seq}`);
  }
  fs.expectedSeq++;
  const d = e.data as Record<string, any>;

  switch (e.type) {
    case "grant_initial":
      fs.participants.set(d.participantId, {
        id: d.participantId,
        name: d.name,
        connected: false,
        cashCents: d.cashCents as number,
        cashReservedCents: 0,
        assets: d.assets as number,
        assetsReserved: 0,
        orders: new Map(),
      });
      break;
    case "game_started":
      break;
    case "round_started":
      fs.round = d.round as number;
      break;
    case "phase_entered":
      fs.phase = d.phase as Phase;
      if (typeof d.round === "number") fs.round = d.round;
      break;
    case "window_arming":
      fs.tradingStartsAt = d.opensAt as number;
      fs.tradingEndsAt = null;
      break;
    case "window_opened":
      // Prefer the persisted authoritative deadline; fall back to ts+duration
      // for any older events that predate the endsAt field.
      fs.tradingEndsAt =
        typeof d.endsAt === "number" ? (d.endsAt as number) : e.ts + (d.durationSeconds as number) * 1000;
      fs.tradingStartsAt = null;
      break;
    case "window_closed":
      fs.tradingStartsAt = null;
      fs.tradingEndsAt = null;
      break;
    case "dividend_credit":
      ensure(fs, d.participantId).cashCents += d.amount as number;
      break;
    case "survival_rolled":
      break; // informational; balance effect is in asset_destroyed
    case "asset_destroyed":
      ensure(fs, d.participantId).assets -= d.count as number;
      break;
    case "liquidation_credit": {
      const p = ensure(fs, d.participantId);
      p.cashCents += d.amount as number;
      p.assets -= d.assetsLiquidated as number;
      break;
    }
    case "order_accepted": {
      const p = ensure(fs, d.participantId);
      const prioritySeq =
        typeof d.prioritySeq === "number" ? (d.prioritySeq as number) : fs.maxPrioritySeq + 1;
      const order: Order = {
        id: d.orderId,
        participantId: d.participantId,
        side: d.side as Side,
        priceCents: d.priceCents as number,
        quantity: d.quantity as number,
        remaining: d.quantity as number,
        prioritySeq,
        status: "open",
        createdAt: typeof d.createdAt === "number" ? (d.createdAt as number) : e.ts,
      };
      if (prioritySeq > fs.maxPrioritySeq) fs.maxPrioritySeq = prioritySeq;
      fs.ordersById.set(order.id, order);
      p.orders.set(order.id, order);
      break;
    }
    case "trade_fill": {
      const price = d.priceCents as number;
      const qty = d.quantity as number;
      const buyer = ensure(fs, d.buyerId);
      const seller = ensure(fs, d.sellerId);
      buyer.cashCents -= price * qty;
      buyer.assets += qty;
      seller.cashCents += price * qty;
      seller.assets -= qty;
      fs.lastTradePriceCents = price;
      fs.trades.push({
        id: generateId(),
        seq: e.seq,
        buyerId: d.buyerId,
        sellerId: d.sellerId,
        priceCents: price,
        quantity: qty,
        round: typeof d.round === "number" ? (d.round as number) : e.round,
        ts: e.ts,
      });
      for (const oid of [d.buyOrderId, d.sellOrderId] as string[]) {
        const o = fs.ordersById.get(oid);
        if (!o) continue;
        o.remaining -= qty;
        o.status = o.remaining <= 0 ? "filled" : "partial";
      }
      break;
    }
    case "order_cancelled": {
      const o = fs.ordersById.get(d.orderId);
      if (o) o.status = "cancelled";
      break;
    }
    case "order_rejected":
    case "escrow_reserved":
    case "escrow_released":
    case "game_over":
      break;
  }
}

/** Derive the resting book + escrow, run a solvency self-check, emit RecoveredState. */
function finalize(fs: FoldState): RecoveredState {
  const resting = [...fs.ordersById.values()]
    .filter((o) => o.status === "open" || o.status === "partial")
    .sort((a, b) => a.prioritySeq - b.prioritySeq);
  const bids = resting.filter((o) => o.side === "bid");
  const asks = resting.filter((o) => o.side === "ask");

  for (const p of fs.participants.values()) {
    p.cashReservedCents = 0;
    p.assetsReserved = 0;
  }
  for (const o of bids) ensure(fs, o.participantId).cashReservedCents += o.priceCents * o.remaining;
  for (const o of asks) ensure(fs, o.participantId).assetsReserved += o.remaining;

  for (const p of fs.participants.values()) {
    if (
      p.cashCents < 0 ||
      p.assets < 0 ||
      p.cashReservedCents < 0 ||
      p.assetsReserved < 0 ||
      p.cashReservedCents > p.cashCents ||
      p.assetsReserved > p.assets
    ) {
      throw new Error(
        `Recovery: solvency violation for ${p.id}: cash=${p.cashCents} reserved=${p.cashReservedCents} assets=${p.assets} assetsReserved=${p.assetsReserved}`,
      );
    }
  }

  return {
    phase: fs.phase,
    round: fs.round,
    tradingStartsAt: fs.tradingStartsAt,
    tradingEndsAt: fs.tradingEndsAt,
    participants: fs.participants,
    bids,
    asks,
    ledger: [], // filled in by the caller (it owns the event array)
    nextSeq: fs.expectedSeq,
    nextOrderSeq: fs.maxPrioritySeq + 1,
    trades: fs.trades,
    lastTradePriceCents: fs.lastTradePriceCents,
  };
}

/** Full replay from seq 0. */
export function rebuildState(events: readonly LedgerEvent[]): RecoveredState {
  const fs = emptyFold();
  for (const e of events) applyEvent(fs, e);
  const state = finalize(fs);
  state.ledger = [...events];
  return state;
}

/** Seed a fold from a snapshot projection so the tail can be applied on top. */
function foldFromSnapshot(snap: SnapshotJson): FoldState {
  const fs = emptyFold();
  fs.phase = snap.phase;
  fs.round = snap.round;
  fs.tradingStartsAt = snap.tradingStartsAt;
  fs.tradingEndsAt = snap.tradingEndsAt;
  fs.lastTradePriceCents = snap.lastTradePriceCents;
  fs.expectedSeq = snap.nextSeq;
  fs.maxPrioritySeq = snap.nextOrderSeq - 1; // preserve counter even if those orders are gone
  for (const sp of snap.participants) {
    fs.participants.set(sp.id, {
      id: sp.id,
      name: sp.name,
      connected: false,
      cashCents: sp.cashCents,
      cashReservedCents: 0, // re-derived in finalize
      assets: sp.assets,
      assetsReserved: 0,
      orders: new Map(),
    });
  }
  for (const o of snap.openOrders) {
    const order: Order = { ...o };
    fs.ordersById.set(order.id, order);
    fs.participants.get(order.participantId)?.orders.set(order.id, order);
  }
  for (const t of snap.trades) fs.trades.push({ ...t });
  return fs;
}

/**
 * Restore from a snapshot ⊕ the ledger tail (events with seq > snapshot.asOfSeq).
 * `priorEvents` lets the caller supply the full event array for the rebuilt
 * session's in-memory `ledger` mirror (snapshot bodies don't carry every event).
 */
export function rebuildFromSnapshot(
  snap: SnapshotJson,
  tailEvents: readonly LedgerEvent[],
  priorEvents: readonly LedgerEvent[] = [],
): RecoveredState {
  const fs = foldFromSnapshot(snap);
  for (const e of tailEvents) applyEvent(fs, e);
  const state = finalize(fs);
  state.ledger = [...priorEvents];
  return state;
}

/**
 * Build a ready-to-run GameSession from a persisted session header + its full
 * event stream (full replay). The returned session continues persisting to `store`.
 */
export function rebuildSession(
  rec: SessionRecord,
  events: readonly LedgerEvent[],
  store?: LedgerStore,
): GameSession {
  const session = new GameSession(rec.code, rec.config, rec.hostToken, store, rec.createdAt);
  session.adoptRecoveredState(rebuildState(events));
  return session;
}

/**
 * Recover a session, preferring a snapshot ⊕ tail (bounded work, FR-2.7) and
 * falling back to full replay when no usable snapshot exists.
 */
export function recoverSession(
  rec: SessionRecord,
  snapshot: SnapshotRecord | null,
  allEvents: readonly LedgerEvent[],
  store?: LedgerStore,
): GameSession {
  const session = new GameSession(rec.code, rec.config, rec.hostToken, store, rec.createdAt);
  if (snapshot && snapshot.asOfSeq >= 0) {
    const snap = snapshot.stateJson as SnapshotJson;
    const tail = allEvents.filter((e) => e.seq > snapshot.asOfSeq);
    session.adoptRecoveredState(rebuildFromSnapshot(snap, tail, allEvents));
  } else {
    session.adoptRecoveredState(rebuildState(allEvents));
  }
  return session;
}
