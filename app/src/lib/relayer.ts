import { Keypair, PublicKey } from "@solana/web3.js";
import { CONFIG } from "../config";
import { RelayerError, UserError } from "./errors";
import { bytesToHex, toHex64 } from "./format";

// Relayer interface (PRD section 7, proposed):
//   GET  {url}/relayer   -> { "address": "<base58>", "fee": "<base units, string>" }
//   POST {url}/withdraw  <- { proofA, proofB, proofC (hex), root, nullifierHash (64 hex), recipient (base58), fee (string) }
//                        -> { "signature": "<base58>" }  or  { "error": { "code": 6015, "name": "NoteAlreadySpent", "message": "..." } }

export type RelayerMode = "http" | "self" | "mock";

export const relayerMode: RelayerMode = CONFIG.relayerUrl === "mock" ? "mock" : CONFIG.relayerUrl === "self" ? "self" : "http";

export interface RelayerQuote {
  address: PublicKey;
  /** Base units. */
  fee: bigint;
}

const mockRelayer = Keypair.generate().publicKey;

export async function getRelayerQuote(selfAddress: PublicKey | null): Promise<RelayerQuote> {
  if (relayerMode === "mock") return { address: mockRelayer, fee: 100_000n };
  if (relayerMode === "self") {
    if (!selfAddress) throw new UserError("Dev mode: connect a wallet. It acts as the relayer and pays the network fee.");
    return { address: selfAddress, fee: 0n };
  }
  const res = await fetch(`${CONFIG.relayerUrl}/relayer`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Relayer is not available (HTTP ${res.status})`);
  const body = (await res.json()) as { address?: string; fee?: string | number };
  if (!body.address || body.fee === undefined) throw new Error("Relayer returned an unexpected response");
  return { address: new PublicKey(body.address), fee: BigInt(body.fee) };
}

export interface WithdrawRequest {
  proofA: Uint8Array;
  proofB: Uint8Array;
  proofC: Uint8Array;
  root: bigint;
  nullifierHash: bigint;
  recipient: PublicKey;
  fee: bigint;
}

/** Sends the proof to the relayer. Only public values leave the browser (PRD section 10). */
export async function submitToRelayer(req: WithdrawRequest): Promise<string> {
  if (relayerMode === "mock") {
    await new Promise((r) => setTimeout(r, 1800));
    return "MOCK" + bytesToHex(req.proofA.slice(0, 20));
  }
  const res = await fetch(`${CONFIG.relayerUrl}/withdraw`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      proofA: bytesToHex(req.proofA),
      proofB: bytesToHex(req.proofB),
      proofC: bytesToHex(req.proofC),
      root: toHex64(req.root),
      nullifierHash: toHex64(req.nullifierHash),
      recipient: req.recipient.toBase58(),
      fee: req.fee.toString(),
    }),
  });
  let body: { signature?: string; error?: { code?: number | string; name?: string; message?: string } } = {};
  try {
    body = await res.json();
  } catch {
    /* non-JSON error */
  }
  if (!res.ok || !body.signature) {
    const e = body.error ?? {};
    throw new RelayerError(e.message ?? `Relayer refused the withdrawal (HTTP ${res.status})`, e.name, e.code);
  }
  return body.signature;
}
