import {
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  type Connection,
} from "@solana/web3.js";
import idl from "./idl/blindspot.json" with { type: "json" };
import { PROGRAM_ID, SEEDS } from "./constants.js";
import { fromBytesBE, toBytes32BE } from "./encoding.js";
import type { EncodedProof } from "./prover.js";

// Builders for IX-01 to IX-07 and readers for the accounts. Written against the IDL in
// src/idl/blindspot.json (account order, flags, discriminators) and docs/INTERFACES.md section 5.
// Nothing here signs or sends: callers add the instruction to a Transaction.

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const BPF_LOADER_UPGRADEABLE_ID = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const BLINDSPOT_PROGRAM_ID = new PublicKey(PROGRAM_ID);

/** Compute units to request for a withdraw. It uses about 197,000; INTERFACES.md asks for at least 250,000. */
export const WITHDRAW_COMPUTE_UNITS = 400_000;
/** Value of Deposit.leaf_index before approval. */
export const UNAPPROVED_LEAF = 0xffffffff;

// ---------------------------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------------------------

const u64le = (n: bigint): Uint8Array => {
  if (n < 0n || n >= 1n << 64n) throw new Error("value does not fit in u64");
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, n, true);
  return b;
};
const i64le = (n: bigint): Uint8Array => {
  if (n < -(1n << 63n) || n >= 1n << 63n) throw new Error("value does not fit in i64");
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, n, true);
  return b;
};
const utf8 = (s: string) => new TextEncoder().encode(s);

/** Pool PDA: ["pool", mint, deposit_amount u64 LE]. */
export function findPoolAddress(mint: PublicKey, depositAmount: bigint, programId = BLINDSPOT_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([utf8(SEEDS.pool), mint.toBytes(), u64le(depositAmount)], programId)[0];
}

/** Vault PDA: ["vault", pool]. The pool's token account. */
export function findVaultAddress(pool: PublicKey, programId = BLINDSPOT_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([utf8(SEEDS.vault), pool.toBytes()], programId)[0];
}

/** Deposit PDA: ["deposit", pool, commitment]. */
export function findDepositAddress(pool: PublicKey, commitment: bigint, programId = BLINDSPOT_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([utf8(SEEDS.deposit), pool.toBytes(), toBytes32BE(commitment)], programId)[0];
}

/** Nullifier PDA: ["nullifier", pool, nullifier_hash]. It exists once the note is spent. */
export function findNullifierAddress(pool: PublicKey, nullifierHash: bigint, programId = BLINDSPOT_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([utf8(SEEDS.nullifier), pool.toBytes(), toBytes32BE(nullifierHash)], programId)[0];
}

/** The BPF upgradeable loader's ProgramData account for the program (IX-01's `program_data`). */
export function findProgramDataAddress(programId = BLINDSPOT_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([programId.toBytes()], BPF_LOADER_UPGRADEABLE_ID)[0];
}

/** Associated token account of `owner` for `mint` (classic SPL token). */
export function findAssociatedTokenAddress(owner: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  )[0];
}

// ---------------------------------------------------------------------------------------------
// Instruction building
// ---------------------------------------------------------------------------------------------

type IdlInstruction = (typeof idl.instructions)[number];

