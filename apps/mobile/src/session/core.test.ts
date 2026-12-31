import { HouseholdId, err, MemberId, ok, type HouseholdView } from "@lovekeep/shared";
import {
  afterExportFailed,
  afterSignedInCallFailed,
  afterAccountEnded,
  afterHouseholdLoaded,
  afterHouseholdSaved,
  afterLaunch,
  afterLoveLanguagesSet,
  afterSignIn,
  afterSignInFailed,
  errorOnceSettled,
  isOvertaken,
  holdsAHousehold,
  isSessionHeld,
  keepsNoRecording,
  nameToSuggest,
  signInMessage,
  suggestedNameOf,
  type SessionState,
} from "./core";

const alexAndSam: HouseholdView = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", loveLanguages: [], linked: true, you: true },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", loveLanguages: [], linked: false, you: false },
  ],
};

describe("afterLaunch", () => {
  it("shows onboarding when no session is stored", () => {
    expect(afterLaunch(undefined)).toEqual({
      kind: "show",
      state: { status: "signed-out" },
    });
  });

  it("checks a stored session against the API", () => {
    expect(afterLaunch("session-1")).toEqual({ kind: "check", sessionToken: "session-1" });
  });

  it("carries a name still waiting for setup into the check, as on a retry", () => {
    expect(afterLaunch("session-1", "Alex")).toEqual({
      kind: "check",
      sessionToken: "session-1",
      suggestedName: "Alex",
    });
  });
});

describe("afterHouseholdLoaded", () => {
  const launching = { status: "loading" } as const;
  const onScreen = { status: "ready", sessionToken: "session-1", household: alexAndSam } as const;

  it("goes home with the Household", () => {
    expect(afterHouseholdLoaded(launching, "session-1", ok(alexAndSam))).toEqual({ kind: "show", state: onScreen });
  });

  it("goes to setup, keeping Apple's suggested name, when there's no Household yet", () => {
    expect(afterHouseholdLoaded(launching, "session-1", err("household-not-set-up"), "Alex")).toEqual({
      kind: "show",
      state: { status: "needs-setup", sessionToken: "session-1", suggestedName: "Alex" },
    });
  });

  it("goes to setup when the Household on screen is gone", () => {
    expect(afterHouseholdLoaded(onScreen, "session-1", err("household-not-set-up"))).toEqual({
      kind: "show",
      state: { status: "needs-setup", sessionToken: "session-1" },
    });
  });

  it("signs out when the API no longer accepts the session", () => {
    expect(afterHouseholdLoaded(launching, "session-1", err("signed-out"))).toEqual({ kind: "sign-out", by: "lovekeep" });
  });

  it("offers a retry when Lovekeep can't be reached and there's no Household to show", () => {
    expect(afterHouseholdLoaded(launching, "session-1", err("unreachable"))).toEqual({
      kind: "show",
      state: { status: "unreachable" },
    });
  });

  it.each([onScreen, { status: "needs-setup", sessionToken: "session-1" } as const])(
    "stays put and reports it when Lovekeep can't be reached once $status",
    (held) => {
      expect(afterHouseholdLoaded(held, "session-1", err("unreachable"))).toEqual({
        kind: "stay",
        problem: "unreachable",
      });
    },
  );
});

describe("holding a Household and keeping recordings", () => {
  it.each<[SessionState, boolean, boolean]>([
    [{ status: "loading" }, false, false],
    [{ status: "unreachable" }, false, false],
    [{ status: "signed-out" }, false, true],
    [{ status: "needs-setup", sessionToken: "session-1" }, false, true],
    [{ status: "ready", sessionToken: "session-1", household: alexAndSam }, true, false],
    [{ status: "ready", sessionToken: "session-2", household: alexAndSam }, false, false],
  ])("in %j, session-1 holds a Household: %s, and the phone keeps no recording: %s", (state, holds, keepsNone) => {
    expect(holdsAHousehold(state, "session-1")).toBe(holds);
    expect(keepsNoRecording(state)).toBe(keepsNone);
  });
});

