import { BASE_FIELD_MODULUS } from "./constants.js";
import { coordToBytes32BE, toBytes32BE } from "./encoding.js";

/** The proof as snarkjs returns it (decimal strings). */
export interface SnarkjsProof {
  pi_a: string[];
  pi_b: string[][];
  pi_c: string[];
}

/** The proof as the program's `withdraw` instruction takes it. */
export interface EncodedProof {
  proofA: Uint8Array; // 64 bytes: x || (-y)
  proofB: Uint8Array; // 128 bytes: x.c1 || x.c0 || y.c1 || y.c0
  proofC: Uint8Array; // 64 bytes: x || y
}

/** Concatenates byte arrays into one. */
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/** Decimal string -> 32 bytes big-endian (curve coordinates, base field). */
const coord = (s: string): Uint8Array => coordToBytes32BE(BigInt(s));

/**
 * Encodes a snarkjs Groth16 proof for groth16-solana.
 * - proof_a: negated (y -> BASE_FIELD_MODULUS - y), because the verifier adds -A.
 * - proof_b: snarkjs lists G2 coordinates as [c0, c1]; the verifier wants c1 first.
 * - everything is 32-byte big-endian; the trailing "1" entries of snarkjs are dropped.
 */
export function encodeProof(proof: SnarkjsProof): EncodedProof {
  const ax = BigInt(proof.pi_a[0]);
  const ay = BigInt(proof.pi_a[1]);
  // A valid proof never has y = 0, so -y is always in range; guard anyway.
  if (ay === 0n) throw new Error("proof_a has y = 0, cannot negate");
  const negAy = BASE_FIELD_MODULUS - ay;

  const proofA = concat(coordToBytes32BE(ax), coordToBytes32BE(negAy));

  const [bx, by] = proof.pi_b; // each is [c0, c1]
  const proofB = concat(coord(bx[1]), coord(bx[0]), coord(by[1]), coord(by[0]));

  const proofC = concat(coord(proof.pi_c[0]), coord(proof.pi_c[1]));

  return { proofA, proofB, proofC };
}

/**
 * Encodes snarkjs public signals (decimal strings) as 32-byte big-endian field elements,
 * in the order the circuit declares them. Throws if any value is not below the field modulus.
 */
export function encodePublicSignals(publicSignals: string[]): Uint8Array[] {
  return publicSignals.map((s) => toBytes32BE(BigInt(s)));
}