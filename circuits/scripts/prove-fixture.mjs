// Re-proves the existing fixture note (fixtures/proofs/note.json, leaf 0) with the current proving key, for a
// relayer whose keypair is kept in fixtures/proofs/relayer-keypair.json so it can sign the withdrawal.
// Use this after a new trusted setup: the note, root and recipient stay the same, so the note already approved
// on devnet stays withdrawable.
//
// Run from the repo root: node circuits/scripts/prove-fixture.mjs
import { buildPoseidon } from "circomlibjs";
import * as snarkjs from "snarkjs";
import { execFileSync } from "child_process";
import fs from "fs";
import bs58 from "bs58";

const DEPTH = 20;
const WASM = "circuits/build/withdraw_js/withdraw.wasm";
const ZKEY = "circuits/build/withdraw_final.zkey";
const VKEY = "circuits/verification_key.json";
const NOTE = "fixtures/proofs/note.json";
const RELAYER_KEYPAIR = "fixtures/proofs/relayer-keypair.json";
const MASK128 = (1n << 128n) - 1n;

const poseidon = await buildPoseidon();
const H = (...xs) => poseidon.F.toObject(poseidon(xs));
const hex32 = (x) => "0x" + x.toString(16).padStart(64, "0");

const note = JSON.parse(fs.readFileSync(NOTE, "utf8"));
const nullifier = BigInt(note.nullifier);
const secret = BigInt(note.secret);
if (H(nullifier, secret) !== BigInt(note.commitment)) throw new Error("note.json commitment does not match its secrets");
if (H(nullifier) !== BigInt(note.nullifierHash)) throw new Error("note.json nullifierHash does not match");

// Tree with the commitment at leaf 0 and nothing else (the root after the first approval).
const zeros = [0n];
for (let i = 0; i < DEPTH; i++) zeros.push(H(zeros[i], zeros[i]));
let root = BigInt(note.commitment);
for (let i = 0; i < DEPTH; i++) root = H(root, zeros[i]);
if (root !== BigInt(note.root)) throw new Error("note.json root does not match a leaf-0 tree");

if (!fs.existsSync(RELAYER_KEYPAIR)) {
  execFileSync("solana-keygen", ["new", "--no-bip39-passphrase", "--silent", "-o", RELAYER_KEYPAIR]);
}
const secretKey = Uint8Array.from(JSON.parse(fs.readFileSync(RELAYER_KEYPAIR, "utf8")));
const relayerBytes = secretKey.slice(32, 64);
const relayer = BigInt("0x" + Buffer.from(relayerBytes).toString("hex"));
const recipient = BigInt(note.recipient);
const fee = BigInt(note.fee);

const asStrings = (v) => (Array.isArray(v) ? v.map(asStrings) : v.toString());
const input = {
  root, nullifierHash: BigInt(note.nullifierHash),
  recipientHi: recipient >> 128n, recipientLo: recipient & MASK128,
  relayerHi: relayer >> 128n, relayerLo: relayer & MASK128,
  fee, nullifier, secret,
  pathElements: zeros.slice(0, DEPTH), pathIndices: Array(DEPTH).fill(0),
};
const circuitInput = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, asStrings(v)]));

const vk = JSON.parse(fs.readFileSync(VKEY, "utf8"));
const { proof, publicSignals } = await snarkjs.groth16.fullProve(circuitInput, WASM, ZKEY);
if (!(await snarkjs.groth16.verify(vk, publicSignals, proof))) throw new Error("new proof does not verify");

fs.writeFileSync("fixtures/proofs/proof.json", JSON.stringify(proof, null, 2));
fs.writeFileSync("fixtures/proofs/public.json", JSON.stringify(publicSignals, null, 2));
fs.writeFileSync(NOTE, JSON.stringify({ ...note, relayer: hex32(relayer) }, null, 2));
console.log(`proof verifies; relayer ${bs58.encode(relayerBytes)}; saved fixtures/proofs/{proof,public,note}.json`);
process.exit(0); // snarkjs keeps a worker alive otherwise
