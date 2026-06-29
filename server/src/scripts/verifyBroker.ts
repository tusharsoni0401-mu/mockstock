/**
 * Broker mode exit-criterion checks (FR-4.7 / FR-6.5), no browser/DB needed:
 *   - FROM_BOOK: students' crossing orders do NOT auto-execute; the host confirms
 *     a bid↔ask match which settles at the maker price; self-trade / out-of-band /
 *     stale-reference confirms are rejected.
 *   - MANUAL_ENTRY: students cannot place book orders; the host enters trades;
 *     overdraw / oversell / self-trade are rejected pre-execution.
 *   - Broker fills carry executionMode="broker" and replay == live (conservation).
 *
 * Run with:  npm run verify:broker
 */
import { DEFAULT_CONFIG } from "../config";
import { GameSession } from "../engine/gameSession";
import { replayBalances } from "../engine/replay";
import type { GameConfig } from "../types";

let failures = 0;
function check(label: string, cond: boolean, detail = ""): void {
  if (!cond) failures++;
  console.log(`  [${cond ? "PASS" : "FAIL"}] ${label}${detail ? "  — " + detail : ""}`);
}

function openToTrading(s: GameSession): void {
  s.startGame();
  s.payDividend();
  s.runSurvival();
  s.openTrading();
}

function fromBookTests(): void {
  console.log("== Broker FROM_BOOK ==");
  const cfg: GameConfig = {
    ...DEFAULT_CONFIG,
    mechanism: "broker",
    brokerSubmode: "from_book",
    tradingWindowSeconds: 3600,
    preTradingSeconds: 0,
    survivalDestroyFaces: 0,
  };
  const s = new GameSession("BRKFB1", cfg, "host");
  const alice = s.addParticipant("Alice").view.id;
  const bob = s.addParticipant("Bob").view.id;
  openToTrading(s);

  const ask = s.placeOrder(alice, "ask", 650, 2); // Alice sells up to 2 @ 650
  const bid = s.placeOrder(bob, "bid", 700, 1); // Bob bids 1 @ 700 (crosses)
  check("both orders accepted", ask.ok && bid.ok);
  check("crossing orders did NOT auto-execute (no trade)", s.getPublicState().lastTradePriceCents === null);
  const book = s.getBook();
  check("book shows the resting crossed pair", book.bids.length === 1 && book.asks.length === 1);

  // Self-trade / band guards before the real match.
  const aliceBid = s.placeOrder(alice, "bid", 660, 1);
  check("self-trade rejected", s.brokerMatchFromBook(aliceBid.orderId!, ask.orderId!).error?.includes("SELF_TRADE") === true);
  s.cancelOrder(alice, aliceBid.orderId!);
  check(
    "out-of-band price rejected",
    s.brokerMatchFromBook(bid.orderId!, ask.orderId!, 640).ok === false,
  );

  // Real match: settles at the maker (ask) price, qty = min(remaining) = 1.
  const r = s.brokerMatchFromBook(bid.orderId!, ask.orderId!);
  check("host match approved", r.ok, r.error ?? "");
  check("settled at maker/ask price 650", s.getPublicState().lastTradePriceCents === 650);
  const bobView = s.getParticipantView(bob)!;
  const aliceView = s.getParticipantView(alice)!;
  check("Bob got the cup", bobView.assets === DEFAULT_CONFIG.initialAssets + 1);
  check("Bob paid 650", bobView.cashCents === cfg.initialCashCents + cfg.dividendCents * DEFAULT_CONFIG.initialAssets - 650);
  check("Alice sold a cup", aliceView.assets === DEFAULT_CONFIG.initialAssets - 1);
  check("ask remainder (1) still rests", s.getBook().asks.length === 1 && s.getBook().bids.length === 0);

  // Stale reference: the now-filled bid can't be matched again.
  check("stale bid ref rejected", s.brokerMatchFromBook(bid.orderId!, ask.orderId!).error?.includes("BROKER_REF_ORDER_GONE") === true);

  // executionMode tagging + conservation.
  const fills = s.getLedger().filter((e) => e.type === "trade_fill");
  check("trade_fill tagged executionMode=broker", fills.every((e) => (e.data as any).executionMode === "broker"));
  const replay = replayBalances(s.getLedger());
  check(
    "replay == live (broker conservation)",
    replay.get(bob)!.cashCents === bobView.cashCents && replay.get(alice)!.assets === aliceView.assets,
  );
  s.dispose();
}

function manualEntryTests(): void {
  console.log("\n== Broker MANUAL_ENTRY ==");
  const cfg: GameConfig = {
    ...DEFAULT_CONFIG,
    mechanism: "broker",
    brokerSubmode: "manual_entry",
    tradingWindowSeconds: 3600,
    preTradingSeconds: 0,
    survivalDestroyFaces: 0,
  };
  const s = new GameSession("BRKME1", cfg, "host");
  const alice = s.addParticipant("Alice").view.id;
  const bob = s.addParticipant("Bob").view.id;
  openToTrading(s);

  check("students cannot place orders", s.placeOrder(alice, "ask", 650, 1).ok === false);

  check("self-trade rejected", s.brokerManualEntry(alice, alice, 1, 650).error?.includes("SELF_TRADE") === true);
  // Oversell: buyer can easily afford (low price) but seller lacks that many cups.
  check(
    "oversell rejected (seller lacks cups)",
    s.brokerManualEntry(alice, bob, DEFAULT_CONFIG.initialAssets + 1, 100).error?.includes("INSUFFICIENT_ASSETS") === true,
  );
  // Overdraw: in-range price the buyer still can't afford (qty×price > available cash).
  check(
    "overdraw rejected (buyer cannot afford)",
    s.brokerManualEntry(bob, alice, 1, 3000).error?.includes("INSUFFICIENT_CASH") === true,
  );

  const before = s.getParticipantView(bob)!.cashCents;
  const r = s.brokerManualEntry(bob, alice, 2, 650); // Bob buys 2 from Alice @ 650
  check("manual trade settles", r.ok, r.error ?? "");
  const bobView = s.getParticipantView(bob)!;
  const aliceView = s.getParticipantView(alice)!;
  check("Bob +2 cups", bobView.assets === DEFAULT_CONFIG.initialAssets + 2);
  check("Bob −1300 cash", bobView.cashCents === before - 1300);
  check("Alice −2 cups, +1300 cash", aliceView.assets === DEFAULT_CONFIG.initialAssets - 2);

  const replay = replayBalances(s.getLedger());
  check("replay == live (manual conservation)", replay.get(bob)!.assets === bobView.assets);
  s.dispose();
}

fromBookTests();
manualEntryTests();
console.log(failures === 0 ? "\n✅ ALL BROKER CHECKS PASSED\n" : `\n❌ ${failures} BROKER CHECK(S) FAILED\n`);
process.exit(failures === 0 ? 0 : 1);
