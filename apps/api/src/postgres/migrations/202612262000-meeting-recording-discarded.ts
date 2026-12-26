import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("meetings")
    .addColumn("recording_discarded", "boolean", (column) => column.notNull().defaultTo(false))
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").dropColumn("recording_discarded").execute();
};
