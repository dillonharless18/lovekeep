import { HouseholdId, MeetingId } from "@lovekeep/shared";
import { z } from "zod";

export const Job = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("process-meeting"), householdId: HouseholdId, meetingId: MeetingId }),
]);
export type Job = z.infer<typeof Job>;
