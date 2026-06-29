import { useEffect, useMemo, useState } from "react";
import { createSession, previewFv, type FvPreview } from "../api";
import type { BrokerSubmode, GameConfig, Mechanism, SessionDescriptor } from "../types";
import { fmt } from "../format";

interface Form {
  totalRounds: number;
  initialCashDollars: number;
  initialAssets: number;
  tradingWindowSeconds: number;
  preTradingSeconds: number;
  dividendDollars: number;
  liquidationDollars: number;
  survivalDieSides: number;
  survivalDestroyFaces: number;
  mechanism: Mechanism;
  brokerSubmode: BrokerSubmode;
}

const DEFAULT_FORM: Form = {
  totalRounds: 10,
  initialCashDollars: 20,
  initialAssets: 4,
  tradingWindowSeconds: 120,
  preTradingSeconds: 5,
  dividendDollars: 1,
  liquidationDollars: 6,
  survivalDieSides: 6,
  survivalDestroyFaces: 1,
  mechanism: "cda",
  brokerSubmode: "from_book",
};

function toConfig(f: Form): Partial<GameConfig> {
  return {
    totalRounds: f.totalRounds,
    initialCashCents: Math.round(f.initialCashDollars * 100),
    initialAssets: f.initialAssets,
    tradingWindowSeconds: f.tradingWindowSeconds,
    preTradingSeconds: f.preTradingSeconds,
    dividendCents: Math.round(f.dividendDollars * 100),
    liquidationCents: Math.round(f.liquidationDollars * 100),
    survivalDieSides: f.survivalDieSides,
    survivalDestroyFaces: f.survivalDestroyFaces,
    mechanism: f.mechanism,
    brokerSubmode: f.brokerSubmode,
  };
}

function NumField({
  label,
  value,
  onChange,
  step = 1,
  min,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  step?: number;
  min?: number;
}) {
  return (
    <div>
      <label>{label}</label>
      <input
        type="number"
        step={step}
        min={min}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
      />
    </div>
  );
}

export function ProfessorCreate({
  onCreated,
  onBack,
}: {
  onCreated: (desc: SessionDescriptor) => void;
  onBack: () => void;
}) {
  const [form, setForm] = useState<Form>(DEFAULT_FORM);
  const [preview, setPreview] = useState<FvPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const config = useMemo(() => toConfig(form), [form]);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  // Live FV preview (debounced) — uses the SAME authoritative math the engine runs.
  useEffect(() => {
    const id = setTimeout(() => {
      previewFv(config)
        .then(setPreview)
        .catch(() => setPreview(null));
    }, 250);
    return () => clearTimeout(id);
  }, [config]);

  const survivalPct =
    form.survivalDieSides > 0
      ? (((form.survivalDieSides - form.survivalDestroyFaces) / form.survivalDieSides) * 100).toFixed(1)
      : "—";

  async function create() {
    setErr(null);
    setBusy(true);
    try {
      const res = await createSession(config);
      onCreated({ role: "host", code: res.code, hostToken: res.hostToken });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not create session.");
      setBusy(false);
    }
  }

  const fvBars = preview?.fvByRound ?? [];
  const maxFv = Math.max(1, ...fvBars.map((p) => p.fvCents));

  return (
    <div className="dialog-backdrop">
      <div className="card dialog">
        <h2>Create &amp; Customize Game</h2>
        <p className="sub" style={{ marginTop: -6, marginBottom: 14 }}>
          Set the parameters. The fundamental value updates live from the asset economics below.
        </p>

        <div className="form-grid">
          <div className="section-label">Game setup</div>
          <NumField label="Rounds" value={form.totalRounds} onChange={(n) => set({ totalRounds: n })} min={1} />
          <NumField label="Starting cash ($)" value={form.initialCashDollars} onChange={(n) => set({ initialCashDollars: n })} step={1} min={0} />
          <NumField label="Starting cups (assets)" value={form.initialAssets} onChange={(n) => set({ initialAssets: n })} min={0} />
          <NumField label="Trading window (seconds)" value={form.tradingWindowSeconds} onChange={(n) => set({ tradingWindowSeconds: n })} min={5} />
          <NumField label="Pre-bid countdown (seconds)" value={form.preTradingSeconds} onChange={(n) => set({ preTradingSeconds: n })} min={0} />

          <div className="section-label">Trading mechanism</div>
          <div>
            <label>Mechanism</label>
            <select value={form.mechanism} onChange={(e) => set({ mechanism: e.target.value as Mechanism })}>
              <option value="cda">Continuous double auction (auto-match)</option>
              <option value="broker">Broker mode (professor approves trades)</option>
            </select>
          </div>
          <div>
            <label>Broker sub-mode</label>
            <select
              value={form.brokerSubmode}
              disabled={form.mechanism !== "broker"}
              onChange={(e) => set({ brokerSubmode: e.target.value as BrokerSubmode })}
            >
              <option value="from_book">From book — students post, host confirms</option>
              <option value="manual_entry">Manual entry — host enters every trade</option>
            </select>
          </div>

          <div className="section-label">Asset economics — drives the fundamental value</div>
          <NumField label="Dividend per round ($)" value={form.dividendDollars} onChange={(n) => set({ dividendDollars: n })} step={0.25} min={0} />
          <NumField label="Liquidation value ($)" value={form.liquidationDollars} onChange={(n) => set({ liquidationDollars: n })} step={0.5} min={0} />
          <NumField label="Survival die sides" value={form.survivalDieSides} onChange={(n) => set({ survivalDieSides: n })} min={2} />
          <NumField label="Faces that destroy a cup" value={form.survivalDestroyFaces} onChange={(n) => set({ survivalDestroyFaces: n })} min={0} />
          <div>
            <label>Survival per round</label>
            <input value={`${survivalPct}%`} disabled />
          </div>
        </div>

        {preview && (
          <div className="fv-preview">
            <div className="sub">Fundamental value (computed by the engine)</div>
            {preview.constant ? (
              <div className="big" style={{ color: "var(--green)" }}>
                {fmt(preview.fvByRound[0]?.fvCents)} — constant every round
              </div>
            ) : (
              <div className="big" style={{ color: "var(--gold)" }}>
                varies {fmt(preview.fvByRound[0]?.fvCents)} → {fmt(preview.fvByRound[preview.fvByRound.length - 1]?.fvCents)} across {preview.fvByRound.length} rounds
              </div>
            )}
            <div className="fv-bars">
              {fvBars.map((p) => (
                <div
                  key={p.round}
                  className="bar"
                  title={`Round ${p.round}: ${fmt(p.fvCents)}`}
                  style={{ height: `${(p.fvCents / maxFv) * 100}%` }}
                />
              ))}
            </div>
            <div className="sub" style={{ marginTop: 8 }}>
              Survival-weighted perpetuity d/(1−p) = {preview.perpetuityCents != null ? fmt(preview.perpetuityCents) : "∞"}.
              {preview.constant
                ? " Liquidation equals it, so the FV is flat — the bubble yardstick."
                : " Liquidation differs from it, so the FV drifts by round."}
            </div>
          </div>
        )}

        <div className="row" style={{ marginTop: 16 }}>
          <button type="button" className="ghost" onClick={onBack} disabled={busy}>
            Back
          </button>
          <button className="primary" onClick={create} disabled={busy}>
            {busy ? "Creating…" : "Create session"}
          </button>
        </div>
        {err && <div className="err">{err}</div>}
      </div>
    </div>
  );
}
