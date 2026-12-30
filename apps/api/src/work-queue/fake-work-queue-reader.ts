import type { Clock } from "../clock/ports";
import { Job } from "./job";
import type { HeldMessage, WorkQueue, WorkQueueReader } from "./ports";

type Queued = { readonly message: unknown; readonly takes: number; readonly receipt: string; readonly hiddenUntil: number };

const A_SECOND = 1_000;

export const makeFakeWorkQueueReader = (clock: Pick<Clock, "now">, { takesAllowed }: { readonly takesAllowed: number }) => {
  let queued: readonly Queued[] = [];
  let deadLetters: readonly unknown[] = [];
  let receipts = 0;

  const nowMs = () => clock.now().getTime();
  const isWaiting = ({ hiddenUntil }: Queued) => hiddenUntil <= nowMs();
  const isSpent = (entry: Queued) => isWaiting(entry) && entry.takes >= takesAllowed;

  const setSpentAside = () => {
    deadLetters = [...deadLetters, ...queued.filter(isSpent).map(({ message }) => message)];
    queued = queued.filter((entry) => !isSpent(entry));
  };

  const hide = ({ receipt }: HeldMessage, leaseSeconds: number) => {
    if (!queued.some((entry) => entry.receipt === receipt && !isWaiting(entry))) throw new Error("The message isn't held");
    const hiddenUntil = nowMs() + leaseSeconds * A_SECOND;
    queued = queued.map((entry) => (entry.receipt === receipt ? { ...entry, hiddenUntil } : entry));
  };

  const reader: WorkQueueReader = {
    takeNext: async (leaseSeconds) => {
      setSpentAside();
      const next = queued.find(isWaiting);
      if (!next) return undefined;
      receipts += 1;
      const taken = { ...next, takes: next.takes + 1, receipt: `receipt-${receipts}`, hiddenUntil: nowMs() + leaseSeconds * A_SECOND };
      queued = queued.map((entry) => (entry === next ? taken : entry));
      return { message: taken.message, receipt: taken.receipt };
    },
    finish: async ({ receipt }) => {
      queued = queued.filter((entry) => entry.receipt !== receipt);
    },
    keepHolding: async (held, leaseSeconds) => hide(held, leaseSeconds),
    letGo: async (held) => hide(held, 0),
  };

  const queue: WorkQueue = {
    enqueue: async (job) => {
      queued = [...queued, { message: Job.parse(job), takes: 0, receipt: "", hiddenUntil: nowMs() }];
    },
  };

  return { ...reader, ...queue, deadLetters: () => deadLetters };
};
