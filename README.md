# Blindspot

A screened privacy pool for USDC payments on Solana, built by Blindspot Labs.

A payer deposits a fixed amount of USDC against a recipient's commitment. A screener approves or declines each deposit after a sanctions check. The recipient withdraws to any address with a zero-knowledge proof, so nobody on-chain can link the withdrawal to the payer. Declined deposits can only go back to the payer who sent them.

## Deployment (devnet)

| | Address |
| --- | --- |
| **Program ID** | [`7u1w2TZSbg71inu34q2rp5ZwriBwifJ5MAGxCjZbbsa5`](https://explorer.solana.com/address/7u1w2TZSbg71inu34q2rp5ZwriBwifJ5MAGxCjZbbsa5?cluster=devnet) |
| Pool (100 USDC) | [`EKqcGQBMvu3S3LGFfAvFwFZPaobLNzdjHU9ahbTsGz8Z`](https://explorer.solana.com/address/EKqcGQBMvu3S3LGFfAvFwFZPaobLNzdjHU9ahbTsGz8Z?cluster=devnet) |
| Vault | [`7CZFgXF4ncCxVFtPwLbX96bL5acKcVrpisvWign25Len`](https://explorer.solana.com/address/7CZFgXF4ncCxVFtPwLbX96bL5acKcVrpisvWign25Len?cluster=devnet) |
| Test USDC mint (6 decimals) | [`D23yQixFLubQ5xdtWtPKxt1V2T93rbmQjy24PUauSGaW`](https://explorer.solana.com/address/D23yQixFLubQ5xdtWtPKxt1V2T93rbmQjy24PUauSGaW?cluster=devnet) |
| Screener | `4UVutzNhfWnXR7DjrotevwaJtTvcavy5Xs9AFbNcRiCz` |
| Admin and upgrade authority | `gz8k5Mq53YZdYGS2gA6iygwxt7vtG82mLRdEv6pvQ5N` |
| App | https://blindspot-chi-seven.vercel.app |

The same addresses are in [`config/devnet.json`](config/devnet.json).

## Tests

**91 tests, all passing:** 59 run the program locally in LiteSVM, and 32 run against the program deployed on devnet.

### On devnet: `npm run test:devnet`

[`tests/devnet/pool.test.mjs`](tests/devnet/pool.test.mjs) sends real transactions to the deployed program:

- a fresh note is deposited and approved by the screener;
- the withdrawal is proven in Node and sent by a brand-new relayer to a brand-new wallet;
- a second deposit is declined and reclaimed.

Every refusal (wrong signer, bad proof, spent note and so on) is checked by simulating the transaction against the live program and matching the program's error name. Each test is named after the requirement it checks.

![All 32 devnet tests passing](docs/images/devnet-tests.png)

Transactions from the run above ([`tests/devnet/last-run.json`](tests/devnet/last-run.json)):

| Step | Transaction |
| --- | --- |
| Deposit | [2DLD7v…zRrq](https://explorer.solana.com/tx/2DLD7vYtvKquTUx3GcYrYsbKPLeirLKYvah5i2kHSyWENtBNedbcFxHBGtDQJ6cjKhofcV9Cm3BMYrspsewQzRrq?cluster=devnet) |
| Approve | [53GMYd…rfKf](https://explorer.solana.com/tx/53GMYdabnvsuh4rhyASu8yAajtWa41QdNMs7SMdByASnuT5HPd1F5YCHswy7pEdaNpFndr8uwZ5NgCZbcCtrfKf?cluster=devnet) |
| Withdraw (fresh relayer to fresh wallet) | [2WWDYC…PSzu](https://explorer.solana.com/tx/2WWDYCyNnwghf9d3ormLxMqTWXqWiZMsBE8qoG34HQDeUQtJTE1dDUHLnWtHjoJ1zTrR3S1JsphkzoSjrq5YPSzu?cluster=devnet) |
| Deposit (to be declined) | [2VbdtX…E7A3](https://explorer.solana.com/tx/2VbdtXJvwbn2USGxH6ADsUfvVqSuiDTAj4aPhrVCVb7vs2Dq7QUt7bKtkjJsQhhURvFDQXUjhWxR2oaa36osE7A3?cluster=devnet) |
| Decline | [2t3Pug…UPSp](https://explorer.solana.com/tx/2t3PugQsskvrHh4PT99aKKmfHiUYE1vmzS3c8GrQEYSnnavj2WmWiGqNyT2XVDPVmHAwfuZHLNqEmorbMYoPUPSp?cluster=devnet) |
| Reclaim | [2bXB6C…hW3c](https://explorer.solana.com/tx/2bXB6C93R63fc5NJqvUG1G3isi5zZPUeBxTgXywwaozmkcjG575ofqntduVBVaXyqEtUqbDTcgab8qBtnxHohW3c?cluster=devnet) |

### Locally: `npm run test:program`

`cargo test` runs the program in LiteSVM:

- one test per requirement (REQ-01 to REQ-50);
- fuzz tests that throw thousands of random actions at the invariants (REQ-42 to REQ-47);
- checks that a real circuit proof verifies with the program's key.

![All 59 program tests passing](docs/images/program-tests.png)

## How it works

1. **Pay.** Bob makes a note: two random secrets, `nullifier` and `secret`. He shares only `commitment = Poseidon(nullifier, secret)` in his pay link. Alice deposits 100 USDC against that commitment, and the deposit waits as *pending*.
2. **Screen.** The screener service checks Alice's address against a blocklist (and Chainalysis, if configured). It then signs **approve**, which adds the commitment to the on-chain approved set (a Merkle tree), or **decline**.
3. **Withdraw.** In his browser, Bob proves that he knows the secrets of *some* commitment in the approved set, without saying which one. A relayer submits the proof, so Bob's new wallet needs no SOL and never touches his old one. The program checks the proof, records the note's `nullifierHash` so it can't be spent twice, and pays 99.9 USDC to Bob's new wallet and 0.1 USDC to the relayer.
4. **Reclaim.** A declined deposit, or one left pending for 7 days, can only go back to the wallet that paid it, publicly.

## Architecture

### Components

```mermaid
flowchart LR
  subgraph Browser["Browser (app/)"]
    UI["React app<br/>pay link · deposit · withdraw"]
    Worker["Web Worker<br/>snarkjs Groth16 prover"]
    UI --> Worker
  end
  SDK["@blindspot/sdk<br/>notes · tree rebuild · proofs · instruction builders"]
  UI -.uses.-> SDK
  Screener["Screener service<br/>blocklist / Chainalysis"]
  Relayer["Relayer service<br/>simulates, then submits withdrawals"]

  subgraph Solana["Solana devnet"]
    Program["Blindspot program<br/>Anchor · Groth16 verifier · Poseidon Merkle tree"]
    Pool[("Pool PDA<br/>config · tree frontier · last 30 roots")]
    Vault[("Vault<br/>USDC token account")]
    Deposits[("Deposit PDAs")]
    Nullifiers[("Nullifier PDAs")]
    Program --- Pool & Vault & Deposits & Nullifiers
  end

  UI -- "deposit (payer wallet signs)" --> Program
  Screener -- "watches pending deposits,<br/>signs approve / decline" --> Program
  UI -- "proof + public inputs" --> Relayer
  Relayer -- "withdraw (relayer signs, pays fees)" --> Program
  UI -- "reads DepositApproved events<br/>to rebuild the tree" --> Program
```

### Payment lifecycle

```mermaid
sequenceDiagram
  autonumber
  actor Bob as Bob (recipient)
  actor Alice as Alice (payer)
  participant S as Screener
  participant P as Blindspot program
  participant R as Relayer
  Bob->>Bob: note = (nullifier, secret)<br/>commitment = Poseidon(nullifier, secret)
  Bob-->>Alice: pay link with the commitment
  Alice->>P: deposit(commitment): 100 USDC into the vault
  P-->>S: DepositMade (pending)
  S->>S: sanctions check on Alice's address
  alt clean
    S->>P: approve_deposit: commitment joins the approved set, new root
  else sanctioned
    S->>P: decline_deposit
    Alice->>P: reclaim_deposit: 100 USDC back to Alice only
  end
  Bob->>P: read DepositApproved events, rebuild the tree
  Bob->>Bob: Groth16 proof: "I know a note in the set with this root"<br/>bound to recipient, relayer and fee
  Bob->>R: proof, root, nullifierHash, recipient, fee
  R->>P: withdraw (relayer signs)
  P->>P: verify proof, root is one of the last 30,<br/>nullifier unused, then record it
  P-->>Bob: 99.9 USDC to the fresh wallet
  P-->>R: 0.1 USDC fee
```

### Deposit states

```mermaid
stateDiagram-v2
  [*] --> Pending: deposit (IX-02)
  Pending --> Approved: approve_deposit (IX-03), screener only
  Pending --> Declined: decline_deposit (IX-04), screener only
  Pending --> Refunded: reclaim_deposit (IX-06), payer only, after 7 days
  Declined --> Refunded: reclaim_deposit (IX-06), payer only
  Approved --> [*]: withdrawn by proof (IX-05), never linked to this deposit
  Refunded --> [*]
```

## Program specification

The full specification is in [`docs/spec.pdf`](docs/spec.pdf): use cases, 50 requirements and 7 instruction cards. Changes made during implementation are in [`docs/SPEC-CHANGES.md`](docs/SPEC-CHANGES.md), and the byte-level contract between program, circuit and SDK is in [`docs/INTERFACES.md`](docs/INTERFACES.md). The rest of this section summarizes them.

### Accounts

| Account | Address (PDA seeds) | Holds | Lifetime |
| --- | --- | --- | --- |
| `Pool` | `["pool", mint, deposit_amount u64 LE]` | admin, screener, mint, deposit amount, max relayer fee, pending timeout, Merkle frontier (depth 20), ring buffer of the last 30 roots, leaf count, withdrawal count | Created by IX-01; one per token and amount |
| Vault | `["vault", pool]` | The pool's USDC; the pool PDA is its authority | Created by IX-01 |
| `Deposit` | `["deposit", pool, commitment]` | payer, commitment, status (Pending, Approved, Declined, Refunded), created_at, leaf index | Created by IX-02; never touched by a withdrawal |
| `Nullifier` | `["nullifier", pool, nullifier_hash]` | pool, bump | Created by IX-05; its existence means the note is spent |

### Instructions

| ID | Instruction | Signer | What it does | Refuses with |
| --- | --- | --- | --- | --- |
| IX-01 | `initialize_pool` | Upgrade authority | Creates the pool and vault for a token and fixed amount | ZeroDepositAmount, FeeNotBelowDepositAmount, InvalidPendingTimeout, PoolAlreadyExists, NotUpgradeAuthority, InvalidScreener |
| IX-02 | `deposit` | Payer | Moves the fixed amount into the vault; records a pending deposit | DepositAlreadyExists, InvalidCommitment, WrongMint, InsufficientFunds |
| IX-03 | `approve_deposit` | Screener | Inserts the commitment into the Merkle tree and stores the new root | NotScreener, DepositNotPending, ApprovedSetFull |
| IX-04 | `decline_deposit` | Screener | Marks the deposit declined; it never enters the tree | NotScreener, DepositNotPending |
| IX-05 | `withdraw` | Any relayer | Verifies the Groth16 proof against a recent root; records the nullifier; pays amount minus fee to the recipient and the fee to the relayer | InvalidProof, UnknownRoot, NoteAlreadySpent, FeeTooHigh, NonCanonicalPublicInput, WrongRecipientAccount |
| IX-06 | `reclaim_deposit` | Original payer | Refunds a declined deposit, or a pending one after the timeout | NotDepositPayer, DepositApproved, PendingTimeoutNotPassed, DepositAlreadyRefunded |
| IX-07 | `set_screener` | Admin | Replaces the screener key | NotAdmin, InvalidScreener |

Events: `DepositMade`, `DepositApproved` (commitment, leaf index, new root: what clients rebuild the tree from), `DepositDeclined`, `Withdrawal` (never carries a commitment or leaf index), `DepositRefunded`, `ScreenerChanged`.

### Zero-knowledge proof

- **Circuit:** [`circuits/src/withdraw.circom`](circuits/src/withdraw.circom), Groth16 over BN254 with Poseidon hashing.
- **What it proves:** the prover knows `nullifier` and `secret` such that `Poseidon(nullifier, secret)` is a leaf under `root` and `Poseidon(nullifier) = nullifierHash`.
- **Public inputs (in this order):** `root`, `nullifierHash`, the recipient and relayer addresses (each split into two 128-bit halves), and `fee`.
- **Binding:** the program builds the recipient, relayer and fee inputs itself from the transaction's accounts and arguments. A proof therefore can't be redirected to another wallet or a different fee; the program refuses it with `InvalidProof`.
- **On-chain check:** verification uses `groth16-solana` (alt_bn128 syscalls), about 197,000 compute units per withdraw.

### Invariants (checked by the fuzz tests)

- **REQ-42:** the vault never holds less than 100 USDC for each deposit still in the pool.
- **REQ-43:** withdrawals never exceed approvals.
- **REQ-44:** tokens leave only by withdraw or reclaim.
- **REQ-45:** no deposit is both approved and refunded.
- **REQ-46:** a withdrawal never names its deposit.
- **REQ-47:** pool configuration other than the screener never changes.

### Trust and limits

- **The screener** decides what is clean. It can approve or decline, but never move funds. If it disappears, payers reclaim after 7 days.
- **The admin** can only replace the screener.
- **The verifying key** comes from a single-contributor dev setup, so the program refuses to compile without the `insecure-test-setup` feature. Mainnet would need a multi-party ceremony and an audit.
- **Privacy** is only as strong as the number of other approved deposits. The fixed 100 USDC amount helps.

## Layout

| Path | What | Owner |
| --- | --- | --- |
| `programs/blindspot/` | Anchor program: Pool, Deposit, Nullifier accounts and instructions IX-01 to IX-07 | Track A |
| `programs/blindspot/tests/` | Requirement tests (`req_XX_...`) and fuzz tests for the rules | Track A |
| `tests/devnet/` | End-to-end tests against the program deployed on devnet | Track A |
| `circuits/` | Circom withdraw circuit, trusted setup scripts, verification key export | Track B |
| `packages/sdk/` | TypeScript SDK: notes, commitments, tree rebuild, proof generation, instruction builders | Track B |
| `services/screener/` | Screening service: sanctions check, then signs approve or decline | Track B |
| `services/relayer/` | Relayer: receives proofs, submits withdrawals, earns the relayer fee | Track B |
| `app/` | React app: pay link, deposit, withdraw, balance | Track B |
| `fixtures/` | Shared test data: Poseidon vectors, sample proofs | Both |
| `docs/` | Specification and interface contract | Both |

## Setup

Requirements: Rust 1.89 (pinned in `rust-toolchain.toml`), Solana CLI 3.x, Anchor CLI 1.1.2 (`avm install 1.1.2 && avm use 1.1.2`), Node 22+, and for circuits [circom 2.1+](https://docs.circom.io/getting-started/installation/) and snarkjs.

```bash
npm install
anchor keys sync      # writes your local program id if you use a new keypair
npm run test:program  # anchor build + cargo test, with the insecure-test-setup feature
```

The verifying key in `programs/blindspot/src/vk.rs` comes from a single-contributor dev setup, so the program refuses to compile without the `insecure-test-setup` feature. That is acceptable for tests and the devnet demo, where no real money is at stake. Never deploy this key to mainnet; mainnet needs a multi-party trusted setup.

## Devnet

Devnet only accepts SBPF v3 programs (SIMD-0500), which needs Solana CLI 4.3.0 or newer. To upgrade the program:

```bash
npm run build:devnet
solana program deploy target/deploy-v3/blindspot.so --program-id 7u1w2TZSbg71inu34q2rp5ZwriBwifJ5MAGxCjZbbsa5 -u devnet
```

The wallet must be the upgrade authority. Do not deploy if the build prints a stack frame error. The local tests still use the v0 build from `anchor build`, because the LiteSVM version that runs on Rust 1.89 cannot load v3 programs.

Devnet commands (run from the repo root; set `RPC_URL` to a private devnet RPC such as Helius to avoid rate limits):

| Command | What it does |
| --- | --- |
| `npm run test:devnet` | End-to-end tests against the deployed program (stop the screener first) |
| `npm run setup:devnet` | Creates the test mint and pool; reuses whatever already exists |
| `npm run status:devnet` | Health check before a demo |
| `npm run faucet:devnet -- <address> [usdc] [sol]` | Sends test USDC and SOL to a wallet |
| `npm run screener` | Runs the screening service (`-- --once` for a single pass) |
| `npm run relayer` | Runs the relayer on port 8787 (key: `services/relayer/relayer-keypair.json`) |
| `npm run dev -w @blindspot/app` | Runs the app (copy `app/.env.example` to `app/.env` first) |
| `npm run demo:sanctioned` | A blocklisted wallet deposits, is declined and reclaims |
| `npm run flow:devnet` | Deposit, approve and withdraw with the fixture note |

The demo plan is in [`docs/DEMO.md`](docs/DEMO.md).

### Proving files

Withdrawals need `withdraw.wasm` and `withdraw_final.zkey` from the dev trusted setup that `programs/blindspot/src/vk.rs` was generated from. The app's copies are committed in `app/public/zk/`. For Node scripts and tests, copy them into `circuits/build/` as well (`withdraw.wasm` goes in `circuits/build/withdraw_js/`). Check them against these SHA-256 hashes:

```
4c3612d3ff194f9d5f86e01f7cefb8e2964195d25c75d8aa9a32f43c8a073ec5  withdraw.wasm
ae922b2b3a56a03662a98f10605d92a7ef8c5d0c58dab2989a7744f6cd2770d7  withdraw_final.zkey
```

The key's hash is also recorded in `vk.rs` (`VERIFYINGKEY_PROVING_KEY_SHA256`). Running `circuits` setup again makes a different key, which needs a new `vk.rs`, a program upgrade and a new fixture proof (`node circuits/scripts/prove-fixture.mjs`).

## Timeline

| Dates | Milestone |
| --- | --- |
| Nov 24 to 29 | Prep: interfaces agreed, program accounts and IX-01, IX-07; circuit and verification key |
| Nov 30 to Dec 4 | Deposit, screening and reclaim instructions; SDK, first proof fixtures, screener |
| Dec 5 | Checkpoint: on-chain root equals SDK root; a fixture proof verifies on-chain |
| Dec 7 to 11 | Withdraw instruction and fuzz tests; relayer and app |
| Dec 12 to 13 | Devnet deploy and end-to-end run. **Ship: Dec 13** |
| Dec 15 to 16 | Demo days |

## Working rules

- Stay inside your track's folders; change `docs/INTERFACES.md` only with both people agreeing.
- Write the tests for a requirement before its code, named after it (`req_29_refuses_spent_note`).
- Small pull requests into `main`.
