import { FIELD_MODULUS } from "./constants.js";

/** 32-byte big-endian encoding of a field element, as the program stores it. */
export function toBytes32BE(value: bigint): Uint8Array {
  if (value < 0n || value >= FIELD_MODULUS) throw new Error("value is not a canonical field element");
  const out = new Uint8Array(32);
  let v = value;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/** 32-byte big-endian encoding of any value below 2^256 (no field check). For curve point coordinates. */
export function coordToBytes32BE(value: bigint): Uint8Array {
  if (value < 0n || value >= 1n << 256n) throw new Error("value does not fit in 32 bytes");
  const out = new Uint8Array(32);
  let v = value;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function fromBytesBE(bytes: Uint8Array): bigint {
  let v = 0n;
  for (const b of bytes) v = (v << 8n) | BigInt(b);
  return v;
}

/** REQ-11 / REQ-31: a value the program accepts as a field element. */
export function isCanonical(value: bigint): boolean {
  return value >= 0n && value < FIELD_MODULUS;
}

/**
 * Splits a 32-byte wallet address into two 16-byte big-endian halves, so it fits the field.
 * hi = bytes[0..16], lo = bytes[16..32]. The program must split the same way.
 */
export function addressToHiLo(address: Uint8Array): { hi: bigint; lo: bigint } {
  if (address.length !== 32) throw new Error("address must be 32 bytes");
  return { hi: fromBytesBE(address.slice(0, 16)), lo: fromBytesBE(address.slice(16, 32)) };
}
