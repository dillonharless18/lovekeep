import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("members")
    .addUniqueConstraint("members_household_id_id_key", ["household_id", "id"])
    .execute();

  await db.schema
    .createTable("topics")
    .addColumn("id", "uuid", (column) => column.primaryKey())
    .addColumn("household_id", "uuid", (column) =>
      column.notNull().references("households.id").onDelete("cascade"),
    )
    .addColumn("author_member_id", "uuid", (column) => column.notNull())
    .addColumn("text", "text", (column) => column.notNull())
    .addColumn("private", "boolean", (column) => column.notNull())
    .addColumn("position", "integer", (column) => column.notNull())
    .addColumn("added_at", "timestamptz", (column) => column.notNull())
    .addForeignKeyConstraint(
      "topics_author_fkey",
      ["household_id", "author_member_id"],
      "members",
      ["household_id", "id"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .execute();
  await db.schema.createIndex("topics_household_id").on("topics").column("household_id").execute();
  await db.schema
    .createIndex("topics_author_member_id")
    .on("topics")
    .column("author_member_id")
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("topics").execute();
  await db.schema.alterTable("members").dropConstraint("members_household_id_id_key").execute();
};
