import test from "node:test";
import assert from "node:assert/strict";
import { chainalysisSanctions, parseBlocklist, screen } from "./screen.js";

const clean = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const bad = "4UVutzNhfWnXR7DjrotevwaJtTvcavy5Xs9AFbNcRiCz";

test("approves a payer that is on no list", async () => {
  assert.deepEqual(await screen(clean, { blocklist: new Set() }), { decision: "approve" });
});

test("declines a payer on the local blocklist", async () => {
  const v = await screen(bad, { blocklist: new Set([bad]) });
  assert.equal(v.decision, "decline");
});

test("declines a payer the sanctions API flags", async () => {
  const v = await screen(clean, { blocklist: new Set(), sanctions: async () => "sanctioned (test)" });
  assert.deepEqual(v, { decision: "decline", reason: "sanctioned (test)" });
});

test("never approves when the sanctions API fails (fail closed)", async () => {
  const v = await screen(clean, {
    blocklist: new Set(),
    sanctions: async () => {
      throw new Error("timeout");
    },
  });
  assert.equal(v.decision, "retry");
});

test("blocklist parsing rejects malformed files", () => {
  assert.deepEqual([...parseBlocklist('{"addresses":[" a ","b"]}')], ["a", "b"]);
  assert.throws(() => parseBlocklist('{"addresses":[1]}'));
  assert.throws(() => parseBlocklist("[]"));
});

test("Chainalysis response: identifications mean sanctioned, empty means clean, errors throw", async () => {
  const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
  assert.match((await chainalysisSanctions("k", reply(200, { identifications: [{ category: "sanctions", name: "OFAC" }] }))(bad))!, /OFAC/);
  assert.equal(await chainalysisSanctions("k", reply(200, { identifications: [] }))(clean), undefined);
  await assert.rejects(chainalysisSanctions("k", reply(401, {}))(clean));
});
