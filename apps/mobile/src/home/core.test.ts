import { err, MeetingId, MemberId, ok, type MeetingView } from "@kin/shared";
import { afterMeetingLoaded, afterMeetingStarted } from "./core";

const meeting: MeetingView = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  status: "in-progress",
  startedAt: "2026-11-01T09:30:00.000Z",
  consent: null,
};

describe("afterMeetingStarted", () => {
  it("asks for Consent on a Meeting that has none", () => {
    expect(afterMeetingStarted(ok(meeting))).toEqual({ kind: "needs-consent", meetingId: meeting.id });
  });

  it("says the Meeting has started once Consent is recorded", () => {
    const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex" };
    const consented = {
      ...meeting,
      consent: { givenAt: "2026-11-01T09:31:00.000Z", recordingMemberId: alex.id, members: [alex] },
    };

    expect(afterMeetingStarted(ok(consented))).toEqual({ kind: "started", meetingId: meeting.id });
  });

  it("says the Meeting is uploaded once it is", () => {
    expect(afterMeetingStarted(ok({ ...meeting, status: "uploaded" }))).toEqual({ kind: "uploaded" });
  });

  it("says Kin couldn't be reached", () => {
    expect(afterMeetingStarted(err("unreachable"))).toEqual({ kind: "unreachable" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(afterMeetingStarted(err(error))).toBeUndefined();
  });
});

describe("afterMeetingLoaded", () => {
  it("shows the Meeting as it is now", () => {
    expect(afterMeetingLoaded(ok({ ...meeting, status: "uploaded" }))).toEqual({ kind: "uploaded" });
  });

  it.each(["unreachable", "meeting-not-found", "signed-out"] as const)("keeps what's shown on %s", (error) => {
    expect(afterMeetingLoaded(err(error))).toBeUndefined();
  });
});
