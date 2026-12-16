import { useMemo, useRef, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { Button, Field, Notice, Panel, StatusPill } from "../components/ui";
import { PrintSheet } from "../components/PrintSheet";
import { CONFIG, TOKEN_SYMBOL } from "../config";
import { navigate } from "../hooks/useHashRoute";
import { decryptBackup, encryptBackup, isEncryptedBackup, passwordHint } from "../lib/backup";
import { fetchNoteSnapshot, noteStatus, type NoteStatus } from "../lib/chain";
import { downloadText } from "../lib/download";
import { friendlyError } from "../lib/errors";
import { formatUnits, shortAddress, toHex64 } from "../lib/format";
import { decodeNote, savedFromText, type SavedNote } from "../lib/notes";
import { extractNoteTexts } from "../lib/noteText";
import { markExported, updateNote, upsertNote } from "../lib/noteStore";
import { useChain } from "../state/ChainContext";
import { useNotes } from "../state/NotesContext";
import { usePagePhase } from "../scene/EyeContext";
import { requestsPhase, type NoteStatusLike } from "../lib/eyeState";

export function Notes() {
  const { pool, decimals } = useChain();
  const { notes, statuses, snapshot, error } = useNotes();
  const [showArchived, setShowArchived] = useState(false);
  const [printing, setPrinting] = useState<SavedNote | null>(null);

  const active = notes.filter((n) => !n.archived);
  const archived = notes.filter((n) => n.archived);
  const shown = showArchived ? archived : active;
  const ready = active.filter((n) => statuses.get(n.commitment) === "ready");
  usePagePhase(requestsPhase(active.map((n) => statuses.get(n.commitment)).filter((s): s is NoteStatusLike => !!s)));
  const unprotected = active.filter((n) => !n.exported && statuses.get(n.commitment) !== "withdrawn" && statuses.get(n.commitment) !== "rejected");

  return (
    <Panel eyebrow="Requests" title="Your requests and recovery notes" wide>
      <p className="lede">Recovery notes are stored in this browser only. Download a backup so you don't lose them if browser data is cleared.</p>

      <div className="stats">
        <div><b>{active.length}</b><span>active</span></div>
        <div><b>{ready.length}</b><span>ready to withdraw</span></div>
        <div className="stats__money">
          <b>{pool ? formatUnits(pool.depositAmount * BigInt(ready.length), decimals) : "–"}</b>
          <span>{TOKEN_SYMBOL} available</span>
        </div>
      </div>

      {unprotected.length > 0 && (
        <Notice tone="warn">
          {unprotected.length === 1 ? "1 recovery note isn't" : `${unprotected.length} recovery notes aren't`} in any backup yet. If
          this browser's data is cleared, {unprotected.length === 1 ? "that payment" : "those payments"} can't be recovered. Download a backup below.
        </Notice>
      )}
      {error && <Notice tone="warn">{error}</Notice>}
      {snapshot?.privacyReduced && <Notice tone="warn">Your RPC provider blocked bulk reads, so statuses were checked one by one. The provider could link your requests.</Notice>}

      <div className="section-head">
        <h2>{showArchived ? "Archived" : "Requests"}</h2>
        <div className="seg seg--small">
          <button className={!showArchived ? "is-on" : ""} onClick={() => setShowArchived(false)}>Active ({active.length})</button>
          <button className={showArchived ? "is-on" : ""} onClick={() => setShowArchived(true)}>Archived ({archived.length})</button>
        </div>
      </div>
      {shown.length === 0 ? (
        showArchived ? (
          <p className="empty">No archived requests.</p>
        ) : (
          <div className="empty-state">
            <div className="empty-state__title">Start your first request</div>
            <p>Create a payment link, save its recovery note, and send the link to whoever is paying you.</p>
            <div className="actions">
              <a className="btn btn--primary" href="#/receive">New request</a>
            </div>
          </div>
        )
      ) : (
        <ul className="list">
          {shown.map((n) => (
            <NoteRow key={n.commitment} note={n} status={statuses.get(n.commitment)} joinedAfter={joinedAfter(n, snapshot?.deposits, pool?.nextLeafIndex)} onPrint={() => setPrinting(n)} />
          ))}
        </ul>
      )}

      <BackupTools notes={notes} />
      <CheckNote known={notes} />
      {printing && <PrintSheet note={printing} onDone={() => setPrinting(null)} />}
    </Panel>
  );
}

function joinedAfter(n: SavedNote, deposits: Map<string, { leafIndex: number; status: string }> | undefined, next: number | undefined): number | null {
  const d = deposits?.get(n.commitment);
  if (!d || d.status !== "approved" || next === undefined) return null;
  return Math.max(0, next - d.leafIndex - 1);
}

function NoteRow({ note, status, joinedAfter, onPrint }: { note: SavedNote; status?: NoteStatus; joinedAfter: number | null; onPrint: () => void }) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(note.label ?? "");
  const finished = status === "withdrawn" || status === "rejected";
  return (
    <li className="list__row list__row--stack">
      <div className="list__top">
        <div className="grow">
          {editing ? (
            <input
              className="inline-input"
              autoFocus
              value={label}
              maxLength={60}
              onChange={(e) => setLabel(e.target.value)}
              onBlur={() => { updateNote(note.commitment, { label: label.trim() || undefined }); setEditing(false); }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
          ) : (
            <button className="list__title as-text" onClick={() => setEditing(true)} title="Edit label">
              {note.label || <span className="muted">Add a label</span>}
            </button>
          )}
          <div className="list__meta mono">
            {shortAddress(note.commitment, 6)} · {new Date(note.createdAt).toLocaleDateString()}
            {!note.exported && !finished && <span className="tag tag--warn">Not backed up</span>}
          </div>
        </div>
        {status ? <StatusPill note={status} /> : <span className="list__meta">Checking…</span>}
      </div>
      {status === "ready" && joinedAfter !== null && (
        <div className="list__meta">
          {joinedAfter} {joinedAfter === 1 ? "payment has" : "payments have"} arrived since yours.{" "}
          {joinedAfter < 5 ? "Waiting for more makes your withdrawal harder to trace." : "Enough activity for a private withdrawal."}
        </div>
      )}
      <div className="actions">
        {!note.backedUp && <Button variant="quiet" onClick={() => navigate(`/receive/${note.commitment}`)}>Finish backup</Button>}
        {note.backedUp && status === "waiting" && <Button variant="quiet" onClick={() => navigate(`/receive/${note.commitment}`)}>Show link</Button>}
        {status === "ready" && <Button variant="quiet" onClick={() => navigate(`/withdraw/${note.commitment}`)}>Withdraw</Button>}
        <Button variant="quiet" onClick={onPrint}>Print</Button>
        {(finished || note.archived) && (
          <Button variant="quiet" onClick={() => updateNote(note.commitment, { archived: !note.archived })}>{note.archived ? "Unarchive" : "Archive"}</Button>
        )}
      </div>
    </li>
  );
}

function BackupTools({ notes }: { notes: SavedNote[] }) {
  const file = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"idle" | "encrypt" | "decrypt">("idle");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const hint = passwordHint(pw);
  const stamp = new Date().toISOString().slice(0, 10);

  async function importTexts(texts: string[]) {
    let added = 0;
    const failed: string[] = [];
    for (const t of texts) {
      try {
        upsertNote({ ...(await savedFromText(t)), exported: true });
        added++;
      } catch (e) {
        failed.push(friendlyError(e).title);
      }
    }
    setMsg(texts.length === 0 ? { tone: "warn", text: "No recovery notes found in that file." } : { tone: failed.length ? "warn" : "ok", text: `Restored ${added} of ${texts.length} recovery notes.${failed.length ? " " + failed[0] : ""}` });
  }

  return (
    <section className="tool">
      <h3>Backup</h3>
      <p className="fine">An encrypted backup is protected by a password and is safe to store in the cloud. A plain backup must be kept private.</p>
      <div className="actions">
        <Button variant="ghost" disabled={!notes.length} onClick={() => { setMode(mode === "encrypt" ? "idle" : "encrypt"); setMsg(null); }}>
          Download encrypted backup
        </Button>
        <Button
          variant="quiet"
          disabled={!notes.length}
          onClick={() => {
            downloadText(`blindspot-notes-${stamp}.json`, JSON.stringify({ format: "blindspot-notes-v1", notes: notes.map((n) => n.text) }, null, 2), "application/json");
            markExported(notes.map((n) => n.commitment));
            setMsg({ tone: "ok", text: "Backup downloaded. Anyone with this file can withdraw your payments, so keep it private." });
          }}
        >
          Download plain backup
        </Button>
        <Button variant="quiet" onClick={() => file.current?.click()}>Restore</Button>
        <input
          ref={file}
          type="file"
          accept=".txt,.json,text/plain,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const text = await f.text();
            if (isEncryptedBackup(text)) {
              setPending(text);
              setMode("decrypt");
              setPw("");
              setMsg(null);
            } else await importTexts(extractNoteTexts(text));
          }}
        />
      </div>

      {mode === "encrypt" && (
        <form
          className="subform"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!hint.ok || pw !== pw2) return;
            setBusy(true);
            try {
              const out = await encryptBackup(notes.map((n) => n.text), pw);
              downloadText(`blindspot-backup-${stamp}.json`, out, "application/json");
              markExported(notes.map((n) => n.commitment));
              setMsg({ tone: "ok", text: `Encrypted backup of ${notes.length} recovery notes downloaded. It can't be opened without your password.` });
              setMode("idle");
              setPw(""); setPw2("");
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Backup password" hint={pw ? hint.text : "Choose a password you won't forget. It can't be reset."}>
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label="Confirm password" error={pw2 && pw !== pw2 ? "Passwords don't match." : undefined}>
            <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
          </Field>
          <Button variant="primary" type="submit" busy={busy} disabled={!hint.ok || pw !== pw2}>Download encrypted backup</Button>
        </form>
      )}

      {mode === "decrypt" && pending && (
        <form
          className="subform"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await importTexts(await decryptBackup(pending, pw));
              setMode("idle");
              setPending(null);
              setPw("");
            } catch (err) {
              setMsg({ tone: "warn", text: (err as Error).message });
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Backup password">
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus />
          </Field>
          <Button variant="primary" type="submit" busy={busy} disabled={!pw}>Restore</Button>
        </form>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </section>
  );
}

function CheckNote({ known }: { known: SavedNote[] }) {
  const { connection } = useConnection();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ status: NoteStatus; commitment: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const inList = useMemo(() => !!result && known.some((n) => n.commitment === result.commitment), [result, known]);

  return (
    <section className="tool">
      <h3>Check a recovery note</h3>
      <p className="fine">Paste a note to see its status. The note is checked in this browser and isn't sent anywhere.</p>
      <form
        className="subform"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(null);
          setResult(null);
          try {
            const note = await decodeNote(text);
            const snap = await fetchNoteSnapshot(connection, CONFIG.pool, [{ commitment: note.commitment, nullifierHash: note.nullifierHash }]);
            const c = toHex64(note.commitment);
            setResult({ status: noteStatus(snap.deposits.get(c), snap.isSpent(note.nullifierHash)), commitment: c });
          } catch (e2) {
            setErr(friendlyError(e2).title);
          } finally {
            setBusy(false);
          }
        }}
      >
        <textarea className="plain-area" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="blindspot-note-v1:devnet:…" spellCheck={false} autoComplete="off" />
        <div className="actions">
          <Button variant="ghost" type="submit" busy={busy} disabled={!text.trim()}>Check</Button>
          {result && !inList && (
            <Button variant="quiet" type="button" onClick={async () => { upsertNote({ ...(await savedFromText(text)), exported: true }); setText(""); }}>
              Add to my requests
            </Button>
          )}
        </div>
      </form>
      {result && (
        <div className="inline-status">
          <StatusPill note={result.status} />
          <span className="list__meta mono">{shortAddress(result.commitment, 6)}{inList ? " · already in your requests" : ""}</span>
        </div>
      )}
      {err && <Notice tone="warn">{err}</Notice>}
    </section>
  );
}
