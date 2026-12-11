import { test } from "node:test";
import assert from "node:assert/strict";
import { extractNoteTexts, formatNoteText, parseNoteText } from "./noteText.ts";

const parts = {
  cluster: "devnet",
  pool: "EKqcGQBMvu3S3LGFfAvFwFZPaobLNzdjHU9ahbTsGz8Z",
  nullifier: 0x0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1fn,
  secret: 0xabcdefn,
  commitment: 0x1234n,
};

test("format and parse round-trip", () => {
  const text = formatNoteText(parts);
  assert.match(text, /^blindspot-note-v1:devnet:EKqc/);
  assert.deepEqual(parseNoteText(text), parts);
});

test("secrets are fixed-width hex", () => {
  const segs = formatNoteText(parts).split(":");
  assert.equal(segs[3].length, 62);
  assert.equal(segs[4].length, 62);
  assert.equal(segs[5].length, 64);
});

test("rejects a damaged note without echoing its secrets", () => {
  const text = formatNoteText(parts).slice(0, -3);
  assert.throws(() => parseNoteText(text), (e: Error) => !e.message.includes(text.split(":")[3]));
  assert.throws(() => parseNoteText("hello"), /not a Blindspot note/);
});

test("rejects secrets wider than 31 bytes", () => {
  assert.throws(() => formatNoteText({ ...parts, nullifier: 1n << 248n }));
});

test("extracts notes from a file, deduplicated", () => {
  const a = formatNoteText(parts);
  const b = formatNoteText({ ...parts, secret: 7n, commitment: 9n });
  const file = JSON.stringify({ format: "blindspot-notes-v1", notes: [a, b, a] });
  assert.deepEqual(extractNoteTexts(file), [a, b]);
  assert.deepEqual(extractNoteTexts("Blindspot note\n\n" + a + "\n"), [a]);
});
