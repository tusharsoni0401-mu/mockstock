import { Router } from "express";
import { sessionManager } from "./sessionManager";
import { GameError } from "./engine/gameSession";
import { verifyToken } from "./engine/tokens";
import { sanitizeConfig } from "./config";
import { fvSeries } from "./engine/fundamentalValue";
import { getReport, reportsEnabled, startReport } from "./reports";

export const router = Router();

/** True if the supplied token is a valid host token bound to this session code. */
function isHost(code: string, token: unknown): boolean {
  const p = verifyToken(typeof token === "string" ? token : "");
  return !!p && p.role === "host" && p.sid === code.toUpperCase();
}

router.get("/health", (_req, res) => {
  res.json({ ok: true, sessions: sessionManager.list().length });
});

// Live fundamental-value preview for the create dialog. Sanitizes the proposed
// config and returns the authoritative FV series, so the professor sees exactly
// how their parameters move the fundamental value (the same math the engine uses).
router.post("/fv-preview", (req, res) => {
  const config = sanitizeConfig((req.body && typeof req.body === "object" ? req.body.config : {}) ?? {});
  const series = fvSeries(config);
  res.json({
    config,
    fvByRound: series.points,
    constant: series.constant,
    perpetuityCents: Number.isFinite(series.perpetuityCents) ? series.perpetuityCents : null,
  });
});

// Professor creates a session. Returns the join code + a host token.
router.post("/sessions", async (req, res) => {
  const config = (req.body && typeof req.body === "object" ? req.body.config : undefined) ?? {};
  try {
    const session = await sessionManager.createSession(config);
    res.status(201).json({
      code: session.code,
      hostToken: session.hostToken,
      state: session.getPublicState(),
    });
  } catch (err) {
    console.error("Failed to create session:", err);
    res.status(500).json({ error: "Could not create session." });
  }
});

// Anyone can read public state (handy for a join screen / debugging).
router.get("/sessions/:code", (req, res) => {
  const session = sessionManager.getSession(req.params.code);
  if (!session) return res.status(404).json({ error: "Session not found." });
  res.json({ state: session.getPublicState() });
});

// Student joins by code + name. Returns a participant token used to authenticate
// the socket connection (and to reconnect after a refresh).
router.post("/sessions/:code/join", (req, res) => {
  const session = sessionManager.getSession(req.params.code);
  if (!session) return res.status(404).json({ error: "Session not found." });
  const name = req.body?.name;
  if (typeof name !== "string") return res.status(400).json({ error: "Name is required." });
  try {
    const { view, token } = session.addParticipant(name);
    res.status(201).json({
      participantId: view.id,
      token,
      state: session.getPublicState(),
      me: view,
    });
  } catch (err) {
    const msg = err instanceof GameError ? err.message : "Could not join session.";
    res.status(400).json({ error: msg });
  }
});

// ----- Post-game analytics report (FR-7.3) — host-only -----------------------

// Trigger generation of the report bundle via the on-demand Python worker.
router.post("/sessions/:code/report", (req, res) => {
  const code = req.params.code.toUpperCase();
  if (!isHost(code, req.body?.hostToken)) return res.status(403).json({ error: "FORBIDDEN" });
  if (!reportsEnabled()) {
    return res.status(400).json({ error: "Reports require Postgres — set DATABASE_URL on the server." });
  }
  const job = startReport(code);
  res.status(202).json({ status: job.status });
});

// Poll report status (and metrics once complete).
router.get("/sessions/:code/report", (req, res) => {
  const code = req.params.code.toUpperCase();
  if (!isHost(code, req.query.hostToken)) return res.status(403).json({ error: "FORBIDDEN" });
  const job = getReport(code);
  if (!job) return res.json({ status: "NONE" });
  res.json({
    status: job.status,
    metrics: job.metrics ?? null,
    provenance: job.provenance ?? null,
    error: job.error ?? null,
    downloadReady: job.status === "COMPLETE",
  });
});

// Download the generated zip bundle.
router.get("/sessions/:code/report/download", (req, res) => {
  const code = req.params.code.toUpperCase();
  if (!isHost(code, req.query.hostToken)) return res.status(403).json({ error: "FORBIDDEN" });
  const job = getReport(code);
  if (!job || job.status !== "COMPLETE" || !job.bundlePath) {
    return res.status(404).json({ error: "No completed report for this session." });
  }
  res.download(job.bundlePath, `${code}_report.zip`);
});
