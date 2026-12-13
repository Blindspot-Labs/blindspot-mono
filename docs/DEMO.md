# Demo runbook (Dec 15 to 16)

Everything runs on devnet. Addresses are in `config/devnet.json`.

## Day before

| Who | Check |
| --- | --- |
| Rahul | `npm run status:devnet` prints `ready` (add `RELAYER_ADDRESS=<relayer>` to check the relayer's SOL too). |
| Rahul | `npm run faucet:devnet -- <presenter wallet>` gives the demo wallet test USDC and SOL. Set the wallet (Phantom or Backpack) to devnet. |
| Rahul | The sanctioned demo wallet still has at least 100 USDC: `npm run faucet:devnet -- BtzU5gfPZYshvQFgqfwEtVQHPuDA7cow9zVcEUNEDqAB 200 0.05`. |
| Rahul | The relayer key (`services/relayer/relayer-keypair.json`) has at least 0.1 SOL. The proving files are in `app/public/zk/` (see the README's Proving files section). |
| Both | One full rehearsal of the script below, timed. Record it as the backup video. |

## On the day, in this order

1. `npm run screener` in its own terminal, left visible: every decision is printed as one line.
2. `npm run relayer` and `npm run dev -w @blindspot/app` (with `VITE_RELAYER_URL=http://localhost:8787` in `app/.env`), each in its own terminal.
3. `npm run status:devnet`: must print `ready`.
4. Open the pool on the explorer in a tab: https://explorer.solana.com/address/EKqcGQBMvu3S3LGFfAvFwFZPaobLNzdjHU9ahbTsGz8Z?cluster=devnet

The screener waits 30 seconds before deciding (`SCREENING_DELAY_SECONDS`). For a faster demo, start it with `SCREENING_DELAY_SECONDS=5 npm run screener`.

## Script (about 6 minutes)

| # | Say | Do |
| --- | --- | --- |
| 1 | On Solana every payment is public: who paid whom, and how much. Mixers hide that, but also hide stolen and sanctioned money. | Show a normal USDC transfer on the explorer. |
| 2 | Blindspot is a privacy pool that only admits screened money. | Show the pay link in the app. |
| 3 | Alice pays Bob through his link. The deposit goes into the pool against a secret only Bob holds. | Deposit 100 USDC from the presenter wallet. |
| 4 | Our screener checks every payer. Clean money joins the approved set. | Point at the screener terminal: `approve`. |
| 5 | A sanctioned wallet tries the same. | `npm run demo:sanctioned`. The screener prints `decline`; the payer can only take the money back, publicly, to the same wallet. |
| 6 | Bob withdraws to a brand-new wallet. He proves in the browser that his note is in the approved set, without saying which one. | Withdraw in the app, through the relayer. |
| 7 | On the explorer, the withdrawal comes from the relayer and goes to a fresh wallet. Nothing links it to Alice's deposit. | Open the withdraw transaction. |
| 8 | Fifty requirements, each with a test, plus fuzz tests that throw thousands of random actions at the rules, and 32 tests that run against the live devnet program. | Show the test screenshots in the README, or run `npm run test:devnet` (about 40 seconds; stop the screener first). |

## If something breaks

| Problem | Fallback |
| --- | --- |
| App or relayer down | Play the backup video. Then `npm run flow:devnet` shows deposit, approve and a withdraw run against the live program. |
| Screener not deciding | Is the terminal still running? Is the screener SOL above 0.05 (`npm run status:devnet`)? Restart with `npm run screener`. |
| Devnet RPC slow or rate-limited | Set `RPC_URL` to a private devnet endpoint (for example Helius) for every command and the app. |
| Withdraw refused with UnknownRoot | The tree moved more than 30 approvals on; rebuild the tree in the app and prove again. |
| Withdraw refused with NoteAlreadySpent | That note was already withdrawn; deposit a new one. |

## Questions to expect

- **Who decides what is clean?** The screener, one key the admin can replace (REQ-40, REQ-41). It can approve or decline, never move funds (REQ-44). A dishonest screener could admit bad money; that is the trust we state openly.
- **Is the zero-knowledge setup secure?** Not yet: the devnet key comes from a single-person dev setup, so the build refuses to compile without `insecure-test-setup`. Mainnet needs a multi-party ceremony and an audit.
- **How private is it really?** As private as the number of other approved deposits. Fixed 100 USDC amounts help; a small pool, or withdrawing right after depositing, weakens it.
- **What stops a double withdrawal?** Each note reveals a nullifier hash once; a second withdrawal with it is refused (REQ-29), shown in a test.
- **What if the screener disappears?** After 7 days the payer can reclaim a pending deposit (REQ-35).
