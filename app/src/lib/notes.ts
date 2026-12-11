import { createNote, noteFromSecrets, FIELD_MODULUS, type Note } from "@blindspot/sdk";
import { CONFIG } from "../config";
import { toHex64 } from "./format";
import { formatNoteText, parseNoteText } from "./noteText";
import { UserError } from "./errors";

/** A note as the app stores it: the secret text plus the public values needed to read its status. */
export interface SavedNote {
  /** Commitment, 64 hex. Also the id. */
  commitment: string;
  /** Poseidon(nullifier), 64 hex. Public once withdrawn; lets the app check "withdrawn" without the secrets. */
  nullifierHash: string;
  /** The secret note string. Never sent anywhere. */
  text: string;
  pool: string;
  cluster: string;
  /** Milliseconds. */
  createdAt: number;
  /** True once the user confirmed they saved it (or it came from an import). */
  backedUp: boolean;
  /** True once the note is in a downloaded file (single note, export, or encrypted backup). */
  exported?: boolean;
  /** Private label, only in this browser ("rent from Sam"). Never shared. */
  label?: string;
  /** Hidden from the main list (spent or abandoned). */
  archived?: boolean;
}

export async function createSavedNote(): Promise<SavedNote> {
  const note = await createNote();
  return toSaved(note, false);
}

function toSaved(note: Note, backedUp: boolean): SavedNote {
  const pool = CONFIG.pool.toBase58();
  return {
    commitment: toHex64(note.commitment),
    nullifierHash: toHex64(note.nullifierHash),
    text: formatNoteText({ cluster: CONFIG.cluster, pool, nullifier: note.nullifier, secret: note.secret, commitment: note.commitment }),
    pool,
    cluster: CONFIG.cluster,
    createdAt: Date.now(),
    backedUp,
  };
}

/**
 * Parses and verifies a note string for this app's cluster and pool: recomputes the commitment from the secrets.
 * Throws a UserError with a plain-language message.
 */
export async function decodeNote(text: string): Promise<Note> {
  let parts;
  try {
    parts = parseNoteText(text);
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  if (parts.cluster !== CONFIG.cluster) throw new UserError(`This note is for ${parts.cluster}, but this app runs on ${CONFIG.cluster}.`);
  if (parts.pool !== CONFIG.pool.toBase58()) throw new UserError("This note belongs to a different pool.");
  if (parts.nullifier >= FIELD_MODULUS || parts.secret >= FIELD_MODULUS) throw new UserError("This note is damaged. Paste it again from your saved copy.");
  const note = await noteFromSecrets(parts.nullifier, parts.secret);
  if (note.commitment !== parts.commitment) {
    throw new UserError("This note is damaged (its check value does not match). Paste it again from your saved copy.");
  }
  return note;
}

export async function savedFromText(text: string): Promise<SavedNote> {
  const note = await decodeNote(text);
  return toSaved(note, true);
}
