/**
 * Phase 0 exit-criterion check (no browser needed):
 *   1. Run a scripted 10-round game with real trades.
 *   2. Assert ledger-replay from seq=0 reproduces the live engine balances exactly.
 *   3. Assert conservation: total cash only moves by dividends + liquidation;
 *      total assets only fall by destruction + liquidation.
 *
 * Run with:  npm run verify
 */
import { DEFAULT_CONFIG } from "../config";
import { GameSession } from "../engine/gameSession";
import { replayBalances } from "../engine/replay";
import { fvAtStartOfRoundCents } from "../engine/fundamentalValue";
import type { GameConfig } from "../types";

let failures = 0;
function check(label: string, cond: boolean, detail = ""): void {
  const tag = cond ? "PASS" : "FAIL";
  if (!cond) failures++;
  console.log(`  [${tag}] ${label}${detail ? "  — " + detail : ""}`);
}

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function main(): void {
  // Long window we always close manually; no pre-trading countdown so trading
  // opens immediately for this synchronous scripted run.
  const cfg: GameConfig = { ...DEFAULT_CONFIG, tradingWindowSeconds: 3600, preTradingSeconds: 0 };
  const session = new GameSession("TESTAB", cfg, "host-token");

  console.log("== Fundamental value (default params) ==");
  for (let n = 1; n <= cfg.totalRounds; n++) {
    const fv = fvAtStartOfRoundCents(n, cfg);
    check(`FV round ${n} = $6.00`, fv === 600, dollars(fv));
  }

  const a = session.addParticipant("Alice");
  const b = session.addParticipant("Bob");
  const c = session.addParticipant("Carol");
  const ids = { Alice: a.view.id, Bob: b.view.id, Carol: c.view.id };

  const initialCashTotal = cfg.initialCashCents * 3;
  const initialAssetsTotal = cfg.initialAssets * 3;

  session.startGame();

  let totalDividends = 0;
  let totalLiquidation = 0;

  for (let round = 1; round <= cfg.totalRounds; round++) {
    if (round > 1) session.nextRound(); // TradingClosed -> RoundStart for the new round
    const before = snapshotCash(session, ids);
    session.payDividend();
    const after = snapshotCash(session, ids);
    totalDividends += sum(after) - sum(before);

    session.runSurvival();
    session.openTrading();

    // Some speculative trades each round (orders may be rejected if a player ran
    // out of assets/cash — that's fine, we just exercise the matching engine).
    if (round % 2 === 1) {
      // Bob bids above FV; Alice sells into it -> trade at Alice's resting ask price.
      session.placeOrder(ids.Alice, "ask", 650, 1);
      session.placeOrder(ids.Bob, "bid", 700, 1); // crosses, fills at 650 (price improvement to Bob)
      // Carol posts a bid that rests (no taker).
      session.placeOrder(ids.Carol, "bid", 500, 1);
    } else {
      // Partial-fill exercise: Carol asks 2 @ 620, Bob bids 1 @ 620 (fills 1, leaves 1 resting).
      session.placeOrder(ids.Carol, "ask", 620, 2);
      session.placeOrder(ids.Bob, "bid", 620, 1);
    }

    session.closeTrading("host"); // also cancels/releases any resting orders
  }

  // Final round complete -> liquidate.
  const beforeLiq = snapshotCash(session, ids);
  session.liquidate();
  const afterLiq = snapshotCash(session, ids);
  totalLiquidation = sum(afterLiq) - sum(beforeLiq);
  session.endGame();

  console.log("\n== Replay vs live balances ==");
  const replay = replayBalances(session.getLedger());
  let allMatch = true;
  for (const [name, id] of Object.entries(ids)) {
    const live = session.getParticipantView(id)!;
    const r = replay.get(id)!;
    const ok = r.cashCents === live.cashCents && r.assets === live.assets;
    allMatch = allMatch && ok;
    check(
      `${name}: replay == live`,
      ok,
      `live cash=${dollars(live.cashCents)} assets=${live.assets} | replay cash=${dollars(r.cashCents)} assets=${r.assets}`,
    );
  }
  check("all balances reconstructable from the ledger", allMatch);

  console.log("\n== Conservation ==");
  const liveCashTotal = Object.values(ids).reduce(
    (s, id) => s + session.getParticipantView(id)!.cashCents,
    0,
  );
  const liveAssetsTotal = Object.values(ids).reduce(
    (s, id) => s + session.getParticipantView(id)!.assets,
    0,
  );
  // Every trade conserves cash & assets, so the only deltas are dividends in,
  // liquidation in, destruction out, and the assets removed at liquidation.
  const expectedCash = initialCashTotal + totalDividends + totalLiquidation;
  check(
    "total cash == initial + dividends + liquidation",
    liveCashTotal === expectedCash,
    `live=${dollars(liveCashTotal)} expected=${dollars(expectedCash)}`,
  );
  check(
    "all assets gone after liquidation",
    liveAssetsTotal === 0,
    `assets remaining=${liveAssetsTotal} (started ${initialAssetsTotal})`,
  );

  console.log(
    `\nLedger size: ${session.getLedger().length} events | dividends paid: ${dollars(totalDividends)} | liquidation paid: ${dollars(totalLiquidation)}`,
  );
  console.log(failures === 0 ? "\n✅ ALL CHECKS PASSED\n" : `\n❌ ${failures} CHECK(S) FAILED\n`);
  process.exit(failures === 0 ? 0 : 1);
}

function snapshotCash(s: GameSession, ids: Record<string, string>): number[] {
  return Object.values(ids).map((id) => s.getParticipantView(id)!.cashCents);
}
function sum(xs: number[]): number {
  return xs.reduce((a, x) => a + x, 0);
}

main();
