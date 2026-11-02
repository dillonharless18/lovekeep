import type { Language } from "./i18n";

// Dates and times are always formatted for the reader's language and the
// Household's time zone, never assembled by hand.
export const formatDateTime = (
  date: Date,
  options: { readonly language: Language; readonly timeZone: string },
): string =>
  new Intl.DateTimeFormat(options.language, {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: options.timeZone,
  }).format(date);
