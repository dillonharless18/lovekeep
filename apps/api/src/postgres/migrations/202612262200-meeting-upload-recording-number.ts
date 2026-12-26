import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").addColumn("upload_recording_number", "integer").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").dropColumn("upload_recording_number").execute();
};
