/**
 * Phase 1 LIVE Postgres durability check (opt-in — requires DATABASE_URL):
 *   1. Run a game against the real PostgresLedgerStore (write-behind), flush.
 *   2. "Restart": open a FRESH store, load the session + snapshot + events from
 *      Postgres, rebuild the engine, and assert recovered == pre-crash state.
 *   3. Assert the ledger is append-only (UPDATE/DELETE rejected by the trigger).
 *   4. Clean up the test rows.
 *
 * Set the connection string in server/.env (gitignored), then run:
 *   npm run verify:db
 * If DATABASE_URL is unset, this script skips (exit 0) so offline CI stays green.
 */
import { Pool } from "pg";
import { DEFAULT_CONFIG } from "../config";
import { GameSession } from "../engine/gameSession";
import { recoverSession } from "../engine/recover";
import { replayBalances } from "../engine/replay";
import { mintToken } from "../engine/tokens";
import { PostgresLedgerStore } from "../persistence/postgresLedgerStore";
import type { GameConfig } from "../types";

// Load server/.env if present (cwd is the server package dir under npm scripts).
try {
  (process as NodeJS.Process & { loadEnvFile?: (p?: string) => void }).loadEnvFile?.(".env");
} catch {
  /* no .env — rely on the ambient environment */
}

let failures = 0;
function check(label: string, cond: boolean, detail = ""): void {
  const tag = cond ? "PASS" : "FAIL";
  if (!cond) failures++;
  console.log(`  [${tag}] ${label}${detail ? "  — " + detail : ""}`);
}
function eq(label: string, a: unknown, b: unknown): void {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  check(label, sa === sb, sa === sb ? "" : `\n      pre=${sa}\n      post=${sb}`);
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("ℹ️  DATABASE_URL not set — skipping live Postgres check (offline OK).");
    process.exit(0);
  }

  const code = `DBTEST_${Date.now()}`;
  const cfg: GameConfig = {
    ...DEFAULT_CONFIG,
    tradingWindowSeconds: 3600,
    preTradingSeconds: 0,
    survivalDestroyFaces: 0,
  };

  const store = new PostgresLedgerStore(url);
  await store.init();
  console.log(`Connected. Test session code: ${code}`);

  const hostToken = mintToken({ pid: code, sid: code, role: "host", iat: 1 });
  await store.createSession({ code, config: cfg, hostToken, createdAt: Date.now(), status: "active" });

  const session = new GameSession(code, cfg, hostToken, store, Date.now());
  const a = session.addParticipant("Alice");
  const b = session.addParticipant("Bob");
  const c = session.addParticipant("Carol");
  const ids = { Alice: a.view.id, Bob: b.view.id, Carol: c.view.id };

  session.startGame();
  session.payDividend();
  session.runSurvival();
  session.openTrading();
  session.placeOrder(ids.Alice, "ask", 650, 1);
  session.placeOrder(ids.Bob, "bid", 700, 1); // filled trade @ 650
  session.placeOrder(ids.Carol, "bid", 500, 1); // resting bid (cash reserved)
  session.placeOrder(ids.Carol, "ask", 620, 2);
  session.placeOrder(ids.Bob, "bid", 620, 1); // partial fill; 1 ask rests

  const pre = {
    phase: session.getPublicState().phase,
    round: session.getPublicState().round,
    tradingEndsAt: session.getPublicState().tradingEndsAt,
    book: session.getBook(),
    views: Object.fromEntries(Object.entries(ids).map(([n, id]) => [n, session.getParticipantView(id)])),
  };

  // Ensure every write-behind event + snapshot is durable.
  await store.flush();
  console.log("Flushed write-behind buffer to Postgres.");

  // ---- "restart": fresh store reads from Postgres ----
  const store2 = new PostgresLedgerStore(url);
  await store2.init();
  const recs = await store2.loadActiveSessions();
  const rec = recs.find((r) => r.code === code);
  check("session row persisted + loadable", !!rec, `found ${recs.length} active session(s)`);
  if (!rec) {
    await cleanup(url, code);
    process.exit(1);
  }
  const events = await store2.loadAllEvents(code);
  const snapshot = await store2.loadLatestSnapshot(code);
  check("events persisted", events.length > 0, `${events.length} events`);
  check("snapshot persisted", snapshot !== null, `asOfSeq=${snapshot?.asOfSeq}`);

  const rebuilt = recoverSession(rec, snapshot, events, store2);

  console.log("\n== Recovered-from-Postgres == pre-restart ==");
  check("phase", rebuilt.getPublicState().phase === pre.phase, rebuilt.getPublicState().phase);
  check("round", rebuilt.getPublicState().round === pre.round);
  check("tradingEndsAt (FR-2.8)", rebuilt.getPublicState().tradingEndsAt === pre.tradingEndsAt);
  eq("order book", pre.book, rebuilt.getBook());
  for (const [name, id] of Object.entries(ids)) {
    eq(`${name} view`, pre.views[name], rebuilt.getParticipantView(id));
  }

  // Replay-from-DB == live balances (the P0 guarantee, now over real Postgres).
  const replay = replayBalances(events);
  let allMatch = true;
  for (const id of Object.values(ids)) {
    const live = session.getParticipantView(id)!;
    const r = replay.get(id)!;
    if (r.cashCents !== live.cashCents || r.assets !== live.assets) allMatch = false;
  }
  check("replay(DB events) == live balances", allMatch);

  // ---- append-only enforcement ----
  console.log("\n== Append-only ledger ==");
  const raw = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
  let updateRejected = false;
  let deleteRejected = false;
  try {
    await raw.query(`update ledger_event set type = 'tampered' where session_code = $1 and seq = 0`, [code]);
  } catch {
    updateRejected = true;
  }
  try {
    await raw.query(`delete from ledger_event where session_code = $1 and seq = 0`, [code]);
  } catch {
    deleteRejected = true;
  }
  check("UPDATE on ledger_event rejected", updateRejected);
  check("DELETE on ledger_event rejected", deleteRejected);
  await raw.end();

  // ---- cleanup ----
  await cleanup(url, code);
  session.dispose();
  rebuilt.dispose();
  await store.close();
  await store2.close();

  console.log(failures === 0 ? "\n✅ ALL LIVE DB CHECKS PASSED\n" : `\n❌ ${failures} DB CHECK(S) FAILED\n`);
  process.exit(failures === 0 ? 0 : 1);
}

async function cleanup(url: string, code: string): Promise<void> {
  const raw = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
  try {
    // The append-only trigger blocks DELETE; disable it for owner-driven cleanup.
    await raw.query(`alter table ledger_event disable trigger trg_ledger_immutable`);
    await raw.query(`delete from ledger_event where session_code = $1`, [code]);
    await raw.query(`alter table ledger_event enable trigger trg_ledger_immutable`);
    await raw.query(`delete from state_snapshot where session_code = $1`, [code]);
    await raw.query(`delete from game_session where code = $1`, [code]);
  } catch (err) {
    console.error("Cleanup error:", err);
  } finally {
    await raw.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
