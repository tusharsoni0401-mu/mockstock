import { useState } from "react";
import type { BrokerState, CommandResult, RosterEntry } from "../types";
import { fmt } from "../format";

interface Pair {
  bidId: string;
  askId: string;
  buyer: string;
  seller: string;
  bidPrice: number;
  askPrice: number;
  qty: number;
}

export function BrokerPanel({
  broker,
  roster,
  tradingOpen,
  onMatch,
  onTrade,
}: {
  broker: BrokerState | null;
  roster: RosterEntry[];
  tradingOpen: boolean;
  onMatch: (bidOrderId: string, askOrderId: string, priceCents?: number) => Promise<CommandResult>;
  onTrade: (buyerId: string, sellerId: string, quantity: number, priceCents: number) => Promise<CommandResult>;
}) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!broker || broker.mechanism !== "broker") return null;

  async function act(p: Promise<CommandResult>) {
    setErr(null);
    setBusy(true);
    try {
      const r = await p;
      if (!r.ok) setErr(r.error ?? "Trade rejected.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 16, borderColor: "#7c3aed" }}>
      <h2>
        Broker Console{" "}
        <span className="badge" style={{ background: "#7c3aed22", color: "#a78bfa" }}>
          {broker.brokerSubmode === "from_book" ? "From book" : "Manual entry"}
        </span>
      </h2>
      {!tradingOpen && <div className="hint" style={{ marginTop: 0 }}>Open a trading window to broker trades.</div>}
      {err && <div className="err">{err}</div>}

      {broker.brokerSubmode === "from_book" ? (
        <FromBook broker={broker} busy={busy || !tradingOpen} onMatch={(b, a) => act(onMatch(b, a))} />
      ) : (
        <ManualEntry roster={roster} busy={busy || !tradingOpen} onTrade={(b, s, q, p) => act(onTrade(b, s, q, p))} />
      )}
    </div>
  );
}

function FromBook({
  broker,
  busy,
  onMatch,
}: {
  broker: BrokerState;
  busy: boolean;
  onMatch: (bidId: string, askId: string) => void;
}) {
  // Crossable pairs (different owners, bid ≥ ask), best spread first.
  const pairs: Pair[] = [];
  for (const bid of broker.bids) {
    for (const ask of broker.asks) {
      if (bid.participantId !== ask.participantId && bid.priceCents >= ask.priceCents) {
        pairs.push({
          bidId: bid.id,
          askId: ask.id,
          buyer: bid.participantName,
          seller: ask.participantName,
          bidPrice: bid.priceCents,
          askPrice: ask.priceCents,
          qty: Math.min(bid.remaining, ask.remaining),
        });
      }
    }
  }
  pairs.sort((a, b) => b.bidPrice - b.askPrice - (a.bidPrice - a.askPrice));

  return (
    <>
      <h3 style={{ margin: "6px 0" }}>Suggested matches (bid ≥ ask)</h3>
      {pairs.length === 0 ? (
        <div className="sub">No crossable pairs in the book yet.</div>
      ) : (
        <table>
          <thead>
            <tr><th>Buyer</th><th>Seller</th><th>Qty</th><th>Settles @</th><th></th></tr>
          </thead>
          <tbody>
            {pairs.slice(0, 12).map((p) => (
              <tr key={p.bidId + p.askId}>
                <td>{p.buyer} <span className="sub">@ {fmt(p.bidPrice)}</span></td>
                <td>{p.seller} <span className="sub">@ {fmt(p.askPrice)}</span></td>
                <td>{p.qty}</td>
                <td className="under-fv">{fmt(p.askPrice)}</td>
                <td>
                  <button className="primary sm" disabled={busy} onClick={() => onMatch(p.bidId, p.askId)}>
                    Approve
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
        <BookSide title="Resting bids" rows={broker.bids} />
        <BookSide title="Resting asks" rows={broker.asks} />
      </div>
    </>
  );
}

function BookSide({ title, rows }: { title: string; rows: BrokerState["bids"] }) {
  return (
    <div>
      <h3 style={{ margin: "6px 0" }}>{title}</h3>
      {rows.length === 0 ? (
        <div className="sub">none</div>
      ) : (
        <table>
          <thead><tr><th>Who</th><th>Price</th><th>Qty</th></tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id}><td>{o.participantName}</td><td>{fmt(o.priceCents)}</td><td>{o.remaining}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ManualEntry({
  roster,
  busy,
  onTrade,
}: {
  roster: RosterEntry[];
  busy: boolean;
  onTrade: (buyerId: string, sellerId: string, qty: number, priceCents: number) => void;
}) {
  const [buyer, setBuyer] = useState("");
  const [seller, setSeller] = useState("");
  const [qty, setQty] = useState("1");
  const [price, setPrice] = useState("6.00");

  const priceCents = Math.round(parseFloat(price || "0") * 100);
  const q = parseInt(qty || "0", 10);
  const valid = buyer && seller && buyer !== seller && q >= 1 && priceCents >= 1;

  return (
    <>
      <h3 style={{ margin: "6px 0" }}>Compose a trade</h3>
      <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <label>Buyer
          <select value={buyer} onChange={(e) => setBuyer(e.target.value)}>
            <option value="">— select —</option>
            {roster.map((r) => (
              <option key={r.id} value={r.id}>{r.name} ({fmt(r.cashCents)}, {r.assets} cups)</option>
            ))}
          </select>
        </label>
        <label>Seller
          <select value={seller} onChange={(e) => setSeller(e.target.value)}>
            <option value="">— select —</option>
            {roster.map((r) => (
              <option key={r.id} value={r.id}>{r.name} ({fmt(r.cashCents)}, {r.assets} cups)</option>
            ))}
          </select>
        </label>
        <label>Quantity
          <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />
        </label>
        <label>Price ($)
          <input type="number" min={0.01} step={0.01} value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
      </div>
      <button
        className="primary"
        style={{ marginTop: 10 }}
        disabled={busy || !valid}
        onClick={() => onTrade(buyer, seller, q, priceCents)}
      >
        Execute trade
      </button>
      {buyer && seller && buyer === seller && <div className="err">Buyer and seller must differ.</div>}
    </>
  );
}
