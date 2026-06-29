/**
 * Solo-play driver: creates a room, waits for a HUMAN student to join, then acts
 * as host AND spins up bot traders that post a two-sided book each round so the
 * human's buy/sell orders actually fill. Long (configurable) trading windows give
 * the human time to act. Targets the running dev server on :4000.
 *
 *   npx tsx src/scripts/demoPlay.ts [rounds] [holdSeconds] [nbots]
 *
 * Prints ROOM_CODE=XXXXXX once the room exists.
 */
import { io as ioc, type Socket as ClientSocket } from "socket.io-client";
import type { ParticipantView, PublicState } from "../types";

const BASE = process.env.BASE ?? "http://localhost:4000";
const ROUNDS = Number(process.argv[2] ?? 6);
const HOLD_MS = Number(process.argv[3] ?? 60) * 1000;
const NBOTS = Number(process.argv[4] ?? 6);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ri = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));
const fmt = (c: number | null | undefined) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);
function ack<T>(s: ClientSocket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => s.emit(event, payload, (r: T) => resolve(r)));
}

interface Bot {
  name: string;
  id: string;
  sock: ClientSocket;
  me: ParticipantView | null;
}

async function main(): Promise<void> {
  // 1. Create the room (long window so the host script controls close; no countdown;
  //    fat bot endowment so they can keep both sides of the book stocked).
  const created = (await (await fetch(`${BASE}/api/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config: { initialAssets: 20, initialCashCents: 50000, tradingWindowSeconds: 3600, preTradingSeconds: 0 } }),
  }).then((r) => r.json()))) as { code: string; hostToken: string };
  const CODE = created.code;

  console.log(`\n============================================`);
  console.log(`  ROOM_CODE=${CODE}`);
  console.log(`  Join as a student at http://localhost:5180`);
  console.log(`============================================\n`);

  // 2. Join bots (Lobby).
  const bots: Bot[] = [];
  for (let i = 1; i <= NBOTS; i++) {
    const name = `Bot ${String(i).padStart(2, "0")}`;
    const res = await fetch(`${BASE}/api/sessions/${CODE}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) continue;
    const body = (await res.json()) as { token: string; participantId: string };
    const sock = ioc(BASE, { auth: { role: "student", code: CODE, token: body.token }, transports: ["websocket"] });
    const bot: Bot = { name, id: body.participantId, sock, me: null };
    sock.on("me:update", (m: ParticipantView) => (bot.me = m));
    bots.push(bot);
  }

  // 3. Connect as host; watch state.
  const host = ioc(BASE, { auth: { role: "host", code: CODE, hostToken: created.hostToken }, transports: ["websocket"] });
  // `null as …` (not `: … = null`) so flow analysis keeps the union type; it's
  // reassigned only inside the socket callback below, which CFA can't see, so a
  // plain `null` initializer narrows reads of `state` to `never`.
  let state = null as PublicState | null;
  let trades = 0;
  host.on("session:state", (s: PublicState) => (state = s));
  host.on("trade:new", () => trades++);
  await wait(600);
  console.log(`Host connected. ${bots.filter((b) => b.sock.connected).length}/${NBOTS} bots ready.`);
  console.log(`Waiting for you to join as a student…\n`);

  const hc = (type: string) => ack<{ ok: boolean; error?: string }>(host, "host:command", { type });

  // 4. Wait for a human (participantCount beyond the bots), up to 15 minutes.
  for (let i = 0; i < 600; i++) {
    if ((state?.participantCount ?? 0) > bots.length) break;
    await wait(1500);
  }
  if ((state?.participantCount ?? 0) <= bots.length) {
    console.log("No human joined in time — exiting.");
    process.exit(0);
  }
  console.log(`Human joined! Starting the game (${ROUNDS} rounds, ${HOLD_MS / 1000}s windows).\n`);

  // 5. Run the rounds with bot liquidity.
  const postBook = async (target: number) => {
    for (const b of bots) {
      const me = b.me;
      if (!me) continue;
      const idx = bots.indexOf(b);
      if (idx % 2 === 0 && me.assetsAvailable > 0) {
        // sell side: asks ABOVE target → human buys by bidding into them
        await ack(b.sock, "student:placeOrder", { side: "ask", priceCents: target + ri(20, 120), quantity: 1 });
      } else if (idx % 2 === 1) {
        // buy side: bids BELOW target → human sells by asking into them
        const price = target - ri(20, 120);
        if (price >= 1 && me.cashAvailableCents >= price) {
          await ack(b.sock, "student:placeOrder", { side: "bid", priceCents: price, quantity: 1 });
        }
      }
      await wait(15);
    }
  };

  await hc("startGame");
  for (let r = 1; r <= ROUNDS; r++) {
    if (r > 1) await hc("nextRound");
    await hc("payDividend");
    await hc("runSurvival");
    await hc("openTrading");
    const target = 600 + r * 40; // gentle bubble: r1 $6.40 … r6 $8.40
    await wait(300);
    await postBook(target);
    console.log(`Round ${r}: window OPEN ${HOLD_MS / 1000}s — target ${fmt(target)} (FV $6.00). Trade now!`);
    await wait(HOLD_MS / 2);
    await postBook(target); // replenish mid-window
    await wait(HOLD_MS / 2);
    await hc("closeTrading");
    console.log(`Round ${r} closed. Total trades so far: ${trades}.`);
  }
  await hc("liquidate");
  await hc("endGame");
  console.log(`\n✅ Game over after ${ROUNDS} rounds — ${trades} trades. Open the host view / Generate Report to see the bubble.\n   (Bots stay connected; stop this process when done.)`);
  setInterval(() => {}, 1 << 30);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
