import type { Clock, Pause } from "../clock/ports";
import { errorNameOf } from "../logging/error-name";
import {
  decideAfterTake,
  decideRunStep,
  DEFAULT_LOOP_TERMS,
  extendedLease,
  leaseAfterRejection,
  leaseOnTaking,
  type LoopTerms,
  type RunOutcome,
  type TakeAnswer,
} from "./core";
import { handleQueuedWork } from "./handle-queued-work";
import type { HeldMessage, JobRunner, WorkQueueReader } from "./ports";

export type WorkLoopDeps = {
  readonly reader: WorkQueueReader;
  readonly runJob: JobRunner;
  readonly clock: Clock;
  readonly pause: Pause;
  readonly log?: (line: string) => void;
};

export const startWorkLoop = (deps: WorkLoopDeps, terms: LoopTerms = DEFAULT_LOOP_TERMS) => {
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
        const held = await reader.takeNext(terms);
        return held ? { kind: "held", held } : { kind: "nothing" };
      },
      { kind: "failed" } as const,
    );

  const extend = async (held: HeldMessage) => {
    await reader.keepHolding(held, terms.leaseSeconds);
    return true;
  };

  const run = async (held: HeldMessage) => {
    let lease = leaseOnTaking(clock.now(), terms);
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
      const step = decideRunStep({ lease, outcome, stoppingSince, terms, now });
      if (step.kind === "leave") return log(step.line);
      if (step.kind === "finish") return asking(() => reader.finish(held), undefined);
      if (step.kind === "wait") await pause(step.ms, stoppingSince ? ended.signal : AbortSignal.any([ended.signal, stopping.signal]));
      if (step.kind === "extend") {
        const isExtended = await asking(() => extend(held), false);
        lease = isExtended ? extendedLease(lease, now, terms) : leaseAfterRejection(lease, clock.now());
      }
    }
  };

  const readUntilStopped = async () => {
    let failuresInARow = 0;
    while (!stopping.signal.aborted) {
      const answer = await take();
      failuresInARow = answer.kind === "failed" ? failuresInARow + 1 : 0;
      const next = decideAfterTake({ answer, failuresInARow, isStopping: stopping.signal.aborted });
      if (next.kind === "run") await run(next.held);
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
