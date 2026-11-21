import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  // Deletion goes through each module's repository. The cascade is a
  // backstop for a schedule or Meeting written while the Household was being
  // deleted.
  await db.schema
    .createTable("meeting_schedules")
    .addColumn("household_id", "uuid", (column) =>
      column.primaryKey().references("households.id").onDelete("cascade"),
    )
    .addColumn("rule", "jsonb", (column) => column.notNull())
    .addColumn("changes", "jsonb", (column) => column.notNull())
    .addColumn("invite_sequence", "integer", (column) => column.notNull())
    .addColumn("invite_holders", "jsonb", (column) => column.notNull())
    .addColumn("invite_up_to_date", "boolean", (column) => column.notNull())
    .execute();

  // Not Household data: it has to outlive a deleted Household, or deleting
  // and setting up again would reset the invite budget. It holds a hash of
  // the identity, never the identity.
  await db.schema
    .createTable("invite_sends")
    .addColumn("id", "bigserial", (column) => column.primaryKey())
    .addColumn("identity_hash", "text", (column) => column.notNull())
    .addColumn("at", "timestamptz", (column) => column.notNull())
    .addColumn("recipients", "integer", (column) => column.notNull())
    .execute();
  await db.schema.createIndex("invite_sends_identity_at_idx").on("invite_sends").columns(["identity_hash", "at"]).execute();

  await db.schema
    .createTable("meetings")
    .addColumn("id", "uuid", (column) => column.primaryKey())
    .addColumn("household_id", "uuid", (column) =>
      column.notNull().references("households.id").onDelete("cascade"),
    )
    .addColumn("status", "text", (column) => column.notNull())
    .addColumn("started_at", "timestamptz", (column) => column.notNull())
    .execute();
  await db.schema
    .createIndex("meetings_household_started_idx")
    .on("meetings")
    .columns(["household_id", "started_at"])
    .execute();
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
  await db.schema.dropTable("invite_sends").execute();
  await db.schema.dropTable("meeting_schedules").execute();
};
