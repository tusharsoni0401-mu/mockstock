/**
 * End-to-end transport smoke test. Boots the real HTTP+Socket.IO server in-process,
 * creates a session over REST, connects one host + two student sockets, drives a
 * full game, and asserts a real trade flows through the socket layer and the game
 * reaches GameOver.
 *
 * Run with:  npm run smoke   (no external server needed — it starts its own)
 */
import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import { io as ioc, type Socket as ClientSocket } from "socket.io-client";
import { router } from "../routes";
import { initSockets } from "../sockets";
import type { ParticipantView, PublicState, TickerEntry } from "../types";
import type { PlaceResult } from "../engine/gameSession";

type CommandResult = { ok: boolean; error?: string };

const PORT = 4123;
let failures = 0;
function check(label: string, cond: boolean, detail = ""): void {
  if (!cond) failures++;
  console.log(`  [${cond ? "PASS" : "FAIL"}] ${label}${detail ? "  — " + detail : ""}`);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function emitAck<T>(socket: ClientSocket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => socket.emit(event, payload, (r: T) => resolve(r)));
}

async function main(): Promise<void> {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use("/api", router);
  const httpServer = createServer(app);
  const io = new Server(httpServer, { cors: { origin: "*" } });
  initSockets(io);
  await new Promise<void>((r) => httpServer.listen(PORT, r));

  const base = `http://localhost:${PORT}`;

  // Create a session + join two students over REST. Disable the pre-trading
  // countdown here so trading opens immediately (the countdown path is covered
  // by verifyConfig.ts).
  const created = (await (
    await fetch(`${base}/api/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config: { preTradingSeconds: 0 } }),
    })
  ).json()) as {
    code: string;
    hostToken: string;
  };
  check("session created", !!created.code, `code=${created.code}`);

  const join = async (name: string) =>
    (await (
      await fetch(`${base}/api/sessions/${created.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      })
    ).json()) as { token: string; participantId: string };

  const alice = await join("Alice");
  const bob = await join("Bob");
  check("two students joined", !!alice.token && !!bob.token);

  // Connect sockets.
  const host = ioc(base, { auth: { role: "host", code: created.code, hostToken: created.hostToken }, transports: ["websocket"] });
  const aliceSock = ioc(base, { auth: { role: "student", code: created.code, token: alice.token }, transports: ["websocket"] });
  const bobSock = ioc(base, { auth: { role: "student", code: created.code, token: bob.token }, transports: ["websocket"] });

  const store: { lastState: PublicState | null; aliceView: ParticipantView | null } = {
    lastState: null,
    aliceView: null,
  };
  const trades: TickerEntry[] = [];
  host.on("session:state", (s: PublicState) => (store.lastState = s));
  aliceSock.on("me:update", (m: ParticipantView) => (store.aliceView = m));
  host.on("trade:new", (t: TickerEntry) => trades.push(t));

  await wait(300);
  check("sockets connected", host.connected && aliceSock.connected && bobSock.connected);

  const hc = (type: string) => emitAck<CommandResult>(host, "host:command", { type });

  // Round 1: dividend -> survival -> open trading.
  check("startGame", (await hc("startGame")).ok);
  check("payDividend", (await hc("payDividend")).ok);
  check("runSurvival", (await hc("runSurvival")).ok);
  check("openTrading", (await hc("openTrading")).ok);
  await wait(150);
  check("phase is TradingOpen", store.lastState?.phase === "TradingOpen", store.lastState?.phase);

  // Alice asks 1 @ $6.50; Bob bids 1 @ $7.00 -> should fill at $6.50 (Alice's resting price).
  const ask = await emitAck<PlaceResult>(aliceSock, "student:placeOrder", { side: "ask", priceCents: 650, quantity: 1 });
  check("Alice ask accepted", ask.ok, ask.error);
  const bid = await emitAck<PlaceResult>(bobSock, "student:placeOrder", { side: "bid", priceCents: 700, quantity: 1 });
  check("Bob bid accepted + filled", bid.ok && (bid.filledQty ?? 0) === 1, `filled=${bid.filledQty}`);
  await wait(150);
  check("trade broadcast at resting price $6.50", trades.some((t) => t.priceCents === 650), JSON.stringify(trades));

  // Reject paths.
  const badQty = await emitAck<PlaceResult>(aliceSock, "student:placeOrder", { side: "ask", priceCents: 600, quantity: 0 });
  check("zero-qty rejected", !badQty.ok);
  const overSell = await emitAck<PlaceResult>(aliceSock, "student:placeOrder", { side: "ask", priceCents: 600, quantity: 999 });
  check("over-inventory ask rejected", !overSell.ok, overSell.error);

  check("Alice cash rose after selling", (store.aliceView?.cashCents ?? 0) > 2000 + 400, `cash=${store.aliceView?.cashCents}`);

  // Regression: a resting order must be cleared on the client's me-view when the
  // window closes (closeTrading must push a participant update, else the UI shows
  // stale "open" orders whose Cancel button does nothing).
  const resting = await emitAck<PlaceResult>(aliceSock, "student:placeOrder", { side: "ask", priceCents: 5000, quantity: 1 });
  check("Alice places a non-marketable resting ask", resting.ok, resting.error);
  await wait(120);
  check("Alice me-view shows 1 open order", (store.aliceView?.openOrders.length ?? 0) === 1, `open=${store.aliceView?.openOrders.length}`);

  check("closeTrading", (await hc("closeTrading")).ok);
  await wait(150);
  check("window close clears open orders via me:update", (store.aliceView?.openOrders.length ?? -1) === 0, `open=${store.aliceView?.openOrders.length}`);
  check("window close releases asset escrow", (store.aliceView?.assetsReserved ?? -1) === 0, `reserved=${store.aliceView?.assetsReserved}`);

  // Fast-forward rounds 2..10.
  for (let r = 2; r <= 10; r++) {
    check(`r${r} nextRound`, (await hc("nextRound")).ok);
    await hc("payDividend");
    await hc("runSurvival");
    await hc("openTrading");
    await hc("closeTrading");
  }
  check("liquidate", (await hc("liquidate")).ok);
  check("endGame", (await hc("endGame")).ok);
  await wait(150);
  check("phase is GameOver", store.lastState?.phase === "GameOver", store.lastState?.phase);

  host.close();
  aliceSock.close();
  bobSock.close();
  io.close();
  httpServer.close();

  console.log(failures === 0 ? "\n✅ TRANSPORT SMOKE TEST PASSED\n" : `\n❌ ${failures} CHECK(S) FAILED\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
