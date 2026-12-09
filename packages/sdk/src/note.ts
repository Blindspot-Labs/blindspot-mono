import { buildPoseidon } from "circomlibjs";
import { fromBytesBE } from "./encoding.js";

/** A private note: two secrets, plus the two public values derived from them. */
export interface Note {
  nullifier: bigint;
  secret: bigint;
  /** Poseidon(nullifier, secret): what the payer deposits against. */
  commitment: bigint;
  /** Poseidon(nullifier): revealed at withdrawal so the note can't be spent twice. */
  nullifierHash: bigint;
}

let poseidonPromise: Promise<any> | undefined;
function getPoseidon(): Promise<any> {
  const p: Promise<any> = poseidonPromise ?? buildPoseidon();
  poseidonPromise = p;
  return p;
}

/** A synchronous Poseidon hash, for code that hashes many times (the Merkle tree). */
export async function getHasher(): Promise<(inputs: bigint[]) => bigint> {
  const p = await getPoseidon();
  return (inputs) => p.F.toObject(p(inputs)) as bigint;
}

/** Poseidon hash (circomlib parameters, BN254) of the given field elements. */
export async function poseidonHash(inputs: bigint[]): Promise<bigint> {
  const p = await getPoseidon();
  return p.F.toObject(p(inputs)) as bigint;
}

/** 31 random bytes as a bigint. Always below the field modulus. Works in Node and browsers. */
function random31(): bigint {
  const bytes = new Uint8Array(31);
  globalThis.crypto.getRandomValues(bytes);
  return fromBytesBE(bytes);
}

/** Builds a note from known secrets (tests, or restoring a saved note). */
export async function noteFromSecrets(nullifier: bigint, secret: bigint): Promise<Note> {
  return {
    nullifier,
    secret,
    commitment: await poseidonHash([nullifier, secret]),
    nullifierHash: await poseidonHash([nullifier]),
  };
}

/** A fresh note with random secrets. */
export async function createNote(): Promise<Note> {
  return noteFromSecrets(random31(), random31());
}