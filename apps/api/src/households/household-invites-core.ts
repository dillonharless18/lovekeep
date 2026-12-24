import {
  err,
  JoinCode,
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  ok,
  type HouseholdId,
  type HouseholdInviteErrors,
  type HouseholdInviteView,
  type JoinProgress,
  type MemberId,
  type NewHouseholdInvite,
  type Result,
  type WaitingJoinId,
} from "@kin/shared";
import { sameIdentity, type Identity } from "../sessions/core";
import { toHouseholdView, type Household } from "./core";

const JOIN_CODE_GROUP_LENGTH = JOIN_CODE_LENGTH / 2;
const HOUSEHOLD_INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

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

export type ReplaceConflict = "household-gone" | "member-already-linked";
export type RedeemConflict = "join-code-not-valid" | "already-waiting-to-join";
export type ConfirmConflict = "no-waiting-join" | "identity-already-linked";

export const joinCodeFrom = (randomBytes: Uint8Array): JoinCode =>
  JoinCode.parse(
    Array.from(randomBytes, (byte) => JOIN_CODE_ALPHABET.charAt(byte % JOIN_CODE_ALPHABET.length)).join(""),
  );

export const readJoinCode = (typed: string): Result<JoinCode, "join-code-not-valid"> => {
  const read = JoinCode.safeParse(
    typed
      .toUpperCase()
      .replace(/[\s\p{Dash_Punctuation}]/gu, "")
      .replaceAll("O", "0")
      .replace(/[IL]/g, "1"),
  );
  return read.success ? ok(read.data) : err("join-code-not-valid");
};

export const formatJoinCode = (joinCode: JoinCode): string =>
  `${joinCode.slice(0, JOIN_CODE_GROUP_LENGTH)}-${joinCode.slice(JOIN_CODE_GROUP_LENGTH)}`;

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

export const afterCreatedOrRaced = (
  stored: Result<void, ReplaceConflict>,
  invite: HouseholdInvite,
  joinCode: JoinCode,
): Result<NewHouseholdInvite, HouseholdInviteErrors["create"]> => {
  if (stored.ok) return ok({ joinCode: formatJoinCode(joinCode), expiresAt: invite.expiresAt.toISOString() });
  return err(stored.error === "household-gone" ? "household-not-set-up" : "every-member-linked");
};

const isLive = ({ expiresAt }: HouseholdInvite, now: Date) => now < expiresAt;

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
  const waitsElsewhere =
    alreadyAwaited && isLive(alreadyAwaited, now) && alreadyAwaited.householdId !== invite?.householdId;
  if (waitsElsewhere) return err("already-waiting-to-join");
  if (!invite || !isLive(invite, now)) return err("join-code-not-valid");
  const takenByAnother = invite.waitingJoin && !sameIdentity(invite.waitingJoin.joiner, joiner);
  return takenByAnother ? err("join-code-not-valid") : ok({ id, joiner, redeemedAt: now });
};

export const afterRedeemedOrRaced = (
  recorded: Result<void, RedeemConflict>,
): Result<void, "join-code-not-valid"> => (recorded.ok ? recorded : err("join-code-not-valid"));

export const redeemedWhileSignedIn = (stillSignedIn: boolean): Result<void, "not-signed-in"> =>
  stillSignedIn ? ok(undefined) : err("not-signed-in");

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
