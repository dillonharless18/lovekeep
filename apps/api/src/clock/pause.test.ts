import { describe, expect, it } from "vitest";
import { makeFakeTime } from "./fake-time";
import { systemClock } from "./system-clock";
import { systemPause } from "./system-pause";

const HOUR = 60 * 60_000;

describe.each([
  ["the system's", () => ({ now: systemClock.now, pause: systemPause })],
  ["the fake", () => makeFakeTime(new Date("2026-11-20T17:00:00.000Z"))],
])("Pause: %s", (_, make) => {
  it("ends once its time is up, the shorter of two first", async () => {
    const { pause } = make();
    const ended: string[] = [];

    await Promise.all([pause(40).then(() => ended.push("longer")), pause(5).then(() => ended.push("shorter"))]);

    expect(ended).toEqual(["shorter", "longer"]);
  });

  it("ends at once when it's cut short, before or during it", async () => {
    const { now, pause } = make();
    const startedAt = now().getTime();
    const cutting = new AbortController();

    const during = pause(HOUR, cutting.signal);
    cutting.abort();
    await during;
    await pause(HOUR, cutting.signal);

    expect(now().getTime() - startedAt).toBeLessThan(HOUR);
  });
});
