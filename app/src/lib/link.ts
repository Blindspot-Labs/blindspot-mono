import { FIELD_MODULUS } from "@blindspot/sdk";
import { CONFIG } from "../config";

// The payment link carries only the pool and the commitment, never the secrets (PRD 6.2, 10).
// They live in the URL fragment (#...), which browsers never send to the web server, so hosting logs do not see them.

export function paymentLink(commitmentHex: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#/pay/${CONFIG.pool.toBase58()}/${commitmentHex}`;
}

export type ParsedPayLink = { ok: true; commitment: bigint; commitmentHex: string } | { ok: false; error: string };

export function parsePayParams(pool: string | undefined, commitmentHex: string | undefined): ParsedPayLink {
  if (!pool || !commitmentHex) return { ok: false, error: "This payment link is incomplete. Ask the recipient to send it again." };
  if (pool !== CONFIG.pool.toBase58()) {
    return { ok: false, error: "This payment link is for a different pool than the one this app uses. Ask the recipient for a new link." };
  }
  const hex = commitmentHex.toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hex)) return { ok: false, error: "This payment link is broken. Ask the recipient for a new one." };
  const commitment = BigInt("0x" + hex);
  if (commitment === 0n || commitment >= FIELD_MODULUS) {
    return { ok: false, error: "This payment link is broken. Ask the recipient for a new one." };
  }
  return { ok: true, commitment, commitmentHex: hex };
}
