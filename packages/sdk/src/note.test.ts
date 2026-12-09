import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createNote, noteFromSecrets, poseidonHash } from "./note.js";
import { FIELD_MODULUS } from "./constants.js";

// Run from the repo root so these paths resolve.
const read = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
const fx = read("fixtures/poseidon.json");
const saved = read("fixtures/proofs/note.json");

test("poseidonHash matches the shared fixtures", async () => {
  for (const c of fx.poseidon1) {
    assert.equal(await poseidonHash(c.inputs.map(BigInt)), BigInt(c.output));
  }
  for (const c of fx.poseidon2) {
    assert.equal(await poseidonHash(c.inputs.map(BigInt)), BigInt(c.output));
  }
});

test("noteFromSecrets reproduces the saved fixture note", async () => {
  const n = await noteFromSecrets(BigInt(saved.nullifier), BigInt(saved.secret));
  assert.equal(n.commitment, BigInt(saved.commitment));
  assert.equal(n.nullifierHash, BigInt(saved.nullifierHash));
});

test("createNote gives in-range, distinct secrets", async () => {
  const a = await createNote();
  const b = await createNote();
  for (const n of [a, b]) {
    assert.ok(n.nullifier < FIELD_MODULUS && n.secret < FIELD_MODULUS);
    assert.ok(n.commitment > 0n && n.commitment < FIELD_MODULUS);
  }
  assert.notEqual(a.nullifier, b.nullifier);
  assert.notEqual(a.commitment, b.commitment);
});