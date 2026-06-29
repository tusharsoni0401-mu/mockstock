/**
 * Demo driver: joins N bot students to an EXISTING session, then (as host) drives
 * a configurable number of rounds while the bots trade, escalating prices above the
 * $6 fundamental value so the bubble is visible on the professor dashboard. Stops
 * (pauses) after the requested rounds without liquidating, and keeps the bots
 * connected so the dashboard stays populated for inspection.
 *
 *   npx tsx src/scripts/demoBots.ts <CODE> <HOST_TOKEN> [rounds] [nbots]
 *
 * Needs the host token because host phase commands are credential-gated.
 */
import { io as ioc, type Socket as ClientSocket } from "socket.io-client";
import type { ParticipantView, PublicState } from "../types";

const BASE = process.env.BASE ?? "http://localhost:4000";
const CODE = (process.argv[2] ?? "").toUpperCase();
const HOST_TOKEN = process.argv[3] ?? process.env.HOST_TOKEN ?? "";
const ROUNDS = Number(process.argv[4] ?? 4);
const NBOTS = Number(process.argv[5] ?? 10);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ri = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));
const fmt = (c: number | null | undefined) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);

function ack<T>(s: ClientSocket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => s.emit(event, payload, (r: T) => resolve(r)));
}

async function joinBot(name: string): Promise<{ token: string; id: string } | null> {
  const res = await fetch(`${BASE}/api/sessions/${CODE}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    console.error(`  join failed for ${name}: ${body.error ?? res.status}`);
    return null;
  }
  const body = (await res.json()) as { token: string; participantId: string };
  return { token: body.token, id: body.participantId };
}

interface Bot {
  name: string;
  id: string;
  sock: ClientSocket;
  me: ParticipantView | null;
}

async function main(): Promise<void> {
  if (!CODE || !HOST_TOKEN) {
    console.error("Usage: tsx src/scripts/demoBots.ts <CODE> <HOST_TOKEN> [rounds] [nbots]");
    process.exit(1);
  }

  // Confirm the session is joinable.
  const stateRes = await fetch(`${BASE}/api/sessions/${CODE}`);
  if (!stateRes.ok) {
    console.error(`Session ${CODE} not found on ${BASE}.`);
    process.exit(1);
  }
  const { state } = (await stateRes.json()) as { state: PublicState };
  if (state.phase !== "Lobby") {
    console.error(`Session ${CODE} is in phase "${state.phase}" — bots can only join during Lobby. Create a fresh room.`);
    process.exit(1);
  }
  console.log(`Joining ${NBOTS} bots to ${CODE} (FV = ${fmt(state.fundamentalValueCents)})…`);

  // Join bots over REST.
  const bots: Bot[] = [];
  for (let i = 1; i <= NBOTS; i++) {
    const name = `Bot ${String(i).padStart(2, "0")}`;
    const j = await joinBot(name);
    if (!j) continue;
    const sock = ioc(BASE, { auth: { role: "student", code: CODE, token: j.token }, transports: ["websocket"] });
    const bot: Bot = { name, id: j.id, sock, me: null };
    sock.on("me:update", (m: ParticipantView) => (bot.me = m));
    sock.on("fatal", (p: { message: string }) => console.error(`  ${name} fatal: ${p.message}`));
    bots.push(bot);
  }

  // Connect as host.
  const host = ioc(BASE, { auth: { role: "host", code: CODE, hostToken: HOST_TOKEN }, transports: ["websocket"] });
  let hostFatal: string | null = null;
  const live = { lastPrice: null as number | null, trades: 0 };
  host.on("fatal", (p: { message: string }) => (hostFatal = p.message));
  host.on("trade:new", (t: { priceCents: number }) => {
    live.trades++;
    live.lastPrice = t.priceCents;
  });

  await wait(600);
  if (hostFatal) {
    console.error(`\n❌ Host auth rejected: ${hostFatal}\n   The host token for ${CODE} is wrong. Copy it from your browser:\n   DevTools (F12) → Console → run:  JSON.parse(localStorage['mockstock.session']).hostToken\n`);
    process.exit(1);
  }
  const connected = bots.filter((b) => b.sock.connected).length;
  console.log(`Connected: host=${host.connected}, bots=${connected}/${bots.length}\n`);

  const hc = (type: string) => ack<{ ok: boolean; error?: string }>(host, "host:command", { type });
  const guard = async (type: string) => {
    const r = await hc(type);
    if (!r.ok) console.error(`  host ${type} -> ${r.error}`);
    return r.ok;
  };

  await guard("startGame");

  for (let r = 1; r <= ROUNDS; r++) {
    if (r > 1) await guard("nextRound");
    await guard("payDividend");
    await guard("runSurvival");
    await guard("openTrading");
    await wait(400);

    // Escalating "market price" above the $6 fundamental -> a forming bubble.
    const mp = 600 + r * 90; // r1 $6.90 … r4 $9.60
    const tradesBefore = live.trades;

    // Two waves of crossing orders: ~half post asks below mp, ~half bid above mp.
    for (let wave = 0; wave < 2; wave++) {
      const order = [...bots].sort(() => Math.random() - 0.5);
      for (const b of order) {
        const me = b.me;
        if (!me) continue;
        const sell = (bots.indexOf(b) + r + wave) % 2 === 0;
        if (sell && me.assetsAvailable > 0) {
          await ack(b.sock, "student:placeOrder", { side: "ask", priceCents: mp - ri(5, 45), quantity: 1 });
        } else if (!sell) {
          const price = mp + ri(5, 45);
          if (me.cashAvailableCents >= price) {
            await ack(b.sock, "student:placeOrder", { side: "bid", priceCents: price, quantity: 1 });
          }
        }
        await wait(25);
      }
      await wait(300);
    }

    await wait(500);
    console.log(
      `Round ${r}: target ${fmt(mp)} | trades this round ${live.trades - tradesBefore} | last ${fmt(live.lastPrice)} (FV ${fmt(600)})`,
    );
    await guard("closeTrading");
    await wait(250);
  }

  console.log(
    `\n✅ Paused after ${ROUNDS} round(s). ${live.trades} trades total, last price ${fmt(live.lastPrice)}.\n` +
      `   Phase is now TradingClosed — inspect the professor dashboard (bubble chart, roster, round stats).\n` +
      `   Bots stay connected. Stop this process when you're done.\n`,
  );

  // Keep bots connected for inspection.
  setInterval(() => {}, 1 << 30);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
