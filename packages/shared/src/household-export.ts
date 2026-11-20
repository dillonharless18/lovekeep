import { z } from "zod";
import { HouseholdId, MemberId, MIN_MEMBERS } from "./households";
import { Language } from "./i18n";

// How many exports each person may ask for a minute. Each one reads
// everything every module keeps for the Household.
export const EXPORTS_PER_MINUTE = 5;

// Any value JSON can hold.
export const JsonValue = z.json();
export type JsonValue = z.infer<typeof JsonValue>;

export const ExportedMember = z.object({
  id: MemberId,
  name: z.string(),
  email: z.string().optional(),
  linked: z.boolean(),
});
export type ExportedMember = z.infer<typeof ExportedMember>;

// Everything Kin holds for a Household, as one document. The Household and its
// Members come first. Every other module that keeps Household data adds a
// section, under the module's name, so a new module adds one without changing
// this schema.
export const HouseholdExport = z.object({
  exportedAt: z.iso.datetime(),
  household: z.object({
    id: HouseholdId,
    language: Language,
    members: z.array(ExportedMember).min(MIN_MEMBERS).readonly(),
  }),
  sections: z.record(z.string(), JsonValue),
});
export type HouseholdExport = z.infer<typeof HouseholdExport>;
