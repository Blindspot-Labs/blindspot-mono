import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  BLINDSPOT_PROGRAM_ID,
  UNAPPROVED_LEAF,
  approveDepositIx,
  declineDepositIx,
  decodeDeposit,
  decodePool,
  depositIx,
  describeProgramError,
  findAssociatedTokenAddress,
  findPoolAddress,
  findVaultAddress,
  initializePoolIx,
  isKnownRoot,
  reclaimDepositIx,
  setScreenerIx,
  withdrawComputeBudgetIx,
  withdrawIx,
} from "./instructions.js";
import { IDL } from "./index.js";

// Run from the repo root so these paths resolve.
const cfg = JSON.parse(fs.readFileSync("config/devnet.json", "utf8"));
const mint = new PublicKey(cfg.mint);
const pool = new PublicKey(cfg.pool);
const k = () => Keypair.generate().publicKey;

test("pool and vault addresses match the live devnet pool", () => {
  assert.equal(BLINDSPOT_PROGRAM_ID.toBase58(), cfg.programId);
  assert.equal(findPoolAddress(mint, BigInt(cfg.depositAmount)).toBase58(), cfg.pool);
  assert.equal(findVaultAddress(pool).toBase58(), cfg.vault);
});

/** Checks an instruction against the IDL: program, account count, order of flags, discriminator and data length. */
function checkAgainstIdl(ix: ReturnType<typeof depositIx>, name: string, argBytes: number) {
  const spec = IDL.instructions.find((i) => i.name === name)!;
  assert.equal(ix.programId.toBase58(), cfg.programId);
  assert.equal(ix.keys.length, spec.accounts.length);
  spec.accounts.forEach((a: any, i: number) => {
    assert.equal(ix.keys[i].isSigner, !!a.signer, `${name}.${a.name} signer`);
    assert.equal(ix.keys[i].isWritable, !!a.writable, `${name}.${a.name} writable`);
    if (a.address) assert.equal(ix.keys[i].pubkey.toBase58(), a.address, `${name}.${a.name} address`);
  });
  assert.deepEqual([...ix.data.subarray(0, 8)], spec.discriminator);
  assert.equal(ix.data.length, 8 + argBytes);
}

test("every builder matches the IDL", () => {
  const admin = k(), payer = k(), screener = k(), recipient = k(), relayer = k();
  const commitment = 12345n;
  checkAgainstIdl(initializePoolIx({ admin, mint, depositAmount: 100_000_000n, maxRelayerFee: 1_000_000n, pendingTimeout: 604_800n, screener }), "initialize_pool", 8 + 8 + 8 + 32);
  checkAgainstIdl(depositIx({ payer, pool, mint, commitment }), "deposit", 32);
  checkAgainstIdl(approveDepositIx({ screener, pool, commitment }), "approve_deposit", 0);
  checkAgainstIdl(declineDepositIx({ screener, pool, commitment }), "decline_deposit", 0);
  checkAgainstIdl(reclaimDepositIx({ payer, pool, mint, commitment }), "reclaim_deposit", 0);
  checkAgainstIdl(setScreenerIx({ admin, pool, newScreener: k() }), "set_screener", 32);
  const proof = { proofA: new Uint8Array(64), proofB: new Uint8Array(128), proofC: new Uint8Array(64) };
  checkAgainstIdl(withdrawIx({ relayer, pool, mint, recipient, proof, root: 1n, nullifierHash: 2n, fee: 500_000n }), "withdraw", 64 + 128 + 64 + 32 + 32 + 8);
});

test("deposit and withdraw use the associated token accounts", () => {
  const payer = k(), recipient = k(), relayer = k();
  const d = depositIx({ payer, pool, mint, commitment: 7n });
  assert.equal(d.keys[3].pubkey.toBase58(), findAssociatedTokenAddress(payer, mint).toBase58());
  const proof = { proofA: new Uint8Array(64), proofB: new Uint8Array(128), proofC: new Uint8Array(64) };
  const w = withdrawIx({ relayer, pool, mint, recipient, proof, root: 1n, nullifierHash: 2n, fee: 1n });
  assert.equal(w.keys[5].pubkey.toBase58(), findAssociatedTokenAddress(recipient, mint).toBase58()); // recipient_token
  assert.equal(w.keys[6].pubkey.toBase58(), findAssociatedTokenAddress(relayer, mint).toBase58()); // relayer_token
});

test("withdraw encodes root, nullifier hash and fee as the program expects", () => {
  const proof = { proofA: new Uint8Array(64).fill(1), proofB: new Uint8Array(128).fill(2), proofC: new Uint8Array(64).fill(3) };
  const ix = withdrawIx({ relayer: k(), pool, mint, recipient: k(), proof, root: 0x0102n, nullifierHash: 0x03n, fee: 500_000n });
  const data = ix.data;
  const at = 8 + 64 + 128 + 64;
  assert.equal(data[at + 30], 0x01); // root, big-endian
  assert.equal(data[at + 31], 0x02);
  assert.equal(data[at + 32 + 31], 0x03); // nullifier hash
  assert.equal(new DataView(data.buffer, data.byteOffset).getBigUint64(at + 64, true), 500_000n); // fee, little-endian
  assert.throws(() => withdrawIx({ relayer: k(), pool, mint, recipient: k(), proof: { ...proof, proofA: new Uint8Array(63) }, root: 1n, nullifierHash: 2n, fee: 1n }));
});

