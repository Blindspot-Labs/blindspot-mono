// Sends test USDC (minted fresh) and some devnet SOL to a wallet, for the app and the demo.
// Run from the repo root: npm run faucet:devnet -- <address> [usdc=500] [sol=0.2]
// The wallet (WALLET, default ~/.config/solana/id.json) must be the test mint's authority (it created it).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction } from "@solana/web3.js";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const [address, usdcArg = "500", solArg = "0.2"] = process.argv.slice(2);
if (!address) throw new Error("usage: npm run faucet:devnet -- <address> [usdc=500] [sol=0.2]");
const owner = new PublicKey(address);
const usdc = Number(usdcArg);
const sol = Number(solArg);
if (!(usdc >= 0 && usdc <= 10_000) || !(sol >= 0 && sol <= 2)) throw new Error("limits: at most 10,000 USDC and 2 SOL per call");

const connection = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
if ((await connection.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("RPC_URL is not devnet, refusing to run");
const wallet = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(fs.readFileSync(process.env.WALLET ?? path.join(os.homedir(), ".config/solana/id.json"), "utf8")))
);
const mint = new PublicKey(JSON.parse(fs.readFileSync("config/devnet.json", "utf8")).mint);

if (sol > 0) {
  const lamports = Math.round(sol * LAMPORTS_PER_SOL);
  await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: owner, lamports })), [wallet]);
}
const ata = await getOrCreateAssociatedTokenAccount(connection, wallet, mint, owner, true);
if (usdc > 0) await mintTo(connection, wallet, mint, ata.address, wallet, BigInt(Math.round(usdc * 1e6)));

const balance = await connection.getTokenAccountBalance(ata.address);
console.log(`${owner.toBase58()}: ${balance.value.uiAmountString} test USDC, ${(await connection.getBalance(owner)) / LAMPORTS_PER_SOL} SOL`);
