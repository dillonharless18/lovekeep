import { HouseholdId, MemberId, ReminderId } from "@kin/shared";
import type { Kysely, Selectable } from "kysely";
import { z } from "zod";
import type { Database } from "../postgres/database";
import type { Reminder } from "./core";
import type { RemindersRepository } from "./ports";

const MemberIds = z.array(MemberId).readonly();

const toReminder = (row: Selectable<Database["reminders"]>): Reminder => ({
  id: ReminderId.parse(row.id),
  householdId: HouseholdId.parse(row.household_id),
  key: row.key,
  memberIds: MemberIds.parse(row.member_ids),
  dueAt: row.due_at,
  notification: { title: row.title, body: row.body },
});

const soonestFirst = (reminders: readonly Reminder[]) =>
  reminders.toSorted((a, b) => a.dueAt.getTime() - b.dueAt.getTime());

export const makePostgresRemindersRepository = (db: Kysely<Database>): RemindersRepository => ({
  save: async (reminder) => {
    const row = {
      id: reminder.id,
      household_id: reminder.householdId,
      key: reminder.key,
      member_ids: JSON.stringify(reminder.memberIds),
      due_at: reminder.dueAt,
      title: reminder.notification.title,
      body: reminder.notification.body,
    };
    await db
      .insertInto("reminders")
      .values(row)
      .onConflict((conflict) =>
        conflict.columns(["household_id", "key"]).doUpdateSet({
          id: row.id,
          member_ids: row.member_ids,
          due_at: row.due_at,
          title: row.title,
          body: row.body,
        }),
      )
      .execute();
  },

  cancel: async (householdId, key) => {
    await db.deleteFrom("reminders").where("household_id", "=", householdId).where("key", "=", key).execute();
  },

  pending: async () =>
    (await db.selectFrom("reminders").selectAll().orderBy("due_at").execute()).map(toReminder),

  take: async (ids) => {
    if (ids.length === 0) return [];
    const taken = await db.deleteFrom("reminders").where("id", "in", ids).returningAll().execute();
    return soonestFirst(taken.map(toReminder));
  },

  allFor: async (householdId) =>
    (
      await db
        .selectFrom("reminders")
        .selectAll()
        .where("household_id", "=", householdId)
        .orderBy("due_at")
        .execute()
    ).map(toReminder),

  deleteFor: async (householdId) => {
    await db.deleteFrom("reminders").where("household_id", "=", householdId).execute();
  },
});
