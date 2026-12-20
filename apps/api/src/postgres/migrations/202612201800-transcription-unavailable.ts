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

const reasonsBefore = ["audio-missing", "audio-empty", "audio-too-large", "transcription-failed", "analysis-failed"];

export const up = async (db: Kysely<unknown>) => {
  await replaceFailureReasonCheck(db, [...reasonsBefore, "transcription-unavailable"]);
};

export const down = async (db: Kysely<unknown>) => {
  await sql`update meetings set failure_reason = 'transcription-failed' where failure_reason = 'transcription-unavailable'`.execute(db);
  await replaceFailureReasonCheck(db, reasonsBefore);
};
