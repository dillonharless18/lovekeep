import { expect, it } from "vitest";
import { makeFakeTime } from "../clock/fake-time";
import { makeFakeWorkQueueReader } from "./fake-work-queue-reader";
import { describeWorkQueueReader, TAKES_ALLOWED } from "./work-queue-reader.shared-suite";

const makeSubject = () => {
  const time = makeFakeTime(new Date("2026-11-20T17:00:00.000Z"));
  return { time, fake: makeFakeWorkQueueReader(time, { takesAllowed: TAKES_ALLOWED }) };
};

describeWorkQueueReader("in-memory fake", async () => {
  const { time, fake } = makeSubject();
  return {
    put: async (message) => fake.put(message),
    reader: fake,
    passSeconds: (seconds) => time.pause(seconds * 1_000),
    deadLetters: async () => fake.deadLetters(),
  };
});

it("the fake reader waits for a message as long as it's asked to", async () => {
  const { time, fake } = makeSubject();

  await fake.takeNext({ leaseSeconds: 30, waitSeconds: 10 });

  expect(time.now()).toEqual(new Date("2026-11-20T17:00:10.000Z"));
});
