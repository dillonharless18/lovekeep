import { describe, expect, it } from "vitest";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import { handleQueuedWork } from "./handle-queued-work";
import type { Job } from "./job";

const handlerThatRecords = () => {
  const ran: Job[] = [];
  const handle = handleQueuedWork(async (job) => {
    ran.push(job);
  });
  return { handle, ran };
};

describe("handleQueuedWork, as the queue trigger hands it a message", () => {
  it("runs the job the message holds", async () => {
    const { handle, ran } = handlerThatRecords();

    await handle(processMeetingJob(alexAndSam.id, firstMeetingId));

    expect(ran).toEqual([processMeetingJob(alexAndSam.id, firstMeetingId)]);
  });

  it.each([
    ["an unknown kind", { kind: "delete-everything", householdId: alexAndSam.id, meetingId: firstMeetingId }],
    ["a Meeting id that isn't one", { kind: "process-meeting", householdId: alexAndSam.id, meetingId: "first" }],
    ["text the trigger couldn't read as JSON", "process-meeting"],
  ])("fails a message with %s, running nothing and repeating none of it", async (_, message) => {
    const { handle, ran } = handlerThatRecords();

    const handling = handle(message);

    await expect(handling).rejects.toThrow("isn't a job");
    await expect(handling).rejects.not.toThrow(/process-meeting|delete-everything|first/);
    expect(ran).toEqual([]);
  });
});
