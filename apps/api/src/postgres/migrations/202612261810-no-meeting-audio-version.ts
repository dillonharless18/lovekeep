import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").dropColumn("audio_version").execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").addColumn("audio_version", "text").execute();
  await sql`update meetings set status = 'failed', failure_reason = 'audio-missing', processing_lease_until = null
    where status in ('uploaded', 'processing')
      or (status = 'failed' and failure_reason not in ('audio-empty', 'audio-too-large'))`.execute(db);
};
