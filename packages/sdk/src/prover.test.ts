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