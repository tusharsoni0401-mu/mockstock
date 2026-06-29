// Load server/.env (DATABASE_URL, MOCKSTOCK_TOKEN_SECRET, PORT) before anything
// reads process.env. cwd is the server package dir under the npm scripts. Safe
// no-op if there is no .env or on Node versions without loadEnvFile.
try {
  (process as NodeJS.Process & { loadEnvFile?: (p?: string) => void }).loadEnvFile?.();
} catch {
  /* no .env present — use the ambient environment */
}

import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import { router } from "./routes";
import { initSockets } from "./sockets";
import { sessionManager } from "./sessionManager";
import { makeLedgerStore } from "./persistence";

const PORT = Number(process.env.PORT ?? 4000);

const app = express();
app.use(cors());
app.use(express.json());

// Friendly root so hitting the API host directly isn't a bare "Cannot GET /".
// The actual UI is the Vite client (default http://localhost:5180).
app.get("/", (_req, res) => {
  res
    .type("html")
    .send(
      `<!doctype html><meta charset="utf-8"><title>MockStock API</title>
       <body style="font-family:system-ui;background:#0f1419;color:#e6edf3;padding:40px;line-height:1.6">
       <h1 style="margin:0">MockStock — API server</h1>
       <p>This is the backend (port ${PORT}). It serves <code>/api/*</code> and WebSockets, not the UI.</p>
       <p>Open the app here → <a style="color:#4c8dff" href="http://localhost:5180">http://localhost:5180</a>
          <span style="color:#8b9bb0">(or whatever port Vite printed when you ran <code>npm run dev</code> in <code>client/</code>)</span>.</p>
       <p style="color:#8b9bb0">Health check: <a style="color:#4c8dff" href="/api/health">/api/health</a></p>
       </body>`,
    );
});

app.use("/api", router);

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

async function main(): Promise<void> {
  // Select + install the durable store (in-memory unless DATABASE_URL is set).
  const store = await makeLedgerStore();
  sessionManager.setStore(store);

  // Crash recovery (FR-3.6.1): rebuild active sessions from the store BEFORE
  // sockets accept traffic, so reconnecting clients resync to recovered state.
  await sessionManager.recoverAll();

  initSockets(io);

  httpServer.listen(PORT, () => {
    console.log(`MockStock engine listening on http://localhost:${PORT}`);
    console.log(`  Store:  ${store.constructor.name}`);
    console.log(`  REST:   http://localhost:${PORT}/api/health`);
    console.log(`  Socket: ws://localhost:${PORT}`);
  });

  // Graceful shutdown: drain write-behind buffers so normal restarts are lossless.
  const shutdown = async (sig: string) => {
    console.log(`\n${sig} received — flushing durable store…`);
    try {
      await store.flush();
      await store.close?.();
    } catch (err) {
      console.error("Error during shutdown flush:", err);
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
