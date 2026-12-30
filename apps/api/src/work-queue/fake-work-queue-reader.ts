import type { Clock, Pause } from "../clock/ports";
import type { HeldMessage } from "./core";
import type { WorkQueueReader } from "./ports";

type Queued = { readonly message: unknown; readonly takes: number; readonly receipt: string; readonly hiddenUntil: number };

const A_SECOND = 1_000;
const POLL_MS = A_SECOND;

export const makeFakeWorkQueueReader = (time: Clock & { readonly pause: Pause }, { takesAllowed }: { readonly takesAllowed: number }) => {
  let broken: readonly (keyof WorkQueueReader)[] = [];
  let queued: readonly Queued[] = [];
  let deadLetters: readonly unknown[] = [];
  let receipts = 0;
  let secondsLate = 0;

  const nowMs = () => time.now().getTime();
  const isWaiting = ({ hiddenUntil }: Queued) => hiddenUntil <= nowMs();
  const isSpent = (entry: Queued) => isWaiting(entry) && entry.takes >= takesAllowed;

  const setSpentAside = () => {
    deadLetters = [...deadLetters, ...queued.filter(isSpent).map(({ message }) => message)];
    queued = queued.filter((entry) => !isSpent(entry));
  };

  const refuse = (error: Error) => time.pause(A_SECOND).then(() => Promise.reject(error));
  const refuseIfBroken = async (operation: keyof WorkQueueReader) => {
    if (broken.includes(operation)) await refuse(new RangeError(`${operation} is broken`));
  };

  const hide = async (operation: keyof WorkQueueReader, { receipt }: HeldMessage, leaseSeconds: number) => {
    await refuseIfBroken(operation);
    if (!queued.some((entry) => entry.receipt === receipt && !isWaiting(entry))) await refuse(new Error("The message isn't held"));
    const hiddenUntil = nowMs() + leaseSeconds * A_SECOND;
    queued = queued.map((entry) => (entry.receipt === receipt ? { ...entry, hiddenUntil } : entry));
  };

  const answerLate = async () => {
    if (secondsLate > 0) await time.pause(secondsLate * A_SECOND);
  };

  const nextWaiting = async (waitSeconds: number) => {
    const waitEnds = nowMs() + waitSeconds * A_SECOND;
    for (;;) {
      setSpentAside();
      const next = queued.find(isWaiting);
      if (next || nowMs() >= waitEnds) return next;
      await time.pause(Math.min(POLL_MS, waitEnds - nowMs()));
    }
  };

  const reader: WorkQueueReader = {
    takeNext: async ({ leaseSeconds, waitSeconds }) => {
      await refuseIfBroken("takeNext");
      const next = await nextWaiting(waitSeconds);
      if (!next) return undefined;
      receipts += 1;
      const taken = { ...next, takes: next.takes + 1, receipt: `receipt-${receipts}`, hiddenUntil: nowMs() + leaseSeconds * A_SECOND };
      queued = queued.map((entry) => (entry === next ? taken : entry));
      await answerLate();
      return { message: taken.message, receipt: taken.receipt };
    },
    finish: async ({ receipt }) => {
      await refuseIfBroken("finish");
      queued = queued.filter((entry) => entry.receipt !== receipt);
    },
    keepHolding: async (held, leaseSeconds) => {
      await hide("keepHolding", held, leaseSeconds);
      await answerLate();
    },
    letGo: async (held) => hide("letGo", held, 0),
  };

  const put = (message: unknown) => {
    queued = [...queued, { message, takes: 0, receipt: "", hiddenUntil: nowMs() }];
  };

  return {
    ...reader,
    put,
    unfinished: () => queued.map(({ message }) => message),
    deadLetters: () => deadLetters,
    answersLate: (seconds: number) => {
      secondsLate = seconds;
    },
    breaks: (...operations: readonly (keyof WorkQueueReader)[]) => {
      broken = operations;
    },
  };
};
