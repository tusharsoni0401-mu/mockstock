import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { SERVER_URL } from "./config";
import type {
  BookView,
  BrokerState,
  CommandResult,
  HostCommandType,
  ParticipantView,
  PlaceResult,
  PublicState,
  RosterEntry,
  RoundStat,
  SessionDescriptor,
  Side,
  TickerEntry,
} from "./types";

export interface UseSession {
  connected: boolean;
  fatal: string | null;
  state: PublicState | null;
  book: BookView;
  me: ParticipantView | null;
  roster: RosterEntry[];
  ticker: TickerEntry[];
  roundStats: RoundStat[];
  brokerState: BrokerState | null;
  placeOrder: (side: Side, priceCents: number, quantity: number) => Promise<PlaceResult>;
  cancelOrder: (orderId: string) => Promise<CommandResult>;
  hostCommand: (type: HostCommandType) => Promise<CommandResult>;
  brokerMatch: (bidOrderId: string, askOrderId: string, priceCents?: number) => Promise<CommandResult>;
  brokerTrade: (buyerId: string, sellerId: string, quantity: number, priceCents: number) => Promise<CommandResult>;
}

export function useSession(desc: SessionDescriptor | null): UseSession {
  const [connected, setConnected] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const [state, setState] = useState<PublicState | null>(null);
  const [book, setBook] = useState<BookView>({ bids: [], asks: [] });
  const [me, setMe] = useState<ParticipantView | null>(null);
  const [roster, setRoster] = useState<RosterEntry[]>([]);
  const [ticker, setTicker] = useState<TickerEntry[]>([]);
  const [roundStats, setRoundStats] = useState<RoundStat[]>([]);
  const [brokerState, setBrokerState] = useState<BrokerState | null>(null);
  const sockRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!desc) return;
    setFatal(null);
    const auth =
      desc.role === "host"
        ? { role: "host", code: desc.code, hostToken: desc.hostToken }
        : { role: "student", code: desc.code, token: desc.token };

    const socket = io(SERVER_URL, { auth, transports: ["websocket", "polling"] });
    sockRef.current = socket;

    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    socket.on("fatal", (p: { message: string; reason?: string }) => {
      setFatal(
        p.reason === "SUPERSEDED"
          ? p.message || "This session was opened in another tab or device."
          : p.message,
      );
      // A fatal close (not found / invalid token / superseded) is terminal — stop
      // socket.io from auto-reconnecting into the same rejection loop.
      socket.disconnect();
    });
    socket.on("session:state", (s: PublicState) => setState(s));
    socket.on("book:update", (b: BookView) => setBook(b));
    socket.on("me:update", (m: ParticipantView) => setMe(m));
    socket.on("roster:update", (r: RosterEntry[]) => setRoster(r));
    socket.on("ticker:init", (t: TickerEntry[]) => setTicker(t));
    socket.on("trade:new", (t: TickerEntry) => setTicker((prev) => [...prev, t].slice(-120)));
    socket.on("roundstats", (rs: RoundStat[]) => setRoundStats(rs));
    socket.on("broker:update", (b: BrokerState) => setBrokerState(b));

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      sockRef.current = null;
      setConnected(false);
    };
  }, [
    desc?.role,
    desc?.code,
    desc && desc.role === "student" ? desc.token : null,
    desc && desc.role === "host" ? desc.hostToken : null,
  ]);

  const placeOrder = useCallback(
    (side: Side, priceCents: number, quantity: number) =>
      new Promise<PlaceResult>((resolve) => {
        const s = sockRef.current;
        if (!s) return resolve({ ok: false, error: "Not connected." });
        s.emit("student:placeOrder", { side, priceCents, quantity }, (r: PlaceResult) =>
          resolve(r ?? { ok: false, error: "No response." }),
        );
      }),
    [],
  );

  const cancelOrder = useCallback(
    (orderId: string) =>
      new Promise<CommandResult>((resolve) => {
        const s = sockRef.current;
        if (!s) return resolve({ ok: false, error: "Not connected." });
        s.emit("student:cancelOrder", { orderId }, (r: CommandResult) =>
          resolve(r ?? { ok: false, error: "No response." }),
        );
      }),
    [],
  );

  const hostCommand = useCallback(
    (type: HostCommandType) =>
      new Promise<CommandResult>((resolve) => {
        const s = sockRef.current;
        if (!s) return resolve({ ok: false, error: "Not connected." });
        s.emit("host:command", { type }, (r: CommandResult) =>
          resolve(r ?? { ok: false, error: "No response." }),
        );
      }),
    [],
  );

  const brokerMatch = useCallback(
    (bidOrderId: string, askOrderId: string, priceCents?: number) =>
      new Promise<CommandResult>((resolve) => {
        const s = sockRef.current;
        if (!s) return resolve({ ok: false, error: "Not connected." });
        s.emit("host:brokerMatch", { bidOrderId, askOrderId, priceCents }, (r: CommandResult) =>
          resolve(r ?? { ok: false, error: "No response." }),
        );
      }),
    [],
  );

  const brokerTrade = useCallback(
    (buyerId: string, sellerId: string, quantity: number, priceCents: number) =>
      new Promise<CommandResult>((resolve) => {
        const s = sockRef.current;
        if (!s) return resolve({ ok: false, error: "Not connected." });
        s.emit("host:brokerTrade", { buyerId, sellerId, quantity, priceCents }, (r: CommandResult) =>
          resolve(r ?? { ok: false, error: "No response." }),
        );
      }),
    [],
  );

  return {
    connected,
    fatal,
    state,
    book,
    me,
    roster,
    ticker,
    roundStats,
    brokerState,
    placeOrder,
    cancelOrder,
    hostCommand,
    brokerMatch,
    brokerTrade,
  };
}
