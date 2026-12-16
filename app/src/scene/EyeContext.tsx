import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BirdEye, type EyePaletteName, type EyeReaction } from "./eye";
import type { EyePhase } from "../lib/eyeState";

export interface EyeApi {
  /** What the eye is doing now (for labels). */
  phase: EyePhase;
  setPhase(p: EyePhase): void;
  /** A payment was declined: your bird leaves and goes back to the payer. */
  eject(): void;
  /** Something good happened: a quick double blink. */
  pulse(): void;
}

interface Internal {
  register(eye: BirdEye): () => void;
  current(): EyePhase;
}

const Ctx = createContext<(EyeApi & Internal) | null>(null);

/** Typing in any of these makes the eye look away. */
const PRIVATE = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea';
/** Hovering any of these makes it widen. */
const CTA = '.btn--primary, .wallet-adapter-button, [data-eye="cta"]';

export function EyeProvider({ children }: { children: ReactNode }) {
  const [phase, setPhaseState] = useState<EyePhase>("watch");
  const phaseRef = useRef<EyePhase>("watch");
  const eyes = useRef(new Set<BirdEye>());
  const reaction = useRef<EyeReaction>("none");

  // Reactions come from what you are doing anywhere on the page, so pages don't need to wire them.
  useEffect(() => {
    let focused = false;
    let hovering = false;
    const send = () => {
      const r: EyeReaction = focused ? "private" : hovering ? "cta" : "none";
      if (r === reaction.current) return;
      reaction.current = r;
      eyes.current.forEach((e) => e.setReaction(r));
    };
    const onFocusIn = (e: FocusEvent) => {
      focused = e.target instanceof Element && e.target.matches(PRIVATE);
      send();
    };
    const onFocusOut = () => {
      focused = false;
      send();
    };
    const onOver = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target.closest(CTA) : null;
      hovering = !!el && !(el as HTMLButtonElement).disabled;
      send();
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("mouseover", onOver, { passive: true });
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("mouseover", onOver);
    };
  }, []);

  const setPhase = useCallback((p: EyePhase) => {
    if (phaseRef.current === p) return;
    phaseRef.current = p;
    eyes.current.forEach((e) => e.setPhase(p));
    setPhaseState(p);
  }, []);
  const eject = useCallback(() => eyes.current.forEach((e) => e.eject()), []);
  const pulse = useCallback(() => eyes.current.forEach((e) => e.pulse()), []);
  const register = useCallback((eye: BirdEye) => {
    eyes.current.add(eye);
    eye.setReaction(reaction.current);
    return () => {
      eyes.current.delete(eye);
    };
  }, []);
  const current = useCallback(() => phaseRef.current, []);

  const value = useMemo(() => ({ phase, setPhase, eject, pulse, register, current }), [phase, setPhase, eject, pulse, register, current]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useEye(): EyeApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useEye outside EyeProvider");
  return v;
}

/** The phase this page wants while it is on screen. Leaving the page opens the eye again. */
export function usePagePhase(p: EyePhase): void {
  const { setPhase } = useEye();
  useEffect(() => {
    setPhase(p);
  }, [p, setPhase]);
  useEffect(() => () => setPhase("watch"), [setPhase]);
}

/** A canvas with the bird eye. Every mounted eye follows the same phase. */
export function LivingEye({ variant, className, label = "An eye made of birds, watching" }: { variant: EyePaletteName; className?: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ctx = useContext(Ctx);
  useEffect(() => {
    if (!ref.current || !ctx) return;
    let eye: BirdEye;
    try {
      eye = new BirdEye(ref.current, { palette: variant, phase: ctx.current() });
    } catch {
      return; // no canvas support: the page works the same without the eye
    }
    const off = ctx.register(eye);
    return () => {
      off();
      eye.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant]);
  return <canvas ref={ref} className={className} role="img" aria-label={label} />;
}
