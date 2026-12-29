import type { Clock } from "../clock/ports";
import { isNew, msUntilReset } from "./core";
import type { RequestCounter } from "./ports";

export const WINDOWS_REMOVED_PER_NEW_ONE = 10;

export const makeRequestLimits = ({ requestCounter, clock }: {
  readonly requestCounter: RequestCounter;
  readonly clock: Clock;
}) => ({
  countRequest: async (key: string, windowMs: number) => {
    const now = clock.now();
    const window = await requestCounter.count({ key, windowMs, now });
    if (isNew(window)) await requestCounter.removeOver({ now, atMost: WINDOWS_REMOVED_PER_NEW_ONE });
    return { requests: window.requests, msUntilReset: msUntilReset(window, now) };
  },
});

export type RequestLimits = ReturnType<typeof makeRequestLimits>;
