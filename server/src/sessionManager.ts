import { sanitizeConfig } from "./config";
import { GameSession } from "./engine/gameSession";
import { recoverSession } from "./engine/recover";
import { generateSessionCode } from "./engine/ids";
import { mintToken } from "./engine/tokens";
import { InMemoryLedgerStore, type LedgerStore } from "./persistence/ledgerStore";
import type { GameConfig } from "./types";

export class SessionManager {
  private sessions = new Map<string, GameSession>();
  // Defaults to in-memory so sessions work before boot wiring; replaced by
  // setStore() at startup with the env-selected store (Postgres when configured).
  private store: LedgerStore = new InMemoryLedgerStore();

  /** Install the durable store (called once at boot, before recovery). */
  setStore(store: LedgerStore): void {
    this.store = store;
  }

  getStore(): LedgerStore {
    return this.store;
  }

  async createSession(config: Partial<GameConfig> = {}): Promise<GameSession> {
    let code = generateSessionCode();
    while (this.sessions.has(code)) code = generateSessionCode();
    const hostToken = mintToken({ pid: code, sid: code, role: "host", iat: Date.now() });
    const session = new GameSession(code, sanitizeConfig(config), hostToken, this.store);
    // Persist the session header before returning so a crash right after create
    // is recoverable (the ledger events stream in write-behind after this).
    await this.store.createSession({
      code,
      config: session.config,
      hostToken,
      createdAt: session.createdAt,
      status: "active",
    });
    this.sessions.set(code, session);
    return session;
  }

  /**
   * Boot-time crash recovery (FR-2.6/2.8): rebuild every non-terminal session
   * from the durable store (latest snapshot ⊕ ledger tail) and re-arm timers.
   * Must run before sockets accept traffic. Returns the count recovered.
   */
  async recoverAll(): Promise<number> {
    let recovered = 0;
    const records = await this.store.loadActiveSessions();
    for (const rec of records) {
      try {
        const events = await this.store.loadAllEvents(rec.code);
        const snapshot = await this.store.loadLatestSnapshot(rec.code);
        const session = recoverSession(rec, snapshot, events, this.store);
        if (session.getPublicState().phase === "GameOver") {
          // Terminal but not yet marked; skip wiring, mark terminal so it's not re-loaded.
          await this.store.markTerminal(rec.code);
          session.dispose();
          continue;
        }
        this.sessions.set(rec.code, session);
        session.resumeAfterRecovery();
        recovered++;
      } catch (err) {
        console.error(`Recovery failed for session ${rec.code}:`, err);
      }
    }
    if (recovered > 0) console.log(`Recovered ${recovered} active session(s) from the durable store.`);
    return recovered;
  }

  getSession(code: string): GameSession | undefined {
    return this.sessions.get(code?.toUpperCase?.() ?? code);
  }

  /** All sessions, newest first (for an at-a-glance ops view). */
  list(): GameSession[] {
    return [...this.sessions.values()].sort((a, b) => b.createdAt - a.createdAt);
  }
}

export const sessionManager = new SessionManager();
