import { sql, type Kysely } from "kysely";

export const up = async (db: Kysely<unknown>) => {
  await sql`update meeting_schedules set rule = rule - 'timeZone'`.execute(db);
};

export const down = async (db: Kysely<unknown>) => {
  await sql`update meeting_schedules set rule = rule || jsonb_build_object('timeZone', invite_time_zone)`.execute(db);
};