describe("isSessionHeld", () => {
  it("is true while the app holds the session, with or without a Household", () => {
    expect(isSessionHeld({ status: "ready", sessionToken: "session-1", household: alexAndSam }, "session-1")).toBe(true);
    expect(isSessionHeld({ status: "needs-setup", sessionToken: "session-1" }, "session-1")).toBe(true);
  });

  it("is false once the session ended or someone else signed in", () => {
    expect(isSessionHeld({ status: "signed-out" }, "session-1")).toBe(false);
    expect(isSessionHeld({ status: "ready", sessionToken: "session-2", household: alexAndSam }, "session-1")).toBe(false);
  });
});

describe("isOvertaken", () => {
  it("drops an answer asked for before what's on screen, and takes one asked for since", () => {
    expect(isOvertaken({ askedAt: 1, shownAt: 2 })).toBe(true);
    expect(isOvertaken({ askedAt: 3, shownAt: 2 })).toBe(false);
  });
});

describe("afterHouseholdSaved", () => {
  it("goes home with the saved Household", () => {
    expect(afterHouseholdSaved("session-1", ok(alexAndSam))).toEqual({
      kind: "show",
      state: { status: "ready", sessionToken: "session-1", household: alexAndSam },
    });
  });

  it("stays put and reports it when Lovekeep can't be reached", () => {
    expect(afterHouseholdSaved("session-1", err("unreachable"))).toEqual({
      kind: "stay",
      problem: "unreachable",
    });
  });

  it("signs out when the API no longer accepts the session", () => {
    expect(afterHouseholdSaved("session-1", err("signed-out"))).toEqual({ kind: "sign-out", by: "lovekeep" });
  });

  it.each([
    "household-already-set-up",
    "household-not-set-up",
    "member-not-in-household",
    "email-owned-by-member",
  ] as const)(
    "re-checks where the session stands after %s",
    (error) => {
      expect(afterHouseholdSaved("session-1", err(error))).toEqual({
        kind: "check",
        sessionToken: "session-1",
      });
    },
  );
});

describe("afterLoveLanguagesSet", () => {
  it("holds the Household as saved", () => {
    expect(afterLoveLanguagesSet("session-1", ok(alexAndSam))).toEqual({
      kind: "show",
      state: { status: "ready", sessionToken: "session-1", household: alexAndSam },
    });
  });

  it("signs out when the API no longer accepts the session", () => {
    expect(afterLoveLanguagesSet("session-1", err("signed-out"))).toEqual({ kind: "sign-out", by: "lovekeep" });
  });

  it.each(["unreachable", "rate-limited"] as const)("stays put and reports %s", (error) => {
    expect(afterLoveLanguagesSet("session-1", err(error))).toEqual({ kind: "stay", problem: error });
  });

  it.each([
    ["love-languages-owned-by-member", "love-languages-owned-by-member"],
    ["household-changed", "household-changed"],
    ["member-not-in-household", "member-not-in-household"],
    ["household-not-set-up", "household-changed"],
  ] as const)("looks at the Household again after %s, and reports %s", (error, problem) => {
    expect(afterLoveLanguagesSet("session-1", err(error))).toEqual({ kind: "recheck", sessionToken: "session-1", problem });
  });
});

describe("afterAccountEnded", () => {
  it("signs out, since the API ended this session along with the Household", () => {
    expect(afterAccountEnded("session-1", ok(undefined))).toEqual({ kind: "sign-out", by: "person" });
  });

  it.each(["unreachable", "signed-out"] as const)(
    "stays put and reports it when %s, since nothing was deleted",
    (error) => {
      expect(afterAccountEnded("session-1", err(error))).toEqual({ kind: "stay", problem: error });
    },
  );

  it("signs out when there was no Household left to delete", () => {
    expect(afterAccountEnded("session-1", err("household-not-set-up"))).toEqual({ kind: "sign-out", by: "person" });
  });

  it.each(["last-linked-member", "other-member-linked", "household-changed"] as const)("looks again at who is here when that has changed: %s", (problem) => {
    expect(afterAccountEnded("session-1", err(problem))).toEqual({ kind: "recheck", sessionToken: "session-1", problem });
  });
});

