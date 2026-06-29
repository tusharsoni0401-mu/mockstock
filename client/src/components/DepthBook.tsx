import type { BookView } from "../types";
import { fmt } from "../format";
import { useFlash } from "../useFlash";

function BookRow({
  side,
  priceCents,
  quantity,
  maxQty,
}: {
  side: "bid" | "ask";
  priceCents: number;
  quantity: number;
  maxQty: number;
}) {
  const flash = useFlash(quantity); // highlight when size at this level changes
  return (
    <div className={`depth-row ${side} ${flash}`}>
      <span className="bar" style={{ width: `${(quantity / maxQty) * 100}%` }} />
      <span className="p">{fmt(priceCents)}</span>
      <span className="q">{quantity}</span>
    </div>
  );
}

/**
 * Glass order book with depth bars. No fundamental-value reference — the student
 * sees only live supply/demand. Bids best (highest) first, asks best (lowest) first.
 */
export function DepthBook({ book }: { book: BookView }) {
  const maxQty = Math.max(
    1,
    ...book.bids.map((l) => l.quantity),
    ...book.asks.map((l) => l.quantity),
  );
  const bestBid = book.bids[0]?.priceCents ?? null;
  const bestAsk = book.asks[0]?.priceCents ?? null;
  const spread = bestBid != null && bestAsk != null ? bestAsk - bestBid : null;
  const mid = bestBid != null && bestAsk != null ? Math.round((bestBid + bestAsk) / 2) : null;

  return (
    <div className="glass glass-pad">
      <h2>Order Book</h2>
      <div className="depth">
        <div className="depth-side">
          <h3 style={{ color: "#4be39b" }}>Bids</h3>
          {book.bids.length === 0 && <div className="depth-empty">no bids</div>}
          {book.bids.slice(0, 8).map((l) => (
            <BookRow key={l.priceCents} side="bid" priceCents={l.priceCents} quantity={l.quantity} maxQty={maxQty} />
          ))}
        </div>
        <div className="depth-side">
          <h3 style={{ color: "#ff6b6b" }}>Asks</h3>
          {book.asks.length === 0 && <div className="depth-empty">no asks</div>}
          {book.asks.slice(0, 8).map((l) => (
            <BookRow key={l.priceCents} side="ask" priceCents={l.priceCents} quantity={l.quantity} maxQty={maxQty} />
          ))}
        </div>
      </div>
      <div className="spread-mid">
        {mid != null ? `mid ${fmt(mid)}` : "—"} · {spread != null ? `spread ${fmt(spread)}` : "no spread"}
      </div>
    </div>
  );
}
