# Blindspot app

The web app for Blindspot (Track B), built from `Blindspot_Frontend_PRD.md`. React + TypeScript + Vite, using `@blindspot/sdk` from this monorepo.

### Design

The identity is called Starling. Warm paper (`#F2EEE5`), ink (`#16150F`), and starling green (`#1F5E4A`), which is the
colour of your own payment everywhere in the app. Headings use Bricolage Grotesque, body text uses Instrument Sans,
and addresses, notes and labels use JetBrains Mono. All three are bundled with the app. Buttons are ink pills, and
status colours stay standard (green done, amber in review, red declined). The logo (`components/Logo.tsx`) is the
"seed flock": dots packed in a golden-angle spiral inside an ink disc, one of them green. The crowd, with you hidden
in it. Tab icons use a 19-dot version so it reads at 16px, and the favicon switches colours in dark mode.

Motion and atmosphere: the hero headline slides up line by line and "Stay in the flock." shimmers slowly from
starling green to violet, like starling feathers. A soft dawn light and a faint paper grain sit behind everything.
Sections fade in as you scroll, cards lift and catch a pointer spotlight, the header firms up on scroll, and the flock
steps back once you scroll past the hero. Everything respects "reduce motion".

Behind the pages flies a murmuration drawn in ink (`src/scene/flock.ts`, Canvas 2D, no libraries). It travels a wide path, banks into turns (end-on when it turns
towards you), and cycles through a ball, a sheet that flips edge-on, a ribbon, a crescent, two lobes and a figure-eight.
Shape changes and turns sweep through it as waves, with density bands rolling along. The flock stands
for the pool's accepted payments:

- A payment arrives as one bird labelled with its payer and waits outside while it is in review. It joins the flock when
  accepted and flies back if declined.
- A withdrawal is one bird leaving, labelled only with the new address.
- Your own payment is marked in starling green. Only your browser can do this, because only your recovery note knows which bird it is.
- While a proof is being built, the flock winds into a tight spiral.
- Birds swerve away from the cursor.

Press **Shift+D** to toggle a demo animation for presenting on a quiet pool: synthetic payments arrive, get screened,
join or get declined, and some leave. It only moves the background, never touches notes or the chain, and a
"Demo animation" chip shows in the top bar while it runs. See `DEMO.md` for the stage script.

On the home page the flock is the picture on the right; on app pages it sits in the margin beside the form. On phones it
is drawn faint so text stays readable. With "reduce motion" switched on, it holds still.

Copy uses plain words: "recovery note", "in review", "accepted", and says what happens next at each step.

### Note safety (beyond the PRD)

- **My requests page**: every request with its status, a private label, and actions (show link, withdraw, print, archive).
- **Backup check**: before the link appears, the user types the last 6 characters of the note from where they saved it.
- **Encrypted backups**: AES-256-GCM with a PBKDF2-SHA256 key (600,000 iterations), using only the browser's Web Crypto.
  Safe to keep in cloud storage; restore asks for the password.
- **Paper backup**: a printable sheet with the note as text and QR code.
- **Backup warnings**: notes that are in no backup file are flagged until exported.
- **Check a note**: paste any note to see its status without withdrawing, and add it to the list.
- **Privacy hint**: how many payments joined after yours, with advice to wait when it's few.
- **Optional alerts**: a browser notification when a request is paid and when it's approved (no note data in the alert).

## Plug it into the monorepo

From the root of `blindspot-mono`:

```bash
# 1. put this folder at blindspot-mono/app (replacing the placeholder README there)
rm -rf app && unzip ~/Downloads/blindspot-app.zip -d .

# 2. add "app" to the root workspaces
node -e "const f='package.json',p=require('./'+f);if(!p.workspaces.includes('app'))p.workspaces.push('app');require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"

# 3. install, build the SDK, copy the proving files
npm install
npm run build:sdk
mkdir -p app/public/zk
cp circuits/build/withdraw_js/withdraw.wasm circuits/build/withdraw_final.zkey app/public/zk/

# 4. configure and run
cp app/.env.example app/.env
npm run dev --workspace @blindspot/app
```

Test the production build too (PRD acceptance criterion 10). It applies the Content-Security-Policy, which the dev server does not:

```bash
npm run build --workspace @blindspot/app && npm run preview --workspace @blindspot/app
```

Unit tests (note format, amounts, encrypted backups): `npm test --workspace @blindspot/app`.

## Configuration (`app/.env`)

| Variable | Value |
| --- | --- |
| `VITE_CLUSTER` | `devnet` |
| `VITE_RPC_URL` | Devnet RPC. It must allow `getProgramAccounts` (the public endpoint does). |
| `VITE_POOL`, `VITE_MINT` | From `config/devnet.json` (prefilled) |
| `VITE_RELAYER_URL` | `mock`, `self`, or the relayer's URL (see below) |
| `VITE_WASM_URL`, `VITE_ZKEY_URL` | Where the proving files are served (`/zk/...` by default) |

### Relayer modes

- `mock`: UI work only. A fake relayer answers; nothing is sent on-chain.
- `self`: **dev only**. Your connected wallet acts as the relayer and submits the real withdrawal (fee 0). This tests the full flow on devnet before the relayer exists, but it links your wallet to the withdrawal.
- `https://…`: the team's relayer, which must implement:

