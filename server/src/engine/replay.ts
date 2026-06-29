import { FINANCIAL_EVENTS, type LedgerEvent } from "../types";

export interface ReplayedBalance {
  cashCents: number;
  assets: number;
}

/**
 * Rebuild every participant's settled balance by folding the append-only ledger
 * from seq=0. Only the five FINANCIAL_EVENTS move totals; operational events
 * (orders, escrow, phases) are intentionally ignored because escrow reservations
 * live *within* a participant's totals and never change them.
 *
 * The P0 guarantee: replay(ledger) === live engine balances. This is what makes
 * crash recovery (Phase 1) sound — the engine can be rebuilt from the log alone.
 */
export function replayBalances(events: readonly LedgerEvent[]): Map<string, ReplayedBalance> {
  const acc = new Map<string, ReplayedBalance>();
  const ensure = (id: string): ReplayedBalance => {
    let b = acc.get(id);
    if (!b) {
      b = { cashCents: 0, assets: 0 };
      acc.set(id, b);
    }
    return b;
  };

  // Validate the seq is gap-free and ordered as we go.
  let expectedSeq = 0;
  for (const e of events) {
    if (e.seq !== expectedSeq) {
      throw new Error(`Ledger seq gap: expected ${expectedSeq}, got ${e.seq}`);
    }
    expectedSeq++;

    if (!FINANCIAL_EVENTS.has(e.type)) continue;
    const d = e.data as Record<string, number | string>;

    switch (e.type) {
      case "grant_initial": {
        const b = ensure(d.participantId as string);
        b.cashCents += d.cashCents as number;
        b.assets += d.assets as number;
        break;
      }
      case "dividend_credit": {
        ensure(d.participantId as string).cashCents += d.amount as number;
        break;
      }
      case "asset_destroyed": {
        ensure(d.participantId as string).assets -= d.count as number;
        break;
      }
      case "trade_fill": {
        const price = d.priceCents as number;
        const qty = d.quantity as number;
        const buyer = ensure(d.buyerId as string);
        const seller = ensure(d.sellerId as string);
        buyer.cashCents -= price * qty;
        buyer.assets += qty;
        seller.cashCents += price * qty;
        seller.assets -= qty;
        break;
      }
      case "liquidation_credit": {
        const b = ensure(d.participantId as string);
        b.cashCents += d.amount as number;
        b.assets -= d.assetsLiquidated as number;
        break;
      }
    }
  }
  return acc;
}
