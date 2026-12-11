// Note string format. Pure functions with no SDK import, so they can be unit-tested in Node.
//
//   blindspot-note-v1:<cluster>:<pool base58>:<nullifier, 62 hex>:<secret, 62 hex>:<commitment, 64 hex>
//
// Nullifier and secret are 31 random bytes each (packages/sdk/src/note.ts). The commitment is included so a pasted
// note can be checked (recompute Poseidon(nullifier, secret) and compare) before any proof work starts.

export const NOTE_PREFIX = "blindspot-note-v1";
const NOTE_PATTERN = /blindspot-note-v1:[a-z-]+:[1-9A-HJ-NP-Za-km-z]{32,44}:[0-9a-fA-F]{62}:[0-9a-fA-F]{62}:[0-9a-fA-F]{64}/g;

export interface NoteParts {
  cluster: string;
  pool: string;
  nullifier: bigint;
  secret: bigint;
  commitment: bigint;
}

const hex = (v: bigint, len: number) => v.toString(16).padStart(len, "0");

export function formatNoteText(p: NoteParts): string {
  if (p.nullifier >= 1n << 248n || p.secret >= 1n << 248n) throw new Error("note secrets must be 31 bytes");
  return [NOTE_PREFIX, p.cluster, p.pool, hex(p.nullifier, 62), hex(p.secret, 62), hex(p.commitment, 64)].join(":");
}

/** Parses the text form. Throws an Error whose message is safe to show (it never contains the secrets). */
export function parseNoteText(text: string): NoteParts {
  const parts = text.trim().split(":");
  if (parts.length !== 6 || parts[0] !== NOTE_PREFIX) {
    throw new Error("This is not a Blindspot note. A note starts with “blindspot-note-v1:”.");
  }
  const [, cluster, pool, n, s, c] = parts;
  if (!/^[0-9a-fA-F]{62}$/.test(n) || !/^[0-9a-fA-F]{62}$/.test(s) || !/^[0-9a-fA-F]{64}$/.test(c)) {
    throw new Error("This note is damaged (wrong length or characters). Paste it again from your saved copy.");
  }
  return { cluster, pool, nullifier: BigInt("0x" + n), secret: BigInt("0x" + s), commitment: BigInt("0x" + c) };
}

/** All note strings found in a pasted text or an imported file (.txt or .json). */
export function extractNoteTexts(content: string): string[] {
  return [...new Set(content.match(NOTE_PATTERN) ?? [])];
}
