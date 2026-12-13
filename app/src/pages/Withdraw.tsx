import { useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { withdrawComputeBudgetIx, withdrawIx, isKnownRoot, type Note } from "@blindspot/sdk";
import { Amount, Button, CopyButton, ErrorNote, ExplorerLink, Field, Notice, Panel, Row, Steps, type StepState } from "../components/ui";
import { PrivacyMeter } from "../components/PrivacyMeter";
import { useToast } from "../components/Toast";
import { CONFIG, TOKEN_SYMBOL } from "../config";
import { checkDestination, checkDestinationFormat, type DestinationCheck } from "../lib/address";
import { fetchApprovedLeaves, fetchNoteSnapshot, noteStatus } from "../lib/chain";
import { UserError, friendlyError, programErrorNameOf, type Friendly } from "../lib/errors";
import { formatUnits, shortAddress, toHex64 } from "../lib/format";
import { decodeNote } from "../lib/notes";
import { prefetchProvingFiles, proveInWorker } from "../lib/proverClient";
import { onProvingProgress, type DownloadProgress } from "../lib/provingFiles";
import { getRelayerQuote, relayerMode, submitToRelayer, type RelayerQuote } from "../lib/relayer";
import { sendWithWallet, waitForConfirmation } from "../lib/tx";
import { useChain } from "../state/ChainContext";
import { useNotes } from "../state/NotesContext";
import { useScene } from "../scene/SceneContext";

// PRD 6.6 step names.
const STEP_LABELS = ["Reading the approved set", "Building proof", "Submitting to relayer", "Confirming"] as const;
const mb = (n: number) => (n / 1048576).toFixed(1);

interface Result {
  signature: string;
  received: bigint;
  destination: string;
  mock: boolean;
  crowd: number;
}

export function Withdraw({ preselect }: { preselect?: string }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { pool, decimals, vault, refreshPool } = useChain();
  const { notes, statuses, snapshot, refresh: refreshNotes } = useNotes();
  const ready = notes.filter((n) => statuses.get(n.commitment) === "ready");

  const [source, setSource] = useState<"saved" | "paste">("saved");
  const [picked, setPicked] = useState<string>(preselect ?? "");
  const [pasted, setPasted] = useState("");
  const [dest, setDest] = useState("");
  const [check, setCheck] = useState<DestinationCheck | null>(null);
  const [ack, setAck] = useState(false);
  const [quote, setQuote] = useState<RelayerQuote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [steps, setSteps] = useState<StepState[] | null>(null);
  const scene = useScene();
  const [proofMs, setProofMs] = useState<number | null>(null);
  const [err, setErr] = useState<Friendly | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [retryNote, setRetryNote] = useState<string | null>(null);
  const [download, setDownload] = useState<DownloadProgress | null>(null);
  const toast = useToast();
  useEffect(() => onProvingProgress(setDownload), []);

  useEffect(() => {
    prefetchProvingFiles();
    return () => scene.setMode("idle");
  }, [scene]);
  useEffect(() => {
    if (!picked && ready.length) setPicked(preselect && ready.some((n) => n.commitment === preselect) ? preselect : ready[0].commitment);
  }, [ready, picked, preselect]);

  // Relayer quote first: its address and fee are bound into the proof (PRD 7).
  useEffect(() => {
    // Keeps retrying while the relayer is unreachable, so starting it after the page loads still works.
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      getRelayerQuote(wallet.publicKey)
        .then((q) => {
          if (cancelled) return;
          setQuote(q);
          setQuoteErr(null);
        })
        .catch((e) => {
          if (cancelled) return;
          setQuoteErr(friendlyError(e).title);
          timer = setTimeout(load, 5000);
        });
    setQuoteErr(null);
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wallet.publicKey]);

  // Destination checks: format at once, chain checks after a short pause.
  useEffect(() => {
    setAck(false);
    if (!dest.trim()) {
      setCheck(null);
      return;
    }
    const quick = checkDestinationFormat(dest, { vault, relayer: quote?.address });
    setCheck(quick);
    if (!quick.ok) return;
    const t = setTimeout(() => {
      checkDestination(connection, dest, { vault, relayer: quote?.address, connectedWallet: wallet.publicKey })
        .then(setCheck)
        .catch(() => undefined);
    }, 400);
    return () => clearTimeout(t);
  }, [dest, connection, vault, quote, wallet.publicKey]);

  const feeTooHigh = !!(quote && pool && quote.fee > pool.maxRelayerFee);
  const receive = quote && pool ? pool.depositAmount - quote.fee : null;
  const noteText = source === "saved" ? notes.find((n) => n.commitment === picked)?.text ?? "" : pasted;
  const busy = !!steps && !result && !err;
  const canGo = !!noteText && !!check?.ok && (!check.warnings.length || ack) && !!quote && !feeTooHigh && !!pool && !busy;
  const set = pool?.nextLeafIndex ?? 0;
  const pickedDeposit = source === "saved" ? snapshot?.deposits.get(picked) : undefined;
  const after = pickedDeposit && pickedDeposit.status === "approved" ? Math.max(0, set - pickedDeposit.leafIndex - 1) : null;

  const stepView = useMemo(() => {
    if (!steps) return null;
    const proofDetail =
      steps[1] === "active" && download
        ? `Downloading proving files${download.total ? ` ${mb(download.loaded)} of ${mb(download.total)} MB` : ` ${mb(download.loaded)} MB`} (first time only)`
        : steps[1] === "active"
          ? retryNote ?? "Runs on this device. Your recovery note never leaves it."
          : steps[1] === "done" && proofMs
            ? `Done in ${(proofMs / 1000).toFixed(1)}s on this device`
            : undefined;
    const progress = steps[1] === "active" && download?.total ? download.loaded / download.total : undefined;
    return STEP_LABELS.map((label, i) => ({ label, state: steps[i], detail: i === 1 ? proofDetail : undefined, progress: i === 1 ? progress : undefined }));
  }, [steps, proofMs, download, retryNote]);

  function mark(i: number, s: StepState) {
    setSteps((prev) => {
      const next = [...(prev ?? ["idle", "idle", "idle", "idle"])] as StepState[];
      next[i] = s;
      return next;
    });
  }

  async function withdraw() {
    if (!pool || !quote || !check?.ok) return;
    setErr(null);
    setResult(null);
    setProofMs(null);
    setRetryNote(null);
    setSteps(["idle", "idle", "idle", "idle"]);
    let current = 0;
    try {
      const note: Note = await decodeNote(noteText);
      // Cheap checks first, using the bulk reads (no per-note queries).
      const snap = await fetchNoteSnapshot(connection, CONFIG.pool, [{ commitment: note.commitment, nullifierHash: note.nullifierHash }]);
      const s = noteStatus(snap.deposits.get(toHex64(note.commitment)), snap.isSpent(note.nullifierHash));
      if (s === "withdrawn") throw new UserError("This note was already withdrawn.");
      if (s === "waiting") throw new UserError("Nobody has paid this request yet.");
      if (s === "pending") throw new UserError("This payment is still being screened. Try again once it's approved.");
      if (s === "rejected") throw new UserError("This payment did not go through, so there is nothing to withdraw.");

      for (let attempt = 0; attempt < 2; attempt++) {
        current = 0;
        mark(0, "active");
        const { leaves, pool: fresh } = await fetchApprovedLeaves(connection, CONFIG.pool);
        mark(0, "done");

        current = 1;
        mark(1, "active");
        scene.setMode("proving");
        const proof = await proveInWorker({ nullifier: note.nullifier, secret: note.secret, leaves, recipient: check.address.toBytes(), relayer: quote.address.toBytes(), fee: quote.fee });
        setProofMs(proof.ms);
        if (!isKnownRoot(fresh, proof.root)) {
          if (attempt === 0) {
            setRetryNote("The pool changed while we were building your proof. Retrying.");
            continue;
          }
          throw new Error("The approved set changed while building the proof.");
        }
        mark(1, "done");
        scene.setMode("idle");

        current = 2;
        mark(2, "active");
        let signature: string;
        try {
          if (relayerMode === "self") {
            if (!wallet.publicKey) throw new UserError("Connect a wallet to act as the relayer.");
            signature = await sendWithWallet(connection, wallet, [
              withdrawComputeBudgetIx(),
              withdrawIx({ relayer: wallet.publicKey, pool: CONFIG.pool, mint: CONFIG.mint, recipient: check.address, proof: { proofA: proof.proofA, proofB: proof.proofB, proofC: proof.proofC }, root: proof.root, nullifierHash: proof.nullifierHash, fee: quote.fee }),
            ]);
          } else {
            signature = await submitToRelayer({ proofA: proof.proofA, proofB: proof.proofB, proofC: proof.proofC, root: proof.root, nullifierHash: proof.nullifierHash, recipient: check.address, fee: quote.fee });
          }
        } catch (e) {
          // PRD 8: a root older than the last 30 approvals fails; rebuild once against the newest set.
          if (attempt === 0 && programErrorNameOf(e) === "UnknownRoot") {
            mark(2, "idle");
            setRetryNote("The pool changed while we were building your proof. Retrying.");
            continue;
          }
          throw e;
        }
        mark(2, "done");

        current = 3;
        mark(3, "active");
        if (relayerMode === "http") await waitForConfirmation(connection, signature);
        mark(3, "done");

        scene.setMode("celebrate");
        scene.depart(`To ${shortAddress(check.address.toBase58(), 4)} · ${formatUnits(pool.depositAmount - quote.fee, decimals)} ${TOKEN_SYMBOL}`, true);
        setResult({ signature, received: pool.depositAmount - quote.fee, destination: check.address.toBase58(), mock: relayerMode === "mock", crowd: fresh.nextLeafIndex });
        toast(relayerMode === "mock" ? "Test run complete" : "Withdrawal complete", { body: `${formatUnits(pool.depositAmount - quote.fee, decimals)} ${TOKEN_SYMBOL} to ${shortAddress(check.address.toBase58(), 4)}` });
        void refreshNotes();
        void refreshPool();
        return;
      }
    } catch (e) {
      scene.setMode("idle");
      mark(current, "error");
      setErr(friendlyError(e));
    }
  }

  if (result) {
    return (
      <Panel eyebrow="Withdraw" title={result.mock ? "Test run complete" : "Withdrawal complete"}>
        <div className="receipt">
          <div className="receipt__check" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </div>
          <Amount value={result.received} decimals={decimals} />
          <div className="receipt__sub">received, hidden among {result.crowd} payments</div>
          <div className="receipt__rows">
            <Row label="To"><ExplorerLink kind="address" id={result.destination} /></Row>
            {!result.mock && (
              <Row label="Transaction">
                <span className="inline-actions"><ExplorerLink kind="tx" id={result.signature} /><CopyButton text={result.signature} label="Copy" /></span>
              </Row>
            )}
            <Row label="Relayer fee">{quote ? `${formatUnits(quote.fee, decimals)} ${TOKEN_SYMBOL}` : "…"}</Row>
          </div>
        </div>
        {result.mock && <Notice tone="warn">Test mode: nothing was sent on-chain. Set VITE_RELAYER_URL to a relayer, or to "self", to withdraw for real.</Notice>}
        <p className="fine">
          On the explorer, this withdrawal shows the relayer and the destination wallet. Nothing in it points to the original payment.
          To keep it private, fund this wallet's SOL from a source that isn't linked to you.
        </p>
        <div className="actions">
          <Button variant="primary" onClick={() => { setResult(null); setSteps(null); setDest(""); setPicked(""); }}>Withdraw another</Button>
          <Button variant="ghost" onClick={() => (window.location.hash = "#/notes")}>Your requests</Button>
        </div>
      </Panel>
    );
  }

  return (
    <Panel eyebrow="Withdraw" title="Withdraw a payment">
      <div className="seg" role="tablist">
        <button className={source === "saved" ? "is-on" : ""} onClick={() => setSource("saved")} disabled={busy}>My requests</button>
        <button className={source === "paste" ? "is-on" : ""} onClick={() => setSource("paste")} disabled={busy}>Paste recovery note</button>
      </div>
      {source === "saved" ? (
        ready.length ? (
          <Field label="Payment">
            <select value={picked} onChange={(e) => setPicked(e.target.value)} disabled={busy}>
              {ready.map((n) => (
                <option key={n.commitment} value={n.commitment}>
                  {n.label ? `${n.label} · ` : ""}{shortAddress(n.commitment, 4)} · {new Date(n.createdAt).toLocaleDateString()}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div className="empty-state">
            <div className="empty-state__title">Nothing ready to withdraw yet</div>
            <p>A request becomes ready once its payment passes screening. You can also paste a recovery note.</p>
            <div className="actions">
              <Button variant="quiet" onClick={() => setSource("paste")}>Paste a note</Button>
              <Button variant="quiet" onClick={() => (window.location.hash = "#/notes")}>See your requests</Button>
            </div>
          </div>
        )
      ) : (
        <Field label="Recovery note" hint="It stays in this browser. Only a proof is sent.">
          <textarea rows={3} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="blindspot-note-v1:devnet:…" spellCheck={false} autoComplete="off" disabled={busy} />
        </Field>
      )}

      <Field
        label="Destination wallet"
        error={check && !check.ok ? check.error : undefined}
        hint="For the most privacy, use a new wallet that has never been linked to you."
      >
        <input value={dest} onChange={(e) => setDest(e.target.value)} placeholder="Solana wallet address" spellCheck={false} autoComplete="off" disabled={busy} />
      </Field>
      {check?.ok && check.warnings.length > 0 && (
        <div className="note note--warn">
          {check.warnings.map((w) => (
            <div key={w}>{w}</div>
          ))}
          <label className="check">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            <span>I understand. Use this wallet anyway.</span>
          </label>
        </div>
      )}

      <div className="quote">
        <Row label="Relayer fee">{quote ? `${formatUnits(quote.fee, decimals)} ${TOKEN_SYMBOL}` : quoteErr ?? "Loading…"}</Row>
        <Row label="You'll receive">{receive !== null ? <strong>{formatUnits(receive, decimals)} {TOKEN_SYMBOL}</strong> : "…"}</Row>
        {relayerMode !== "http" && <Row label="Relayer">{relayerMode === "self" ? "Your connected wallet (test mode)" : "Test mode (nothing is sent)"}</Row>}
      </div>
      {feeTooHigh && <Notice tone="warn">The relayer fee is above the pool's limit. Refresh and try again.</Notice>}
      {pool && <PrivacyMeter size={set} since={after} />}

      {stepView && <Steps steps={stepView} />}
      {err && <ErrorNote error={err} onRetry={withdraw} />}
      <Button variant="primary" busy={busy} disabled={!canGo} onClick={withdraw}>
        {receive !== null ? `Withdraw ${formatUnits(receive, decimals)} ${TOKEN_SYMBOL}` : "Withdraw"}
      </Button>
      <p className="fine">The proof is generated on this device in a few seconds. A relayer submits the transaction, so the destination wallet needs no SOL. The relayer can see your IP address, but never your recovery note.</p>
    </Panel>
  );
}
