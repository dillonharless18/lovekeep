import type { Clock, Pause } from "../clock/ports";
import { errorNameOf } from "../logging/error-name";
import {
  decideAfterTake,
  decideRunStep,
  extendedLease,
  type HeldMessage,
  leaseAfterRejection,
  leaseOnTaking,
  LOOP_TERMS,
  type RunOutcome,
  type TakeAnswer,
} from "./core";
import { handleQueuedWork } from "./handle-queued-work";
import type { JobRunner, WorkQueueReader } from "./ports";

export type WorkLoopDeps = {
  readonly reader: WorkQueueReader;
  readonly runJob: JobRunner;
  readonly clock: Clock;
  readonly pause: Pause;
  readonly log?: (line: string) => void;
};

export const startWorkLoop = (deps: WorkLoopDeps) => {
  const { reader, runJob, clock, pause, log = (line) => console.error(line) } = deps;
  const handle = handleQueuedWork(runJob);
  const stopping = new AbortController();
  let stoppingSince: Date | undefined;

  const asking = async <Answer, Rejected>(ask: () => Promise<Answer>, rejected: Rejected): Promise<Answer | Rejected> => {
    try {
      return await ask();
    } catch (error) {
      log(`Work queue failed: ${errorNameOf(error)}`);
      return rejected;
    }
  };

  const take = () =>
    asking(
      async (): Promise<TakeAnswer> => {
        const held = await reader.takeNext(LOOP_TERMS);
        return held ? { kind: "held", held } : { kind: "nothing" };
      },
      { kind: "failed" } as const,
    );

  const run = async (held: HeldMessage, askedAt: Date) => {
    let lease = leaseOnTaking(askedAt, LOOP_TERMS);
    let outcome: RunOutcome | undefined;
    const ended = new AbortController();
    const end = (ending: RunOutcome) => {
      outcome = ending;
      ended.abort();
    };
    void handle(held.message).then(
      () => end({ kind: "succeeded" }),
      (error: unknown) => end({ kind: "failed", errorName: errorNameOf(error) }),
    );

    for (;;) {
      const now = clock.now();
      const step = decideRunStep({ lease, outcome, stoppingSince, terms: LOOP_TERMS, now });
      if (step.kind === "leave") return log(step.line);
      if (step.kind === "finish") return asking(() => reader.finish(held), undefined);
      if (step.kind === "wait") await pause(step.ms, stoppingSince ? ended.signal : AbortSignal.any([ended.signal, stopping.signal]));
      if (step.kind === "extend") {
        const isExtended = await asking(() => reader.keepHolding(held, LOOP_TERMS.leaseSeconds).then(() => true), false);
        lease = isExtended ? extendedLease(lease, now, LOOP_TERMS) : leaseAfterRejection(lease, clock.now());
      }
    }
  };

  const readUntilStopped = async () => {
    let failuresInARow = 0;
    while (!stopping.signal.aborted) {
      const askedAt = clock.now();
      const answer = await take();
      failuresInARow = answer.kind === "failed" ? failuresInARow + 1 : 0;
      const next = decideAfterTake({ answer, failuresInARow, isStopping: stopping.signal.aborted });
      if (next.kind === "run") await run(next.held, askedAt);
      if (next.kind === "let-go") await asking(() => reader.letGo(next.held), undefined);
      if (next.kind === "back-off") await pause(next.ms, stopping.signal);
    }
  };

  const reading = readUntilStopped();

  return async () => {
    stoppingSince ??= clock.now();
    stopping.abort();
    await reading;
  };
};
