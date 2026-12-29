import type { FastifyRateLimitStore, FastifyRateLimitStoreCtor } from "@fastify/rate-limit";
import type { RequestLimits } from "../request-limits/shell";

export class RequestLimitsUnavailable extends Error {
  constructor(readonly failure: unknown) {
    super("Request limits can't be counted");
  }
}

export const storeCountingWith = (limits: RequestLimits): FastifyRateLimitStoreCtor =>
  class implements FastifyRateLimitStore {
    incr(...[key, answer, windowMs, limit]: Parameters<FastifyRateLimitStore["incr"]>) {
      limits.countRequest(key, windowMs, limit).then(
        ({ requests, msUntilReset }) => answer(null, { current: requests, ttl: msUntilReset }),
        (failure: unknown) => answer(new RequestLimitsUnavailable(failure)),
      );
    }

    child() {
      return this;
    }
  };
