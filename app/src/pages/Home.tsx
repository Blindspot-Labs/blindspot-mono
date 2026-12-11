import { useRef } from "react";
import { useChain } from "../state/ChainContext";
import { useReveal, useSpotlight } from "../hooks/useMotion";
import { Button } from "../components/ui";
import { navigate } from "../hooks/useHashRoute";
import { ExplorerCompare } from "../components/ExplorerCompare";
import { PoolActivity } from "../components/PoolActivity";
import { formatUnits } from "../lib/format";
import { TOKEN_SYMBOL } from "../config";

export function Home() {
  const { pool, decimals } = useChain();
  const count = pool?.nextLeafIndex ?? 0;
  const amount = pool ? `${formatUnits(pool.depositAmount, decimals)} ${TOKEN_SYMBOL}` : TOKEN_SYMBOL;

  const root = useRef<HTMLDivElement>(null);
  useReveal(root, [pool === null]);
  useSpotlight(root);

  return (
    <div ref={root} className="home">
      <div className="hero">
        <div className="hero__copy">
          <div className="hero__badge"><span>devnet</span>private USDC payments on Solana</div>
          <h1 className="hero__title">
            <span className="line"><span>Get paid.</span></span>
            <span className="line"><em>Stay in the flock.</em></span>
          </h1>
          <p className="hero__lede">
            Send someone a payment link. Their payment joins a shared pool, and you withdraw it to any wallet. On-chain, your
            withdrawal looks like everyone else's, so nobody can link it back to the payer.
          </p>
          <div className="hero__actions">
            <Button variant="primary" className="btn--cta" onClick={() => navigate("/receive")}>
              Request a payment <span className="btn__arrow" aria-hidden="true">→</span>
            </Button>
            <Button variant="ghost" onClick={() => navigate("/withdraw")}>Withdraw</Button>
          </div>
          <ul className="hero__trust">
            <li>Your recovery note never leaves this device</li>
            <li>Payments are checked against sanctions lists</li>
            <li>Declined payments go back to the payer</li>
          </ul>
        </div>
        <div className="hero__stage">
          <div className="legend">
            <p>
              Each bird is a payment the pool has approved. Yours is one of them, and only your browser knows which.
            </p>
            <ul>
              <li><i className="legend__dot" /> Approved payment</li>
              <li><i className="legend__dot legend__dot--review" /> Pending screening</li>
              <li><i className="legend__dot legend__dot--mine" /> Yours</li>
            </ul>
            <span className="legend__count">
              {count} {count === 1 ? "payment" : "payments"} in the pool
            </span>
          </div>
        </div>
      </div>
      <ol className="hero__steps" data-reveal>
        <li>
          <span>01</span>Create a link
          <small>You get a payment link and a recovery note. Keep the note safe.</small>
        </li>
        <li>
          <span>02</span>They pay
          <small>The payer sends {amount}. It's screened against sanctions lists before it's approved.</small>
        </li>
        <li>
          <span>03</span>You withdraw
          <small>Your browser proves the payment is yours without revealing which one.</small>
        </li>
      </ol>
      {pool && count < 50 && (
        <p className="hero__honest">
          Privacy grows with the number of people using the pool. It holds {count} {count === 1 ? "payment" : "payments"} today, so
          withdrawals are easier to link now than they will be later.
        </p>
      )}
      <ExplorerCompare />
      <PoolActivity />
    </div>
  );
}
