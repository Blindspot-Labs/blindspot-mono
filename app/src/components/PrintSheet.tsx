import { useEffect } from "react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import type { SavedNote } from "../lib/notes";
import { shortAddress } from "../lib/format";

/** A paper backup of one note: rendered only for printing, then removed. */
export function PrintSheet({ note, onDone }: { note: SavedNote; onDone: () => void }) {
  useEffect(() => {
    const after = () => onDone();
    window.addEventListener("afterprint", after);
    const t = setTimeout(() => window.print(), 60);
    return () => {
      clearTimeout(t);
      window.removeEventListener("afterprint", after);
    };
  }, [onDone]);

  return createPortal(
    <div className="print-sheet">
      <div className="print-sheet__brand">Blindspot · backup</div>
      <h1>Recovery note</h1>
      <p className="print-sheet__warn">
        This note is the only way to withdraw this payment. Anyone who has it can withdraw the money. Store it like a password.
        If it's lost, the payment can't be recovered.
      </p>
      <div className="print-sheet__body">
        <QRCodeSVG value={note.text} size={200} bgColor="#ffffff" fgColor="#000000" level="M" />
        <dl>
          {note.label && (
            <>
              <dt>Label</dt>
              <dd>{note.label}</dd>
            </>
          )}
          <dt>Created</dt>
          <dd>{new Date(note.createdAt).toLocaleString()}</dd>
          <dt>Request</dt>
          <dd>{shortAddress(note.commitment, 8)}</dd>
          <dt>Network</dt>
          <dd>{note.cluster} (test funds only)</dd>
        </dl>
      </div>
      <code className="print-sheet__note">{note.text}</code>
      <p className="print-sheet__how">To withdraw: open Blindspot, choose Withdraw, then “Paste recovery note”, or scan the code above.</p>
    </div>,
    document.body
  );
}
