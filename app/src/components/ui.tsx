import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { NoteStatus } from "../lib/chain";
import { copyText } from "../lib/download";
import type { Friendly } from "../lib/errors";
import { explorerUrl } from "../lib/explorer";
import { formatUnits, shortAddress } from "../lib/format";
import { useCountUp } from "../hooks/useCountUp";
import { useToast } from "./Toast";
import { TOKEN_SYMBOL } from "../config";

export function Panel({ eyebrow, title, children, wide }: { eyebrow?: string; title: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`panel${wide ? " panel--wide" : ""}`}>
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      <h1 className="panel__title">{title}</h1>
      {children}
    </section>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "quiet"; busy?: boolean };

export function Button({ variant = "ghost", busy, children, className = "", ...rest }: ButtonProps) {
  return (
    <button {...rest} className={`btn btn--${variant} ${busy ? "is-busy" : ""} ${className}`} disabled={rest.disabled || busy}>
      {busy && <span className="spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

const NOTE_STATUS: Record<NoteStatus, [string, string]> = {
  // PRD 6.5 names.
  waiting: ["Waiting for payment", "muted"],
  pending: ["Pending screening", "amber"],
  ready: ["Ready to withdraw", "gold"],
  withdrawn: ["Withdrawn", "lilac"],
  rejected: ["Rejected", "rose"],
};

const DEPOSIT_STATUS: Record<string, [string, string]> = {
  pending: ["Pending screening", "amber"],
  approved: ["Approved", "gold"],
  declined: ["Declined", "rose"],
  refunded: ["Refunded", "lilac"],
};

export function StatusPill({ note, deposit }: { note?: NoteStatus; deposit?: string }) {
  const [label, tone] = note ? NOTE_STATUS[note] : DEPOSIT_STATUS[deposit ?? "pending"] ?? ["Unknown", "muted"];
  return (
    <span className={`status status--${tone}`}>
      <span className="status__dot" aria-hidden="true" />
      {label}
    </span>
  );
}

export type StepState = "idle" | "active" | "done" | "error";

export function Steps({ steps }: { steps: { label: string; state: StepState; detail?: string; progress?: number }[] }) {
  return (
    <ol className="steps">
      {steps.map((s) => (
        <li key={s.label} className={`step step--${s.state}`}>
          <span className="step__mark" aria-hidden="true" />
          <span className="step__label">{s.label}</span>
          {s.detail && <span className="step__detail">{s.detail}</span>}
          {s.progress !== undefined && (
            <span className="step__bar" aria-hidden="true">
              <span style={{ width: `${Math.round(s.progress * 100)}%` }} />
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** A big token amount that counts up once, then shows the exact BigInt value. */
export function Amount({ value, decimals, symbol = TOKEN_SYMBOL }: { value: bigint; decimals: number; symbol?: string }) {
  const target = Number(value) / 10 ** decimals;
  const v = useCountUp(target);
  const shown = v >= target ? formatUnits(value, decimals) : v.toFixed(Math.min(2, decimals));
  return (
    <div className="amount">
      {shown} <small>{symbol}</small>
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: Friendly; onRetry?: () => void }) {
  return (
    <div className="note note--error" role="alert">
      <div>{error.title}</div>
      {error.detail && (
        <details>
          <summary>Details{error.name ? ` (${error.name})` : ""}</summary>
          <pre>{error.detail}</pre>
        </details>
      )}
      {onRetry && (
        <Button variant="quiet" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "ok"; children: ReactNode }) {
  return <div className={`note note--${tone}`}>{children}</div>;
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <span className="row__label">{label}</span>
      <span className="row__value">{children}</span>
    </div>
  );
}

export function ExplorerLink({ kind, id, label }: { kind: "tx" | "address"; id: string; label?: string }) {
  return (
    <a className="mono link" href={explorerUrl(kind, id)} target="_blank" rel="noreferrer noopener">
      {label ?? shortAddress(id, 5)} ↗
    </a>
  );
}

export function CopyButton({ text, label = "Copy", onCopied, toastTitle = "Copied" }: { text: string; label?: string; onCopied?: () => void; toastTitle?: string }) {
  const [done, setDone] = useState(false);
  const toast = useToast();
  return (
    <Button
      variant="quiet"
      className={done ? "is-done" : ""}
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          onCopied?.();
          toast(toastTitle, { ms: 1800 });
          setTimeout(() => setDone(false), 1600);
        } else toast("Couldn't copy", { body: "Select the text and copy it by hand.", tone: "warn" });
      }}
    >
      {done ? "Copied ✓" : label}
    </Button>
  );
}

/** Placeholder rows while data loads. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton__row">
          <span style={{ width: `${55 - i * 8}%` }} />
          <span style={{ width: "22%" }} />
        </div>
      ))}
    </div>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
      {error ? <span className="field__error">{error}</span> : hint ? <span className="field__hint">{hint}</span> : null}
    </label>
  );
}
