/**
 * Host-only driver: continues an in-progress session from its current round to
 * the final round, then liquidates. Used to finish a game whose trader bots are
 * running in a separate process (so we only drive the host phase machine here).
 *
 *   npx tsx src/scripts/demoHostFinish.ts <CODE> <HOST_TOKEN> [finalRound]
 */
import { io as ioc } from "socket.io-client";
import type { PublicState, RosterEntry } from "../types";

const BASE = process.env.BASE ?? "http://localhost:4000";
const CODE = (process.argv[2] ?? "").toUpperCase();
const HOST_TOKEN = process.argv[3] ?? process.env.HOST_TOKEN ?? "";
const FINAL_ROUND = Number(process.argv[4] ?? 10);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fmt = (c: number | null | undefined) => (c == null ? "—" : `$${(c / 100).toFixed(2)}`);

async function main(): Promise<void> {
  if (!CODE || !HOST_TOKEN) {
    console.error("Usage: tsx src/scripts/demoHostFinish.ts <CODE> <HOST_TOKEN> [finalRound]");
    process.exit(1);
  }

  const sres = await fetch(`${BASE}/api/sessions/${CODE}`);
  if (!sres.ok) {
    console.error(`Session ${CODE} not found.`);
    process.exit(1);
  }
  const { state } = (await sres.json()) as { state: PublicState };
  console.log(`Resuming ${CODE} from round ${state.round} (phase ${state.phase}) → finishing at round ${FINAL_ROUND}.`);

  const host = ioc(BASE, { auth: { role: "host", code: CODE, hostToken: HOST_TOKEN }, transports: ["websocket"] });
  const store: { fatal: string | null; roster: RosterEntry[]; live: PublicState | null } = {
    fatal: null,
    roster: [],
    live: null,
  };
  host.on("fatal", (p: { message: string }) => (store.fatal = p.message));
  host.on("roster:update", (r: RosterEntry[]) => (store.roster = r));
  host.on("session:state", (s: PublicState) => (store.live = s));

  await wait(600);
  if (store.fatal) {
    console.error(`❌ Host auth rejected: ${store.fatal}`);
    process.exit(1);
  }

  const hc = (type: string) => new Promise<{ ok: boolean; error?: string }>((res) => host.emit("host:command", { type }, res));
  const guard = async (type: string) => {
    const r = await hc(type);
    if (!r.ok) console.error(`  ${type} -> ${r.error}`);
    return r.ok;
  };

  // We expect to start from TradingClosed at the current round. Advance round by round.
  const startRound = state.round;
  for (let r = startRound + 1; r <= FINAL_ROUND; r++) {
    await guard("nextRound");
    await guard("payDividend");
    await guard("runSurvival");
    await guard("openTrading");
    await wait(500); // brief window (idle bots place no orders in this phase)
    await guard("closeTrading");
    await wait(200);
    console.log(`  round ${r}: dividend + survival done, window opened & closed`);
  }

  console.log("Liquidating surviving cups at $6.00 each…");
  await guard("liquidate");
  await wait(400);

  console.log(`\nPhase: ${store.live?.phase ?? "?"} | round ${store.live?.round}/${store.live?.totalRounds}`);
  console.log("Final standings (by net worth):");
  store.roster.forEach((p, i) => {
    console.log(`  ${String(i + 1).padStart(2)}. ${p.name.padEnd(8)} cash ${fmt(p.cashCents).padStart(8)}  cups ${p.assets}  net ${fmt(p.portfolioAtFvCents)}`);
  });
  const totalCash = store.roster.reduce((s, p) => s + p.cashCents, 0);
  console.log(`\nTotal cash across all players: ${fmt(totalCash)} | total cups remaining: ${store.roster.reduce((s, p) => s + p.assets, 0)}`);
  console.log("\n✅ Done. Session is in Liquidation — inspect the dashboard. (Not ended; waiting.)");

  host.close();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
