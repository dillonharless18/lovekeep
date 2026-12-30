import { expect, it } from "vitest";
import { makeFakeTime } from "../clock/fake-time";
import { makeFakeWorkQueueReader } from "./fake-work-queue-reader";
import { describeWorkQueueReader, takeOnArrival, TAKES_ALLOWED } from "./work-queue-reader.shared-suite";

const makeSubject = () => {
  const time = makeFakeTime(new Date("2026-11-20T17:00:00.000Z"));
  const fake = makeFakeWorkQueueReader(time, { takesAllowed: TAKES_ALLOWED });
  return {
    fake,
    put: async (message: unknown) => fake.put(message),
    reader: fake,
    passSeconds: (seconds: number) => time.pause(seconds * 1_000),
    deadLetters: async () => fake.deadLetters(),
  };
};

describeWorkQueueReader("in-memory fake", async () => makeSubject());

it("clears up the shared suite's arrival case when the take's answer is lost, and still reports it", async () => {
  const { fake, ...subject } = makeSubject();
  let takes = 0;
  const reader = {
    ...fake,
    takeNext: async (terms: Parameters<typeof fake.takeNext>[0]) => {
      takes += 1;
      const held = await fake.takeNext(terms);
      if (takes === 1) throw new Error("The answer was lost");
      return held;
    },
  };

  await expect(takeOnArrival({ ...subject, reader }, 0)).rejects.toThrow("The answer was lost");

  expect(fake.unfinished()).toEqual([]);
});
