import type { Server, Socket } from "socket.io";
import { sessionManager } from "./sessionManager";
import { GameError, GameSession } from "./engine/gameSession";
import { verifyToken } from "./engine/tokens";
import type { Trade } from "./types";

type Role = "host" | "student";

interface SocketData {
  role: Role;
  code: string;
  participantId?: string;
  /** Set when this socket was forcibly replaced by a newer one (see supersede). */
  superseded?: boolean;
}

const HOST_COMMANDS = [
  "startGame",
  "payDividend",
  "runSurvival",
  "openTrading",
  "closeTrading",
  "nextRound",
  "liquidate",
  "endGame",
] as const;
type HostCommand = (typeof HOST_COMMANDS)[number];

// Track which sockets belong to which participant so we can push private views.
// code -> participantId -> set of socket ids
const presence = new Map<string, Map<string, Set<string>>>();
const wired = new Set<string>(); // sessions whose engine events are already bridged to io
const hostSockets = new Map<string, string>(); // code -> the single active host socket id

/**
 * Enforce a single active socket (FR-1.13 / FR-1.24): forcibly drop any prior
 * socket(s) so the newest connection wins. The dropped socket is flagged
 * `superseded` so its disconnect handler skips presence/offline bookkeeping
 * (the new socket already owns the slot), and we remove its id explicitly so the
 * outcome doesn't depend on disconnect-event timing.
 */
function supersede(io: Server, socketIds: string[], code: string, pid: string | null, message: string): void {
  for (const sid of socketIds) {
    const old = io.sockets.sockets.get(sid);
    if (old) {
      (old.data as SocketData).superseded = true;
      old.emit("fatal", { reason: "SUPERSEDED", message });
      old.disconnect(true);
    }
    if (pid) removePresence(code, pid, sid);
  }
}

function addPresence(code: string, pid: string, socketId: string): number {
  let byPid = presence.get(code);
  if (!byPid) presence.set(code, (byPid = new Map()));
  let set = byPid.get(pid);
  if (!set) byPid.set(pid, (set = new Set()));
  set.add(socketId);
  return set.size;
}

function removePresence(code: string, pid: string, socketId: string): number {
  const set = presence.get(code)?.get(pid);
  if (!set) return 0;
  set.delete(socketId);
  return set.size;
}

function socketsFor(code: string, pid: string): string[] {
  return [...(presence.get(code)?.get(pid) ?? [])];
}

function toTicker(t: Trade) {
  return { priceCents: t.priceCents, quantity: t.quantity, round: t.round, ts: t.ts };
}

/** Bridge a session's engine events onto Socket.IO rooms exactly once. */
function wireSession(io: Server, session: GameSession): void {
  if (wired.has(session.code)) return;
  wired.add(session.code);
  const code = session.code;

  session.on("state", () => {
    io.to(code).emit("session:state", session.getPublicState());
    io.to(`${code}:host`).emit("roundstats", session.getRoundStats());
  });
  session.on("book", () => {
    io.to(code).emit("book:update", session.getBook());
    io.to(`${code}:host`).emit("broker:update", session.getBrokerState());
  });
  session.on("trade", (t: Trade) => {
    io.to(code).emit("trade:new", toTicker(t));
    io.to(code).emit("roundstats", session.getRoundStats());
  });
  session.on("roster", () => io.to(`${code}:host`).emit("roster:update", session.getRoster()));
  session.on("participant", (pid: string) => {
    const view = session.getParticipantView(pid);
    if (!view) return;
    for (const sid of socketsFor(code, pid)) io.to(sid).emit("me:update", view);
  });
}

function sendInitialSnapshot(socket: Socket, session: GameSession): void {
  socket.emit("session:state", session.getPublicState());
  socket.emit("book:update", session.getBook());
  socket.emit("ticker:init", session.getRecentTrades(100));
  socket.emit("roundstats", session.getRoundStats());
  const data = socket.data as SocketData;
  if (data.role === "host") {
    socket.emit("roster:update", session.getRoster());
    socket.emit("broker:update", session.getBrokerState());
  } else if (data.participantId) {
    const me = session.getParticipantView(data.participantId);
    if (me) socket.emit("me:update", me);
  }
}

