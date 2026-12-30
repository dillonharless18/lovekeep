import type { Job } from "./job";

export type WorkQueue = {
  readonly enqueue: (job: Job) => Promise<void>;
};

export type HeldMessage = { readonly message: unknown; readonly receipt: string };

export type WorkQueueReader = {
  readonly takeNext: (terms: { readonly leaseSeconds: number; readonly waitSeconds: number }) => Promise<HeldMessage | undefined>;
  readonly finish: (held: HeldMessage) => Promise<void>;
  readonly keepHolding: (held: HeldMessage, leaseSeconds: number) => Promise<void>;
  readonly letGo: (held: HeldMessage) => Promise<void>;
};

export type JobRunner = (job: Job) => Promise<void>;
