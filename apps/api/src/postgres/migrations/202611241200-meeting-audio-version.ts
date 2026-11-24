import type { Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").addColumn("audio_version", "text").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").dropColumn("audio_version").execute();
};
