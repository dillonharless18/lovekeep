import { setTimeout as passTime } from "node:timers/promises";
import type { Pause } from "./ports";

export const systemPause: Pause = async (milliseconds) => {
  await passTime(milliseconds);
};
