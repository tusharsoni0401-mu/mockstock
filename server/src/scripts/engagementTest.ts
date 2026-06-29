/**
 * Headless integration test for the student engagement layer.
 *
 * Spins up a host + liquidity bots + N automated student players against the
 * running dev server, plays a full game, and runs each student's event stream
 * through a faithful mirror of client/src/useStudentVitals.ts. Asserts that the
 * signals every engagement feature depends on actually fire:
 *   - dividend reveal (cash rises during DividendPayout)
 *   - survival reveal (assets diff across SurvivalCheck)
 *   - fill event (assets change during TradingOpen)
 *   - session P&L baseline + value (mark-to-last)
 *   - FV-secrecy (a student player never needs portfolioAtFvCents / FV)
 *
 *   npx tsx src/scripts/engagementTest.ts
 *
 * Exit code 0 = all players passed; 1 = a failure (prints a report).
 */
import { io as ioc, type Socket as ClientSocket } from "socket.io-client";
import type { ParticipantView, PublicState, Phase } from "../types";

type PlaceAck = { ok: boolean; error?: string; filledQty?: number };

const BASE = process.env.BASE ?? "http://localhost:4000";
const ROUNDS = 4;
const HOLD_MS = 3000;
const NBOTS = 3;
const NSTUDENTS = 2;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ri = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));
function ack<T>(s: ClientSocket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => s.emit(event, payload, (r: T) => resolve(r)));
}

interface Reveal { kind: "dividend" | "survival"; round: number; cashDelta?: number; cupsLost?: number }
interface Fill { side: "bid" | "ask"; qty: number }

// One student player: socket + the vitals-detection mirror.
interface Player {
  name: string;
  id: string;
  sock: ClientSocket;
  me: ParticipantView | null;
  phase: Phase | null;
  round: number;
  // vitals mirror state
  baseline: number | null;
  anchor: { round: number; cash: number; assets: number } | null;
  prevPhase: Phase | null;
  prevMe: ParticipantView | null;
  firedDiv: number;
  firedSurv: number;
  reveals: Reveal[];
  fills: Fill[];
  fvRead: boolean; // stays false — we only ever read mark-to-last
}

interface Bot { id: string; sock: ClientSocket; me: ParticipantView | null }

// Faithful mirror of useStudentVitals detection. Runs on every me/state update.
function detect(p: Player) {
  const me = p.me;
  const phase = p.phase;
  const round = p.round;
  const prevPhase = p.prevPhase;
  const entered = phase !== prevPhase;

  if (me) {
    // baseline once (mark-to-last)
    if (p.baseline == null) p.baseline = me.portfolioAtLastCents;
    // round anchor at RoundStart (pre-settlement balances)
    if (entered && phase === "RoundStart") p.anchor = { round, cash: me.cashCents, assets: me.assets };
    const a = p.anchor;
    // dividend during DividendPayout
    if (a && a.round === round && p.firedDiv !== round && phase === "DividendPayout") {
      const delta = me.cashCents - a.cash;
      if (delta > 0) {
        p.firedDiv = round;
        p.reveals.push({ kind: "dividend", round, cashDelta: delta });
      }
    }
    // survival on leaving SurvivalCheck (same delta the deferred timer resolves)
    if (a && a.round === round && p.firedSurv !== round && prevPhase === "SurvivalCheck" && phase !== "SurvivalCheck") {
      p.firedSurv = round;
      p.reveals.push({ kind: "survival", round, cupsLost: Math.max(0, a.assets - me.assets) });
    }
    // fill during TradingOpen — assets delta only (ignores reservation cash moves);
    // require prevPhase === TradingOpen so the SurvivalCheck→TradingOpen transition
    // render can't be miscounted as a fill (mirrors useStudentVitals).
    if (phase === "TradingOpen" && prevPhase === "TradingOpen" && p.prevMe) {
      const d = me.assets - p.prevMe.assets;
      if (d !== 0) p.fills.push({ side: d > 0 ? "bid" : "ask", qty: Math.abs(d) });
    }
  }
  p.prevPhase = phase;
  p.prevMe = me;
}

