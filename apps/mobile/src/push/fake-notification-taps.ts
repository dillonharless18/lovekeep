import { useSyncExternalStore } from "react";
import type { NotificationTap } from "./ports";

export const makeFakeNotificationTaps = () => {
  let last: NotificationTap | undefined;
  let taps = 0;
  let listeners: readonly (() => void)[] = [];
  const subscribe = (listener: () => void) => {
    listeners = [...listeners, listener];
    return () => {
      listeners = listeners.filter((each) => each !== listener);
    };
  };
  return {
    useLastTap: () => useSyncExternalStore(subscribe, () => last),
    tap: (data: unknown) => {
      taps += 1;
      last = { id: `tap-${taps}`, data };
      listeners.forEach((listener) => listener());
    },
  };
};

export type FakeNotificationTaps = ReturnType<typeof makeFakeNotificationTaps>;
