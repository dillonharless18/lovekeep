export type HeldMessage = { readonly message: unknown; readonly receipt: string };

export type LoopTerms = {
  readonly leaseSeconds: number;
  readonly waitSeconds: number;
  readonly longestRunMs: number;
  readonly stopWithinMs: number;
};

const A_SECOND = 1_000;
const A_MINUTE = 60 * A_SECOND;
const LONGEST_BACK_OFF_MS = A_MINUTE;

export const LOOP_TERMS: LoopTerms = {
  leaseSeconds: 300,
  waitSeconds: 10,
  longestRunMs: 60 * A_MINUTE,
  stopWithinMs: 15 * A_SECOND,
};

export type TakeAnswer =
  | { readonly kind: "held"; readonly held: HeldMessage }
  | { readonly kind: "nothing" }
  | { readonly kind: "failed" };

export const failuresAfter = (answer: TakeAnswer, failuresInARow: number) => (answer.kind === "failed" ? failuresInARow + 1 : 0);

export type AfterTake =
  | { readonly kind: "run" | "let-go"; readonly held: HeldMessage }
  | { readonly kind: "ask-again" }
  | { readonly kind: "back-off"; readonly ms: number };

export const decideAfterTake = (input: {
  readonly answer: TakeAnswer;
  readonly failuresInARow: number;
  readonly isStopping: boolean;
}): AfterTake => {
  const { answer, failuresInARow, isStopping } = input;
  if (answer.kind === "nothing") return { kind: "ask-again" };
  if (answer.kind === "failed") return { kind: "back-off", ms: Math.min(A_SECOND * 2 ** (failuresInARow - 1), LONGEST_BACK_OFF_MS) };
  return { kind: isStopping ? "let-go" : "run", held: answer.held };
};

export type Lease = { readonly messageAskedAt: Date; readonly until: Date; readonly extendAt: Date };

const later = (time: Date, ms: number) => new Date(time.getTime() + ms);
const between = (from: Date, to: Date) => to.getTime() - from.getTime();

const extendedLease = ({ messageAskedAt }: Pick<Lease, "messageAskedAt">, from: Date, { leaseSeconds }: LoopTerms): Lease => {
  const leaseMs = leaseSeconds * A_SECOND;
  return { messageAskedAt, until: later(from, leaseMs), extendAt: later(from, leaseMs / 2) };
};

export const leaseOnTaking = (askedAt: Date, terms: LoopTerms) => extendedLease({ messageAskedAt: askedAt }, askedAt, terms);

const leaseAfterRejection = (lease: Lease, now: Date): Lease => ({
  ...lease,
  extendAt: later(now, Math.max(A_SECOND, between(now, lease.until) / 2)),
});

export const leaseAfterAsking = (input: {
  readonly lease: Lease;
  readonly isExtended: boolean;
  readonly askedAt: Date;
  readonly now: Date;
  readonly terms: LoopTerms;
}): Lease => (input.isExtended ? extendedLease(input.lease, input.askedAt, input.terms) : leaseAfterRejection(input.lease, input.now));

export type RunOutcome = { readonly kind: "succeeded" } | { readonly kind: "failed"; readonly errorName: string };

export type RunState = {
  readonly lease: Lease;
  readonly outcome: RunOutcome | undefined;
  readonly stoppingSince: Date | undefined;
  readonly terms: LoopTerms;
  readonly now: Date;
};

export type RunStep =
  | { readonly kind: "wait"; readonly ms: number }
  | { readonly kind: "extend" }
  | { readonly kind: "finish" }
  | { readonly kind: "leave"; readonly line: string };

export const decideRunStep = ({ lease, outcome, stoppingSince, terms, now }: RunState): RunStep => {
  const hasLease = now < lease.until;
  if (outcome?.kind === "failed") return { kind: "leave", line: `Job failed: ${outcome.errorName}` };
  if (outcome) return hasLease ? { kind: "finish" } : { kind: "leave", line: "Job done after its lease ran out" };

  const longestRunEnds = later(lease.messageAskedAt, terms.longestRunMs);
  if (now >= longestRunEnds) return { kind: "leave", line: "Job left: it ran too long" };
  const stopEnds = stoppingSince ? later(stoppingSince, terms.stopWithinMs) : longestRunEnds;
  if (now >= stopEnds) return { kind: "leave", line: "Job left unfinished to stop" };

  if (hasLease && now >= lease.extendAt) return { kind: "extend" };
  const wakings = [longestRunEnds, stopEnds, ...(hasLease ? [lease.extendAt, lease.until] : [])];
  return { kind: "wait", ms: Math.min(...wakings.map((waking) => between(now, waking))) };
};