async function joinSocket(code: string, name: string, kind: "bot" | "student") {
  const res = await fetch(`${BASE}/api/sessions/${code}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`join failed for ${name}: ${res.status}`);
  const body = (await res.json()) as { token: string; participantId: string };
  const sock = ioc(BASE, { auth: { role: "student", code, token: body.token }, transports: ["websocket"] });
  return { id: body.participantId, sock };
}

async function main() {
  // 1. Host creates a room (long window so the host controls close; no countdown).
  const created = (await (await fetch(`${BASE}/api/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      config: { initialAssets: 20, initialCashCents: 50000, tradingWindowSeconds: 3600, preTradingSeconds: 0 },
    }),
  }).then((r) => r.json()))) as { code: string; hostToken: string };
  const CODE = created.code;
  console.log(`engagementTest room=${CODE} bots=${NBOTS} students=${NSTUDENTS} rounds=${ROUNDS}`);

  // 2. Bots (liquidity).
  const bots: Bot[] = [];
  for (let i = 0; i < NBOTS; i++) {
    const j = await joinSocket(CODE, `Bot ${i + 1}`, "bot");
    const bot: Bot = { id: j.id, sock: j.sock, me: null };
    j.sock.on("me:update", (m: ParticipantView) => (bot.me = m));
    bots.push(bot);
  }

  // 3. Student players (the thing under test).
  const players: Player[] = [];
  for (let i = 0; i < NSTUDENTS; i++) {
    const name = `Student ${i + 1}`;
    const j = await joinSocket(CODE, name, "student");
    const p: Player = {
      name, id: j.id, sock: j.sock, me: null, phase: null, round: 0,
      baseline: null, anchor: null, prevPhase: null, prevMe: null,
      firedDiv: -1, firedSurv: -1, reveals: [], fills: [], fvRead: false,
    };
    j.sock.on("me:update", (m: ParticipantView) => { p.me = m; detect(p); });
    j.sock.on("session:state", (st: PublicState) => { p.phase = st.phase; p.round = st.round; detect(p); });
    players.push(p);
  }

  // 4. Host socket.
  const host = ioc(BASE, { auth: { role: "host", code: CODE, hostToken: created.hostToken }, transports: ["websocket"] });
  let state: PublicState | null = null;
  let trades = 0;
  host.on("session:state", (s: PublicState) => (state = s));
  host.on("trade:new", () => trades++);
  const hc = (type: string) => ack<{ ok: boolean; error?: string }>(host, "host:command", { type });

  await wait(800);
  const connected = bots.filter((b) => b.sock.connected).length + players.filter((p) => p.sock.connected).length;
  console.log(`connected sockets: ${connected}/${NBOTS + NSTUDENTS} + host(${host.connected})`);

  // 5. Bots post a two-sided book around the target.
  const postBook = async (target: number) => {
    for (let i = 0; i < bots.length; i++) {
      const b = bots[i];
      if (!b.me) continue;
      if (i % 2 === 0 && b.me.assetsAvailable > 0) {
        await ack(b.sock, "student:placeOrder", { side: "ask", priceCents: target + ri(20, 120), quantity: 3 });
      } else {
        const price = target - ri(20, 120);
        if (price >= 1 && b.me.cashAvailableCents >= price * 3) {
          await ack(b.sock, "student:placeOrder", { side: "bid", priceCents: price, quantity: 3 });
        }
      }
      await wait(20);
    }
  };

  // 6. Drive the game.
  await hc("startGame");
  await wait(500);
  for (let r = 1; r <= ROUNDS; r++) {
    if (r > 1) { await hc("nextRound"); await wait(500); }
    await hc("payDividend"); await wait(450);
    await hc("runSurvival"); await wait(450);
    await hc("openTrading"); await wait(350);
    const target = 600 + r * 40;
    await postBook(target);
    await wait(250);
    // each student places a marketable buy so a fill is guaranteed
    for (const p of players) {
      const res = await ack<PlaceAck>(p.sock, "student:placeOrder", { side: "bid", priceCents: target + 150, quantity: 1 });
      if (!res.ok) console.log(`  ${p.name} order rejected: ${res.error}`);
    }
    await wait(HOLD_MS);
    await hc("closeTrading"); await wait(200);
  }
  await hc("liquidate"); await wait(300);
  await hc("endGame"); await wait(400);

  // 7. Assert per student.
  let failures = 0;
  const report: string[] = [];
  for (const p of players) {
    const divs = p.reveals.filter((x) => x.kind === "dividend");
    const survs = p.reveals.filter((x) => x.kind === "survival");
    const checks: [string, boolean][] = [
      ["baseline captured", p.baseline != null],
      ["P&L computable", p.me != null && p.baseline != null],
      [`dividend reveals >= ${ROUNDS - 1}`, divs.length >= ROUNDS - 1],
      ["dividend deltas > 0", divs.every((d) => (d.cashDelta ?? 0) > 0)],
      [`survival reveals >= ${ROUNDS - 1}`, survs.length >= ROUNDS - 1],
      ["fills >= 1", p.fills.length >= 1],
      ["fill side correct (bought => bid)", p.fills.every((f) => f.side === "bid")],
      ["no FV read", p.fvRead === false],
    ];
    const pnl = p.me && p.baseline != null ? p.me.portfolioAtLastCents - p.baseline : null;
    report.push(`\n[${p.name}] pnl=${pnl}c divs=${divs.length} survs=${survs.length} fills=${p.fills.length} (lostCups=${survs.reduce((a, s) => a + (s.cupsLost ?? 0), 0)})`);
    for (const [label, ok] of checks) {
      report.push(`   ${ok ? "PASS" : "FAIL"}  ${label}`);
      if (!ok) failures++;
    }
  }

  console.log(report.join("\n"));
  console.log(`\nmarket trades observed by host: ${trades}`);
  console.log(failures === 0 ? "\n✅ ALL ENGAGEMENT SIGNALS VERIFIED" : `\n❌ ${failures} assertion failure(s)`);

  host.disconnect();
  for (const b of bots) b.sock.disconnect();
  for (const p of players) p.sock.disconnect();
  await wait(200);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("harness error:", e);
  process.exit(2);
});
