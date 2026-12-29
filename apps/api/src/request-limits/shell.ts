import type { Clock } from "../clock/ports";
import { errorNameOf } from "../logging/error-name";
import { isNew, isOverLimit, msUntilReset } from "./core";
import type { RequestCounter } from "./ports";
import { makeWindowsOverLimit } from "./windows-over-limit";

export const EXPIRED_REMOVED_PER_NEW_WINDOW = 10;
export const KEYS_OVER_LIMIT_REMEMBERED = 10_000;

export const makeRequestLimits = ({ requestCounter, clock, keysOverLimitRemembered = KEYS_OVER_LIMIT_REMEMBERED }: {
  readonly requestCounter: RequestCounter;
  readonly clock: Clock;
  readonly keysOverLimitRemembered?: number;
}) => {
  const overLimit = makeWindowsOverLimit(keysOverLimitRemembered);

  const count = async (key: string, windowMs: number, limit: number, now: Date) => {
    const window = await requestCounter.count({ key, windowMs, now });
    if (isOverLimit(window, limit)) overLimit.remember(key, window, now);
    if (isNew(window)) {
      await requestCounter.removeExpired({ now, atMost: EXPIRED_REMOVED_PER_NEW_WINDOW }).catch((error: unknown) => {
        console.error(`Expired request windows not removed: ${errorNameOf(error)}`);
      });
    }
    return window;
  };

  return {
    countRequest: async (key: string, windowMs: number, limit: number) => {
      const now = clock.now();
      const window = overLimit.find(key, now) ?? (await count(key, windowMs, limit, now));
      return { requests: window.requests, msUntilReset: msUntilReset(window, now) };
    },
  };
};

export type RequestLimits = ReturnType<typeof makeRequestLimits>;
