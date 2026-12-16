/**
 * What the bird eye is doing, derived from real payment and withdrawal state.
 * Pure functions, so the mapping is tested without a canvas.
 */

/**
 * watch:   open, following the cursor.
 * fly:     the eye has dissolved into the flock; your payment flies with it.
 * scan:    reading the approved set; the eye sweeps from side to side.
 * focus:   building the proof; the eye narrows.
 * release: your payment leaves the flock (submitting and confirming the withdrawal).
 * closed:  withdrawn; the eye closes and stays closed.
 * worried: something went wrong (declined payment, failed withdrawal).
 */
export type EyePhase = "watch" | "fly" | "scan" | "focus" | "release" | "closed" | "worried";

export type NoteStatusLike = "waiting" | "pending" | "ready" | "withdrawn" | "rejected";
export type DepositStatusLike = "pending" | "approved" | "declined" | "refunded";
export type StepStateLike = "idle" | "active" | "done" | "error";

/** Withdraw page: the four proof steps, then the result or an error. */
export function withdrawPhase(steps: readonly StepStateLike[] | null, done: boolean, failed: boolean): EyePhase {
  if (done) return "closed";
  if (failed) return "worried";
  if (!steps) return "watch";
  if (steps[2] === "active" || steps[3] === "active" || steps[2] === "done") return "release";
  if (steps[1] === "active") return "focus";
  if (steps[0] === "active" || steps[0] === "done") return "scan";
  return "watch";
}

/** Payer's page: once their deposit exists it flies with the flock; a decline brings it back. */
export function payPhase(paidByMe: boolean, status: DepositStatusLike | null | undefined): EyePhase {
  if (!paidByMe || !status) return "watch";
  if (status === "declined" || status === "refunded") return "worried";
  return "fly";
}

/** A request whose link has been created: it flies from the moment the link exists until it is withdrawn. */
export function requestPhase(status: NoteStatusLike | undefined): EyePhase {
  if (status === "withdrawn") return "closed";
  if (status === "rejected") return "worried";
  return "fly";
}

/** The requests list: the flock flies while any payment to you is on its way or waiting in the pool. */
export function requestsPhase(statuses: Iterable<NoteStatusLike>): EyePhase {
  for (const s of statuses) if (s === "pending" || s === "ready") return "fly";
  return "watch";
}

/** One line for the pool card, in plain words. */
export function phaseLabel(phase: EyePhase): string {
  switch (phase) {
    case "watch":
      return "Watching the chain";
    case "fly":
      return "Your payment is in the flock";
    case "scan":
      return "Finding your bird";
    case "focus":
      return "Building your proof";
    case "release":
      return "Leaving the flock";
    case "closed":
      return "Eye closed";
    case "worried":
      return "Needs your attention";
  }
}
