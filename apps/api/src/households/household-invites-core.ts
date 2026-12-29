import {
  err,
  formatJoinCode,
  HOUSEHOLD_INVITE_LIFETIME_MS,
  ok,
  type HouseholdId,
  type HouseholdInviteErrors,
  type HouseholdInviteView,
  type JoinCode,
  type JoinProgress,
  type MemberId,
  type NewHouseholdInvite,
  type Result,
  type WaitingJoinId,
} from "@lovekeep/shared";
import { sameIdentity, type Identity } from "../sessions/core";
import { toHouseholdView, type Household } from "./core";

export type HouseholdInvite = {
  readonly householdId: HouseholdId;
  readonly memberId: MemberId;
  readonly expiresAt: Date;
};

export type WaitingJoin = {
  readonly id: WaitingJoinId;
  readonly joiner: Identity;
  readonly redeemedAt: Date;
};

export type StoredHouseholdInvite = HouseholdInvite & { readonly waitingJoin?: WaitingJoin };

export type ReplaceConflict = "household-gone" | "member-already-linked" | "household-being-deleted";
export type RedeemConflict = "not-signed-in" | "join-code-not-valid" | "already-waiting-to-join";
export type ConfirmConflict = "no-waiting-join" | "identity-already-linked";

const CLOSED_TO_JOINERS_MS = 15 * 60 * 1000;

export const closedToJoinersUntil = (now: Date): Date => new Date(now.getTime() + CLOSED_TO_JOINERS_MS);

export const isClosedToJoiners = (closedUntil: Date | null | undefined, now: Date): boolean =>
  closedUntil != null && now < closedUntil;

export const createHouseholdInvite = (
  household: Household | undefined,
  now: Date,
): Result<HouseholdInvite, HouseholdInviteErrors["create"]> => {
  if (!household) return err("household-not-set-up");
  const [invited, ...others] = household.members.filter(({ identity }) => identity === undefined);
  if (!invited) return err("every-member-linked");
  if (others.length > 0) return err("several-members-unlinked");
  return ok({
    householdId: household.id,
    memberId: invited.id,
    expiresAt: new Date(now.getTime() + HOUSEHOLD_INVITE_LIFETIME_MS),
  });
};

const whyNoInviteWasMade: Readonly<Record<ReplaceConflict, HouseholdInviteErrors["create"]>> = {
  "household-gone": "household-not-set-up",
  "member-already-linked": "every-member-linked",
  "household-being-deleted": "household-being-deleted",
};

export const afterCreatedOrRaced = (
  stored: Result<void, ReplaceConflict>,
  invite: HouseholdInvite,
  joinCode: JoinCode,
): Result<NewHouseholdInvite, HouseholdInviteErrors["create"]> => {
  if (stored.ok) return ok({ joinCode: formatJoinCode(joinCode), expiresAt: invite.expiresAt.toISOString() });
  return err(whyNoInviteWasMade[stored.error]);
};

export const isLive = ({ expiresAt }: HouseholdInvite, now: Date) => now < expiresAt;

const waitsElsewhere = (
  alreadyAwaited: StoredHouseholdInvite | undefined,
  redeeming: StoredHouseholdInvite | undefined,
  now: Date,
) => alreadyAwaited !== undefined && isLive(alreadyAwaited, now) && alreadyAwaited.householdId !== redeeming?.householdId;

const takenByAnother = ({ waitingJoin }: StoredHouseholdInvite, joiner: Identity) =>
  waitingJoin !== undefined && !sameIdentity(waitingJoin.joiner, joiner);

export const waitingJoinFor = (input: {
  readonly existing: Household | undefined;
  readonly invite: StoredHouseholdInvite | undefined;
  readonly alreadyAwaited: StoredHouseholdInvite | undefined;
  readonly joiner: Identity;
  readonly id: WaitingJoinId;
  readonly now: Date;
}): Result<WaitingJoin, HouseholdInviteErrors["redeem"]> => {
  const { existing, invite, alreadyAwaited, joiner, id, now } = input;
  if (existing) {
    return err(existing.id === invite?.householdId ? "already-in-this-household" : "household-already-set-up");
  }
  if (waitsElsewhere(alreadyAwaited, invite, now)) return err("already-waiting-to-join");
  if (!invite || !isLive(invite, now) || takenByAnother(invite, joiner)) return err("join-code-not-valid");
  return ok({ id, joiner, redeemedAt: now });
};

export const afterRedeemedOrRaced = (
  recorded: Result<void, RedeemConflict>,
): Result<void, "not-signed-in" | "join-code-not-valid"> => {
  if (recorded.ok) return recorded;
  return err(recorded.error === "not-signed-in" ? recorded.error : "join-code-not-valid");
};

export const toHouseholdInviteView = (
  invite: StoredHouseholdInvite | undefined,
  now: Date,
): Result<HouseholdInviteView, HouseholdInviteErrors["view"]> => {
  if (!invite || !isLive(invite, now)) return err("no-household-invite");
  const { expiresAt, waitingJoin } = invite;
  return ok({
    expiresAt: expiresAt.toISOString(),
    ...(waitingJoin && { waitingJoin: { id: waitingJoin.id, redeemedAt: waitingJoin.redeemedAt.toISOString() } }),
  });
};

export const confirmableInvite = (
  invite: StoredHouseholdInvite | undefined,
  waitingJoinId: WaitingJoinId,
  now: Date,
): Result<void, "no-waiting-join"> =>
  invite?.waitingJoin?.id === waitingJoinId && isLive(invite, now) ? ok(undefined) : err("no-waiting-join");

export const afterConfirmedOrRaced = (
  confirmed: Result<void, ConfirmConflict>,
): Result<void, "no-waiting-join"> => (confirmed.ok ? confirmed : err("no-waiting-join"));

export const joinProgress = (input: {
  readonly existing: Household | undefined;
  readonly invite: StoredHouseholdInvite | undefined;
  readonly joiner: Identity;
  readonly now: Date;
}): JoinProgress => {
  const { existing, invite, joiner, now } = input;
  if (existing) return { status: "has-household", household: toHouseholdView(existing, joiner) };
  return { status: invite && isLive(invite, now) ? "waiting" : "not-waiting" };
};

export const afterWithdrawn = (
  withdrawn: Result<void, "no-waiting-join">,
  invite: StoredHouseholdInvite | undefined,
  now: Date,
): Result<void, "no-waiting-join"> => (invite && !isLive(invite, now) ? err("no-waiting-join") : withdrawn);
