import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").addColumn("processing_lease_until", "timestamptz").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").dropColumn("processing_lease_until").execute();
};
