import type { HouseholdInviteErrors, HouseholdInviteView, NewHouseholdInvite, Result, WaitingJoinId } from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type CreateHouseholdInviteError = HouseholdInviteErrors["create"] | RequestFailure | "rate-limited";
export type LoadHouseholdInviteError = HouseholdInviteErrors["view"] | RequestFailure;
export type CancelHouseholdInviteError = HouseholdInviteErrors["cancel"] | RequestFailure;
export type ConfirmWaitingJoinError = HouseholdInviteErrors["confirm"] | RequestFailure;
export type DeclineWaitingJoinError = HouseholdInviteErrors["decline"] | RequestFailure;
export type RedeemJoinCodeError = HouseholdInviteErrors["redeem"] | RequestFailure | "rate-limited";
export type WithdrawWaitingJoinError = HouseholdInviteErrors["withdraw"] | RequestFailure | "rate-limited";

type LiveCode = { readonly expiresAt: string; readonly joinCode?: string };

export type WaitingJoinShown = NonNullable<HouseholdInviteView["waitingJoin"]>;

export type InviteShown =
  | { readonly kind: "loading" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "no-code" }
  | ({ readonly kind: "code-out" } & LiveCode)
  | ({ readonly kind: "someone-waiting"; readonly waitingJoin: WaitingJoinShown } & LiveCode);

export type InviteNote =
  | "invite.cancelled"
  | "invite.codeEnded"
  | "invite.declined"
  | "invite.codeStillWorks"
  | "invite.tooManyCodes"
  | "invite.shareFailed"
  | "common.unreachable";

export type HeldInvite = {
  readonly shown: InviteShown;
  readonly note?: InviteNote;
  readonly firstWaitingId?: WaitingJoinId;
};

export type InviteStep = { readonly held: HeldInvite; readonly householdMayHaveChanged: boolean };

export const NOT_LOADED_YET: HeldInvite = { shown: { kind: "loading" } };

const show = (shown: InviteShown, note?: InviteNote): InviteStep => ({
  held: { shown, ...(note && { note }) },
  householdMayHaveChanged: false,
});

const checkingHousehold = (step: InviteStep): InviteStep => ({ ...step, householdMayHaveChanged: true });

export const withoutNote = ({ shown, firstWaitingId }: HeldInvite): HeldInvite => ({
  shown,
  ...(firstWaitingId !== undefined && { firstWaitingId }),
});

const keep = (held: HeldInvite, note?: InviteNote): InviteStep => ({
  held: { ...withoutNote(held), ...(note && { note }) },
  householdMayHaveChanged: false,
});

const sameCodeOut = ({ shown }: HeldInvite, { expiresAt }: HouseholdInviteView) =>
  (shown.kind === "code-out" || shown.kind === "someone-waiting") && shown.expiresAt === expiresAt ? shown : undefined;

const firstWaitingSoFar = (held: HeldInvite, invite: HouseholdInviteView) =>
  (sameCodeOut(held, invite) && held.firstWaitingId) ?? invite.waitingJoin?.id;

export const usedAgain = ({ shown, firstWaitingId }: HeldInvite): boolean =>
  shown.kind === "someone-waiting" && firstWaitingId !== undefined && shown.waitingJoin.id !== firstWaitingId;

const liveInvite = (held: HeldInvite, invite: HouseholdInviteView): InviteShown => {
  const { expiresAt, waitingJoin } = invite;
  const joinCode = sameCodeOut(held, invite)?.joinCode;
  const live = { expiresAt, ...(joinCode !== undefined && { joinCode }) };
  return waitingJoin ? { kind: "someone-waiting", waitingJoin, ...live } : { kind: "code-out", ...live };
};

const noteOnceReached = ({ note }: HeldInvite) => (note === "common.unreachable" ? undefined : note);

const noteOnceLoaded = (held: HeldInvite, now: InviteShown): InviteNote | undefined => {
  const before = held.shown;
  if (before.kind === "someone-waiting" && now.kind === "code-out") return "invite.codeStillWorks";
  return before.kind === now.kind ? noteOnceReached(held) : undefined;
};

