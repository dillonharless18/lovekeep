import { describe, expect, it } from "vitest";
import type { RequestCounter } from "./ports";

const MINUTE_MS = 60_000;
const noon = new Date("2026-11-20T12:00:00.000Z");
const msAfterNoon = (ms: number) => new Date(noon.getTime() + ms);
const oneMinuteOn = msAfterNoon(MINUTE_MS);

const MORE_KEYS_THAN_ANY_LIMIT_REMEMBERED_IN_MEMORY = 100_001;

export const describeRequestCounter = (
  name: string,
  makeCounter: () => Promise<{
    readonly counter: RequestCounter;
    readonly countOnceForOthers: (others: number, now: Date, windowMs: number) => Promise<void>;
  }>,
) => {
  describe(`RequestCounter: ${name}`, () => {
    const countAlex = (counter: RequestCounter, now: Date) => counter.count({ key: "alex", windowMs: MINUTE_MS, now });

    it("counts a key's requests in the window its first one opened", async () => {
      const { counter } = await makeCounter();

      expect(await countAlex(counter, noon)).toEqual({ requests: 1, resetsAt: oneMinuteOn });
      expect(await countAlex(counter, msAfterNoon(30_000))).toEqual({ requests: 2, resetsAt: oneMinuteOn });
      expect(await countAlex(counter, msAfterNoon(MINUTE_MS - 1))).toEqual({ requests: 3, resetsAt: oneMinuteOn });
    });

    it("opens a new window at the moment the last one resets", async () => {
      const { counter } = await makeCounter();
      await countAlex(counter, noon);
      await countAlex(counter, noon);

      expect(await countAlex(counter, oneMinuteOn)).toEqual({ requests: 1, resetsAt: msAfterNoon(2 * MINUTE_MS) });
      expect(await countAlex(counter, oneMinuteOn)).toEqual({ requests: 2, resetsAt: msAfterNoon(2 * MINUTE_MS) });
    });

    it("counts each key apart", async () => {
      const { counter } = await makeCounter();
      await countAlex(counter, noon);

      expect((await counter.count({ key: "jordan", windowMs: MINUTE_MS, now: noon })).requests).toBe(1);
    });

    it("counts every one of many requests made at once", async () => {
      const { counter } = await makeCounter();

      const counted = await Promise.all(Array.from({ length: 30 }, () => countAlex(counter, noon)));

      const inOrder = counted.map(({ requests }) => requests).sort((a, b) => a - b);
      expect(inOrder).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    });

    it("forgets no window before it resets, however many other keys are counted", async () => {
      const { counter, countOnceForOthers } = await makeCounter();
      await countAlex(counter, noon);

      await countOnceForOthers(MORE_KEYS_THAN_ANY_LIMIT_REMEMBERED_IN_MEMORY, noon, MINUTE_MS);
      await counter.removeExpired({ now: msAfterNoon(MINUTE_MS - 1), atMost: 10 });

      expect((await countAlex(counter, msAfterNoon(MINUTE_MS - 1))).requests).toBe(2);
    });

    it("removes windows from the moment they reset, no more at once than asked", async () => {
      const { counter } = await makeCounter();
      for (const key of ["alex", "sam", "jordan"]) await counter.count({ key, windowMs: MINUTE_MS, now: noon });
      await counter.count({ key: "riley", windowMs: 2 * MINUTE_MS, now: noon });

      expect(await counter.removeExpired({ now: msAfterNoon(MINUTE_MS - 1), atMost: 2 })).toBe(0);
      expect(await counter.removeExpired({ now: oneMinuteOn, atMost: 2 })).toBe(2);
      expect(await counter.removeExpired({ now: oneMinuteOn, atMost: 2 })).toBe(1);
      expect(await counter.removeExpired({ now: oneMinuteOn, atMost: 2 })).toBe(0);
    });
  });
};
