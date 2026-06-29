import type { Phase } from "../types";

const ORDER: Phase[] = ["RoundStart", "DividendPayout", "SurvivalCheck", "PreTrading"];
const STEPS: { key: string; label: string; at: number }[] = [
  { key: "div", label: "Dividend", at: 1 },
  { key: "surv", label: "Survival", at: 2 },
  { key: "bid", label: "Bidding", at: 3 },
];

/**
 * Open-loop progress thread shown through the dead "settling" phases (Zeigarnik
 * effect): the unfinished sequence keeps attention until trading reopens. Pure
 * phase choreography — surfaces no values, so it's FV-safe by construction.
 */
export function SettlingStepper({ phase }: { phase: Phase | undefined }) {
  if (!phase || !ORDER.includes(phase)) return null;
  const idx = ORDER.indexOf(phase);
  return (
    <div className="stepper" aria-hidden="true">
      {STEPS.map((s, i) => {
        const cls = idx > s.at ? "done" : idx === s.at ? "active" : "";
        return (
          <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span className={`step ${cls}`}>
              <span className="node" />
              {s.label}
            </span>
            {i < STEPS.length - 1 && <span className="step-sep">›</span>}
          </span>
        );
      })}
    </div>
  );
}
