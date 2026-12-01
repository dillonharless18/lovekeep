import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("meetings")
    .addColumn("failure_reason", "text", (column) =>
      column.check(
        sql`failure_reason in ('audio-missing', 'audio-empty', 'audio-too-large', 'transcription-failed', 'analysis-failed')`,
      ),
    )
    .execute();
};

export const down = async (db: Kysely<unknown>) => {
  await db.schema.alterTable("meetings").dropColumn("failure_reason").execute();
};
