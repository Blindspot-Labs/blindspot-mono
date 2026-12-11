import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDuration, formatUnits, fromHex, toHex64 } from "./format.ts";

test("formatUnits keeps bigint precision", () => {
  assert.equal(formatUnits(100_000_000n, 6), "100");
  assert.equal(formatUnits(99_900_000n, 6), "99.9");
  assert.equal(formatUnits(1n, 6), "0.000001");
  assert.equal(formatUnits(1_234_567_890_123n, 6), "1,234,567.890123");
  assert.equal(formatUnits(-5_000_000n, 6), "-5");
  assert.equal(formatUnits(2_000_000n, 9), "0.002");
});

test("hex helpers", () => {
  assert.equal(toHex64(255n).length, 64);
  assert.equal(fromHex(toHex64(255n), 64), 255n);
  assert.throws(() => fromHex("zz"));
  assert.throws(() => fromHex("ab", 64));
});

test("durations", () => {
  assert.equal(formatDuration(0), "now");
  assert.equal(formatDuration(604800), "7d 0h");
  assert.equal(formatDuration(3700), "1h 1m");
  assert.equal(formatDuration(30), "1m");
});
