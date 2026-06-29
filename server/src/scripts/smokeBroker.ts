/**
 * Socket-level broker mode test. Boots the real HTTP+Socket.IO server in-process
 * and exercises both broker sub-modes over real WebSockets:
 *   - FROM_BOOK: students' crossing orders rest (no auto-match); the host receives
 *     a broker:update and confirms host:brokerMatch → a trade broadcasts.
 *   - MANUAL_ENTRY: students cannot place orders; host:brokerTrade settles a trade.
 *
 * Run with:  npm run smoke:broker
 */
import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import { io as ioc, type Socket as ClientSocket } from "socket.io-client";
import { router } from "../routes";
import { initSockets } from "../sockets";
import type { BrokerState, PublicState, TickerEntry } from "../types";
import type { PlaceResult } from "../engine/gameSession";

type CommandResult = { ok: boolean; error?: string };
const PORT = 4137;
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

  const createSession = async (cfg: Record<string, unknown>) =>
    (await (await fetch(`${base}/api/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config: cfg }),
    })).json()) as { code: string; hostToken: string };
  const join = async (code: string, name: string) =>
    (await (await fetch(`${base}/api/sessions/${code}/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    })).json()) as { token: string; participantId: string };

  // ---------- FROM_BOOK over sockets ----------
  console.log("== FROM_BOOK (sockets) ==");
  const s1 = await createSession({ mechanism: "broker", brokerSubmode: "from_book", preTradingSeconds: 0, survivalDestroyFaces: 0 });
  const a = await join(s1.code, "Alice");
  const b = await join(s1.code, "Bob");
  const host = ioc(base, { auth: { role: "host", code: s1.code, hostToken: s1.hostToken }, transports: ["websocket"] });
  const aliceSock = ioc(base, { auth: { role: "student", code: s1.code, token: a.token }, transports: ["websocket"] });
  const bobSock = ioc(base, { auth: { role: "student", code: s1.code, token: b.token }, transports: ["websocket"] });

  let broker: BrokerState | null = null;
  const trades: TickerEntry[] = [];
  let state: PublicState | null = null;
  host.on("broker:update", (bs: BrokerState) => (broker = bs));
  host.on("session:state", (st: PublicState) => (state = st));
  host.on("trade:new", (t: TickerEntry) => trades.push(t));
  await wait(300);
  check("sockets connected", host.connected && aliceSock.connected && bobSock.connected);

  const hc = (type: string) => emitAck<CommandResult>(host, "host:command", { type });
  await hc("startGame");
  await hc("payDividend");
  await hc("runSurvival");
  await hc("openTrading");
  await wait(120);
  check("phase TradingOpen", (state as PublicState | null)?.phase === "TradingOpen");

  const ask = await emitAck<PlaceResult>(aliceSock, "student:placeOrder", { side: "ask", priceCents: 650, quantity: 1 });
  const bid = await emitAck<PlaceResult>(bobSock, "student:placeOrder", { side: "bid", priceCents: 700, quantity: 1 });
  check("orders accepted, NOT auto-filled", ask.ok && bid.ok && (bid.filledQty ?? 0) === 0, `filled=${bid.filledQty}`);
  await wait(150);
  const bk = broker as BrokerState | null;
  check("host received broker:update with resting pair", !!bk && bk.bids.length === 1 && bk.asks.length === 1);

  const match = await emitAck<CommandResult>(host, "host:brokerMatch", {
    bidOrderId: bk!.bids[0]!.id,
    askOrderId: bk!.asks[0]!.id,
  });
  check("host:brokerMatch approved", match.ok, match.error);
  await wait(150);
  check("trade broadcast at maker price 650", trades.some((t) => t.priceCents === 650), JSON.stringify(trades));

  host.close();
  aliceSock.close();
  bobSock.close();

  // ---------- MANUAL_ENTRY over sockets ----------
  console.log("\n== MANUAL_ENTRY (sockets) ==");
  const s2 = await createSession({ mechanism: "broker", brokerSubmode: "manual_entry", preTradingSeconds: 0, survivalDestroyFaces: 0 });
  const c = await join(s2.code, "Carol");
  const d = await join(s2.code, "Dan");
  const host2 = ioc(base, { auth: { role: "host", code: s2.code, hostToken: s2.hostToken }, transports: ["websocket"] });
  const carolSock = ioc(base, { auth: { role: "student", code: s2.code, token: c.token }, transports: ["websocket"] });
  const trades2: TickerEntry[] = [];
  host2.on("trade:new", (t: TickerEntry) => trades2.push(t));
  await wait(300);

  const hc2 = (type: string) => emitAck<CommandResult>(host2, "host:command", { type });
  await hc2("startGame");
  await hc2("payDividend");
  await hc2("runSurvival");
  await hc2("openTrading");
  await wait(120);

  const studentOrder = await emitAck<PlaceResult>(carolSock, "student:placeOrder", { side: "ask", priceCents: 650, quantity: 1 });
  check("student order rejected in manual mode", !studentOrder.ok, studentOrder.error);

  const trade = await emitAck<CommandResult>(host2, "host:brokerTrade", {
    buyerId: d.participantId,
    sellerId: c.participantId,
    quantity: 2,
    priceCents: 650,
  });
  check("host:brokerTrade settled", trade.ok, trade.error);
  await wait(150);
  check("manual trade broadcast at 650", trades2.some((t) => t.priceCents === 650 && t.quantity === 2));

  host2.close();
  carolSock.close();
  io.close();
  httpServer.close();

  console.log(failures === 0 ? "\n✅ BROKER SOCKET TEST PASSED\n" : `\n❌ ${failures} CHECK(S) FAILED\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
