import { HouseholdId, isRecordedStatus, MeetingId, MeetingStatus, MemberId, type HouseholdView, type MeetingView } from "@lovekeep/shared";
import {
  dueDay,
  finishedASummary,
  pastMeetingsWithUpdated,
  retryOutcome,
  isLeftToTheSession,
  meetingDay,
  meetingStart,
  meetingToCheck,
  checksAfter,
  checksStartedAgain,
  checkWaitMs,
  NO_CHECKS_YET,
  pastMeetingRowShown,
  isRecorded,
  recordedMeetingShown,
  ownerShown,
  pastMeetingsAfterCheck,
  pastMeetingsAfterLoading,
  pastMeetingsWithEarlier,
  readingAfterLoading,
  type PastMeetingsShown,
  type RecordedMeeting,
} from "./core";

const meeting: RecordedMeeting = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  status: "summarized",
  startedAt: "2026-11-30T00:30:00.000Z",
  consent: null,
  failureReason: null,
};
const anotherMeetingId = MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e");

const shownWith = (meetings: readonly RecordedMeeting[]): PastMeetingsShown => ({
  kind: "loaded",
  meetings,
  nextBefore: null,
  earlierUnreachable: false,
});

describe("pastMeetingsAfterLoading", () => {
  it("shows the Meetings Lovekeep listed, and where the earlier ones start", () => {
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

  it("offers a retry when Lovekeep can't be reached", () => {
    expect(pastMeetingsAfterLoading({ ok: false, error: "unreachable" })).toEqual({ kind: "unreachable" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(pastMeetingsAfterLoading({ ok: false, error })).toBeUndefined();
  });
});

describe("pastMeetingsWithEarlier", () => {
  const shown = { kind: "loaded", meetings: [meeting], nextBefore: meeting.startedAt, earlierUnreachable: true } as const;
  const earlier: MeetingView = { ...meeting, id: MeetingId.parse("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e") };

  it("adds the earlier Meetings after those shown, and clears a failure to reach Lovekeep", () => {
    expect(pastMeetingsWithEarlier(shown, meeting.startedAt, { ok: true, value: { meetings: [earlier], nextBefore: null } })).toEqual({
      kind: "loaded",
      meetings: [meeting, earlier],
      nextBefore: null,
      earlierUnreachable: false,
    });
  });

  it("leaves out an earlier Meeting still in progress", () => {
    const inProgress: MeetingView = { ...earlier, status: "in-progress" };

    expect(pastMeetingsWithEarlier(shown, meeting.startedAt, { ok: true, value: { meetings: [inProgress], nextBefore: null } })).toEqual({
      ...shown,
      nextBefore: null,
      earlierUnreachable: false,
    });
  });

  it("keeps what's shown, and says Lovekeep couldn't be reached", () => {
    expect(pastMeetingsWithEarlier({ ...shown, earlierUnreachable: false }, meeting.startedAt, { ok: false, error: "unreachable" })).toEqual(shown);
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(pastMeetingsWithEarlier(shown, meeting.startedAt, { ok: false, error })).toEqual(shown);
  });

  it("keeps what's shown when the list was reloaded meanwhile and now ends elsewhere", () => {
    const reloaded = { ...shown, nextBefore: "2026-12-07T00:30:00.000Z" };
    const earlierPage = { ok: true, value: { meetings: [earlier], nextBefore: null } } as const;

    expect(pastMeetingsWithEarlier(reloaded, meeting.startedAt, earlierPage)).toEqual(reloaded);
    expect(pastMeetingsWithEarlier(reloaded, meeting.startedAt, { ok: false, error: "unreachable" })).toEqual(reloaded);
  });
});

describe("isLeftToTheSession", () => {
  it("leaves a sign-out and a missing Household to the session, and nothing else", () => {
    expect(isLeftToTheSession("signed-out")).toBe(true);
    expect(isLeftToTheSession("household-not-set-up")).toBe(true);
    expect(isLeftToTheSession("unreachable")).toBe(false);
  });
});

const recordedStatuses = MeetingStatus.options.filter(isRecordedStatus);

describe("recordedMeetingShown", () => {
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
  it("shows what Lovekeep gave", () => {
    expect(readingAfterLoading({ ok: true, value: "the Summary" })).toEqual({ kind: "loaded", value: "the Summary" });
  });

  it("offers a retry when Lovekeep can't be reached", () => {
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
  const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", loveLanguages: [], linked: true, you: true };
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
    "gives the reason it failed as %s and offers to try again, since Lovekeep kept its recording",
    (reason) => {
      expect(recordedMeetingShown(failedAs(reason))).toMatchObject({
        statusLineKey: `meetings.failures.${reason}`,
        offersRetry: true,
      });
    },
  );

  it.each(["audio-missing", "audio-empty", "audio-too-large", "too-many-attempts"] as const)(
    "gives the reason it failed as %s, offering no retry Lovekeep would refuse",
    (reason) => {
      expect(recordedMeetingShown(failedAs(reason))).toMatchObject({
        statusLineKey: `meetings.failures.${reason}`,
        offersRetry: false,
      });
    },
  );

  it("says only that it failed, and offers to try again, when Lovekeep gave no reason", () => {
    expect(recordedMeetingShown(failedAs(null))).toMatchObject({
      statusLineKey: "meetings.recorded.failed",
      offersRetry: true,
    });
  });

  it.each(recordedStatuses.filter((status) => status !== "failed"))(
    "gives its status, no reason and no retry for a Meeting %s",
    (status) => {
      expect(recordedMeetingShown({ ...meeting, status })).toMatchObject({
        statusLineKey: `meetings.recorded.${status}`,
        offersRetry: false,
      });
    },
  );
});

describe("retryOutcome", () => {
  const uploaded: MeetingView = { ...meeting, status: "uploaded" };

  it("shows the Meeting Lovekeep took back for processing", () => {
    expect(retryOutcome({ ok: true, value: uploaded })).toEqual({ kind: "retried", meeting: uploaded });
  });

  it("shows the Meeting as Lovekeep answered it, failed again when another retry lost its race", () => {
    const failedAgain: MeetingView = { ...meeting, status: "failed", failureReason: "analysis-failed" };

    expect(retryOutcome({ ok: true, value: failedAgain })).toEqual({ kind: "retried", meeting: failedAgain });
  });

  it("reloads the list when Lovekeep answers with a Meeting no longer recorded", () => {
    expect(retryOutcome({ ok: true, value: { ...meeting, status: "in-progress" } })).toEqual({ kind: "reload" });
  });

  it("says Lovekeep has already used the free Meeting, keeping Try again for once you subscribe", () => {
    expect(retryOutcome({ ok: false, error: "no-entitlement" })).toEqual({
      kind: "refused",
      key: "meetings.retryRefusals.no-entitlement",
    });
  });

  it.each(["too-many-attempts", "audio-gone"] as const)(
    "says why Lovekeep refused it as %s, ending the offer to try again",
    (error) => {
      expect(retryOutcome({ ok: false, error })).toEqual({ kind: "ended", key: `meetings.retryRefusals.${error}` });
    },
  );

  it("says Lovekeep couldn't be reached, leaving the Try again in place", () => {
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
    const other: RecordedMeeting = { ...meeting, id: anotherMeetingId };
    const retried: RecordedMeeting = { ...failed, status: "uploaded", failureReason: null };

    expect(pastMeetingsWithUpdated(shownWith([other, failed]), retried)).toEqual(shownWith([other, retried]));
  });
});

describe("pastMeetingRowShown", () => {
  const failed: RecordedMeeting = { ...meeting, status: "failed", failureReason: "transcription-failed" };
  const itsOwnReason = { statusLineKey: "meetings.failures.transcription-failed", offersRetry: true };

  it("leaves the refusal as the one reason once the offer to try again has ended", () => {
    const refused = { kind: "ended", key: "meetings.retryRefusals.too-many-attempts" } as const;

    expect(pastMeetingRowShown(failed, refused)).toMatchObject({ statusLineKey: undefined, offersRetry: false });
  });

  it.each(["meetings.retryRefusals.no-entitlement", "common.unreachable"] as const)(
    "keeps why the Meeting failed, and Try again, when this try was refused as %s",
    (key) => {
      expect(pastMeetingRowShown(failed, { kind: "refused", key })).toMatchObject(itsOwnReason);
    },
  );

  it("says why a try was refused only while the Meeting is failed", () => {
    const refused = { kind: "refused", key: "common.unreachable" } as const;

    expect(pastMeetingRowShown(failed, refused).refusalKey).toBe("common.unreachable");
    expect(pastMeetingRowShown({ ...failed, status: "processing" }, refused).refusalKey).toBeUndefined();
  });

  it("keeps why the Meeting failed when no try was refused", () => {
    expect(pastMeetingRowShown(failed, undefined)).toMatchObject(itsOwnReason);
  });
});

describe("following the Meetings Lovekeep is working on", () => {
  const uploaded: RecordedMeeting = { ...meeting, status: "uploaded" };
  const processing: RecordedMeeting = { ...meeting, id: anotherMeetingId, status: "processing" };
  const failed: RecordedMeeting = { ...uploaded, status: "failed", failureReason: "analysis-failed" };
  const stillUploaded = { ok: true, value: uploaded } as const;
  const unreachable = { ok: false, error: "unreachable" } as const;

  it("checks them in turn, one at a time, passing over those that are done", () => {
    const summarized: RecordedMeeting = { ...meeting, id: MeetingId.parse("9c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f") };
    const checked = [0, 1, 2].map((turn) =>
      meetingToCheck([summarized, uploaded, processing], { ...NO_CHECKS_YET, turn }),
    );

    expect(checked).toEqual([uploaded, processing, uploaded]);
  });

  it("finds a Summary finished only when a check answers that the Meeting is summarized", () => {
    expect(finishedASummary({ ok: true, value: meeting })).toBe(true);
    expect(finishedASummary(stillUploaded)).toBe(false);
    expect(finishedASummary(unreachable)).toBe(false);
  });

  it("checks nothing once every Meeting is summarized or failed", () => {
    expect(meetingToCheck([meeting, failed], { ...NO_CHECKS_YET, turn: 3 })).toBeUndefined();
    expect(meetingToCheck([], NO_CHECKS_YET)).toBeUndefined();
  });

  it("waits 3 seconds, doubling to at most 30 while checks change nothing", () => {
    const waits = [0, 1, 2, 3, 4, 50].map((unchangedInARow) => checkWaitMs({ turn: 0, unchangedInARow }));

    expect(waits).toEqual([3000, 6000, 12_000, 24_000, 30_000, 30_000]);
  });

  it.each([
    ["the same status", stillUploaded],
    ["a failure to reach Lovekeep", unreachable],
  ] as const)("counts %s as a check that changed nothing, and moves on to the next turn", (_, answer) => {
    expect(checksAfter({ turn: 4, unchangedInARow: 2 }, uploaded, answer)).toEqual({ turn: 5, unchangedInARow: 3 });
  });

  it.each([
    ["a new status", { ok: true, value: { ...uploaded, status: "processing" } }],
    ["a Meeting that's gone", { ok: false, error: "meeting-not-found" }],
  ] as const)("starts the wait again after %s, keeping the turns", (_, answer) => {
    expect(checksAfter({ turn: 4, unchangedInARow: 2 }, uploaded, answer)).toEqual({ turn: 5, unchangedInARow: 0 });
  });

  it("keeps whose turn it is when the wait starts again", () => {
    expect(checksStartedAgain({ turn: 5, unchangedInARow: 3 })).toEqual({ turn: 5, unchangedInARow: 0 });
  });

  it("shows the Meeting as Lovekeep now answers it", () => {
    expect(pastMeetingsAfterCheck(shownWith([uploaded, processing]), uploaded.id, { ok: true, value: failed })).toEqual(
      shownWith([failed, processing]),
    );
  });

  it("takes a Meeting that's gone off the list", () => {
    const gone = { ok: false, error: "meeting-not-found" } as const;

    expect(pastMeetingsAfterCheck(shownWith([uploaded, processing]), uploaded.id, gone)).toEqual(shownWith([processing]));
  });

  it.each(["unreachable", "signed-out"] as const)("keeps what's shown when a check ends as %s", (error) => {
    const shown = shownWith([uploaded, processing]);

    expect(pastMeetingsAfterCheck(shown, uploaded.id, { ok: false, error })).toEqual(shown);
  });
});
