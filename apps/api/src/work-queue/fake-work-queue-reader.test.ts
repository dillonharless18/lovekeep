import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeWorkQueueReader } from "./fake-work-queue-reader";
import { describeWorkQueueReader, TAKES_ALLOWED } from "./work-queue-reader.shared-suite";

describeWorkQueueReader("in-memory fake", async () => {
  const clock = makeFakeClock(new Date("2026-11-20T17:00:00.000Z"));
  const fake = makeFakeWorkQueueReader(clock, { takesAllowed: TAKES_ALLOWED });
  return {
    put: async (message) => fake.put(message),
    reader: fake,
    passSeconds: async (seconds) => clock.set(new Date(clock.now().getTime() + seconds * 1_000)),
    deadLetters: async () => fake.deadLetters(),
  };
});
