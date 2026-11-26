import { err, HouseholdId, ImportantDateView, ok } from "@kin/shared";
import type { Kysely, Selectable } from "kysely";
import type { Database } from "../postgres/database";
import type { ImportantDate, ImportantDateWriteOutcome } from "./core";
import type { ImportantDatesRepository } from "./ports";

const toImportantDate = (row: Selectable<Database["important_dates"]>): ImportantDate => ({
  ...ImportantDateView.parse({
    id: row.id,
    kind: row.kind,
    title: row.title,
    month: row.month,
    day: row.day,
    ...(row.year === null ? {} : { year: row.year }),
    leadTimeDays: row.lead_time_days,
  }),
  addedAt: row.added_at,
});

const changeableColumns = (importantDate: ImportantDate) => ({
  kind: importantDate.kind,
  title: importantDate.title,
  month: importantDate.month,
  day: importantDate.day,
  year: importantDate.year ?? null,
  lead_time_days: importantDate.leadTimeDays,
});

const outcomeOf = (rowsMatched: bigint): ImportantDateWriteOutcome =>
  rowsMatched > 0n ? "matched" : "missed";

export const makePostgresImportantDatesRepository = (
  db: Kysely<Database>,
): ImportantDatesRepository => ({
  importantDatesOf: async (householdId) => {
    const rows = await db
      .selectFrom("important_dates")
      .selectAll()
      .where("household_id", "=", householdId)
      .execute();
    return rows.map(toImportantDate);
  },

  add: (householdId, { importantDate, householdHoldsAtMost }) =>
    db.transaction().execute(async (trx) => {
      // NO KEY UPDATE serialises racing adds without blocking the FK checks' KEY SHARE locks.
      await trx
        .selectFrom("households")
        .select("id")
        .where("id", "=", householdId)
        .forNoKeyUpdate()
        .execute();
      const { count } = await trx
        .selectFrom("important_dates")
        .select((eb) => eb.fn.countAll<string>().as("count"))
        .where("household_id", "=", householdId)
        .executeTakeFirstOrThrow();
      if (Number(count) >= householdHoldsAtMost) return err("too-many-important-dates");

      await trx
        .insertInto("important_dates")
        .values({
          id: importantDate.id,
          household_id: householdId,
          ...changeableColumns(importantDate),
          added_at: importantDate.addedAt,
        })
        .execute();
      return ok(undefined);
    }),

  replace: async (householdId, importantDate) => {
    const updated = await db
      .updateTable("important_dates")
      .set(changeableColumns(importantDate))
      .where("id", "=", importantDate.id)
      .where("household_id", "=", householdId)
      .executeTakeFirst();
    return outcomeOf(updated.numUpdatedRows);
  },

  remove: async (householdId, id) => {
    const deleted = await db
      .deleteFrom("important_dates")
      .where("id", "=", id)
      .where("household_id", "=", householdId)
      .executeTakeFirst();
    return outcomeOf(deleted.numDeletedRows);
  },

  deleteHouseholdImportantDates: async (householdId) => {
    await db.deleteFrom("important_dates").where("household_id", "=", householdId).execute();
  },

  householdsHoldingImportantDates: async () => {
    const rows = await db.selectFrom("important_dates").select("household_id").distinct().execute();
    return rows.map((row) => HouseholdId.parse(row.household_id));
  },
});
