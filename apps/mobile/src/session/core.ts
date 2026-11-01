import type { CoupleView, Result } from "@kin/shared";
import type { LoadCoupleError, SaveCoupleError, SignInError } from "../api/errors";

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
  | { readonly kind: "check"; readonly sessionToken: string; readonly suggestedName?: string }
  // Forget the stored session token, then show onboarding.
  | { readonly kind: "sign-out" }
  // Keep the current screen and tell the person what went wrong.
  | { readonly kind: "stay"; readonly problem: "unreachable" };

const signedOut: SessionDecision = { kind: "show", state: { status: "signed-out" } };

export const afterLaunch = (storedToken: string | undefined): SessionDecision =>
  storedToken ? { kind: "check", sessionToken: storedToken } : signedOut;

export const afterCoupleLoaded = (
  sessionToken: string,
  loaded: Result<CoupleView, LoadCoupleError>,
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
  saved: Result<CoupleView, SaveCoupleError>,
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

// After Kin accepts a sign-in: check where the new session stands, keeping
// the name Apple shared (on a first sign-in only) for the setup screen.
export const afterSignIn = (sessionToken: string, givenName: string | undefined): SessionDecision => ({
  kind: "check",
  sessionToken,
  ...(givenName ? { suggestedName: givenName } : {}),
});

// What to tell someone whose sign-in didn't complete. A cancelled Apple sheet
// needs no message.
export const signInMessage = (
  error: "cancelled" | "failed" | SignInError,
): "signIn.failed" | "common.unreachable" | undefined => {
  switch (error) {
    case "cancelled":
      return undefined;
    case "unreachable":
      return "common.unreachable";
    case "failed":
    case "invalid-identity-token":
      return "signIn.failed";
  }
};
