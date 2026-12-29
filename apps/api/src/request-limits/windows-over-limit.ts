import { isExpired, type RequestWindow } from "./core";

export const makeWindowsOverLimit = (room: number) => {
  const windows = new Map<string, RequestWindow>();

  const forgetExpired = (now: Date) => {
    for (const [key, window] of windows) if (isExpired(window, now)) windows.delete(key);
  };

  return {
    find: (key: string, now: Date) => {
      const window = windows.get(key);
      return window && !isExpired(window, now) ? window : undefined;
    },
    remember: (key: string, window: RequestWindow, now: Date) => {
      if (windows.size >= room) forgetExpired(now);
      if (windows.size < room) windows.set(key, window);
    },
  };
};
