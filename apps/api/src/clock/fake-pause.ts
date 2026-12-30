import type { makeFakeClock } from "./fake-clock";
import type { Pause } from "./ports";

export const makeFakePause =
  (clock: ReturnType<typeof makeFakeClock>): Pause =>
  async (milliseconds) =>
    clock.set(new Date(clock.now().getTime() + milliseconds));
