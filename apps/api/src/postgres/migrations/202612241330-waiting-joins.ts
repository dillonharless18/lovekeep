import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("household_invites")
    .addColumn("waiting_join_id", "uuid")
    .addColumn("joiner_provider", "text")
    .addColumn("joiner_subject", "text")
    .addColumn("redeemed_at", "timestamptz")
    .execute();
  await db.schema
    .alterTable("household_invites")
    .addCheckConstraint(
      "household_invites_waiting_join_complete",
      sql`num_nulls(waiting_join_id, joiner_provider, joiner_subject, redeemed_at) in (0, 4)`,
    )
    .execute();
  await db.schema
    .alterTable("household_invites")
    .addUniqueConstraint("household_invites_joiner_key", ["joiner_provider", "joiner_subject"])
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("household_invites")
    .dropColumn("waiting_join_id")
    .dropColumn("joiner_provider")
    .dropColumn("joiner_subject")
    .dropColumn("redeemed_at")
    .execute();
};
