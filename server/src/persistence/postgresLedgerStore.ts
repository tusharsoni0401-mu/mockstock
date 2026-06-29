// PostgresLedgerStore — durable Supabase-backed store (write-behind).
//
// The engine stays the synchronous authority; this store persists asynchronously.
// appendEvents / putSnapshot are non-blocking: they enqueue onto a single
// per-store promise chain that serializes all writes in call order. Because the
// engine appends events in seq order and snapshots AFTER their events, the chain
// preserves "events before their snapshot", so a snapshot never references events
// that aren't yet durable. flush() (graceful shutdown + tests) drains the chain.

import { Pool } from "pg";
import { FINANCIAL_EVENTS, type LedgerEvent } from "../types";
import type { LedgerStore, SessionRecord, SnapshotRecord } from "./ledgerStore";

export class PostgresLedgerStore implements LedgerStore {
  private readonly pool: Pool;
  private chain: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      // Supabase requires TLS; the pooler presents a cert that may not chain to a
      // local CA bundle, so don't hard-fail verification for this connection.
      ssl: { rejectUnauthorized: false },
      max: 8,
    });
  }

  /** Verify connectivity at boot (fail fast if DATABASE_URL is wrong). */
  async init(): Promise<void> {
    await this.pool.query("select 1");
  }

  async createSession(rec: SessionRecord): Promise<void> {
    await this.pool.query(
      `insert into game_session (code, config, host_token, status, created_at)
       values ($1, $2, $3, $4, $5)
       on conflict (code) do nothing`,
      [rec.code, JSON.stringify(rec.config), rec.hostToken, rec.status, rec.createdAt],
    );
  }

  async markTerminal(code: string): Promise<void> {
    await this.pool.query(`update game_session set status = 'terminal' where code = $1`, [code]);
  }

  async loadActiveSessions(): Promise<SessionRecord[]> {
    const r = await this.pool.query(
      `select code, config, host_token, status, created_at
       from game_session where status = 'active' order by created_at`,
    );
    return r.rows.map((row) => ({
      code: row.code,
      config: typeof row.config === "string" ? JSON.parse(row.config) : row.config,
      hostToken: row.host_token,
      status: row.status,
      createdAt: Number(row.created_at),
    }));
  }

  appendEvents(code: string, events: readonly LedgerEvent[]): void {
    if (this.closed || events.length === 0) return;
    const batch = [...events];
    this.enqueue(() => this.insertEvents(code, batch));
  }

  putSnapshot(snap: SnapshotRecord): void {
    if (this.closed) return;
    this.enqueue(() => this.insertSnapshot(snap));
  }

  private enqueue(task: () => Promise<void>): void {
    this.chain = this.chain
      .then(task)
      .catch((err) => console.error("[pg] write-behind task failed:", err));
  }

  private async insertEvents(code: string, batch: LedgerEvent[]): Promise<void> {
    const cols = 9;
    const tuples: string[] = [];
    const values: unknown[] = [];
    batch.forEach((e, i) => {
      const b = i * cols;
      tuples.push(
        `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9})`,
      );
      const participantId = (e.data as Record<string, unknown>).participantId;
      values.push(
        code,
        e.seq,
        e.type,
        e.ts,
        e.round,
        e.phase,
        JSON.stringify(e.data),
        typeof participantId === "string" ? participantId : null,
        FINANCIAL_EVENTS.has(e.type),
      );
    });
    await this.pool.query(
      `insert into ledger_event
         (session_code, seq, type, ts, round, phase, data, participant_id, is_financial)
       values ${tuples.join(",")}
       on conflict (session_code, seq) do nothing`,
      values,
    );
  }

  private async insertSnapshot(snap: SnapshotRecord): Promise<void> {
    await this.pool.query(
      `insert into state_snapshot (session_code, as_of_seq, round, phase, state_json, created_at)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (session_code, as_of_seq) do nothing`,
      [snap.code, snap.asOfSeq, snap.round, snap.phase, JSON.stringify(snap.stateJson), snap.createdAt],
    );
  }

  async loadLatestSnapshot(code: string): Promise<SnapshotRecord | null> {
    const r = await this.pool.query(
      `select as_of_seq, round, phase, state_json, created_at
       from state_snapshot where session_code = $1
       order by as_of_seq desc limit 1`,
      [code],
    );
    if (r.rows.length === 0) return null;
    const row = r.rows[0];
    return {
      code,
      asOfSeq: Number(row.as_of_seq),
      round: row.round,
      phase: row.phase,
      stateJson: typeof row.state_json === "string" ? JSON.parse(row.state_json) : row.state_json,
      createdAt: Number(row.created_at),
    };
  }

  async loadEventsAfter(code: string, afterSeq: number): Promise<LedgerEvent[]> {
    const r = await this.pool.query(
      `select seq, type, ts, round, phase, data from ledger_event
       where session_code = $1 and seq > $2 order by seq`,
      [code, afterSeq],
    );
    return r.rows.map(rowToEvent);
  }

  async loadAllEvents(code: string): Promise<LedgerEvent[]> {
    const r = await this.pool.query(
      `select seq, type, ts, round, phase, data from ledger_event
       where session_code = $1 order by seq`,
      [code],
    );
    return r.rows.map(rowToEvent);
  }

  /** Drain the write-behind chain until it stops growing (graceful shutdown + tests). */
  async flush(): Promise<void> {
    let prev: Promise<void>;
    do {
      prev = this.chain;
      await prev;
    } while (prev !== this.chain);
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.flush();
    await this.pool.end();
  }
}

function rowToEvent(row: any): LedgerEvent {
  return {
    seq: Number(row.seq),
    type: row.type,
    ts: Number(row.ts),
    round: row.round,
    phase: row.phase,
    data: typeof row.data === "string" ? JSON.parse(row.data) : row.data,
  };
}
