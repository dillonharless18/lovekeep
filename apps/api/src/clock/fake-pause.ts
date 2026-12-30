import { setImmediate as letTimersRun } from "node:timers/promises";
import type { makeFakeClock } from "./fake-clock";
import type { Pause } from "./ports";

export const makeFakePause =
  (clock: ReturnType<typeof makeFakeClock>): Pause =>
  async (ms) => {
    await letTimersRun();
    clock.set(new Date(clock.now().getTime() + ms));
  };
