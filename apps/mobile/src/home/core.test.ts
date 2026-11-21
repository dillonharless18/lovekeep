import { err, MeetingId, ok } from "@kin/shared";
import { afterMeetingStarted } from "./core";

describe("afterMeetingStarted", () => {
  it("says the Meeting has started", () => {
    const meeting = {
      id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
      status: "in-progress",
      startedAt: "2026-11-01T09:30:00.000Z",
      consent: null,
    } as const;

    expect(afterMeetingStarted(ok(meeting))).toBe("started");
  });

  it("says Kin couldn't be reached", () => {
    expect(afterMeetingStarted(err("unreachable"))).toBe("unreachable");
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(afterMeetingStarted(err(error))).toBeUndefined();
  });
});
