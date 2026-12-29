import type { Clock } from "../clock/ports";
import { errorNameOf } from "../logging/error-name";
import { isNew, msUntilReset } from "./core";
import type { RequestCounter } from "./ports";

export const EXPIRED_REMOVED_PER_NEW_WINDOW = 10;

export const makeRequestLimits = ({ requestCounter, clock }: {
  readonly requestCounter: RequestCounter;
  readonly clock: Clock;
}) => ({
  countRequest: async (key: string, windowMs: number) => {
    const now = clock.now();
    const window = await requestCounter.count({ key, windowMs, now });
    if (isNew(window)) {
      await requestCounter.removeExpired({ now, atMost: EXPIRED_REMOVED_PER_NEW_WINDOW }).catch((error: unknown) => {
        console.error(`Expired request windows not removed: ${errorNameOf(error)}`);
      });
    }
    return { requests: window.requests, msUntilReset: msUntilReset(window, now) };
  },
});

export type RequestLimits = ReturnType<typeof makeRequestLimits>;