function spec(name: string): IdlInstruction {
  const found = idl.instructions.find((i) => i.name === name);
  if (!found) throw new Error(`instruction ${name} is not in the IDL`);
  return found;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/** Builds the instruction from the IDL's account list, so order and signer/writable flags cannot drift. */
function build(name: string, accounts: Record<string, PublicKey>, args: Uint8Array, programId: PublicKey): TransactionInstruction {
  const s = spec(name);
  const keys = s.accounts.map((a) => {
    // Accounts with a fixed address in the IDL (programs) are filled in from it.
    const pubkey = accounts[a.name] ?? ("address" in a && a.address ? new PublicKey(a.address as string) : undefined);
    if (!pubkey) throw new Error(`${name}: missing account ${a.name}`);
    return { pubkey, isSigner: "signer" in a && !!a.signer, isWritable: "writable" in a && !!a.writable };
  });
  return new TransactionInstruction({ programId, keys, data: Buffer.from(concat(Uint8Array.from(s.discriminator), args)) });
}

/** IX-01. The admin must be the program's upgrade authority (REQ-48). */
export function initializePoolIx(p: {
  admin: PublicKey;
  mint: PublicKey;
  depositAmount: bigint;
  maxRelayerFee: bigint;
  /** Seconds. */
  pendingTimeout: bigint;
  screener: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = p.programId ?? BLINDSPOT_PROGRAM_ID;
  const pool = findPoolAddress(p.mint, p.depositAmount, programId);
  return build(
    "initialize_pool",
    {
      mint: p.mint,
      admin: p.admin,
      pool,
      vault: findVaultAddress(pool, programId),
      program: programId,
      program_data: findProgramDataAddress(programId),
    },
    concat(u64le(p.depositAmount), u64le(p.maxRelayerFee), i64le(p.pendingTimeout), p.screener.toBytes()),
    programId
  );
}

/** IX-02. Moves the pool's deposit amount from `payerToken` into the vault and records a pending deposit. */
export function depositIx(p: {
  payer: PublicKey;
  pool: PublicKey;
  mint: PublicKey;
  commitment: bigint;
  /** Defaults to the payer's associated token account. */
  payerToken?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = p.programId ?? BLINDSPOT_PROGRAM_ID;
  return build(
    "deposit",
    {
      payer: p.payer,
      pool: p.pool,
      deposit: findDepositAddress(p.pool, p.commitment, programId),
      payer_token: p.payerToken ?? findAssociatedTokenAddress(p.payer, p.mint),
      vault: findVaultAddress(p.pool, programId),
      mint: p.mint,
    },
    toBytes32BE(p.commitment),
    programId
  );
}

/** IX-03. Signed by the pool's screener. */
export function approveDepositIx(p: { screener: PublicKey; pool: PublicKey; commitment: bigint; programId?: PublicKey }): TransactionInstruction {
  const programId = p.programId ?? BLINDSPOT_PROGRAM_ID;
  return build(
    "approve_deposit",
    { screener: p.screener, pool: p.pool, deposit: findDepositAddress(p.pool, p.commitment, programId) },
    new Uint8Array(0),
    programId
  );
}

/** IX-04. Signed by the pool's screener. */
export function declineDepositIx(p: { screener: PublicKey; pool: PublicKey; commitment: bigint; programId?: PublicKey }): TransactionInstruction {
  const programId = p.programId ?? BLINDSPOT_PROGRAM_ID;
  return build(
    "decline_deposit",
    { screener: p.screener, pool: p.pool, deposit: findDepositAddress(p.pool, p.commitment, programId) },
    new Uint8Array(0),
    programId
  );
}

/** IX-06. Signed by the deposit's payer; refunds into `payerToken`. */
export function reclaimDepositIx(p: {
  payer: PublicKey;
  pool: PublicKey;
  mint: PublicKey;
  commitment: bigint;
  payerToken?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = p.programId ?? BLINDSPOT_PROGRAM_ID;
  return build(
    "reclaim_deposit",
    {
      payer: p.payer,
      pool: p.pool,
      deposit: findDepositAddress(p.pool, p.commitment, programId),
      vault: findVaultAddress(p.pool, programId),
      payer_token: p.payerToken ?? findAssociatedTokenAddress(p.payer, p.mint),
      mint: p.mint,
    },
    new Uint8Array(0),
    programId
  );
}

/** IX-07. Signed by the pool's admin. */
export function setScreenerIx(p: { admin: PublicKey; pool: PublicKey; newScreener: PublicKey; programId?: PublicKey }): TransactionInstruction {
  return build("set_screener", { admin: p.admin, pool: p.pool }, p.newScreener.toBytes(), p.programId ?? BLINDSPOT_PROGRAM_ID);
}

/**
 * IX-05. The relayer signs and pays; anyone may be the relayer, but it must be the address the proof names.
 * `recipient` must be the address the proof names too. The two token accounts are the recipient's and the
 * relayer's associated token accounts; the program creates them if missing (the relayer pays the rent).
 * Add `withdrawComputeBudgetIx()` before it.
 */
export function withdrawIx(p: {
  relayer: PublicKey;
  pool: PublicKey;
  mint: PublicKey;
  recipient: PublicKey;
  proof: EncodedProof;
  /** Approved-set root the proof was made against (public input 0). */
  root: bigint;
  nullifierHash: bigint;
  /** Relayer fee in base units (public input 6). */
  fee: bigint;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = p.programId ?? BLINDSPOT_PROGRAM_ID;
  if (p.proof.proofA.length !== 64 || p.proof.proofB.length !== 128 || p.proof.proofC.length !== 64) {
    throw new Error("proof has the wrong size (expected 64 + 128 + 64 bytes)");
  }
  return build(
    "withdraw",
    {
      relayer: p.relayer,
      pool: p.pool,
      vault: findVaultAddress(p.pool, programId),
      nullifier: findNullifierAddress(p.pool, p.nullifierHash, programId),
      recipient: p.recipient,
      recipient_token: findAssociatedTokenAddress(p.recipient, p.mint),
      relayer_token: findAssociatedTokenAddress(p.relayer, p.mint),
      mint: p.mint,
    },
    concat(p.proof.proofA, p.proof.proofB, p.proof.proofC, toBytes32BE(p.root), toBytes32BE(p.nullifierHash), u64le(p.fee)),
    programId
  );
}

/** ComputeBudget instruction a withdraw transaction needs (INTERFACES.md section 5). */
export function withdrawComputeBudgetIx(units: number = WITHDRAW_COMPUTE_UNITS): TransactionInstruction {
  if (units < 250_000) throw new Error("withdraw needs a compute limit of at least 250,000");
  return ComputeBudgetProgram.setComputeUnitLimit({ units });
}

// ---------------------------------------------------------------------------------------------
// Reading accounts
// ---------------------------------------------------------------------------------------------

export type DepositStatus = "pending" | "approved" | "declined" | "refunded";
const STATUS: DepositStatus[] = ["pending", "approved", "declined", "refunded"];

export interface PoolAccount {
  admin: PublicKey;
  screener: PublicKey;
  mint: PublicKey;
  depositAmount: bigint;
  maxRelayerFee: bigint;
  pendingTimeout: bigint;
  nextLeafIndex: number;
  /** The latest approved-set roots, 32 bytes big-endian each. Slots never used are all zero. */
  roots: Uint8Array[];
  currentRootIndex: number;
  withdrawals: bigint;
}

export interface DepositAccount {
  pool: PublicKey;
  payer: PublicKey;
  commitment: bigint;
  status: DepositStatus;
  /** Unix seconds. */
  createdAt: bigint;
  /** UNAPPROVED_LEAF until approved. */
  leafIndex: number;
}

class Reader {
  private offset = 8; // skip the 8-byte account discriminator
  private view: DataView;
  constructor(private data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  bytes(n: number): Uint8Array {
    const out = this.data.slice(this.offset, this.offset + n);
    if (out.length !== n) throw new Error("account data is shorter than expected");
    this.offset += n;
    return out;
  }
  key = () => new PublicKey(this.bytes(32));
  u8 = () => this.bytes(1)[0];
  u32 = () => this.view.getUint32((this.offset += 4) - 4, true);
  u64 = () => this.view.getBigUint64((this.offset += 8) - 8, true);
  i64 = () => this.view.getBigInt64((this.offset += 8) - 8, true);
}

function checkDiscriminator(data: Uint8Array, account: "Pool" | "Deposit"): void {
  const expected = idl.accounts.find((a) => a.name === account)!.discriminator;
  if (data.length < 8 || expected.some((b, i) => data[i] !== b)) throw new Error(`not a ${account} account`);
}

/** Decodes a Pool account (Borsh, after the Anchor discriminator). Layout: state/pool.rs. */
export function decodePool(data: Uint8Array): PoolAccount {
  checkDiscriminator(data, "Pool");
  const r = new Reader(data);
  const admin = r.key();
  const screener = r.key();
  const mint = r.key();
  const depositAmount = r.u64();
  const maxRelayerFee = r.u64();
  const pendingTimeout = r.i64();
  const nextLeafIndex = r.u32();
  r.bytes(32 * 20); // filled_subtrees: the program's tree frontier, not needed off-chain
  const roots = Array.from({ length: 30 }, () => r.bytes(32));
  const currentRootIndex = r.u8();
  const withdrawals = r.u64();
  return { admin, screener, mint, depositAmount, maxRelayerFee, pendingTimeout, nextLeafIndex, roots, currentRootIndex, withdrawals };
}

/** Decodes a Deposit account. Layout: state/deposit.rs. */
export function decodeDeposit(data: Uint8Array): DepositAccount {
  checkDiscriminator(data, "Deposit");
  const r = new Reader(data);
  const pool = r.key();
  const payer = r.key();
  const commitment = fromBytesBE(r.bytes(32));
  const status = STATUS[r.u8()];
  if (!status) throw new Error("unknown deposit status");
  const createdAt = r.i64();
  const leafIndex = r.u32();
  return { pool, payer, commitment, status, createdAt, leafIndex };
}

export async function fetchPool(connection: Connection, pool: PublicKey): Promise<PoolAccount> {
  const info = await connection.getAccountInfo(pool);
  if (!info) throw new Error(`pool ${pool.toBase58()} does not exist`);
  return decodePool(info.data);
}

/** The deposit record for a commitment, or undefined if nobody has deposited it. */
export async function fetchDeposit(connection: Connection, pool: PublicKey, commitment: bigint): Promise<DepositAccount | undefined> {
  const info = await connection.getAccountInfo(findDepositAddress(pool, commitment));
  return info ? decodeDeposit(info.data) : undefined;
}

/** True once a note has been withdrawn (REQ-24): its Nullifier account exists. */
export async function isNullifierSpent(connection: Connection, pool: PublicKey, nullifierHash: bigint): Promise<boolean> {
  return (await connection.getAccountInfo(findNullifierAddress(pool, nullifierHash))) !== null;
}

/** True if `root` is one of the pool's latest 30 approved-set roots, so a proof against it would be accepted (REQ-25, REQ-28). */
export function isKnownRoot(pool: PoolAccount, root: bigint): boolean {
  if (root === 0n) return false;
  return pool.roots.some((r) => fromBytesBE(r) === root);
}

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

/** Name of a program error code (6000+), from the IDL, or undefined for a code that is not ours. */
export function programErrorName(code: number): string | undefined {
  return idl.errors.find((e) => e.code === code)?.name;
}

/**
 * Finds a custom program error in an RPC error message or log lines ("custom program error: 0x1782")
 * and returns its name from the IDL, e.g. "NoteAlreadySpent". Anchor's own errors (codes below 6000) come back as `Anchor(code)`.
 */
export function describeProgramError(messageOrLogs: string | readonly string[]): string | undefined {
  const text = typeof messageOrLogs === "string" ? messageOrLogs : messageOrLogs.join("\n");
  const m = /custom program error: 0x([0-9a-fA-F]+)/.exec(text) ?? /"Custom":\s*(\d+)/.exec(text);
  if (!m) return undefined;
  const code = m[0].includes("0x") ? parseInt(m[1], 16) : parseInt(m[1], 10);
  return programErrorName(code) ?? `Anchor(${code})`;
}

// Re-exported so callers building a transaction need only the SDK.
export { SystemProgram };
