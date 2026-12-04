// Checks the saved fixture proof against the verification key.
// Run from the repo root: node --test --test-force-exit circuits/test/
import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import * as snarkjs from "snarkjs";

const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const vk = read("circuits/verification_key.json");
const proof = read("fixtures/proofs/proof.json");
const pub = read("fixtures/proofs/public.json");
const note = read("fixtures/proofs/note.json");

const MASK128 = (1n << 128n) - 1n;

test("verification key has 7 public inputs", () => {
  assert.equal(vk.nPublic, 7);
  assert.equal(vk.IC.length, 8);
  assert.equal(pub.length, 7);
});

test("public inputs are in the INTERFACES.md order", () => {
  const recipient = BigInt(note.recipient);
  const relayer = BigInt(note.relayer);
  assert.equal(pub[0], BigInt(note.root).toString());          // root
  assert.equal(pub[1], BigInt(note.nullifierHash).toString()); // nullifier hash
  assert.equal(pub[2], (recipient >> 128n).toString());        // recipient hi
  assert.equal(pub[3], (recipient & MASK128).toString());      // recipient lo
  assert.equal(pub[4], (relayer >> 128n).toString());          // relayer hi
  assert.equal(pub[5], (relayer & MASK128).toString());        // relayer lo
  assert.equal(pub[6], note.fee);                              // fee
});

test("fixture proof verifies", async () => {
  assert.equal(await snarkjs.groth16.verify(vk, pub, proof), true);
});

test("changing any public input makes verification fail", async () => {
  for (let i = 0; i < pub.length; i++) {
    const tampered = [...pub];
    tampered[i] = (BigInt(tampered[i]) + 1n).toString();
    assert.equal(
      await snarkjs.groth16.verify(vk, tampered, proof),
      false,
      `public input ${i} was changed but the proof still verified`
    );
  }
});

test("a proof checked against a different key fails to verify", async () => {
  const other = structuredClone(vk);
  other.IC[1] = other.IC[2]; // corrupt the key
  assert.equal(await snarkjs.groth16.verify(other, pub, proof), false);
});