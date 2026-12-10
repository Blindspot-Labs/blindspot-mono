import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { encodeProof, encodePublicSignals, type SnarkjsProof } from "./prover.js";
import { BASE_FIELD_MODULUS } from "./constants.js";
import { fromBytesBE } from "./encoding.js";

// Run from the repo root so this path resolves.
const proof: SnarkjsProof = JSON.parse(fs.readFileSync("fixtures/proofs/proof.json", "utf8"));
const pub: string[] = JSON.parse(fs.readFileSync("fixtures/proofs/public.json", "utf8"));

test("encoded proof has the right sizes", () => {
  const e = encodeProof(proof);
  assert.equal(e.proofA.length, 64);
  assert.equal(e.proofB.length, 128);
  assert.equal(e.proofC.length, 64);
});

test("proof_a: x unchanged, y + (-y) = base field modulus", () => {
  const { proofA } = encodeProof(proof);
  assert.equal(fromBytesBE(proofA.slice(0, 32)), BigInt(proof.pi_a[0]));
  const negY = fromBytesBE(proofA.slice(32, 64));
  assert.equal(negY + BigInt(proof.pi_a[1]), BASE_FIELD_MODULUS);
});

test("proof_b: coordinates in c1, c0 order", () => {
  const { proofB } = encodeProof(proof);
  const part = (i: number) => fromBytesBE(proofB.slice(i * 32, i * 32 + 32));
  assert.equal(part(0), BigInt(proof.pi_b[0][1])); // x.c1
  assert.equal(part(1), BigInt(proof.pi_b[0][0])); // x.c0
  assert.equal(part(2), BigInt(proof.pi_b[1][1])); // y.c1
  assert.equal(part(3), BigInt(proof.pi_b[1][0])); // y.c0
});

test("proof_c: x then y, unchanged", () => {
  const { proofC } = encodeProof(proof);
  assert.equal(fromBytesBE(proofC.slice(0, 32)), BigInt(proof.pi_c[0]));
  assert.equal(fromBytesBE(proofC.slice(32, 64)), BigInt(proof.pi_c[1]));
});

test("public signals encode to seven 32-byte values", () => {
  const e = encodePublicSignals(pub);
  assert.equal(e.length, 7);
  for (const b of e) assert.equal(b.length, 32);
});

// ---- proveWithdraw ----------------------------------------------------------------------------

import { ApprovedTree } from "./tree.js";
import { noteFromSecrets } from "./note.js";
import { proveWithdraw, withdrawPublicSignals, type AddressLike } from "./prover.js";

const saved = JSON.parse(fs.readFileSync("fixtures/proofs/note.json", "utf8"));
const addr = (hex: string): AddressLike => {
  const bytes = Uint8Array.from(Buffer.from(BigInt(hex).toString(16).padStart(64, "0"), "hex"));
  return { toBytes: () => bytes };
};
const recipient = addr(saved.recipient);
const relayer = addr(saved.relayer);
const WASM = "circuits/build/withdraw_js/withdraw.wasm";
const ZKEY = "circuits/build/withdraw_final.zkey";
const haveCircuit = fs.existsSync(WASM) && fs.existsSync(ZKEY);

test("withdrawPublicSignals reproduces the fixture's public inputs in order", () => {
  const signals = withdrawPublicSignals({
    root: BigInt(saved.root),
    nullifierHash: BigInt(saved.nullifierHash),
    recipient,
    relayer,
    fee: BigInt(saved.fee),
  });
  assert.deepEqual(signals, pub);
});

async function fixtureTree(): Promise<ApprovedTree> {
  const note = await noteFromSecrets(BigInt(saved.nullifier), BigInt(saved.secret));
  const tree = await ApprovedTree.create();
  tree.insert(note.commitment);
  assert.equal(tree.root, BigInt(saved.root)); // same tree the fixture proof was made against
  return tree;
}

test("proveWithdraw refuses a note that is not approved yet, and a fee that is not a u64", async () => {
  const note = await noteFromSecrets(BigInt(saved.nullifier), BigInt(saved.secret));
  const empty = await ApprovedTree.create();
  const art = { wasm: WASM, zkey: ZKEY };
  await assert.rejects(proveWithdraw({ note, tree: empty, recipient, relayer, fee: 1n }, art), /not in the approved set/);
  const tree = await fixtureTree();
  await assert.rejects(proveWithdraw({ note, tree, recipient, relayer, fee: 1n << 64n }, art), /u64/);
  await assert.rejects(proveWithdraw({ note, tree, recipient, relayer, fee: -1n }, art), /u64/);
});

test("proveWithdraw makes a proof that verifies, and a changed recipient does not", { skip: !haveCircuit && "circuits/build not present" }, async () => {
  const snarkjs = await import("snarkjs");
  const vk = JSON.parse(fs.readFileSync("circuits/verification_key.json", "utf8"));
  const note = await noteFromSecrets(BigInt(saved.nullifier), BigInt(saved.secret));
  const tree = await fixtureTree();

  const out = await proveWithdraw({ note, tree, recipient, relayer, fee: BigInt(saved.fee) }, { wasm: WASM, zkey: ZKEY, verificationKey: vk });
  assert.deepEqual(out.publicSignals, pub);
  assert.equal(out.root, BigInt(saved.root));
  assert.equal(out.nullifierHash, BigInt(saved.nullifierHash));
  assert.equal(out.proof.proofA.length, 64);
  assert.equal(out.proof.proofB.length, 128);
  assert.equal(out.proof.proofC.length, 64);

  // The same proof must not verify for another recipient (REQ-27).
  const other = withdrawPublicSignals({ root: out.root, nullifierHash: out.nullifierHash, recipient: relayer, relayer, fee: out.fee });
  const raw = await snarkjs.groth16.fullProve(
    {
      root: pub[0], nullifierHash: pub[1], recipientHi: pub[2], recipientLo: pub[3], relayerHi: pub[4], relayerLo: pub[5], fee: pub[6],
      nullifier: note.nullifier.toString(), secret: note.secret.toString(),
      pathElements: tree.getPath(0).pathElements.map(String), pathIndices: tree.getPath(0).pathIndices.map(String),
    },
    WASM,
    ZKEY
  );
  assert.equal(await snarkjs.groth16.verify(vk, raw.publicSignals, raw.proof), true);
  assert.equal(await snarkjs.groth16.verify(vk, other, raw.proof), false);
});
