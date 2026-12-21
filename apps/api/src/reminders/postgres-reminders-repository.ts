import { err, MemberId, ok, PushOpens } from "@kin/shared";
import { sql, type Kysely, type Selectable } from "kysely";
import { z } from "zod";
import type { Database } from "../postgres/database";
import { isForeignKeyViolation } from "../postgres/errors";
import { soonestFirst, whollyReadable, type Reminder, type StoredReminder, type Unreadable } from "./core";
import type { RemindersRepository } from "./ports";

// A Postgres uuid column holds any 128-bit value, but z.uuid() also demands an
// RFC 9562 version and variant, so the stored ids are read with z.guid().
const StoredReminderId = z.guid().brand<"ReminderId">();
const StoredHouseholdId = z.guid().brand<"HouseholdId">();

const MemberIds = z.array(MemberId).readonly();

const readOrUnreadable = <T>(schema: z.ZodType<T>, stored: unknown): T | Unreadable => {
  const read = schema.safeParse(stored);
  return read.success ? read.data : "unreadable";
};

const toStoredReminder = (row: Selectable<Database["reminders"]>): StoredReminder => {
  const opens = readOrUnreadable(PushOpens.nullable(), row.opens);
  return {
    id: StoredReminderId.parse(row.id),
    householdId: StoredHouseholdId.parse(row.household_id),
    key: row.key,
    memberIds: readOrUnreadable(MemberIds, row.member_ids),
    dueAt: row.due_at,
    notification: { title: row.title, body: row.body, ...(opens === null ? {} : { opens }) },
    ...(row.sends_once_until === null ? {} : { sendsOnceUntil: row.sends_once_until }),
  };
};

const toReminder = (row: Selectable<Database["reminders"]>): Reminder => {
  const reminder = whollyReadable(toStoredReminder(row));
  if (!reminder) throw new Error(`Reminder unreadable: ${row.id}`);
  return reminder;
};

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
      opens: reminder.notification.opens ? JSON.stringify(reminder.notification.opens) : null,
      sends_once_until: reminder.sendsOnceUntil ?? null,
    };
    try {
      await db
        .insertInto("reminders")
        .values(row)
        .onConflict((conflict) =>
          conflict
            .columns(["household_id", "key"])
            .doUpdateSet({
              id: row.id,
              member_ids: row.member_ids,
              due_at: row.due_at,
              title: row.title,
              body: row.body,
              opens: row.opens,
              sends_once_until: row.sends_once_until,
            })
            .where("reminders.sent_at", "is", null),
        )
        .execute();
      return ok(undefined);
    } catch (error) {
      if (isForeignKeyViolation(error)) return err("household-gone");
      throw error;
    }
  },

  cancel: async (householdId, key) => {
    await db
      .deleteFrom("reminders")
      .where("household_id", "=", householdId)
      .where("key", "=", key)
      .where("sent_at", "is", null)
      .execute();
  },

  cancelStartingWith: async (householdId, keyPrefix) => {
    await db
      .deleteFrom("reminders")
      .where("household_id", "=", householdId)
      .where(sql<boolean>`starts_with(key, ${keyPrefix})`)
      .where("sent_at", "is", null)
      .execute();
  },

  deleteStartingWith: async (householdId, keyPrefix) => {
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
        .where("sent_at", "is", null)
        .orderBy("due_at")
        .execute()
    ).map(toReminder),

  pending: async (dueBy, limit) =>
    (
      await db
        .selectFrom("reminders")
        .selectAll()
        .where("due_at", "<=", dueBy)
        .where("sent_at", "is", null)
        .orderBy("due_at")
        .limit(limit)
        .execute()
    ).map(toStoredReminder),

  take: async (ids) => {
    if (ids.length === 0) return [];
    const taken = await db.transaction().execute(async (trx) => {
      const rows = await trx
        .deleteFrom("reminders")
        .where("id", "in", ids)
        .where("sent_at", "is", null)
        .returningAll()
        .execute();
      const remembered = rows.filter((row) => row.sends_once_until !== null);
      if (remembered.length > 0) {
        await trx
          .insertInto("reminders")
          .values(
            remembered.map((row) => ({
              ...row,
              member_ids: JSON.stringify([]),
              title: "",
              body: "",
              opens: null,
              sent_at: sql<Date>`now()`,
            })),
          )
          .execute();
      }
      return rows;
    });
    return soonestFirst(taken.map(toStoredReminder));
  },

  giveUp: async (ids) => {
    if (ids.length === 0) return;
    await db.deleteFrom("reminders").where("id", "in", ids).where("sent_at", "is", null).execute();
  },

  allFor: async (householdId) =>
    (
      await db
        .selectFrom("reminders")
        .selectAll()
        .where("household_id", "=", householdId)
        .where("sent_at", "is", null)
        .orderBy("due_at")
        .execute()
    ).map(toReminder),

  householdsHolding: async (key) => {
    const rows = await db
      .selectFrom("reminders")
      .select("household_id")
      .distinct()
      .where("key", "=", key)
      .where("sent_at", "is", null)
      .execute();
    return new Set(rows.map((row) => StoredHouseholdId.parse(row.household_id)));
  },

  forgetSent: async (until) => {
    await db.deleteFrom("reminders").where("sent_at", "is not", null).where("sends_once_until", "<=", until).execute();
  },

  deleteFor: async (householdId) => {
    await db.deleteFrom("reminders").where("household_id", "=", householdId).execute();
  },
});
