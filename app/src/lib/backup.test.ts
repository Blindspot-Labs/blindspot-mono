import { test } from "node:test";
import assert from "node:assert/strict";
import { decryptBackup, encryptBackup, isEncryptedBackup, passwordHint } from "./backup.ts";

const notes = ["blindspot-note-v1:devnet:POOL:aa:bb:cc", "blindspot-note-v1:devnet:POOL:dd:ee:ff"];

test("round-trip with the right password", async () => {
  const file = await encryptBackup(notes, "correct horse battery", 100_000);
  assert.ok(isEncryptedBackup(file));
  assert.deepEqual(await decryptBackup(file, "correct horse battery"), notes);
});

test("the file leaks no plaintext", async () => {
  const file = await encryptBackup(notes, "correct horse battery", 100_000);
  assert.ok(!file.includes("blindspot-note-v1"));
  assert.ok(!file.includes("POOL"));
});

test("wrong password and tampering are rejected", async () => {
  const file = await encryptBackup(notes, "correct horse battery", 100_000);
  await assert.rejects(decryptBackup(file, "wrong horse battery"), /Wrong password/);
  const j = JSON.parse(file);
  const ct = Buffer.from(j.ciphertext, "base64");
  ct[0] ^= 1;
  j.ciphertext = ct.toString("base64");
  await assert.rejects(decryptBackup(JSON.stringify(j), "correct horse battery"), /Wrong password/);
});

test("weak settings are refused", async () => {
  const file = JSON.parse(await encryptBackup(notes, "correct horse battery", 100_000));
  file.iterations = 1000;
  await assert.rejects(decryptBackup(JSON.stringify(file), "correct horse battery"), /not supported/);
});

test("password hints", () => {
  assert.equal(passwordHint("short").ok, false);
  assert.equal(passwordHint("long enough pass").ok, true);
});
