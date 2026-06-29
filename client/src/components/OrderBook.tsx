import type { BookView } from "../types";
import { fmt } from "../format";

export function OrderBook({ book, fvCents }: { book: BookView; fvCents: number }) {
  const bestBid = book.bids[0]?.priceCents ?? null;
  const bestAsk = book.asks[0]?.priceCents ?? null;
  const spread = bestBid != null && bestAsk != null ? bestAsk - bestBid : null;

  return (
    <div className="card">
      <h2>Order Book</h2>
      <div className="book">
        <div className="col">
          <h3 style={{ color: "var(--green)" }}>Bids (buy)</h3>
          <table>
            <thead>
              <tr>
                <th>Price</th>
                <th>Qty</th>
                <th>Orders</th>
              </tr>
            </thead>
            <tbody className="bid">
              {book.bids.length === 0 && (
                <tr>
                  <td colSpan={3} className="sub" style={{ textAlign: "center" }}>
                    no bids
                  </td>
                </tr>
              )}
              {book.bids.map((l) => (
                <tr key={l.priceCents}>
                  <td className="price">{fmt(l.priceCents)}</td>
                  <td>{l.quantity}</td>
                  <td>{l.orders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="col">
          <h3 style={{ color: "var(--red)" }}>Asks (sell)</h3>
          <table>
            <thead>
              <tr>
                <th>Price</th>
                <th>Qty</th>
                <th>Orders</th>
              </tr>
            </thead>
            <tbody className="ask">
              {book.asks.length === 0 && (
                <tr>
                  <td colSpan={3} className="sub" style={{ textAlign: "center" }}>
                    no asks
                  </td>
                </tr>
              )}
              {book.asks.map((l) => (
                <tr key={l.priceCents}>
                  <td className="price">{fmt(l.priceCents)}</td>
                  <td>{l.quantity}</td>
                  <td>{l.orders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="spread">
        {spread != null ? `spread ${fmt(spread)}` : "—"} · fundamental value {fmt(fvCents)}
      </div>
    </div>
  );
}
