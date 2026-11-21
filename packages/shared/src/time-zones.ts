import { z } from "zod";

const canonicalTimeZone = (name: string): string | undefined => {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

// Intl accepts offsets such as "+05:30", which aren't zones: an iCalendar
// TZID must name one. Intl.supportedValuesOf lists only region zones, and
// leaves out UTC. An engine without it falls back to Intl's own check, and
// the API checks the zone again.
const supportedTimeZones =
  typeof Intl.supportedValuesOf === "function"
    ? new Set([...Intl.supportedValuesOf("timeZone"), "UTC"])
    : undefined;

export const TimeZone = z
  .string()
  .min(1)
  .max(64)
  .transform((name, context) => {
    const canonical = canonicalTimeZone(name);
    if (canonical === undefined || (supportedTimeZones && !supportedTimeZones.has(canonical))) {
      context.addIssue({ code: "custom", message: "an IANA time zone" });
      return z.NEVER;
    }
    return canonical;
  });
export type TimeZone = z.infer<typeof TimeZone>;
