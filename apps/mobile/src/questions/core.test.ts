import { answersTo, confirmationCounts } from "./core";

describe("answersTo", () => {
  it.each([
    ["delete-action-item", "actionItems.keep", "actionItems.deleteConfirm"],
    ["delete-important-date", "importantDates.keep", "importantDates.removeConfirm"],
    ["remove-topic", "topics.keep", "topics.removeConfirm"],
    ["delete-household", "yourData.cancel", "yourData.confirmDelete"],
    ["leave-household", "yourData.stay", "yourData.leave"],
    ["discard-while-recording", "record.keepRecording", "record.discardConfirm"],
    ["discard-held-recording", "record.keepHeldRecording", "record.discardConfirm"],
    ["leave-during-upload", "record.stayHere", "record.leaveUploadConfirm"],
    ["cancel-join-code", "invite.keepCode", "invite.cancelConfirm"],
    ["decline-join", "invite.goBack", "invite.declineConfirm"],
    ["replace-join-code", "invite.keepCode", "invite.newCodeConfirm"],
    ["end-meeting", "home.keepMeeting", "home.endMeetingConfirm"],
    ["sign-in-again", "yourData.notYet", "yourData.signInAgain"],
    ["sign-out", "yourData.staySignedIn", "yourData.signOut"],
  ] as const)(
    "offers the safe answer to %s first, and the destructive one second",
    (question, safe, destructive) => {
      expect(answersTo(question)).toEqual([
        { kind: "safe", label: safe },
        { kind: "destructive", label: destructive },
      ]);
    },
  );
});

describe("confirmationCounts", () => {
  const askedAt = new Date("2026-11-21T15:00:00.000Z");

  it.each([
    ["at once", "2026-11-21T15:00:00.000Z", false],
    ["just under a second later", "2026-11-21T15:00:00.999Z", false],
    ["a second later", "2026-11-21T15:00:01.000Z", true],
    ["after the phone's clock moved back", "2026-11-21T14:59:00.000Z", false],
  ])("answers a confirmation %s", (_, now, counts) => {
    expect(confirmationCounts(askedAt, new Date(now))).toBe(counts);
  });
});
