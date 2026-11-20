import { sql, type Kysely } from "kysely";

// The Household's Meeting Schedule (ticket 06), and its Meetings, which start
// in progress. Neither references `households`: deletion goes through each
// module's repository (docs/software-architecture.md, section 6), as with
// sessions.
export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .createTable("meeting_schedules")
    .addColumn("household_id", "uuid", (column) => column.primaryKey())
    // The repeat rule and the changes to single Meetings, as JSON the adapter
    // parses with the shared schemas.
    .addColumn("rule", "jsonb", (column) => column.notNull())
    .addColumn("changes", "jsonb", (column) => column.notNull())
    .addColumn("invite_sequence", "integer", (column) => column.notNull())
    .addColumn("invite_holders", "jsonb", (column) => column.notNull())
    .execute();

  await db.schema
    .createTable("meetings")
    .addColumn("id", "uuid", (column) => column.primaryKey())
    .addColumn("household_id", "uuid", (column) => column.notNull())
    .addColumn("status", "text", (column) => column.notNull())
    .addColumn("started_at", "timestamptz", (column) => column.notNull())
    .execute();
  await db.schema
    .createIndex("meetings_household_started_idx")
    .on("meetings")
    .columns(["household_id", "started_at"])
    .execute();
  // One Meeting in progress per Household, so two phones starting at once
  // end up in the same one.
  await db.schema
    .createIndex("meetings_one_in_progress_key")
    .on("meetings")
    .column("household_id")
    .unique()
    .where(sql.ref("status"), "=", "in-progress")
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropTable("meetings").execute();
  await db.schema.dropTable("meeting_schedules").execute();
};
