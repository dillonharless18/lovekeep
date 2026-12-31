import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("members")
    .addColumn("first_love_language", "text")
    .addColumn("second_love_language", "text")
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("members").dropColumn("first_love_language").dropColumn("second_love_language").execute();
};
