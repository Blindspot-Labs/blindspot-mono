import { Connection, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { UserError } from "./errors";

export interface WalletLike {
  publicKey: PublicKey | null;
  signTransaction?: (tx: Transaction) => Promise<Transaction>;
  sendTransaction: (tx: Transaction, connection: Connection, opts?: { preflightCommitment?: "confirmed" }) => Promise<string>;
}

/** A failed transaction, with its logs so the program error can be named. */
export class TxFailedError extends Error {
  constructor(
    message: string,
    readonly logs: string[],
    readonly signature?: string
  ) {
    super(message);
    this.name = "TxFailedError";
  }
}

/**
 * Builds, signs and sends a transaction through the app's own devnet connection. Wallets do not report which
 * cluster they are on, so signing only and sending ourselves keeps the transaction on the right cluster.
 */
export async function sendWithWallet(connection: Connection, wallet: WalletLike, ixs: TransactionInstruction[]): Promise<string> {
  if (!wallet.publicKey) throw new UserError("Connect your wallet first.");
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: wallet.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  let signature: string;
  if (wallet.signTransaction) {
    const signed = await wallet.signTransaction(tx);
    signature = await connection.sendRawTransaction(signed.serialize(), { preflightCommitment: "confirmed" });
  } else {
    signature = await wallet.sendTransaction(tx, connection, { preflightCommitment: "confirmed" });
  }
  await waitForConfirmation(connection, signature, lastValidBlockHeight);
  return signature;
}

/** Polls signature status (no websockets, so the CSP only needs the RPC's https origin). */
export async function waitForConfirmation(connection: Connection, signature: string, lastValidBlockHeight?: number): Promise<void> {
  const started = Date.now();
  for (;;) {
    const { value } = await connection.getSignatureStatuses([signature]);
    const status = value[0];
    if (status?.err) {
      const tx = await connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }).catch(() => null);
      throw new TxFailedError(`Transaction failed: ${JSON.stringify(status.err)}`, tx?.meta?.logMessages ?? [], signature);
    }
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) return;
    if (lastValidBlockHeight !== undefined) {
      const height = await connection.getBlockHeight("confirmed");
      if (height > lastValidBlockHeight) throw new Error("Transaction expired: block height exceeded");
    }
    if (Date.now() - started > 90_000) throw new Error("Transaction expired: no confirmation after 90 seconds");
    await new Promise((r) => setTimeout(r, 1500));
  }
}
