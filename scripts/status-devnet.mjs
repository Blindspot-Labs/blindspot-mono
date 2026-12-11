// Pre-demo health check: program, pool, vault, approved set and the SOL each service wallet needs.
// Run from the repo root: npm run status:devnet
import fs from "node:fs";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { fetchPool, rebuildTreeFromChain } from "../packages/sdk/dist/index.js";

const config = JSON.parse(fs.readFileSync("config/devnet.json", "utf8"));
const connection = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
const sol = async (key) => (await connection.getBalance(new PublicKey(key))) / LAMPORTS_PER_SOL;
const row = (ok, label, detail) => console.log(`${ok ? "OK  " : "FAIL"}  ${label.padEnd(22)} ${detail}`);
let failures = 0;
const check = (ok, label, detail) => {
  if (!ok) failures++;
  row(ok, label, detail);
};

const program = await connection.getAccountInfo(new PublicKey(config.programId));
check(!!program?.executable, "program deployed", config.programId);
const pool = await fetchPool(connection, new PublicKey(config.pool));
check(pool.mint.toBase58() === config.mint, "pool", `${config.pool} (${Number(pool.depositAmount) / 1e6} USDC deposits)`);
const vault = await connection.getTokenAccountBalance(new PublicKey(config.vault));
row(true, "vault", `${vault.value.uiAmountString} USDC held`);
const tree = await rebuildTreeFromChain(connection, new PublicKey(config.pool));
check(tree.size === pool.nextLeafIndex, "approved set", `${tree.size} notes, ${pool.withdrawals} withdrawn, tree rebuilt from events matches`);
check(pool.screener.toBase58() === config.screener, "screener key", pool.screener.toBase58());
const screenerSol = await sol(pool.screener);
check(screenerSol >= 0.05, "screener SOL", `${screenerSol} (needs >= 0.05 for fees)`);
const local = "services/screener/screener-keypair.json";
const haveKey = fs.existsSync(local) && Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(local, "utf8")))).publicKey.equals(pool.screener);
check(haveKey, "screener key on disk", haveKey ? local : `missing or wrong: ${local}`);
const adminSol = await sol(pool.admin);
check(adminSol >= 1, "admin SOL", `${adminSol} (faucet and upgrades)`);
if (process.env.RELAYER_ADDRESS) {
  const relayerSol = await sol(process.env.RELAYER_ADDRESS);
  check(relayerSol >= 0.1, "relayer SOL", `${relayerSol} (pays withdraw rent, needs >= 0.1)`);
} else row(true, "relayer SOL", "skipped: set RELAYER_ADDRESS to check");
const blocklist = JSON.parse(fs.readFileSync("config/blocklist.json", "utf8")).addresses;
row(true, "blocklist", `${blocklist.length} address(es)`);
console.log(failures ? `\n${failures} check(s) failed` : "\nready");
process.exit(failures ? 1 : 0);
