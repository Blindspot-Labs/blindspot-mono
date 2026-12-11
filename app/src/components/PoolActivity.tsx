import { useCallback, useEffect, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { CONFIG } from "../config";
import { fetchAllDeposits } from "../lib/chain";
import { usePolling } from "../hooks/usePolling";
import { useChain } from "../state/ChainContext";
import { useCountUp } from "../hooks/useCountUp";

function CountUp({ to }: { to: number }) {
  return <>{Math.round(useCountUp(to, 1100))}</>;
}

interface Item {
  key: string;
  status: "pending" | "approved" | "declined" | "refunded";
  at: number; // unix seconds
}

const LABEL: Record<Item["status"], string> = {
  pending: "Payment pending screening",
  approved: "Payment approved",
  declined: "Payment declined",
  refunded: "Payment refunded",
};

function ago(sec: number): string {
  const d = Math.max(0, Math.floor(Date.now() / 1000 - sec));
  if (d < 60) return "just now";
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  return `${Math.floor(d / 86400)} d ago`;
}

/**
 * Live feed of the pool's latest payments, read from public deposit accounts.
 * Shows only the time and the screening status: no payer, no address, no commitment, so it reveals nothing that
 * isn't already obvious on the explorer, and nothing that helps link a withdrawal to a payment.
 * Withdrawals carry no timestamp on-chain, so they appear as a total.
 */
export function PoolActivity() {
  const { connection } = useConnection();
  const { pool } = useChain();
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const deps = await fetchAllDeposits(connection, CONFIG.pool);
      const list = deps
        .map((d, i) => ({ key: `${String(d.createdAt)}-${i}`, status: d.status, at: Number(d.createdAt) }))
        .sort((a, b) => b.at - a.at)
        .slice(0, 6);
      setItems(list);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [connection]);

  useEffect(() => {
    void load(); // the polling hook waits one interval before its first run
  }, [load]);
  usePolling(load, 20000, true);

  return (
    <section className="activity" aria-labelledby="activity-title" data-reveal data-spotlight>
      <div className="activity__head">
        <h2 id="activity-title">
          <span className="activity__live" aria-hidden="true" /> Pool activity
        </h2>
        <div className="activity__totals mono">
          {pool ? (
            <>
              <span><b><CountUp to={pool.nextLeafIndex} /></b> approved</span>
              <span><b><CountUp to={Number(pool.withdrawals)} /></b> withdrawn</span>
            </>
          ) : (
            <span>…</span>
          )}
        </div>
      </div>
      {failed && !items && <p className="fine">Couldn't load recent activity. It retries on its own.</p>}
      {!items && !failed && <div className="activity__list"><div className="activity__row activity__row--ghost" /><div className="activity__row activity__row--ghost" /><div className="activity__row activity__row--ghost" /></div>}
      {items && items.length === 0 && <p className="fine">No payments yet. The first one will show up here.</p>}
      {items && items.length > 0 && (
        <ol className="activity__list">
          {items.map((it, i) => (
            <li key={it.key} className={`activity__row activity__row--${it.status}`} style={{ animationDelay: `${i * 60}ms` }}>
              <span className="activity__dot" aria-hidden="true" />
              <span className="activity__what">{LABEL[it.status]}</span>
              <span className="activity__when mono">{ago(it.at)}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="activity__foot">Times and statuses only. Payers, amounts and recipients aren't shown.</p>
    </section>
  );
}
