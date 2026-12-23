import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("household_invites")
    .addColumn("household_id", "uuid", (column) => column.primaryKey().references("households.id").onDelete("cascade"))
    .addColumn("member_id", "uuid", (column) => column.notNull())
    .addColumn("code_hash", "text", (column) => column.notNull().unique())
    .addColumn("expires_at", "timestamptz", (column) => column.notNull())
    .addForeignKeyConstraint(
      "household_invites_member_fkey",
      ["household_id", "member_id"],
      "members",
      ["household_id", "id"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("household_invites").execute();
};
