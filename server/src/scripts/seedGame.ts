/**
 * Seed a complete 10-round game into the configured store (Postgres when
 * DATABASE_URL is set, else in-memory) so the analytics worker / Generate Report
 * flow has a finished session to run against. Plays a deliberate bubble: prices
 * rise above the $6 FV, peak mid-game, then crash back toward FV.
 *
 *   npm run seed
 *
 * Prints the seeded session code on the last line.
 */
try {
  (process as NodeJS.Process & { loadEnvFile?: (p?: string) => void }).loadEnvFile?.();
} catch {
  /* no .env */
}

import { makeLedgerStore } from "../persistence";
import { sessionManager } from "../sessionManager";

async function main(): Promise<void> {
  const store = await makeLedgerStore();
  sessionManager.setStore(store);

  // High endowment so qty-1 trades never starve; defaults keep FV constant at $6.
  const session = await sessionManager.createSession({
    initialAssets: 10,
    initialCashCents: 50000,
    tradingWindowSeconds: 3600,
    preTradingSeconds: 0,
  });
  const code = session.code;
  const players = ["Alice", "Bob", "Carol", "Dan"].map((n) => session.addParticipant(n).view.id);

  // Bubble price path (cents): above FV=600, peak ~round 5, crash to 600.
  const path = [650, 700, 760, 820, 850, 800, 730, 660, 620, 600];

  session.startGame();
  for (let round = 1; round <= 10; round++) {
    if (round > 1) session.nextRound();
    session.payDividend();
    session.runSurvival();
    session.openTrading();
    const price = path[round - 1]!;
    // Two trades per round, rotating buyer/seller to spread wealth.
    for (let k = 0; k < 2; k++) {
      const seller = players[(round + k) % players.length]!;
      const buyer = players[(round + k + 1) % players.length]!;
      session.placeOrder(seller, "ask", price, 1);
      session.placeOrder(buyer, "bid", price, 1); // crosses → fills at the ask
    }
    session.closeTrading("host");
  }
  session.liquidate();
  session.endGame();

  await store.flush();
  await store.close?.();
  console.log(`Seeded finished game. Ledger events: ${session.getLedger().length}`);
  console.log(`SEED_CODE=${code}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
