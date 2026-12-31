import { z } from "zod";
import { Language } from "./i18n";
import { LoveLanguages } from "./love-languages";
import { TimeZone } from "./time-zones";
import { visibleText } from "./visible-text";

export const HouseholdId = z.uuid().brand<"HouseholdId">();
export type HouseholdId = z.infer<typeof HouseholdId>;

export const MemberId = z.uuid().brand<"MemberId">();
export type MemberId = z.infer<typeof MemberId>;

export const MAX_NAME_LENGTH = 50;
export const MemberName = visibleText(MAX_NAME_LENGTH);
export type MemberName = z.infer<typeof MemberName>;

export const Email = z.string().trim().pipe(z.email().max(254));
const EmailOrNullToRemove = Email.nullable();

export const MemberView = z.object({
  id: MemberId,
  name: z.string(),
  email: z.string().optional(),
  loveLanguages: LoveLanguages,
  linked: z.boolean(),
  you: z.boolean(),
});
export type MemberView = z.infer<typeof MemberView>;

export const maySetLoveLanguagesOf = ({ linked, you }: Pick<MemberView, "linked" | "you">): boolean => you || !linked;

export const MIN_MEMBERS = 2;
export const MAX_MEMBERS = 10;

export const HouseholdView = z.object({
  id: HouseholdId,
  language: Language,
  timeZone: TimeZone,
  members: z
    .array(MemberView)
    .min(MIN_MEMBERS)
    .readonly()
    .refine((members) => members.filter(({ you }) => you).length === 1, {
      message: "Exactly one Member is you",
    }),
});
export type HouseholdView = z.infer<typeof HouseholdView>;

export const NewMember = z.object({
  name: MemberName,
  email: Email.optional(),
});
export type NewMember = z.infer<typeof NewMember>;

export const HouseholdSetup = z.object({
  yourName: MemberName,
  yourEmail: Email.optional(),
  otherMembers: z.array(NewMember).min(MIN_MEMBERS - 1).max(MAX_MEMBERS - 1).readonly(),
  language: Language,
  timeZone: TimeZone,
});
export type HouseholdSetup = z.infer<typeof HouseholdSetup>;

export const MemberChanges = z.object({
  id: MemberId,
  name: MemberName.optional(),
  email: EmailOrNullToRemove.optional(),
});
export const HOUSEHOLD_EDITS_PER_MINUTE = 5;

export type MemberChanges = z.infer<typeof MemberChanges>;

export const HouseholdChanges = z.object({
  members: z
    .array(MemberChanges)
    .max(MAX_MEMBERS)
    .readonly()
    .refine((members) => new Set(members.map(({ id }) => id)).size === members.length, {
      message: "Each Member is changed at most once",
    }),
  timeZone: TimeZone.optional(),
});
export type HouseholdChanges = z.infer<typeof HouseholdChanges>;

export const changesEmail = (
  current: string | undefined,
  requested: string | null | undefined,
): boolean => requested !== undefined && (requested ?? undefined) !== current;

export type MemberChangesError =
  | "member-not-in-household"
  | "email-owned-by-member";

export type HouseholdErrors = {
  readonly get: "household-not-set-up";
  readonly setUp: "household-already-set-up";
  readonly update: "household-not-set-up" | MemberChangesError;
  readonly setLoveLanguages:
    | "household-not-set-up"
    | "member-not-in-household"
    | "love-languages-owned-by-member"
    | "household-changed";
  readonly leave: "household-not-set-up" | "last-linked-member";
  readonly delete: "household-not-set-up" | "other-member-linked" | "household-changed";
  readonly export: "household-not-set-up";
};

export const HOUSEHOLD_REFUSAL_STATUSES = {
  update: {
    "household-not-set-up": 404,
    "member-not-in-household": 422,
    "email-owned-by-member": 403,
  },
  setLoveLanguages: {
    "household-not-set-up": 404,
    "member-not-in-household": 422,
    "love-languages-owned-by-member": 403,
    "household-changed": 409,
  },
  leave: {
    "household-not-set-up": 404,
    "last-linked-member": 409,
  },
  delete: {
    "household-not-set-up": 404,
    "other-member-linked": 409,
    "household-changed": 409,
  },
} as const satisfies { readonly [Op in "update" | "setLoveLanguages" | "leave" | "delete"]: Record<HouseholdErrors[Op], number> };
