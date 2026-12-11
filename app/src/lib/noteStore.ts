import { useSyncExternalStore } from "react";
import { CONFIG } from "../config";
import type { SavedNote } from "./notes";

// Local storage is a convenience only; the exported file is the real backup (PRD 6.2).
// Safari deletes script-written storage after 7 days without a visit, so the UI keeps pushing the export.

const KEY = "blindspot.notes.v1";
let cache: SavedNote[] | null = null;
let storageFailed = false;
const listeners = new Set<() => void>();

function isSavedNote(v: unknown): v is SavedNote {
  const n = v as SavedNote;
  return !!n && typeof n.commitment === "string" && typeof n.text === "string" && typeof n.nullifierHash === "string" && typeof n.pool === "string";
}

function read(): SavedNote[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isSavedNote) : [];
  } catch {
    storageFailed = true;
    return [];
  }
}

function write(list: SavedNote[]): void {
  cache = list;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
    storageFailed = false;
  } catch {
    storageFailed = true;
  }
  listeners.forEach((l) => l());
}

function all(): SavedNote[] {
  if (!cache) cache = read();
  return cache;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Adds or replaces a note (by commitment). A note that was backed up stays backed up. */
export function upsertNote(note: SavedNote): void {
  const list = all();
  const existing = list.find((n) => n.commitment === note.commitment);
  const merged = existing
    ? { ...existing, ...note, backedUp: existing.backedUp || note.backedUp, exported: existing.exported || note.exported, label: existing.label ?? note.label, createdAt: existing.createdAt }
    : note;
  write([...list.filter((n) => n.commitment !== note.commitment), merged]);
}

export function markBackedUp(commitment: string): void {
  write(all().map((n) => (n.commitment === commitment ? { ...n, backedUp: true } : n)));
}

export function updateNote(commitment: string, patch: Partial<Pick<SavedNote, "label" | "archived" | "exported">>): void {
  write(all().map((n) => (n.commitment === commitment ? { ...n, ...patch } : n)));
}

export function markExported(commitments: string[]): void {
  const set = new Set(commitments);
  write(all().map((n) => (set.has(n.commitment) ? { ...n, exported: true, backedUp: true } : n)));
}

export function storageIsFailing(): boolean {
  return storageFailed;
}

let filteredSource: SavedNote[] | null = null;
let filtered: SavedNote[] = [];

/** Notes for this app's cluster and pool, newest first. */
function poolNotes(): SavedNote[] {
  const source = all();
  if (source !== filteredSource) {
    filteredSource = source;
    const pool = CONFIG.pool.toBase58();
    filtered = source.filter((n) => n.pool === pool && n.cluster === CONFIG.cluster).sort((a, b) => b.createdAt - a.createdAt);
  }
  return filtered;
}

export function usePoolNotes(): SavedNote[] {
  return useSyncExternalStore(subscribe, poolNotes);
}
