// Password-encrypted note backups, using only the browser's Web Crypto (no third-party code).
// Key: PBKDF2-SHA256 (600,000 iterations, random 16-byte salt) -> AES-256-GCM (random 12-byte IV).
// The file holds no plaintext: not the notes, not their number, not the pool.

export const BACKUP_FORMAT = "blindspot-backup-v2";
const ITERATIONS = 600_000;

export interface EncryptedBackup {
  format: typeof BACKUP_FORMAT;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: BufferSource, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptBackup(noteTexts: string[], password: string, iterations = ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const plain = new TextEncoder().encode(JSON.stringify({ notes: noteTexts, createdAt: new Date().toISOString() }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const out: EncryptedBackup = { format: BACKUP_FORMAT, kdf: "PBKDF2-SHA256", iterations, salt: toB64(salt), iv: toB64(iv), ciphertext: toB64(ct) };
  return JSON.stringify(out, null, 2);
}

export function isEncryptedBackup(text: string): boolean {
  try {
    return (JSON.parse(text) as { format?: string }).format === BACKUP_FORMAT;
  } catch {
    return false;
  }
}

/** Returns the note strings. Throws "Wrong password…" on a bad password or a modified file (GCM authenticates both). */
export async function decryptBackup(text: string, password: string): Promise<string[]> {
  const b = JSON.parse(text) as EncryptedBackup;
  if (b.format !== BACKUP_FORMAT || b.kdf !== "PBKDF2-SHA256" || !(b.iterations >= 100_000)) throw new Error("This backup file is not supported.");
  const key = await deriveKey(password, fromB64(b.salt), b.iterations);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(b.iv) }, key, fromB64(b.ciphertext));
  } catch {
    throw new Error("Wrong password, or the file was changed.");
  }
  const parsed = JSON.parse(new TextDecoder().decode(plain)) as { notes?: unknown };
  return Array.isArray(parsed.notes) ? parsed.notes.filter((n): n is string => typeof n === "string") : [];
}

/** Rough strength hint for the export form. Not a security guarantee. */
export function passwordHint(pw: string): { ok: boolean; text: string } {
  if (pw.length < 10) return { ok: false, text: "At least 10 characters." };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length >= 16 || (pw.length >= 12 && classes >= 3)) return { ok: true, text: "Strong enough. Store it apart from the file." };
  return { ok: true, text: "Okay. A longer passphrase is better." };
}