```
GET  /relayer   -> { "address": "<base58>", "fee": "<base units as a string>" }
POST /withdraw  <- { "proofA": hex(64 B), "proofB": hex(128 B), "proofC": hex(64 B), "root": hex(32 B), "nullifierHash": hex(32 B), "recipient": "<base58>", "fee": "<string>" }
                -> { "signature": "<base58>" }
                   or { "error": { "code": 6015, "name": "NoteAlreadySpent", "message": "..." } }
```

`proofA` is already negated (SDK `encodeProof`). The relayer must sign as the `address` it quoted, because that address is bound into the proof. It should add `withdrawComputeBudgetIx()`, simulate, and send.

## Decisions the PRD left open (please confirm)

- **Note format:** `blindspot-note-v1:<cluster>:<pool>:<nullifier 62 hex>:<secret 62 hex>:<commitment 64 hex>`. On import, the commitment is recomputed and checked, so a damaged or wrong-pool note is rejected before any proving.
- **Payment link:** `https://<app>/#/pay/<pool>/<commitment hex>`. The data is in the URL fragment, which browsers never send to the server, so hosting logs never see commitments.
- **Status reads:** the app downloads all deposits and spent nullifiers of the pool (`getProgramAccounts`) and matches notes locally. Asking the RPC about one note's deposit and then its nullifier would let the RPC link deposit to withdrawal. If the RPC refuses bulk reads, the app falls back to batched per-note reads and says so on screen.
- **Approved set:** rebuilt from `Deposit` accounts with a leaf index (one call), checked against the pool's `next_leaf_index`. The SDK's event walk is the fallback.
- **Wrong cluster (PRD 6.1, criterion 8):** wallets do not report their cluster to apps. The app checks its own RPC's genesis hash, reads all balances from it, and asks the wallet only to sign (`signTransaction`), then sends through its own devnet connection.
- **Costs copy:** the deposit is not fee-free. The deposit account's rent (about 0.0017 SOL) is never refunded, so the Pay page says "no protocol fee · about 0.002 SOL network cost, not refunded".
- **Flock size:** the drawing is `700 + 80 × accepted payments` birds (capped), so it looks alive on a young pool. The real number is always printed, and the app warns when it is small, because privacy depends on it.
- **Fonts** are bundled (`@fontsource-variable/bricolage-grotesque`, `@fontsource-variable/instrument-sans`, `@fontsource/jetbrains-mono`), not loaded from Google, because the PRD forbids third-party requests.

## What maps to the PRD

| PRD | Status | Where |
| --- | --- | --- |
| 5 P0 wallet, cluster, address, SOL and test USDC balances | Done (also on phones, under the header) | `App.tsx` header |
| 6.1 three steps, connect, banner, wrong cluster blocks actions | Done | `pages/Home.tsx`, `App.tsx`, `ChainContext` genesis check |
| 6.2 "Create payment request", one note per request, blocking save step, copy + download, link with pool + commitment only, local list | Done | `pages/Receive.tsx`, `lib/notes.ts`, `lib/noteStore.ts` |
| 6.3 amount, pool, mint, privacy note, balance check showing what's missing, explorer link, "Pending screening", already-paid message | Done | `pages/Pay.tsx` |
| 6.4 deposits with status and time, reclaim only when declined or timed out, disabled button with reason and unlock time, approved explanation, refunded amount | Done | `pages/Activity.tsx` |
| 6.5 statuses: Waiting for payment, Pending screening, Ready to withdraw, Withdrawn, Rejected | Done | `lib/chain.ts`, `components/ui.tsx` |
| 6.6 pick or paste note, fresh-address advice, format check, relayer quote before proving, fee cap, PRD step names, result screen, retry keeps note, Web Worker | Done | `pages/Withdraw.tsx`, `workers/prover.worker.ts` |
| P1 QR code, balance summary, note export and import, mobile pay page, explorer links | Done | `Receive.tsx`, `Notes.tsx`, `lib/backup.ts` |
| 7 proving files downloaded on first withdrawal and cached | Done (Cache Storage, with a progress bar) | `lib/provingFiles.ts` |
| 7 BigInt amounts, env config, polling stops at final states | Done | `lib/format.ts`, `config.ts`, `hooks/usePolling.ts` |
| 8 amount read from the pool, fee cap, retry once on a stale root with "Retrying" shown | Done | `Withdraw.tsx` |
| 9 error messages | Done, PRD wording | `lib/errors.ts` |
| 10 no secrets in URLs or logs, no third parties (CSP), connected-wallet warning, honest copy | Done | `lib/link.ts`, `vite.config.ts`, `lib/address.ts` |
| P2 username links, Solana Pay | Not built (P2, needs a team decision) | |

Extras beyond the PRD: a "what the explorer sees" comparison and a live pool activity feed on the home page (times and statuses only), the flock background, demo animation (Shift+D), link preview image and tab icon, a privacy meter ("hidden among N payments"), toasts, a withdrawal receipt,
encrypted backups, a backup check before the link is shown, printable recovery sheet, private labels, archive,
browser notifications, and native share on phones.

## Not verified yet

`npm install` and `vite build` have not been run on this folder yet. Every source file was compiled and bundled together with
stand-ins for the Solana packages, and each page was opened and checked in a browser (desktop and phone sizes). The unit tests pass.
A full type check needs the real packages, so expect a few small type fixes on the first `npm run build`.

Things to watch:
- If an `@fontsource/*` package name fails to install, remove its line from `src/fonts.ts`. The CSS falls back to system fonts.
- Proving inside the worker (snarkjs + circomlibjs under Vite). Test `npm run build && npm run preview` early.
- If the CSP blocks something while debugging, set `VITE_DISABLE_CSP=true` temporarily.
