import { describeProgramError } from "@blindspot/sdk";

/** An error whose message is already plain language for the user. */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

/** A structured error returned by the relayer's POST /withdraw. */
export class RelayerError extends Error {
  constructor(
    message: string,
    readonly errorName?: string,
    readonly code?: string | number
  ) {
    super(message);
    this.name = "RelayerError";
  }
}

/** Program errors by IDL name (packages/sdk/src/idl/blindspot.json), PRD section 9 plus the cases it missed. */
const PROGRAM_MESSAGES: Record<string, string> = {
  DepositAlreadyExists: "This request was already paid. Ask the recipient for a new one.",
  InvalidCommitment: "This payment link is broken. Ask the recipient for a new one.",
  WrongMint: "This pool takes a different token than the one in your wallet.",
  InsufficientFunds: "You need at least the deposit amount in your wallet.",
  UnknownRoot: "The pool changed while we were building your proof. Retrying didn't help; try again.",
  NoteAlreadySpent: "This note was already withdrawn.",
  FeeTooHigh: "The relayer fee is above the pool's limit. Refresh and try again.",
  InvalidProof: "The proof was rejected. Check that you pasted the right note.",
  NonCanonicalPublicInput: "The withdrawal was built incorrectly. Report it with the details below.",
  WrongRecipientAccount: "The withdrawal was built with the wrong token account. Report it with the details below.",
  NotDepositPayer: "Only the wallet that paid can reclaim this deposit.",
  DepositApproved: "This payment was approved, so it now belongs to the recipient.",
  PendingTimeoutNotPassed: "This deposit cannot be reclaimed yet. It becomes available once the pending timeout has passed.",
  DepositAlreadyRefunded: "You already reclaimed this deposit.",
  DepositNotPending: "This deposit was already screened.",
  "Anchor(3012)": "Your wallet has no test USDC account yet. Get test USDC first.",
  "Anchor(3007)": "This pool takes a different kind of token.",
};

const PATTERNS: [RegExp, string][] = [
  [/user rejected|rejected the request|declined|cancelled|canceled/i, "You cancelled the request in your wallet."],
  [/blockhash not found|block height exceeded|has expired|TransactionExpired/i, "The network took too long to confirm. Try again."],
  [/insufficient lamports|no record of a prior credit|insufficient funds for (fee|rent)/i, "You need more devnet SOL for network costs."],
  [/429|too many requests|rate limit/i, "The devnet RPC is limiting requests. Wait a few seconds and try again."],
  [/failed to fetch|networkerror|load failed|ECONNREFUSED/i, "Could not reach the network. Check your connection and try again."],
  [/wallet not connected|WalletNotConnected/i, "Connect your wallet first."],
];

export interface Friendly {
  title: string;
  /** Raw technical text, for the collapsible details. Never contains note secrets. */
  detail?: string;
  /** Program error name, if one was recognised. */
  name?: string;
}

function rawText(e: unknown): string {
  if (e === null || e === undefined) return "";
  if (typeof e === "string") return e;
  const parts: string[] = [];
  const err = e as { message?: unknown; logs?: unknown; transactionLogs?: unknown; transactionMessage?: unknown; cause?: unknown };
  if (typeof err.message === "string") parts.push(err.message);
  if (typeof err.transactionMessage === "string") parts.push(err.transactionMessage);
  for (const logs of [err.logs, err.transactionLogs]) if (Array.isArray(logs)) parts.push(...logs.map(String));
  if (err.cause) parts.push(rawText(err.cause));
  return parts.length ? parts.join("\n") : String(e);
}

/** Program error name found in an error (relayer's structured error first, then RPC/log text). */
export function programErrorNameOf(e: unknown): string | undefined {
  if (e instanceof RelayerError && e.errorName) return e.errorName;
  return describeProgramError(rawText(e));
}

export function friendlyError(e: unknown): Friendly {
  if (e instanceof UserError) return { title: e.message };
  const detail = rawText(e);
  const name = programErrorNameOf(e);
  if (name && PROGRAM_MESSAGES[name]) return { title: PROGRAM_MESSAGES[name], detail, name };
  for (const [pattern, message] of PATTERNS) if (pattern.test(detail)) return { title: message, detail, name };
  return { title: "Something went wrong.", detail, name };
}
