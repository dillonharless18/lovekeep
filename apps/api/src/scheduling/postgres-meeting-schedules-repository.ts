import { ChangedOccurrence, err, HouseholdId, MeetingRule, ok, TimeZone } from "@lovekeep/shared";
import type { Kysely, Selectable } from "kysely";
import { z } from "zod";
import type { Database } from "../postgres/database";
import { isForeignKeyViolation } from "../postgres/errors";
import type { MeetingSchedule } from "./core";
import type { HouseholdRecurrence, MeetingSchedulesRepository } from "./ports";

const Holders = z.array(z.object({ address: z.string(), name: z.string() })).readonly();

type RecurrenceRow = Pick<Selectable<Database["meeting_schedules"]>, "household_id" | "rule" | "changes">;

const toRecurrence = (row: RecurrenceRow): HouseholdRecurrence => ({
  householdId: HouseholdId.parse(row.household_id),
  recurrence: { rule: MeetingRule.parse(row.rule), changes: z.array(ChangedOccurrence).parse(row.changes) },
});

const toSchedule = (row: Selectable<Database["meeting_schedules"]>): MeetingSchedule => ({
  ...toRecurrence(row),
  invite: {
    sequence: row.invite_sequence,
    holders: Holders.parse(row.invite_holders),
    upToDate: row.invite_up_to_date,
    timeZone: TimeZone.parse(row.invite_time_zone),
  },
});

const readable = (row: Selectable<Database["meeting_schedules"]>): MeetingSchedule | undefined => {
  try {
    return toSchedule(row);
  } catch {
    return undefined;
  }
};

export const makePostgresMeetingSchedulesRepository = (
  db: Kysely<Database>,
): MeetingSchedulesRepository => ({
  find: async (householdId) => {
    const row = await db
      .selectFrom("meeting_schedules")
      .selectAll()
      .where("household_id", "=", householdId)
      .executeTakeFirst();
    return row ? toSchedule(row) : undefined;
  },

  recurrences: async () => {
    const rows = await db.selectFrom("meeting_schedules").select(["household_id", "rule", "changes"]).execute();
    return rows.flatMap((row) => {
      try {
        return [toRecurrence(row)];
      } catch {
        console.error(`Meeting Schedule unreadable: household ${row.household_id}`);
        return [];
      }
    });
  },

  save: async (schedule) => {
    const columns = {
      rule: JSON.stringify(schedule.recurrence.rule),
      changes: JSON.stringify(schedule.recurrence.changes),
      invite_sequence: schedule.invite.sequence,
      invite_holders: JSON.stringify(schedule.invite.holders),
      invite_up_to_date: schedule.invite.upToDate,
      invite_time_zone: schedule.invite.timeZone,
    };
    try {
      await db
        .insertInto("meeting_schedules")
        .values({ household_id: schedule.householdId, ...columns })
        .onConflict((conflict) => conflict.column("household_id").doUpdateSet(columns))
        .execute();
      return ok(undefined);
    } catch (error) {
      if (isForeignKeyViolation(error)) return err("household-gone");
      throw error;
    }
  },

  deleteFor: async (householdId) => {
    const row = await db
      .deleteFrom("meeting_schedules")
      .where("household_id", "=", householdId)
      .returningAll()
      .executeTakeFirst();
    return row ? readable(row) : undefined;
  },
});
