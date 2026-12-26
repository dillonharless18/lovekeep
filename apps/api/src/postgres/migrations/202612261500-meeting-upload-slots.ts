import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").addColumn("upload_slot_until", "timestamptz").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await sql`update meetings set status = 'failed', failure_reason = 'audio-missing' where status = 'ended'`.execute(db);
  await db.schema.alterTable("meetings").dropColumn("upload_slot_until").execute();
};
