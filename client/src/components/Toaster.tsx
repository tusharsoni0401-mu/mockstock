import { useEffect } from "react";
import type { FillEvent } from "../useStudentVitals";

const VISIBLE = 3;
const TTL_MS = 3200;

function Toast({ fill, onDone }: { fill: FillEvent; onDone: (id: number) => void }) {
  useEffect(() => {
    const id = setTimeout(() => onDone(fill.id), TTL_MS);
    return () => clearTimeout(id);
  }, [fill.id, onDone]);
  const buy = fill.side === "bid";
  return (
    <div className={`toast ${buy ? "buy" : "sell"}`}>
      <span className="ic">{buy ? "▲" : "▼"}</span>
      <span>
        {buy ? "Bought" : "Sold"} {fill.qty} {fill.qty === 1 ? "cup" : "cups"}
      </span>
    </div>
  );
}

/**
 * Bottom-anchored fill confirmations (flow: tight action→feedback loop). Each
 * toast self-dismisses; only the most recent few are shown.
 */
export function Toaster({
  fills,
  ackFill,
}: {
  fills: FillEvent[];
  ackFill: (id: number) => void;
}) {
  const shown = fills.slice(-VISIBLE);
  if (shown.length === 0) return null;
  return (
    <div className="toaster" role="status" aria-live="polite">
      {shown.map((f) => (
        <Toast key={f.id} fill={f} onDone={ackFill} />
      ))}
    </div>
  );
}
