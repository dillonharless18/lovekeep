import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("meetings")
    .addUniqueConstraint("meetings_household_id_id_key", ["household_id", "id"])
    .execute();

  await db.schema
    .createTable("summaries")
    .addColumn("meeting_id", "uuid", (column) => column.primaryKey())
    .addColumn("household_id", "uuid", (column) => column.notNull().references("households.id").onDelete("cascade"))
    .addColumn("summarized_at", "timestamptz", (column) => column.notNull())
    .addColumn("transcript", "jsonb", (column) => column.notNull())
    .addColumn("items", "jsonb", (column) => column.notNull())
    .addForeignKeyConstraint(
      "summaries_meeting_fkey",
      ["household_id", "meeting_id"],
      "meetings",
      ["household_id", "id"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .execute();
  await db.schema
    .createIndex("summaries_household_summarized_idx")
    .on("summaries")
    .columns(["household_id", "summarized_at"])
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("summaries").execute();
  await db.schema.alterTable("meetings").dropConstraint("meetings_household_id_id_key").execute();
};
