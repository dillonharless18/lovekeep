import { makeFakeTime } from "../clock/fake-time";
import { makeFakeWorkQueueReader } from "./fake-work-queue-reader";
import { describeWorkQueueReader, TAKES_ALLOWED } from "./work-queue-reader.shared-suite";

describeWorkQueueReader("in-memory fake", async () => {
  const time = makeFakeTime(new Date("2026-11-20T17:00:00.000Z"));
  const fake = makeFakeWorkQueueReader(time, { takesAllowed: TAKES_ALLOWED });
  return {
    put: async (message) => fake.put(message),
    reader: fake,
    passSeconds: (seconds) => time.pause(seconds * 1_000),
    deadLetters: async () => fake.deadLetters(),
  };
});
