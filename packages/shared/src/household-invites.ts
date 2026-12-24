import { z } from "zod";

export const JOIN_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const JOIN_CODE_LENGTH = 10;

export const JoinCode = z
  .string()
  .regex(new RegExp(`^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`))
  .brand<"JoinCode">();
export type JoinCode = z.infer<typeof JoinCode>;

export const WaitingJoinId = z.uuid().brand<"WaitingJoinId">();
export type WaitingJoinId = z.infer<typeof WaitingJoinId>;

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

export type HouseholdInviteErrors = {
  readonly create: "household-not-set-up" | "every-member-linked" | "several-members-unlinked";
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
