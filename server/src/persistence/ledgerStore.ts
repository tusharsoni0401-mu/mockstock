// ---------------------------------------------------------------------------
// LedgerStore — the durability boundary (Phase 1).
//
// The in-memory GameSession stays the SYNCHRONOUS authority. Every appended
// event is also handed to a LedgerStore via the WRITE-BEHIND path: appendEvents
// is non-blocking (it buffers), and the store flushes to durable storage in
// strict per-session `seq` order on its own schedule. Recovery reads back from
// the store to rebuild a session after a restart/crash.
//
// Two implementations share this interface:
//   - InMemoryLedgerStore  (below)            -> default; keeps tests DB-free.
//   - PostgresLedgerStore  (postgresLedgerStore.ts) -> used when DATABASE_URL set.
// ---------------------------------------------------------------------------

import type { GameConfig, LedgerEvent, Phase } from "../types";

export interface SessionRecord {
  code: string;
  config: GameConfig;
  hostToken: string;
  createdAt: number;
  status: "active" | "terminal";
}

export interface SnapshotRecord {
  code: string;
  asOfSeq: number; // = nextSeq - 1 at capture time
  round: number;
  phase: Phase;
  stateJson: unknown; // self-contained projection (see GameSession.snapshot())
  createdAt: number;
}

export interface LedgerStore {
  /** Persist the session header. Awaited by createSession so a crash-right-after-create is recoverable. */
  createSession(rec: SessionRecord): Promise<void>;
  /** Mark a session terminal (GameOver) so recovery can skip it. */
  markTerminal(code: string): Promise<void>;
  /** All non-terminal sessions, for boot-time recovery. */
  loadActiveSessions(): Promise<SessionRecord[]>;

  /**
   * WRITE-BEHIND append. Non-blocking: buffers events and persists them in
   * `seq` order asynchronously. The caller (the engine) has already committed
   * them in memory, so this never throws back into a command.
   */
  appendEvents(code: string, events: readonly LedgerEvent[]): void;

  /** Best-effort snapshot write; never blocks or fails a command. */
  putSnapshot(snap: SnapshotRecord): void;

  loadLatestSnapshot(code: string): Promise<SnapshotRecord | null>;
  loadEventsAfter(code: string, afterSeq: number): Promise<LedgerEvent[]>;
  loadAllEvents(code: string): Promise<LedgerEvent[]>;

  /** Drain all buffered writes to durable storage (graceful shutdown + tests). */
  flush(): Promise<void>;
  /** Release resources (DB pool). No-op for in-memory. */
  close?(): Promise<void>;
}

/**
 * Process-local store. Durable only for the lifetime of the process, but it
 * exercises the exact same read/write/recover code paths as Postgres, so it is
 * what the offline tests (`verify`, `verify:recovery`) run against.
 */
export class InMemoryLedgerStore implements LedgerStore {
  private sessions = new Map<string, SessionRecord>();
  private events = new Map<string, LedgerEvent[]>();
  private snapshots = new Map<string, SnapshotRecord[]>();

  async createSession(rec: SessionRecord): Promise<void> {
    this.sessions.set(rec.code, { ...rec });
    if (!this.events.has(rec.code)) this.events.set(rec.code, []);
  }

  async markTerminal(code: string): Promise<void> {
    const s = this.sessions.get(code);
    if (s) s.status = "terminal";
  }

  async loadActiveSessions(): Promise<SessionRecord[]> {
    return [...this.sessions.values()].filter((s) => s.status === "active").map((s) => ({ ...s }));
  }

  appendEvents(code: string, events: readonly LedgerEvent[]): void {
    let arr = this.events.get(code);
    if (!arr) this.events.set(code, (arr = []));
    for (const e of events) arr.push(e);
  }

  putSnapshot(snap: SnapshotRecord): void {
    let arr = this.snapshots.get(snap.code);
    if (!arr) this.snapshots.set(snap.code, (arr = []));
    // idempotent on (code, asOfSeq)
    if (!arr.some((s) => s.asOfSeq === snap.asOfSeq)) arr.push({ ...snap });
  }

  async loadLatestSnapshot(code: string): Promise<SnapshotRecord | null> {
    const arr = this.snapshots.get(code);
    if (!arr || arr.length === 0) return null;
    return arr.reduce((best, s) => (s.asOfSeq > best.asOfSeq ? s : best));
  }

  async loadEventsAfter(code: string, afterSeq: number): Promise<LedgerEvent[]> {
    return (this.events.get(code) ?? []).filter((e) => e.seq > afterSeq);
  }

  async loadAllEvents(code: string): Promise<LedgerEvent[]> {
    return [...(this.events.get(code) ?? [])];
  }

  async flush(): Promise<void> {
    // In-memory writes are synchronous; nothing to drain.
  }
}
