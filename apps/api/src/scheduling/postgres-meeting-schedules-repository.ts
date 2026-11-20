import {
  HouseholdId,
  LocalDate,
  LocalTime,
  MeetingCadence,
  TimeZone,
  type MeetingRule,
  type ChangedOccurrence,
} from "@kin/shared";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { Database } from "../postgres/database";
import type { InviteRecipient, MeetingSchedule } from "./core";
import type { MeetingSchedulesRepository } from "./ports";

// What the jsonb columns hold, checked on the way back in.
const Rule: z.ZodType<MeetingRule> = z.object({
  cadence: MeetingCadence,
  time: LocalTime,
  timeZone: TimeZone,
  firstOn: LocalDate,
});

const Changes: z.ZodType<readonly ChangedOccurrence[]> = z
  .array(
    z.discriminatedUnion("kind", [
      z.object({ occurrence: LocalDate, kind: z.literal("skipped") }),
      z.object({ occurrence: LocalDate, kind: z.literal("moved"), date: LocalDate, time: LocalTime }),
    ]),
  )
  .readonly();

const Holders: z.ZodType<readonly InviteRecipient[]> = z
  .array(z.object({ address: z.string(), name: z.string() }))
  .readonly();

export const makePostgresMeetingSchedulesRepository = (
  db: Kysely<Database>,
): MeetingSchedulesRepository => ({
  find: async (householdId) => {
    const row = await db
      .selectFrom("meeting_schedules")
      .selectAll()
      .where("household_id", "=", householdId)
      .executeTakeFirst();
    if (!row) return undefined;
    return {
      householdId: HouseholdId.parse(row.household_id),
      recurrence: { rule: Rule.parse(row.rule), changes: Changes.parse(row.changes) },
      invite: { sequence: row.invite_sequence, holders: Holders.parse(row.invite_holders) },
    };
  },

  save: async (schedule: MeetingSchedule) => {
    const columns = {
      rule: JSON.stringify(schedule.recurrence.rule),
      changes: JSON.stringify(schedule.recurrence.changes),
      invite_sequence: schedule.invite.sequence,
      invite_holders: JSON.stringify(schedule.invite.holders),
    };
    await db
      .insertInto("meeting_schedules")
      .values({ household_id: schedule.householdId, ...columns })
      .onConflict((conflict) => conflict.column("household_id").doUpdateSet(columns))
      .execute();
  },

  deleteFor: async (householdId) => {
    await db.deleteFrom("meeting_schedules").where("household_id", "=", householdId).execute();
  },
});
