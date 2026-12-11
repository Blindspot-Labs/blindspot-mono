import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Flock, type FlockMode } from "./flock";

/** What pages can ask of the background flock. Every call is safe before the canvas exists. */
export interface SceneApi {
  arrive(label: string, mine?: boolean, wait?: boolean): number;
  approve(id: number): void;
  decline(id: number): void;
  depart(label: string, mine?: boolean): void;
  setMode(m: FlockMode): void;
  setFocus(x: number, spread?: number): void;
  setFlockSize(n: number): void;
  setHasMine(v: boolean): void;
}

const Ctx = createContext<SceneApi | null>(null);

export function SceneProvider({ children }: { children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const flock = useRef<Flock | null>(null);

  useEffect(() => {
    if (!canvas.current) return;
    try {
      flock.current = new Flock(canvas.current);
    } catch {
      flock.current = null; // no canvas support: the app works the same without the flock
    }
    return () => {
      flock.current?.destroy();
      flock.current = null;
    };
  }, []);

  const api = useMemo<SceneApi>(
    () => ({
      arrive: (l, m, w) => flock.current?.arrive(l, m, w) ?? 0,
      approve: (id) => flock.current?.approve(id),
      decline: (id) => flock.current?.decline(id),
      depart: (l, m) => flock.current?.depart(l, m),
      setMode: (m) => flock.current?.setMode(m),
      setFocus: (x, s) => flock.current?.setFocus(x, s),
      setFlockSize: (n) => flock.current?.setFlockSize(n),
      setHasMine: (v) => flock.current?.setHasMine(v),
    }),
    [],
  );

  return (
    <Ctx.Provider value={api}>
      <canvas ref={canvas} className="scene" aria-hidden="true" />
      {children}
    </Ctx.Provider>
  );
}

export function useScene(): SceneApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useScene outside SceneProvider");
  return v;
}
