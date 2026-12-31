import { HouseholdExport, HouseholdId, MemberId } from "@lovekeep/shared";
import { accountCardFor, accountEndingIn, type YourDataFailure, afterExported, atStakeFrom, backWaitsFor, exportFileFor, failureOffer, isExportFileName, questionBefore, recordingStartedSince } from "./core";

const exported: HouseholdExport = {
  exportedAt: "2026-11-01T09:30:00.000Z",
  household: {
    id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
    language: "en",
    timeZone: "America/New_York",
    members: [
      { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", loveLanguages: [], linked: true },
      { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", loveLanguages: [], linked: false },
    ],
  },
  sections: { topics: [{ title: "Weekend away" }] },
};

describe("exportFileFor", () => {
  it("names the file after the day it was exported", () => {
    expect(exportFileFor(exported).name).toBe("lovekeep-export-2026-11-01.json");
  });

  it("holds the whole export, readable as the same document", () => {
    expect(HouseholdExport.parse(JSON.parse(exportFileFor(exported).contents))).toEqual(exported);
  });

  it("is laid out for a person to read, one value per line", () => {
    expect(exportFileFor(exported).contents).toContain('\n  "exportedAt": "2026-11-01T09:30:00.000Z",\n');
  });
});

describe("afterExported", () => {
  it("shares the file while the app holds the session that asked", () => {
    expect(afterExported({ status: "needs-setup", sessionToken: "session-1" }, "session-1", exported)).toEqual({
      kind: "share",
      file: exportFileFor(exported),
    });
  });

  it.each([
    ["the session ended", { status: "signed-out" }],
    ["someone else signed in", { status: "needs-setup", sessionToken: "session-2" }],
  ] as const)("drops it once %s", (_, held) => {
    expect(afterExported(held, "session-1", exported)).toEqual({ kind: "drop" });
  });
});

describe("isExportFileName", () => {
  it("recognises the files exportFileFor names", () => {
    expect(isExportFileName(exportFileFor(exported).name)).toBe(true);
  });

  it.each(["lovekeep-export-2026-11-01.json.tmp", "notes.json", "lovekeep-export-latest.json", "x-lovekeep-export-2026-11-01.json"])(
    "leaves other files alone: %s",
    (name) => {
      expect(isExportFileName(name)).toBe(false);
    },
  );
});

describe("backWaitsFor", () => {
  it.each(["leave", "delete"] as const)("holds Back while the account is ending: %s", (running) => {
    expect(backWaitsFor(running)).toBe(true);
  });

  it.each(["export", "sign-out", undefined] as const)("leaves Back open when what runs is %s", (running) => {
    expect(backWaitsFor(running)).toBe(false);
  });
});

describe("recordingStartedSince", () => {
  const nothing = { recorderHoldsSomething: false, recordingKept: false, leftBehind: undefined };

  it.each([{ recorderHoldsSomething: true }, { recordingKept: true }])("counts a recording started after Sign out was pressed: %j", (now) => {
    expect(recordingStartedSince({ startedSincePressed: true, ...nothing, ...now })).toBe(true);
  });

  it.each(["upload", "stop"] as const)("counts one started since whose %s is still under way", (leftBehind) => {
    expect(recordingStartedSince({ startedSincePressed: true, ...nothing, leftBehind })).toBe(true);
  });

  it.each(["discard", "start", undefined] as const)("counts nothing once what was started since has nothing to lose: %s", (leftBehind) => {
    expect(recordingStartedSince({ startedSincePressed: true, ...nothing, leftBehind })).toBe(false);
  });

  it.each(["upload", "stop", "discard", "start", undefined] as const)("never counts what was under way when it was pressed: %s", (leftBehind) => {
    expect(recordingStartedSince({ startedSincePressed: false, recorderHoldsSomething: true, recordingKept: true, leftBehind })).toBe(false);
  });
});

describe("atStakeFrom", () => {
  it("is what the recorder still has under way, and only then the recording this phone keeps", () => {
    expect(atStakeFrom("upload", true)).toBe("upload");
    expect(atStakeFrom(undefined, true)).toBe("kept");
    expect(atStakeFrom(undefined, false)).toBeUndefined();
  });
});

describe("accountEndingIn", () => {
  const household = (samLinked: boolean) => ({
    ...exported.household,
    members: exported.household.members.map((member, index) => ({ ...member, linked: index === 0 || samLinked, you: index === 0 })),
  });

  it("is leaving while the partner is linked, and deleting everything once they aren't", () => {
    expect(accountEndingIn(household(true))).toEqual({ kind: "leave", partner: "Sam" });
    expect(accountEndingIn(household(false))).toEqual({ kind: "delete" });
    expect(accountEndingIn(undefined)).toEqual({ kind: "delete" });
  });
});

describe("accountCardFor", () => {
  it("words the card for leaving, naming the partner who keeps the household", () => {
    expect(accountCardFor({ kind: "leave", partner: "Sam" })).toEqual({
      title: "yourData.leaveTitle",
      body: "yourData.leaveCardBody",
      button: "yourData.leave",
      values: { partner: "Sam" },
    });
  });

  it("words the card for deleting, with nobody to name", () => {
    expect(accountCardFor({ kind: "delete" })).toEqual({
      title: "yourData.deleteTitle",
      body: "yourData.deleteBody",
      button: "yourData.delete",
      values: {},
    });
  });
});

describe("questionBefore", () => {
  it.each([
    ["upload", "yourData.stillUploading", "yourData.uploadAfterSessionEnded"],
    ["stop", "yourData.stillStopping", "yourData.stopAfterSessionEnded"],
    ["discard", "yourData.stillClearing", "yourData.stillClearing"],
    ["start", "yourData.stillStarting", "yourData.stillStarting"],
    ["kept", "yourData.keptRecording", "yourData.stopAfterSessionEnded"],
  ] as const)("asks before signing out, or signing in again, over a recorder's %s, and says what is lost", (leftBehind, onSignOut, onSignInAgain) => {
    expect(questionBefore("sign-out", leftBehind)).toEqual({
      asks: "sign-out",
      title: "yourData.signOutQuestion",
      text: onSignOut,
    });
    expect(questionBefore("sign-in-again", leftBehind)).toEqual({
      asks: "sign-in-again",
      title: "yourData.signInAgainQuestion",
      text: onSignInAgain,
    });
  });

  it.each(["sign-out", "sign-in-again"] as const)("asks nothing with nothing under way: %s", (ending) => {
    expect(questionBefore(ending, undefined)).toBeUndefined();
  });

  it.each([undefined, "discard", "start"] as const)("always asks before deleting everything, over %s", (leftBehind) => {
    expect(questionBefore("delete", leftBehind)).toEqual({
      asks: "delete-household",
      title: "yourData.confirmTitle",
      text: "yourData.confirmBody",
    });
  });

  it.each(["upload", "stop"] as const)("adds that the recording is deleted too, over a recorder's %s", (leftBehind) => {
    expect(questionBefore("delete", leftBehind)).toEqual({
      asks: "delete-household",
      title: "yourData.confirmTitle",
      text: "yourData.confirmBody",
      more: "yourData.recordingDeletedToo",
    });
    expect(questionBefore("delete", "kept")?.more).toBe("yourData.keptRecordingDeletedToo");
  });
});

describe("questionBefore leaving", () => {
  const question = { asks: "leave-household", title: "yourData.leaveQuestion", text: "yourData.leaveBody" };

  it("always asks, and adds when a recording goes too", () => {
    expect(questionBefore("leave", undefined)).toEqual(question);
    expect(questionBefore("leave", "upload")).toEqual({ ...question, more: "yourData.recordingDeletedToo" });
    expect(questionBefore("leave", "kept")).toEqual({ ...question, more: "yourData.keptRecordingDeletedToo" });
  });
});

describe("failureOffer", () => {
  it.each(["export", "leave", "delete", "sign-out"] as const)("offers another try when Lovekeep can't be reached: %s", (action) => {
    expect(failureOffer({ action, problem: "unreachable" })).toEqual({ message: "common.unreachable", next: "retry" });
  });

  it("offers another try, after a wait, when the export was rate limited", () => {
    expect(failureOffer({ action: "export", problem: "rate-limited" })).toEqual({
      message: "yourData.exportRateLimited",
      next: "retry",
    });
  });

  it("words a rate-limited sign-out for the phone, not the export", () => {
    expect(failureOffer({ action: "sign-out", problem: "rate-limited" })).toEqual({
      message: "yourData.signOutRateLimited",
      next: "retry",
    });
  });

  it("offers another try when the phone couldn't share the export", () => {
    expect(failureOffer({ action: "export", problem: "share-failed" })).toEqual({
      message: "yourData.shareFailed",
      next: "retry",
    });
  });

  it("offers signing in again when Lovekeep has ended the session", () => {
    expect(failureOffer({ action: "delete", problem: "signed-out" })).toEqual({
      message: "yourData.signInAgainToDelete",
      next: "sign-in-again",
    });
  });

  it("never says a phone signed out as it left couldn't leave", () => {
    expect(failureOffer({ action: "leave", problem: "signed-out" })).toEqual({
      message: "yourData.signInAgainToLeave",
      next: "sign-in-again",
    });
  });

  it("offers another try when the Household changed while it was being deleted", () => {
    expect(failureOffer({ action: "delete", problem: "household-changed" })).toEqual({
      message: "yourData.householdChanged",
      next: "retry",
    });
  });

  it("takes only the problems Lovekeep can have with each action", () => {
    const impossible = [
      // @ts-expect-error an export never ends the session
      { action: "export", problem: "signed-out" },
      // @ts-expect-error signing out never ends the session
      { action: "sign-out", problem: "signed-out" },
      // @ts-expect-error deleting shares nothing
      { action: "delete", problem: "share-failed" },
      // @ts-expect-error deleting is never rate limited
      { action: "delete", problem: "rate-limited" },
    ] satisfies readonly YourDataFailure[];
    expect(impossible).toHaveLength(4);
  });
});
