// Creates the test USDC mint and the 100 USDC pool on devnet, and records their addresses in
// config/devnet.json. Safe to re-run: anything that already exists is reused.
//
// Run from the repo root: npm run setup:devnet
// The wallet (WALLET, default ~/.config/solana/id.json) must be the program's upgrade authority (REQ-48).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const CONFIG = "config/devnet.json";
const SCREENER_KEYPAIR = "services/screener/screener-keypair.json"; // gitignored
const USDC = 1_000_000n;
const DEPOSIT_AMOUNT = 100n * USDC;
const MAX_RELAYER_FEE = 1n * USDC;
const PENDING_TIMEOUT = 7n * 24n * 60n * 60n;
const TEST_SUPPLY = 10_000n * USDC;

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const loadKeypair = (p) => Keypair.fromSecretKey(Uint8Array.from(readJson(p)));
const save = (config) => fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2) + "\n");

const rpcUrl = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const connection = new Connection(rpcUrl, "confirmed");
if ((await connection.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("RPC_URL is not devnet, refusing to run");

const wallet = loadKeypair(process.env.WALLET ?? path.join(os.homedir(), ".config/solana/id.json"));
const idl = readJson("packages/sdk/src/idl/blindspot.json");
const programId = new PublicKey(idl.address);
const pda = (seeds, program = programId) => PublicKey.findProgramAddressSync(seeds, program)[0];
const config = fs.existsSync(CONFIG) ? readJson(CONFIG) : { cluster: "devnet" };
config.programId = programId.toBase58();

// 1. Test USDC mint (6 decimals), with some supply for the wallet. Saved at once so a re-run reuses it.
if (!config.mint) {
  const mint = await createMint(connection, wallet, wallet.publicKey, null, 6);
  config.mint = mint.toBase58();
  save(config);
  const ata = await getOrCreateAssociatedTokenAccount(connection, wallet, mint, wallet.publicKey);
  await mintTo(connection, wallet, mint, ata.address, wallet, TEST_SUPPLY);
}
const mint = new PublicKey(config.mint);

// 2. The pool.
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
};
const pool = pda([Buffer.from("pool"), mint.toBuffer(), u64(DEPOSIT_AMOUNT)]);
const vault = pda([Buffer.from("vault"), pool.toBuffer()]);

if (!(await connection.getAccountInfo(pool))) {
  if (!fs.existsSync(SCREENER_KEYPAIR)) {
    fs.writeFileSync(SCREENER_KEYPAIR, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
  }
  const screener = loadKeypair(SCREENER_KEYPAIR).publicKey;
  const loader = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
  const accounts = {
    mint,
    admin: wallet.publicKey,
    pool,
    vault,
    program: programId,
    program_data: pda([programId.toBuffer()], loader),
    token_program: TOKEN_PROGRAM_ID,
    system_program: SystemProgram.programId,
  };
  const spec = idl.instructions.find((i) => i.name === "initialize_pool");
  const ix = new TransactionInstruction({
    programId,
    keys: spec.accounts.map((a) => ({ pubkey: accounts[a.name], isSigner: !!a.signer, isWritable: !!a.writable })),
    data: Buffer.concat([
      Buffer.from(spec.discriminator),
      u64(DEPOSIT_AMOUNT),
      u64(MAX_RELAYER_FEE),
      u64(PENDING_TIMEOUT), // i64, always positive here
      screener.toBuffer(),
    ]),
  });
  // The screener pays its own transaction fees, so give it a little SOL.
  const fund = SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: screener, lamports: 200_000_000 });
  config.poolCreatedIn = await sendAndConfirmTransaction(connection, new Transaction().add(ix, fund), [wallet]);
}

// 3. Record what is actually on-chain. Pool layout: 8-byte discriminator, admin, screener, mint, then three 8-byte numbers.
const { data } = await connection.getAccountInfo(pool);
const key = (i) => new PublicKey(data.subarray(8 + 32 * i, 40 + 32 * i)).toBase58();
Object.assign(config, {
  pool: pool.toBase58(),
  vault: vault.toBase58(),
  admin: key(0),
  screener: key(1),
  depositAmount: data.readBigUInt64LE(104).toString(),
  maxRelayerFee: data.readBigUInt64LE(112).toString(),
  pendingTimeoutSeconds: data.readBigInt64LE(120).toString(),
});
if (key(2) !== config.mint) throw new Error("pool mint does not match config");
save(config);
console.log(config);
