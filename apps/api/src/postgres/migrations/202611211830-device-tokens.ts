import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("device_tokens")
    .addColumn("token", "text", (column) => column.primaryKey())
    .addColumn("household_id", "uuid", (column) =>
      column.notNull().references("households.id").onDelete("cascade"),
    )
    .addColumn("member_id", "uuid", (column) =>
      column.notNull().references("members.id").onDelete("cascade"),
    )
    .addColumn("registered_at", "timestamptz", (column) => column.notNull())
    .execute();
  await db.schema.createIndex("device_tokens_member_id").on("device_tokens").column("member_id").execute();
  await db.schema
    .createIndex("device_tokens_household_id")
    .on("device_tokens")
    .column("household_id")
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("device_tokens").execute();
};
