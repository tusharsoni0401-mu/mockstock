/**
 * Phase 1 crash-recovery exit-criterion check (no browser/DB needed):
 *   1. Build a mid-TradingOpen game state with a filled trade, a resting bid
 *      (live cash reservation), and a partial fill (live asset reservation).
 *   2. Persist via the write-behind InMemoryLedgerStore, then "restart": rebuild
 *      a fresh GameSession purely from the persisted ledger (recover.ts).
 *   3. Assert the rebuilt state == pre-restart state (phase, round, balances,
 *      reservations, order book, open orders, last price, round stats, deadline).
 *   4. Assert stateless resume tokens still resolve after the rebuild and that
 *      forged / tampered / wrong-session / unknown tokens are rejected.
 *
 * Run with:  npm run verify:recovery
 */
import { DEFAULT_CONFIG } from "../config";
import { GameSession } from "../engine/gameSession";
import { rebuildSession, recoverSession } from "../engine/recover";
import { mintToken } from "../engine/tokens";
import { InMemoryLedgerStore } from "../persistence/ledgerStore";
import type { GameConfig } from "../types";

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
  const code = "RECOV1";
  // destroyFaces:0 → survival never destroys, so asset counts are deterministic.
  // Long window + no pre-trading countdown so we can stop cleanly mid-TradingOpen.
  const cfg: GameConfig = {
    ...DEFAULT_CONFIG,
    tradingWindowSeconds: 3600,
    preTradingSeconds: 0,
    survivalDestroyFaces: 0,
  };

  const store = new InMemoryLedgerStore();
  const hostToken = mintToken({ pid: code, sid: code, role: "host", iat: 1 });
  await store.createSession({ code, config: cfg, hostToken, createdAt: 1000, status: "active" });

  const session = new GameSession(code, cfg, hostToken, store, 1000);
  const a = session.addParticipant("Alice");
  const b = session.addParticipant("Bob");
  const c = session.addParticipant("Carol");
  const ids = { Alice: a.view.id, Bob: b.view.id, Carol: c.view.id };

  // Drive into round 1's TradingOpen and create a mix of fills + resting orders.
  session.startGame();
  session.payDividend();
  session.runSurvival();
  session.openTrading();
  check("phase is TradingOpen", session.getPublicState().phase === "TradingOpen");

  session.placeOrder(ids.Alice, "ask", 650, 1); // Alice sells 1
  session.placeOrder(ids.Bob, "bid", 700, 1); //   Bob takes it -> filled trade @ 650
  session.placeOrder(ids.Carol, "bid", 500, 1); // Carol bid rests -> cash reserved 500
  session.placeOrder(ids.Carol, "ask", 620, 2); // Carol asks 2 ...
  session.placeOrder(ids.Bob, "bid", 620, 1); //   ... Bob fills 1, 1 ask rests -> asset reserved 1

  // ---- capture pre-restart authoritative state ----
  const pre = {
    phase: session.getPublicState().phase,
    round: session.getPublicState().round,
    tradingEndsAt: session.getPublicState().tradingEndsAt,
    lastTradePriceCents: session.getPublicState().lastTradePriceCents,
    book: session.getBook(),
    roundStats: session.getRoundStats(),
    views: Object.fromEntries(
      Object.entries(ids).map(([n, id]) => [n, session.getParticipantView(id)]),
    ),
  };

  // ---- "restart": rebuild from the persisted ledger only ----
  const recs = await store.loadActiveSessions();
  check("session header persisted", recs.length === 1 && recs[0]!.code === code);
  const events = await store.loadAllEvents(code);
  eq("store events == live ledger", events, session.getLedger());

  const rebuilt = rebuildSession(recs[0]!, events);

  console.log("\n== Rebuilt state == pre-restart state ==");
  check("phase", rebuilt.getPublicState().phase === pre.phase, rebuilt.getPublicState().phase);
  check("round", rebuilt.getPublicState().round === pre.round, String(rebuilt.getPublicState().round));
  check(
    "tradingEndsAt preserved (FR-2.8)",
    rebuilt.getPublicState().tradingEndsAt === pre.tradingEndsAt,
    String(rebuilt.getPublicState().tradingEndsAt),
  );
  check(
    "lastTradePriceCents",
    rebuilt.getPublicState().lastTradePriceCents === pre.lastTradePriceCents,
    String(rebuilt.getPublicState().lastTradePriceCents),
  );
  eq("order book (bids+asks)", pre.book, rebuilt.getBook());
  eq("round stats / vwap", pre.roundStats, rebuilt.getRoundStats());

  for (const [name, id] of Object.entries(ids)) {
    eq(`${name} view (cash/assets/reservations/open orders)`, pre.views[name], rebuilt.getParticipantView(id));
  }

  // Exactly one grant_initial per participant (AC-1.3 — no duplicate grant on recovery).
  const grants = events.filter((e) => e.type === "grant_initial").length;
  check("exactly one grant_initial per participant", grants === 3, `grants=${grants}`);

  console.log("\n== Snapshot ⊕ tail recovery (FR-2.7) == full replay ==");
  const snapshot = await store.loadLatestSnapshot(code);
  check("a snapshot was written", snapshot !== null, `asOfSeq=${snapshot?.asOfSeq}`);
  const viaSnap = recoverSession(recs[0]!, snapshot, events);
  check("snapshot⊕tail phase", viaSnap.getPublicState().phase === pre.phase);
  check(
    "snapshot⊕tail tradingEndsAt",
    viaSnap.getPublicState().tradingEndsAt === pre.tradingEndsAt,
    String(viaSnap.getPublicState().tradingEndsAt),
  );
  eq("snapshot⊕tail order book", pre.book, viaSnap.getBook());
  for (const [name, id] of Object.entries(ids)) {
    eq(`snapshot⊕tail ${name} view`, pre.views[name], viaSnap.getParticipantView(id));
  }
  viaSnap.dispose();

  console.log("\n== Resume tokens across restart ==");
  check("Alice token still resolves after rebuild", rebuilt.participantIdForToken(a.token) === ids.Alice);
  check("Bob token still resolves after rebuild", rebuilt.participantIdForToken(b.token) === ids.Bob);

  // Forgery / tamper rejection (AC-1.5).
  const flipLast = (s: string) => s.slice(0, -1) + (s.at(-1) === "A" ? "B" : "A");
  check("tampered signature rejected", rebuilt.participantIdForToken(flipLast(a.token)) === undefined);
  const [body, sig] = a.token.split(".");
  check("tampered body rejected", rebuilt.participantIdForToken(flipLast(body!) + "." + sig) === undefined);
  const wrongSid = mintToken({ pid: ids.Alice, sid: "OTHER1", role: "student", iat: 1 });
  check("token for a different session rejected", rebuilt.participantIdForToken(wrongSid) === undefined);
  const unknownPid = mintToken({ pid: "ghost", sid: code, role: "student", iat: 1 });
  check("valid token for unknown participant rejected", rebuilt.participantIdForToken(unknownPid) === undefined);
  const hostAsStudent = mintToken({ pid: code, sid: code, role: "host", iat: 1 });
  check("host token rejected as student", rebuilt.participantIdForToken(hostAsStudent) === undefined);

  session.dispose();
  rebuilt.dispose();

  console.log(
    failures === 0 ? "\n✅ ALL RECOVERY CHECKS PASSED\n" : `\n❌ ${failures} RECOVERY CHECK(S) FAILED\n`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
