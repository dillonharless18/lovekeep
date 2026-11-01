import type { CoupleView, Result } from "@kin/shared";

// Where the session stands, which decides the screens on offer.
export type SessionState =
  | { readonly status: "loading" }
  | { readonly status: "unreachable" }
  | { readonly status: "signed-out" }
  | {
      readonly status: "needs-setup";
      readonly sessionToken: string;
      // From Apple, on a first sign-in only.
      readonly suggestedName?: string;
    }
  | { readonly status: "ready"; readonly sessionToken: string; readonly couple: CoupleView };

// What the shell does next.
export type SessionDecision =
  | { readonly kind: "show"; readonly state: SessionState }
  // Ask the API for this session's Couple, then decide with afterCoupleLoaded.
  | { readonly kind: "check"; readonly sessionToken: string }
  // Forget the stored session token, then show onboarding.
  | { readonly kind: "sign-out" }
  // Keep the current screen and tell the person what went wrong.
  | { readonly kind: "stay"; readonly problem: "unreachable" };

const signedOut: SessionDecision = { kind: "show", state: { status: "signed-out" } };

export const afterLaunch = (storedToken: string | undefined): SessionDecision =>
  storedToken ? { kind: "check", sessionToken: storedToken } : signedOut;

export const afterCoupleLoaded = (
  sessionToken: string,
  loaded: Result<CoupleView, "couple-not-set-up" | "signed-out" | "unreachable">,
  suggestedName?: string,
): SessionDecision => {
  if (loaded.ok) {
    return { kind: "show", state: { status: "ready", sessionToken, couple: loaded.value } };
  }
  switch (loaded.error) {
    case "couple-not-set-up":
      return {
        kind: "show",
        state: {
          status: "needs-setup",
          sessionToken,
          ...(suggestedName ? { suggestedName } : {}),
        },
      };
    case "signed-out":
      return { kind: "sign-out" };
    case "unreachable":
      return { kind: "show", state: { status: "unreachable" } };
  }
};

// After setting up or editing the Couple. A Couple that turns out to exist
// already, or not to exist, means the screen is out of date: check again.
export const afterCoupleSaved = (
  sessionToken: string,
  saved: Result<
    CoupleView,
    "couple-already-set-up" | "couple-not-set-up" | "signed-out" | "unreachable"
  >,
): SessionDecision => {
  if (saved.ok) {
    return { kind: "show", state: { status: "ready", sessionToken, couple: saved.value } };
  }
  switch (saved.error) {
    case "unreachable":
      return { kind: "stay", problem: "unreachable" };
    case "signed-out":
      return { kind: "sign-out" };
    case "couple-already-set-up":
    case "couple-not-set-up":
      return { kind: "check", sessionToken };
  }
};

// What to tell someone whose Apple sign-in Kin couldn't complete.
export const signInProblem = (
  error: "invalid-identity-token" | "unreachable",
): "failed" | "unreachable" => (error === "unreachable" ? "unreachable" : "failed");
