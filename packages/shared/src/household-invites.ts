import { z } from "zod";
import { HouseholdView } from "./households";

export const JOIN_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const JOIN_CODE_LENGTH = 10;

export const JoinCode = z
  .string()
  .regex(new RegExp(`^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`))
  .brand<"JoinCode">();
export type JoinCode = z.infer<typeof JoinCode>;

export const WaitingJoinId = z.uuid().brand<"WaitingJoinId">();
export type WaitingJoinId = z.infer<typeof WaitingJoinId>;

export const HOUSEHOLD_INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
export const HOUSEHOLD_INVITES_PER_HOUR = 10;

export const NewHouseholdInvite = z.object({
  joinCode: z.string(),
  expiresAt: z.iso.datetime(),
});
export type NewHouseholdInvite = z.infer<typeof NewHouseholdInvite>;

export const HouseholdInviteView = z.object({
  expiresAt: z.iso.datetime(),
  waitingJoin: z.object({ id: WaitingJoinId, redeemedAt: z.iso.datetime() }).optional(),
});
export type HouseholdInviteView = z.infer<typeof HouseholdInviteView>;

export const REDEEMS_PER_HOUR = 10;
export const WAITING_JOIN_WITHDRAWALS_PER_HOUR = 10;

const MAX_TYPED_JOIN_CODE_LENGTH = 64;

export const JoinCodeToRedeem = z.object({ joinCode: z.string().max(MAX_TYPED_JOIN_CODE_LENGTH) });
export type JoinCodeToRedeem = z.infer<typeof JoinCodeToRedeem>;

export const WaitingToJoin = z.object({ status: z.literal("waiting") });
export type WaitingToJoin = z.infer<typeof WaitingToJoin>;

export const JoinProgress = z.discriminatedUnion("status", [
  z.object({ status: z.literal("has-household"), household: HouseholdView }),
  WaitingToJoin,
  z.object({ status: z.literal("not-waiting") }),
]);
export type JoinProgress = z.infer<typeof JoinProgress>;

export type HouseholdInviteErrors = {
  readonly create:
    | "household-not-set-up"
    | "every-member-linked"
    | "several-members-unlinked"
    | "household-being-deleted";
  readonly cancel: "household-not-set-up" | "no-household-invite";
  readonly view: "household-not-set-up" | "no-household-invite";
  readonly redeem:
    | "household-already-set-up"
    | "already-in-this-household"
    | "already-waiting-to-join"
    | "join-code-not-valid";
  readonly confirm: "household-not-set-up" | "no-waiting-join";
  readonly decline: "household-not-set-up" | "no-waiting-join";
  readonly withdraw: "no-waiting-join";
};

export const HOUSEHOLD_INVITE_REFUSAL_STATUSES = {
  create: {
    "household-not-set-up": 404,
    "every-member-linked": 409,
    "several-members-unlinked": 409,
    "household-being-deleted": 409,
  },
  view: {
    "household-not-set-up": 404,
    "no-household-invite": 404,
  },
  cancel: {
    "household-not-set-up": 404,
    "no-household-invite": 404,
  },
  confirm: {
    "household-not-set-up": 404,
    "no-waiting-join": 404,
  },
  decline: {
    "household-not-set-up": 404,
    "no-waiting-join": 404,
  },
  redeem: {
    "household-already-set-up": 409,
    "already-in-this-household": 409,
    "already-waiting-to-join": 409,
    "join-code-not-valid": 422,
  },
  withdraw: {
    "no-waiting-join": 404,
  },
} as const satisfies { readonly [Op in keyof HouseholdInviteErrors]: Record<HouseholdInviteErrors[Op], number> };
