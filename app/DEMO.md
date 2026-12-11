# Demo script (about 2 minutes)

## Before you go on stage

1. Two browser profiles, each with its own wallet on **devnet**:
   - **Receiver** (wallet A): has a little devnet SOL.
   - **Payer** (wallet B): has devnet SOL and at least 100 test USDC.
2. In the receiver profile, open the **Withdraw** page once. This downloads and caches the proving files, so the
   proof on stage starts at once.
3. Have one request that is already **Ready to withdraw**, in case screening is slow on the day.
4. Have a fresh wallet address (wallet C) copied, to withdraw to.
5. Optional: press **Shift+D** on the home page to turn on the demo animation. Payments keep arriving, being
   screened and joining the flock, so the background stays alive on a quiet pool. A "Demo animation" chip shows in
   the top bar while it's on. Press Shift+D again to turn it off before showing real activity, so nobody mixes them up.
6. Have a backup screen recording of the whole flow, in case devnet or the wallet popup misbehaves.

## On stage

**1. Home (15 s)**
> "On Solana, every payment is public. If someone pays you, anyone can follow that money to your wallet.
> Blindspot fixes that. Each bird here is a payment in a shared pool."

Point at the green bird: "Only your browser knows which one is yours."

**2. Request (20 s)**: receiver profile, **New request**, label it "Design gig", **Create payment request**.
> "You get a payment link and a recovery note. The note is the only key to the money, so the app makes you save it
> before you can share the link."

Copy or download the note, type the last 6 characters, tick the box, show the QR code.

**3. Pay (25 s)**: open the link in the payer profile, then **Pay 100 test USDC**.
> "The payer sees exactly what they're paying, and the app checks their balance first."

Point at the background: a bird flies in labelled with the payer and waits outside the flock.
> "Every payment is screened against sanctions lists before it's accepted. That's the compliance part."

When it's approved, the bird joins the flock.

**4. Withdraw (40 s)**: receiver profile, **Withdraw**, pick the request, paste wallet C, then **Withdraw**.
> "Now the proof. It's built right here in the browser, and the note never leaves this device."

The flock tightens into a spiral while the proof is built. When it's done, one bird leaves the flock and the
receipt shows.
> "The money arrived in a brand-new wallet. On the explorer, this withdrawal shows the pool and the relayer.
> Nothing points back to the payer."

Open the transaction in the explorer to prove it.

**5. Close (15 s)**
> "Private like cash, screened like a bank. Live on devnet today."

## If something goes wrong

- **Screening is slow:** use the request you prepared that's already Ready to withdraw.
- **The wallet popup hangs:** reload the page. Notes are saved in the browser, so nothing is lost.
- **Devnet RPC is down:** play the backup recording.
