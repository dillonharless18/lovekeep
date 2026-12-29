import { isOver, windowOpenedBy, type RequestWindow } from "./core";
import type { RequestCounter } from "./ports";

export const makeFakeRequestCounter = () => {
  const windows = new Map<string, RequestWindow>();
  let outage: Error | undefined;
  const available = () => {
    if (outage) throw outage;
  };

  const counter: RequestCounter = {
    count: async (request) => {
      available();
      const current = windows.get(request.key);
      const counted =
        current && !isOver(current, request.now)
          ? { ...current, requests: current.requests + 1 }
          : windowOpenedBy(request);
      windows.set(request.key, counted);
      return counted;
    },
    removeOver: async ({ now, atMost }) => {
      available();
      const over = [...windows].filter(([, window]) => isOver(window, now)).slice(0, atMost);
      for (const [key] of over) windows.delete(key);
      return over.length;
    },
  };

  return {
    ...counter,
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
