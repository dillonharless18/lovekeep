import { describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeRequestCounter } from "./fake-request-counter";
import { makeRequestLimits, EXPIRED_REMOVED_PER_NEW_WINDOW } from "./shell";

const MINUTE_MS = 60_000;
const PLENTY = 1_000;
const LIMIT = 2;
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

    expect(await limits.countRequest("alex", MINUTE_MS, PLENTY)).toEqual({ requests: 1, msUntilReset: MINUTE_MS });
    clock.set(new Date(noon.getTime() + 45_000));
    expect(await limits.countRequest("alex", MINUTE_MS, PLENTY)).toEqual({ requests: 2, msUntilReset: 15_000 });
  });

  it("removes a bounded number of expired windows each time it opens one, and none otherwise", async () => {
    const { clock, requestCounter, limits } = limitsAtNoon();
    const leftOver = 3;
    await limits.countRequest("jordan", 2 * MINUTE_MS, PLENTY);
    for (let i = 0; i < EXPIRED_REMOVED_PER_NEW_WINDOW + leftOver; i++) await limits.countRequest(`other-${i}`, MINUTE_MS, PLENTY);
    clock.set(oneMinuteOn);

    await limits.countRequest("jordan", 2 * MINUTE_MS, PLENTY);
    await limits.countRequest("alex", MINUTE_MS, PLENTY);

    expect(await requestCounter.removeExpired({ now: oneMinuteOn, atMost: 100 })).toBe(leftOver);
  });

  it("still counts a request when expired windows can't be removed, logging only the error's name", async () => {
    // A spy, because the log line is the only report of the failure and no state holds it.
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { requestCounter, limits } = limitsAtNoon();
    requestCounter.simulateRemovalOutage(new Error("statement timeout while removing alex"));

    expect(await limits.countRequest("alex", MINUTE_MS, PLENTY)).toEqual({ requests: 1, msUntilReset: MINUTE_MS });
    expect(await limits.countRequest("alex", MINUTE_MS, PLENTY)).toEqual({ requests: 2, msUntilReset: MINUTE_MS });

    expect(logged.mock.calls).toEqual([["Expired request windows not removed: Error"]]);
    logged.mockRestore();
  });

  it("fails when the request itself can't be counted", async () => {
    const { requestCounter, limits } = limitsAtNoon();
    requestCounter.simulateOutage(new Error("database unreachable"));

    await expect(limits.countRequest("alex", MINUTE_MS, PLENTY)).rejects.toThrow("database unreachable");
  });
});

describe("a key over its limit", () => {
  const overLimitAtNoon = async (keysOverLimitRemembered?: number) => {
    const clock = makeFakeClock(noon);
    const requestCounter = makeFakeRequestCounter();
    const makeInstance = () =>
      makeRequestLimits({ requestCounter, clock, ...(keysOverLimitRemembered === undefined ? {} : { keysOverLimitRemembered }) });
    const limits = makeInstance();
    const goOver = async (key: string, windowMs = MINUTE_MS) => {
      for (let i = 0; i < LIMIT + 1; i++) await limits.countRequest(key, windowMs, LIMIT);
    };
    const countedNow = async (key: string) =>
      (await requestCounter.count({ key, windowMs: MINUTE_MS, now: clock.now() })).requests - 1;
    await goOver("alex");
    return { clock, limits, makeInstance, goOver, countedNow };
  };

  it("is answered without being counted again, with the time left until its window resets", async () => {
    const { clock, limits, countedNow } = await overLimitAtNoon();
    clock.set(new Date(oneMinuteOn.getTime() - 1));

    for (let i = 0; i < 3; i++) {
      expect(await limits.countRequest("alex", MINUTE_MS, LIMIT)).toEqual({ requests: LIMIT + 1, msUntilReset: 1 });
    }

    expect(await countedNow("alex")).toBe(LIMIT + 1);
  });

  it("is counted again, from one, from the moment its window resets", async () => {
    const { clock, limits, countedNow } = await overLimitAtNoon();
    clock.set(oneMinuteOn);

    expect(await limits.countRequest("alex", MINUTE_MS, LIMIT)).toEqual({ requests: 1, msUntilReset: MINUTE_MS });
    expect(await countedNow("alex")).toBe(1);
  });

  it("doesn't stop a key at its limit, or any other, from being counted", async () => {
    const { limits, countedNow } = await overLimitAtNoon();

    for (let i = 0; i < LIMIT; i++) await limits.countRequest("jordan", MINUTE_MS, LIMIT);

    expect((await limits.countRequest("jordan", MINUTE_MS, LIMIT)).requests).toBe(LIMIT + 1);
    expect(await countedNow("jordan")).toBe(LIMIT + 1);
  });

  it("is over it for another instance too, which counts one request to learn so", async () => {
    const { makeInstance, countedNow } = await overLimitAtNoon();
    const another = makeInstance();

    for (let i = 0; i < 3; i++) {
      expect((await another.countRequest("alex", MINUTE_MS, LIMIT)).requests).toBe(LIMIT + 2);
    }

    expect(await countedNow("alex")).toBe(LIMIT + 2);
  });

  it("goes on being counted when there's no room to remember it, until an expired one makes room", async () => {
    const { clock, limits, goOver, countedNow } = await overLimitAtNoon(1);
    await goOver("jordan", 2 * MINUTE_MS);

    expect((await limits.countRequest("jordan", 2 * MINUTE_MS, LIMIT)).requests).toBe(LIMIT + 2);
    await limits.countRequest("alex", MINUTE_MS, LIMIT);
    expect(await countedNow("alex")).toBe(LIMIT + 1);

    clock.set(oneMinuteOn);
    for (let i = 0; i < 3; i++) {
      expect((await limits.countRequest("jordan", 2 * MINUTE_MS, LIMIT)).requests).toBe(LIMIT + 3);
    }
  });
});
