import type { Clock } from "./ports";

export const makeFakeClock = (at: Date): Clock => ({ now: () => at });