test("withdraw compute budget refuses less than 250,000", () => {
  assert.doesNotThrow(() => withdrawComputeBudgetIx());
  assert.throws(() => withdrawComputeBudgetIx(100_000));
});

// A Pool account built by hand in the program's layout (state/pool.rs).
function poolBytes(p: { admin: PublicKey; screener: PublicKey; mint: PublicKey; roots: Record<number, bigint> }): Uint8Array {
  const buf = new Uint8Array(8 + 3 * 32 + 3 * 8 + 4 + 32 * 20 + 32 * 30 + 1 + 8 + 2);
  const dv = new DataView(buf.buffer);
  buf.set(IDL.accounts.find((a) => a.name === "Pool")!.discriminator, 0);
  buf.set(p.admin.toBytes(), 8);
  buf.set(p.screener.toBytes(), 40);
  buf.set(p.mint.toBytes(), 72);
  dv.setBigUint64(104, 100_000_000n, true);
  dv.setBigUint64(112, 1_000_000n, true);
  dv.setBigInt64(120, 604_800n, true);
  dv.setUint32(128, 5, true);
  const rootsAt = 132 + 32 * 20;
  for (const [i, v] of Object.entries(p.roots)) {
    for (let b = 0; b < 32; b++) buf[rootsAt + Number(i) * 32 + 31 - b] = Number((v >> BigInt(8 * b)) & 0xffn);
  }
  buf[rootsAt + 32 * 30] = 4; // current_root_index
  dv.setBigUint64(rootsAt + 32 * 30 + 1, 3n, true); // withdrawals
  return buf;
}

test("decodePool reads the Pool layout and isKnownRoot checks the root history", () => {
  const [admin, screener] = [k(), k()];
  const pool1 = decodePool(poolBytes({ admin, screener, mint, roots: { 0: 111n, 4: 222n } }));
  assert.equal(pool1.admin.toBase58(), admin.toBase58());
  assert.equal(pool1.screener.toBase58(), screener.toBase58());
  assert.equal(pool1.mint.toBase58(), cfg.mint);
  assert.equal(pool1.depositAmount, BigInt(cfg.depositAmount));
  assert.equal(pool1.maxRelayerFee, BigInt(cfg.maxRelayerFee));
  assert.equal(pool1.pendingTimeout, BigInt(cfg.pendingTimeoutSeconds));
  assert.equal(pool1.nextLeafIndex, 5);
  assert.equal(pool1.currentRootIndex, 4);
  assert.equal(pool1.withdrawals, 3n);
  assert.equal(pool1.roots.length, 30);
  assert.ok(isKnownRoot(pool1, 222n));
  assert.ok(!isKnownRoot(pool1, 333n));
  assert.ok(!isKnownRoot(pool1, 0n)); // unused slots are zero and never count
  assert.throws(() => decodePool(new Uint8Array(2000)), /not a Pool/);
});

test("decodeDeposit reads the Deposit layout", () => {
  const [p, payer] = [k(), k()];
  const buf = new Uint8Array(8 + 32 + 32 + 32 + 1 + 8 + 4 + 1);
  const dv = new DataView(buf.buffer);
  buf.set(IDL.accounts.find((a) => a.name === "Deposit")!.discriminator, 0);
  buf.set(p.toBytes(), 8);
  buf.set(payer.toBytes(), 40);
  buf[72 + 31] = 9; // commitment = 9
  buf[104] = 2; // declined
  dv.setBigInt64(105, 1_700_000_000n, true);
  dv.setUint32(113, UNAPPROVED_LEAF, true);
  const d = decodeDeposit(buf);
  assert.equal(d.pool.toBase58(), p.toBase58());
  assert.equal(d.payer.toBase58(), payer.toBase58());
  assert.equal(d.commitment, 9n);
  assert.equal(d.status, "declined");
  assert.equal(d.createdAt, 1_700_000_000n);
  assert.equal(d.leafIndex, UNAPPROVED_LEAF);
});

test("program errors are named from the IDL", () => {
  assert.equal(describeProgramError("Transaction failed: custom program error: 0x1782"), "WrongRecipientAccount"); // 6018
  assert.equal(describeProgramError(["Program log: x", "Program failed: custom program error: 0x177f"]), "NoteAlreadySpent"); // 6015
  assert.equal(describeProgramError('{"InstructionError":[0,{"Custom":6013}]}'), "InvalidProof");
  assert.equal(describeProgramError("custom program error: 0xbc0"), "Anchor(3008)");
  assert.equal(describeProgramError("something else"), undefined);
});
