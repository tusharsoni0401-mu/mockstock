import { useState } from "react";
import { joinSession } from "../api";
import type { SessionDescriptor } from "../types";

export function StudentJoin({
  onJoined,
  onBack,
}: {
  onJoined: (desc: SessionDescriptor) => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const res = await joinSession(code.trim().toUpperCase(), name.trim());
      onJoined({
        role: "student",
        code: code.trim().toUpperCase(),
        token: res.token,
        participantId: res.participantId,
        name: name.trim(),
      });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not join.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-screen">
      <form className="card auth-card" onSubmit={submit}>
        <h1 className="big-title" style={{ fontSize: 22 }}>
          Join a session
        </h1>
        <p className="tagline">Enter the code your professor displayed.</p>
        <div className="field">
          <label>Session code</label>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="e.g. K7M2PQ"
            maxLength={6}
            autoFocus
            style={{ letterSpacing: 3, textTransform: "uppercase", fontFamily: "ui-monospace, monospace" }}
          />
        </div>
        <div className="field">
          <label>Your name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" maxLength={40} />
        </div>
        <div className="row">
          <button type="button" className="ghost" onClick={onBack} disabled={busy}>
            Back
          </button>
          <button type="submit" className="primary" disabled={busy || !code.trim() || !name.trim()}>
            {busy ? "Joining…" : "Join"}
          </button>
        </div>
        {err && <div className="err">{err}</div>}
      </form>
    </div>
  );
}
