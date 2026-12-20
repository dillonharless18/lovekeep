import { MeetingId, MeetingStatus, type MeetingView } from "@kin/shared";
import { meetingDay, meetingStatusShown, pastMeetingsAfterLoading } from "./core";

const meeting: MeetingView = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  status: "summarized",
  startedAt: "2026-11-30T00:30:00.000Z",
  consent: null,
};

describe("pastMeetingsAfterLoading", () => {
  it("shows the Meetings Kin listed", () => {
    expect(pastMeetingsAfterLoading({ ok: true, value: { meetings: [meeting] } })).toEqual({
      kind: "loaded",
      meetings: [meeting],
    });
  });

  it("offers a retry when Kin can't be reached", () => {
    expect(pastMeetingsAfterLoading({ ok: false, error: "unreachable" })).toEqual({ kind: "unreachable" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(pastMeetingsAfterLoading({ ok: false, error })).toBeUndefined();
  });
});

describe("meetingStatusShown", () => {
  it.each(MeetingStatus.options)("words the %s status from the catalog", (status) => {
    expect(meetingStatusShown(status).key).toBe(`meetings.statuses.${status}`);
  });

  it("flags only a failed Meeting", () => {
    expect(MeetingStatus.options.filter((status) => meetingStatusShown(status).flagged)).toEqual(["failed"]);
  });
});

describe("meetingDay", () => {
  it("names the day the Meeting started in the Household's time zone", () => {
    expect(meetingDay(meeting, "America/New_York", "en")).toBe("Sunday, November 29, 2026");
  });
});
