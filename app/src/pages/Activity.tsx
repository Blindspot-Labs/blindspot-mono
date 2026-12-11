import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { reclaimDepositIx, type DepositAccount } from "@blindspot/sdk";
import { Button, ErrorNote, ExplorerLink, Notice, Panel, Skeleton, StatusPill } from "../components/ui";
import { CONFIG, TOKEN_SYMBOL } from "../config";
import { usePolling } from "../hooks/usePolling";
import { chainNow, fetchAllDeposits } from "../lib/chain";
import { friendlyError, type Friendly } from "../lib/errors";
import { formatDuration, formatTime, formatUnits, shortAddress, toHex64 } from "../lib/format";
import { sendWithWallet } from "../lib/tx";
import { useToast } from "../components/Toast";
import { useChain } from "../state/ChainContext";

export function Activity() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { pool, decimals } = useChain();
  const toast = useToast();
  const [deposits, setDeposits] = useState<DepositAccount[] | null>(null);
  const [now, setNow] = useState<number>(Math.floor(Date.now() / 1000));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<Friendly | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});

  const me = wallet.publicKey?.toBase58();
  const refresh = useCallback(async () => {
    if (!wallet.publicKey) return;
    try {
      const all = await fetchAllDeposits(connection, CONFIG.pool);
      setDeposits(all.filter((d) => d.payer.equals(wallet.publicKey!)).sort((a, b) => Number(b.createdAt - a.createdAt)));
      setNow(await chainNow(connection));
    } catch (e) {
      setErr(friendlyError(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, me]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  usePolling(refresh, 6000, !!deposits?.some((d) => d.status === "pending"));

  async function reclaim(d: DepositAccount) {
    if (!wallet.publicKey) return;
    const id = toHex64(d.commitment);
    setBusy(id);
    setErr(null);
    try {
      const sig = await sendWithWallet(connection, wallet, [reclaimDepositIx({ payer: wallet.publicKey, pool: CONFIG.pool, mint: CONFIG.mint, commitment: d.commitment })]);
      setDone((m) => ({ ...m, [id]: sig }));
      toast("Reclaimed", { body: "The payment is on its way back to your wallet." });
      await refresh();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  if (!wallet.publicKey) {
    return (
      <Panel eyebrow="Sent" title="Payments you've sent">
        <p className="lede">Connect the wallet you paid with to see your payments and reclaim declined ones.</p>
        <div className="wallet-cta">
          <WalletMultiButton />
        </div>
      </Panel>
    );
  }

  const amount = pool ? formatUnits(pool.depositAmount, decimals) : "…";
  return (
    <Panel eyebrow="Sent" title="Payments you've sent">
      {err && <ErrorNote error={err} />}
      {deposits === null ? (
        <Skeleton rows={3} />
      ) : deposits.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state__title">No payments from this wallet yet</div>
          <p>Open a payment link someone sent you to pay them. Your payments show up here with their status.</p>
        </div>
      ) : (
        <ul className="list">
          {deposits.map((d) => {
            const id = toHex64(d.commitment);
            const unlocksAt = pool ? Number(d.createdAt + pool.pendingTimeout) : 0;
            let action: ReactNode = null;
            if (d.status === "declined" || (d.status === "pending" && now > unlocksAt)) {
              action = (
                <Button variant="primary" className="self-start" busy={busy === id} onClick={() => reclaim(d)}>
                  Reclaim {amount} {TOKEN_SYMBOL}
                </Button>
              );
            } else if (d.status === "pending") {
              action = (
                <div className="locked">
                  <Button variant="quiet" disabled title="Only declined or timed-out payments can be reclaimed">
                    Reclaim available {formatTime(unlocksAt)}
                  </Button>
                  <span className="list__meta">Pending screening. If it's still pending then ({formatDuration(unlocksAt - now)} from now), you can reclaim it.</span>
                </div>
              );
            } else if (d.status === "approved") {
              action = <span className="list__meta">This payment was approved, so it now belongs to the recipient and can't be reclaimed.</span>;
            } else if (d.status === "refunded") {
              action = <span className="list__meta">{amount} {TOKEN_SYMBOL} returned to your wallet.</span>;
            }
            return (
              <li key={id} className="list__row list__row--stack">
                <div className="list__top">
                  <div>
                    <div className="mono">
                      {amount} {TOKEN_SYMBOL} · {shortAddress(id, 5)}
                    </div>
                    <div className="list__meta">{formatTime(d.createdAt)}</div>
                  </div>
                  <StatusPill deposit={d.status} />
                </div>
                {action}
                {done[id] && <ExplorerLink kind="tx" id={done[id]} label="Reclaim transaction" />}
              </li>
            );
          })}
        </ul>
      )}
      <Notice tone="info">Every payment is checked against sanctions lists before it's approved. Declined payments can only be reclaimed by you. If a check takes longer than {pool ? formatDuration(Number(pool.pendingTimeout)) : "the timeout"}, you can reclaim the payment too.</Notice>
    </Panel>
  );
}
