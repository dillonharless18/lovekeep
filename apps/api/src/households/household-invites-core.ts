import {
  err,
  JoinCode,
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  ok,
  type HouseholdId,
  type HouseholdInviteErrors,
  type HouseholdView,
  type MemberId,
  type Result,
} from "@kin/shared";
import type { Identity } from "../sessions/core";
import { toHouseholdView, type Household } from "./core";

const JOIN_CODE_GROUP_LENGTH = JOIN_CODE_LENGTH / 2;
const HOUSEHOLD_INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export type HouseholdInvite = {
  readonly householdId: HouseholdId;
  readonly memberId: MemberId;
  readonly expiresAt: Date;
};

export type NewHouseholdInvite = {
  readonly joinCode: string;
  readonly expiresAt: Date;
};

export type ReplaceConflict = "household-gone" | "member-already-linked";
export type RedeemConflict = "join-code-not-valid" | "identity-already-linked";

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
  if (stored.ok) return ok({ joinCode: formatJoinCode(joinCode), expiresAt: invite.expiresAt });
  return err(stored.error === "household-gone" ? "household-not-set-up" : "every-member-linked");
};

export const redeemableInvite = (input: {
  readonly existing: Household | undefined;
  readonly invite: HouseholdInvite | undefined;
  readonly now: Date;
}): Result<HouseholdInvite, HouseholdInviteErrors["redeem"]> => {
  const { existing, invite, now } = input;
  if (existing) {
    return err(existing.id === invite?.householdId ? "already-in-this-household" : "household-already-set-up");
  }
  return invite && now < invite.expiresAt ? ok(invite) : err("join-code-not-valid");
};

export const afterRedeemedOrRaced = (
  redeemed: Result<void, RedeemConflict>,
  joined: Household | undefined,
  joiner: Identity,
): Result<HouseholdView, HouseholdInviteErrors["redeem"]> => {
  if (!redeemed.ok) {
    return redeemed.error === "identity-already-linked"
      ? err("household-already-set-up")
      : err(redeemed.error);
  }
  return joined ? ok(toHouseholdView(joined, joiner)) : err("join-code-not-valid");
};
