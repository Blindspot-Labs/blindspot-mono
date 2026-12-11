import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

type Tone = "info" | "ok" | "warn";
interface Toast {
  id: number;
  title: string;
  body?: string;
  tone: Tone;
  leaving?: boolean;
}

type Show = (title: string, opts?: { body?: string; tone?: Tone; ms?: number }) => void;
const Ctx = createContext<Show>(() => undefined);

/** Small confirmations in the corner: copied, sent, received. Never shows secrets. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const next = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((xs) => xs.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setItems((xs) => xs.filter((t) => t.id !== id)), 220);
  }, []);

  const show = useCallback<Show>(
    (title, opts = {}) => {
      const id = next.current++;
      setItems((xs) => [...xs.slice(-2), { id, title, body: opts.body, tone: opts.tone ?? "ok" }]);
      setTimeout(() => dismiss(id), opts.ms ?? 3200);
    },
    [dismiss],
  );

  const value = useMemo(() => show, [show]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast toast--${t.tone}${t.leaving ? " is-leaving" : ""}`} onClick={() => dismiss(t.id)}>
            <span className="toast__dot" aria-hidden="true" />
            <div>
              <div className="toast__title">{t.title}</div>
              {t.body && <div className="toast__body">{t.body}</div>}
            </div>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): Show {
  return useContext(Ctx);
}
