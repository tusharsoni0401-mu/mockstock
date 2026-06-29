import { API_BASE } from "./config";
import type { GameConfig, ParticipantView, PublicState } from "./types";

async function parseError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return body?.error ?? `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

export async function createSession(
  config: Partial<GameConfig> = {},
): Promise<{ code: string; hostToken: string; state: PublicState }> {
  const res = await fetch(`${API_BASE}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export interface FvPreview {
  config: GameConfig;
  fvByRound: { round: number; fvCents: number }[];
  constant: boolean;
  perpetuityCents: number | null;
}

export async function previewFv(config: Partial<GameConfig>): Promise<FvPreview> {
  const res = await fetch(`${API_BASE}/fv-preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function joinSession(
  code: string,
  name: string,
): Promise<{ participantId: string; token: string; state: PublicState; me: ParticipantView }> {
  const res = await fetch(`${API_BASE}/sessions/${encodeURIComponent(code)}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

// ----- Post-game analytics report (host-only) --------------------------------

export interface ReportState {
  status: "NONE" | "RUNNING" | "COMPLETE" | "FAILED";
  metrics?: Record<string, unknown> | null;
  provenance?: Record<string, unknown> | null;
  error?: string | null;
  downloadReady?: boolean;
}

export async function generateReport(code: string, hostToken: string): Promise<{ status: string }> {
  const res = await fetch(`${API_BASE}/sessions/${encodeURIComponent(code)}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hostToken }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function getReportStatus(code: string, hostToken: string): Promise<ReportState> {
  const res = await fetch(
    `${API_BASE}/sessions/${encodeURIComponent(code)}/report?hostToken=${encodeURIComponent(hostToken)}`,
  );
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export function reportDownloadUrl(code: string, hostToken: string): string {
  return `${API_BASE}/sessions/${encodeURIComponent(code)}/report/download?hostToken=${encodeURIComponent(hostToken)}`;
}
