import { BASE_FIELD_MODULUS } from "./constants.js";
import { addressToHiLo, coordToBytes32BE, toBytes32BE } from "./encoding.js";
import type { Note } from "./note.js";
import type { ApprovedTree } from "./tree.js";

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

// ---------------------------------------------------------------------------------------------
// Proving a withdrawal
// ---------------------------------------------------------------------------------------------

/** Anything with a 32-byte address, such as a web3.js PublicKey. */
export interface AddressLike {
  toBytes(): Uint8Array;
}

/**
 * Where the circuit files are. In Node these are file paths (circuits/build/withdraw_js/withdraw.wasm and
 * circuits/build/withdraw_final.zkey); in the browser they are URLs the app serves.
 */
export interface ProverArtifacts {
  wasm: string;
  zkey: string;
  /** If given, the proof is checked against it before it is returned (circuits/verification_key.json). */
  verificationKey?: unknown;
}

export interface WithdrawProofRequest {
  note: Note;
  /** The approved set, rebuilt from events. The note's commitment must already be in it. */
  tree: ApprovedTree;
  /** Gets the payout. Bound into the proof, so it cannot be changed afterwards. */
  recipient: AddressLike;
  /** The wallet that will sign and submit the withdrawal. Bound into the proof. */
  relayer: AddressLike;
  /** Relayer fee in token base units. The program refuses a fee above the pool's maximum. */
  fee: bigint;
}

/** Everything `withdrawIx` needs, plus the public signals. */
export interface WithdrawProof {
  proof: EncodedProof;
  root: bigint;
  nullifierHash: bigint;
  fee: bigint;
  publicSignals: string[];
}

/**
 * The seven public inputs in the order docs/INTERFACES.md section 4 fixes (the circuit's declaration order),
 * as the decimal strings snarkjs uses. The program rebuilds inputs 2 to 6 from its own accounts.
 */
export function withdrawPublicSignals(p: {
  root: bigint;
  nullifierHash: bigint;
  recipient: AddressLike;
  relayer: AddressLike;
  fee: bigint;
}): string[] {
  const r = addressToHiLo(p.recipient.toBytes());
  const l = addressToHiLo(p.relayer.toBytes());
  return [p.root, p.nullifierHash, r.hi, r.lo, l.hi, l.lo, p.fee].map((v) => v.toString());
}

const U64_MAX = (1n << 64n) - 1n;

/**
 * Proves a withdrawal and returns it encoded for the program.
 *
 * The proof is made against the tree's current root, so submit it while that root is still among the pool's
 * latest 30 (rebuild the tree just before proving). Secrets never leave this function: run it where the note is.
 */
export async function proveWithdraw(req: WithdrawProofRequest, artifacts: ProverArtifacts): Promise<WithdrawProof> {
  const { note, tree, fee } = req;
  if (fee < 0n || fee > U64_MAX) throw new Error("fee must fit in a u64");

  const leafIndex = tree.indexOf(note.commitment);
  if (leafIndex === undefined) throw new Error("this note's deposit is not in the approved set yet");
  const path = tree.getPath(leafIndex);

  const expected = withdrawPublicSignals({
    root: path.root,
    nullifierHash: note.nullifierHash,
    recipient: req.recipient,
    relayer: req.relayer,
    fee,
  });
  const [, , recipientHi, recipientLo, relayerHi, relayerLo] = expected;

  const input = {
    // public
    root: expected[0],
    nullifierHash: expected[1],
    recipientHi,
    recipientLo,
    relayerHi,
    relayerLo,
    fee: expected[6],
    // private
    nullifier: note.nullifier.toString(),
    secret: note.secret.toString(),
    pathElements: path.pathElements.map((e) => e.toString()),
    pathIndices: path.pathIndices.map((i) => i.toString()),
  };

  // Loaded on demand so importing the SDK stays light for code that never proves.
  const snarkjs = await import("snarkjs");
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, artifacts.wasm, artifacts.zkey);

  // The circuit must have produced exactly the public inputs we asked for, in the agreed order.
  if (publicSignals.length !== expected.length || publicSignals.some((s, i) => s !== expected[i])) {
    throw new Error("circuit public signals do not match the request; the circuit and INTERFACES.md disagree");
  }
  if (artifacts.verificationKey !== undefined && !(await snarkjs.groth16.verify(artifacts.verificationKey, publicSignals, proof))) {
    throw new Error("the generated proof does not verify against the verification key");
  }

  return { proof: encodeProof(proof), root: path.root, nullifierHash: note.nullifierHash, fee, publicSignals };
}
