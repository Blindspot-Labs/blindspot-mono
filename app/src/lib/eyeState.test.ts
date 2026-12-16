import { test } from "node:test";
import assert from "node:assert/strict";
import { payPhase, phaseLabel, requestPhase, requestsPhase, withdrawPhase, type EyePhase } from "./eyeState.ts";

test("withdraw: idle, reading, proving, sending, done and failed", () => {
  assert.equal(withdrawPhase(null, false, false), "watch");
  assert.equal(withdrawPhase(["active", "idle", "idle", "idle"], false, false), "scan");
  assert.equal(withdrawPhase(["done", "active", "idle", "idle"], false, false), "focus");
  assert.equal(withdrawPhase(["done", "done", "active", "idle"], false, false), "release");
  assert.equal(withdrawPhase(["done", "done", "done", "active"], false, false), "release");
  assert.equal(withdrawPhase(["done", "done", "done", "done"], true, false), "closed");
  assert.equal(withdrawPhase(["done", "error", "idle", "idle"], false, true), "worried");
});

test("withdraw: a retry after a changed pool goes back to scanning", () => {
  assert.equal(withdrawPhase(["active", "done", "idle", "idle"], false, false), "scan");
});

test("pay: only the payer's own deposit flies", () => {
  assert.equal(payPhase(false, "pending"), "watch");
  assert.equal(payPhase(true, undefined), "watch");
  assert.equal(payPhase(true, "pending"), "fly");
  assert.equal(payPhase(true, "approved"), "fly");
  assert.equal(payPhase(true, "declined"), "worried");
  assert.equal(payPhase(true, "refunded"), "worried");
});

test("a created request flies until it is withdrawn", () => {
  assert.equal(requestPhase(undefined), "fly");
  assert.equal(requestPhase("waiting"), "fly");
  assert.equal(requestPhase("pending"), "fly");
  assert.equal(requestPhase("ready"), "fly");
  assert.equal(requestPhase("withdrawn"), "closed");
  assert.equal(requestPhase("rejected"), "worried");
});

test("requests list flies while a payment is on its way or waiting", () => {
  assert.equal(requestsPhase([]), "watch");
  assert.equal(requestsPhase(["waiting", "withdrawn"]), "watch");
  assert.equal(requestsPhase(["withdrawn", "pending"]), "fly");
  assert.equal(requestsPhase(["ready"]), "fly");
});

test("every phase has a label", () => {
  const all: EyePhase[] = ["watch", "fly", "scan", "focus", "release", "closed", "worried"];
  for (const p of all) assert.ok(phaseLabel(p).length > 0);
});
