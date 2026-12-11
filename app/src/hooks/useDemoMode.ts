import { useEffect, useState } from "react";
import type { SceneApi } from "../scene/SceneContext";

const KEY = "blindspot-demo-animation";
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const fakeAddr = () => {
  const r = (n: number) => Array.from({ length: n }, () => B58[Math.floor(Math.random() * B58.length)]).join("");
  return `${r(4)}…${r(4)}`;
};

/**
 * Demo animation for presenting on a quiet pool: press Shift+D to toggle.
 * It only animates the background flock (payments arriving, being screened, joining, the odd one declined, and
 * withdrawals leaving). It never touches notes, balances or the chain, and the app shows a "Demo animation" chip
 * while it runs so nobody mistakes it for real activity.
 */
export function useDemoMode(scene: SceneApi): boolean {
  const [on, setOn] = useState(() => {
    try {
      return sessionStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.shiftKey && (e.key === "D" || e.key === "d")) {
        setOn((v) => {
          try {
            sessionStorage.setItem(KEY, v ? "0" : "1");
          } catch {
            /* storage may be unavailable */
          }
          return !v;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!on) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (ms: number, f: () => void) => {
      const id = setTimeout(() => {
        timers.delete(id);
        f();
      }, ms);
      timers.add(id);
    };
    let n = 0;
    const tick = () => {
      n++;
      if (n % 4 === 0) {
        scene.depart(`To ${fakeAddr()}`);
      } else {
        const id = scene.arrive(`From ${fakeAddr()}`);
        const declined = n % 7 === 0;
        later(3500 + Math.random() * 2500, () => (declined ? scene.decline(id) : scene.approve(id)));
      }
      later(4200 + Math.random() * 2600, tick);
    };
    later(600, tick);
    return () => timers.forEach(clearTimeout);
  }, [on, scene]);

  return on;
}
