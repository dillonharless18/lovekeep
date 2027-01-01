import type { DeviceErrors, HouseholdErrors, HouseholdView, Result } from "@lovekeep/shared";

export type RequestFailure = "signed-out" | "unreachable";
export type SignInError = "invalid-identity-token" | "unreachable";
export type LoadHouseholdError = HouseholdErrors["get"] | RequestFailure;
export type SetUpHouseholdError = HouseholdErrors["setUp"] | RequestFailure;
export type UpdateHouseholdError = HouseholdErrors["update"] | RequestFailure;
export type SetLoveLanguagesError = HouseholdErrors["setLoveLanguages"] | RequestFailure | "rate-limited";
export type SaveHouseholdError = SetUpHouseholdError | UpdateHouseholdError;
export type LeaveHouseholdError = HouseholdErrors["leave"] | RequestFailure;
export type DeleteHouseholdError = HouseholdErrors["delete"] | RequestFailure;
export type ExportHouseholdError = HouseholdErrors["export"] | RequestFailure | "rate-limited";
export type RegisterDeviceTokenError = DeviceErrors["register"] | RequestFailure;
export type UnregisterDeviceTokenError = DeviceErrors["unregister"] | RequestFailure | "rate-limited";

export type ProviderSignInError = "cancelled" | "failed";
export type SignInFailure = ProviderSignInError | SignInError;

// Apple shares someone's name on their first sign-in only (Google on every
// one), so until setup uses it, the name is kept as `suggestedName` through
// failed attempts and retries.
export type SessionState =
  | { readonly status: "loading" }
  | { readonly status: "unreachable"; readonly suggestedName?: string }
  | { readonly status: "signed-out"; readonly suggestedName?: string }
  | { readonly status: "needs-setup"; readonly sessionToken: string; readonly suggestedName?: string }
  | { readonly status: "ready"; readonly sessionToken: string; readonly household: HouseholdView };

export type StayProblem = "unreachable" | "rate-limited";

export type SessionEndedBy = "person" | "lovekeep";

export type SessionDecision<Problem extends string = "unreachable"> =
  | { readonly kind: "show"; readonly state: SessionState }
  | { readonly kind: "check"; readonly sessionToken: string; readonly suggestedName?: string }
  | { readonly kind: "recheck"; readonly sessionToken: string; readonly problem: Problem }
  | { readonly kind: "sign-out"; readonly by: SessionEndedBy }
  | { readonly kind: "stay"; readonly problem: Problem };

export const sessionTokenOf = (state: SessionState): string | undefined =>
  "sessionToken" in state ? state.sessionToken : undefined;

const withName = (suggestedName: string | undefined) =>
  suggestedName ? { suggestedName } : {};

export const suggestedNameOf = (state: SessionState): string | undefined =>
  "suggestedName" in state ? state.suggestedName : undefined;

export const nameToSuggest = (
  fromProvider: string | undefined,
  state: SessionState,
): string | undefined => fromProvider ?? suggestedNameOf(state);

export const afterLaunch = (
  storedToken: string | undefined,
  suggestedName?: string,
): SessionDecision =>
  storedToken
    ? { kind: "check", sessionToken: storedToken, ...withName(suggestedName) }
    : { kind: "show", state: { status: "signed-out", ...withName(suggestedName) } };

export const afterHouseholdLoaded = (
  held: SessionState,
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
      return { kind: "sign-out", by: "lovekeep" };
    case "unreachable":
      return sessionTokenOf(held) !== undefined
        ? { kind: "stay", problem: "unreachable" }
        : { kind: "show", state: { status: "unreachable", ...withName(suggestedName) } };
  }
};

export const isSessionHeld = (held: SessionState, sessionToken: string): boolean =>
  sessionTokenOf(held) === sessionToken;

export const holdsAHousehold = (held: SessionState, sessionToken: string): boolean =>
  held.status === "ready" && held.sessionToken === sessionToken;

export const keepsNoRecording = ({ status }: SessionState): boolean => status === "signed-out" || status === "needs-setup";

export const isOvertaken = (turns: { readonly askedAt: number; readonly shownAt: number }): boolean =>
  turns.askedAt < turns.shownAt;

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
      return { kind: "sign-out", by: "lovekeep" };
    case "household-already-set-up":
    case "household-not-set-up":
    case "member-not-in-household":
    case "email-owned-by-member":
      return { kind: "check", sessionToken };
  }
};

export type LoveLanguagesProblem = Exclude<SetLoveLanguagesError, "signed-out" | "household-not-set-up">;

export const afterLoveLanguagesSet = (
  sessionToken: string,
  set: Result<HouseholdView, SetLoveLanguagesError>,
): SessionDecision<LoveLanguagesProblem> => {
  if (set.ok) return { kind: "show", state: { status: "ready", sessionToken, household: set.value } };
  switch (set.error) {
    case "signed-out":
      return { kind: "sign-out", by: "lovekeep" };
    case "unreachable":
    case "rate-limited":
      return { kind: "stay", problem: set.error };
    case "household-not-set-up":
      return { kind: "recheck", sessionToken, problem: "household-changed" };
    case "household-changed":
    case "member-not-in-household":
    case "love-languages-owned-by-member":
      return { kind: "recheck", sessionToken, problem: set.error };
  }
};

export const afterExportFailed = (
  sessionToken: string,
  error: ExportHouseholdError,
): SessionDecision<StayProblem> => {
  switch (error) {
    case "unreachable":
    case "rate-limited":
      return { kind: "stay", problem: error };
    case "signed-out":
      return { kind: "sign-out", by: "lovekeep" };
    case "household-not-set-up":
      return { kind: "check", sessionToken };
  }
};

export const afterSignedInCallFailed = <E extends string>(
  sessionToken: string,
  error: E,
): SessionDecision<E> => {
  switch (error) {
    case "signed-out":
      return { kind: "sign-out", by: "lovekeep" };
    case "household-not-set-up":
      return { kind: "check", sessionToken };
    default:
      return { kind: "stay", problem: error };
  }
};

export const errorOnceSettled = <E extends string>(
  held: SessionState,
  sessionToken: string,
  error: E,
): E | "unreachable" => (error === "household-not-set-up" && holdsAHousehold(held, sessionToken) ? "unreachable" : error);

export type EndAccountRefusal = "last-linked-member" | "other-member-linked" | "household-changed";

export const afterAccountEnded = <Refusal extends EndAccountRefusal>(
  sessionToken: string,
  ended: Result<void, Refusal | "household-not-set-up" | RequestFailure>,
): SessionDecision<Refusal | RequestFailure> => {
  if (ended.ok || ended.error === "household-not-set-up") return { kind: "sign-out", by: "person" };
  switch (ended.error) {
    case "unreachable":
    case "signed-out":
      return { kind: "stay", problem: ended.error };
    default:
      return { kind: "recheck", sessionToken, problem: ended.error };
  }
};

export const afterSignIn = (
  sessionToken: string,
  suggestedName: string | undefined,
): SessionDecision => ({ kind: "check", sessionToken, ...withName(suggestedName) });

export const afterSignInFailed = (suggestedName: string | undefined): SessionDecision => ({
  kind: "show",
  state: { status: "signed-out", ...withName(suggestedName) },
});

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
