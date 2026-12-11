import { Connection, PublicKey, SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@blindspot/sdk";
import { CONFIG } from "../config";

const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

export type DestinationCheck =
  | { ok: true; address: PublicKey; warnings: string[]; isNew: boolean }
  | { ok: false; error: string };

/** Synchronous part: format, on-curve, and known non-wallet addresses. */
export function checkDestinationFormat(input: string, known: { vault: PublicKey; relayer?: PublicKey }): DestinationCheck {
  const text = input.trim();
  if (!text) return { ok: false, error: "Enter the address that should receive the payment." };
  let address: PublicKey;
  try {
    address = new PublicKey(text);
  } catch {
    return { ok: false, error: "This is not a valid Solana address." };
  }
  if (!PublicKey.isOnCurve(address.toBytes())) {
    return { ok: false, error: "This address cannot sign (it belongs to a program). Use a normal wallet address you control." };
  }
  const blocked: [PublicKey | undefined, string][] = [
    [CONFIG.pool, "This is the pool's address, not a wallet."],
    [CONFIG.mint, "This is the token's address, not a wallet."],
    [known.vault, "This is the pool's vault, not a wallet."],
    [known.relayer, "This is the relayer's address. Use your own wallet address."],
  ];
  for (const [key, error] of blocked) if (key && key.equals(address)) return { ok: false, error };
  return { ok: true, address, warnings: [], isNew: true };
}

/**
 * Full check (PRD 6.6, 10): adds the on-chain checks. Users often paste their USDC token account instead of their
 * wallet; the payout would then go to an account nobody can use.
 */
export async function checkDestination(
  connection: Connection,
  input: string,
  known: { vault: PublicKey; relayer?: PublicKey; connectedWallet?: PublicKey | null }
): Promise<DestinationCheck> {
  const basic = checkDestinationFormat(input, known);
  if (!basic.ok) return basic;
  const warnings: string[] = [];
  const info = await connection.getAccountInfo(basic.address, "confirmed");
  if (info) {
    if (info.owner.equals(TOKEN_PROGRAM_ID) || info.owner.equals(TOKEN_2022_PROGRAM_ID)) {
      return { ok: false, error: "This is a token account. Paste the wallet address that owns it instead." };
    }
    if (info.executable) return { ok: false, error: "This is a program, not a wallet." };
    if (!info.owner.equals(SystemProgram.programId)) {
      warnings.push("This address is owned by a program, not a normal wallet. Make sure you can sign for it.");
    }
    warnings.push("This address has been used before. A fresh address that was never linked to you keeps the payment private.");
  }
  if (known.connectedWallet && known.connectedWallet.equals(basic.address)) {
    warnings.unshift("This is the wallet you connected. Withdrawing here links the payment to you and undoes the privacy.");
  }
  return { ok: true, address: basic.address, warnings, isNew: !info };
}
