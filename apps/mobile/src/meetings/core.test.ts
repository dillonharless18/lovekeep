import { HouseholdId, MeetingId, MeetingStatus, MemberId, type HouseholdView, type MeetingView } from "@kin/shared";
import {
  dueDay,
  pastMeetingsWithUpdated,
  retryOutcome,
  isLeftToTheSession,
  meetingDay,
  meetingStart,
  meetingToCheck,
  isRecorded,
  recordedMeetingShown,
  ownerShown,
  pastMeetingsAfterCheck,
  pastMeetingsAfterLoading,
  pastMeetingsWithEarlier,
  readingAfterLoading,
  type RecordedMeeting,
} from "./core";
import { isUploadedOrLater } from "../recording/core";

const meeting: RecordedMeeting = {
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

  it("leaves out a Meeting still in progress, so the list and its empty state count the same Meetings", () => {
    const inProgress = { ...meeting, id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e"), status: "in-progress" } as const;

    expect(pastMeetingsAfterLoading({ ok: true, value: { meetings: [inProgress], nextBefore: null } })).toEqual({
      kind: "loaded",
      meetings: [],
      nextBefore: null,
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

  it("leaves out an earlier Meeting still in progress", () => {
    const inProgress: MeetingView = { ...earlier, status: "in-progress" };

    expect(pastMeetingsWithEarlier(shown, { ok: true, value: { meetings: [inProgress], nextBefore: null } })).toEqual({
      ...shown,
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

const recordedStatuses = MeetingStatus.options.filter(isUploadedOrLater);

describe("recordedMeetingShown", () => {
  it.each(recordedStatuses)("words the %s Meeting from the catalog", (status) => {
    expect(recordedMeetingShown({ ...meeting, status }).key).toBe(`meetings.recorded.${status}`);
  });

  it("flags only a failed Meeting, which home shows as an error", () => {
    expect(recordedStatuses.filter((status) => recordedMeetingShown({ ...meeting, status }).flagged)).toEqual([
      "failed",
    ]);
  });

  it("opens the Summary of a summarized Meeting only", () => {
    expect(recordedMeetingShown(meeting).summaryId).toBe(meeting.id);
    expect(recordedMeetingShown({ ...meeting, status: "processing" }).summaryId).toBeUndefined();
  });
});

describe("isRecorded", () => {
  it("counts a Meeting once it's uploaded, and not while it's in progress", () => {
    expect(isRecorded({ ...meeting, status: "uploaded" })).toBe(true);
    expect(isRecorded({ ...meeting, status: "in-progress" })).toBe(false);
  });
});

describe("meetingDay", () => {
  it("names the day the Meeting started in the Household's time zone", () => {
    expect(meetingDay(meeting, "America/New_York", "en")).toBe("Sunday, November 29, 2026");
  });
});

describe("meetingStart", () => {
  it("names the day and the time the Meeting started in the Household's time zone", () => {
    expect(meetingStart(meeting, "America/New_York", "en")).toBe("Sunday, November 29, 2026 at 7:30 PM");
    expect(meetingStart(meeting, "Europe/London", "en")).toBe("Monday, November 30, 2026 at 12:30 AM");
  });
});


describe("readingAfterLoading", () => {
  it("shows what Kin gave", () => {
    expect(readingAfterLoading({ ok: true, value: "the Summary" })).toEqual({ kind: "loaded", value: "the Summary" });
  });

  it("offers a retry when Kin can't be reached", () => {
    expect(readingAfterLoading({ ok: false, error: "unreachable" })).toEqual({ kind: "unreachable" });
  });

  it.each(["meeting-not-found", "not-summarized"] as const)("says it isn't available when %s", (error) => {
    expect(readingAfterLoading({ ok: false, error })).toEqual({ kind: "unavailable" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(readingAfterLoading({ ok: false, error })).toBeUndefined();
  });
});

describe("ownerShown", () => {
  const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", linked: true, you: true };
  const household = {
    id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
    language: "en",
    timeZone: "America/New_York",
    members: [alex],
  } as const satisfies HouseholdView;

  it("names the Member who owns it", () => {
    expect(ownerShown({ kind: "member", memberId: alex.id }, household)).toEqual({ kind: "member", member: alex });
  });

  it("keeps the speaker label until the Speaker Mapping is confirmed", () => {
    expect(ownerShown({ kind: "speaker", speaker: "Speaker 2" }, household)).toEqual({
      kind: "speaker",
      speaker: "Speaker 2",
    });
  });

  it("names no one when the analysis named no owner, or a Member the Household no longer holds", () => {
    const gone = MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b");
    expect(ownerShown(null, household)).toEqual({ kind: "no-one" });
    expect(ownerShown({ kind: "member", memberId: gone }, household)).toEqual({ kind: "no-one" });
  });
});

describe("dueDay", () => {
  it("names the day an ActionItem is due, when it has one", () => {
    expect(dueDay({ dueOn: "2026-12-11" }, "en")).toBe("Friday, December 11");
    expect(dueDay({ dueOn: null }, "en")).toBeUndefined();
  });
});

describe("recordedMeetingShown, for a failed Meeting", () => {
  const failedAs = (failureReason: RecordedMeeting["failureReason"]): RecordedMeeting => ({
    ...meeting,
    status: "failed",
    failureReason,
  });

  it.each(["transcription-unavailable", "transcription-failed", "analysis-failed"] as const)(
    "gives the reason it failed as %s and offers to try again, since Kin kept its recording",
    (reason) => {
      expect(recordedMeetingShown(failedAs(reason))).toMatchObject({
        reasonKey: `meetings.failures.${reason}`,
        rowKey: `meetings.failures.${reason}`,
        offersRetry: true,
      });
    },
  );

  it.each(["audio-missing", "audio-empty", "audio-too-large", "too-many-attempts"] as const)(
    "gives the reason it failed as %s, offering no retry Kin would refuse",
    (reason) => {
      expect(recordedMeetingShown(failedAs(reason))).toMatchObject({
        reasonKey: `meetings.failures.${reason}`,
        rowKey: `meetings.failures.${reason}`,
        offersRetry: false,
      });
    },
  );

  it("says only that it failed, and offers to try again, when Kin gave no reason", () => {
    expect(recordedMeetingShown(failedAs(null))).toMatchObject({
      reasonKey: undefined,
      rowKey: "meetings.recorded.failed.label",
      offersRetry: true,
    });
  });

  it.each(recordedStatuses.filter((status) => status !== "failed"))(
    "gives its status, no reason and no retry for a Meeting %s",
    (status) => {
      expect(recordedMeetingShown({ ...meeting, status })).toMatchObject({
        reasonKey: undefined,
        rowKey: `meetings.recorded.${status}.label`,
        offersRetry: false,
      });
    },
  );
});

describe("retryOutcome", () => {
  const uploaded: MeetingView = { ...meeting, status: "uploaded" };

  it("shows the Meeting Kin took back for processing", () => {
    expect(retryOutcome({ ok: true, value: uploaded })).toEqual({ kind: "retried", meeting: uploaded });
  });

  it("shows the Meeting as Kin answered it, failed again when another retry lost its race", () => {
    const failedAgain: MeetingView = { ...meeting, status: "failed", failureReason: "analysis-failed" };

    expect(retryOutcome({ ok: true, value: failedAgain })).toEqual({ kind: "retried", meeting: failedAgain });
  });

  it("reloads the list when Kin answers with a Meeting no longer recorded", () => {
    expect(retryOutcome({ ok: true, value: { ...meeting, status: "in-progress" } })).toEqual({ kind: "reload" });
  });

  it("says Kin needs a subscription, keeping Try again for once there is one", () => {
    expect(retryOutcome({ ok: false, error: "no-entitlement" })).toEqual({
      kind: "refused",
      key: "meetings.retryRefusals.no-entitlement",
    });
  });

  it.each(["too-many-attempts", "audio-gone"] as const)(
    "says why Kin refused it as %s, ending the offer to try again",
    (error) => {
      expect(retryOutcome({ ok: false, error })).toEqual({ kind: "ended", key: `meetings.retryRefusals.${error}` });
    },
  );

  it("says Kin couldn't be reached, leaving the Try again in place", () => {
    expect(retryOutcome({ ok: false, error: "unreachable" })).toEqual({ kind: "refused", key: "common.unreachable" });
  });

  it.each(["meeting-not-failed", "meeting-not-found"] as const)(
    "reloads the list when the Meeting has moved on, as %s says",
    (error) => {
      expect(retryOutcome({ ok: false, error })).toEqual({ kind: "reload" });
    },
  );

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(retryOutcome({ ok: false, error })).toBeUndefined();
  });
});

describe("pastMeetingsWithUpdated", () => {
  it("replaces the retried Meeting where it was listed, leaving the others", () => {
    const failed: RecordedMeeting = { ...meeting, status: "failed", failureReason: "analysis-failed" };
    const other: RecordedMeeting = { ...meeting, id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e") };
    const shown = { kind: "loaded", meetings: [other, failed], nextBefore: null, earlierUnreachable: false } as const;
    const retried: RecordedMeeting = { ...failed, status: "uploaded", failureReason: null };

    expect(pastMeetingsWithUpdated(shown, retried)).toEqual({ ...shown, meetings: [other, retried] });
  });
});

describe("following the Meetings Kin is working on", () => {
  const uploaded: RecordedMeeting = { ...meeting, status: "uploaded" };
  const processing: RecordedMeeting = {
    ...meeting,
    id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
    status: "processing",
  };
  const failed: RecordedMeeting = { ...uploaded, status: "failed", failureReason: "analysis-failed" };
  const shown = { kind: "loaded", meetings: [uploaded, processing], nextBefore: null, earlierUnreachable: false } as const;

  it("checks them in turn, one at a time, passing over those that are done", () => {
    const summarized: RecordedMeeting = { ...meeting, id: MeetingId.parse("9c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f") };
    const checked = [0, 1, 2].map((checksMade) => meetingToCheck([summarized, uploaded, processing], checksMade));

    expect(checked).toEqual([uploaded.id, processing.id, uploaded.id]);
  });

  it("checks nothing once every Meeting is summarized or failed", () => {
    expect(meetingToCheck([meeting, failed], 3)).toBeUndefined();
    expect(meetingToCheck([], 0)).toBeUndefined();
  });

  it("shows the Meeting as Kin now answers it", () => {
    expect(pastMeetingsAfterCheck(shown, { ok: true, value: failed })).toEqual({ ...shown, meetings: [failed, processing] });
  });

  it.each(["unreachable", "meeting-not-found", "signed-out"] as const)("keeps what's shown when a check ends as %s", (error) => {
    expect(pastMeetingsAfterCheck(shown, { ok: false, error })).toEqual(shown);
  });
});
