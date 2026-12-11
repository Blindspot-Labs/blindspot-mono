/**
 * The Blindspot mark: a crowd of dots packed in a golden-angle spiral (the way seeds and flocks pack),
 * inside an ink disc. One dot is green: your payment, hidden in the crowd.
 * Small sizes use fewer, larger dots so the mark stays readable.
 */
const GA = Math.PI * (3 - Math.sqrt(5));

function dots(n: number, step: number, d0: number, dk: number) {
  return Array.from({ length: n }, (_, k) => {
    const i = k + 1;
    const r = step * Math.sqrt(i);
    return { i, x: 32 + r * Math.cos(i * GA), y: 32 + r * Math.sin(i * GA), d: d0 + i * dk };
  });
}

const FULL = { dots: dots(46, 4.1, 0.9, 0.028), mine: 29 };
const SMALL = { dots: dots(19, 6.1, 2.0, 0.06), mine: 12 };

/** The disc and dots only, for use inside another SVG. */
export function SeedMarkBody({ small = false }: { small?: boolean }) {
  const m = small ? SMALL : FULL;
  return (
    <g className="seed">
      <circle cx="32" cy="32" r="32" className="seed__disc" />
      <g className="seed__dots seed__dots--turning">
        {m.dots.map((p) => (
          <circle key={p.i} cx={p.x.toFixed(2)} cy={p.y.toFixed(2)} r={p.d.toFixed(2)} className={p.i === m.mine ? "seed__mine" : "seed__dot"} />
        ))}
      </g>
    </g>
  );
}

export function SeedMark({ size = 30, className = "" }: { size?: number; className?: string }) {
  const m = size >= 24 ? FULL : SMALL;
  return (
    <svg className={`seed ${className}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="32" className="seed__disc" />
      <g className="seed__dots">
        {m.dots.map((p) => (
          <circle key={p.i} cx={p.x.toFixed(2)} cy={p.y.toFixed(2)} r={p.d.toFixed(2)} className={p.i === m.mine ? "seed__mine" : "seed__dot"} />
        ))}
      </g>
    </svg>
  );
}
