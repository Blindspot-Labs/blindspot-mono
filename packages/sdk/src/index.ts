export * from "./constants.js";
export * from "./encoding.js";
export { default as IDL } from "./idl/blindspot.json" with { type: "json" };
export * from "./prover.js";
export * from "./note.js";
export * from "./tree.js";
export * from "./instructions.js";

// TODO(Track B):
// - note.ts: random nullifier + secret, commitment = Poseidon(nullifier, secret), nullifierHash = Poseidon(nullifier)
// - tree.ts: rebuild the approved set from DepositApproved events, Merkle paths, zero hashes
// - prover.ts: snarkjs groth16 fullProve, negate proof_a, encode for groth16-solana
// - instructions.ts: builders for IX-01 to IX-07 from the IDL
