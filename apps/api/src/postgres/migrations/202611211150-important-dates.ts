import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("important_dates")
    .addColumn("id", "uuid", (column) => column.primaryKey())
    .addColumn("household_id", "uuid", (column) =>
      column.notNull().references("households.id").onDelete("cascade"),
    )
    .addColumn("kind", "text", (column) =>
      column.notNull().check(sql`kind in ('birthday', 'anniversary', 'custom')`),
    )
    .addColumn("title", "text", (column) => column.notNull())
    .addColumn("month", "smallint", (column) => column.notNull())
    .addColumn("day", "smallint", (column) => column.notNull())
    .addColumn("year", "smallint")
    .addColumn("added_at", "timestamptz", (column) => column.notNull())
    .addCheckConstraint("important_dates_custom_has_year", sql`kind <> 'custom' or year is not null`)
    .execute();
  await db.schema
    .createIndex("important_dates_household_id")
    .on("important_dates")
    .column("household_id")
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("important_dates").execute();
};
