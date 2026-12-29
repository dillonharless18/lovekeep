import type { FastifyRateLimitStoreCtor } from "@fastify/rate-limit";
import type { RequestLimits } from "../request-limits/shell";

export class RequestLimitsUnavailable extends Error {
  constructor(readonly failure: unknown) {
    super("Request limits can't be counted");
  }
}

export const storeCountingWith = (limits: RequestLimits): FastifyRateLimitStoreCtor => {
  const store: InstanceType<FastifyRateLimitStoreCtor> = {
    incr: (key, answer, windowMs) => {
      limits.countRequest(key, windowMs).then(
        ({ requests, msUntilReset }) => answer(null, { current: requests, ttl: msUntilReset }),
        (failure: unknown) => answer(new RequestLimitsUnavailable(failure)),
      );
    },
    child: () => store,
  };
  return class {
    readonly incr = store.incr;
    readonly child = store.child;
  };
};
