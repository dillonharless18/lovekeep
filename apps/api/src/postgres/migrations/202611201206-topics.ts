import type { Kysely } from "kysely";

// The Topic Inbox (ticket 05). Each Topic belongs to a Household and was
// added by one of its Members. Deleting a Household goes through the Topics
// repository first; the cascades are a backstop, not the mechanism.
export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("topics")
    .addColumn("id", "uuid", (column) => column.primaryKey())
    .addColumn("household_id", "uuid", (column) =>
      column.notNull().references("households.id").onDelete("cascade"),
    )
    .addColumn("author_member_id", "uuid", (column) =>
      column.notNull().references("members.id").onDelete("cascade"),
    )
    .addColumn("text", "text", (column) => column.notNull())
    .addColumn("private", "boolean", (column) => column.notNull())
    .addColumn("position", "integer", (column) => column.notNull())
    .addColumn("added_at", "timestamptz", (column) => column.notNull())
    .execute();
  // Every operation loads a Household's whole inbox.
  await db.schema.createIndex("topics_household_id").on("topics").column("household_id").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("topics").execute();
};
