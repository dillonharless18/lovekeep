import { z } from "zod";
import { Language } from "./i18n";
import type { LocalDate } from "./meeting-schedule";
import { localDateOf } from "./meeting-schedule-rules";
import { TimeZone } from "./time-zones";
import { visibleText } from "./visible-text";

export const HouseholdId = z.uuid().brand<"HouseholdId">();
export type HouseholdId = z.infer<typeof HouseholdId>;

export const MemberId = z.uuid().brand<"MemberId">();
export type MemberId = z.infer<typeof MemberId>;

export const MAX_NAME_LENGTH = 50;
export const MemberName = visibleText(MAX_NAME_LENGTH);

export const Email = z.string().trim().pipe(z.email().max(254));
const EmailOrNullToRemove = Email.nullable();

export const MemberView = z.object({
  id: MemberId,
  name: z.string(),
  email: z.string().optional(),
  linked: z.boolean(),
  you: z.boolean(),
});
export type MemberView = z.infer<typeof MemberView>;

// The cap bounds one request's input; what the API sends back isn't capped.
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
  readonly delete: "household-not-set-up";
  readonly export: "household-not-set-up";
};

export const todayFor = (household: { readonly timeZone: TimeZone }, now: Date): LocalDate =>
  localDateOf(now, household.timeZone);
