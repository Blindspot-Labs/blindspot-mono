import { TOKEN_SYMBOL } from "../config";
import { phaseLabel } from "../lib/eyeState";
import { formatUnits } from "../lib/format";
import { LivingEye, useEye } from "../scene/EyeContext";
import { useChain } from "../state/ChainContext";

/** The pool, watching: the bird eye beside every app page, with what it is doing in words. */
export function PoolCard() {
  const { pool, decimals } = useChain();
  const { phase } = useEye();
  return (
    <aside className="poolcard" aria-label="Pool">
      <div className="poolcard__head">
        <span className="poolcard__title">Pool</span>
        <span className={`poolcard__status poolcard__status--${phase}`} role="status">
          <i aria-hidden="true" />
          {phaseLabel(phase)}
        </span>
      </div>
      <LivingEye variant="pool" className="poolcard__eye" />
      <div className="poolcard__stats">
        <div>
          <b>{pool ? pool.nextLeafIndex : "–"}</b>
          <span>payments in the pool</span>
        </div>
        <div>
          <b>{pool ? formatUnits(pool.depositAmount, decimals) : "–"}</b>
          <span>{TOKEN_SYMBOL} per payment</span>
        </div>
      </div>
    </aside>
  );
}
