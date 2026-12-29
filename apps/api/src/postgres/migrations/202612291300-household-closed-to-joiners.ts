import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("households").addColumn("closed_to_joiners_until", "timestamptz").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("households").dropColumn("closed_to_joiners_until").execute();
};
