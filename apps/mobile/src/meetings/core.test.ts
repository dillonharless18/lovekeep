import { MeetingId, MeetingStatus, type MeetingView } from "@kin/shared";
import {
  isLeftToTheSession,
  meetingDay,
  meetingStatusShown,
  pastMeetingsAfterLoading,
  pastMeetingsWithEarlier,
} from "./core";

const meeting: MeetingView = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  status: "summarized",
  startedAt: "2026-11-30T00:30:00.000Z",
  consent: null,
  failureReason: null,
};

describe("pastMeetingsAfterLoading", () => {
  it("shows the Meetings Kin listed, and where the earlier ones start", () => {
    expect(pastMeetingsAfterLoading({ ok: true, value: { meetings: [meeting], nextBefore: meeting.startedAt } })).toEqual({
      kind: "loaded",
      meetings: [meeting],
      nextBefore: meeting.startedAt,
      earlierUnreachable: false,
    });
  });

  it("offers a retry when Kin can't be reached", () => {
    expect(pastMeetingsAfterLoading({ ok: false, error: "unreachable" })).toEqual({ kind: "unreachable" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(pastMeetingsAfterLoading({ ok: false, error })).toBeUndefined();
  });
});

describe("pastMeetingsWithEarlier", () => {
  const shown = { kind: "loaded", meetings: [meeting], nextBefore: meeting.startedAt, earlierUnreachable: true } as const;
  const earlier: MeetingView = { ...meeting, id: MeetingId.parse("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e") };

  it("adds the earlier Meetings after those shown, and clears a failure to reach Kin", () => {
    expect(pastMeetingsWithEarlier(shown, { ok: true, value: { meetings: [earlier], nextBefore: null } })).toEqual({
      kind: "loaded",
      meetings: [meeting, earlier],
      nextBefore: null,
      earlierUnreachable: false,
    });
  });

  it("keeps what's shown, and says Kin couldn't be reached", () => {
    expect(pastMeetingsWithEarlier({ ...shown, earlierUnreachable: false }, { ok: false, error: "unreachable" })).toEqual(shown);
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(pastMeetingsWithEarlier(shown, { ok: false, error })).toBeUndefined();
  });
});

describe("isLeftToTheSession", () => {
  it("leaves a sign-out and a missing Household to the session, and nothing else", () => {
    expect(isLeftToTheSession("signed-out")).toBe(true);
    expect(isLeftToTheSession("household-not-set-up")).toBe(true);
    expect(isLeftToTheSession("unreachable")).toBe(false);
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
