import { PublicKey } from "@solana/web3.js";

function required(name: keyof ImportMetaEnv): string {
  const value = import.meta.env[name];
  if (!value) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
  return value;
}

/** Absolute URL, so the proof worker resolves it the same way as the page. */
function absolute(url: string): string {
  return new URL(url, window.location.href).href;
}

export const CONFIG = {
  cluster: import.meta.env.VITE_CLUSTER || "devnet",
  rpcUrl: required("VITE_RPC_URL"),
  pool: new PublicKey(required("VITE_POOL")),
  mint: new PublicKey(required("VITE_MINT")),
  relayerUrl: required("VITE_RELAYER_URL").replace(/\/+$/, ""),
  wasmUrl: absolute(required("VITE_WASM_URL")),
  zkeyUrl: absolute(required("VITE_ZKEY_URL")),
} as const;

/** Genesis hashes, so the app can check that its own RPC is on the cluster it claims (wallets do not report theirs). */
export const GENESIS_HASH: Record<string, string> = {
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
  testnet: "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY",
  "mainnet-beta": "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
};

/** Rent for a Deposit account (118 bytes) is 1,712,160 lamports, never refunded; plus the transaction fee. */
export const MIN_SOL_FOR_DEPOSIT = 2_000_000n;
/** A reclaim only pays the transaction fee. */
export const MIN_SOL_FOR_TX = 10_000n;

export const TOKEN_SYMBOL = "test USDC";
