import { z } from "zod";
import { Language } from "./i18n";

// Branded, so code past the boundary only ever sees ids that were validated.
export const HouseholdId = z.uuid().brand<"HouseholdId">();
export type HouseholdId = z.infer<typeof HouseholdId>;

export const MemberId = z.uuid().brand<"MemberId">();
export type MemberId = z.infer<typeof MemberId>;

export const MAX_NAME_LENGTH = 50;
// Names reach email headers, calendar invites and other people's screens, so
// control, format and line-separator characters are refused. The zero-width
// joiner stays, because emoji such as family emoji are built with it.
const HIDDEN_CHARACTERS = /(?!\u200D)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const VISIBLE_CHARACTER = /[\p{L}\p{N}\p{S}\p{P}]/u;

export const MemberName = z
  .string()
  .trim()
  .min(1)
  .max(MAX_NAME_LENGTH)
  .refine((name) => !HIDDEN_CHARACTERS.test(name), "no control or format characters")
  .refine((name) => VISIBLE_CHARACTER.test(name), "at least one visible character");

export const Email = z.string().trim().pipe(z.email().max(254));

export const MemberView = z.object({
  id: MemberId,
  name: z.string(),
  email: z.string().optional(),
  // Signed in on their own device; an unlinked Member has no app account.
  linked: z.boolean(),
  // The Member the signed-in viewer is.
  you: z.boolean(),
});
export type MemberView = z.infer<typeof MemberView>;

// A Household holds two or more Members. v1's screens serve a couple, but
// nothing below them assumes two. The cap bounds the input of one request;
// what the API sends back isn't capped.
export const MIN_MEMBERS = 2;
export const MAX_MEMBERS = 10;

// The Members in their Household's order. Exactly one of them is the viewer.
export const HouseholdView = z.object({
  id: HouseholdId,
  language: Language,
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

// "You" is the signed-in Member; the other Members follow in this order.
export const HouseholdSetup = z.object({
  yourName: MemberName,
  yourEmail: Email.optional(),
  otherMembers: z.array(NewMember).min(MIN_MEMBERS - 1).max(MAX_MEMBERS - 1).readonly(),
  language: Language,
});
export type HouseholdSetup = z.infer<typeof HouseholdSetup>;

export const MemberChanges = z.object({
  id: MemberId,
  name: MemberName.optional(),
  // null removes the Member's email.
  email: Email.nullable().optional(),
});
export type MemberChanges = z.infer<typeof MemberChanges>;

// Changes to any of the Household's Members, each named by id.
export const HouseholdChanges = z.object({
  members: z
    .array(MemberChanges)
    .max(MAX_MEMBERS)
    .readonly()
    .refine((members) => new Set(members.map(({ id }) => id)).size === members.length, {
      message: "Each Member is changed at most once",
    }),
});
export type HouseholdChanges = z.infer<typeof HouseholdChanges>;

// Whether a requested email (null removes it) differs from a Member's current
// one. Sending the email back as it is changes nothing.
export const changesEmail = (
  current: string | undefined,
  requested: string | null | undefined,
): boolean => requested !== undefined && (requested ?? undefined) !== current;

// Why the API refuses a change to a Member.
export type MemberChangesError =
  | "member-not-in-household"
  // A linked Member's email is theirs, so only they can change it.
  | "email-owned-by-member";

// The expected failures of each Household operation, as the API reports them.
// The API's core and shell, and the app's session, all derive from these.
export type HouseholdErrors = {
  readonly get: "household-not-set-up";
  readonly setUp: "household-already-set-up";
  readonly update: "household-not-set-up" | MemberChangesError;
  readonly delete: "household-not-set-up";
  readonly export: "household-not-set-up";
};
