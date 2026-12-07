// Builds fixtures/tree.json: commitments inserted in order, with the root after each insert.
// Run from the repo root: node circuits/scripts/make-tree.mjs
import { buildPoseidon } from "circomlibjs";
import fs from "fs";

const DEPTH = 20;
const poseidon = await buildPoseidon();
const H = (...xs) => poseidon.F.toObject(poseidon(xs));
const hex32 = (x) => "0x" + x.toString(16).padStart(64, "0");

const fx = JSON.parse(fs.readFileSync("fixtures/poseidon.json", "utf8"));

// zeros[i] = root of an empty subtree of height i
const zeros = [0n];
for (let i = 0; i < DEPTH; i++) zeros.push(H(zeros[i], zeros[i]));
if (hex32(zeros[DEPTH]) !== fx.emptyTree.zeros[DEPTH]) throw new Error("empty root != fixture");

// Incremental tree state, same as the program's Pool account.
const filled = zeros.slice(0, DEPTH);
let nextIndex = 0;

function insert(leaf) {
  let current = leaf;
  let position = nextIndex;

  for (let level = 0; level < DEPTH; level++) {
    let left, right;

    if (position % 2 === 0) {
      // we are a left child: remember ourselves, the right sibling is still empty
      filled[level] = current;
      left = current;
      right = zeros[level];
    } else {
      // we are a right child: the left sibling was saved when it was inserted
      left = filled[level];
      right = current;
    }

    current = H(left, right);
    position = Math.floor(position / 2);
  }

  nextIndex++;
  return current;
}

// Independent check: rebuild the root from scratch, layer by layer.
function naiveRoot(leaves) {
  let layer = leaves.slice();
  for (let level = 0; level < DEPTH; level++) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      const right = i + 1 < layer.length ? layer[i + 1] : zeros[level];
      next.push(H(layer[i], right));
    }
    layer = next.length ? next : [H(zeros[level], zeros[level])];
  }
  return layer[0];
}

const commitments = [1n, 2n, 3n, 4n, 5n];
const out = [];
for (const [index, c] of commitments.entries()) {
  const root = insert(c);
  const check = naiveRoot(commitments.slice(0, index + 1));
  if (root !== check) throw new Error(`root mismatch after leaf ${index}`);
  out.push({ index, commitment: hex32(c), root: hex32(root) });
}

fs.writeFileSync(
  "fixtures/tree.json",
  JSON.stringify(
    {
      description:
        "Approved-set tree, depth 20, Poseidon(left, right), empty leaf 0. Leaves inserted in order; root after each insert.",
      depth: DEPTH,
      emptyRoot: hex32(zeros[DEPTH]),
      leaves: out,
    },
    null,
    2
  )
);
console.log("saved fixtures/tree.json");
for (const l of out) console.log(l.index, l.root);