export function initSockets(io: Server): void {
  io.on("connection", (socket: Socket) => {
    const auth = socket.handshake.auth ?? {};
    const role: Role = auth.role === "host" ? "host" : "student";
    const code: string = String(auth.code ?? "").toUpperCase();
    const session = sessionManager.getSession(code);

    if (!session) {
      socket.emit("fatal", { message: "Session not found." });
      socket.disconnect(true);
      return;
    }

    if (role === "host") {
      const hp = verifyToken(String(auth.hostToken ?? ""));
      if (!hp || hp.role !== "host" || hp.sid !== code) {
        socket.emit("fatal", { message: "Invalid host credentials." });
        socket.disconnect(true);
        return;
      }
      socket.data = { role, code } satisfies SocketData;
      // One active host socket (FR-1.24): a new host login takes over the prior one.
      const prevHost = hostSockets.get(code);
      if (prevHost && prevHost !== socket.id) {
        supersede(io, [prevHost], code, null, "Host console was opened in another tab or device.");
      }
      hostSockets.set(code, socket.id);
      socket.join(code);
      socket.join(`${code}:host`);
    } else {
      const pid = session.participantIdForToken(String(auth.token ?? ""));
      if (!pid) {
        socket.emit("fatal", { message: "Invalid or expired participant token." });
        socket.disconnect(true);
        return;
      }
      socket.data = { role, code, participantId: pid } satisfies SocketData;
      // One active socket per participant (FR-1.13): the newest connection wins.
      supersede(io, socketsFor(code, pid), code, pid, "This session was opened in another tab or device.");
      socket.join(code);
      addPresence(code, pid, socket.id);
      session.setConnected(pid, true);
    }

    wireSession(io, session);
    sendInitialSnapshot(socket, session);

    // ----- student actions -----
    socket.on("student:placeOrder", (payload: unknown, ack?: (r: unknown) => void) => {
      const data = socket.data as SocketData;
      if (data.role !== "student" || !data.participantId) {
        return ack?.({ ok: false, error: "Not a student connection." });
      }
      const { side, priceCents, quantity } = (payload ?? {}) as {
        side?: "bid" | "ask";
        priceCents?: number;
        quantity?: number;
      };
      const result = session.placeOrder(
        data.participantId,
        side as "bid" | "ask",
        Number(priceCents),
        Number(quantity),
      );
      ack?.(result);
    });

    socket.on("student:cancelOrder", (payload: unknown, ack?: (r: unknown) => void) => {
      const data = socket.data as SocketData;
      if (data.role !== "student" || !data.participantId) {
        return ack?.({ ok: false, error: "Not a student connection." });
      }
      const { orderId } = (payload ?? {}) as { orderId?: string };
      ack?.(session.cancelOrder(data.participantId, String(orderId)));
    });

    // ----- host actions -----
    socket.on("host:command", (payload: unknown, ack?: (r: unknown) => void) => {
      const data = socket.data as SocketData;
      if (data.role !== "host") return ack?.({ ok: false, error: "Not a host connection." });
      const { type } = (payload ?? {}) as { type?: string };
      if (!HOST_COMMANDS.includes(type as HostCommand)) {
        return ack?.({ ok: false, error: `Unknown command "${type}".` });
      }
      try {
        runHostCommand(session, type as HostCommand);
        ack?.({ ok: true });
      } catch (err) {
        const msg = err instanceof GameError ? err.message : "Command failed.";
        ack?.({ ok: false, error: msg });
      }
    });

    // Broker mode: host confirms a match from the resting book (FR-6.5.4).
    socket.on("host:brokerMatch", (payload: unknown, ack?: (r: unknown) => void) => {
      const data = socket.data as SocketData;
      if (data.role !== "host") return ack?.({ ok: false, error: "Not a host connection." });
      const { bidOrderId, askOrderId, priceCents } = (payload ?? {}) as {
        bidOrderId?: string;
        askOrderId?: string;
        priceCents?: number;
      };
      ack?.(
        session.brokerMatchFromBook(
          String(bidOrderId),
          String(askOrderId),
          priceCents == null ? undefined : Number(priceCents),
        ),
      );
    });

    // Broker mode: host enters a trade directly (FR-6.5.2).
    socket.on("host:brokerTrade", (payload: unknown, ack?: (r: unknown) => void) => {
      const data = socket.data as SocketData;
      if (data.role !== "host") return ack?.({ ok: false, error: "Not a host connection." });
      const { buyerId, sellerId, quantity, priceCents } = (payload ?? {}) as {
        buyerId?: string;
        sellerId?: string;
        quantity?: number;
        priceCents?: number;
      };
      ack?.(
        session.brokerManualEntry(String(buyerId), String(sellerId), Number(quantity), Number(priceCents)),
      );
    });

    socket.on("disconnect", () => {
      const data = socket.data as SocketData;
      // A superseded socket has already been replaced; its slot belongs to the
      // newer socket, so it must not touch presence/offline state or the host map.
      if (data?.superseded) return;
      if (data?.role === "student" && data.participantId) {
        const remaining = removePresence(data.code, data.participantId, socket.id);
        if (remaining === 0) session.setConnected(data.participantId, false);
      }
      if (data?.role === "host" && hostSockets.get(data.code) === socket.id) {
        hostSockets.delete(data.code);
      }
    });
  });
}

function runHostCommand(session: GameSession, type: HostCommand): void {
  switch (type) {
    case "startGame":
      return session.startGame();
    case "payDividend":
      return session.payDividend();
    case "runSurvival":
      return session.runSurvival();
    case "openTrading":
      return session.openTrading();
    case "closeTrading":
      return session.closeTrading("host");
    case "nextRound":
      return session.nextRound();
    case "liquidate":
      return session.liquidate();
    case "endGame":
      return session.endGame();
  }
}
