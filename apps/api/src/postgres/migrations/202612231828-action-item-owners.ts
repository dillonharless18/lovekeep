import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("action_item_owners")
    .addColumn("household_id", "uuid", (column) => column.notNull().references("households.id").onDelete("cascade"))
    .addColumn("action_item_id", "uuid", (column) => column.notNull())
    .addColumn("owner_member_id", "uuid", (column) => column.notNull())
    .addPrimaryKeyConstraint("action_item_owners_pkey", ["household_id", "action_item_id"])
    .addForeignKeyConstraint(
      "action_item_owners_owner_fkey",
      ["household_id", "owner_member_id"],
      "members",
      ["household_id", "id"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .execute();
  await db.schema
    .createIndex("action_item_owners_household_owner_idx")
    .on("action_item_owners")
    .columns(["household_id", "owner_member_id"])
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("action_item_owners").execute();
};
