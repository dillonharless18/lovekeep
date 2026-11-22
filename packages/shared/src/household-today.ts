import type { LocalDate } from "./meeting-schedule";
import { localDateOf } from "./meeting-schedule-rules";
import type { TimeZone } from "./time-zones";

export const todayFor = (household: { readonly timeZone: TimeZone }, now: Date): LocalDate =>
  localDateOf(now, household.timeZone);
