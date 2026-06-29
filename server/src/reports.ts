// On-demand report generation: spawns the Python analytics worker (FR-7.3) for a
// session and tracks its status for host polling/download. The worker reads the
// Postgres ledger read-only and writes a bundle; we never touch the live engine.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const workerDir = fileURLToPath(new URL("../../worker", import.meta.url));
const reportScript = path.join(workerDir, "report.py");

export type ReportStatus = "RUNNING" | "COMPLETE" | "FAILED";

export interface ReportJob {
  status: ReportStatus;
  startedAt: number;
  finishedAt?: number;
  bundlePath?: string;
  metrics?: Record<string, unknown>;
  provenance?: Record<string, unknown>;
  error?: string;
}

const jobs = new Map<string, ReportJob>();

function pythonCmd(): string {
  const venvWin = path.join(workerDir, ".venv", "Scripts", "python.exe");
  const venvNix = path.join(workerDir, ".venv", "bin", "python");
  if (existsSync(venvWin)) return venvWin;
  if (existsSync(venvNix)) return venvNix;
  return process.platform === "win32" ? "python" : "python3";
}

export function reportsEnabled(): boolean {
  return !!process.env.DATABASE_URL;
}

export function getReport(code: string): ReportJob | undefined {
  return jobs.get(code);
}

/**
 * Start (or restart) report generation for a session. Idempotent-ish: a new run
 * regenerates a fresh bundle (FR-7.3.3). Returns the job in its RUNNING state.
 */
export function startReport(code: string): ReportJob {
  const existing = jobs.get(code);
  if (existing && existing.status === "RUNNING") return existing;

  const job: ReportJob = { status: "RUNNING", startedAt: Date.now() };
  jobs.set(code, job);

  const child = spawn(pythonCmd(), [reportScript, "--code", code], {
    env: process.env,
    cwd: workerDir,
  });

  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => (stdout += d.toString()));
  child.stderr.on("data", (d) => (stderr += d.toString()));

  child.on("error", (err) => {
    job.status = "FAILED";
    job.finishedAt = Date.now();
    job.error = `Failed to launch the Python worker: ${err.message}. Is Python installed?`;
  });

  child.on("close", (exitCode) => {
    job.finishedAt = Date.now();
    // The worker prints a JSON status object as its last stdout line.
    const lastLine = stdout.trim().split(/\r?\n/).pop() ?? "";
    let parsed: any = null;
    try {
      parsed = JSON.parse(lastLine);
    } catch {
      /* not JSON */
    }
    if (parsed && parsed.status === "COMPLETE") {
      job.status = "COMPLETE";
      job.bundlePath = parsed.bundle;
      job.metrics = parsed.metrics;
      job.provenance = parsed.provenance;
    } else {
      job.status = "FAILED";
      job.error =
        (parsed && parsed.reason) ||
        stderr.trim().split(/\r?\n/).pop() ||
        `Worker exited with code ${exitCode}.`;
    }
  });

  return job;
}
