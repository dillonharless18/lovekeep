import type { Kysely } from "kysely";

// household_id has no foreign key of its own to households. Postgres would choose which cascade
// runs first, and removing the invite before its Member can deadlock with a redeem.
export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("household_invites")
    .addColumn("household_id", "uuid", (column) => column.primaryKey())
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
