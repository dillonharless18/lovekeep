import { err, ok, type HouseholdId, type HouseholdView, type MemberId, type Result } from "@kin/shared";
import { z } from "zod";
import type { Identity } from "../sessions/core";
import { toHouseholdView, type Household } from "./core";

const JOIN_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const JOIN_CODE_GROUP_LENGTH = 5;
export const JOIN_CODE_LENGTH = 2 * JOIN_CODE_GROUP_LENGTH;
const HOUSEHOLD_INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

const JoinCode = z
  .string()
  .regex(new RegExp(`^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`))
  .brand<"JoinCode">();
export type JoinCode = z.infer<typeof JoinCode>;

export type HouseholdInvite = {
  readonly householdId: HouseholdId;
  readonly memberId: MemberId;
  readonly expiresAt: Date;
};

export type NewHouseholdInvite = {
  readonly joinCode: string;
  readonly expiresAt: Date;
};

export type RedeemConflict =
  | "join-code-not-valid"
  | "member-already-linked"
  | "identity-already-linked";

export type HouseholdInviteErrors = {
  readonly create: "household-not-set-up" | "every-member-linked" | "several-members-unlinked";
  readonly cancel: "household-not-set-up" | "no-household-invite";
  readonly redeem: "household-already-set-up" | "join-code-not-valid" | "member-already-linked";
};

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

export const redeemableInvite = (input: {
  readonly existing: Household | undefined;
  readonly invite: HouseholdInvite | undefined;
  readonly now: Date;
}): Result<HouseholdInvite, HouseholdInviteErrors["redeem"]> => {
  const { existing, invite, now } = input;
  if (existing) return err("household-already-set-up");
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
