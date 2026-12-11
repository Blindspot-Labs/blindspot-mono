// Demo: a "sanctioned" wallet (on config/blocklist.json) pays into the pool, the screener declines it,
// and the payer takes the money back. Needs the screener running (npm run screener).
// Run from the repo root: npm run demo:sanctioned
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction } from "@solana/web3.js";
import { createNote, depositIx, fetchDeposit, findAssociatedTokenAddress, reclaimDepositIx } from "../packages/sdk/dist/index.js";

const KEYPAIR = process.env.SANCTIONED_KEYPAIR ?? path.join(os.homedir(), ".config/solana/blindspot-demo-sanctioned.json");
const config = JSON.parse(fs.readFileSync("config/devnet.json", "utf8"));
const connection = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR, "utf8"))));
const pool = new PublicKey(config.pool);
const mint = new PublicKey(config.mint);
const tx = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const balance = async () => (await connection.getTokenAccountBalance(findAssociatedTokenAddress(payer.publicKey, mint))).value.uiAmountString;

const blocklist = JSON.parse(fs.readFileSync("config/blocklist.json", "utf8")).addresses;
if (!blocklist.includes(payer.publicKey.toBase58())) throw new Error(`${payer.publicKey.toBase58()} is not on config/blocklist.json`);

console.log(`Sanctioned payer ${payer.publicKey.toBase58()} has ${await balance()} USDC`);
const note = await createNote();
const sig = await sendAndConfirmTransaction(connection, new Transaction().add(depositIx({ payer: payer.publicKey, pool, mint, commitment: note.commitment })), [payer]);
console.log(`1. Deposited 100 USDC: ${tx(sig)}`);
console.log("2. Waiting for the screener...");
let status;
for (let i = 0; i < 40; i++) {
  status = (await fetchDeposit(connection, pool, note.commitment))?.status;
  if (status !== "pending") break;
  await new Promise((r) => setTimeout(r, 3000));
}
if (status !== "declined") throw new Error(`expected the screener to decline, deposit is ${status} (is the screener running?)`);
console.log("   Declined: the money never enters the anonymity set.");
const back = await sendAndConfirmTransaction(connection, new Transaction().add(reclaimDepositIx({ payer: payer.publicKey, pool, mint, commitment: note.commitment })), [payer]);
console.log(`3. Payer reclaimed it, publicly, to the same wallet: ${tx(back)}`);
console.log(`   Balance back to ${await balance()} USDC`);
