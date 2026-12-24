import type { HouseholdInviteErrors, HouseholdInviteView, NewHouseholdInvite, Result } from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type CreateHouseholdInviteError = HouseholdInviteErrors["create"] | RequestFailure | "rate-limited";
export type LoadHouseholdInviteError = HouseholdInviteErrors["view"] | RequestFailure;
export type CancelHouseholdInviteError = HouseholdInviteErrors["cancel"] | RequestFailure;
export type ConfirmWaitingJoinError = HouseholdInviteErrors["confirm"] | RequestFailure;
export type DeclineWaitingJoinError = HouseholdInviteErrors["decline"] | RequestFailure;
export type RedeemJoinCodeError = HouseholdInviteErrors["redeem"] | RequestFailure | "rate-limited";
export type WithdrawWaitingJoinError = HouseholdInviteErrors["withdraw"] | RequestFailure | "rate-limited";

export type InviteShown =
  | { readonly kind: "loading" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "no-code" }
  | { readonly kind: "code-out"; readonly expiresAt: string; readonly joinCode?: string };

export type InviteNote =
  | "invite.cancelled"
  | "invite.codeEnded"
  | "invite.tooManyCodes"
  | "invite.shareFailed"
  | "common.unreachable";

export type HeldInvite = { readonly shown: InviteShown; readonly note?: InviteNote };

export type InviteStep = { readonly held: HeldInvite; readonly householdMayHaveChanged: boolean };

export const NOT_LOADED_YET: HeldInvite = { shown: { kind: "loading" } };

const show = (shown: InviteShown, note?: InviteNote): InviteStep => ({
  held: { shown, ...(note && { note }) },
  householdMayHaveChanged: false,
});

const checkingHousehold = (step: InviteStep): InviteStep => ({ ...step, householdMayHaveChanged: true });

export const withoutNote = ({ shown }: HeldInvite): HeldInvite => ({ shown });

const joinCodeStillGood = ({ shown }: HeldInvite, { expiresAt }: HouseholdInviteView) =>
  shown.kind === "code-out" && shown.expiresAt === expiresAt ? shown.joinCode : undefined;

const codeOut = (expiresAt: string, joinCode: string | undefined): InviteShown => ({
  kind: "code-out",
  expiresAt,
  ...(joinCode !== undefined && { joinCode }),
});

const noteOnceReached = ({ note }: HeldInvite) => (note === "common.unreachable" ? undefined : note);

export const afterInviteLoaded = (
  held: HeldInvite,
  loaded: Result<HouseholdInviteView, LoadHouseholdInviteError>,
): InviteStep => {
  if (loaded.ok) return show(codeOut(loaded.value.expiresAt, joinCodeStillGood(held, loaded.value)), noteOnceReached(held));
  const neverLoaded = held.shown.kind === "loading" || held.shown.kind === "unreachable";
  switch (loaded.error) {
    case "no-household-invite":
      return neverLoaded ? show({ kind: "no-code" }) : checkingHousehold(show({ kind: "no-code" }, "invite.codeEnded"));
    case "unreachable":
      return neverLoaded ? show({ kind: "unreachable" }) : show(held.shown, held.note);
    case "signed-out":
    case "household-not-set-up":
      return show(held.shown, held.note);
  }
};

export const afterInviteMade = (
  { shown }: HeldInvite,
  made: Result<NewHouseholdInvite, CreateHouseholdInviteError>,
): InviteStep => {
  if (made.ok) return show(codeOut(made.value.expiresAt, made.value.joinCode));
  switch (made.error) {
    case "rate-limited":
      return show(shown, "invite.tooManyCodes");
    case "unreachable":
      return show(shown, "common.unreachable");
    case "every-member-linked":
    case "several-members-unlinked":
      return checkingHousehold(show(shown));
    case "signed-out":
    case "household-not-set-up":
      return show(shown);
  }
};

export const afterInviteCancelled = (
  { shown }: HeldInvite,
  cancelled: Result<void, CancelHouseholdInviteError>,
): InviteStep => {
  if (cancelled.ok) return show({ kind: "no-code" }, "invite.cancelled");
  switch (cancelled.error) {
    case "no-household-invite":
      return checkingHousehold(show({ kind: "no-code" }, "invite.codeEnded"));
    case "unreachable":
      return show(shown, "common.unreachable");
    case "signed-out":
    case "household-not-set-up":
      return show(shown);
  }
};

export const afterShared = (held: HeldInvite, shared: Result<void, "share-failed">): HeldInvite => {
  if (!shared.ok) return { ...held, note: "invite.shareFailed" };
  return held.note === "invite.shareFailed" ? withoutNote(held) : held;
};

export const JOIN_CHECK_WAIT_MS = 5000;

export const inviteCheckWaitMs = ({ shown }: HeldInvite): number | undefined => {
  switch (shown.kind) {
    case "loading":
      return 0;
    case "no-code":
      return undefined;
    case "unreachable":
    case "code-out":
      return JOIN_CHECK_WAIT_MS;
  }
};

export const noteIsAProblem = (note: InviteNote): boolean => {
  switch (note) {
    case "invite.cancelled":
    case "invite.codeEnded":
      return false;
    case "invite.tooManyCodes":
    case "invite.shareFailed":
    case "common.unreachable":
      return true;
  }
};

export const spokenJoinCode = (joinCode: string): string =>
  joinCode
    .split("-")
    .map((group) => [...group].join(" "))
    .join(", ");
