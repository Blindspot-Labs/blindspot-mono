import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { depositIx, fetchDeposit, type DepositAccount } from "@blindspot/sdk";
import { Button, ErrorNote, ExplorerLink, Notice, Panel, Row, Steps, type StepState } from "../components/ui";
import { CONFIG, MIN_SOL_FOR_DEPOSIT, TOKEN_SYMBOL } from "../config";
import { navigate } from "../hooks/useHashRoute";
import { useBalances } from "../hooks/useBalances";
import { usePolling } from "../hooks/usePolling";
import { friendlyError, type Friendly } from "../lib/errors";
import { formatSol, formatUnits } from "../lib/format";
import { parsePayParams } from "../lib/link";
import { sendWithWallet } from "../lib/tx";
import { useChain } from "../state/ChainContext";
import { useEye, usePagePhase } from "../scene/EyeContext";
import { payPhase } from "../lib/eyeState";
import { useToast } from "../components/Toast";

export function Pay({ poolParam, commitmentParam }: { poolParam?: string; commitmentParam?: string }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { pool, decimals } = useChain();
  const balances = useBalances(wallet.publicKey);
  const parsed = useMemo(() => parsePayParams(poolParam, commitmentParam), [poolParam, commitmentParam]);
  const [deposit, setDeposit] = useState<DepositAccount | null | undefined>(undefined);
  const [sig, setSig] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Friendly | null>(null);
  const eye = useEye();
  const toast = useToast();
  const seen = useRef<string | undefined>(undefined);

  const commitment = parsed.ok ? parsed.commitment : null;
  // The payer's own lookup: the deposit is public and tied to the payer anyway, so a direct read is fine here.
  const refresh = useCallback(async () => {
    if (commitment === null) return;
    try {
      setDeposit((await fetchDeposit(connection, CONFIG.pool, commitment)) ?? null);
    } catch {
      /* keep the last state */
    }
  }, [connection, commitment]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  usePolling(refresh, 4000, deposit?.status === "pending" || (!!sig && !deposit));

  // Your payment flies with the flock while it is in the pool; the eye blinks when it's approved and lets it go if declined.
  const mine = !!deposit && (!!sig || (!!wallet.publicKey && deposit.payer.equals(wallet.publicKey)));
  usePagePhase(payPhase(mine, deposit?.status));
  useEffect(() => {
    if (!deposit || !mine) return;
    const before = seen.current;
    seen.current = deposit.status;
    if (before !== "pending") return;
    if (deposit.status === "approved") {
      eye.pulse();
      toast("Payment approved", { body: "The recipient can now withdraw it." });
    }
    if (deposit.status === "declined") {
      eye.eject();
      toast("Payment declined", { body: "You can reclaim it from Activity.", tone: "warn" });
    }
  }, [deposit, mine, eye, toast]);

  if (!parsed.ok) {
    return (
      <Panel eyebrow="Payment request" title="This link doesn't work">
        <Notice tone="warn">{parsed.error}</Notice>
        <Button onClick={() => navigate("/")}>Go to the start</Button>
      </Panel>
    );
  }

  const amount = pool ? formatUnits(pool.depositAmount, decimals) : "…";
  const paidByMe = !!deposit && !!wallet.publicKey && deposit.payer.equals(wallet.publicKey);
  const missing: string[] = [];
  if (wallet.publicKey && pool && balances.sol !== undefined) {
    if (balances.token === null) missing.push(`Your wallet has no ${TOKEN_SYMBOL} account yet. Get test USDC first.`);
    else if (balances.token !== undefined && balances.token < pool.depositAmount)
      missing.push(`You need ${amount} ${TOKEN_SYMBOL}; you have ${formatUnits(balances.token, decimals)}.`);
    if (balances.sol < MIN_SOL_FOR_DEPOSIT) missing.push(`You need about ${formatSol(MIN_SOL_FOR_DEPOSIT)} devnet SOL for network costs; you have ${formatSol(balances.sol)}.`);
  }

  async function pay() {
    if (!pool || !wallet.publicKey || commitment === null) return;
    setBusy(true);
    setErr(null);
    try {
      const signature = await sendWithWallet(connection, wallet, [depositIx({ payer: wallet.publicKey, pool: CONFIG.pool, mint: CONFIG.mint, commitment })]);
      setSig(signature);
      toast("Payment sent", { body: "It's pending screening now." });
      await Promise.all([refresh(), balances.refresh()]);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  // Already paid by someone else.
  if (deposit && !paidByMe && !sig) {
    return (
      <Panel eyebrow="Payment request" title="This request is already paid">
        <p className="lede">Each link can be paid once. Ask the recipient for a new link.</p>
      </Panel>
    );
  }

  if (deposit && (paidByMe || sig)) {
    const st = deposit.status;
    const steps: { label: string; state: StepState; detail?: string }[] = [
      { label: "Payment sent", state: "done" },
      { label: "Pending screening", state: st === "pending" ? "active" : "done", detail: st === "pending" ? "Your wallet is checked against sanctions lists. This usually takes about a minute." : undefined },
      {
        label: st === "refunded" ? "Declined and refunded" : st === "declined" ? "Declined" : "Approved",
        state: st === "approved" ? "done" : st === "declined" || st === "refunded" ? "error" : "idle",
      },
    ];
    return (
      <Panel eyebrow="Payment request" title={st === "approved" ? "Payment approved" : st === "pending" ? "Pending screening" : st === "refunded" ? "Payment returned" : "Payment declined"}>
        <div className="amount">
          {amount} <small>{TOKEN_SYMBOL}</small>
        </div>
        <Steps steps={steps} />
        {st === "pending" && <p className="fine">The payment isn't final until it's approved. If it's declined, your money comes back to you.</p>}
        {st === "approved" && <Notice tone="ok">The recipient can now withdraw it. Their withdrawal won't be linked to your wallet on-chain.</Notice>}
        {st === "declined" && (
          <Notice tone="warn">
            Screening declined this payment. Your money is safe: <a className="link" href="#/activity">reclaim it here</a>.
          </Notice>
        )}
        {st === "refunded" && <Notice tone="info">This payment was returned to your wallet.</Notice>}
        {sig && <Row label="Transaction"><ExplorerLink kind="tx" id={sig} /></Row>}
      </Panel>
    );
  }

  return (
    <Panel eyebrow="Payment request" title="Review and pay">
      <div className="amount">
        {amount} <small>{TOKEN_SYMBOL}</small>
      </div>
      <Row label="Pool"><ExplorerLink kind="address" id={CONFIG.pool.toBase58()} /></Row>
      <Row label="Token"><ExplorerLink kind="address" id={CONFIG.mint.toBase58()} /></Row>
      <Row label="Fees">No service fee. Network cost about {formatSol(MIN_SOL_FOR_DEPOSIT)} SOL.</Row>
      <ol className="next">
        <li><b>You pay</b><span>into the shared pool</span></li>
        <li><b>Screening</b><span>sanctions check, about a minute</span></li>
        <li><b>Approved</b><span>the recipient can withdraw</span></li>
      </ol>
      <p className="fine">
        Your payment goes into a shared pool, so the recipient's withdrawal won't be linked to your wallet. Your payment itself is
        visible on-chain, like any transfer. It's checked against sanctions lists before it's approved.
      </p>
      {!wallet.publicKey ? (
        <div className="wallet-cta">
          <WalletMultiButton />
        </div>
      ) : (
        <>
          {pool && balances.sol !== undefined && (
            <ul className="checklist" aria-label="Wallet check">
              <li className={balances.token != null && balances.token >= pool.depositAmount ? "is-ok" : "is-bad"}>
                {TOKEN_SYMBOL} balance <span className="mono">{balances.token == null ? "0" : formatUnits(balances.token, decimals)}</span>
              </li>
              <li className={balances.sol >= MIN_SOL_FOR_DEPOSIT ? "is-ok" : "is-bad"}>
                SOL for network costs <span className="mono">{formatSol(balances.sol)}</span>
              </li>
            </ul>
          )}
          {missing.map((m) => (
            <Notice key={m} tone="warn">{m}</Notice>
          ))}
          <Button variant="primary" busy={busy} disabled={!pool || missing.length > 0 || deposit === undefined} onClick={pay}>
            Pay {amount} {TOKEN_SYMBOL}
          </Button>
        </>
      )}
      {err && <ErrorNote error={err} onRetry={pay} />}
    </Panel>
  );
}
