/**
 * How big the crowd is that a withdrawal hides in: the number of approved payments in the pool.
 * The thresholds are a plain-language guide, not a security claim (PRD 10: be honest, the pool starts small).
 */
export function PrivacyMeter({ size, since }: { size: number; since?: number | null }) {
  const level = size < 10 ? 0 : size < 50 ? 1 : size < 200 ? 2 : 3;
  const label = ["Small crowd", "Growing crowd", "Good crowd", "Large crowd"][level];
  const hint = [
    "Few payments in the pool, so a withdrawal is easier to guess. Waiting for more helps.",
    "A withdrawal blends in with a modest number of payments.",
    "A withdrawal blends in with many payments.",
    "A withdrawal blends in with a large number of payments.",
  ][level];
  const filled = Math.min(24, Math.max(1, Math.round(Math.log2(size + 1) * 3)));
  return (
    <div className={`meter meter--${level}`}>
      <div className="meter__top">
        <span className="meter__label">{label}</span>
        <span className="meter__count mono">
          hidden among {size} {size === 1 ? "payment" : "payments"}
        </span>
      </div>
      <div className="meter__birds" aria-hidden="true">
        {Array.from({ length: 24 }, (_, i) => (
          <i key={i} className={i < filled ? "is-on" : ""} style={{ animationDelay: `${i * 25}ms` }} />
        ))}
      </div>
      <p className="meter__hint">
        {hint}
        {since != null && ` ${since} ${since === 1 ? "payment has" : "payments have"} arrived since yours.`}
      </p>
    </div>
  );
}
