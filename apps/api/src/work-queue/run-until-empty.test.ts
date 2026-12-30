import { expect, it } from "vitest";
import { makeFakeTime } from "../clock/fake-time";
import { makeFakeWorkQueueReader } from "./fake-work-queue-reader";
import { runUntilEmpty } from "./run-until-empty";

it("fails with the queue's own error when the queue can't be read, instead of waiting for it to empty", async () => {
  const time = makeFakeTime(new Date("2026-11-20T17:00:00.000Z"));
  const reader = makeFakeWorkQueueReader(time, { takesAllowed: 2 });
  reader.breaks("takeNext");

  const running = runUntilEmpty({ reader, runJob: async () => {}, clock: time, pause: time.pause, log: () => {} });

  await expect(running).rejects.toThrow("takeNext is broken");
});
