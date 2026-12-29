import { isExpired, windowOpenedBy, type RequestWindow } from "./core";
import type { RequestCounter } from "./ports";

export const makeFakeRequestCounter = () => {
  const windows = new Map<string, RequestWindow>();
  let outage: Error | undefined;
  let outageReaches = (_key: string) => true;
  let removalOutage: Error | undefined;

  const counter: RequestCounter = {
    count: async (request) => {
      if (outage && outageReaches(request.key)) throw outage;
      const current = windows.get(request.key);
      const counted =
        current && !isExpired(current, request.now)
          ? { ...current, requests: current.requests + 1 }
          : windowOpenedBy(request);
      windows.set(request.key, counted);
      return counted;
    },
    removeExpired: async ({ now, atMost }) => {
      if (removalOutage) throw removalOutage;
      const expired = [...windows].filter(([, window]) => isExpired(window, now)).slice(0, atMost);
      for (const [key] of expired) windows.delete(key);
      return expired.length;
    },
  };

  return {
    ...counter,
    simulateOutage: (error: Error | undefined, reaches: (key: string) => boolean = () => true) => {
      outage = error;
      outageReaches = reaches;
    },
    simulateRemovalOutage: (error: Error | undefined) => {
      removalOutage = error;
    },
  };
};
