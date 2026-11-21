import { ChangedOccurrence, HouseholdId, MeetingRule } from "@kin/shared";
import type { Kysely, Selectable } from "kysely";
import { z } from "zod";
import type { Database } from "../postgres/database";
import type { MeetingSchedule } from "./core";
import type { MeetingSchedulesRepository } from "./ports";

const Holders = z.array(z.object({ address: z.string(), name: z.string() })).readonly();
const RecentSends = z
  .array(z.object({ at: z.iso.datetime(), recipients: z.number().int().nonnegative() }))
  .readonly();

const toSchedule = (row: Selectable<Database["meeting_schedules"]>): MeetingSchedule => ({
  householdId: HouseholdId.parse(row.household_id),
  recurrence: { rule: MeetingRule.parse(row.rule), changes: z.array(ChangedOccurrence).parse(row.changes) },
  invite: {
    sequence: row.invite_sequence,
    holders: Holders.parse(row.invite_holders),
    recentSends: RecentSends.parse(row.invite_recent_sends).map(({ at, recipients }) => ({
      at: new Date(at),
      recipients,
    })),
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

  save: async (schedule) => {
    const columns = {
      rule: JSON.stringify(schedule.recurrence.rule),
      changes: JSON.stringify(schedule.recurrence.changes),
      invite_sequence: schedule.invite.sequence,
      invite_holders: JSON.stringify(schedule.invite.holders),
      invite_recent_sends: JSON.stringify(
        schedule.invite.recentSends.map(({ at, recipients }) => ({ at: at.toISOString(), recipients })),
      ),
    };
    await db
      .insertInto("meeting_schedules")
      .values({ household_id: schedule.householdId, ...columns })
      .onConflict((conflict) => conflict.column("household_id").doUpdateSet(columns))
      .execute();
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
