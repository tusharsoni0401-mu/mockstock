import { InMemoryLedgerStore, type LedgerStore } from "./ledgerStore";

export * from "./ledgerStore";

/**
 * Pick the durable store from the environment. Defaults to in-memory so the
 * offline test suite and a no-config `npm run dev` work with zero setup; uses
 * Postgres when DATABASE_URL is set (the Postgres branch is wired in Stage 5).
 */
export async function makeLedgerStore(): Promise<LedgerStore> {
  if (process.env.DATABASE_URL) {
    const { PostgresLedgerStore } = await import("./postgresLedgerStore");
    const store = new PostgresLedgerStore(process.env.DATABASE_URL);
    await store.init();
    return store;
  }
  return new InMemoryLedgerStore();
}
