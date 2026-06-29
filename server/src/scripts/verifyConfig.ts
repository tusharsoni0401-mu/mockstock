/**
 * Verifies the customization → fundamental-value math, config sanitization, and
 * the synchronized pre-trading countdown state machine.
 *
 *   npm run verify:config
 *
 * The core math check is independent: FV is recomputed by the backward recursion
 * (FV_N = d + pL; FV_n = d + p·FV_{n+1}) and compared cent-for-cent against the
 * closed-form implementation used by the engine, across many parameter sets —
 * including ones where the fundamental value genuinely VARIES by round.
 */
import { DEFAULT_CONFIG, sanitizeConfig } from "../config";
import { fvAtStartOfRoundCents, fvSeries, survivalProbability } from "../engine/fundamentalValue";
import { GameSession } from "../engine/gameSession";
import type { GameConfig } from "../types";

let failures = 0;
function check(label: string, cond: boolean, detail = ""): void {
  if (!cond) failures++;
  console.log(`  [${cond ? "PASS" : "FAIL"}] ${label}${detail ? "  — " + detail : ""}`);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const $ = (c: number) => `$${(c / 100).toFixed(2)}`;

/** Independent FV by backward recursion (no intermediate rounding), in float cents. */
function fvByRecursion(n: number, cfg: GameConfig): number {
  const N = cfg.totalRounds;
  const d = cfg.dividendCents;
  const L = cfg.liquidationCents;
  const p = survivalProbability(cfg);
  let fv = d + p * L; // FV_N
  for (let r = N - 1; r >= n; r--) fv = d + p * fv;
  return fv;
}

function cfg(partial: Partial<GameConfig>): GameConfig {
  return sanitizeConfig({ ...partial });
}

async function main(): Promise<void> {
  console.log("== FV: closed-form vs independent recursion (cent-exact) ==");
  const cases: { label: string; cfg: GameConfig }[] = [
    { label: "default (L = d/(1-p) ⇒ constant $6)", cfg: DEFAULT_CONFIG },
    { label: "L=$10 > perpetuity (varies)", cfg: cfg({ liquidationCents: 1000 }) },
    { label: "L=$3 < perpetuity (varies)", cfg: cfg({ liquidationCents: 300 }) },
    { label: "dividend $0.50, L=$6 (varies)", cfg: cfg({ dividendCents: 50 }) },
    { label: "p=2/3 (2 destroy faces), L=$6 (varies)", cfg: cfg({ survivalDestroyFaces: 2 }) },
    { label: "p=2/3 with L=$3 = perpetuity (constant $3)", cfg: cfg({ survivalDestroyFaces: 2, liquidationCents: 300 }) },
    { label: "no destruction p=1 (declining annuity)", cfg: cfg({ survivalDestroyFaces: 0 }) },
    { label: "5 rounds", cfg: cfg({ totalRounds: 5 }) },
    { label: "20 rounds, dividend $2, L=$15", cfg: cfg({ totalRounds: 20, dividendCents: 200, liquidationCents: 1500 }) },
  ];

  for (const c of cases) {
    let allMatch = true;
    let worst = 0;
    for (let n = 1; n <= c.cfg.totalRounds; n++) {
      const closed = fvAtStartOfRoundCents(n, c.cfg);
      const recursed = Math.round(fvByRecursion(n, c.cfg));
      if (closed !== recursed) {
        allMatch = false;
        worst = Math.max(worst, Math.abs(closed - recursed));
      }
    }
    const series = fvSeries(c.cfg);
    const shape = series.constant ? `constant ${$(series.points[0].fvCents)}` : `varies ${$(series.points[0].fvCents)}→${$(series.points[series.points.length - 1].fvCents)}`;
    check(`${c.label}: recursion == closed form`, allMatch, allMatch ? shape : `max diff ${worst}¢`);
  }

  console.log("\n== FV design property: constant iff L == d/(1-p) ==");
  check("default FV constant at $6.00", fvSeries(DEFAULT_CONFIG).constant && fvAtStartOfRoundCents(1, DEFAULT_CONFIG) === 600);
  check("perpetuity d/(1-p) = $6.00 for default", fvSeries(DEFAULT_CONFIG).perpetuityCents === 600, $(fvSeries(DEFAULT_CONFIG).perpetuityCents));
  check("FV genuinely VARIES when L≠perpetuity (L=$10)", !fvSeries(cfg({ liquidationCents: 1000 })).constant);
  check("rounds alone do NOT change a constant FV", fvSeries(cfg({ totalRounds: 25 })).constant && fvAtStartOfRoundCents(1, cfg({ totalRounds: 25 })) === 600);

  console.log("\n== Config sanitization (clamping untrusted input) ==");
  check("empty config == defaults", JSON.stringify(sanitizeConfig({})) === JSON.stringify(DEFAULT_CONFIG));
  check("totalRounds 9999 clamps to 50", sanitizeConfig({ totalRounds: 9999 }).totalRounds === 50);
  check("totalRounds -5 clamps to 1", sanitizeConfig({ totalRounds: -5 }).totalRounds === 1);
  check("non-integer rounds 3.7 rounds to 4", sanitizeConfig({ totalRounds: 3.7 }).totalRounds === 4);
  check("negative cash clamps to 0", sanitizeConfig({ initialCashCents: -100 }).initialCashCents === 0);
  check("garbage value falls back to default", sanitizeConfig({ dividendCents: "abc" as unknown as number }).dividendCents === DEFAULT_CONFIG.dividendCents);
  check("destroyFaces > sides clamps to sides-1 (p>0)", sanitizeConfig({ survivalDieSides: 6, survivalDestroyFaces: 9 }).survivalDestroyFaces === 5);
  check("preTradingSeconds default is 5", sanitizeConfig({}).preTradingSeconds === 5);
  check("preTradingSeconds 999 clamps to 60", sanitizeConfig({ preTradingSeconds: 999 }).preTradingSeconds === 60);
  check("survival probability in (0,1] always", (() => {
    for (const s of [2, 6, 20]) for (let f = 0; f <= s; f++) { const c = sanitizeConfig({ survivalDieSides: s, survivalDestroyFaces: f }); const p = survivalProbability(c); if (!(p > 0 && p <= 1)) return false; } return true;
  })());

  console.log("\n== Pre-trading synchronized countdown state machine ==");
  // Sub-second countdown for a fast test (constructed directly; engine reads seconds*1000).
  const fast: GameConfig = { ...DEFAULT_CONFIG, preTradingSeconds: 0.3 };
  const s = new GameSession("CDTEST", fast, "host");
  const a = s.addParticipant("A");
  const b = s.addParticipant("B");
  s.startGame();
  s.payDividend();
  s.runSurvival();
  s.openTrading();
  let st = s.getPublicState();
  check("openTrading enters PreTrading", st.phase === "PreTrading", st.phase);
  check("tradingStartsAt is set, tradingEndsAt null", st.tradingStartsAt != null && st.tradingEndsAt == null);
  const early = s.placeOrder(a.view.id, "bid", 600, 1);
  check("orders REJECTED during PreTrading", !early.ok, early.error);
  await wait(450);
  st = s.getPublicState();
  check("auto-transitions to TradingOpen after countdown", st.phase === "TradingOpen", st.phase);
  check("tradingEndsAt set, tradingStartsAt null", st.tradingEndsAt != null && st.tradingStartsAt == null);
  const ok = s.placeOrder(a.view.id, "ask", 650, 1);
  const ok2 = s.placeOrder(b.view.id, "bid", 700, 1);
  check("orders accepted once open (trade fills)", ok.ok && ok2.ok && (ok2.filledQty ?? 0) === 1, `filled=${ok2.filledQty}`);
  s.dispose();

  // preTradingSeconds = 0 skips the countdown entirely.
  const s0 = new GameSession("NODELAY", { ...DEFAULT_CONFIG, preTradingSeconds: 0 }, "host");
  s0.addParticipant("A");
  s0.startGame();
  s0.payDividend();
  s0.runSurvival();
  s0.openTrading();
  check("preTradingSeconds=0 opens immediately (no PreTrading)", s0.getPublicState().phase === "TradingOpen");
  s0.dispose();

  console.log(failures === 0 ? "\n✅ ALL CONFIG / FV / COUNTDOWN CHECKS PASSED\n" : `\n❌ ${failures} CHECK(S) FAILED\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
