// End-to-end tests against the program deployed on devnet (config/devnet.json).
//
// Every instruction runs for real on devnet: a fresh note is deposited, approved by the screener, proven in Node
// and withdrawn by a fresh relayer to a fresh wallet; a second deposit is declined and reclaimed. Each refusal is
// checked by simulating the transaction against the live program, so it costs nothing and changes nothing.
//
// Needs: the admin wallet (~/.config/solana/id.json or WALLET) with 200 test USDC and 0.1 SOL, the screener key
// (services/screener/screener-keypair.json), the demo sanctioned wallet (~/.config/solana/blindspot-demo-sanctioned.json,
// only its address is used) and the proving files in circuits/build/. Stop `npm run screener`
// first, or it may decide the test deposits before the tests do.
//
// Run from the repo root: npm run test:devnet   (RPC_URL=<private devnet RPC> recommended)
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import {
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  SystemProgram,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  approveDepositIx,
  createNote,
  declineDepositIx,
  depositIx,
  describeProgramError,
  fetchDeposit,
  fetchPool,
  FIELD_MODULUS,
  findAssociatedTokenAddress,
  findDepositAddress,
  initializePoolIx,
  isKnownRoot,
  isNullifierSpent,
  proveWithdraw,
  reclaimDepositIx,
  rebuildTreeFromChain,
  setScreenerIx,
  withdrawComputeBudgetIx,
  withdrawIx,
} from "../../packages/sdk/dist/index.js";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const loadKeypair = (p) => Keypair.fromSecretKey(Uint8Array.from(readJson(p)));

const config = readJson("config/devnet.json");
const connection = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
const wallet = loadKeypair(process.env.WALLET ?? path.join(os.homedir(), ".config/solana/id.json"));
const screener = loadKeypair("services/screener/screener-keypair.json");
const programId = new PublicKey(config.programId);
const pool = new PublicKey(config.pool);
const mint = new PublicKey(config.mint);
const vault = new PublicKey(config.vault);
const amount = BigInt(config.depositAmount);
const fee = 100_000n; // 0.1 USDC
const artifacts = {
  wasm: "circuits/build/withdraw_js/withdraw.wasm",
  zkey: "circuits/build/withdraw_final.zkey",
  verificationKey: readJson("circuits/verification_key.json"),
};

const signatures = [];
async function send(label, ixs, signers) {
  const sig = await sendAndConfirmTransaction(connection, new Transaction().add(...ixs), signers);
  signatures.push([label, sig]);
  return sig;
}

/** Runs the transaction on devnet without signatures or saving anything, and returns the program error name. */
async function refusal(ixs, payer = wallet.publicKey) {
  const { blockhash } = await connection.getLatestBlockhash();
  const message = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
  const { value } = await connection.simulateTransaction(new VersionedTransaction(message), { sigVerify: false, replaceRecentBlockhash: true });
  assert.ok(value.err, "expected the program to refuse, but the transaction succeeded");
  return describeProgramError(JSON.stringify(value.err)) ?? describeProgramError(value.logs ?? []) ?? JSON.stringify(value.err);
}

const tokens = async (owner) => {
  const info = await connection.getTokenAccountBalance(findAssociatedTokenAddress(owner, mint)).catch(() => null);
  return BigInt(info?.value.amount ?? 0);
};
const vaultBalance = async () => BigInt((await connection.getTokenAccountBalance(vault)).value.amount);

