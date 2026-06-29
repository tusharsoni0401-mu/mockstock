import { randomBytes, randomInt, randomUUID } from "node:crypto";

// Session-code alphabet excludes easily-confused glyphs (I, O, L, 1, 0, U).
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";

export function generateSessionCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return code;
}

export function generateId(): string {
  return randomUUID();
}

export function generateToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Inclusive die roll in [1, sides]. Uses a CSPRNG. */
export function rollDie(sides: number): number {
  return randomInt(1, sides + 1);
}
