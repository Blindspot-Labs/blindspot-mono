// Screening service: holds the screener key and never moves funds.
// Every poll it finds the pool's pending deposits that have waited the screening delay, screens each payer
// (local blocklist, plus Chainalysis if CHAINALYSIS_API_KEY is set) and signs approve_deposit or decline_deposit.
//
// Run from the repo root: npm run start -w @blindspot/screener   (add -- --once for a single pass)
import fs from "node:fs";
import {
  approveDepositIx,
  BLINDSPOT_PROGRAM_ID,
  decodeDeposit,
  declineDepositIx,
  describeProgramError,
  fetchPool,
  IDL,
  type DepositAccount,
} from "@blindspot/sdk";
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { chainalysisSanctions, parseBlocklist, screen } from "./screen.js";

const env = (name: string, fallback?: string) => process.env[name] ?? fallback;
const devnet = fs.existsSync("config/devnet.json") ? JSON.parse(fs.readFileSync("config/devnet.json", "utf8")) : {};

const rpcUrl = env("RPC_URL", "https://api.devnet.solana.com")!;
const keypairPath = env("SCREENER_KEYPAIR_PATH", "services/screener/screener-keypair.json")!;
const blocklistPath = env("BLOCKLIST_PATH", "config/blocklist.json")!;
const poolAddress = env("POOL_ADDRESS", devnet.pool);
const delaySeconds = BigInt(env("SCREENING_DELAY_SECONDS", "30")!);
const pollSeconds = Number(env("POLL_SECONDS", "10"));
const apiKey = env("CHAINALYSIS_API_KEY");
const once = process.argv.includes("--once");

if (!poolAddress) throw new Error("set POOL_ADDRESS (or run from the repo root so config/devnet.json is found)");
const pool = new PublicKey(poolAddress);
const connection = new Connection(rpcUrl, "confirmed");
const screener = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(keypairPath, "utf8"))));
const sanctions = apiKey ? chainalysisSanctions(apiKey) : undefined;

const log = (event: Record<string, unknown>) => console.log(JSON.stringify({ at: new Date().toISOString(), ...event }));

/** All Deposit accounts of this pool: Deposit discriminator at offset 0, pool at offset 8. */
async function pendingDeposits(): Promise<DepositAccount[]> {
  const discriminator = IDL.accounts.find((a) => a.name === "Deposit")!.discriminator;
  const accounts = await connection.getProgramAccounts(BLINDSPOT_PROGRAM_ID, {
    filters: [
      { memcmp: { offset: 0, bytes: bs58.encode(Uint8Array.from(discriminator)) } },
      { memcmp: { offset: 8, bytes: pool.toBase58() } },
    ],
  });
  return accounts.map((a) => decodeDeposit(a.account.data)).filter((d) => d.status === "pending");
}

async function pass(): Promise<void> {
  // Reloaded every pass, so editing the blocklist takes effect without a restart.
  const blocklist = parseBlocklist(fs.readFileSync(blocklistPath, "utf8"));
  const now = BigInt(Math.floor(Date.now() / 1000));
  for (const deposit of await pendingDeposits()) {
    const commitment = "0x" + deposit.commitment.toString(16).padStart(64, "0");
    const payer = deposit.payer.toBase58();
    if (deposit.createdAt + delaySeconds > now) continue; // screening delay not over yet
    const verdict = await screen(payer, { blocklist, sanctions });
    if (verdict.decision === "retry") {
      log({ commitment, payer, decision: "retry", reason: verdict.reason });
      continue;
    }
    const build = verdict.decision === "approve" ? approveDepositIx : declineDepositIx;
    try {
      const ix = build({ screener: screener.publicKey, pool, commitment: deposit.commitment });
      const signature = await sendAndConfirmTransaction(connection, new Transaction().add(ix), [screener]);
      log({ commitment, payer, decision: verdict.decision, reason: "reason" in verdict ? verdict.reason : undefined, signature });
    } catch (e) {
      const message = (e as Error).message;
      log({ commitment, payer, decision: "error", error: describeProgramError(message) ?? message });
    }
  }
}

const onChain = await fetchPool(connection, pool);
if (!onChain.screener.equals(screener.publicKey)) {
  throw new Error(`this key (${screener.publicKey.toBase58()}) is not the pool's screener (${onChain.screener.toBase58()})`);
}
log({
  started: true,
  pool: pool.toBase58(),
  screener: screener.publicKey.toBase58(),
  sanctionsApi: apiKey ? "chainalysis" : "off (local blocklist only)",
  delaySeconds: Number(delaySeconds),
});

for (;;) {
  try {
    await pass();
  } catch (e) {
    log({ error: (e as Error).message }); // RPC hiccups: try again next poll
  }
  if (once) break;
  await new Promise((r) => setTimeout(r, pollSeconds * 1000));
}
