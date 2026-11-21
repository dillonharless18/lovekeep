import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  // Deletion goes through the reminders repository. The cascade is a
  // backstop for a reminder scheduled while the Household was being deleted.
  await db.schema
    .createTable("reminders")
    .addColumn("id", "uuid", (column) => column.primaryKey())
    .addColumn("household_id", "uuid", (column) =>
      column.notNull().references("households.id").onDelete("cascade"),
    )
    .addColumn("key", "text", (column) => column.notNull())
    .addColumn("member_ids", "jsonb", (column) => column.notNull())
    .addColumn("due_at", "timestamptz", (column) => column.notNull())
    .addColumn("title", "text", (column) => column.notNull())
    .addColumn("body", "text", (column) => column.notNull())
    .addUniqueConstraint("reminders_household_id_key_key", ["household_id", "key"])
    .execute();
  await db.schema.createIndex("reminders_due_at_idx").on("reminders").column("due_at").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("reminders").execute();
};
