/**
 * Integration test for the analytics report pipeline (opt-in; needs DATABASE_URL):
 * seeds a short bubble game into Postgres, runs the Node→Python report worker via
 * startReport(), asserts it completes with sane metrics, then cleans up.
 *
 *   npm run smoke:report
 *
 * Skips (exit 0) when DATABASE_URL is unset so offline CI stays green.
 */
try {
  (process as NodeJS.Process & { loadEnvFile?: (p?: string) => void }).loadEnvFile?.();
} catch {
  /* no .env */
}

import { Pool } from "pg";
import { makeLedgerStore } from "../persistence";
import { sessionManager } from "../sessionManager";
import { getReport, startReport } from "../reports";

let failures = 0;
function check(label: string, cond: boolean, detail = ""): void {
  if (!cond) failures++;
  console.log(`  [${cond ? "PASS" : "FAIL"}] ${label}${detail ? "  — " + detail : ""}`);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function cleanup(url: string, code: string): Promise<void> {
  const raw = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
  try {
    await raw.query(`alter table ledger_event disable trigger trg_ledger_immutable`);
    await raw.query(`delete from ledger_event where session_code = $1`, [code]);
    await raw.query(`alter table ledger_event enable trigger trg_ledger_immutable`);
    await raw.query(`delete from state_snapshot where session_code = $1`, [code]);
    await raw.query(`delete from game_session where code = $1`, [code]);
  } finally {
    await raw.end();
  }
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("ℹ️  DATABASE_URL not set — skipping report pipeline test (offline OK).");
    process.exit(0);
  }

  const store = await makeLedgerStore();
  sessionManager.setStore(store);
  const session = await sessionManager.createSession({
    initialAssets: 8,
    initialCashCents: 40000,
    tradingWindowSeconds: 3600,
    preTradingSeconds: 0,
  });
  const code = session.code;
  const ids = ["A", "B", "C"].map((n) => session.addParticipant(n).view.id);
  const path = [650, 720, 800, 700, 600];
  session.startGame();
  for (let r = 1; r <= 5; r++) {
    if (r > 1) session.nextRound();
    session.payDividend();
    session.runSurvival();
    session.openTrading();
    session.placeOrder(ids[r % 3]!, "ask", path[r - 1]!, 1);
    session.placeOrder(ids[(r + 1) % 3]!, "bid", path[r - 1]!, 1);
    session.closeTrading("host");
  }
  session.liquidate();
  session.endGame();
  await store.flush();
  console.log(`Seeded ${code} (${session.getLedger().length} events). Generating report…`);

  startReport(code);
  let job = getReport(code);
  for (let i = 0; i < 60 && job?.status === "RUNNING"; i++) {
    await wait(1000);
    job = getReport(code);
  }

  check("report completed", job?.status === "COMPLETE", job?.status + (job?.error ? ` (${job.error})` : ""));
  const m = (job?.metrics ?? {}) as Record<string, any>;
  check("has gini", typeof m.gini === "number", String(m.gini));
  check("has bubble amplitude", typeof m.bubbleAmplitudeCents === "number", String(m.bubbleAmplitudeCents));
  check("amplitude is positive (prices bubbled above FV)", (m.bubbleAmplitudeCents ?? 0) > 0);
  check("has RAD", typeof m.rad === "number", String(m.rad));
  check("bundle path present", !!job?.bundlePath, job?.bundlePath ?? "");

  await cleanup(url, code);
  await store.close?.();
  console.log(failures === 0 ? "\n✅ REPORT PIPELINE TEST PASSED\n" : `\n❌ ${failures} CHECK(S) FAILED\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
