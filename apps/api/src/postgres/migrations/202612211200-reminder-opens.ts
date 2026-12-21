import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("reminders").addColumn("opens", "jsonb").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("reminders").dropColumn("opens").execute();
};
