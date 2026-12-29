import { describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeRequestCounter } from "./fake-request-counter";
import { makeRequestLimits, EXPIRED_REMOVED_PER_NEW_WINDOW } from "./shell";

const MINUTE_MS = 60_000;
const noon = new Date("2026-11-20T12:00:00.000Z");
const oneMinuteOn = new Date(noon.getTime() + MINUTE_MS);

const limitsAtNoon = () => {
  const clock = makeFakeClock(noon);
  const requestCounter = makeFakeRequestCounter();
  return { clock, requestCounter, limits: makeRequestLimits({ requestCounter, clock }) };
};

describe("countRequest", () => {
  it("says how many requests the window holds and how long until it resets", async () => {
    const { clock, limits } = limitsAtNoon();

    expect(await limits.countRequest("alex", MINUTE_MS)).toEqual({ requests: 1, msUntilReset: MINUTE_MS });
    clock.set(new Date(noon.getTime() + 45_000));
    expect(await limits.countRequest("alex", MINUTE_MS)).toEqual({ requests: 2, msUntilReset: 15_000 });
  });

  it("removes a bounded number of expired windows each time it opens one, and none otherwise", async () => {
    const { clock, requestCounter, limits } = limitsAtNoon();
    const leftOver = 3;
    await limits.countRequest("jordan", 2 * MINUTE_MS);
    for (let i = 0; i < EXPIRED_REMOVED_PER_NEW_WINDOW + leftOver; i++) await limits.countRequest(`other-${i}`, MINUTE_MS);
    clock.set(oneMinuteOn);

    await limits.countRequest("jordan", 2 * MINUTE_MS);
    await limits.countRequest("alex", MINUTE_MS);

    expect(await requestCounter.removeExpired({ now: oneMinuteOn, atMost: 100 })).toBe(leftOver);
  });

  it("still counts a request when expired windows can't be removed, logging only the error's name", async () => {
    // A spy, because the log line is the only report of the failure and no state holds it.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { requestCounter, limits } = limitsAtNoon();
    requestCounter.simulateRemovalOutage(new Error("statement timeout while removing alex"));

    expect(await limits.countRequest("alex", MINUTE_MS)).toEqual({ requests: 1, msUntilReset: MINUTE_MS });
    expect(await limits.countRequest("alex", MINUTE_MS)).toEqual({ requests: 2, msUntilReset: MINUTE_MS });

    expect(logged.mock.calls).toEqual([["Expired request windows not removed: Error"]]);
    logged.mockRestore();
  });

  it("fails when the request itself can't be counted", async () => {
    const { requestCounter, limits } = limitsAtNoon();
    requestCounter.simulateOutage(new Error("database unreachable"));

    await expect(limits.countRequest("alex", MINUTE_MS)).rejects.toThrow("database unreachable");
  });
});
