import { CoupleId, err, MemberId, ok, type CoupleView } from "@kin/shared";
import {
  afterCoupleLoaded,
  afterCoupleSaved,
  afterLaunch,
  afterSignIn,
  afterSignInFailed,
  nameToSuggest,
  signInMessage,
  suggestedNameOf,
} from "./core";

const alexAndSam: CoupleView = {
  id: CoupleId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", linked: true, you: true },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", linked: false, you: false },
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

describe("afterCoupleLoaded", () => {
  it("goes home with the Couple", () => {
    expect(afterCoupleLoaded("session-1", ok(alexAndSam))).toEqual({
      kind: "show",
      state: { status: "ready", sessionToken: "session-1", couple: alexAndSam },
    });
  });

  it("goes to setup, keeping Apple's suggested name, when there's no Couple yet", () => {
    expect(afterCoupleLoaded("session-1", err("couple-not-set-up"), "Alex")).toEqual({
      kind: "show",
      state: { status: "needs-setup", sessionToken: "session-1", suggestedName: "Alex" },
    });
  });

  it("signs out when the API no longer accepts the session", () => {
    expect(afterCoupleLoaded("session-1", err("signed-out"))).toEqual({ kind: "sign-out" });
  });

  it("offers a retry when Kin can't be reached", () => {
    expect(afterCoupleLoaded("session-1", err("unreachable"))).toEqual({
      kind: "show",
      state: { status: "unreachable" },
    });
  });
});

describe("afterCoupleSaved", () => {
  it("goes home with the saved Couple", () => {
    expect(afterCoupleSaved("session-1", ok(alexAndSam))).toEqual({
      kind: "show",
      state: { status: "ready", sessionToken: "session-1", couple: alexAndSam },
    });
  });

  it("stays put and reports it when Kin can't be reached", () => {
    expect(afterCoupleSaved("session-1", err("unreachable"))).toEqual({
      kind: "stay",
      problem: "unreachable",
    });
  });

  it("signs out when the API no longer accepts the session", () => {
    expect(afterCoupleSaved("session-1", err("signed-out"))).toEqual({ kind: "sign-out" });
  });

  it.each(["couple-already-set-up", "couple-not-set-up"] as const)(
    "re-checks where the session stands after %s",
    (error) => {
      expect(afterCoupleSaved("session-1", err(error))).toEqual({
        kind: "check",
        sessionToken: "session-1",
      });
    },
  );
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

  it("has none once the Couple is set up", () => {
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

  it("says Kin can't be reached when it can't", () => {
    expect(signInMessage("unreachable")).toBe("common.unreachable");
  });
});
