import { sql, type Kysely } from "kysely";

const knownNames = sql.join(
  ["words-of-affirmation", "quality-time", "receiving-gifts", "acts-of-service", "physical-touch"].map((name) => sql.lit(name)),
);

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("members")
    .addColumn("first_love_language", "text")
    .addColumn("second_love_language", "text")
    .execute();
  const checks = {
    members_first_love_language_known: sql`first_love_language in (${knownNames})`,
    members_second_love_language_known: sql`second_love_language in (${knownNames})`,
    members_second_love_language_follows_a_different_first: sql`second_love_language is null
      or (first_love_language is not null and second_love_language <> first_love_language)`,
  };
  for (const [name, check] of Object.entries(checks)) {
    await db.schema.alterTable("members").addCheckConstraint(name, check).execute();
  }
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("members").dropColumn("first_love_language").dropColumn("second_love_language").execute();
};
