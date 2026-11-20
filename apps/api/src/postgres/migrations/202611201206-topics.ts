import type { Kysely } from "kysely";

// The Topic Inbox (ticket 05). Each Topic belongs to a Household and was
// added by one of that Household's Members. Deleting a Household goes
// through the Topics repository first; the cascades are a backstop, not the
// mechanism.
export const up = async (db: Kysely<unknown>) => {
  // What a Topic's author key points at: a Member, within its Household.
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
    // The author is a Member of the Topic's own Household, never another's.
    .addForeignKeyConstraint(
      "topics_author_fkey",
      ["household_id", "author_member_id"],
      "members",
      ["household_id", "id"],
      (constraint) => constraint.onDelete("cascade"),
    )
    .execute();
  // Every operation loads a Household's whole inbox.
  await db.schema.createIndex("topics_household_id").on("topics").column("household_id").execute();
  // For the author key's cascade, which looks Topics up by their author.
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
