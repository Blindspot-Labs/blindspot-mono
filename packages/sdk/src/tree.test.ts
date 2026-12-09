import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  ApprovedTree,
  DEPOSIT_APPROVED_DISCRIMINATOR,
  decodeDepositApproved,
  parseApprovedLogs,
  type ApprovedEvent,
} from "./tree.js";
import { getHasher } from "./note.js";
import { toBytes32BE } from "./encoding.js";

// Run from the repo root so these paths resolve.
const read = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
const fx = read("fixtures/tree.json");
const poseidonFx = read("fixtures/poseidon.json");
const commitments: bigint[] = fx.leaves.map((l: any) => BigInt(l.commitment));
const roots: bigint[] = fx.leaves.map((l: any) => BigInt(l.root));

test("empty root and zero hashes match the shared fixtures", async () => {
  const tree = await ApprovedTree.create();
  assert.equal(tree.root, BigInt(fx.emptyRoot));
  poseidonFx.emptyTree.zeros.forEach((z: string, i: number) => assert.equal(tree.zeros[i], BigInt(z)));
});

test("root after each insert matches fixtures/tree.json (same data the program is tested with)", async () => {
  const tree = await ApprovedTree.create();
  commitments.forEach((c, i) => {
    const { leafIndex, root } = tree.insert(c);
    assert.equal(leafIndex, i);
    assert.equal(root, roots[i]);
    assert.equal(tree.root, roots[i]);
  });
  assert.equal(tree.size, commitments.length);
});

test("every Merkle path recomputes the current root (the circuit's left/right rule)", async () => {
  const hash = await getHasher();
  const tree = await ApprovedTree.create();
  for (const c of commitments) tree.insert(c);
  commitments.forEach((c, i) => {
    const path = tree.getPath(i);
    assert.equal(path.pathElements.length, 20);
    assert.equal(path.root, tree.root);
    assert.equal(ApprovedTree.computeRoot(hash, c, path), tree.root);
    // bit i of the leaf index: 0 = left child, 1 = right child
    path.pathIndices.forEach((bit, level) => assert.equal(bit, (i >> level) & 1));
  });
  assert.deepEqual(tree.getPathFor(commitments[3]), tree.getPath(3));
});

test("a small tree with a naive layer-by-layer rebuild agrees", async () => {
  const hash = await getHasher();
  const tree = await ApprovedTree.create(3);
  const leaves = [11n, 22n, 33n, 44n, 55n];
  for (const l of leaves) tree.insert(l);
  let layer = [...leaves];
  for (let level = 0; level < 3; level++) {
    const next: bigint[] = [];
    for (let i = 0; i < layer.length; i += 2) next.push(hash([layer[i], i + 1 < layer.length ? layer[i + 1] : tree.zeros[level]]));
    layer = next;
  }
  assert.equal(tree.root, layer[0]);
});

test("insert refuses zero, out-of-field, duplicate and overflow", async () => {
  const tree = await ApprovedTree.create(2);
  assert.throws(() => tree.insert(0n));
  assert.throws(() => tree.insert(21888242871839275222246405745257275088548364400416034343698204186575808495617n));
  tree.insert(1n);
  assert.throws(() => tree.insert(1n), /already/);
  tree.insert(2n);
  tree.insert(3n);
  tree.insert(4n);
  assert.throws(() => tree.insert(5n), /full/);
});

test("getPath refuses a leaf that is not there", async () => {
  const tree = await ApprovedTree.create();
  tree.insert(7n);
  assert.throws(() => tree.getPath(1));
  assert.throws(() => tree.getPathFor(8n), /not in the approved set/);
});

const events = (): ApprovedEvent[] => commitments.map((commitment, leafIndex) => ({ commitment, leafIndex, root: roots[leafIndex] }));

test("fromEvents rebuilds the tree whatever order the events arrive in", async () => {
  const shuffled = events().reverse();
  const tree = await ApprovedTree.fromEvents(shuffled);
  assert.equal(tree.root, roots[roots.length - 1]);
  assert.equal(tree.size, commitments.length);
});

test("fromEvents rejects a gap, a duplicate and a wrong root", async () => {
  const all = events();
  await assert.rejects(ApprovedTree.fromEvents([all[0], all[2]]), /expects leaf 1/);
  await assert.rejects(ApprovedTree.fromEvents([all[0], all[0]]), /duplicate/);
  await assert.rejects(ApprovedTree.fromEvents([{ ...all[0], root: roots[1] }]), /root mismatch/);
});

function eventLog(e: ApprovedEvent, pool: Uint8Array): string {
  const buf = new Uint8Array(108);
  buf.set(DEPOSIT_APPROVED_DISCRIMINATOR, 0);
  buf.set(pool, 8);
  buf.set(toBytes32BE(e.commitment), 40);
  new DataView(buf.buffer).setUint32(72, e.leafIndex, true);
  buf.set(toBytes32BE(e.root), 76);
  return "Program data: " + Buffer.from(buf).toString("base64");
}

test("DepositApproved log lines decode, and other lines and other pools are ignored", () => {
  const pool = new Uint8Array(32).fill(9);
  const otherPool = new Uint8Array(32).fill(1);
  const [e0, e1] = events();
  const logs = [
    "Program 7u1w2TZSbg71inu34q2rp5ZwriBwifJ5MAGxCjZbbsa5 invoke [1]",
    eventLog(e0, pool),
    "Program data: AAAA", // some other event
    eventLog(e1, otherPool),
    "Program 7u1w2TZSbg71inu34q2rp5ZwriBwifJ5MAGxCjZbbsa5 success",
  ];
  assert.deepEqual(parseApprovedLogs(logs, pool), [e0]);
  assert.equal(parseApprovedLogs(logs).length, 2);
  assert.equal(decodeDepositApproved("AAAA"), undefined);
});
