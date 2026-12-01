import { err, MeetingId, MemberId, ok, type MeetingView } from "@kin/shared";
import { afterMeetingLoaded, afterMeetingStarted, meetingIdShown } from "./core";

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

  it.each(["uploaded", "processing", "summarized", "failed"] as const)("says the Meeting is uploaded once it's %s", (status) => {
    expect(afterMeetingStarted(ok({ ...meeting, status }))).toEqual({ kind: "uploaded" });
  });

  it("says a sixth Meeting in a day can't start", () => {
    expect(afterMeetingStarted(err("too-many-meetings-today"))).toEqual({ kind: "too-many-meetings-today" });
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

describe("meetingIdShown", () => {
  it("names the Meeting home shows while it can still change, and none once it's uploaded or nothing is shown", () => {
    expect(meetingIdShown({ kind: "needs-consent", meetingId: meeting.id })).toBe(meeting.id);
    expect(meetingIdShown({ kind: "started", meetingId: meeting.id })).toBe(meeting.id);
    expect(meetingIdShown({ kind: "uploaded" })).toBeUndefined();
    expect(meetingIdShown(undefined)).toBeUndefined();
  });
});
