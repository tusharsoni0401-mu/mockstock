// ---------------------------------------------------------------------------
// Stateless, signed resume tokens (PRD FR-1.11).
//
// A token is `base64url(payload).base64url(HMAC_SHA256(payload, SECRET))`. It
// carries only immutable identity (participant/session/role/issued-at) — NO
// mutable game state — so it can be verified with just the SECRET, no per-server
// lookup table. That is what makes reconnection survive a restart for free: the
// in-memory `tokenIndex` is gone; the same token a client stored before the crash
// still verifies afterward, and we then confirm the participant exists in the
// recovered session. Dependency-free (node:crypto only).
// ---------------------------------------------------------------------------

import { createHmac, timingSafeEqual } from "node:crypto";

export type TokenRole = "student" | "host";

export interface TokenPayload {
  pid: string; // participant_id (for host: the session code)
  sid: string; // session id — we use the session `code` at this layer
  role: TokenRole;
  iat: number; // issued-at (epoch ms)
}

let cachedSecret: string | null = null;

function getTokenSecret(): string {
  if (cachedSecret) return cachedSecret;
  const env = process.env.MOCKSTOCK_TOKEN_SECRET;
  if (env && env.length >= 16) {
    cachedSecret = env;
    return cachedSecret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "MOCKSTOCK_TOKEN_SECRET (>=16 chars) is required in production — refusing to start with an insecure token secret.",
    );
  }
  // Dev fallback MUST be a stable constant (never randomBytes): a per-boot random
  // secret would invalidate every token on each restart, defeating the purpose.
  console.warn(
    "[tokens] MOCKSTOCK_TOKEN_SECRET unset — using the INSECURE shared dev fallback. Set it in production.",
  );
  cachedSecret = "mockstock-dev-insecure-secret-do-not-use-in-prod";
  return cachedSecret;
}

function sign(body: string): string {
  return createHmac("sha256", getTokenSecret()).update(body).digest("base64url");
}

export function mintToken(p: TokenPayload): string {
  const body = Buffer.from(JSON.stringify(p)).toString("base64url");
  return `${body}.${sign(body)}`;
}

/** Returns the verified payload, or null if the token is malformed/forged/tampered. */
export function verifyToken(token: unknown): TokenPayload | null {
  if (typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = sign(body);
  // timingSafeEqual throws on length mismatch — guard first.
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as TokenPayload;
    if (
      !payload ||
      typeof payload.pid !== "string" ||
      typeof payload.sid !== "string" ||
      (payload.role !== "student" && payload.role !== "host")
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