describe("afterExportFailed", () => {
  it.each(["unreachable", "rate-limited"] as const)("stays put and reports it when %s", (error) => {
    expect(afterExportFailed("session-1", error)).toEqual({ kind: "stay", problem: error });
  });

  it("signs out when the API no longer accepts the session", () => {
    expect(afterExportFailed("session-1", "signed-out")).toEqual({ kind: "sign-out", by: "lovekeep" });
  });

  it("re-checks where the session stands when there's no Household to export", () => {
    expect(afterExportFailed("session-1", "household-not-set-up")).toEqual({
      kind: "check",
      sessionToken: "session-1",
    });
  });
});

describe("afterSignedInCallFailed", () => {
  it("signs out when the API no longer accepts the session", () => {
    expect(afterSignedInCallFailed("session-1", "signed-out")).toEqual({ kind: "sign-out", by: "lovekeep" });
  });

  it("checks again when the Household is gone, since the screen is out of date", () => {
    expect(afterSignedInCallFailed("session-1", "household-not-set-up")).toEqual({
      kind: "check",
      sessionToken: "session-1",
    });
  });

  it.each(["unreachable", "no-meeting-schedule", "move-to-past"])(
    "leaves %s to the screen that asked",
    (error) => {
      expect(afterSignedInCallFailed("session-1", error)).toEqual({ kind: "stay", problem: error });
    },
  );
});

describe("errorOnceSettled", () => {
  const held = { status: "ready", sessionToken: "session-1", household: alexAndSam } as const;

  it("offers Try again when Lovekeep says there's no Household but this session still holds one", () => {
    expect(errorOnceSettled(held, "session-1", "household-not-set-up")).toBe("unreachable");
  });

  it.each<[string, SessionState]>([
    ["the session has ended", { status: "signed-out" }],
    ["setup is needed", { status: "needs-setup", sessionToken: "session-1" }],
    ["someone else is signed in", { ...held, sessionToken: "session-2" }],
  ])("keeps the answer once %s", (_, settled) => {
    expect(errorOnceSettled(settled, "session-1", "household-not-set-up")).toBe("household-not-set-up");
  });

  it("keeps any other answer", () => {
    expect(errorOnceSettled(held, "session-1", "signed-out")).toBe("signed-out");
  });
});

describe("afterSignIn", () => {
  it("checks the new session, carrying Apple's suggested name along", () => {
    expect(afterSignIn("session-1", "Alex")).toEqual({
      kind: "check",
      sessionToken: "session-1",
      suggestedName: "Alex",
    });
  });

  it("checks the new session without a name when Apple didn't send one", () => {
    expect(afterSignIn("session-1", undefined)).toEqual({ kind: "check", sessionToken: "session-1" });
  });
});

describe("afterSignInFailed", () => {
  it("stays signed out, keeping Apple's name for the next attempt", () => {
    expect(afterSignInFailed("Alex")).toEqual({
      kind: "show",
      state: { status: "signed-out", suggestedName: "Alex" },
    });
  });

  it("stays signed out when there's no name to keep", () => {
    expect(afterSignInFailed(undefined)).toEqual({
      kind: "show",
      state: { status: "signed-out" },
    });
  });
});

describe("nameToSuggest", () => {
  it("prefers the name Apple just sent", () => {
    expect(nameToSuggest("Sam", { status: "signed-out", suggestedName: "Alex" })).toBe("Sam");
  });

  it("falls back to a name kept from an earlier attempt", () => {
    expect(nameToSuggest(undefined, { status: "signed-out", suggestedName: "Alex" })).toBe("Alex");
  });
});

describe("suggestedNameOf", () => {
  it("reads the name kept by the retry screen", () => {
    expect(suggestedNameOf({ status: "unreachable", suggestedName: "Alex" })).toBe("Alex");
  });

  it("has none once the Household is set up", () => {
    expect(suggestedNameOf({ status: "loading" })).toBeUndefined();
  });
});

describe("signInMessage", () => {
  it("says nothing when the person cancelled", () => {
    expect(signInMessage("cancelled")).toBeUndefined();
  });

  it.each(["failed", "invalid-identity-token"] as const)(
    "says sign-in didn't work when %s",
    (error) => {
      expect(signInMessage(error)).toBe("signIn.failed");
    },
  );

  it("says Lovekeep can't be reached when it can't", () => {
    expect(signInMessage("unreachable")).toBe("common.unreachable");
  });
});
