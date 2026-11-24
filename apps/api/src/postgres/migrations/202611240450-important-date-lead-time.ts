import { sql, type Kysely } from "kysely";

export const LEAD_TIMES_IN_DAYS_AT_MIGRATION = [1, 3, 7, 14, 28] as const;

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("important_dates")
    .addColumn("lead_time_days", "smallint", (column) =>
      column
        .notNull()
        .defaultTo(sql`14`)
        .check(sql`lead_time_days in (1, 3, 7, 14, 28)`),
    )
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("important_dates").dropColumn("lead_time_days").execute();
};
