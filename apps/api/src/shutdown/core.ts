export const CONTAINER_STOP_TIMEOUT_SECONDS = 60;
const CLOSE_DEADLINE_SECONDS = 20;
const SPARE_SECONDS = 5;

export const LONGEST_DRAIN_SECONDS = CONTAINER_STOP_TIMEOUT_SECONDS - CLOSE_DEADLINE_SECONDS - SPARE_SECONDS;

export type ShutdownStep =
  | { readonly kind: "stop-timers" }
  | { readonly kind: "keep-serving"; readonly forMs: number }
  | { readonly kind: "close"; readonly withinMs: number };

export type ShutdownPlan = readonly ShutdownStep[];

type Drain = { readonly drainSeconds: number };

export const shutdownPlan = ({ drainSeconds }: Drain): ShutdownPlan => [
  { kind: "stop-timers" },
  ...(drainSeconds > 0 ? [{ kind: "keep-serving", forMs: drainSeconds * 1_000 } as const] : []),
  { kind: "close", withinMs: CLOSE_DEADLINE_SECONDS * 1_000 },
];

export const shutdownLine = ({ drainSeconds }: Drain): string =>
  `Stop signal received. ${drainSeconds > 0 ? `Answering requests for ${drainSeconds} more seconds, then closing` : "Closing"}`;
