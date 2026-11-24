import { err, HouseholdId, MemberId, ok, ReminderId } from "@kin/shared";
import { sql, type Kysely, type Selectable } from "kysely";
import { z } from "zod";
import type { Database } from "../postgres/database";
import { isForeignKeyViolation } from "../postgres/errors";
import { soonestFirst, type Reminder } from "./core";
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
    try {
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
      return ok(undefined);
    } catch (error) {
      if (isForeignKeyViolation(error)) return err("household-gone");
      throw error;
    }
  },

  cancel: async (householdId, key) => {
    await db.deleteFrom("reminders").where("household_id", "=", householdId).where("key", "=", key).execute();
  },

  cancelStartingWith: async (householdId, keyPrefix) => {
    await db
      .deleteFrom("reminders")
      .where("household_id", "=", householdId)
      .where(sql<boolean>`starts_with(key, ${keyPrefix})`)
      .execute();
  },

  pendingStartingWith: async (householdId, keyPrefix) =>
    (
      await db
        .selectFrom("reminders")
        .selectAll()
        .where("household_id", "=", householdId)
        .where(sql<boolean>`starts_with(key, ${keyPrefix})`)
        .orderBy("due_at")
        .execute()
    ).map(toReminder),

  pending: async (dueBy, limit) =>
    (
      await db
        .selectFrom("reminders")
        .selectAll()
        .where("due_at", "<=", dueBy)
        .orderBy("due_at")
        .limit(limit)
        .execute()
    ).map(toReminder),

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

  householdsHolding: async (key) => {
    const rows = await db.selectFrom("reminders").select("household_id").distinct().where("key", "=", key).execute();
    return new Set(rows.map((row) => HouseholdId.parse(row.household_id)));
  },

  deleteFor: async (householdId) => {
    await db.deleteFrom("reminders").where("household_id", "=", householdId).execute();
  },
});
