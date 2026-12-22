import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("action_item_completions")
    .addColumn("household_id", "uuid", (column) => column.notNull().references("households.id").onDelete("cascade"))
    .addColumn("action_item_id", "uuid", (column) => column.notNull())
    .addColumn("done_at", "timestamptz", (column) => column.notNull())
    .addPrimaryKeyConstraint("action_item_completions_pkey", ["household_id", "action_item_id"])
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("action_item_completions").execute();
};
