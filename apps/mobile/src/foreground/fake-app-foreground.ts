import type { AppForeground } from "./ports";

export type FakeAppForeground = AppForeground & {
  readonly returnToKin: () => void;
  readonly isListenedTo: () => boolean;
};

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
    isListenedTo: () => listeners.length > 0,
  };
};
