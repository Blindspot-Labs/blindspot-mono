// Relayer service: submits withdrawals for recipients, pays the network fee and rent, and earns the relayer fee.
// It never sees a note. It receives only the proof and its public values, and it cannot change them: the proof
// commits to the recipient, to this relayer's address and to the fee.
//
//   GET  /relayer   -> { address, fee }
//   POST /withdraw  <- { proofA, proofB, proofC, root, nullifierHash, recipient, fee }
//                   -> { signature }  or  { error: { code, name, message } }
//
// Run from the repo root: npm run build -w @blindspot/relayer && npm run start -w @blindspot/relayer
import fs from "node:fs";
import http from "node:http";
import {
  BLINDSPOT_PROGRAM_ID,
  describeProgramError,
  fetchPool,
  IDL,
  isKnownRoot,
  isNullifierSpent,
  withdrawComputeBudgetIx,
  withdrawIx,
} from "@blindspot/sdk";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";

const env = (name: string, fallback?: string) => process.env[name] ?? fallback;
const devnet = fs.existsSync("config/devnet.json") ? JSON.parse(fs.readFileSync("config/devnet.json", "utf8")) : {};

const rpcUrl = env("RPC_URL", "https://api.devnet.solana.com")!;
const keypairPath = env("RELAYER_KEYPAIR_PATH", "services/relayer/relayer-keypair.json")!;
const poolAddress = env("POOL_ADDRESS", devnet.pool);
const port = Number(env("PORT", "8787"));
/** The fee this relayer charges, in token base units (6 decimals: 100000 = 0.1 USDC). */
const feeCharged = BigInt(env("RELAYER_FEE", "100000")!);
/** Origin allowed to call this service from a browser. "*" is fine for a devnet demo. */
const allowedOrigin = env("ALLOWED_ORIGIN", "*")!;
const MAX_BODY_BYTES = 8 * 1024;

if (!poolAddress) throw new Error("set POOL_ADDRESS (or run from the repo root so config/devnet.json is found)");
if (!fs.existsSync(keypairPath)) {
  throw new Error(`relayer key not found at ${keypairPath}. Create one with: solana-keygen new --no-bip39-passphrase -o ${keypairPath}`);
}
const pool = new PublicKey(poolAddress);
const connection = new Connection(rpcUrl, "confirmed");
const relayer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(keypairPath, "utf8"))));

// Privacy: log events, never recipients or request bodies.
const log = (event: Record<string, unknown>) => console.log(JSON.stringify({ at: new Date().toISOString(), ...event }));

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly errorName?: string) {
    super(message);
  }
}

const hex = (value: unknown, bytes: number, label: string): Buffer => {
  const text = typeof value === "string" ? value.trim().toLowerCase().replace(/^0x/, "") : "";
  if (!new RegExp(`^[0-9a-f]{${bytes * 2}}$`).test(text)) throw new HttpError(400, `${label} must be ${bytes} bytes of hex`, "BadRequest");
  return Buffer.from(text, "hex");
};
const bigintOf = (buf: Buffer) => BigInt("0x" + buf.toString("hex"));

function programError(name: string): HttpError {
  const entry = IDL.errors.find((e) => e.name === name);
  return new HttpError(422, entry?.msg ?? name, name);
}

async function withdraw(body: any): Promise<string> {
  const proof = {
    proofA: new Uint8Array(hex(body.proofA, 64, "proofA")),
    proofB: new Uint8Array(hex(body.proofB, 128, "proofB")),
    proofC: new Uint8Array(hex(body.proofC, 64, "proofC")),
  };
  const root = bigintOf(hex(body.root, 32, "root"));
  const nullifierHash = bigintOf(hex(body.nullifierHash, 32, "nullifierHash"));
  let recipient: PublicKey;
  let fee: bigint;
  try {
    recipient = new PublicKey(String(body.recipient));
    fee = BigInt(String(body.fee));
  } catch {
    throw new HttpError(400, "recipient or fee is not valid", "BadRequest");
  }

  const poolAccount = await fetchPool(connection, pool);
  // Cheap checks first, so obvious failures cost nothing.
  if (fee < feeCharged) throw new HttpError(422, `this relayer charges at least ${feeCharged} base units`, "FeeTooLow");
  if (fee > poolAccount.maxRelayerFee) throw programError("FeeTooHigh");
  if (!isKnownRoot(poolAccount, root)) throw programError("UnknownRoot");
  if (await isNullifierSpent(connection, pool, nullifierHash)) throw programError("NoteAlreadySpent");

  const tx = new Transaction().add(
    withdrawComputeBudgetIx(),
    withdrawIx({ relayer: relayer.publicKey, pool, mint: poolAccount.mint, recipient, proof, root, nullifierHash, fee })
  );
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = relayer.publicKey;
  tx.sign(relayer);

  // Simulate first: a proof the program would reject must not cost the relayer a fee.
  const sim = await connection.simulateTransaction(tx);
  if (sim.value.err) {
    const name = describeProgramError(sim.value.logs ?? []) ?? "SimulationFailed";
    const entry = IDL.errors.find((e) => e.name === name);
    throw new HttpError(422, entry?.msg ?? "The program rejected this withdrawal", name);
  }

  const signature = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  const confirmation = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  if (confirmation.value.err) throw new HttpError(502, "The transaction failed on-chain", "TransactionFailed");
  return signature;
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": allowedOrigin,
    "access-control-allow-headers": "content-type, accept",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(body));
}

function readBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, "request too large", "BadRequest"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "body is not valid JSON", "BadRequest"));
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const path = (req.url ?? "").split("?")[0];
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (req.method === "GET" && path === "/relayer") return send(res, 200, { address: relayer.publicKey.toBase58(), fee: feeCharged.toString() });
    if (req.method === "GET" && path === "/health") return send(res, 200, { ok: true });
    if (req.method === "POST" && path === "/withdraw") {
      const signature = await withdraw(await readBody(req));
      log({ event: "withdrawal", signature });
      return send(res, 200, { signature });
    }
    return send(res, 404, { error: { name: "NotFound", message: "not found" } });
  } catch (e) {
    if (e instanceof HttpError) {
      log({ event: "refused", name: e.errorName });
      const entry = e.errorName ? IDL.errors.find((x) => x.name === e.errorName) : undefined;
      return send(res, e.status, { error: { code: entry?.code ?? e.status, name: e.errorName ?? "Error", message: e.message } });
    }
    log({ event: "error", message: e instanceof Error ? e.message : String(e) });
    return send(res, 500, { error: { name: "InternalError", message: "The relayer hit an unexpected error. Try again." } });
  }
});

server.listen(port, async () => {
  log({ event: "listening", port, program: BLINDSPOT_PROGRAM_ID.toBase58(), relayer: relayer.publicKey.toBase58(), fee: feeCharged.toString() });
  try {
    const lamports = await connection.getBalance(relayer.publicKey);
    if (lamports < 0.1 * 1e9) log({ event: "warning", message: "relayer has under 0.1 SOL; fund it (npm run faucet:devnet or a devnet faucet)" });
  } catch {
    log({ event: "warning", message: "could not read the relayer balance (RPC unreachable?)" });
  }
});