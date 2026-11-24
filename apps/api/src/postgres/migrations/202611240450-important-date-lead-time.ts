import { LEAD_TIMES_IN_DAYS } from "@kin/shared";
import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("important_dates")
    .addColumn("lead_time_days", "smallint", (column) =>
      column
        .notNull()
        .defaultTo(sql`14`)
        .check(sql`lead_time_days in (${sql.join(LEAD_TIMES_IN_DAYS.map((days) => sql.lit(days)))})`),
    )
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("important_dates").dropColumn("lead_time_days").execute();
};
