import type { HouseholdErrors, HouseholdView, Result } from "@kin/shared";

// Why a call to the Kin API failed. The API port returns these, and this core
// decides what each one leads to.
// Failures any signed-in call can meet: the API no longer accepts the session
// token, or Kin couldn't be reached at all.
export type RequestFailure = "signed-out" | "unreachable";
export type SignInError = "invalid-identity-token" | "unreachable";
export type LoadHouseholdError = HouseholdErrors["get"] | RequestFailure;
export type SetUpHouseholdError = HouseholdErrors["setUp"] | RequestFailure;
export type UpdateHouseholdError = HouseholdErrors["update"] | RequestFailure;
export type SaveHouseholdError = SetUpHouseholdError | UpdateHouseholdError;
export type DeleteHouseholdError = HouseholdErrors["delete"] | RequestFailure;
// Kin allows a few exports a minute.
export type ExportHouseholdError = HouseholdErrors["export"] | RequestFailure | "rate-limited";

// Why an identity provider's own sign-in sheet didn't produce a credential.
export type ProviderSignInError = "cancelled" | "failed";
// Every way signing in with Apple or Google can end without a session.
export type SignInFailure = ProviderSignInError | SignInError;

// Where the session stands, which decides the screens on offer. Apple shares
// someone's name on their first sign-in only (Google on every one), so until
// setup uses it, the name is kept as `suggestedName` through failed attempts
// and retries.
export type SessionState =
  | { readonly status: "loading" }
  | { readonly status: "unreachable"; readonly suggestedName?: string }
  | { readonly status: "signed-out"; readonly suggestedName?: string }
  | { readonly status: "needs-setup"; readonly sessionToken: string; readonly suggestedName?: string }
  | { readonly status: "ready"; readonly sessionToken: string; readonly household: HouseholdView };

// Why the shell stays on the current screen.
export type StayProblem = "unreachable" | "rate-limited";

// What the shell does next. Most events can only stay because Kin couldn't
// be reached; an export can also stay because it was asked for too often.
export type SessionDecision<Problem extends StayProblem = "unreachable"> =
  | { readonly kind: "show"; readonly state: SessionState }
  // Ask the API for this session's Household, then decide with afterHouseholdLoaded.
  | { readonly kind: "check"; readonly sessionToken: string; readonly suggestedName?: string }
  // Forget the stored session token, then show onboarding.
  | { readonly kind: "sign-out" }
  // Keep the current screen and tell the person what went wrong.
  | { readonly kind: "stay"; readonly problem: Problem };

const withName = (suggestedName: string | undefined) =>
  suggestedName ? { suggestedName } : {};

export const suggestedNameOf = (state: SessionState): string | undefined =>
  "suggestedName" in state ? state.suggestedName : undefined;

// The name for the setup screen: the one the provider just sent, or one kept
// from an earlier attempt.
export const nameToSuggest = (
  fromProvider: string | undefined,
  state: SessionState,
): string | undefined => fromProvider ?? suggestedNameOf(state);

// On launch, or on a retry, which passes along any name still waiting for setup.
export const afterLaunch = (
  storedToken: string | undefined,
  suggestedName?: string,
): SessionDecision =>
  storedToken
    ? { kind: "check", sessionToken: storedToken, ...withName(suggestedName) }
    : { kind: "show", state: { status: "signed-out", ...withName(suggestedName) } };

export const afterHouseholdLoaded = (
  sessionToken: string,
  loaded: Result<HouseholdView, LoadHouseholdError>,
  suggestedName?: string,
): SessionDecision => {
  if (loaded.ok) {
    return { kind: "show", state: { status: "ready", sessionToken, household: loaded.value } };
  }
  switch (loaded.error) {
    case "household-not-set-up":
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

// After setting up or editing the Household. A Household that turns out to
// exist already, or not to exist, or not to hold a Member the edit named, or to
// have a linked partner whose email only they can change, means the screen is
// out of date: check again.
export const afterHouseholdSaved = (
  sessionToken: string,
  saved: Result<HouseholdView, SaveHouseholdError>,
): SessionDecision => {
  if (saved.ok) {
    return { kind: "show", state: { status: "ready", sessionToken, household: saved.value } };
  }
  switch (saved.error) {
    case "unreachable":
      return { kind: "stay", problem: "unreachable" };
    case "signed-out":
      return { kind: "sign-out" };
    case "household-already-set-up":
    case "household-not-set-up":
    case "member-not-in-household":
    case "email-owned-by-member":
      return { kind: "check", sessionToken };
  }
};

// After exporting the Household didn't work. No Household to export means
// the screen is out of date: check again.
export const afterExportFailed = (
  sessionToken: string,
  error: ExportHouseholdError,
): SessionDecision<StayProblem> => {
  switch (error) {
    case "unreachable":
    case "rate-limited":
      return { kind: "stay", problem: error };
    case "signed-out":
      return { kind: "sign-out" };
    case "household-not-set-up":
      return { kind: "check", sessionToken };
  }
};

// After a call a signed-in screen made, such as one to the Meeting Schedule,
// failed. Losing the session signs the phone out, and a Household that's gone
// means the screen is out of date: check again. Anything else stays with the
// screen that asked, to tell the person.
export const afterSignedInCallFailed = <E extends string>(
  sessionToken: string,
  error: E,
): SessionDecision | { readonly kind: "stay"; readonly problem: E } => {
  switch (error) {
    case "signed-out":
      return { kind: "sign-out" };
    case "household-not-set-up":
      return { kind: "check", sessionToken };
    default:
      return { kind: "stay", problem: error };
  }
};

// After asking Kin to delete the Household. Whether this request deleted it
// or an earlier one did (household-not-set-up), the API has ended this
// session too, so the phone signs out and starts again at onboarding.
export const afterHouseholdDeleted = (deleted: Result<void, DeleteHouseholdError>): SessionDecision => {
  if (deleted.ok) return { kind: "sign-out" };
  switch (deleted.error) {
    case "unreachable":
      return { kind: "stay", problem: "unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return { kind: "sign-out" };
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

// What to tell someone whose sign-in didn't complete. A cancelled sign-in
// sheet needs no message.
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
