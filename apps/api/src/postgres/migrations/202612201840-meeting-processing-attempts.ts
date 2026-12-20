import { sql, type Kysely } from "kysely";

const replaceFailureReasonCheck = async (db: Kysely<unknown>, reasons: readonly string[]) => {
  await db.schema.alterTable("meetings").dropConstraint("meetings_failure_reason_check").execute();
  await db.schema
    .alterTable("meetings")
    .addCheckConstraint(
      "meetings_failure_reason_check",
      sql`failure_reason in (${sql.join(reasons.map((reason) => sql.lit(reason)))})`,
    )
    .execute();
};

const reasonsBefore = [
  "audio-missing",
  "audio-empty",
  "audio-too-large",
  "transcription-failed",
  "analysis-failed",
  "transcription-unavailable",
];

export const up = async (db: Kysely<unknown>) => {
  await db.schema
    .alterTable("meetings")
    .addColumn("processing_attempts", "integer", (column) => column.notNull().defaultTo(0))
    .execute();
  await replaceFailureReasonCheck(db, [...reasonsBefore, "too-many-attempts"]);
};

export const down = async (db: Kysely<unknown>) => {
  await sql`update meetings set failure_reason = 'transcription-failed' where failure_reason = 'too-many-attempts'`.execute(db);
  await replaceFailureReasonCheck(db, reasonsBefore);
  await db.schema.alterTable("meetings").dropColumn("processing_attempts").execute();
};
