import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("reminders")
    .addColumn("sends_once_until", "timestamptz")
    .addColumn("sent_at", "timestamptz")
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.deleteFrom("reminders" as never).where("sent_at" as never, "is not", null).execute();
  await db.schema.alterTable("reminders").dropColumn("sent_at").dropColumn("sends_once_until").execute();
};
