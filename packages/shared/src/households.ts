import { z } from "zod";
import { Language } from "./i18n";

// Branded, so code past the boundary only ever sees ids that were validated.
export const HouseholdId = z.uuid().brand<"HouseholdId">();
export type HouseholdId = z.infer<typeof HouseholdId>;

export const MemberId = z.uuid().brand<"MemberId">();
export type MemberId = z.infer<typeof MemberId>;

export const MAX_NAME_LENGTH = 50;
export const MemberName = z.string().trim().min(1).max(MAX_NAME_LENGTH);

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

export const HouseholdView = z.object({
  id: HouseholdId,
  language: Language,
  members: z.tuple([MemberView, MemberView]),
});
export type HouseholdView = z.infer<typeof HouseholdView>;

// "You" is the signed-in Member; "partner" is the other one.
export const HouseholdSetup = z.object({
  yourName: MemberName,
  partnerName: MemberName,
  partnerEmail: Email.optional(),
  language: Language,
});
export type HouseholdSetup = z.infer<typeof HouseholdSetup>;

export const HouseholdChanges = z.object({
  yourName: MemberName.optional(),
  partnerName: MemberName.optional(),
  // null removes the partner's email.
  partnerEmail: Email.nullable().optional(),
});
export type HouseholdChanges = z.infer<typeof HouseholdChanges>;
