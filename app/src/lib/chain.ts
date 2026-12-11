import { Connection, PublicKey, type AccountInfo } from "@solana/web3.js";
import {
  BLINDSPOT_PROGRAM_ID,
  UNAPPROVED_LEAF,
  decodeDeposit,
  fetchApprovedEvents,
  fetchPool,
  findDepositAddress,
  findNullifierAddress,
  type DepositAccount,
  type PoolAccount,
} from "@blindspot/sdk";
import { toHex64 } from "./format";

// Privacy rule for reads (see README): never ask the RPC about one specific note. Download the whole set for the
// pool and match locally, so the RPC cannot link a deposit (commitment) to a withdrawal (nullifier).

/** Deposit account: 8 discriminator + pool 32 + payer 32 + commitment 32 + status 1 + created_at 8 + leaf_index 4 + bump 1. */
export const DEPOSIT_ACCOUNT_SIZE = 118;
/** Nullifier account: 8 discriminator + pool 32 + bump 1. */
export const NULLIFIER_ACCOUNT_SIZE = 41;

export async function fetchAllDeposits(connection: Connection, pool: PublicKey): Promise<DepositAccount[]> {
  const accounts = await connection.getProgramAccounts(BLINDSPOT_PROGRAM_ID, {
    commitment: "confirmed",
    filters: [{ dataSize: DEPOSIT_ACCOUNT_SIZE }, { memcmp: { offset: 8, bytes: pool.toBase58() } }],
  });
  return accounts.map((a) => decodeDeposit(a.account.data));
}

/** Addresses (base58) of every spent-note record in the pool. */
export async function fetchSpentNullifiers(connection: Connection, pool: PublicKey): Promise<Set<string>> {
  const accounts = await connection.getProgramAccounts(BLINDSPOT_PROGRAM_ID, {
    commitment: "confirmed",
    dataSlice: { offset: 0, length: 0 },
    filters: [{ dataSize: NULLIFIER_ACCOUNT_SIZE }, { memcmp: { offset: 8, bytes: pool.toBase58() } }],
  });
  return new Set(accounts.map((a) => a.pubkey.toBase58()));
}

export interface NoteRef {
  commitment: bigint;
  nullifierHash: bigint;
}

export interface PoolSnapshot {
  /** Deposits by commitment (64 hex). */
  deposits: Map<string, DepositAccount>;
  isSpent(nullifierHash: bigint): boolean;
  /** True when the bulk queries failed and the app fell back to asking about the user's own accounts. */
  privacyReduced: boolean;
}

export async function fetchNoteSnapshot(connection: Connection, pool: PublicKey, notes: NoteRef[]): Promise<PoolSnapshot> {
  try {
    const [deposits, spent] = await Promise.all([fetchAllDeposits(connection, pool), fetchSpentNullifiers(connection, pool)]);
    return {
      deposits: new Map(deposits.map((d) => [toHex64(d.commitment), d])),
      isSpent: (h) => spent.has(findNullifierAddress(pool, h).toBase58()),
      privacyReduced: false,
    };
  } catch {
    // Fallback for RPCs that refuse getProgramAccounts: one batched lookup of the user's own accounts.
    const keys = notes.flatMap((n) => [findDepositAddress(pool, n.commitment), findNullifierAddress(pool, n.nullifierHash)]);
    const infos: (AccountInfo<Uint8Array> | null)[] = [];
    for (let i = 0; i < keys.length; i += 100) infos.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + 100), "confirmed")));
    const deposits = new Map<string, DepositAccount>();
    const spent = new Set<string>();
    notes.forEach((n, i) => {
      const dep = infos[i * 2];
      if (dep) deposits.set(toHex64(n.commitment), decodeDeposit(dep.data));
      if (infos[i * 2 + 1]) spent.add(keys[i * 2 + 1].toBase58());
    });
    return { deposits, isSpent: (h) => spent.has(findNullifierAddress(pool, h).toBase58()), privacyReduced: true };
  }
}

export type NoteStatus = "waiting" | "pending" | "ready" | "withdrawn" | "rejected";

/** PRD 6.5. */
export function noteStatus(deposit: DepositAccount | undefined, spent: boolean): NoteStatus {
  if (spent) return "withdrawn";
  if (!deposit) return "waiting";
  if (deposit.status === "pending") return "pending";
  if (deposit.status === "approved") return "ready";
  return "rejected";
}

/**
 * The approved set as leaves in order, read from Deposit accounts (one call) and checked against the pool's
 * next_leaf_index. Falls back to the SDK's event walk if getProgramAccounts is refused.
 */
export async function fetchApprovedLeaves(connection: Connection, pool: PublicKey): Promise<{ leaves: bigint[]; pool: PoolAccount }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let deposits: DepositAccount[] | null;
    try {
      deposits = await fetchAllDeposits(connection, pool);
    } catch {
      deposits = null;
    }
    const poolAccount = await fetchPool(connection, pool);
    if (!deposits) {
      const events = await fetchApprovedEvents(connection, pool);
      return { leaves: events.map((e) => e.commitment), pool: poolAccount };
    }
    const approved = deposits.filter((d) => d.leafIndex !== UNAPPROVED_LEAF).sort((a, b) => a.leafIndex - b.leafIndex);
    const contiguous = approved.every((d, i) => d.leafIndex === i);
    if (contiguous && approved.length === poolAccount.nextLeafIndex) {
      return { leaves: approved.map((d) => d.commitment), pool: poolAccount };
    }
    // An approval landed between the two reads; try again.
  }
  throw new Error("The approved set changed while it was being read. Try again.");
}

export async function fetchMintDecimals(connection: Connection, mint: PublicKey): Promise<number> {
  const info = await connection.getAccountInfo(mint, "confirmed");
  if (!info || info.data.length < 45) throw new Error("The token mint was not found on this cluster.");
  return info.data[44];
}

/** Chain time (seconds), for the pending timeout. Falls back to the local clock. */
export async function chainNow(connection: Connection): Promise<number> {
  try {
    const slot = await connection.getSlot("confirmed");
    const time = await connection.getBlockTime(slot);
    if (time) return time;
  } catch {
    /* fall through */
  }
  return Math.floor(Date.now() / 1000);
}

/** SPL token account amount (bytes 64..72, u64 LE), or null if the account does not exist. */
export async function fetchTokenAmount(connection: Connection, tokenAccount: PublicKey): Promise<bigint | null> {
  const info = await connection.getAccountInfo(tokenAccount, "confirmed");
  if (!info || info.data.length < 72) return null;
  return new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength).getBigUint64(64, true);
}
