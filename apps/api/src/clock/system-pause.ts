import { setTimeout as wait } from "node:timers/promises";
import type { Pause } from "./ports";

export const systemPause: Pause = (ms, cutShort) =>
  wait(ms, undefined, cutShort ? { signal: cutShort } : {}).catch((error: unknown) => {
    if (!cutShort?.aborted) throw error;
  });
