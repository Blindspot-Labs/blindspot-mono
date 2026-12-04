// Makes a note, puts it at leaf 0 of an otherwise empty depth-20 approved-set tree,
// proves a withdrawal with snarkjs, verifies it, and saves fixtures for Track A.
import { buildPoseidon } from "circomlibjs";
import * as snarkjs from "snarkjs";
import crypto from "crypto";
import fs from "fs";

const DEPTH = 20;
const WASM = "circuits/build/withdraw_js/withdraw.wasm";
const ZKEY = "circuits/build/withdraw_final.zkey";
const VKEY = "circuits/verification_key.json";

const poseidon = await buildPoseidon();
const H = (...xs) => poseidon.F.toObject(poseidon(xs)); // BigInt out
const hex32 = (x) => "0x" + x.toString(16).padStart(64, "0");
const randBytes = (n) => BigInt("0x" + crypto.randomBytes(n).toString("hex"));
const MASK128 = (1n << 128n) - 1n;

// 1. Hash sanity check against the shared fixture (stop if the hash disagrees).
const fx = JSON.parse(fs.readFileSync("fixtures/poseidon.json", "utf8"));
if (hex32(H(1n, 2n)) !== fx.poseidon2[0].output) throw new Error("Poseidon(1,2) != fixture");

// 2. The note: two secrets (31 random bytes each, so they are below the field modulus).
const nullifier = randBytes(31);
const secret = randBytes(31);
const commitment = H(nullifier, secret);
const nullifierHash = H(nullifier);

// 3. Tree: empty subtree values, then walk up from leaf 0.
const zeros = [0n];
for (let i = 0; i < DEPTH; i++) zeros.push(H(zeros[i], zeros[i]));
if (hex32(zeros[DEPTH]) !== fx.emptyTree.zeros[DEPTH]) throw new Error("empty root != fixture");

const pathElements = [];
const pathIndices = [];
let node = commitment;
for (let i = 0; i < DEPTH; i++) {
  pathElements.push(zeros[i]); // everything to the right of leaf 0 is empty
  pathIndices.push(0);         // bit i of index 0 is 0: we are the left child
  node = H(node, zeros[i]);    // parent = Poseidon(left, right)
}
const root = node;

// 4. Circuit input. recipient/relayer are 32-byte addresses split into 128-bit halves.
const recipient = randBytes(32);
const relayer = randBytes(32);
const fee = 500000n; // 0.5 USDC
const input = {
  root, nullifierHash,
  recipientHi: recipient >> 128n, recipientLo: recipient & MASK128,
  relayerHi: relayer >> 128n, relayerLo: relayer & MASK128,
  fee, nullifier, secret, pathElements, pathIndices,
};
const asStrings = (v) => (Array.isArray(v) ? v.map(asStrings) : v.toString());
const circuitInput = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, asStrings(v)]));

// 5. Prove and verify.
const vk = JSON.parse(fs.readFileSync(VKEY, "utf8"));
const { proof, publicSignals } = await snarkjs.groth16.fullProve(circuitInput, WASM, ZKEY);
console.log("valid proof verifies:", await snarkjs.groth16.verify(vk, publicSignals, proof));

// 6. Negative tests: each of these MUST fail.
const tampered = [...publicSignals];
tampered[2] = (BigInt(tampered[2]) + 1n).toString(); // change recipientHi after proving
console.log("tampered recipient verifies (want false):", await snarkjs.groth16.verify(vk, tampered, proof));
try {
  await snarkjs.groth16.fullProve({ ...circuitInput, secret: (secret + 1n).toString() }, WASM, ZKEY);
  console.log("wrong secret: proof was made (BAD)");
} catch { console.log("wrong secret rejected (good)"); }

// 7. Save for Track A (IX-05 tests). Public order: root, nullifierHash, recHi, recLo, relHi, relLo, fee.
fs.mkdirSync("fixtures/proofs", { recursive: true });
fs.writeFileSync("fixtures/proofs/proof.json", JSON.stringify(proof, null, 2));
fs.writeFileSync("fixtures/proofs/public.json", JSON.stringify(publicSignals, null, 2));
fs.writeFileSync("fixtures/proofs/note.json", JSON.stringify({
  nullifier: hex32(nullifier), secret: hex32(secret), commitment: hex32(commitment),
  nullifierHash: hex32(nullifierHash), root: hex32(root),
  recipient: hex32(recipient), relayer: hex32(relayer), fee: fee.toString(), leafIndex: 0,
}, null, 2));
console.log("saved fixtures/proofs/{proof,public,note}.json");
process.exit(0); // snarkjs keeps a worker alive otherwise