import "../polyfills";
// Deep imports keep @solana/web3.js out of the worker bundle; these modules only need circomlibjs and snarkjs.
import { ApprovedTree } from "@blindspot/sdk/dist/tree.js";
import { proveWithdraw } from "@blindspot/sdk/dist/prover.js";
import { noteFromSecrets } from "@blindspot/sdk/dist/note.js";

interface Job {
  nullifier: string;
  secret: string;
  leaves: string[];
  recipient: Uint8Array;
  relayer: Uint8Array;
  fee: string;
  wasmUrl: string;
  zkeyUrl: string;
}

const ctx = self as unknown as { onmessage: (e: MessageEvent<Job>) => void; postMessage: (m: unknown) => void };
const hex = (v: bigint) => v.toString(16).padStart(64, "0");

ctx.onmessage = async (e) => {
  try {
    const j = e.data;
    const started = performance.now();
    const note = await noteFromSecrets(BigInt("0x" + j.nullifier), BigInt("0x" + j.secret));
    const tree = await ApprovedTree.create();
    for (const leaf of j.leaves) tree.insert(BigInt("0x" + leaf));
    if (tree.indexOf(note.commitment) === undefined) throw new Error("This note is not in the approved set yet.");
    const p = await proveWithdraw(
      { note, tree, recipient: { toBytes: () => j.recipient }, relayer: { toBytes: () => j.relayer }, fee: BigInt(j.fee) },
      { wasm: j.wasmUrl, zkey: j.zkeyUrl }
    );
    ctx.postMessage({ type: "ok", proofA: p.proof.proofA, proofB: p.proof.proofB, proofC: p.proof.proofC, root: hex(p.root), nullifierHash: hex(p.nullifierHash), ms: Math.round(performance.now() - started) });
  } catch (err) {
    // Never include inputs in the message: they contain the note's secrets.
    ctx.postMessage({ type: "error", message: err instanceof Error ? err.message : "The proof could not be built." });
  }
};
