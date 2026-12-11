import { CONFIG } from "../config";

export function explorerUrl(kind: "tx" | "address", id: string): string {
  const cluster = CONFIG.cluster === "mainnet-beta" ? "" : `?cluster=${encodeURIComponent(CONFIG.cluster)}`;
  return `https://explorer.solana.com/${kind}/${id}${cluster}`;
}
