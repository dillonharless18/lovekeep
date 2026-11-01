import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("couples")
    .addColumn("language", "text", (column) => column.notNull().defaultTo("en"))
    .execute();

  // Members get their own ids; rows from the walking skeleton get random ones.
  await db.schema
    .alterTable("members")
    .addColumn("id", "uuid", (column) =>
      column.notNull().defaultTo(sql`gen_random_uuid()`),
    )
    .addColumn("email", "text")
    .addColumn("identity_provider", "text")
    .addColumn("identity_subject", "text")
    .execute();
  await db.schema
    .alterTable("members")
    .alterColumn("id", (column) => column.dropDefault())
    .execute();
  await db.schema.alterTable("members").dropConstraint("members_pkey").execute();
  await db.schema
    .alterTable("members")
    .addPrimaryKeyConstraint("members_pkey", ["id"])
    .execute();
  await db.schema
    .alterTable("members")
    .addUniqueConstraint("members_couple_position_key", ["couple_id", "position"])
    .execute();
  await db.schema
    .alterTable("members")
    .addUniqueConstraint("members_identity_key", [
      "identity_provider",
      "identity_subject",
    ])
    .execute();
  await db.schema
    .alterTable("members")
    .addCheckConstraint(
      "members_identity_complete",
      sql`(identity_provider is null) = (identity_subject is null)`,
    )
    .execute();

  // A session points at an identity rather than a Member, because people sign
  // in before their Couple exists. Only a hash of the token is stored.
  await db.schema
    .createTable("sessions")
    .addColumn("token_hash", "text", (column) => column.primaryKey())
    .addColumn("identity_provider", "text", (column) => column.notNull())
    .addColumn("identity_subject", "text", (column) => column.notNull())
    // clock_timestamp, not now(): sessions saved in one transaction still
    // get distinct, ordered times, which keepNewest relies on.
    .addColumn("created_at", "timestamptz", (column) =>
      column.notNull().defaultTo(sql`clock_timestamp()`),
    )
    .execute();
  // keepNewest finds an identity's sessions, newest first, on every sign-in.
  await db.schema
    .createIndex("sessions_identity_created_idx")
    .on("sessions")
    .columns(["identity_provider", "identity_subject", "created_at"])
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.dropIndex("sessions_identity_created_idx").execute();
  await db.schema.dropTable("sessions").execute();
  await db.schema
    .alterTable("members")
    .dropConstraint("members_identity_complete")
    .execute();
  await db.schema.alterTable("members").dropConstraint("members_identity_key").execute();
  await db.schema
    .alterTable("members")
    .dropConstraint("members_couple_position_key")
    .execute();
  await db.schema.alterTable("members").dropConstraint("members_pkey").execute();
  await db.schema
    .alterTable("members")
    .addPrimaryKeyConstraint("members_pkey", ["couple_id", "position"])
    .execute();
  await db.schema
    .alterTable("members")
    .dropColumn("id")
    .dropColumn("email")
    .dropColumn("identity_provider")
    .dropColumn("identity_subject")
    .execute();
  await db.schema.alterTable("couples").dropColumn("language").execute();
};
