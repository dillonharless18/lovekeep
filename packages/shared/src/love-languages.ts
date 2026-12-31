import { z } from "zod";

export const LoveLanguage = z.enum([
  "words-of-affirmation",
  "quality-time",
  "receiving-gifts",
  "acts-of-service",
  "physical-touch",
]);
export type LoveLanguage = z.infer<typeof LoveLanguage>;

export const MAX_LOVE_LANGUAGES = 2;

export const LoveLanguages = z
  .array(LoveLanguage)
  .max(MAX_LOVE_LANGUAGES)
  .readonly()
  .refine((chosen) => new Set(chosen).size === chosen.length, { message: "Each Love language is chosen at most once" });
export type LoveLanguages = z.infer<typeof LoveLanguages>;

export const LoveLanguagesChoice = z.object({ loveLanguages: LoveLanguages });
export type LoveLanguagesChoice = z.infer<typeof LoveLanguagesChoice>;
