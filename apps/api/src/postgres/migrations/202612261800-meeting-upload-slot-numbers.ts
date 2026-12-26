import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("meetings")
    .addColumn("upload_slot_number", "integer", (column) => column.notNull().defaultTo(0))
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await sql`update meetings set status = 'failed', failure_reason = 'audio-missing', processing_lease_until = null
    where upload_slot_number > 0
      and (status in ('uploaded', 'processing')
        or (status = 'failed' and failure_reason not in ('audio-empty', 'audio-too-large')))`.execute(db);
  await db.schema.alterTable("meetings").dropColumn("upload_slot_number").execute();
};