describe(`Blindspot on devnet (program ${config.programId})`, () => {
  before(async () => {
    assert.equal(await connection.getGenesisHash(), DEVNET_GENESIS, "RPC_URL is not devnet");
    assert.ok((await tokens(wallet.publicKey)) >= 2n * amount, "the wallet needs 200 test USDC: npm run faucet:devnet -- <wallet>");
  });

  // The transactions of the last run, for linking from the README (printing them would break up the report).
  after(() => {
    const run = { ranAt: new Date().toISOString(), transactions: signatures.map(([step, sig]) => ({ step, explorer: `https://explorer.solana.com/tx/${sig}?cluster=devnet` })) };
    fs.writeFileSync("tests/devnet/last-run.json", JSON.stringify(run, null, 2) + "\n");
  });

  describe("IX-01 initialize_pool", () => {
    test("REQ-01: the program is deployed and the pool stores its configuration", async () => {
      const program = await connection.getAccountInfo(programId);
      assert.ok(program?.executable, "program account is not executable");
      const p = await fetchPool(connection, pool);
      assert.equal(p.mint.toBase58(), config.mint);
      assert.equal(p.admin.toBase58(), config.admin);
      assert.equal(p.screener.toBase58(), screener.publicKey.toBase58());
      assert.equal(p.depositAmount, amount);
      assert.equal(p.maxRelayerFee, BigInt(config.maxRelayerFee));
      assert.equal(p.pendingTimeout, BigInt(config.pendingTimeoutSeconds));
    });

    const pool2 = (admin) => initializePoolIx({ admin, mint, depositAmount: amount, maxRelayerFee: 1n, pendingTimeout: 1n, screener: screener.publicKey });
    test("REQ-06: refuses a second pool for the same token and amount", async () => {
      assert.equal(await refusal([pool2(wallet.publicKey)]), "PoolAlreadyExists");
    });
    test("REQ-48: refuses a pool from anyone but the upgrade authority", async () => {
      assert.equal(await refusal([pool2(Keypair.generate().publicKey)]), "NotUpgradeAuthority");
    });
  });

  // Shared by the deposit, approve and withdraw tests: one fresh note, deposited and approved for real.
  let note;
  const relayer = Keypair.generate();
  const recipient = Keypair.generate().publicKey;

  describe("IX-02 deposit", () => {
    test("REQ-08, REQ-09: moves exactly 100 USDC into the vault and records a pending deposit", async () => {
      note = await createNote();
      const before = await vaultBalance();
      await send("deposit", [depositIx({ payer: wallet.publicKey, pool, mint, commitment: note.commitment })], [wallet]);
      assert.equal((await vaultBalance()) - before, amount);
      const d = await fetchDeposit(connection, pool, note.commitment);
      assert.equal(d.status, "pending");
      assert.equal(d.payer.toBase58(), wallet.publicKey.toBase58());
    });
    test("REQ-10: refuses the same commitment twice", async () => {
      assert.equal(await refusal([depositIx({ payer: wallet.publicKey, pool, mint, commitment: note.commitment })]), "DepositAlreadyExists");
    });
    test("REQ-11: refuses the zero commitment", async () => {
      assert.equal(await refusal([depositIx({ payer: wallet.publicKey, pool, mint, commitment: 0n })]), "InvalidCommitment");
    });
  });

  describe("IX-03 approve_deposit", () => {
    test("REQ-14: refuses approval from anyone but the screener", async () => {
      assert.equal(await refusal([approveDepositIx({ screener: Keypair.generate().publicKey, pool, commitment: note.commitment })]), "NotScreener");
    });
    test("REQ-16, REQ-17: the screener's approval adds the note to the approved set", async () => {
      const leaves = (await fetchPool(connection, pool)).nextLeafIndex;
      await send("approve", [approveDepositIx({ screener: screener.publicKey, pool, commitment: note.commitment })], [screener]);
      const d = await fetchDeposit(connection, pool, note.commitment);
      assert.equal(d.status, "approved");
      assert.equal(d.leafIndex, leaves);
      assert.equal((await fetchPool(connection, pool)).nextLeafIndex, leaves + 1);
    });
    test("REQ-19: refuses approving a deposit that is not pending", async () => {
      assert.equal(await refusal([approveDepositIx({ screener: screener.publicKey, pool, commitment: note.commitment })]), "DepositNotPending");
    });
    test("REQ-37: refuses reclaiming an approved deposit", async () => {
      assert.equal(await refusal([reclaimDepositIx({ payer: wallet.publicKey, pool, mint, commitment: note.commitment })]), "DepositApproved");
    });
  });

  describe("IX-05 withdraw", () => {
    let proof;
    const ix = (over = {}) => [
      withdrawComputeBudgetIx(),
      withdrawIx({ relayer: relayer.publicKey, pool, mint, recipient, proof: proof.proof, root: proof.root, nullifierHash: proof.nullifierHash, fee, ...over }),
    ];

    test("proves the withdrawal in Node against the approved set rebuilt from chain", async () => {
      const tree = await rebuildTreeFromChain(connection, pool);
      assert.ok(isKnownRoot(await fetchPool(connection, pool), tree.root), "rebuilt root is not on-chain");
      proof = await proveWithdraw({ note, tree, recipient, relayer: relayer.publicKey, fee }, artifacts);
      // The relayer is a brand-new wallet: it pays the transaction fee and rent, so give it a little SOL.
      await send("fund", [SystemProgram.transfer({ fromPubkey: wallet.publicKey, toPubkey: relayer.publicKey, lamports: 20_000_000 })], [wallet]);
    });
    test("REQ-27: refuses the proof for a different recipient", async () => {
      assert.equal(await refusal(ix({ recipient: Keypair.generate().publicKey }), relayer.publicKey), "InvalidProof");
    });
    test("REQ-27: refuses the proof with a different fee", async () => {
      assert.equal(await refusal(ix({ fee: fee + 1n }), relayer.publicKey), "InvalidProof");
    });
    test("REQ-28: refuses a root the pool never had", async () => {
      assert.equal(await refusal(ix({ root: 12345n }), relayer.publicKey), "UnknownRoot");
    });
    test("REQ-30: refuses a fee above the pool's maximum", async () => {
      assert.equal(await refusal(ix({ fee: BigInt(config.maxRelayerFee) + 1n }), relayer.publicKey), "FeeTooHigh");
    });
    test("REQ-31: refuses a public input outside the field", async () => {
      const [budget, w] = ix();
      Buffer.from(FIELD_MODULUS.toString(16).padStart(64, "0"), "hex").copy(w.data, 8 + 64 + 128 + 64); // the root argument
      assert.equal(await refusal([budget, w], relayer.publicKey), "NonCanonicalPublicInput");
    });
    test("REQ-32: refuses a payment account that is not the recipient's", async () => {
      const [budget, w] = ix();
      w.keys[5].pubkey = findAssociatedTokenAddress(wallet.publicKey, mint); // recipient_token
      assert.equal(await refusal([budget, w], relayer.publicKey), "WrongRecipientAccount");
    });
    test("REQ-22, REQ-23, REQ-24, REQ-26: a fresh relayer withdraws to a fresh wallet; recipient gets 99.9, relayer 0.1", async () => {
      const before = await vaultBalance();
      await send("withdraw", ix(), [relayer]);
      assert.equal(await tokens(recipient), amount - fee);
      assert.equal(await tokens(relayer.publicKey), fee);
      assert.equal(before - (await vaultBalance()), amount);
      assert.ok(await isNullifierSpent(connection, pool, note.nullifierHash));
    });
    test("REQ-29: refuses spending the same note twice", async () => {
      assert.equal(await refusal(ix(), relayer.publicKey), "NoteAlreadySpent");
    });
    test("REQ-46: nothing in the withdrawal names the payer or the deposit", async () => {
      const sig = signatures.find(([l]) => l === "withdraw")[1];
      const tx = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      const keys = tx.transaction.message.staticAccountKeys.map((k) => k.toBase58());
      assert.ok(!keys.includes(wallet.publicKey.toBase58()), "the payer appears in the withdrawal");
      const depositAccount = findDepositAddress(pool, note.commitment);
      assert.ok(!keys.includes(depositAccount.toBase58()), "the deposit account appears in the withdrawal");
    });
  });

  describe("IX-04 decline_deposit and IX-06 reclaim_deposit", () => {
    let declined;
    test("REQ-13: refuses a payer holding less than 100 USDC (the relayer, which now holds 0.1)", async () => {
      const ix = depositIx({ payer: relayer.publicKey, pool, mint, commitment: (await createNote()).commitment });
      assert.equal(await refusal([ix], relayer.publicKey), "InsufficientFunds");
    });
    test("REQ-15: refuses a decline from anyone but the screener", async () => {
      declined = await createNote();
      await send("deposit", [depositIx({ payer: wallet.publicKey, pool, mint, commitment: declined.commitment })], [wallet]);
      assert.equal(await refusal([declineDepositIx({ screener: Keypair.generate().publicKey, pool, commitment: declined.commitment })]), "NotScreener");
    });
    test("REQ-38: refuses reclaiming a pending deposit before the timeout", async () => {
      assert.equal(await refusal([reclaimDepositIx({ payer: wallet.publicKey, pool, mint, commitment: declined.commitment })]), "PendingTimeoutNotPassed");
    });
    test("REQ-18: the screener's decline marks the deposit declined, outside the approved set", async () => {
      const leaves = (await fetchPool(connection, pool)).nextLeafIndex;
      await send("decline", [declineDepositIx({ screener: screener.publicKey, pool, commitment: declined.commitment })], [screener]);
      assert.equal((await fetchDeposit(connection, pool, declined.commitment)).status, "declined");
      assert.equal((await fetchPool(connection, pool)).nextLeafIndex, leaves);
    });
    test("REQ-20: refuses declining a deposit that is not pending", async () => {
      assert.equal(await refusal([declineDepositIx({ screener: screener.publicKey, pool, commitment: declined.commitment })]), "DepositNotPending");
    });
    test("REQ-33: refuses a reclaim by anyone but the payer", async () => {
      const other = loadKeypair(path.join(os.homedir(), ".config/solana/blindspot-demo-sanctioned.json"));
      assert.equal(await refusal([reclaimDepositIx({ payer: other.publicKey, pool, mint, commitment: declined.commitment })]), "NotDepositPayer");
    });
    test("REQ-34, REQ-36: the payer reclaims the full 100 USDC and the deposit is marked refunded", async () => {
      const before = await tokens(wallet.publicKey);
      await send("reclaim", [reclaimDepositIx({ payer: wallet.publicKey, pool, mint, commitment: declined.commitment })], [wallet]);
      assert.equal((await tokens(wallet.publicKey)) - before, amount);
      assert.equal((await fetchDeposit(connection, pool, declined.commitment)).status, "refunded");
    });
    test("REQ-39: refuses reclaiming a refunded deposit twice", async () => {
      assert.equal(await refusal([reclaimDepositIx({ payer: wallet.publicKey, pool, mint, commitment: declined.commitment })]), "DepositAlreadyRefunded");
    });
  });

  describe("IX-07 set_screener", () => {
    test("REQ-40: refuses a screener change from anyone but the admin", async () => {
      assert.equal(await refusal([setScreenerIx({ admin: Keypair.generate().publicKey, pool, newScreener: Keypair.generate().publicKey })]), "NotAdmin");
    });
    test("REQ-50: refuses the empty address as screener", async () => {
      assert.equal(await refusal([setScreenerIx({ admin: wallet.publicKey, pool, newScreener: PublicKey.default })]), "InvalidScreener");
    });
  });

  describe("Invariants", () => {
    test("REQ-42: the vault holds 100 USDC for every deposit still in the pool", async () => {
      const p = await fetchPool(connection, pool);
      // Approved notes not yet withdrawn, plus pending and declined deposits not yet reclaimed, are all backed.
      assert.ok((await vaultBalance()) >= (BigInt(p.nextLeafIndex) - p.withdrawals) * amount);
    });
    test("REQ-43: withdrawals never exceed approvals", async () => {
      const p = await fetchPool(connection, pool);
      assert.ok(p.withdrawals <= BigInt(p.nextLeafIndex));
    });
  });
});
