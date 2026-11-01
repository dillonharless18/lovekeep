import type { CoupleView, Result } from "@kin/shared";

// Why a call to the Kin API failed. The API port returns these, and this core
// decides what each one leads to.
// Failures any signed-in call can meet: the API no longer accepts the session
// token, or Kin couldn't be reached at all.
export type RequestFailure = "signed-out" | "unreachable";
export type SignInError = "invalid-identity-token" | "unreachable";
export type LoadCoupleError = "couple-not-set-up" | RequestFailure;
export type SetUpCoupleError = "couple-already-set-up" | RequestFailure;
export type UpdateCoupleError = "couple-not-set-up" | RequestFailure;
export type SaveCoupleError = SetUpCoupleError | UpdateCoupleError;

// Why Apple's own sign-in sheet didn't produce a credential.
export type AppleSignInError = "cancelled" | "failed";
// Every way signing in with Apple can end without a session.
export type SignInFailure = AppleSignInError | SignInError;

// Where the session stands, which decides the screens on offer. Apple shares
// someone's name on their first sign-in only, so until setup uses it, the
// name is kept as `suggestedName` through failed attempts and retries.
export type SessionState =
  | { readonly status: "loading" }
  | { readonly status: "unreachable"; readonly suggestedName?: string }
  | { readonly status: "signed-out"; readonly suggestedName?: string }
  | { readonly status: "needs-setup"; readonly sessionToken: string; readonly suggestedName?: string }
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

const withName = (suggestedName: string | undefined) =>
  suggestedName ? { suggestedName } : {};

export const suggestedNameOf = (state: SessionState): string | undefined =>
  "suggestedName" in state ? state.suggestedName : undefined;

// The name for the setup screen: the one Apple just sent, or one kept from an
// earlier attempt.
export const nameToSuggest = (
  fromApple: string | undefined,
  state: SessionState,
): string | undefined => fromApple ?? suggestedNameOf(state);

// On launch, or on a retry, which passes along any name still waiting for setup.
export const afterLaunch = (
  storedToken: string | undefined,
  suggestedName?: string,
): SessionDecision =>
  storedToken
    ? { kind: "check", sessionToken: storedToken, ...withName(suggestedName) }
    : { kind: "show", state: { status: "signed-out", ...withName(suggestedName) } };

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
        state: { status: "needs-setup", sessionToken, ...withName(suggestedName) },
      };
    case "signed-out":
      return { kind: "sign-out" };
    case "unreachable":
      return { kind: "show", state: { status: "unreachable", ...withName(suggestedName) } };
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

// After Kin accepts a sign-in: check where the new session stands, taking the
// name along for the setup screen.
export const afterSignIn = (
  sessionToken: string,
  suggestedName: string | undefined,
): SessionDecision => ({ kind: "check", sessionToken, ...withName(suggestedName) });

// After Kin couldn't complete a sign-in: stay signed out, keeping the name for
// the next attempt, since Apple won't send it again.
export const afterSignInFailed = (suggestedName: string | undefined): SessionDecision => ({
  kind: "show",
  state: { status: "signed-out", ...withName(suggestedName) },
});

// What to tell someone whose sign-in didn't complete. A cancelled Apple sheet
// needs no message.
export const signInMessage = (
  error: SignInFailure,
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
