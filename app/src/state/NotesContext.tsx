import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { CONFIG } from "../config";
import { fetchNoteSnapshot, noteStatus, type NoteStatus, type PoolSnapshot } from "../lib/chain";
import { friendlyError } from "../lib/errors";
import type { SavedNote } from "../lib/notes";
import { usePoolNotes } from "../lib/noteStore";
import { usePolling } from "../hooks/usePolling";
import { useChain } from "./ChainContext";
import { useEye } from "../scene/EyeContext";
import { useToast } from "../components/Toast";

interface NotesState {
  notes: SavedNote[];
  statuses: Map<string, NoteStatus>;
  snapshot: PoolSnapshot | null;
  error: string | null;
  refresh: () => Promise<void>;
}

const Ctx = createContext<NotesState | null>(null);

/** Status of every saved note, from one bulk read of the pool. */
export function NotesProvider({ children }: { children: ReactNode }) {
  const { connection } = useConnection();
  const { status: chainStatus } = useChain();
  const notes = usePoolNotes();
  const [snapshot, setSnapshot] = useState<PoolSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = notes.map((n) => n.commitment).join(",");

  const refresh = useCallback(async () => {
    if (chainStatus !== "ready") return;
    try {
      const snap = await fetchNoteSnapshot(
        connection,
        CONFIG.pool,
        notes.map((n) => ({ commitment: BigInt("0x" + n.commitment), nullifierHash: BigInt("0x" + n.nullifierHash) }))
      );
      setSnapshot(snap);
      setError(null);
    } catch (e) {
      setError(friendlyError(e).title);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, key, chainStatus]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const statuses = useMemo(() => {
    const m = new Map<string, NoteStatus>();
    if (!snapshot) return m;
    for (const n of notes) m.set(n.commitment, noteStatus(snapshot.deposits.get(n.commitment), snapshot.isSpent(BigInt("0x" + n.nullifierHash))));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, key]);

  // Poll while something can still change on its own (PRD 7: stop at final states).
  const open = notes.some((n) => {
    const s = statuses.get(n.commitment);
    return !s || s === "waiting" || s === "pending";
  });
  usePolling(refresh, 6000, open && chainStatus === "ready");

  // Notify when a request changes state, and let the eye react: a blink when it arrives or is approved, your bird leaves if declined.
  const eye = useEye();
  const toast = useToast();
  const prev = useRef(new Map<string, NoteStatus>());
  useEffect(() => {
    if (!snapshot) return;
    for (const [commitment, s] of statuses) {
      const before = prev.current.get(commitment);
      if (before === s) continue;
      if (before !== undefined) {
        if (s === "pending") {
          eye.pulse();
          toast("Payment received", { body: "It's pending screening. You can withdraw once it's approved.", tone: "info", ms: 5000 });
          notify("Payment received", "A payment to one of your requests is pending screening.", commitment);
        }
        if (s === "ready") {
          notify("Ready to withdraw", "A payment to one of your requests was approved.", commitment);
          toast("Ready to withdraw", { body: "A payment to one of your requests was approved.", ms: 5000 });
          eye.pulse();
        }
        if (s === "rejected") {
          toast("Payment didn't go through", { body: "Screening declined it. The payer gets their money back.", tone: "warn", ms: 6000 });
          eye.eject();
        }
      }
      prev.current.set(commitment, s);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statuses, snapshot]);

  return <Ctx.Provider value={{ notes, statuses, snapshot, error, refresh }}>{children}</Ctx.Provider>;
}

function notify(title: string, body: string, commitment: string): void {
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
      new Notification(title, { body, tag: `blindspot-${commitment.slice(0, 12)}` });
    }
  } catch {
    /* notifications are optional */
  }
}

export function useNotes(): NotesState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useNotes outside NotesProvider");
  return v;
}
