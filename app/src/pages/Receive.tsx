import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button, CopyButton, ErrorNote, Field, Notice, Panel, StatusPill } from "../components/ui";
import { PrintSheet } from "../components/PrintSheet";
import { TOKEN_SYMBOL } from "../config";
import { navigate } from "../hooks/useHashRoute";
import { downloadText, noteFileText } from "../lib/download";
import { friendlyError, type Friendly } from "../lib/errors";
import { formatUnits, shortAddress } from "../lib/format";
import { paymentLink } from "../lib/link";
import { createSavedNote, type SavedNote } from "../lib/notes";
import { markBackedUp, markExported, storageIsFailing, updateNote, upsertNote } from "../lib/noteStore";
import { useChain } from "../state/ChainContext";
import { useNotes } from "../state/NotesContext";
import { usePagePhase } from "../scene/EyeContext";
import { requestPhase } from "../lib/eyeState";

type Stage = { kind: "start" } | { kind: "save"; note: SavedNote } | { kind: "share"; note: SavedNote };

export function Receive({ resume }: { resume?: string }) {
  const { pool, decimals } = useChain();
  const { notes, statuses } = useNotes();
  const [stage, setStage] = useState<Stage>({ kind: "start" });
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Friendly | null>(null);

  // Deep link from the Notes page: #/receive/<commitment> resumes the save or share step.
  useEffect(() => {
    if (!resume) return;
    const n = notes.find((x) => x.commitment === resume);
    if (n) setStage(n.backedUp ? { kind: "share", note: n } : { kind: "save", note: n });
  }, [resume, notes]);

  const amount = pool ? `${formatUnits(pool.depositAmount, decimals)} ${TOKEN_SYMBOL}` : "the pool amount";
  const latest = notes.filter((n) => !n.archived).slice(0, 3);

  async function create() {
    setBusy(true);
    setErr(null);
    try {
      const note = await createSavedNote();
      const withLabel = label.trim() ? { ...note, label: label.trim().slice(0, 60) } : note;
      upsertNote(withLabel); // kept at once, so a refresh during the save step loses nothing
      setStage({ kind: "save", note: withLabel });
      setLabel("");
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (stage.kind === "save") return <SaveNote note={stage.note} onDone={() => setStage({ kind: "share", note: stage.note })} />;
  if (stage.kind === "share") return <ShareLink note={stage.note} amount={amount} onBack={() => { setStage({ kind: "start" }); navigate("/receive"); }} />;

  return (
    <Panel eyebrow="Receive" title="Request a payment">
      <p className="lede">
        You'll get a link to send to the payer. They pay {amount}; you withdraw it later to any wallet.
      </p>
      <Field label="Label (optional)" hint="Only you see this. It stays on this device.">
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Rent from Sam" maxLength={60} autoComplete="off" />
      </Field>
      <Button variant="primary" busy={busy} onClick={create}>
        Create payment request
      </Button>
      {err && <ErrorNote error={err} />}
      {storageIsFailing() && <Notice tone="warn">This browser isn't saving data. Download your recovery note right after creating a request.</Notice>}

      {latest.length > 0 && (
        <>
          <div className="section-head">
            <h2>Latest requests</h2>
            <a className="link small" href="#/notes">View all</a>
          </div>
          <ul className="list">
            {latest.map((n) => {
              const s = statuses.get(n.commitment);
              return (
                <li key={n.commitment} className="list__row">
                  <div>
                    <div className="list__title">{n.label || shortAddress(n.commitment, 6)}</div>
                    <div className="list__meta">{new Date(n.createdAt).toLocaleString()}</div>
                  </div>
                  {s ? <StatusPill note={s} /> : <span className="list__meta">Checking…</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Panel>
  );
}

function SaveNote({ note, onDone }: { note: SavedNote; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [check, setCheck] = useState("");
  const [ack, setAck] = useState(false);
  const [torn, setTorn] = useState(false);
  const [printing, setPrinting] = useState(false);
  const tail = note.text.slice(-6);
  const verified = check.trim().toLowerCase() === tail.toLowerCase();

  return (
    <Panel eyebrow="Step 1 of 2" title="Save your recovery note">
      <p className="lede">
        This note is the only way to withdraw this payment. <strong>If you lose it, the money can't be recovered, by you or by us.</strong>{" "}
        Anyone who has it can withdraw the money, so store it like a password.
      </p>
      <div className={`stub${torn ? " stub--torn" : ""}`}>
        <div className="stub__head">
          <span>Recovery note{note.label ? ` · ${note.label}` : ""}</span>
          <span>{shortAddress(note.commitment, 4)}</span>
        </div>
        <code className="stub__text">{note.text}</code>
      </div>
      <div className="actions">
        <CopyButton text={note.text} label="Copy" onCopied={() => setSaved(true)} />
        <Button
          variant="quiet"
          onClick={() => {
            downloadText(`blindspot-note-${note.commitment.slice(0, 8)}.txt`, noteFileText(note.text));
            markExported([note.commitment]);
            setSaved(true);
          }}
        >
          Download
        </Button>
        <Button variant="quiet" onClick={() => { setPrinting(true); setSaved(true); }}>
          Print
        </Button>
      </div>
      <Field
        label="Confirm you saved it"
        hint={verified ? undefined : "Type the last 6 characters from your copy."}
        error={check.length >= 6 && !verified ? "That doesn't match. Check the copy you saved." : undefined}
      >
        <span className="inputwrap">
          <input value={check} onChange={(e) => setCheck(e.target.value)} placeholder="last 6 characters" maxLength={12} autoComplete="off" spellCheck={false} disabled={!saved} aria-invalid={check.length >= 6 && !verified} />
          {verified && (
            <span className="inputwrap__ok" role="img" aria-label="Matches">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5l2.5 2.5L12 5.5" /></svg>
            </span>
          )}
        </span>
      </Field>
      <label className="check">
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
        <span>I've stored this note somewhere safe, and I understand it can't be recovered if lost.</span>
      </label>
      <Button
        variant="primary"
        disabled={!ack || !saved || !verified}
        onClick={() => {
          markBackedUp(note.commitment);
          setTorn(true);
          setTimeout(onDone, 450);
        }}
      >
        Continue
      </Button>
      {!saved && <p className="fine">Copy, download or print the note to continue.</p>}
      {printing && <PrintSheet note={note} onDone={() => setPrinting(false)} />}
    </Panel>
  );
}

function ShareLink({ note, amount, onBack }: { note: SavedNote; amount: string; onBack: () => void }) {
  const link = paymentLink(note.commitment);
  const { statuses } = useNotes();
  const s = statuses.get(note.commitment);
  usePagePhase(requestPhase(s));
  const [label, setLabel] = useState(note.label ?? "");
  const canNotify = typeof Notification !== "undefined";
  const [perm, setPerm] = useState(canNotify ? Notification.permission : "denied");
  return (
    <Panel eyebrow="Step 2 of 2" title="Share your payment link">
      <p className="lede">Send this link to the person paying you. It's for one payment of {amount}.</p>
      <div className="share">
        <div className="qr">
          <QRCodeSVG value={link} size={156} bgColor="transparent" fgColor="#16150F" level="M" />
        </div>
        <div className="share__side">
          {s && <StatusPill note={s} />}
          <p className="fine">The link doesn't contain your recovery note, so it's safe to send. Anyone who has it can pay you.</p>
          {canNotify && perm !== "granted" && perm !== "denied" && (
            <Button variant="quiet" onClick={async () => setPerm(await Notification.requestPermission())}>
              Notify me when it's paid
            </Button>
          )}
          {perm === "granted" && <span className="list__meta">You'll get a browser notification when it's paid.</span>}
        </div>
      </div>
      <div className="linkbox">
        <code className="mono">{link}</code>
        <CopyButton text={link} label="Copy link" toastTitle="Payment link copied" />
      </div>
      {typeof navigator.share === "function" && (
        <Button variant="ghost" className="self-start" onClick={() => navigator.share({ title: "Payment request", text: `Pay me ${amount} privately`, url: link }).catch(() => undefined)}>
          Share link
        </Button>
      )}
      <Field label="Label (optional)" hint="Only you see this.">
        <input value={label} onChange={(e) => setLabel(e.target.value)} onBlur={() => updateNote(note.commitment, { label: label.trim().slice(0, 60) || undefined })} placeholder="Add a label" maxLength={60} />
      </Field>
      <div className="actions">
        <Button variant="ghost" onClick={onBack}>Create another request</Button>
        <Button variant="quiet" onClick={() => navigate("/notes")}>View all requests</Button>
      </div>
    </Panel>
  );
}
