import { SeedMarkBody } from "./Logo";

/**
 * Home page: what a block explorer shows for a normal transfer versus a payment through the pool.
 * Static illustration with made-up addresses; no chain data.
 */
export function ExplorerCompare() {
  return (
    <section className="compare" aria-labelledby="compare-title" data-reveal>
      <div className="compare__head">
        <span className="eyebrow">What the explorer sees</span>
        <h2 id="compare-title" className="compare__title">Same payment. One leaves a trail.</h2>
      </div>
      <div className="compare__grid">
        <article className="compare__card compare__card--plain" data-spotlight>
          <div className="compare__label">
            <span>Normal Solana transfer</span>
            <span className="compare__tag compare__tag--bad">Linked</span>
          </div>
          <svg className="compare__svg" viewBox="0 0 360 120" aria-hidden="true">
            <path id="cmp-direct" d="M70 60 H290" className="cmp-line cmp-line--solid" />
            <circle r="5" className="cmp-coin">
              <animateMotion dur="2.6s" repeatCount="indefinite"><mpath href="#cmp-direct" /></animateMotion>
            </circle>
            <Wallet x={40} y={60} label="Payer" />
            <Wallet x={320} y={60} label="You" />
          </svg>
          <dl className="compare__rows">
            <div><dt>From</dt><dd className="mono">7Hq2…k9Pd</dd></div>
            <div><dt>To</dt><dd className="mono">9fXe…Qw3r</dd></div>
            <div><dt>Who paid whom</dt><dd className="compare__bad">Anyone can see</dd></div>
          </dl>
          <p className="compare__note">Your wallet, its balance and everything it ever did are now tied to the payer.</p>
        </article>

        <article className="compare__card compare__card--private" data-spotlight>
          <div className="compare__label">
            <span>With Blindspot</span>
            <span className="compare__tag compare__tag--good">No link</span>
          </div>
          <svg className="compare__svg" viewBox="0 0 360 120" aria-hidden="true">
            <path id="cmp-in" d="M70 60 H140" className="cmp-line cmp-line--solid" />
            <path id="cmp-out" d="M220 60 H290" className="cmp-line cmp-line--solid" />
            <path d="M70 26 Q180 -8 290 26" className="cmp-line cmp-line--broken" />
            <g transform="translate(180 12)">
              <circle r="9" className="cmp-x" />
              <path d="M-3.5 -3.5 L3.5 3.5 M3.5 -3.5 L-3.5 3.5" className="cmp-x__mark" />
            </g>
            <circle r="5" className="cmp-coin">
              <animateMotion dur="2.6s" repeatCount="indefinite"><mpath href="#cmp-in" /></animateMotion>
            </circle>
            <circle r="5" className="cmp-coin cmp-coin--mine">
              <animateMotion dur="2.6s" begin="1.3s" repeatCount="indefinite"><mpath href="#cmp-out" /></animateMotion>
            </circle>
            <Wallet x={40} y={60} label="Payer" />
            <Pool />
            <Wallet x={320} y={60} label="Fresh wallet" mine />
          </svg>
          <dl className="compare__rows">
            <div><dt>Payment</dt><dd className="mono">7Hq2…k9Pd → pool</dd></div>
            <div><dt>Withdrawal</dt><dd className="mono">pool → 4sGh…pL9x</dd></div>
            <div><dt>Who paid whom</dt><dd className="compare__good">Hidden</dd></div>
          </dl>
          <p className="compare__note">Both transactions are public, but nothing connects them. A zero-knowledge proof shows the money is yours without saying which payment it was.</p>
        </article>
      </div>
    </section>
  );
}

/** The shared pool is the brand mark itself: a crowd of payments, one of them yours. It turns slowly. */
function Pool() {
  return (
    <g transform="translate(180 60)">
      <circle r="37" className="cmp-pool__ring" />
      <svg x="-30" y="-30" width="60" height="60" viewBox="0 0 64 64" overflow="visible">
        <SeedMarkBody />
      </svg>
      <text y="52" textAnchor="middle" className="cmp-text">Shared pool</text>
    </g>
  );
}

function Wallet({ x, y, label, mine }: { x: number; y: number; label: string; mine?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="22" className={mine ? "cmp-wallet cmp-wallet--mine" : "cmp-wallet"} />
      <rect x="-9" y="-6.5" width="18" height="13" rx="2.5" className="cmp-wallet__icon" />
      <circle cx="4.5" cy="0" r="1.6" className="cmp-wallet__dot" />
      <text y="40" textAnchor="middle" className="cmp-text">{label}</text>
    </g>
  );
}
