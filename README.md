# Blindspot

A screened privacy pool for USDC payments on Solana, built by Blindspot Labs.

A payer deposits a fixed amount of USDC against a recipient's commitment. A screener approves or declines each deposit after a sanctions check. The recipient withdraws to any address with a zero-knowledge proof, so nobody on-chain can link the withdrawal to the payer. Declined deposits can only go back to the payer who sent them.

The full specification (47 requirements, 7 instructions) is in [`docs/spec.pdf`](docs/spec.pdf). The interfaces both tracks depend on are in [`docs/INTERFACES.md`](docs/INTERFACES.md).

## Layout

| Path | What | Owner |
| --- | --- | --- |
| `programs/blindspot/` | Anchor program: Pool, Deposit, Nullifier accounts and instructions IX-01 to IX-07 | Track A |
| `programs/blindspot/tests/` | Requirement tests (`req_XX_...`) and fuzz tests for the rules | Track A |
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
anchor build -- --features insecure-test-setup
cargo test -p blindspot --features insecure-test-setup
```

The verifying key in `programs/blindspot/src/vk.rs` comes from a single-contributor dev setup, so the program refuses to compile without the `insecure-test-setup` feature. That is acceptable for tests and the devnet demo, where no real money is at stake. Never deploy this key to mainnet; mainnet needs a multi-party trusted setup.

## Devnet

The program is live on devnet. Addresses (program, test USDC mint, pool, vault, screener) are in [`config/devnet.json`](config/devnet.json).

Devnet only accepts SBPF v3 programs (SIMD-0500), which needs Solana CLI 4.3.0 or newer. To upgrade the program:

```bash
npm run build:devnet
solana program deploy target/deploy-v3/blindspot.so --program-id 7u1w2TZSbg71inu34q2rp5ZwriBwifJ5MAGxCjZbbsa5 -u devnet
```

The wallet must be the upgrade authority. Do not deploy if the build prints a stack frame error. The tests still use the v0 build from `anchor build`, because the LiteSVM version that runs on Rust 1.89 cannot load v3 programs.

Devnet commands (run from the repo root):

| Command | What it does |
| --- | --- |
| `npm run setup:devnet` | Creates the test mint and pool; reuses whatever already exists |
| `npm run status:devnet` | Health check before a demo |
| `npm run faucet:devnet -- <address> [usdc] [sol]` | Sends test USDC and SOL to a wallet |
| `npm run screener` | Runs the screening service (`-- --once` for a single pass) |
| `npm run demo:sanctioned` | A blocklisted wallet deposits, is declined and reclaims |
| `npm run flow:devnet` | Deposit, approve and withdraw with the fixture note |

The demo plan is in [`docs/DEMO.md`](docs/DEMO.md).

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
