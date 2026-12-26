import { z } from "zod";
import { TIME_ZONE_ALIASES, TIME_ZONE_NAMES } from "./time-zone-names";

const byLowerCase = (pairs: readonly (readonly [string, string])[]) =>
  new Map(pairs.map(([name, spelling]) => [name.toLowerCase(), spelling]));

const listed = byLowerCase(TIME_ZONE_NAMES.map((name) => [name, name]));
const aliased = byLowerCase(Object.entries(TIME_ZONE_ALIASES));

export const TimeZone = z
  .string()
  .min(1)
  .max(64)
  .transform((name, context) => {
    const key = name.toLowerCase();
    const spelling = listed.get(key) ?? aliased.get(key);
    if (spelling === undefined) {
      context.addIssue({ code: "custom", message: "a time zone Lovekeep knows" });
      return z.NEVER;
    }
    return spelling;
  });
export type TimeZone = z.infer<typeof TimeZone>;
