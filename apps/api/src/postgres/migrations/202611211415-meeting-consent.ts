import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").addColumn("consent", "jsonb").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").dropColumn("consent").execute();
};