export const afterInviteLoaded = (
  held: HeldInvite,
  loaded: Result<HouseholdInviteView, LoadHouseholdInviteError>,
): InviteStep => {
  if (loaded.ok) {
    const shown = liveInvite(held, loaded.value);
    const firstWaitingId = firstWaitingSoFar(held, loaded.value);
    return keep({ shown, ...(firstWaitingId !== undefined && { firstWaitingId }) }, noteOnceLoaded(held, shown));
  }
  const neverLoaded = held.shown.kind === "loading" || held.shown.kind === "unreachable";
  switch (loaded.error) {
    case "no-household-invite":
      return neverLoaded ? show({ kind: "no-code" }) : checkingHousehold(show({ kind: "no-code" }, "invite.codeEnded"));
    case "unreachable":
      return neverLoaded ? show({ kind: "unreachable" }) : keep(held, held.note);
    case "signed-out":
    case "household-not-set-up":
      return keep(held, held.note);
  }
};

export const afterInviteMade = (
  held: HeldInvite,
  made: Result<NewHouseholdInvite, CreateHouseholdInviteError>,
): InviteStep => {
  if (made.ok) return show({ kind: "code-out", ...made.value });
  switch (made.error) {
    case "rate-limited":
      return keep(held, "invite.tooManyCodes");
    case "unreachable":
      return keep(held, "common.unreachable");
    case "every-member-linked":
    case "several-members-unlinked":
      return checkingHousehold(keep(held));
    case "signed-out":
    case "household-not-set-up":
      return keep(held);
  }
};

export const afterInviteCancelled = (
  held: HeldInvite,
  cancelled: Result<void, CancelHouseholdInviteError>,
): InviteStep => {
  if (cancelled.ok) return show({ kind: "no-code" }, "invite.cancelled");
  switch (cancelled.error) {
    case "no-household-invite":
      return checkingHousehold(show({ kind: "no-code" }, "invite.codeEnded"));
    case "unreachable":
      return keep(held, "common.unreachable");
    case "signed-out":
    case "household-not-set-up":
      return keep(held);
  }
};

export const afterHouseholdRechecked = (
  held: HeldInvite,
  step: InviteStep,
  rechecked: Result<void, "unreachable">,
): HeldInvite => (rechecked.ok ? step.held : keep(held, "common.unreachable").held);

export const afterShared = (held: HeldInvite, shared: Result<void, "share-failed">): HeldInvite => {
  if (!shared.ok) return { ...held, note: "invite.shareFailed" };
  return held.note === "invite.shareFailed" ? withoutNote(held) : held;
};

export const offersJoining = ({ shown }: HeldInvite): boolean =>
  shown.kind === "no-code" || shown.kind === "code-out";

export type JoinAnswer = "confirm" | "decline";

type AfterAnswer = { readonly kind: "settled"; readonly step: InviteStep } | { readonly kind: "reload" };

const settled = (step: InviteStep): AfterAnswer => ({ kind: "settled", step });

export const afterJoinAnswered = (
  held: HeldInvite,
  answer: JoinAnswer,
  answered: Result<void, ConfirmWaitingJoinError | DeclineWaitingJoinError>,
): AfterAnswer => {
  if (answered.ok) {
    return settled(
      answer === "confirm" ? checkingHousehold(keep(held)) : show({ kind: "no-code" }, "invite.declined"),
    );
  }
  switch (answered.error) {
    case "no-waiting-join":
      return { kind: "reload" };
    case "unreachable":
      return settled(keep(held, "common.unreachable"));
    case "signed-out":
    case "household-not-set-up":
      return settled(keep(held));
  }
};

export const afterReloaded = (
  held: HeldInvite,
  loaded: Result<HouseholdInviteView, LoadHouseholdInviteError>,
): InviteStep =>
  !loaded.ok && loaded.error === "unreachable" ? keep(held, "common.unreachable") : afterInviteLoaded(held, loaded);

export const someoneIsWaiting = (
  loaded: Result<HouseholdInviteView, LoadHouseholdInviteError> | "not-asked",
): boolean | undefined => {
  if (loaded === "not-asked") return false;
  if (loaded.ok) return loaded.value.waitingJoin !== undefined;
  return loaded.error === "no-household-invite" ? false : undefined;
};

export const inviteCardOnHome = (couple: {
  readonly partnerLinked: boolean;
  readonly someoneWaiting: boolean;
}): "someone-waiting" | "offer" | undefined => {
  if (couple.partnerLinked) return undefined;
  return couple.someoneWaiting ? "someone-waiting" : "offer";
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
    case "someone-waiting":
      return JOIN_CHECK_WAIT_MS;
  }
};

export const noteIsAProblem = (note: InviteNote): boolean => {
  switch (note) {
    case "invite.cancelled":
    case "invite.codeEnded":
    case "invite.declined":
    case "invite.codeStillWorks":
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
