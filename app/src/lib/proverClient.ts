import { toHex64 } from "./format";
import { loadProvingFiles } from "./provingFiles";

export interface ProveJob {
  nullifier: bigint;
  secret: bigint;
  /** Approved commitments in leaf order. */
  leaves: bigint[];
  recipient: Uint8Array;
  relayer: Uint8Array;
  fee: bigint;
}

export interface ProveResult {
  proofA: Uint8Array;
  proofB: Uint8Array;
  proofC: Uint8Array;
  root: bigint;
  nullifierHash: bigint;
  ms: number;
}

/** Proves in a Web Worker so the page stays responsive (PRD 6.6). Secrets stay in this browser. */
export async function proveInWorker(job: ProveJob): Promise<ProveResult> {
  const files = await loadProvingFiles();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/prover.worker.ts", import.meta.url), { type: "module" });
    const done = () => worker.terminate();
    worker.onmessage = (e: MessageEvent) => {
      const m = e.data as { type: string; message?: string; proofA: Uint8Array; proofB: Uint8Array; proofC: Uint8Array; root: string; nullifierHash: string; ms: number };
      done();
      if (m.type === "ok") resolve({ proofA: m.proofA, proofB: m.proofB, proofC: m.proofC, root: BigInt("0x" + m.root), nullifierHash: BigInt("0x" + m.nullifierHash), ms: m.ms });
      else reject(new Error(m.message ?? "The proof could not be built."));
    };
    worker.onerror = (e) => {
      done();
      reject(new Error(e.message || "The proof worker stopped unexpectedly."));
    };
    worker.postMessage({
      nullifier: toHex64(job.nullifier),
      secret: toHex64(job.secret),
      leaves: job.leaves.map(toHex64),
      recipient: job.recipient,
      relayer: job.relayer,
      fee: job.fee.toString(),
      wasmUrl: files.wasm,
      zkeyUrl: files.zkey,
    });
  });
}

/** Starts downloading the proving files as soon as the Withdraw screen opens, so the first proof doesn't wait. */
export function prefetchProvingFiles(): void {
  loadProvingFiles().catch(() => undefined);
}
