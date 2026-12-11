import { useEffect, useRef } from "react";

/** Runs `task` every `intervalMs` while `active` and the tab is visible. Errors are the task's to handle. */
export function usePolling(task: () => Promise<unknown>, intervalMs: number, active: boolean): void {
  const ref = useRef(task);
  ref.current = task;
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: number | undefined;
    const loop = async () => {
      if (stopped) return;
      if (document.visibilityState === "visible") {
        try {
          await ref.current();
        } catch {
          /* the task reports its own errors */
        }
      }
      if (!stopped) timer = window.setTimeout(loop, intervalMs);
    };
    timer = window.setTimeout(loop, intervalMs);
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [intervalMs, active]);
}
