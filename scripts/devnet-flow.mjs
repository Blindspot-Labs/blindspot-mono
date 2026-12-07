// Runs deposit -> approve -> withdraw on devnet with the note in fixtures/proofs/.
// Safe to re-run: steps already done on-chain are skipped.
//
// The proof's relayer must sign the withdrawal. If fixtures/proofs/relayer-keypair.json exists, the
// withdrawal is sent for real. Otherwise it is simulated on devnet without signatures: the deployed
// program runs in full, but nothing is saved.
//
// Run from the repo root: npm run flow:devnet
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AccountLayout, ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { encodeProof } from "../packages/sdk/dist/index.js";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const RELAYER_KEYPAIR = "fixtures/proofs/relayer-keypair.json";
const STATUS = ["pending", "approved", "declined", "refunded"];

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const loadKeypair = (p) => Keypair.fromSecretKey(Uint8Array.from(readJson(p)));
const hex = (s) => Buffer.from(s.replace(/^0x/, "").padStart(64, "0"), "hex");
const usdc = (n) => `${Number(n) / 1e6} USDC`;

const connection = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
assert.equal(await connection.getGenesisHash(), DEVNET_GENESIS, "RPC_URL is not devnet, refusing to run");

const config = readJson("config/devnet.json");
const idl = readJson("packages/sdk/src/idl/blindspot.json");
const note = readJson("fixtures/proofs/note.json");
const proof = encodeProof(readJson("fixtures/proofs/proof.json"));
const wallet = loadKeypair(process.env.WALLET ?? path.join(os.homedir(), ".config/solana/id.json"));
const screener = loadKeypair("services/screener/screener-keypair.json");

const programId = new PublicKey(config.programId);
const mint = new PublicKey(config.mint);
const pool = new PublicKey(config.pool);
const vault = new PublicKey(config.vault);
const commitment = hex(note.commitment);
const nullifierHash = hex(note.nullifierHash);
const recipient = new PublicKey(hex(note.recipient));
const relayer = new PublicKey(hex(note.relayer));
const fee = BigInt(note.fee);
const pda = (...seeds) => PublicKey.findProgramAddressSync(seeds, programId)[0];
const ata = (owner) => getAssociatedTokenAddressSync(mint, owner, true);
const deposit = pda(Buffer.from("deposit"), pool.toBuffer(), commitment);
const nullifier = pda(Buffer.from("nullifier"), pool.toBuffer(), nullifierHash);
const programs = {
  token_program: TOKEN_PROGRAM_ID,
  associated_token_program: ASSOCIATED_TOKEN_PROGRAM_ID,
  system_program: SystemProgram.programId,
};

function instruction(name, accounts, ...args) {
  const spec = idl.instructions.find((i) => i.name === name);
  const all = { mint, pool, vault, deposit, nullifier, ...programs, ...accounts };
  return new TransactionInstruction({
    programId,
    keys: spec.accounts.map((a) => ({ pubkey: all[a.name], isSigner: !!a.signer, isWritable: !!a.writable })),
    data: Buffer.concat([Buffer.from(spec.discriminator), ...args]),
  });
}
const send = (ixs, signers) => sendAndConfirmTransaction(connection, new Transaction().add(...ixs), signers);
const vaultBalance = async () => BigInt((await connection.getTokenAccountBalance(vault)).value.amount);
// Deposit layout: 8-byte discriminator, pool, payer, commitment, then the status byte.
const depositStatus = async () => {
  const account = await connection.getAccountInfo(deposit);
  return account && STATUS[account.data[104]];
};

// 1. Deposit
if (!(await depositStatus())) {
  const before = await vaultBalance();
  const ix = instruction("deposit", { payer: wallet.publicKey, payer_token: ata(wallet.publicKey) }, commitment);
  console.log("1. deposit: ", await send([ix], [wallet]));
  assert.equal((await vaultBalance()) - before, BigInt(config.depositAmount));
} else console.log("1. deposit:  already done");

// 2. Approve
if ((await depositStatus()) === "pending") {
  console.log("2. approve: ", await send([instruction("approve_deposit", { screener: screener.publicKey })], [screener]));
} else console.log("2. approve:  already done");
assert.equal(await depositStatus(), "approved");

// 3. Withdraw
if (await connection.getAccountInfo(nullifier)) {
  console.log("3. withdraw: already done, the note is spent");
  process.exit(0);
}
const withdrawIxs = (to = recipient) => {
  const feeBytes = Buffer.alloc(8);
  feeBytes.writeBigUInt64LE(fee);
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 250_000 }),
    instruction(
      "withdraw",
      { relayer, recipient: to, recipient_token: ata(to), relayer_token: ata(relayer) },
      ...[proof.proofA, proof.proofB, proof.proofC, hex(note.root), nullifierHash].map((b) => Buffer.from(b)),
      feeBytes,
    ),
  ];
};
async function simulate(ixs, watch = []) {
  const { blockhash } = await connection.getLatestBlockhash();
  const message = new TransactionMessage({ payerKey: relayer, recentBlockhash: blockhash, instructions: ixs });
  const { value } = await connection.simulateTransaction(new VersionedTransaction(message.compileToV0Message()), {
    sigVerify: false,
    accounts: watch.length ? { encoding: "base64", addresses: watch.map((k) => k.toBase58()) } : undefined,
  });
  return value;
}
const errorName = (err) => idl.errors.find((e) => e.code === err?.InstructionError?.[1]?.Custom)?.name ?? JSON.stringify(err);

// The relayer pays rent for the spent-note record and both token accounts.
if ((await connection.getBalance(relayer)) < 10_000_000) {
  await send([SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: relayer, lamports: 10_000_000 })], [wallet]);
}

// The same proof naming someone else as recipient must be refused (REQ-27).
const stolen = await simulate(withdrawIxs(Keypair.generate().publicKey));
assert.equal(errorName(stolen.err), "InvalidProof", (stolen.logs ?? []).join("\n"));
console.log("3. withdraw to a different recipient: refused (InvalidProof)");

const result = await simulate(withdrawIxs(), [ata(recipient), ata(relayer), vault]);
assert.equal(result.err, null, `${errorName(result.err)}\n${(result.logs ?? []).join("\n")}`);
const [toRecipient, toRelayer, left] = result.accounts.map((a) => AccountLayout.decode(Buffer.from(a.data[0], "base64")).amount);
assert.equal(toRecipient, BigInt(config.depositAmount) - fee);
assert.equal(toRelayer, fee);
console.log(`3. withdraw (simulated): recipient ${usdc(toRecipient)}, relayer ${usdc(toRelayer)}, vault ${usdc(left)}, ${result.unitsConsumed} compute units`);

if (fs.existsSync(RELAYER_KEYPAIR)) {
  const signer = loadKeypair(RELAYER_KEYPAIR);
  assert.equal(signer.publicKey.toBase58(), relayer.toBase58(), "relayer keypair does not match the proof");
  console.log("3. withdraw: ", await send(withdrawIxs(), [signer]));
  assert.ok(await connection.getAccountInfo(nullifier), "note was not marked spent");
} else console.log(`   not sent: no ${RELAYER_KEYPAIR}`);
