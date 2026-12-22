import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("action_items")
    .addColumn("id", "uuid", (column) => column.primaryKey())
    .addColumn("household_id", "uuid", (column) => column.notNull().references("households.id").onDelete("cascade"))
    .addColumn("owner_member_id", "uuid", (column) => column.notNull())
    .addColumn("text", "text", (column) => column.notNull())
    .addColumn("due_on", "text")
    .addColumn("added_at", "timestamptz", (column) => column.notNull())
    .addForeignKeyConstraint(
      "action_items_owner_fkey",
      ["household_id", "owner_member_id"],
      "members",
      ["household_id", "id"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .execute();
  await db.schema
    .createIndex("action_items_household_owner_idx")
    .on("action_items")
    .columns(["household_id", "owner_member_id"])
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("action_items").execute();
};
