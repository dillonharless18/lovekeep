import type { AppForeground } from "./ports";

export type FakeAppForeground = AppForeground & { readonly returnToKin: () => void };

export const makeFakeAppForeground = (): FakeAppForeground => {
  let listeners: readonly (() => void)[] = [];
  return {
    onReturn: (listener) => {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((each) => each !== listener);
      };
    },
    returnToKin: () => listeners.forEach((listener) => listener()),
  };
};
