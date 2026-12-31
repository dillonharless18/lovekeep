import { z } from "zod";
import { HouseholdId, MemberId, MIN_MEMBERS } from "./households";
import { Language } from "./i18n";
import { LoveLanguages } from "./love-languages";
import { TimeZone } from "./time-zones";

export const EXPORTS_PER_MINUTE = 5;

export const JsonValue = z.json();
export type JsonValue = z.infer<typeof JsonValue>;

export const ExportedMember = z.object({
  id: MemberId,
  name: z.string(),
  email: z.string().optional(),
  loveLanguages: LoveLanguages,
  linked: z.boolean(),
});
export type ExportedMember = z.infer<typeof ExportedMember>;

export const HouseholdExport = z.object({
  exportedAt: z.iso.datetime(),
  household: z.object({
    id: HouseholdId,
    language: Language,
    timeZone: TimeZone,
    members: z.array(ExportedMember).min(MIN_MEMBERS).readonly(),
  }),
  sections: z.record(z.string(), JsonValue),
});
export type HouseholdExport = z.infer<typeof HouseholdExport>;
